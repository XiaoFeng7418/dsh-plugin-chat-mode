[English](TECHNICAL_en.md) | [简体中文](TECHNICAL.md)

# Technical notes

For readers who want the implementation details, want to explain a difference, or want to verify the request shape themselves. For everyday use see [README](../README_en.md).

## How it works

- **A mode is a preset row.** `cordis.patch.yml` inserts `preset-chat-mode` (`@deepseek-ai/dsh-agent-preset`, `config.id: chat-mode`). Its `plugins` list is everything the mode runs: it lists no `tool-*` rows, so the preset itself declares no tools.
- **The system prompt is replaced wholesale.** The `chat-mode` row registers a `complete: true` system-prompt section; after `assemble()` it becomes the only section, so the harness identity, engineering rules and persona paragraphs are all dropped. Its `text` is a function that reads session state from `context.agent`, which is how one section serves different tones per session. In the `empty` tone the text is `''`, and the serialized `system` field disappears entirely.
- **Environment snapshot.** `suppressRuntimeContext()` drops OS / git / cwd / file-tree context. Content that other plugins inject as **user messages** (workspace reminders, memory blocks) is outside this plugin's reach and still appears.
- **Zero tools is enforced twice.** Not declaring tools only removes the preset's own tools. Tools registered **globally** by deployment plugins (agent-teams, MCP, memory, retrieval) are masked at the preset scope with `tools.restrict({ deny })`, and masked again on each agent's first step for tools registered later. The deny list excludes this mode's own `web_search` / `web_fetch`.
- **Temperature.** The `agent/request` waterfall adds `temperature` to the resolved call config. It is only sent on non-thinking requests; when thinking is on it is stripped even if a temperature was pinned. That hook is marked deprecated upstream ("no replacement API" for per-request controls); if a future release removes it the option silently becomes a no-op instead of breaking chat.
- **Compaction.** The preset mounts the standard `compaction-basic` backend; it only runs under context pressure and never adds text to ordinary turns.
- **No default preset is modified.** New loader/preset ids (`preset-chat-mode` / `chat-mode`) are used because a Cordis patch replaces a same-id row wholesale rather than merging.
- **Install touches no `node_modules`.** `dsh plugin add` records the package in the profile dependencies and `dsh.profile.bundles`; the bundle's `dsh.bundle.patch` points at `cordis.patch.yml`, and the loader inserts the `preset-chat-mode` row at startup.

## Request shape

Approximate for the same message with empty history:

| Field | Standard mode | Chat mode (`web-tone`) |
| --- | --- | --- |
| `system` | several KB of workflow rules + environment snapshot | 61 characters (253 for the English tone line) |
| `tools` | ~20–103 schemas depending on installed plugins | absent (both `web-tone` and `empty`) |
| `thinking` | `enabled`, effort `high` by default | `disabled` by default |
| `temperature` | absent (provider default) | `1` |
| `max_tokens` | the harness' configured cap | the same cap (this plugin does not change it) |

With `promptMode: "empty"` the `system` field is absent as well.

The three filled tones (`web-tone`, `concise`, `creative`) start with

`Today is YYYY-MM-DD.` Day granularity only: the prefix is byte-identical for

the whole local day, so DeepSeek's prefix cache is not invalidated by the clock

and is rebuilt once per date change. Set `includeDate: false` to drop it;

`promptMode: empty` and `custom` never get it.

### Engine differences (`rc.1` / `rc.5` / `0.3`)

