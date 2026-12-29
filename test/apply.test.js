import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { apply } from '../src/index.js'
import { webToolDefinitions } from '../src/webtools.js'
import { CONCISE_PROMPT, CREATIVE_PROMPT, WEB_TONE_PROMPT, localDate } from '../src/prompts.js'

/** The tone prompt as the plugin renders it: date prefix plus the body. */
const dated = body => `今天是${localDate()}。${body}`

const previousHome = process.env.DSH_HOME
const testRoot = mkdtempSync(join(tmpdir(), 'chat-mode-apply-'))
after(() => {
  if (previousHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = previousHome
  rmSync(testRoot, { recursive: true, force: true })
})

/**
 * Build a fake preset context that records what the plugin registers.
 *
 * @param {Record<string, unknown>} [config]
 * @param {{ attachments?: { fileHostPath: () => string }, setRoot?: (root: any) => void, traceFile?: string, presetNames?: string[], rejectPresetAllow?: boolean, rejectPresetBatch?: boolean, presetDefinitionsThrows?: boolean, presetGetAllOnly?: boolean, presetGetAllThrows?: boolean, presetGetAllNames?: string[], presetOwnNamesUnknown?: boolean }} [extra]
 * @param {{ context?: (entry: any) => () => void, getContextOrder?: (name: string) => number | undefined }} [contextApi]
 */
function harness(config = {}, extra = {}, contextApi = {}) {
  /** @type {Array<any>} */
  const sections = []
  /** @type {Map<string, any>} */
  const listeners = new Map()
  /** @type {Array<any>} */
  const presetRestrictions = []
  /** @type {Array<any>} */
  const commands = []
  /** @type {Array<{ definition: any, options: any }>} */
  const registeredTools = []
  /** @type {Array<() => void>} */
  const cleanups = []
  /** @type {string[]} */
  const warnings = []
  let suppressed = 0
  process.env.DSH_HOME = mkdtempSync(join(testRoot, 'home-'))
  const presetNames = extra.presetNames ?? []
  const ctx = {
    get: key => key === 'attachments' ? extra.attachments : undefined,
    logger: { warn(message) { warnings.push(message) } },
    systemPrompt: {
      ...contextApi,
      section(section) {
        sections.push(section)
        return () => {}
      },
      suppressRuntimeContext() {
        suppressed += 1
        return () => {}
      },
    },
    commands: {
      register(definition) {
        commands.push(definition)
        return () => {}
      },
    },
    web: {
      async search() {
        return { sources: [], truncated: false }
      },
      async fetch() {
        return { url: 'https://example.com', statusCode: 200, body: { kind: 'text', content: 'ok' }, truncated: false }
      },
    },
    tools: {
      setRoot: extra.setRoot,
      ...(extra.presetGetAllOnly === true ? {} : {
        definitions: () => {
          if (extra.presetDefinitionsThrows === true) throw new Error('tools service not ready')
          return presetNames.map((name) => ({ name }))
        },
      }),
    getAll: () => {
      // A 0.3 preset scope selects no root at mount time, so its enumeration
      // throws until an agent picks one.
      if (extra.presetGetAllThrows === true) throw new Error('no tool registry selected for this scope')
      return (extra.presetGetAllNames ?? presetNames).map((name) => ({ name }))
    },
    restrict: (filter) => {
      if (extra.presetDefinitionsThrows === true) throw new Error('tools service not ready')
      if (extra.rejectPresetAllow === true && filter.allow !== undefined) throw new Error('allow not supported')
      // The 0.3 engine validates the names in `allow`, not the list itself:
      // our own registrations are not inherited, but an empty list is valid.
      if (extra.presetOwnNamesUnknown === true && (filter.allow?.length ?? 0) > 0) throw new Error('tools.restrict() names unknown inherited tool')
        if (extra.rejectPresetBatch === true && (filter.deny?.length ?? 0) > 1) throw new Error('reserved name')
        if (filter.deny?.includes('run_code') === true) throw new Error('reserved PTC program entry')
        presetRestrictions.push(filter)
        return () => {}
      },
      register: (definition, options) => {
        registeredTools.push({ definition, options })
        return () => {}
      },
    },
    effect(run) {
      const cleanup = run()
      if (typeof cleanup === 'function') cleanups.push(cleanup)
      return () => {}
    },
    on(name, listener) {
      listeners.set(name, listener)
    },
  }
  apply(ctx, {
    ...config,
    ...(extra.traceFile === undefined ? {} : { traceFile: extra.traceFile }),
  })
  const command = (/** @type {string} */ name) => commands.find((entry) => entry.name === name)
  const run = (/** @type {string} */ name, /** @type {any} */ agent, /** @type {string} */ rawInput) => {
    const entry = command(name)
    assert.ok(entry !== undefined, `command /${name} should be registered`)
    return entry.handler({ agent, rawInput })
  }
  return {
    sections, listeners, presetRestrictions, commands, registeredTools, run, warnings, suppressed: () => suppressed,
    dispose: () => { for (const cleanup of cleanups.reverse()) cleanup() },
  }
}

let agentCounter = 0

/**
 * @param {{ provider?: string, model?: string, reasoningEffort?: string, names?: string[], rejectBatch?: boolean, rejectAllow?: boolean, sessionId?: string, definitionsThrows?: boolean, getAll?: string[] }} [options]
 */
function fakeAgent({ provider = 'deepseek-account', model = 'deepseek-flash', reasoningEffort, names = [], rejectBatch = false, rejectAllow = false, sessionId = `session-test-${++agentCounter}`, definitionsThrows = false, getAll } = {}) {
  const selections = []
  /** @type {Array<{ deny?: readonly string[], allow?: readonly string[] }>} */
  const restrictions = []
  /** @type {Set<{ deny?: readonly string[], allow?: readonly string[] }>} */
  const activeRestrictions = new Set()
  /** @type {{ provider: string, model: string, reasoningEffort?: string }} */
  let selection = { provider, model, ...(reasoningEffort === undefined ? {} : { reasoningEffort }) }
  const agent = {
    session: { id: sessionId },
    model: {
      current: () => selection,
      select: (next) => {
        selections.push(next)
        selection = next
      },
    },
    ctx: {
      tools: {
        ...(getAll === undefined ? {
          definitions: () => {
            if (definitionsThrows) throw new Error('tools service not ready')
            return names.map((name) => ({ name }))
          },
        } : { getAll: () => getAll.map((name) => ({ name })) }),
        restrict: (filter) => {
          if (definitionsThrows) throw new Error('tools service not ready')
          if (rejectAllow && (filter.allow?.length ?? 0) > 0) throw new Error('allow not supported')
          if (filter.deny?.includes('run_code') === true) throw new Error('reserved PTC program entry')
          if (rejectBatch && (filter.deny?.length ?? 0) > 1) throw new Error('reserved name')
          restrictions.push(filter)
          activeRestrictions.add(filter)
          return () => { activeRestrictions.delete(filter) }
        },
      },
    },
  }
  return { agent, selections, restrictions, activeRestrictions }
}

/**
 * @param {any[]} sections
 * @param {any} agent
 * @returns {string}
 */
function sectionText(sections, agent) {
  const text = sections[0].text
  return typeof text === 'function' ? text({ agent }) : text
}

test('rc.4 preset root filters agent-local tools for both declaration and dispatch', () => {
  /** @type {any} */
  let root
  let detach = () => {}
  const local = { name: 'cua_run_code' }
  const first = { visible: [local] }
  const second = { visible: [local] }
  const { registeredTools } = harness({}, { setRoot(registry) {
    root = registry
    detach = registry.include({
      get: (name, scope) => scope.visible.find(tool => tool.name === name),
      getAll: scope => scope.visible,
    })
  } })
  assert.deepEqual(root.getAll(first), [])
  assert.equal(root.get('cua_run_code', first), undefined)
  const chat = registeredTools.map(entry => entry.definition)
  first.visible.push(...chat, { name: 'another_local_tool' })
  assert.deepEqual(root.getAll(first), chat)
  for (const tool of chat) assert.equal(root.get(tool.name, first), tool)
  assert.equal(root.get('web_search', second), undefined)
  assert.deepEqual(root.getAll(second), [])
  first.visible.splice(1)
  assert.deepEqual(root.getAll(first), [])
  detach()
  assert.deepEqual(root.getAll(first), [])
})

test('registers one complete tone section with an agent-aware text function', () => {
  const { sections, suppressed } = harness()
  assert.equal(sections.length, 1)
  assert.equal(sections[0].name, 'chat-mode:prompt')
  assert.equal(sections[0].complete, true)
  assert.equal(typeof sections[0].text, 'function')
  assert.equal(sectionText(sections, fakeAgent().agent), dated(WEB_TONE_PROMPT))
  assert.equal(suppressed(), 1)
})

test('Chat makes only the working directory optional and releases its override on unload', () => {
  const scoped = new Map()
  const h = harness({}, {}, {
    getContextOrder: name => name === 'WORKING_DIRECTORY' ? 42 : undefined,
    context(entry) {
      scoped.set(entry.name, entry)
      return () => { scoped.delete(entry.name) }
    },
  })
  assert.equal(h.suppressed(), 1)
  assert.deepEqual([...scoped.keys()], ['working-directory:current'])
  const directory = scoped.get('working-directory:current')
  assert.equal(directory.order, 42)
  assert.equal(directory.required, false)
  assert.equal(directory.text, '')
  h.dispose()
  assert.equal(scoped.size, 0)
})

test('hosts without a directory order keep the usual runtime suppression', () => {
  const context = () => assert.fail('cannot register without a valid order')
  for (const api of [{}, { context }, { context, getContextOrder: () => undefined }, { context, getContextOrder: () => NaN }]) {
    const h = harness({}, {}, api)
    assert.equal(h.suppressed(), 1)
    assert.deepEqual(h.warnings, [])
    h.dispose()
  }
})

test('a conflicting directory registration warns and leaves ordinary chat suppression active', () => {
  const h = harness({}, {}, {
    getContextOrder: () => 100,
    context() { throw new Error('already registered') },
  })
  assert.ok(h.warnings.some(message => message.includes('working-directory:current')))
  assert.equal(h.suppressed(), 1)
  assert.equal(sectionText(h.sections, fakeAgent().agent), dated(WEB_TONE_PROMPT))
})

test('custom tone placeholders are literal text even when they look like host variables', () => {
  const h = harness()
  const agent = fakeAgent().agent
  const prompt = 'Keep {{model}}, {{example}} and {{示例}} as written.'
  h.run('tone', agent, 'custom ' + prompt)
  assert.equal(sectionText(h.sections, agent), prompt)
  assert.equal(h.sections[0].interpolate, false)
  const configured = harness({ promptMode: 'custom', customPrompt: prompt })
  assert.equal(sectionText(configured.sections, fakeAgent().agent), prompt)
  assert.equal(configured.sections[0].interpolate, false)
})

test('an empty prompt mode still registers the complete section with empty text', () => {
  const { sections } = harness({ promptMode: 'empty' })
  assert.equal(sectionText(sections, fakeAgent().agent), '')
})

test('tone and temperature are per session', () => {
  const h = harness()
  const a = fakeAgent().agent
  const b = fakeAgent().agent
  assert.equal(sectionText(h.sections, a), dated(WEB_TONE_PROMPT))
  h.run('tone', a, 'concise')
  assert.equal(sectionText(h.sections, a), dated(CONCISE_PROMPT))
  assert.equal(sectionText(h.sections, b), dated(WEB_TONE_PROMPT))
  h.run('tone', b, 'creative')
  assert.equal(sectionText(h.sections, b), dated(CREATIVE_PROMPT))
})

test('a session keeps its tone when the prompt is rendered from another agent wrapper', () => {
  const h = harness()
  const first = fakeAgent({ sessionId: 'session-isolation-a' }).agent
  const other = fakeAgent({ sessionId: 'session-isolation-b' }).agent
  h.run('tone', first, 'concise')
  // Commands and the system-prompt callback can be handed different wrapper
  // objects for the same session; the tone must follow the session, not identity.
  const sameSession = fakeAgent({ sessionId: 'session-isolation-a' }).agent
  assert.equal(sectionText(h.sections, sameSession), dated(CONCISE_PROMPT))
  assert.equal(sectionText(h.sections, other), dated(WEB_TONE_PROMPT))
  assert.equal(sectionText(h.sections, first), dated(CONCISE_PROMPT))
})

test('/tone custom requires text and stores it', () => {
  const h = harness()
  const agent = fakeAgent().agent
  const missing = h.run('tone', agent, 'custom')
  assert.match(missing.text, /custom 需要/u)
  const set = h.run('tone', agent, 'custom 你是简洁的助手')
  assert.match(set.text, /custom/u)
  assert.equal(sectionText(h.sections, agent), '你是简洁的助手')
})

test('mounting restricts the preset scope to the chat tools', () => {
  const { presetRestrictions } = harness({}, { presetNames: ['bash', 'read', 'mcp__x__y'] })
  assert.deepEqual(presetRestrictions, [{ allow: ['web_search', 'web_fetch', 'read_attachment'] }])
})

test('a preset whose allow list the runtime rejects falls back to a deny list', () => {
  const { presetRestrictions } = harness({}, { presetNames: ['code', 'read'], rejectPresetAllow: true })
  // An empty allow list here would also filter out the two tools this plugin
  // registered in the same scope, so the preset denies what it can enumerate.
  assert.deepEqual(presetRestrictions, [{ deny: ['code', 'read'] }])
})

test('a preset whose enumeration lists nothing needs no restriction', () => {
  const { presetRestrictions } = harness({}, { presetGetAllOnly: true, presetOwnNamesUnknown: true, presetNames: [] })
  assert.deepEqual(presetRestrictions, [])
})

test('an agent scope falls back to an empty allow list when allow-own is rejected', () => {
  const { listeners, run } = harness()
  const agent = fakeAgent({ names: ['bash', 'read'], rejectAllow: true })
  run('web', agent.agent, 'on')
  listeners.get('agent/created')({ agent: agent.agent, source: 'startup' })
  assert.deepEqual(agent.restrictions, [{ allow: [] }])
})

test('a preset keeps only the chat tools; an agent keeps them only while web is on', async () => {
  const withOwn = harness({}, { presetNames: ['bash', 'web_search', 'web_fetch'] })
  assert.deepEqual(withOwn.presetRestrictions, [{ allow: ['web_search', 'web_fetch', 'read_attachment'] }])

  const { listeners, run } = harness()
  const agent = fakeAgent({ names: ['web_search', 'web_fetch', 'other'] })
  listeners.get('agent/created')({ agent: agent.agent, source: 'startup' })
  // Web off: an empty allow list is what keeps the request tool-free on engines
  // whose `register` ignores the `when` option (0.2.1).
  assert.deepEqual(agent.restrictions, [{ allow: [] }])
  run('web', agent.agent, 'on')
  await listeners.get('agent/pre-step')({ agent: agent.agent }, () => Promise.resolve({ kind: 'enter', messages: [] }))
  assert.deepEqual(agent.restrictions, [{ allow: [] }, { allow: ['web_search', 'web_fetch'] }])
  assert.deepEqual(listeners.size > 0, true)
})

test('registered tools declare object schemas with only mandatory inputs required', () => {
  const { registeredTools } = harness()
  const schemas = Object.fromEntries(registeredTools.map(({ definition }) => [definition.name, definition.parameters]))
  for (const [name, key] of Object.entries({ web_search: 'queries', web_fetch: 'url', read_attachment: 'attachment_id' })) {
    const schema = schemas[name]
    assert.equal(schema.type, 'object', name)
    assert.deepEqual(schema.required, [key])
    assert.equal(schema.properties[key].required, undefined)
  }
  assert.equal(schemas.web_search.properties.queries.type, 'array')
  assert.equal(schemas.web_search.properties.queries.items.type, 'string')
  assert.equal(schemas.web_fetch.properties.url.type, 'string')
  assert.equal(schemas.read_attachment.properties.attachment_id.type, 'string')
  assert.equal(schemas.read_attachment.properties.offset.type, 'number')
  assert.equal(schemas.read_attachment.properties.limit.type, 'number')
})

test('the web tools stay hidden until /web on, and only those two are added', () => {
  const h = harness()
  assert.deepEqual(h.registeredTools.map((entry) => entry.definition.name), ['web_search', 'web_fetch', 'read_attachment'])
  const agent = fakeAgent().agent
  const when = h.registeredTools[0].options.when
  assert.equal(when({ agent }), false)
  h.run('web', agent, 'on')
  assert.equal(when({ agent }), true)
  h.run('web', agent, 'off')
  assert.equal(when({ agent }), false)
})

test('agent creation and later steps mask every tool the agent still inherits', async () => {
  const { listeners } = harness()
  const created = fakeAgent({ names: ['late-tool', 'later-tool'] })
  listeners.get('agent/created')({ agent: created.agent, source: 'startup' })
  assert.deepEqual(created.restrictions, [{ allow: [] }])

  const stepped = fakeAgent({ names: ['late-tool'] })
  const decision = { kind: 'enter', messages: [] }
  const result = await listeners.get('agent/pre-step')({ agent: stepped.agent }, () => Promise.resolve(decision))
  assert.deepEqual(stepped.restrictions, [{ allow: [] }])
  assert.equal(result, decision)
})

test('an upload exposes only read_attachment for that turn, and the next text-only turn removes it', async () => {
  const { listeners } = harness()
  const agent = fakeAgent({ names: ['bash', 'read', 'read_attachment'] })
  const fileMessage = {
    role: 'user',
    content: [
      { type: 'text', text: 'summarize this' },
      { type: 'file', attachment: { attachmentId: 'sha256:bb', name: 'b.txt', bytes: 2 } },
    ],
  }
  const projected = await listeners.get('agent/pre-step')(
    { agent: agent.agent },
    () => Promise.resolve({ kind: 'enter', messages: [fileMessage] }),
  )
  assert.deepEqual(agent.restrictions.at(-1), { allow: ['read_attachment'] })
  assert.equal(projected.messages[0].content.some((block) => block.type === 'file'), false)
  assert.match(projected.messages[0].content.at(-1).text, /attachment_id="sha256:bb"/u)
  assert.doesNotMatch(projected.messages[0].content.at(-1).text, /Read that path with your file tools/u)

  const followUp = { role: 'user', content: [{ type: 'text', text: 'thanks' }] }
  await listeners.get('agent/pre-step')(
    { agent: agent.agent },
    () => Promise.resolve({ kind: 'enter', messages: [fileMessage, { role: 'assistant', content: [{ type: 'text', text: 'ok' }] }, followUp] }),
  )
  assert.deepEqual(agent.restrictions.at(-1), { allow: [] })
})

test('web access and an upload share one allow list without leaking anything else', async () => {
  const { listeners, run } = harness()
  const agent = fakeAgent({ names: ['bash', 'web_search', 'web_fetch', 'read_attachment'] })
  run('web', agent.agent, 'on')
  const message = {
    role: 'user',
    content: [{ type: 'file', attachment: { attachmentId: 'sha256:cc', name: 'c.docx', bytes: 4 } }],
  }
  await listeners.get('agent/pre-step')(
    { agent: agent.agent },
    () => Promise.resolve({ kind: 'enter', messages: [message] }),
  )
  assert.deepEqual(agent.restrictions.at(-1), { allow: ['web_search', 'web_fetch', 'read_attachment'] })
})

test('default thinking applies to the first turn of a fresh session only', () => {
  const { listeners } = harness()
  const claimed = listeners.get('agent/inbox/claimed')
  const first = fakeAgent()
  claimed({ agent: first.agent, turn: 1 })
  assert.deepEqual(first.selections, [{ provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'off' }])
  const later = fakeAgent()
  claimed({ agent: later.agent, turn: 2 })
  assert.deepEqual(later.selections, [])
  const chosen = fakeAgent({ reasoningEffort: 'high' })
  claimed({ agent: chosen.agent, turn: 1 })
  assert.deepEqual(chosen.selections, [])
})

test('temperature follows /temp and the creative default', async () => {
  const h = harness({ temperature: 1, creativeTemperature: 1.3 })
  const request = h.listeners.get('agent/request')
  const next = async () => ({ provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'off', maxTokens: 100 })

  const plain = fakeAgent({ reasoningEffort: 'off' })
  assert.equal((await request({ agent: plain.agent }, next)).temperature, 1)

  h.run('temp', plain.agent, '0.4')
  assert.equal((await request({ agent: plain.agent }, next)).temperature, 0.4)

  const creative = fakeAgent({ reasoningEffort: 'off' })
  h.run('tone', creative.agent, 'creative')
  assert.equal((await request({ agent: creative.agent }, next)).temperature, 1.3)

  h.run('temp', creative.agent, 'off')
  assert.equal((await request({ agent: creative.agent }, next)).temperature, undefined)

  const thinking = fakeAgent({ reasoningEffort: 'high' })
  const high = async () => ({ ...await next(), reasoningEffort: 'high' })
  assert.equal((await request({ agent: thinking.agent }, high)).temperature, undefined)
})

test('/temp overrides a temperature already pinned in the request header', async () => {
  const h = harness({ temperature: 1 })
  const request = h.listeners.get('agent/request')
  // After the first request the harness keeps `temperature` in the persisted
  // request header, so a stale value comes back on every later request.
  const next = async () => ({ provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'off', maxTokens: 100, temperature: 1 })
  const agent = fakeAgent({ reasoningEffort: 'off' })

  assert.equal((await request({ agent: agent.agent }, next)).temperature, 1, 'the row default respects the pinned value')

  h.run('temp', agent.agent, '0.3')
  assert.equal((await request({ agent: agent.agent }, next)).temperature, 0.3, 'an explicit /temp wins')

  h.run('temp', agent.agent, 'off')
  const off = await request({ agent: agent.agent }, next)
  assert.equal('temperature' in off, false, '/temp off drops the pinned value')
})

test('commands return the success result shape the gateway accepts', () => {
  const h = harness()
  const agent = fakeAgent().agent
  for (const [name, input] of [['chat', 'help'], ['tone', 'concise'], ['temp', '0.8'], ['web', 'on']]) {
    const result = h.run(name, agent, input)
    assert.equal(result.kind, 'success', `/${name} should return kind success`)
    assert.equal(typeof result.text, 'string')
    assert.ok(result.text.length > 0)
  }
})

test('/chat savings uses the final message even if its stream contains multiple usage frames', async () => {
  const h = harness({ savingsBaseline: 1000 })
  const agent = fakeAgent({ sessionId: 'session-x' }).agent
  await h.listeners.get('agent/request')({ agent }, async () => agent.model.current())
  const usage = { inputTokens: 300, cacheReadTokens: 80, cacheWriteTokens: 20, outputTokens: 20 }
  h.listeners.get('session/event')(agent.session, {
    type: 'assistant/message', data: { usage, stream: [{ type: 'usage', usage: { inputTokens: 300 } }, { type: 'usage', usage }] },
  })
  const savings = h.run('chat', agent, 'savings')
  assert.match(savings.text, /1 次请求/u)
  assert.match(savings.text, /省下约 600/u)
})

test('failed saves and invalid command arguments return errors, not success receipts', () => {
  const h = harness()
  const { agent } = fakeAgent()
  mkdirSync(join(process.env.DSH_HOME ?? '', 'chat-mode.json'))
  for (const [name, raw] of [['chat', 'save'], ['chat', 'typo'], ['web', 'maybe'], ['temp', 'hot'], ['tone', 'custom'], ['tone', 'creative extra']]) {
    assert.equal(h.run(name, agent, raw).kind, 'error', name + ' ' + raw)
  }
})

test('/temp explains that a numeric choice is not sent on a thinking turn', () => {
  const h = harness()
  const { agent } = fakeAgent({ reasoningEffort: 'high' })
  assert.match(h.run('temp', agent, '0.4').text, /思考关闭/u)
})

test('/think off does not promise to send a disabled temperature', async () => {
  const h = harness()
  const { agent } = fakeAgent()
  h.run('temp', agent, 'off')
  assert.match((await h.run('think', agent, 'off')).text, /不发送 temperature/u)
})

test('/chat save writes the current session into the user override file', () => {
  const h = harness()
  const agent = fakeAgent().agent
  h.run('tone', agent, 'concise')
  h.run('temp', agent, '0.7')
  h.run('web', agent, 'on')
  const saved = h.run('chat', agent, 'save')
  assert.match(saved.text, /chat-mode\.json/u)
  const file = join(process.env.DSH_HOME ?? '', 'chat-mode.json')
  const parsed = JSON.parse(readFileSync(file, 'utf8'))
  assert.equal(parsed.promptMode, 'concise')
  assert.equal(parsed.temperature, 0.7)
  assert.equal(parsed.webSearch, true)
})

test('a trace file records the mount mask, the usage and the request', async () => {
  const dir = mkdtempSync(join(testRoot, 'trace-'))
  const file = join(dir, 'trace.jsonl')
  const h = harness({}, { traceFile: file, presetNames: ['bash'] })
  const claimed = fakeAgent()
  h.listeners.get('agent/inbox/claimed')({ agent: claimed.agent, turn: 1 })
  const off = fakeAgent({ reasoningEffort: 'off' })
  const next = async () => ({ provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'off', maxTokens: 100 })
  const result = await h.listeners.get('agent/request')({ agent: off.agent }, next)
  assert.equal(result.temperature, 1)

  h.listeners.get('session/event')(off.agent.session, {
    type: 'assistant/message', data: { usage: { inputTokens: 7, outputTokens: 1 } },
  })

  const lines = readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.parse(line))
  assert.equal(lines[0].via, 'apply')
  assert.equal(lines.find((line) => line.via === 'maskGlobalTools')?.mode, 'allow-own')
  assert.equal(lines.find((line) => line.via === 'agent/inbox/claimed')?.applied, true)
  assert.equal(lines.find((line) => line.via === 'llm/usage')?.input, 7)
  const requestLine = lines.find((line) => line.via === 'agent/request')
  assert.equal(requestLine?.temperature, 1)
})

