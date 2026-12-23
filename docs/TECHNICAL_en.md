English | [简体中文](TECHNICAL.md)

# Technical notes

For readers who want the implementation details, want to explain a difference, or want to verify the request shape themselves. For everyday use see [README](../README_en.md).

## How it works

- The **preset** comes from `preset-chat-mode` (`config.id: chat-mode`) in `cordis.patch.yml`. It skips the usual work tools. The plugin exposes web and attachment tools based on the session and the current message.
- **The system prompt is replaced wholesale.** The `chat-mode` row registers a `complete: true` system-prompt section; after `assemble()` it becomes the only section, so the harness identity, engineering rules and persona paragraphs are all dropped. Its `text` is a function that reads session state from `context.agent`, which is how one section serves different tones per session. In the `empty` tone the text is `''`, and the serialized `system` field disappears entirely.
- **Environment snapshot.** `suppressRuntimeContext()` drops OS / git / cwd / file-tree context. Content that other plugins inject as **user messages** (workspace reminders, memory blocks) is outside this plugin's reach and still appears.
- **Tool filtering** uses `tools.restrict` at both preset and agent scope. When Search or attachments change, the plugin releases the old agent restriction before applying the new one so the lists do not intersect. Switching away from Chat Mode, disposing of the agent or unloading the plugin releases the corresponding restrictions.
- **Temperature** follows the effort already resolved for this request in `agent/request`. Selecting the next model does not affect the current request. The plugin leaves `provider`, `model` and `reasoningEffort` unchanged.
- **Compaction.** The preset mounts the standard `compaction-basic` backend; it only runs under context pressure and never adds text to ordinary turns.
- **No default preset is modified.** New loader/preset ids (`preset-chat-mode` / `chat-mode`) are used because a Cordis patch replaces a same-id row wholesale rather than merging.
- **Installation.** `dsh plugin add` records the package in the profile dependencies and `dsh.profile.bundles`; the bundle's `dsh.bundle.patch` points at `cordis.patch.yml`, and the loader inserts the `preset-chat-mode` row at startup.

## Request shape

This example shows a first DeepSeek turn with empty history. Fields vary by model, adapter and installed plugins.

| Field | Standard mode | Chat mode (`web-tone`) |
| --- | --- | --- |
| `system` | several KB of workflow rules + environment snapshot | a short Chinese prompt asking for replies in the user’s language |
| `tools` | ~20–103 schemas depending on installed plugins | web and attachment tools as needed, possibly `[]` when none are present |
| `thinking` | Depends on the model and adapter | Defaults to `off` if no level was selected and the host emits `agent/inbox/claimed` |
| `temperature` | Depends on call settings | Defaults to `1` when thinking is known to be off |
| `max_tokens` | the harness' configured cap | the same cap (this plugin does not change it) |

With `promptMode: "empty"` the `system` field is absent as well.

`web-tone`, `concise` and `creative` prepend the local date as `今天是YYYY-MM-DD。` by default. This string stays the same throughout the local day. Use `includeDate: false` to omit it. `empty` and `custom` never add the date.

### Engine differences

The manifest declares `engines.dsh` as `>=0.2.2-rc.1 <0.4.0-0 || 0.4.0-alpha.1`. The marketplace and loader include prereleases when matching. The first range preserves DSH Go and 0.3 support; the second admits only the tested 0.4 preview. The v0.7.6 upper bound made alpha.1 skip the bundle before loading it. Update the plugin rather than granting an exemption.

We tested the `0.3.0-rc.4` runtime bundled with Windows Desktop and `0.4.0-alpha.1` from npm in separate Web profiles. Both hosts dispatched search, fetch and attachment paging with a synthetic model and simulated web responses. The third turn included a PNG, a UTF-16 CSV and a DOCX with tracked changes.

| Request | Tools | Names |
| --- | ---: | --- |
| Plain chat | 0 | None |
| Search on | 2 | `web_search`, `web_fetch` |
| Search on with an image and files | 3 | `web_search`, `web_fetch`, `read_attachment` |
| Next text-only turn with Search off | 0 | None |

