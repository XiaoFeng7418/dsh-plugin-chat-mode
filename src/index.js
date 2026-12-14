/**
 * dsh-plugin-chat-mode — a minimal, tool-free chat preset host plugin.
 *
 * The preset row in `cordis.patch.yml` decides what the agent *has*: no tool
 * rows and no workflow rows. This plugin decides what the request *looks like*:
 *
 * 1. one complete system-prompt section (so nothing inherited leaks in), whose
 *    text follows the session's tone; runtime context stays suppressed;
 * 2. no tools at all — inherited global tools from other plugins are restricted
 *    away for this agent, because a preset cannot unregister them. The two web
 *    tools are registered here and only appear after `/web on`;
 * 3. a temperature for non-thinking turns only — thinking requests keep the
 *    provider default because the provider rejects a conflicting temperature;
 * 4. local slash commands (`/chat`, `/tone`, `/temp`, `/web`) that cost zero
 *    tokens, plus per-session usage accumulation for `/chat savings`.
 *
 * @module dsh-plugin-chat-mode
 */

import { appendFileSync } from 'node:fs'
import { configFilePath, isDeepSeekProvider, loadOptions, shouldSendTemperature, thinkingSupportOf } from './options.js'
import { promptForTone } from './prompts.js'
import { addUsage, INSTANCE_ID, resolveTemperature, stateOf } from './session.js'
import { registerChatCommands } from './commands.js'
import { CHAT_TOOL_NAMES, webToolDefinitions } from './webtools.js'
import {
  ATTACHMENT_TOOL_NAME,
  attachmentToolDefinition,
  createAttachmentLoader,
  describeAttachment,
  forgetTurnAttachments,
  projectAttachments,
  rememberClaimedMessage,
  rememberTurnAttachments,
  turnAttachments,
} from './attachments.js'

/** Cordis plugin name. */
export const name = 'chat-mode'

/** Reserved entry the PTC engine refuses to see in a restriction. */
const RUN_CODE_NAME = 'run_code'

/**
 * Preset id this plugin hosts.
 *
 * `chat` belongs to the imported-conversation preset that ships with DSH 0.3,
 * and the preset registry refuses a duplicate id, so this bundle spells its own.
 */
export const CHAT_PRESET_ID = 'chat-mode'

/** Wait for every service this plugin touches before registering anything. */
export const inject = ['systemPrompt', 'tools', 'commands', 'web']

/** Unique section name; duplicates inside one scope are rejected by the host. */
const SECTION_NAME = 'chat-mode:prompt'

/**
 * @param {any} ctx Preset-scoped Cordis context.
 * @param {Record<string, unknown>} [config] Row config from `cordis.patch.yml`.
 */