test('a 0.2.2-rc.1 engine without claimed events still masks tools and sends temperature', async () => {
  // rc.1 never dispatches `agent/inbox/claimed`; the plugin must keep working
  // through `agent/created` / `agent/pre-step` / `agent/request` alone.
  const h = harness()
  const created = fakeAgent({ names: ['late-tool'] })
  h.listeners.get('agent/created')({ agent: created.agent, source: 'startup' })
  assert.deepEqual(created.restrictions, [{ allow: [] }])

  const stepped = fakeAgent({ names: ['late-tool', 'web_search'], reasoningEffort: 'off' })
  const decision = { kind: 'enter', messages: [] }
  const passed = await h.listeners.get('agent/pre-step')({ agent: stepped.agent }, () => Promise.resolve(decision))
  assert.equal(passed, decision)
  assert.deepEqual(stepped.restrictions, [{ allow: [] }])

  const request = h.listeners.get('agent/request')
  const next = async () => ({ provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'off', maxTokens: 100 })
  assert.equal((await request({ agent: stepped.agent }, next)).temperature, 1)
})

test('a tools service that throws while masking does not break the preset', () => {
  const h = harness({}, { presetDefinitionsThrows: true })
  const agent = fakeAgent({ definitionsThrows: true })
  assert.doesNotThrow(() => h.listeners.get('agent/created')({ agent: agent.agent, source: 'startup' }))
  assert.deepEqual(agent.restrictions, [])
  assert.doesNotThrow(() => h.listeners.get('agent/pre-step')({ agent: agent.agent }, () => undefined))
})