Attachment access lasts one turn. Leaving Search on keeps the two web tools on the next text-only turn. The host may serialize an empty list as `"tools": []`.

- The preset calls `tools.setRoot()` directly, so it does not need the registry selector removed in alpha.1. Client injection retains `remote.commands` for older hosts. Cordis in alpha.1 normalizes that service key to `remote:commands`. Recheck this behavior and the composer slot on subsequent previews.
- rc.4 registers `cua_run_code` directly on the agent, bypassing inherited restrictions. When `tools.setRoot()` is available, a preset-local registry limits both declarations and dispatch to the three names above, subject to the current agent restrictions. Other presets are unaffected. Older hosts need no extra registry package.
- On older hosts without this API, agent-local team tools can remain visible. The earlier `0.3.0-rc.1` check showed nine extra tools.
- `0.2.2-rc.1` (DSH Go) can also retain team tools. It does not emit `agent/inbox/claimed`, so the plugin reads the current user message in `agent/pre-step`.
- `0.2.2-rc.5` supports `tools.definitions()` and registration with `when`. On `0.3`, the plugin enumerates tools with `tools.getAll()` and controls visibility with a per-agent `allow` list.

Both scopes try `allow` first. If the preset cannot allow its own names, the plugin builds a `deny` list or uses `allow: []` to hide inherited tools when enumeration fails. At agent scope it tries an empty list first if the requested list fails. Restrictions always exclude `run_code` from their lists.

### Coexisting with the official `chat` preset

DSH 0.3 ships its own chat mode: `packages/bundle/web-app/presets/chat.patch.yml` inserts the loader row `preset-chat` with preset id `chat`, and its plugins are `persona` (brand prefix, runtime context suppressed), `latest-reminder` (the date arrives as a user-role `<system-reminder>`), `tool-web` (search and fetch mounted when available) and `compaction-basic`. It targets imported DeepSeek account conversations but is selectable with an API key or a third-party model too — it just keeps the web tool set.

`agent-preset-registry.register()` throws on a duplicate preset id, so since v0.6.0 this plugin uses loader row `preset-chat-mode`, preset id `chat-mode` and the display name `Chat Mode (lightweight+)`, and can be installed next to the official `chat`.

## Thinking levels and temperature

Levels depend on the selected provider and model. When switching from `off`, the button prefers `high`, then the model’s default thinking level, then the first non-`off` level. Switching requires support for both `off` and a thinking level.

`/think on` explicitly requests `high`. When the host provides `resolveCallConfig`, `/think` validates the choice before calling `agent.model.select()`. Only the newest validation in a session can commit. Cancellation, model changes and unsupported levels leave the current selection intact. `/think auto` clears the explicit level and honours the adapter default even on the first turn.

A request may carry `temperature` when its resolved effort is `off`, or when effort is `auto` or unset and the matching provider and model explicitly report no thinking support. All other cases and `/temp off` strip any existing temperature. `/temp auto` and tone changes update the plugin’s previous value while preserving a different value from another source.

## Search and usage

`chat-mode` shares the isolated `chat-web` group with the `web` service. It uses `deepseek-official` search and `http` fetch by default. `webSearchProvider: "inherit"` uses the host’s root `web` service when available and falls back to the preset. `web_search` passes the current request’s provider as `llmProvider` to each query and stops issuing queries on cancellation.

`/chat savings` counts each Chat Mode step once, using the final `usage` reported in `assistant/message`. Input is `inputTokens + cacheReadTokens + cacheWriteTokens` and output is `outputTokens`. It skips `totalTokens` and `reasoningTokens` to avoid double counting, and excludes interim stream counts and title generation. The counters reset when the host disposes of the session.

Search runs up to 10 distinct queries in order and keeps up to 10 unique sources per query. A batch shares a budget of 20,000 UTF-16 units for provider content, prioritizing complete citation URLs. A failed query does not discard successful results. Cancellation stops waiting immediately, although an upstream provider may keep processing.

## Configuration

