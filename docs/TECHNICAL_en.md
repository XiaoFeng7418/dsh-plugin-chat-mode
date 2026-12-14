English | [简体中文](TECHNICAL.md)

# Technical notes

For readers who want the implementation details, want to explain a difference, or want to verify the request shape themselves. For everyday use see [README](../README_en.md).

## How it works

- The **preset** comes from `preset-chat-mode` (`config.id: chat-mode`) in `cordis.patch.yml`. It skips the usual work tools. The plugin exposes web and attachment tools based on the session and the current message.
- **The system prompt is replaced wholesale.** The `chat-mode` row registers a `complete: true` system-prompt section; after `assemble()` it becomes the only section, so the harness identity, engineering rules and persona paragraphs are all dropped. Its `text` is a function that reads session state from `context.agent`, which is how one section serves different tones per session. In the `empty` tone the text is `''`, and the serialized `system` field disappears entirely.
- **Environment snapshot.** `suppressRuntimeContext()` drops OS / git / cwd / file-tree context. Content that other plugins inject as **user messages** (workspace reminders, memory blocks) is outside this plugin's reach and still appears.
- **Inherited tools** are filtered at the preset and agent levels with `tools.restrict`. The plugin tries `allow` first, then an explicit `deny` list or an empty `allow` list. Tools registered directly on individual agents can remain visible on some engines.
- **Temperature.** The `agent/request` waterfall adds `temperature` to the resolved call config. It is only sent on non-thinking requests; when thinking is on it is stripped even if a temperature was pinned. That hook is marked deprecated upstream ("no replacement API" for per-request controls); if a future release removes it the option silently becomes a no-op instead of breaking chat.
- **Compaction.** The preset mounts the standard `compaction-basic` backend; it only runs under context pressure and never adds text to ordinary turns.
- **No default preset is modified.** New loader/preset ids (`preset-chat-mode` / `chat-mode`) are used because a Cordis patch replaces a same-id row wholesale rather than merging.
- **Installation.** `dsh plugin add` records the package in the profile dependencies and `dsh.profile.bundles`; the bundle's `dsh.bundle.patch` points at `cordis.patch.yml`, and the loader inserts the `preset-chat-mode` row at startup.

## Request shape

Approximate for the same message with empty history:

| Field | Standard mode | Chat mode (`web-tone`) |
| --- | --- | --- |
| `system` | several KB of workflow rules + environment snapshot | a short Chinese prompt asking for replies in the user’s language |
| `tools` | ~20–103 schemas depending on installed plugins | web and attachment tools as needed, possibly `[]` when none are present |
| `thinking` | `enabled`, effort `high` by default | `disabled` by default |
| `temperature` | absent (provider default) | `1` |
| `max_tokens` | the harness' configured cap | the same cap (this plugin does not change it) |

With `promptMode: "empty"` the `system` field is absent as well.

`web-tone`, `concise` and `creative` prepend the local date as `今天是YYYY-MM-DD。` by default. This string stays the same throughout the local day. Use `includeDate: false` to omit it. `empty` and `custom` never add the date.

### Engine differences (`rc.1` / `rc.5` / `0.3`)