| Behaviour | `rc.5` (desktop) | `rc.1` (pinned by DSH Go) | `0.3` (`dsh-v0.3.0-alpha.1` onwards, latest `dsh-v0.3.0-rc.1`) |
| --- | --- | --- | --- |
| Body with no tools | still emits an empty `"tools": []` (about 15 bytes, no schemas — produced by the engine's `dsh-llm` layer, not removable by a plugin) | same | same |
| Global tool mask | `allow` narrowed to this mode's own two tools | as left | a preset scope can never `allow` its own names (the engine validates against the *inherited* list), so that path fails and the mask falls back to **deny enumeration**, denying every non-chat tool by name; at mount time the scope has no selected root, so `getAll()` throws and the mask falls back to **`allow: []`**, which needs no names and leaves the scope's own web/attachment tools visible |
| Tool enumeration | `tools.definitions()` | none (allow only) | `definitions()` was removed in favour of `tools.getAll(scope)`; the scope is an opaque engine key, so a plugin can only ask for the global view |
| `when` on `register` | supported | unsupported (registered unconditionally, hidden by `allow`) | unsupported: `register` takes one argument and drops the second silently; the plugin passes `when` only where `definitions()` exists (`rc.5`) and relies on the agent-level `allow` elsewhere |
| `agent-teams`' nine tools | registered globally, so `tools.restrict` removes them | registered on **each agent's own scope**; `tools.restrict` only affects global registrations by design, so they stay | same as rc.1 |
| `agent/inbox/claimed` | dispatched normally | **not dispatched**; v0.2.0 routes session overrides and the default non-thinking turn through `pre-step` / `request`, so it does not depend on it | still dispatched |
| Short-turn input | ~1.9K tokens | ~3.9K tokens (leftover scoped tools plus context injected by other plugins) | ~1.9K tokens |

One masking chain covers all three: `restrict({ allow })` first (it works on an agent scope and on DSH Go); when a preset scope rejects it, enumerate what the scope can see (`definitions()` then `getAll()`) and `deny` every name that is not ours; when even that fails (a 0.3 preset scope has no selected root at mount time), fall back to `restrict({ allow: [] })` — a restriction only filters inherited layers, so the scope's own web and attachment tools stay visible. `run_code` never enters either list because the engine rejects it. `agent/request` only sets `temperature` and never rewrites `provider` / `model` / `reasoningEffort` (the engine throws on those). The 0.3 claims here were checked against the `dsh-v0.3.0-rc.1` engine source.

### Coexisting with the official `chat` preset

DSH 0.3 ships its own chat mode: `packages/bundle/web-app/presets/chat.patch.yml` inserts the loader row `preset-chat` with preset id `chat`, and its plugins are `persona` (brand prefix, runtime context suppressed), `latest-reminder` (the date arrives as a user-role `<system-reminder>`), `tool-web` (search and fetch mounted when available) and `compaction-basic`. It targets imported DeepSeek account conversations but is selectable with an API key or a third-party model too — it just keeps the web tool set.

`agent-preset-registry.register()` throws on a duplicate preset id, so since v0.6.0 this plugin uses loader row `preset-chat-mode`, preset id `chat-mode` and the display name `Chat Mode (lightweight+)`, and can be installed next to the official `chat`.

## Thinking-level mapping

The DeepSeek Messages protocol has two thinking states; each level maps onto them (`@deepseek-ai/dsh-llm-deepseek/src/serialize.ts`):

```ts
effort = options.reasoningEffort
      ?? connection.defaults.reasoningEffort
      ?? (connection.defaults.thinking === 'disabled' ? 'off' : 'high')
```

| Level | Request fields |
| --- | --- |
| `off` | `thinking: { type: "disabled" }`, no `output_config` |
| `low` / `high` / `max` | `thinking: { type: "enabled" }` plus `output_config: { effort: "low" \| "high" \| "max" }` |

With nothing recorded the adapter defaults to `high`, the DeepSeek web client's deep-thinking level, so `/think on` matches that switch. A `temperature` is sent only on requests known not to think: always at the `off` level, and on `auto` / no recorded level only when the model catalog explicitly reports `supportsThinking === false`; an unknown capability keeps the strict rule (nothing sent) because the adapter then assumes thinking. `/think` writes the level through `agent.model.select()`, so it applies from the next turn.

## Configuration

`~/.dsh/chat-mode.json` (`$DSH_HOME/chat-mode.json`) overrides the row config in `cordis.patch.yml`. Priority: built-in defaults → row config → user file. A missing file means pure defaults; broken JSON or invalid values only produce warnings and never disable the mode.

| Option | Values | Default | Effect |
| --- | --- | --- | --- |
| `promptMode` | `web-tone`, `empty`, `concise`, `creative`, `custom` | `web-tone` | System-prompt style |
| `customPrompt` | string | `""` | Used when `promptMode` is `custom` |
| `includeDate` | `true` / `false` | `true` | Prefixes `web-tone` / `concise` / `creative` with `Today is YYYY-MM-DD.`; never added to `empty` or `custom` |
| `temperature` | number `0`–`1.5`, or `null` | `1` | Sent at `off`; on `auto` / no recorded level only when the catalog says `supportsThinking === false` (unknown sends nothing); `null` never sends one |
| `creativeTemperature` | `0`–`1.5` | `1.28` | Used by the `creative` tone while the temperature is `auto` |
| `webSearch` | `true` / `false` | `false` | Allow web tools by default for new sessions |
| `webSearchProvider` | `deepseek-official` / `inherit` | `deepseek-official` | Search channel of the isolated preset runtime; `inherit` uses the host's global `web` settings |
| `savingsBaseline` | integer | `35967` | Standard input-token baseline used by `/chat savings` |
| `defaultThinking` | `off` / `follow-ui` | `off` | Starts the first turn of a session without a recorded level with thinking off |
| `traceFile` | path or `null` | `null` | Opt-in diagnostics, see below |

### `traceFile` diagnostics

```json
{ "traceFile": "~/.dsh/chat-mode-trace.jsonl" }
```

Each line is a small JSON object: the mount (`via: apply`), the global tool mask (`via: maskGlobalTools`), a first-turn thinking decision (`via: agent/inbox/claimed`; absent on `rc.1`) and one per resolved model call (`via: agent/request`, with provider / model / effort / temperature / maxTokens). Message bodies and system-prompt text are never recorded.

For the request itself, a session log already carries the authoritative pieces: `request/header` (model, tools, controls) and `system/message` (the system prompt). Together with one trace line they show the complete shape without recording conversation content.

### About the defaults

- `defaultThinking: off` applies to the first turn of a session with no recorded reasoning level, and only on DeepSeek routes; restored or continued sessions keep their recorded level, and a level you pick in the UI later wins.
- The plugin reads the level on every request, so turning thinking on in the UI immediately stops temperature injection.
- Session switches live in memory; a DSH restart falls back to the configuration file, and `/chat save` persists them.

## The client half (the v0.3.0 composer toggles)

The browser cannot `import` plugin source: the host turns every package that declares `dsh.client` into a **classic script** (`document.createElement('script')`, not `type="module"`), so the file has to call `window.__ModuleLoader__.load({ id, factory })` itself. The factory runs the first time the module is materialised; `require('react')` comes from the browser module table, which is why no build step is needed.

Implementation notes:

- `client.js` is a classic script with no top-level `import` / `export` (either would be a syntax error and leave the slot empty forever).
- Only **real loader rows** are scanned; preset child rows are not. `cordis.patch.yml` therefore carries one extra root row, `chat-mode-client` (`config.clientOnly: true`), and the host half returns immediately for that flag so the preset never registers twice.
- Mount point: `ctx.slots.inject('conversation.input.right', () => ctx.slots.register({ name, id, order, inject(sessionId) { … } }, Component))`; `inject` is how a slot component receives session data.
- **Think** reads `modelDirectories.directoryFor(sessionId).store` — the same store as the model chip, hence the two stay in sync — and clicks go through `directory.select({ …, reasoningEffort })`.
- **Web** runs `ctx.remote.commands.execute(sessionId, '/web on' | '/web off', [])`, i.e. the local command, so a click never costs a model request. The button also remembers the intent in `localStorage`, because the host does not project "web allowed for this session" to the client.
- The component renders only while `sessions.binding(id).session.projections.faceOf('agentPreset')` is `chat-mode`; other presets get `null`, so work modes keep their composer.

Known gap: if another client runs `/web on|off` in the same session, this button catches up on the next `command/executed` or page reload; thinking always tracks the model store.

## Why preset sub-rows are read-only in the UI

DSH's settings forms only cover volatile fields of active, uniquely addressable profile entries. Preset sub-rows belong to the preset definition: the plugin inventory shows them as provided by an agent preset and offers no form, which keeps a mode's behaviour from being silently overridden by local edits. Tune the mode through the user file instead.

## Attachments and images (v0.4.0)

With no attachment on the current message the mode is unchanged: no `tools` field and **zero** attachment overhead. Only when the current user message carries an upload does that step gain one `read_attachment` schema (~85 tokens), and `agent/pre-step` replaces its `file` block with text in place.

| Kind | Path | Result |
| --- | --- | --- |
| Image (png/jpg/webp/gif) | Host-native vision, untouched here | Sent as an image block, ≤1024 tokens each |
| Plain text (txt/md/json/csv/source…) | Inlined when ≤8 KiB | The model reads it directly, no tool call |
| DOCX | Zero-dependency read of `word/document.xml` (`zlib.inflateRawSync`, 8 MiB per-part cap) | Paragraph and table text inlined, XML entities decoded |
| PDF / legacy `.doc` / other binaries | Not extracted; one honest note | Suggests a screenshot (native vision) or Standard mode |
| Large files (>8 KiB text or >32 MiB) | First 8 KiB inline, the rest via `read_attachment(offset, limit)` | The model pages through on demand |

Safety: the tool only accepts `attachment_id`s (`sha256:…`) from the **current** user message and never touches a path. While `/web on`, the allow list is `web_search` + `web_fetch` + `read_attachment`; every other tool (including `bash` and `working_directory`) stays invisible. The next text-only message clears the list, so the request returns to `toolCount: 0` immediately.

One visible side effect: to let the model read the upload, the current message's `file` block becomes text, so the transcript shows that extracted text (history is not rewritten). The reason is concrete — kept with the session, that text lets follow-up turns ("what did the third paragraph say?") work without a re-upload, and with an 8 KiB inline cap plus paged reads the size stays bounded. Send the same file in Standard mode when a pristine bubble matters more.

## Known limits

- Content other plugins inject as **user messages** (workspace reminders, memory blocks) is outside this plugin's system-prompt scope and still appears; without such plugins it does not.
- Thinking being off by default is this plugin's choice, not a DSH limitation; set `defaultThinking: follow-ui` to follow the adapter default.
- The `empty` tone still triggers one small session-title request on the first message (DSH behaviour, ~64 max tokens), independent of this mode.
- A DSH build that composes the preset roster is required: the desktop/web UI works; `dsh headless` does not compose presets and cannot use it.
- On `rc.1` the leftover nine tools (`list_agents`, `send_message`, `wait_agent`, `team_task_*`, …) cannot be removed by a plugin; the practical workaround is temporarily disabling `agent-teams`.

## Development

```sh
pnpm install
pnpm run typecheck   # tsc --noEmit + checkJs
pnpm test            # node:test
```

Re-mount after changes: `dsh plugin --profile <name> add /absolute/path/to/dsh-plugin-chat-mode`. Re-installing the same path in the desktop app asks for a restart; installing from a fresh directory reloads the running app.