`~/.dsh/chat-mode.json` (`$DSH_HOME/chat-mode.json`) overrides the row config in `cordis.patch.yml`. Priority: built-in defaults → row config → user file. A missing file means pure defaults; broken JSON or invalid values only produce warnings and never disable the mode.

| Option | Values | Default | Effect |
| --- | --- | --- | --- |
| `promptMode` | `web-tone`, `empty`, `concise`, `creative`, `custom` | `web-tone` | System-prompt style |
| `customPrompt` | string | `""` | Used when `promptMode` is `custom` |
| `includeDate` | `true` / `false` | `true` | Prefixes `web-tone` / `concise` / `creative` with `今天是YYYY-MM-DD。`; never added to `empty` or `custom` |
| `temperature` | number `0`–`1.5`, or `null` | `1` | Default for non-creative tones. `null` disables this default |
| `creativeTemperature` | `0`–`1.5` | `1.28` | Used by the `creative` tone while the temperature is `auto` |
| `webSearch` | `true` / `false` | `false` | Allow web tools by default for new sessions |
| `webSearchProvider` | `deepseek-official` / `inherit` | `deepseek-official` | Search channel of the isolated preset runtime; `inherit` uses the host's global `web` settings |
| `savingsBaseline` | integer | `35967` | Standard input-token baseline used by `/chat savings` |
| `defaultThinking` | `off` / `follow-ui` | `off` | Turn thinking off on the first DeepSeek turn if no choice was made. `follow-ui` keeps the host selection |
| `traceFile` | path or `null` | `null` | Opt-in diagnostics, see below |

### Saving and recovery

- Use a UTF-8 JSON object, with or without a BOM. `/chat save` preserves unrelated keys and replaces the target via a temporary file in the same directory. Unparseable files are backed up as `chat-mode.json.<unique-id>.bak` first. Read, backup or write failures return an error. To recover, review and fix the backup, replace the settings file and restart DSH.
- On rc.4, `/tone` omits its arguments from `command/run`. A custom prompt is still sent to the model as a system prompt, may appear in host session records and is written to local settings by `/chat save`.
- Switching presets, disposing of an agent or session, or unloading the plugin clears its attachment list and tool restrictions.

### `traceFile` diagnostics