export function apply(ctx, config = {}) {
  // The browser half is discovered from an *active Loader row* whose package
  // declares `dsh.client`. The root row in `cordis.patch.yml` exists only to
  // publish `client.js`; it must not build a second chat agent.
  if (config.clientOnly === true) return
  const warn = (message) => {
    try {
      ctx.logger?.warn?.(`chat-mode: ${message}`)
    } catch {
      /* logging must never break a chat */
    }
  }
  const options = loadOptions(config, { warn })
  const traceFile = options.traceFile
  const trace = traceFile === null ? undefined : (/** @type {Record<string, unknown>} */ line) => writeTrace(traceFile, line, warn)
  const stateFor = (/** @type {any} */ agent) => stateOf(agent, options)

  // Blank-session preset changes reuse the Agent scope. Own each mask so it
  // can be replaced (restrictions intersect) and removed when leaving Chat.
  /** @type {Map<any, () => void>} */
  const agentMasks = new Map()
  const releaseMask = (/** @type {any} */ agent) => {
    agentMasks.get(agent)?.()
    agentMasks.delete(agent)
  }
  const replaceMask = (/** @type {any} */ agent) => {
    releaseMask(agent)
    const dispose = stripTools(agent, warn, trace, stateFor)
    if (typeof dispose === 'function') agentMasks.set(agent, dispose)
  }
  ctx.effect(() => () => {
    for (const agent of agentMasks.keys()) releaseMask(agent)
  }, 'chat-mode.agent-masks')
  ctx.on('agent-preset/selected', (sessionId, preset) => {
    if (preset === CHAT_PRESET_ID) return
    for (const agent of agentMasks.keys()) {
      if (agent?.session?.id === sessionId) {
        forgetTurnAttachments(agent)
        releaseMask(agent)
      }
    }
  })
  ctx.on('agent/disposed', ({ agent }) => {
    forgetTurnAttachments(agent)
    releaseMask(agent)
  })

  trace?.({
    via: 'apply',
    promptMode: options.promptMode,
    temperature: options.temperature,
    defaultThinking: options.defaultThinking,
    webSearch: options.webSearch,
    webSearchProvider: options.webSearchProvider,
  })

  // A complete section becomes the only section in the assembly, which drops
  // the harness identity and every engineering/workflow prompt. Its text is a
  // function of the *calling agent*, so /tone changes one session only, and the
  // runtime-context suppressor removes OS, git, cwd and file-tree facts.
  ctx.effect(() => ctx.systemPrompt.section({
    name: SECTION_NAME,
    order: 0,
    text: (/** @type {any} */ context) => {
      const state = stateFor(context?.agent)
      const prompt = promptForTone({ ...state, includeDate: options.includeDate })
      trace?.({
        via: 'prompt:render',
        instance: INSTANCE_ID,
        keys: context === undefined ? [] : Object.keys(context),
        sessionId: context?.agent?.session?.id ?? null,
        tone: state.tone,
        includeDate: options.includeDate,
        chars: prompt.length,
      })
      return prompt
    },
    complete: true,
  }), 'chat-mode.prompt')
  ctx.effect(() => ctx.systemPrompt.suppressRuntimeContext(), 'chat-mode.runtime-context')

  // 0.2.2-rc.5 takes `register(definition, { when })`. 0.2.2-rc.1 and 0.3.0
  // register unconditionally, and 0.3 silently drops the second argument, so a
  // `when` passed there would never hide anything. The per-agent allow list is
  // the real gate on those engines; `when` only keeps the declaration out of
  // the request earlier on the engines that honour it.
  const supportsWhen = typeof ctx.tools?.definitions === 'function'
  const registerTool = (definition, when) => {
    if (supportsWhen) ctx.tools.register(definition, { when })
    else ctx.tools.register(definition)
  }

  // The two web tools are registered first: the scope-wide mask below keeps
  // only these names, so the allow list must already see them. On rc.5 `when`
  // hides them from declarations *and* dispatch unless the session turned web
  // access on, which keeps the default request free of any `tools` field; on
  // rc.1/0.3 the agent mask below is what keeps them out.
  try {
    for (const definition of webToolDefinitions(webRuntime(ctx, options), {})) {
      registerTool(definition, ({ agent }) => {
        const enabled = stateFor(agent).web
        trace?.({ via: 'tools:when', instance: INSTANCE_ID, sessionId: agent?.session?.id ?? null, tool: definition.name, enabled })
        return enabled
      })
    }
  } catch (error) {
    warn(`could not register web tools: ${error instanceof Error ? error.message : String(error)}`)
  }

  // Uploads are the one thing chat mode must still serve: an attachment the
  // user dragged in should not vanish behind "no tools". The tool only accepts
  // ids the pre-step projection whitelisted for the turn in flight, so it adds
  // one name to the request and no file-system reach at all.
  const loadAttachment = createAttachmentLoader(() => {
    try {
      return ctx.get?.('attachments')
    } catch {
      return undefined
    }
  })
  try {
    const definition = attachmentToolDefinition({ load: loadAttachment, allowedOf: turnAttachments })
    registerTool(definition, ({ agent }) => turnAttachments(agent).size > 0)
  } catch (error) {
    warn(`could not register the attachment tool: ${error instanceof Error ? error.message : String(error)}`)
  }

  // A preset cannot unregister another plugin's global tools, so the scope is
  // restricted to the names above. An allow list is name-independent: a
  // tool that a newer harness build adds later stays out without a plugin
  // update, which a deny list of today's names would not guarantee.
  maskGlobalTools(ctx, warn, trace)

  registerChatCommands(ctx, {
    options,
    warn,
    trace,
    savePath: configFilePath(),
    stateOf: stateFor,
  })

  ctx.on('agent/created', (payload) => {
    replaceMask(payload?.agent)
  })

  // Keep masking on later steps too: a plugin that registers a tool lazily
  // must not smuggle it into an existing chat. The listener must hand the
  // step decision through: a waterfall listener that returns nothing would
  // replace the prepared step with `undefined`.
  //
  // The same step is where uploads are projected. The allow list was already
  // captured from the inbox claim (the host resolves `when` before this hook);
  // engines without that event fall back to the request's last user message.
  const claimSeen = new WeakSet()
  ctx.on('agent/pre-step', async (payload, next) => {
    const decision = await next()
    if (decision?.kind !== 'enter') return decision
    const agent = payload?.agent
    const allowed = claimSeen.has(agent)
      ? turnAttachments(agent)
      : rememberTurnAttachments(agent, decision.messages)
    replaceMask(agent)
    // Project even without readable attachments: older `file` blocks would
    // otherwise still render the host's "Read that path with your file tools"
    // sentence, which no turn in chat mode can honour.
    const messages = await projectAttachments(decision.messages, allowed, async (ref) => {
      const loaded = await loadAttachment(ref)
      return describeAttachment(ref, loaded)
    })
    if (messages !== decision.messages) {
      trace?.({ via: 'attachments:project', sessionId: agent?.session?.id ?? null, files: allowed.size })
    }
    return messages === decision.messages ? decision : { ...decision, messages }
  })

  // `agent/inbox/claimed` runs inside `inbox.claim()` before the step captures
  // its model selection, so the thinking default reaches the very first request
  // on runtimes that dispatch it (0.2.2-rc.3). On 0.2.2-rc.1 the event is not
  // dispatched; the pre-step fallback below then covers later turns instead.
  ctx.on('agent/inbox/claimed', (payload) => {
    claimSeen.add(payload?.agent)
    rememberClaimedMessage(payload?.agent, payload?.message)
    replaceMask(payload?.agent)
    if (options.defaultThinking === 'off') defaultToNonThinking(payload?.agent, payload?.turn, warn, trace)
  })

  ctx.on('agent/request', async (payload, next) => {
    const resolved = await next()
    const agent = payload?.agent
    const state = agent === undefined ? undefined : stateFor(agent)
    const temperature = state === undefined ? null : resolveTemperature(state, options)
    const current = agent?.model?.current?.()
    const effort = current?.reasoningEffort
    const supportsThinking = thinkingSupportOf(current)
    // `/temp` is a live, per-session choice. It must win over the value the
    // harness persisted in the request header after the first request
    // (`spent`), so it takes a different branch than the row/file default.
    const locked = state !== undefined && state.temperature !== 'auto'
    // Policy check independent of any already-present temperature: `locked`
    // needs to override the persisted header value, the default path must not.
    const sendable = temperature !== null
      && shouldSendTemperature(effort, temperature, undefined, supportsThinking)
    const canSend = sendable
    const traceLine = {
      via: 'agent/request',
      provider: resolved.provider,
      model: resolved.model,
      reasoningEffort: resolved.reasoningEffort ?? null,
      supportsThinking: supportsThinking ?? null,
      modelKeys: current === undefined ? null : Object.keys(current),
      maxTokens: resolved.maxTokens ?? null,
    }
    if (locked) {
      trace?.({ ...traceLine, temperature: canSend ? temperature : null, locked: true })
      if (canSend) return { ...resolved, temperature }
      const { temperature: _dropped, ...rest } = resolved
      return rest
    }
    const accept = sendable && resolved.temperature === undefined
    trace?.({ ...traceLine, temperature: accept ? temperature : resolved.temperature ?? null })
    if (!accept) {
      // Thinking requests must never carry a temperature. The harness persists
      // the first request's temperature in the session header, so even the
      // default (auto) path has to strip it once thinking is on.
      if (resolved.temperature !== undefined && !sendable) {
        const { temperature: _dropped, ...rest } = resolved
        return rest
      }
      return resolved
    }
    return { ...resolved, temperature }
  })

  // Provider-reported usage per session powers `/chat savings`. The waterfall
  // wants a synchronous handler that returns the stream, so the wrapper is an
  // async generator, not an `async` function.
  ctx.on('llm/stream', (payload, next) => {
    const stream = next()
    const sessionId = payload?.sessionId
    return (async function* () {
      for await (const chunk of stream) {
        if (chunk?.type === 'usage' && chunk.usage !== undefined) {
          addUsage(sessionId, chunk.usage)
          trace?.({ via: 'llm/usage', input: chunk.usage.inputTokens ?? 0, output: chunk.usage.outputTokens ?? 0 })
        }
        yield chunk
      }
    })()
  })
}