| Behaviour | `rc.5` (desktop) | `rc.1` (pinned by DSH Go) | `0.3` (`dsh-v0.3.0-alpha.1` through `dsh-v0.3.0-rc.1`) |
| --- | --- | --- | --- |
| Body with no tools | still emits an empty `"tools": []` (about 15 bytes, no schemas — produced by the engine's `dsh-llm` layer, not removable by a plugin) | same | same |
| Global tool mask | `allow` narrowed to this mode's web and attachment tools | as left | a preset scope can never `allow` its own names (the engine validates against the *inherited* list), so that path fails and the mask falls back to **deny enumeration**, denying every non-chat tool by name; at mount time the scope has no selected root, so `getAll()` throws and the mask falls back to **`allow: []`**, which needs no names and leaves the scope's own web/attachment tools visible |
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
| `includeDate` | `true` / `false` | `true` | Prefixes `web-tone` / `concise` / `creative` with `今天是YYYY-MM-DD。`; never added to `empty` or `custom` |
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
- Tone, temperature and web overrides live in memory. `/chat save` writes the tone, custom prompt, web setting and any explicit temperature choice. The host stores thinking effort with the selected model.

## Composer buttons and motion

The host loads `client.js` as a classic script. It registers with `window.__ModuleLoader__.load({ id, factory })` and reuses the host's React instance. A root loader row named `chat-mode-client` makes the client visible to the scanner. `clientOnly: true` skips agent initialization on that row.

- **Placement.** The component mounts in `conversation.input.left` when the `agentPreset` projection is `chat-mode`. Anchoring the buttons next to attachments keeps them still when the model selector changes width. A session key isolates pending actions and animations across conversations.
- **DeepThink.** `useSyncExternalStore` subscribes to the session model directory. The button reads `pending ?? current` and calls `directory.select()`. When a selection fails, the host clears `pending` and the previous level reappears.
- **Search.** A click calls `remote.commands.execute(sessionId, line, [])`. The client saves a change only when `ok` is true and `value.result.kind` is `success`. Typed `/web` and `/chat` commands use positional `command/executed(sessionId, name, result)` events. Help and error messages do not change the selection.
- **Cross-client sync.** The host has no live projection for web access. `localStorage` holds the last confirmed choice in this browser. Run `/chat` to refresh after restarting the host or changing the setting on another device.

`useIconMotion` uses the Web Animations API to interpolate SVG geometry in a 14 × 14 viewBox over 420 ms. The two orbits stay at ±45°. Each minor radius contracts from 3.36 to 1.73, with the minima about 100 ms apart. The core pulses separately. Three globe meridians shift their horizontal Bézier coordinates while the rim, equator and poles stay fixed. At 210 ms the central meridian is a visible straight line through the centre.

Changing direction reverses the current playheads. First paint, reduced motion and browsers without animation support all use the resting SVG attributes. Fully quit DSH, including the tray, after changing the client script so the host reloads the bundle.

## Why preset sub-rows are read-only in the UI

DSH's settings forms only cover volatile fields of active, uniquely addressable profile entries. Preset sub-rows belong to the preset definition: the plugin inventory shows them as provided by an agent preset and offers no form, which keeps a mode's behaviour from being silently overridden by local edits. Tune the mode through the user file instead.

## Attachments and images

`agent/pre-step` replaces file blocks on the current user message with readable text. `read_attachment` only accepts an `attachment_id` allowed for that message. It cannot take a filesystem path. The next text-only message clears the attachment list independently of web access or host tools.

| Kind | Handling |
| --- | --- |
| Image | The host and model process the original image block |
| Text, source code, CSV, etc. | The first 8,192 UTF-16 code units are inlined. Further reads take `offset` and `limit`, up to 32,768 code units at a time |
| DOCX | Read paragraphs and table text from `word/document.xml` with an 8 MiB decompression cap, then use the same paging rules |
| PDF, legacy `.doc` or other binaries | No text extraction. Convert the file, send a screenshot or use Standard |
| Files over 32 MiB | Skipped. Split the upload or use Standard |

Extracted text can appear in the conversation bubble and be available for follow-up questions. The plugin leaves prior messages unchanged.

## Known limits

- Content other plugins inject as **user messages** (workspace reminders, memory blocks) is outside this plugin's system-prompt scope and still appears; without such plugins it does not.
- Thinking being off by default is this plugin's choice, not a DSH limitation; set `defaultThinking: follow-ui` to follow the adapter default.
- The `empty` tone still triggers one small session-title request on the first message (DSH behaviour, ~64 max tokens), independent of this mode.
- A DSH build that composes the preset roster is required: the desktop/web UI works; `dsh headless` does not compose presets and cannot use it.
- On `0.2.2-rc.1` and `0.3.0-rc.1`, the nine agent-local tools (`list_agents`, `send_message`, `wait_agent`, `team_task_*`, …) cannot be removed by a plugin; the practical workaround is temporarily disabling `agent-teams`.

## Development

```sh
pnpm install
pnpm run typecheck   # tsc --noEmit + checkJs
pnpm test            # node:test
```

Re-mount after changes: `dsh plugin --profile <name> add /absolute/path/to/dsh-plugin-chat-mode`. Re-installing the same path in the desktop app asks for a restart; installing from a fresh directory reloads the running app.