Paths beginning with `~/` or `~\` expand to the user's home directory. Other relative paths stay relative.

```json
{ "traceFile": "~/.dsh/chat-mode-trace.jsonl" }
```

Each line is a JSON object. `agent/inbox/claimed` records the first-turn default decision (the event is absent on `0.2.2-rc.1`), `agent/request` logs the resolved route, effort and temperature, and `llm/usage` records final input and output counts. Message bodies and system-prompt text are never recorded.

Check `request/header` in the session log for the model, tools and controls, and `system/message` for the system prompt.

### About the defaults

- `defaultThinking: off` applies to the first turn of a session with no recorded reasoning level, and only on DeepSeek routes; restored or continued sessions keep their recorded level, and a level you pick in the UI later wins.
- Tone, temperature and web overrides live in memory. `/chat save` writes the tone, custom prompt, web setting and any explicit temperature choice. The host stores thinking effort with the selected model.

## Composer buttons and motion

The host loads `client.js` as a classic script. It registers with `window.__ModuleLoader__.load({ id, factory })` and reuses the host's React instance. A root loader row named `chat-mode-client` makes the client visible to the scanner. `clientOnly: true` skips agent initialization on that row.

- **Placement.** The component mounts in `conversation.input.left` when the `agentPreset` projection is `chat-mode`. Anchoring the buttons next to attachments keeps them still when the model selector changes width. A session key isolates pending actions and animations across conversations.
- **Preset switches.** Outside Chat, the composer watches only the preset. It stops measuring the theme and listening to model and Search updates. On return it restores the theme and Search state before paint without replaying a click. Late requests cannot reapply Chat restrictions or count another preset's usage.
- **DeepThink.** `useSyncExternalStore` subscribes to the session model directory. The button reads `pending ?? current` and calls `directory.select()`. When a selection fails, the host clears `pending` and the previous level reappears.
- **Search.** A click calls `remote.commands.execute(sessionId, line, [])`. The client saves a change only when `ok` is true and `value.result.kind` is `success`. Typed `/web` and `/chat` commands use positional `command/executed(sessionId, name, result)` events. Help and error messages do not change the selection. A late click response cannot overwrite a newer confirmation.
- **Session switches.** Composers for the same session share pending Search changes, so remounts do not repeat a command. The in-memory cache keeps the last 256 confirmations, protecting active sessions and pending requests from eviction.
- **Cross-client sync.** The host has no live projection for web access. `localStorage` holds the last confirmed choice in this browser. Run `/chat` to refresh after restarting the host or changing the setting on another device.

`useIconMotion` uses the Web Animations API to interpolate SVG geometry in a 14 × 14 viewBox over 420 ms. The two orbits stay at ±45°. Each minor radius contracts from 3.36 to 1.73, with the minima about 100 ms apart. The core pulses separately. Three globe meridians shift their horizontal Bézier coordinates while the rim, equator and poles stay fixed. At 210 ms the central meridian is a visible straight line through the centre.

Changing direction reverses the current playheads. First paint, reduced motion and browsers without animation support all use the resting SVG attributes. Fully quit DSH, including the tray, after changing the client script so the host reloads the bundle.

## Why preset sub-rows are read-only in the UI

DSH's settings forms only cover volatile fields of active, uniquely addressable profile entries. Preset sub-rows belong to the preset definition: the plugin inventory shows them as provided by an agent preset and offers no form, which keeps a mode's behaviour from being silently overridden by local edits. Tune the mode through the user file instead.

## Attachments and images

`agent/pre-step` replaces file blocks on the current user message with readable text. `read_attachment` only accepts an `attachment_id` allowed for that message. It cannot take a filesystem path. The next text-only message clears the attachment list independently of web access or host tools.

The loader checks for cancellation between reads of at most 1 MiB. Inline text and paged reads both recheck the current message's attachment list before returning. A new upload invalidates pending results even when its file ID is unchanged.

| Kind | Handling |
| --- | --- |
| Image | The host and model process the original image block |
| Text, source code, CSV, etc. | The first 8,192 UTF-16 code units are inlined. Further reads take `offset` and `limit`, up to 32,768 code units at a time |
| DOCX | Read paragraphs and table text from `word/document.xml` with an 8 MiB decompression cap, then use the same paging rules |
| PDF, legacy `.doc` or other binaries | No text extraction. Convert the file, send a screenshot or use Standard |
| Files over 32 MiB | Skipped. Split the upload or use Standard |

Text supports UTF-8 and BOM-marked UTF-16 (LE or BE). Offsets are zero-based UTF-16 units. Page boundaries adjust to keep surrogate pairs together. Use the exact `offset` from the previous page; the final page has no continuation hint. The 8 MiB DOCX limit also applies to uncompressed document parts. Oversized parts are not returned as partial documents.

DOCX extraction reads only the main document. For common tracked edits, it keeps inserted and moved-to text and skips deleted and moved-from runs. It reads stored field results without copying or evaluating field instructions. Rows use line breaks and columns use tabs. This is plain text extraction, not a Word renderer or a redaction tool.

Extracted text can appear in the conversation bubble and be available for follow-up questions. The plugin leaves prior messages unchanged.

## Known limits

- Content other plugins inject as **user messages** (workspace reminders, memory blocks) is outside this plugin's system-prompt scope and still appears; without such plugins it does not.
- Thinking being off by default is this plugin's choice, not a DSH limitation; set `defaultThinking: follow-ui` to follow the adapter default.
- The `empty` tone still triggers one small session-title request on the first message (DSH behaviour, ~64 max tokens), independent of this mode.
- A DSH build that composes the preset roster is required: the desktop/web UI works; `dsh headless` does not compose presets and cannot use it.

## Development

```sh
pnpm install
pnpm run typecheck   # tsc --noEmit + checkJs
pnpm test            # node:test
```

Re-mount after changes: `dsh plugin --profile <name> add /absolute/path/to/dsh-plugin-chat-mode`. Re-installing the same path in the desktop app asks for a restart; installing from a fresh directory reloads the running app.