/**
 * The `web` service whose providers the two chat tools use. The preset mounts
 * an isolated `web` runtime pinned to `deepseek-official`, so the shim keeps
 * the user's global Web settings untouched. `webSearchProvider: 'inherit'` is
 * the escape hatch for people who deliberately configured their own provider:
 * it walks to the root context and uses the global runtime instead.
 *
 * @param {any} ctx Preset-scoped Cordis context.
 * @param {{ webSearchProvider: 'deepseek-official' | 'inherit' }} options
 * @returns {any}
 */
function webRuntime(ctx, options) {
  if (options.webSearchProvider !== 'inherit') return ctx.web
  try {
    const root = ctx.root
    const inherited = root?.get?.('web')
    return inherited ?? ctx.web
  } catch {
    return ctx.web
  }
}
/**
 * Start a new DeepSeek chat without thinking, but only on the first turn and
 * only while the session has not recorded a reasoning level. The harness seeds
 * a fresh session with the adapter default (`high`) before the UI shows any
 * choice, so "no recorded level" is the signal that nothing was chosen yet.
 *
 * @param {any} agent Agent created under this preset.
 * @param {number | undefined} turn Turn that claimed the message.
 * @param {(message: string) => void} warn
 * @param {((line: Record<string, unknown>) => void) | undefined} trace
 */