test('/web on only exposes the two tools to the session that enabled it', () => {
  const h = harness()
  const enabled = fakeAgent().agent
  const other = fakeAgent().agent
  const when = h.registeredTools[0].options.when
  h.run('web', enabled, 'on')
  assert.equal(when({ agent: enabled }), true)
  assert.equal(when({ agent: other }), false)
})

test('/think keeps the temperature out of thinking requests even when /temp pinned one', async () => {
  const h = harness({ temperature: 1 })
  const request = h.listeners.get('agent/request')
  const next = async () => ({ provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high', maxTokens: 100, temperature: 1 })
  const agent = fakeAgent({ reasoningEffort: 'high' })

  h.run('temp', agent.agent, '0.8')
  assert.equal('temperature' in (await request({ agent: agent.agent }, next)), false, 'thinking requests never carry a temperature')

  await h.run('think', agent.agent, 'off')
  assert.deepEqual(agent.selections.at(-1), { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'off' })
  const offNext = async () => ({ provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'off', maxTokens: 100, temperature: 1 })
  assert.equal((await request({ agent: agent.agent }, offNext)).temperature, 0.8, 'non-thinking keeps the pinned temperature')
})

test('/think strips a temperature the harness persisted in the request header', async () => {
  const h = harness({ temperature: 1 })
  const request = h.listeners.get('agent/request')
  // No `/temp` pin: the header value comes from the previous (non-thinking) turn.
  const next = async () => ({ provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high', maxTokens: 100, temperature: 1 })
  const agent = fakeAgent({ reasoningEffort: 'high' })

  const thinking = await request({ agent: agent.agent }, next)
  assert.equal('temperature' in thinking, false, 'thinking turns must not send a temperature at all')

  const offAgent = fakeAgent({ reasoningEffort: 'off' })
  const off = await request({ agent: offAgent.agent }, async () => ({ provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'off', maxTokens: 100, temperature: 1 }))
  assert.equal(off.temperature, 1, 'non-thinking turns keep the header temperature')
})

test('the client-only patch row is a no-op in the host plane', () => {
  const h = harness({ clientOnly: true }, { presetNames: ['bash', 'list_agents'] }, {
    getContextOrder: () => 100,
    context() { return assert.fail('the root row must not register a directory override') },
  })

  assert.equal(h.suppressed(), 0)
  assert.deepEqual(h.warnings, [])
  assert.equal(h.sections.length, 0, 'no prompt section is registered twice')
  assert.equal(h.listeners.size, 0, 'no agent listener is added by the client row')
  assert.equal(h.commands.length, 0, 'commands stay owned by the preset row')
  assert.equal(h.registeredTools.length, 0, 'web tools stay owned by the preset row')
})


test('leaving Chat releases only that session mask when the agent scope is reused', () => {
  const h = harness()
  const a = fakeAgent({ sessionId: 'switch-to-ptc' })
  const b = fakeAgent({ sessionId: 'remain-in-chat' })
  h.listeners.get('agent/created')({ agent: a.agent })
  h.listeners.get('agent/created')({ agent: b.agent })
  assert.equal(a.activeRestrictions.size, 1)
  h.listeners.get('agent-preset/selected')('switch-to-ptc', 'ptc')
  assert.equal(a.activeRestrictions.size, 0)
  assert.equal(b.activeRestrictions.size, 1)
  h.listeners.get('agent-preset/selected')('remain-in-chat', 'chat-mode')
  assert.equal(b.activeRestrictions.size, 1)
})

test('web toggles replace intersecting masks and later steps keep one active mask', async () => {
  const h = harness()
  const a = fakeAgent()
  h.listeners.get('agent/created')({ agent: a.agent })
  assert.deepEqual([...a.activeRestrictions], [{ allow: [] }])
  h.run('web', a.agent, 'on')
  const next = () => Promise.resolve({ kind: 'enter', messages: [] })
  for (let i = 0; i < 3; i++) {
    await h.listeners.get('agent/pre-step')({ agent: a.agent }, next)
  }
  assert.deepEqual([...a.activeRestrictions], [{ allow: ['web_search', 'web_fetch'] }])
  assert.equal(a.restrictions.length, 2, 'unchanged allow lists are reused')
  h.run('web', a.agent, 'off')
  await h.listeners.get('agent/pre-step')({ agent: a.agent }, next)
  assert.deepEqual([...a.activeRestrictions], [{ allow: [] }])
})

test('agent disposal and plugin unload release owned masks', () => {
  const h = harness()
  const a = fakeAgent()
  const b = fakeAgent()
  h.listeners.get('agent/created')({ agent: a.agent })
  h.listeners.get('agent/created')({ agent: b.agent })
  h.listeners.get('agent/disposed')({ agent: a.agent })
  assert.equal(a.activeRestrictions.size, 0)
  assert.equal(b.activeRestrictions.size, 1)
  h.dispose()
  assert.equal(b.activeRestrictions.size, 0)
})

test('session disposal and plugin unload also retire the last attachment and restrictions', () => {
  for (const event of ['session/disposed', 'unload', 'unavailable tools']) {
    const h = harness()
    const { agent, activeRestrictions } = fakeAgent({ definitionsThrows: event === 'unavailable tools' })
    const message = { role: 'user', content: [{ type: 'file', attachment: { attachmentId: 'old' } }] }
    h.listeners.get('agent/inbox/claimed')({ agent, turn: 1, message })
    const tool = h.registeredTools.find(entry => entry.definition.name === 'read_attachment')
    assert.ok(tool?.options.when({ agent }))
    if (event === 'unload') h.dispose()
    else h.listeners.get('session/disposed')(agent.session)
    assert.equal(activeRestrictions.size, 0)
    assert.equal(tool?.options.when({ agent }), false)
  }
})

test('/tone keeps custom text out of command history and preserves it when saved', () => {
  const h = harness()
  const { agent } = fakeAgent()
  assert.equal(h.commands.find(item => item.name === 'tone').recordInput, false)
  const prompt = 'Format:\n  - A  B\n  - C'
  const result = h.run('tone', agent, 'custom ' + prompt)
  assert.equal(result.kind, 'success')
  assert.ok(!result.text.includes(prompt))
  assert.equal(sectionText(h.sections, agent), prompt)
  assert.equal(h.run('chat', agent, 'save').kind, 'success')
  const file = join(process.env.DSH_HOME ?? '', 'chat-mode.json')
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).customPrompt, prompt)
})

test('returning to Chat rebuilds the mask on the next step', async () => {
  const h = harness()
  const a = fakeAgent({ sessionId: 'round-trip' })
  h.listeners.get('agent/created')({ agent: a.agent })
  h.listeners.get('agent-preset/selected')('round-trip', 'ptc')
  assert.equal(a.activeRestrictions.size, 0)
  await h.listeners.get('agent/pre-step')({ agent: a.agent }, () => Promise.resolve({ kind: 'enter', messages: [] }))
  assert.deepEqual([...a.activeRestrictions], [{ allow: [] }])
})


test('a 0.3 preset scope masks by deny because its own names are not inherited', () => {
  const h = harness({}, {
    presetNames: ['web_search', 'web_fetch', 'read_attachment', 'bash', 'read', 'run_code'],
    presetGetAllOnly: true,
    presetOwnNamesUnknown: true,
  })
  assert.deepEqual(h.presetRestrictions, [{ deny: ['bash', 'read'] }])
})

test('a cancelled pre-step cannot restore an attachment or restriction after disposal', async () => {
  const h = harness()
  const { agent, activeRestrictions } = fakeAgent()
  const controller = new AbortController()
  const message = { role: 'user', content: [{ type: 'file', attachment: { attachmentId: 'old' } }] }
  const decision = { kind: 'enter', messages: [message] }
  h.listeners.get('agent/inbox/claimed')({ agent, turn: 1, message })
  const pending = h.listeners.get('agent/pre-step')({ agent, signal: controller.signal }, async () => decision)
  controller.abort()
  h.listeners.get('agent/disposed')({ agent })
  assert.equal(await pending, decision)
  assert.equal(activeRestrictions.size, 0)
  const tool = h.registeredTools.find(entry => entry.definition.name === 'read_attachment')
  assert.equal(tool?.options.when({ agent }), false)
})

test('switching presets while awaiting the host cannot restore a mask or count non-Chat usage', async () => {
  const h = harness()
  const { agent, activeRestrictions } = fakeAgent({ reasoningEffort: 'off' })
  const message = { role: 'user', content: [{ type: 'file', attachment: { attachmentId: 'a' } }] }
  const decision = { kind: 'enter', messages: [message] }
  const config = agent.model.current()
  h.listeners.get('agent/inbox/claimed')({ agent, turn: 1, message })
  const step = h.listeners.get('agent/pre-step')({ agent }, async () => decision)
  const request = h.listeners.get('agent/request')({ agent }, async () => config)
  h.listeners.get('agent-preset/selected')(agent.session.id, 'standard')
  assert.equal(await step, decision)
  assert.equal(activeRestrictions.size, 0)
  assert.equal(await request, config)
  h.listeners.get('session/event')(agent.session, { type: 'assistant/message', data: { usage: { inputTokens: 15 } } })
  assert.match(h.run('chat', agent, 'savings').text, /还没有请求记录/u)
})

test('inlining skips a cancelled file read and never starts the next file', async () => {
  const controller = new AbortController()
  let reads = 0
  const h = harness({}, { attachments: { fileHostPath() {
    reads++
    controller.abort(new Error('user cancelled'))
    return join(testRoot, 'not-present')
  } } })
  const { agent } = fakeAgent()
  const content = ['one', 'two'].map(attachmentId => ({ type: 'file', attachment: { attachmentId } }))
  const decision = { kind: 'enter', messages: [{ role: 'user', content }] }
  const result = await h.listeners.get('agent/pre-step')({ agent, signal: controller.signal }, async () => decision)
  assert.equal(result, decision)
  assert.equal(reads, 1)
})

test('a new claim while awaiting the host does not replace the earlier upload with a namesake', async () => {
  const h = harness()
  const { agent } = fakeAgent()
  const file = name => ({ role: 'user', content: [{ type: 'file', attachment: { attachmentId: 'same', name } }] })
  const message = file('older.txt')
  const decision = { kind: 'enter', messages: [message] }
  const claim = h.listeners.get('agent/inbox/claimed')
  claim({ agent, turn: 1, message })
  const step = h.listeners.get('agent/pre-step')({ agent }, async () => decision)
  claim({ agent, turn: 2, message: file('new.txt') })
  assert.equal(await step, decision)
})

test('a 0.3 preset scope with no selected root masks with an empty allow list', () => {
  // At mount time the preset has no root registry, so getAll() throws and a
  // deny list cannot be named. The empty allow list needs no names and still
  // hides every inherited tool.
  const h = harness({}, {
    presetNames: ['bash', 'read'],
    presetGetAllOnly: true,
    presetGetAllThrows: true,
    presetOwnNamesUnknown: true,
  })
  assert.deepEqual(h.presetRestrictions, [{ allow: [] }])
})

test('web tools are registered without when on an engine that ignores the option', () => {
  // 0.3 takes one argument and drops the second silently, so a conditional
  // registration there would be permanent. The agent mask is the gate instead.
  const h = harness({}, { presetGetAllOnly: true })
  assert.deepEqual(h.registeredTools.map((entry) => entry.definition.name), ['web_search', 'web_fetch', 'read_attachment'])
  for (const entry of h.registeredTools) assert.equal(entry.options, undefined)
})

test('agent/request never rewrites the routing fields', async () => {
  const h = harness({ temperature: 1 })
  const request = h.listeners.get('agent/request')
  const agent = fakeAgent({ reasoningEffort: 'off' })
  const next = async () => ({
    provider: 'deepseek-account',
    model: 'deepseek-flash',
    reasoningEffort: 'off',
    maxTokens: 100,
  })

  const kept = await request({ agent: agent.agent }, next)
  assert.equal(kept.provider, 'deepseek-account')
  assert.equal(kept.model, 'deepseek-flash')
  assert.equal(kept.reasoningEffort, 'off')
  assert.equal(kept.maxTokens, 100)
  assert.equal(kept.temperature, 1)

  // The locked branch replaces the temperature, never the resolved route.
  const thinking = fakeAgent({ reasoningEffort: 'high' })
  h.run('temp', thinking.agent, '0.3')
  const locked = await request({ agent: thinking.agent }, async () => ({
    provider: 'deepseek-account',
    model: 'deepseek-reasoner',
    reasoningEffort: 'high',
    maxTokens: 64,
    temperature: 1,
  }))
  assert.equal(locked.provider, 'deepseek-account')
  assert.equal(locked.model, 'deepseek-reasoner')
  assert.equal(locked.reasoningEffort, 'high')
  assert.equal(locked.maxTokens, 64)
  assert.equal('temperature' in locked, false, 'a thinking route never carries the pinned temperature')
})

test('a 0.3 agent scope keeps its allow list without definitions()', () => {
  const h = harness()
  const agent = fakeAgent({ getAll: ['bash', 'web_search', 'run_code'] })
  h.run('web', agent.agent, 'on')
  h.listeners.get('agent/created')({ agent: agent.agent })
  assert.deepEqual(agent.restrictions, [{ allow: ['web_search', 'web_fetch'] }])
})

test('definitions() wins over getAll() when both are available', () => {
  const h = harness({}, {
    presetNames: ['bash'],
    presetGetAllNames: ['bash', 'grep'],
    rejectPresetAllow: true,
  })
  assert.deepEqual(h.presetRestrictions, [{ deny: ['bash'] }])
})

test('/chat follows the model seat after a previous /think command', async () => {
  const h = harness()
  const { agent } = fakeAgent()
  await h.run('think', agent, 'high')
  agent.model.select({ ...agent.model.current(), reasoningEffort: 'off' })
  assert.match(h.run('chat', agent, '').text, /thinking=off/)
})

test('a null model selection is safe even when tracing a dropped header temperature', async () => {
  const file = join(mkdtempSync(join(testRoot, 'log-')), 'request.jsonl')
  const h = harness({}, { traceFile: file })
  const agent = { ...fakeAgent().agent, model: { current: () => null } }
  const request = h.listeners.get('agent/request')
  const response = await request({ agent }, async () => ({ model: 'model', temperature: 1 }))
  assert.equal('temperature' in response, false)
  const log = JSON.parse(readFileSync(file, 'utf8').trim().split('\n').at(-1) ?? '{}')
  assert.equal(log.modelKeys, null)
  assert.equal(log.temperature, null)
})

test('/web and /chat report the same provider without hardcoded fees or token counts', () => {
  for (const webSearchProvider of ['inherit', 'deepseek-official']) {
    const h = harness({ webSearchProvider })
    const { agent } = fakeAgent()
    const status = h.run('chat', agent, '').text
    const receipt = h.run('web', agent, 'on').text
    assert.match(receipt, /^联网已开启：.*web_search.*web_fetch/u)
    assert.equal(receipt.split('\n').at(-1), status.split('\n').at(-1))
    assert.match(receipt, webSearchProvider === 'inherit' ? /跟随宿主/u : /deepseek-official/u)
    assert.doesNotMatch(receipt, /免按次费|¥|455/u)
    assert.match(h.run('web', agent, 'off').text, /^联网已关闭：/u)
  }
})

test('rc.2 uses the prepared effort even if the next selection has changed', async () => {
  const h = harness()
  const { agent } = fakeAgent({ reasoningEffort: 'off' })
  const request = h.listeners.get('agent/request')
  const off = agent.model.current()
  const high = { ...off, reasoningEffort: 'high', temperature: 0.3 }
  assert.equal('temperature' in await request({ agent }, async () => high), false)
  assert.equal('temperature' in await request({ agent }, async () => ({ provider: off.provider, model: off.model })), false)
  agent.model.select(high)
  assert.deepEqual(await request({ agent }, async () => off), { ...off, temperature: 1 })
})

test('auto and tone changes replace our persisted temperature but respect other overrides', async () => {
  const h = harness()
  const { agent } = fakeAgent({ reasoningEffort: 'off' })
  const request = h.listeners.get('agent/request')
  let header = agent.model.current()
  const turn = async () => {
    header = await request({ agent }, async () => header)
    return header['temperature']
  }
  h.run('temp', agent, '0.3')
  assert.equal(await turn(), 0.3)
  h.run('temp', agent, 'auto')
  assert.equal(await turn(), 1)
  h.run('tone', agent, 'creative')
  assert.equal(await turn(), 1.28)
  h.run('tone', agent, 'web')
  assert.equal(await turn(), 1)
  Object.assign(header, { temperature: 0.7 })
  assert.equal(await turn(), 0.7)
})

test('explicit /think auto survives the first claim and rejected selection leaves the old pin intact', async () => {
  const h = harness()
  const { agent } = fakeAgent()
  await h.run('think', agent, 'auto')
  h.listeners.get('agent/inbox/claimed')({ agent, turn: 1 })
  assert.equal(agent.model.current().reasoningEffort, undefined)
  assert.match(h.run('chat', agent, '').text, /thinking=适配器默认/u)
  await h.run('think', agent, 'high')
  agent.model.select = () => { throw new Error('rejected') }
  const rejected = await h.run('think', agent, 'off')
  assert.equal(rejected.kind, 'error')
  assert.match(h.run('chat', agent, '').text, /thinking=high（pin）/u)
})

test('the host plugin and the pinned web runtime share the same isolated Cordis group', () => {
  const patch = readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  const web = patch.split('          - id: chat-web\n')[1]?.split('\n          - id: ')[0]
  assert.ok(web)
  assert.match(web, /isolate:\n +web: true/)
  assert.match(web, /searchProvider: deepseek-official/)
  assert.match(web, /^              - id: chat-mode\n +name: dsh-plugin-chat-mode$/m)
})

test('web_search stops before issuing another query after cancellation', async () => {
  const controller = new AbortController()
  const calls = []
  const [search] = webToolDefinitions({ async search({ query }) {
    calls.push(query)
    controller.abort()
    return { sources: [] }
  } })
  await assert.rejects(search.execute({ queries: ['first', 'second'] }, { signal: controller.signal }), { name: 'AbortError' })
  assert.deepEqual(calls, ['first'])
})

test('rc.2 web_search pins the request provider across queries and passes cancellation through', async () => {
  const calls = []
  const [search] = webToolDefinitions({ async search(args, signal) {
    calls.push({ args, signal })
    return { sources: [], truncated: false }
  } })
  const { signal } = new AbortController()
  let reads = 0
  const agent = { session: { requestContext: () => ({ provider: ++reads === 1 ? 'current' : 'future' }) } }
  await search.execute({ queries: ['first', 'second'] }, { agent, signal })
  await search.execute({ queries: ['legacy'] }, { signal })
  assert.deepEqual(calls, [
    { args: { query: 'first', maxResults: 10, llmProvider: 'current' }, signal },
    { args: { query: 'second', maxResults: 10, llmProvider: 'current' }, signal },
    { args: { query: 'legacy', maxResults: 10 }, signal },
  ])
})

test('rc.2 counts only committed assistant usage, including cache, once per step', async () => {
  const h = harness()
  const { agent } = fakeAgent({ reasoningEffort: 'off' })
  const { session } = agent
  await h.listeners.get('agent/request')({ agent }, async () => agent.model.current())
  const usage = { inputTokens: 70, cacheReadTokens: 20, cacheWriteTokens: 10, outputTokens: 2, totalTokens: 102, reasoningTokens: 1 }
  const savings = () => h.run('chat', agent, 'savings').text
  assert.match(savings(), /还没有请求记录/u)
  const publish = h.listeners.get('session/event')
  publish(session, { type: 'assistant/attempt', data: { usage } })
  publish(session, { type: 'assistant/message', data: {} })
  publish({ id: 'other' }, { type: 'assistant/message', data: { usage } })
  assert.match(h.run('chat', { session: { id: 'other' } }, 'savings').text, /还没有请求记录/u)
  publish(session, { type: 'assistant/message', seq: 10, data: { usage } })
  publish(session, { type: 'assistant/message', seq: 11, data: { usage } })
  h.listeners.get('agent-preset/selected')(session.id, 'standard')
  publish(session, { type: 'assistant/message', seq: 12, data: { usage } })
  assert.match(savings(), /2 次请求，输入 200 tokens，输出 4 tokens/u)
  h.listeners.get('session/disposed')(session)
  assert.match(savings(), /还没有请求记录/u)
})