function defaultToNonThinking(agent, turn, warn, trace) {
  try {
    const current = agent?.model?.current?.()
    const applied = turn === 1
      && current !== undefined
      && current.reasoningEffort === undefined
      && isDeepSeekProvider(current.provider)
      && typeof current.model === 'string'
    trace?.({ via: 'agent/inbox/claimed', turn: turn ?? null, current: current ?? null, applied })
    if (!applied) return
    agent.model.select({ provider: current.provider, model: current.model, reasoningEffort: 'off' })
  } catch (error) {
    warn(`could not default the reasoning effort: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/**
 * Mask every globally registered tool for the whole preset scope.
 *
 * A preset cannot unregister another plugin's rows, and those tools are
 * registered globally, so the preset's own scope is where they can be hidden:
 * every agent under it inherits the restriction, and the first request is
 * already covered.
 *
 * @param {any} ctx Preset-scoped Cordis context.
 * @param {(message: string) => void} warn
 * @param {((line: Record<string, unknown>) => void) | undefined} trace
 */
function maskGlobalTools(ctx, warn, trace) {
  try {
    const tools = ctx?.tools
    if (tools === undefined) {
      trace?.({ via: 'maskGlobalTools:no-service' })
      return
    }
    applyScopeRestriction(tools, 'maskGlobalTools', warn, trace, [...CHAT_TOOL_NAMES, ATTACHMENT_TOOL_NAME], { emptyAllow: false })
  } catch (error) {
    trace?.({ via: 'maskGlobalTools:error', message: error instanceof Error ? error.message : String(error) })
    warn(`could not mask global tools: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/**
 * Restrict one tool scope to the names this plugin owns.
 *
 * Engines differ in what a scope restriction can express:
 *
 * - 0.2.2-rc.5 and 0.3 validate an `allow` list against the *inherited* names
 *   of the scope, so a scope that registers its own chat tools rejects them.
 *   A restriction only filters what the scope inherits, never its own
 *   registrations, which is why an empty `allow` list still keeps those tools.
 * - 0.2.1 and the DSH Go builds have no `tools.definitions`, so a deny list
 *   cannot be derived there.
 * - 0.3 replaced `definitions()` with `getAll()`, dropped `when` on
 *   `register`, and still refuses `run_code` in either list.
 *
 * The order below keeps every engine covered: `allow` with our own names first
 * (right for an agent scope, and for the DSH Go builds), then the empty allow
 * list when the caller asks for it, then a deny list of everything the scope
 * can enumerate that is not ours. An engine that lists nothing still gets the
 * empty allow list as a last resort: a 0.3 preset scope has no selected root at
 * mount time, so `getAll()` throws there, but an empty allow list needs no
 * names and still hides every inherited tool.
 *
 * @param {any} tools Tool service from a preset or agent scope.
 * @param {string} via Trace tag of the calling helper.
 * @param {(message: string) => void} warn
 * @param {((line: Record<string, unknown>) => void) | undefined} trace
 * @param {readonly string[]} allow Tool names this scope may keep.
 * @param {{ emptyAllow?: boolean, denyFallback?: boolean }} [fallbacks] Which later strategies may replace a failed allow-own.
 */
function applyScopeRestriction(tools, via, warn, trace, allow, { emptyAllow = false, denyFallback = true } = {}) {
  try {
    const dispose = tools.restrict({ allow: [...allow] })
    trace?.({ via, mode: 'allow-own', allow: [...allow] })
    return dispose
  } catch (error) {
    trace?.({ via: `${via}:allow-own-failed`, message: error instanceof Error ? error.message : String(error) })
  }
  if (emptyAllow && allow.length > 0) {
    const dispose = restrictToNothing(tools, via, trace)
    if (dispose !== null) return dispose
  }
  if (!denyFallback) return
  const known = toolNames(tools)
  if (known === null) {
    trace?.({ via: `${via}:no-enumeration` })
    const dispose = restrictToNothing(tools, via, trace)
    if (dispose !== null) return dispose
    warn('could not mask inherited tools: this engine lists no tools and rejected an empty allow list')
    return
  }
  const keep = new Set([...CHAT_TOOL_NAMES, ATTACHMENT_TOOL_NAME])
  const deny = known.filter((name) => !keep.has(name) && name !== RUN_CODE_NAME)
  trace?.({ via, mode: 'deny-rest', known: known.length, deny })
  if (deny.length === 0) return
  try {
    return tools.restrict({ deny })
  } catch (error) {
    trace?.({ via: `${via}:deny-failed`, message: error instanceof Error ? error.message : String(error) })
  }
  /** @type {Array<() => void>} */
  const disposers = []
  for (const name of deny) {
    try {
      disposers.push(tools.restrict({ deny: [name] }))
    } catch {
      warn(`could not restrict tool "${name}"`)
    }
  }
  return () => { for (const dispose of disposers) dispose() }
}

/**
 * Hide every inherited tool with an empty allow list. The scope's own
 * registrations stay visible, so the chat tools keep working.
 *
 * @param {any} tools Tool service.
 * @param {string} via Trace tag.
 * @param {((line: Record<string, unknown>) => void) | undefined} trace
 * @returns {(() => void) | null} The restriction disposer, or null when the engine rejects it.
 */
function restrictToNothing(tools, via, trace) {
  try {
    const dispose = tools.restrict({ allow: [] })
    trace?.({ via, mode: 'allow-none' })
    return typeof dispose === 'function' ? dispose : () => {}
  } catch (error) {
    trace?.({ via: `${via}:allow-none-failed`, message: error instanceof Error ? error.message : String(error) })
    return null
  }
}

/**
 * Name every tool a scope can see, across engine generations.
 *
 * @param {any} tools Tool service.
 * @returns {string[] | null} Names, or null when this engine lists no tools.
 */
function toolNames(tools) {
  try {
    if (typeof tools.definitions === 'function') {
      return tools.definitions().map((/** @type {any} */ definition) => definition.name)
    }
  } catch {
    /* fall through to getAll */
  }
  try {
    if (typeof tools.getAll === 'function') {
      // 0.3 asks for a scope key, an opaque object minted by the engine, so a
      // plugin can only request the unscoped view. A preset scope with no
      // selected root throws here and the caller falls back to an empty allow
      // list instead.
      return tools.getAll().map((/** @type {any} */ definition) => definition.name)
    }
  } catch {
    /* no enumeration on this engine */
  }
  return null
}

/**
 * Mask every tool this agent currently inherits from the global tool set.
 *
 * `tools.restrict` needs an agent scope and only affects inherited global
 * registrations, which is exactly the leak: rows in other plugins and bundles
 * register tools globally, and no preset list can remove them.
 *
 * @param {any} agent Agent created under this preset.
 * @param {(message: string) => void} warn
 * @param {((line: Record<string, unknown>) => void) | undefined} trace
 * @param {(agent: any) => { web: boolean }} stateOf Session state for this agent.
 */
function stripTools(agent, warn, trace, stateOf) {
  try {
    const tools = agent?.ctx?.tools
    if (tools === undefined) {
      trace?.({ via: 'stripTools:no-service' })
      return
    }
    const allow = []
    if (stateOf(agent).web) allow.push(...CHAT_TOOL_NAMES)
    // An upload in the current user message is the only reason to expose a
    // file-reading tool; the next text-only message builds an empty list again.
    if (turnAttachments(agent).size > 0) allow.push(ATTACHMENT_TOOL_NAME)
    return applyScopeRestriction(tools, 'stripTools', warn, trace, allow, { emptyAllow: true })
  } catch (error) {
    trace?.({ via: 'stripTools:error', message: error instanceof Error ? error.message : String(error) })
    warn(`could not restrict tools: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/**
 * Record one JSON line for diagnosis. Never message bodies.
 *
 * @param {string} file Absolute JSONL path.
 * @param {Record<string, unknown>} line
 * @param {(message: string) => void} warn
 */
function writeTrace(file, line, warn) {
  try {
    appendFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), ...line })}\n`, 'utf8')
  } catch (error) {
    warn(`trace write failed: ${error instanceof Error ? error.message : String(error)}`)
  }
}
