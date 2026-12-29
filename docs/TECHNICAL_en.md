English | [简体中文](TECHNICAL.md)

# Technical notes

For readers who want the implementation details, want to explain a difference, or want to verify the request shape themselves. For everyday use see [README](../README_en.md).

## How it works

- The **preset** comes from `preset-chat-mode` (`config.id: chat-mode`) in `cordis.patch.yml`. It skips the usual work tools. The plugin exposes web and attachment tools based on the session and the current message.
- **System prompt.** The `chat-mode` row registers a `complete: true` section that replaces the other system sections. Its `text` reads the session tone from `context.agent` instead of appending engineering rules and the default identity.
- **Working directory** · `suppressRuntimeContext()` removes only optional entries. In v0.7.8, Chat Mode marks `working-directory:current` as optional within its preset. Both initial assembly and the refresh before sending omit the directory snapshot. The host still validates the directory. Other required entries and presets keep their original behavior. Hosts without the necessary APIs or with conflicting registrations may still send the directory.
- **Paths in history** · The plugin leaves existing messages and summaries intact. When we resumed a v0.7.7 session after upgrading, DSH marked the old snapshot as obsolete but still sent its text. Start a new session to avoid resending old paths. Directory change notifications, pasted paths and uploaded text can also appear in requests.
- **Tool filtering** uses `tools.restrict` at both preset and agent scope. When Search or attachments change, the plugin releases the old agent restriction before applying the new one so the lists do not intersect. Switching away from Chat Mode, disposing of the agent or unloading the plugin releases the corresponding restrictions.
- **Temperature** follows the effort already resolved for this request in `agent/request`. Selecting the next model does not affect the current request. The plugin leaves `provider`, `model` and `reasoningEffort` unchanged.
- **Compaction.** The preset uses `compaction-basic` to compact under context pressure without adding tool definitions to ordinary turns.
- **Preset isolation.** Separate loader and preset IDs leave `standard`, `ptc`, `minimal` and the built-in `chat` preset intact.
- **Installation.** `dsh plugin add` records the package in the profile dependencies and `dsh.profile.bundles`; the bundle's `dsh.bundle.patch` points at `cordis.patch.yml`, and the loader inserts the `preset-chat-mode` row at startup.

## Request shape

This example shows a first DeepSeek turn with empty history. Fields vary by model, adapter and installed plugins.

| Field | Standard (not built-in `chat`) | Chat Mode (`web-tone`) |
| --- | --- | --- |
| `system` | Coding assistant identity and workflow rules | A short Chinese prompt asking for replies in the user’s language |
| `tools` | Depends on the preset and enabled plugins | No tool definitions by default; web and attachment tools as needed |
| `thinking` | Depends on the model and adapter | Defaults to `off` if no level was selected and the host emits `agent/inbox/claimed` |
| `temperature` | Depends on call settings | Defaults to `1` when thinking is known to be off |
| `max_tokens` | the harness' configured cap | the same cap (this plugin does not change it) |

`promptMode: "empty"` returns an empty prompt. The adapter determines whether to omit the `system` field. A host with no tools may still serialize `"tools": []`. Neither case implies zero input tokens.

`web-tone`, `concise` and `creative` prepend the local date as `今天是YYYY-MM-DD。` by default. This string stays the same throughout the local day. Use `includeDate: false` to omit it. `empty` and `custom` never add the date.

### Engine differences

The v0.7.11 (unreleased) manifest declares this `engines.dsh` range.

```text
>=0.2.2-rc.1 <0.4.0-0 || 0.4.0-alpha.1 || 0.4.0-alpha.2 || 0.4.0-alpha.3 || 0.4.0-rc.1 || 0.4.0-rc.2 || 0.4.1-alpha.1
```

The marketplace and loader include prereleases when matching. The first range preserves DSH Go and 0.3 support; the remaining entries allow specific 0.4 versions. v0.7.10 does not allow `0.4.0-rc.2` or `0.4.1-alpha.1`. v0.7.11 adds those two entries without accepting later previews or stable releases automatically. The older functional checks below were run with v0.7.10 and do not imply every scenario has been repeated on the new hosts.

**v0.7.11 draft validation status**: Type checking, the full unit suite, diff checks and privacy string scanning passed. Dependency download network errors prevented both isolated host runtimes from completing installation, so actual loading, UI operations and end-to-end attachment smoke checks remain unverified. The `0.4.0-rc.2` [new text file permission change](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.4.0-rc.2/docs/upgrade-guide/v0.4.0-rc.2/new-text-file-permissions/guide.md) covers new POSIX files created by `write`, `apply_patch` and `ctx.fs.writeText`; POSIX mode bits were not tested in this run.

**Functional checks** · We loaded v0.7.10 in isolated Web profiles on the six DSH versions below. Each host dispatched web search, page fetching and long text file paging with a simulated model and mocked web responses. Five consecutive requests in each new Chat Mode session omitted the automatic working directory snapshot. Standard still included it and built-in `chat` still omitted it.

| DSH versions | Simulated model context window (tokens) |
| --- | ---: |
| `0.3.0-rc.4`, `0.3.0-rc.5`, `0.4.0-alpha.1` | 131,072 |
| `0.4.0-alpha.2`, `0.4.0-alpha.3`, `0.4.0-rc.1` | 65,536 |

| Request | Tools | Names |
| --- | ---: | --- |
| Plain chat | 0 | None |
| Search on | 2 | `web_search`, `web_fetch` |
| Search on with a long text file | 3 | `web_search`, `web_fetch`, `read_attachment` |
| Next text-only turn with Search off | 0 | None |

The table counts tool definitions visible to the model, not tool calls. File access lasts until the next user message. Leaving Search on keeps the two web tools on the next text-only turn.

- `/web on` enables only web search and page fetching. On `0.4.0-rc.1`, both plain chat and web-enabled requests omitted `session_search` and `session_event_search`.
- All six hosts triggered automatic compaction with the context windows shown above. The triggering turn and the next both included the summary and omitted tool definitions and the working directory snapshot. Timing depends on the host and model. For example, alpha.1 reserves 65,536 tokens by default and did not trigger compaction when the entire window was that size.
- On `0.4.0-rc.1`, we sent long messages in two sessions with reasoning set to `off` and `high`, respectively. Both triggered compaction before turn 11. Each summary request used the same model and [kept the session’s reasoning level](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.4.0-rc.1/packages/compaction/compaction-basic/src/summarizer.ts#L217-L233).
- The preset calls `tools.setRoot()` directly, so it works without the registry selector removed in alpha.1. Client injection retains `remote.commands` for older hosts. Cordis in the tested 0.4 versions normalizes it to `remote:commands`.
- rc.4 registers `cua_run_code` directly on the agent, bypassing inherited restrictions. When `tools.setRoot()` is available, a preset-local registry limits both declarations and dispatch to the three names above, subject to the current agent restrictions. Other presets are unaffected. Older hosts need no extra registry package.
- On older hosts without full filtering, such as `0.3.0-rc.1`, team tools registered directly on the agent may remain visible.
- `0.2.2-rc.1` (DSH Go) can also retain team tools. It does not emit `agent/inbox/claimed`, so the plugin reads the current user message in `agent/pre-step`.
- `0.2.2-rc.5` supports `tools.definitions()` and registration with `when`. On `0.3`, the plugin enumerates tools with `tools.getAll()` and controls visibility with a per-agent `allow` list.

Both scopes try `allow` first. If the preset cannot allow its own names, the plugin builds a `deny` list or uses `allow: []` to hide inherited tools when enumeration fails. At agent scope it tries an empty list first if the requested list fails. Restrictions always exclude `run_code` from their lists.

### Coexisting with the official `chat` preset

All six versions listed above ship identical `chat.patch.yml` files for the built-in `preset-chat` (`id: chat`) and use `compaction-basic`. See the preset in [0.3.0-rc.4](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.3.0-rc.4/packages/bundle/web-app/presets/chat.patch.yml) and [0.4.0-rc.1](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.4.0-rc.1/packages/bundle/web-app/presets/chat.patch.yml).

- **Prompt and reminders** · Both presets make the working directory optional and suppress optional context. The built-in `persona` supplies a complete identity prompt. On user input, `latest-reminder` adds the date, weekday, platform and language as a user-role `<system-reminder>`. This plugin adds an optional local date in selected tones and skips that reminder.
- **Web access.** The built-in native registry allows only `web_search` and `web_fetch`. The tools that `tool-web` actually offers depend on [provider readiness](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.3.0-rc.4/packages/web/tool-web/src/readiness.ts). This plugin hides both by default and offers them after `/web on`. Successful calls still require working providers and any necessary credentials.
- **Controls and files.** Built-in Chat also mounts `command-compact` for manual `/compact`. The plugin keeps automatic compaction, adds five local command groups and provides `read_attachment` for current uploads. This comparison covers the presets, not every command or file feature the host might offer.

Since v0.6.0, [the plugin patch](../cordis.patch.yml) has used `preset-chat-mode` / `chat-mode` to avoid a collision with `preset-chat` / `chat`. Select **Chat Mode (lightweight+)** in a new conversation. Older plugin sessions using `chat` do not migrate automatically.

In DSH `0.4.1-alpha.1`, `ptc` is Agent Mode and `standard` is Legacy Mode. Legacy Mode is disabled by default and `minimal` is hidden. The Chat switch filters only the built-in `chat`; the Legacy switch controls presets marked `availability: legacy`. This plugin has a different ID and no `availability` flag, so it remains visible with both switches disabled and selectable in sessions whose mode is not locked. No additional switch is required. See the upstream [session mode upgrade guide](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.4.1-alpha.1/docs/upgrade-guide/v0.4.1-alpha.1/session-modes/guide.md).

## Thinking levels and temperature

Levels depend on the selected provider and model. When switching from `off`, the button prefers `high`, then the model’s default thinking level, then the first non-`off` level. Switching requires support for both `off` and a thinking level.

`/think on` explicitly requests `high`. When the host provides `resolveCallConfig`, `/think` validates the choice before calling `agent.model.select()`. Only the newest validation in a session can commit. Cancellation, model changes and unsupported levels leave the current selection intact. `/think auto` clears the explicit level and honours the adapter default even on the first turn.

A request may carry `temperature` when its resolved effort is `off`, or when effort is `auto` or unset and the matching provider and model explicitly report no thinking support. All other cases and `/temp off` strip any existing temperature. `/temp auto` and tone changes update the plugin’s previous value while preserving a different value from another source.

`/temp` clamps finite numbers to `0`–`1.5`. An out-of-range `temperature` in the settings file is ignored instead. `/tone web` aliases `/tone web-tone`. `/tone custom` trims surrounding whitespace but preserves internal line breaks and indentation. In v0.7.8 the prompt section sets `interpolate: false`. Both `/tone custom` and `customPrompt` keep `{{model}}` and `{{示例}}` as literal text. DSH neither expands them nor raises an unknown variable error.

## Search and usage

`chat-mode` shares the isolated `chat-web` group with the `web` service. It uses `deepseek-official` search and `http` fetch by default. `webSearchProvider: "inherit"` uses the host’s root `web` service when available and falls back to the preset. `web_search` passes the current request’s provider as `llmProvider` to each query and stops issuing queries on cancellation.

`/chat savings` counts each Chat Mode step once, using the final `usage` reported in `assistant/message`. Input is `inputTokens + cacheReadTokens + cacheWriteTokens` and output is `outputTokens`. It skips `totalTokens` and `reasoningTokens` to avoid double counting, and excludes interim stream counts and title generation. The counters reset when the host disposes of the session.

Estimated savings = `savingsBaseline` × counted requests − cumulative input. The default of 35,967 comes from the historical Standard measurement below, **not built-in `chat`**. Calibrate it with a measurement from your own model and workspace. The count includes cached tokens but does not estimate cost.

Search runs up to 10 distinct queries in order and keeps up to 10 unique sources per query. A batch shares a budget of 20,000 UTF-16 units for provider content, prioritizing complete citation URLs. A failed query does not discard successful results. Cancellation stops waiting immediately, although an upstream provider may keep processing.

### First-turn input measurement

We loaded v0.7.8 in an isolated Web profile using DSH `0.3.0-rc.4` bundled with Windows Desktop. All three runs used the same empty directory, `deepseek-official` / `deepseek-flash`, thinking `off`, a 64-token output cap and title generation disabled. Each fresh session received “用一句话打个招呼。” once, with no attachments. We ran `/web on` before the third greeting. No tools were called.

| Preset | First-turn tool definitions | Temperature | Measured input tokens |
| --- | --- | --- | ---: |
| Built-in `chat` | `web_search`, `web_fetch` | Unset | 416 |
| Plugin `web-tone` (default) | None | 1 | 58 |
| Plugin `web-tone` + `/web on` | `web_search`, `web_fetch` | 1 | 402 |

Built-in `chat` used 160 uncached input tokens and read 256 from cache, for 416 in total. The two plugin runs had zero cache reads and writes. Compared with built-in `chat`, the default used 358 fewer input tokens (86.1% less), while Search used 14 fewer. Tool descriptions, prompts and host reminders all differ. To reproduce, check the tools in `request/header` and final `usage` in `assistant/message`. The `/chat savings` estimate uses Standard as its baseline.

[The previous v0.7.7 measurement](https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/blob/383e37623704b71f9ac8135342b7b5de17df1f58/docs/TECHNICAL_en.md#first-turn-input-measurement) recorded 416, 109 and 453 input tokens respectively. The plugin default used 73.8% less input than built-in `chat` then. Both plugin runs used 51 fewer tokens this time. The earlier version included a directory snapshot, so the difference depends on path length. Both measurements describe individual first turns.

**Historical example:** An [earlier measurement](https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/blob/5b76b043bbfa077ce070a6353897581de16af19b/README.md) recorded 35,967 input tokens in Standard, 1,880 in the former `web-tone` and 1,842 in `empty`. Thinking was on in Standard and off in the plugin. The 94.8% difference in the README applies to that setup only, not the comparison above.

## Configuration

Settings apply in this order: built-in defaults, row config in `cordis.patch.yml`, then `~/.dsh/chat-mode.json` (or `$DSH_HOME/chat-mode.json` if set). If the user file is missing, row settings still apply. Unparseable files are ignored with a warning. Specify only the fields to override, for example:

```json
{
  "promptMode": "web-tone",
  "includeDate": false,
  "webSearch": false
}
```

| Option | Values | Default | Effect |
| --- | --- | --- | --- |
| `promptMode` | `web-tone`, `empty`, `concise`, `creative`, `custom` | `web-tone` | System-prompt style |
| `customPrompt` | string | `""` | Used when `promptMode` is `custom` |
| `includeDate` | `true` / `false` | `true` | Prefixes `web-tone` / `concise` / `creative` with `今天是YYYY-MM-DD。`; never added to `empty` or `custom` |
| `temperature` | number `0`–`1.5`, or `null` | `1` | Default for non-creative tones. `null` disables this default |
| `creativeTemperature` | `0`–`1.5` | `1.28` | Used by the `creative` tone while the temperature is `auto` |
| `webSearch` | `true` / `false` | `false` | Allow web tools by default for new sessions |
| `webSearchProvider` | `deepseek-official` / `inherit` | `deepseek-official` | Search channel of the isolated preset runtime; `inherit` uses the host's global `web` settings |
| `savingsBaseline` | finite positive number | `35967` | Standard input-token baseline used by `/chat savings` |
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

Each JSON line records a diagnostic event. `agent/inbox/claimed` records the default effort decision (absent on `0.2.2-rc.1`), `agent/request` logs the route, effort and temperature, and `llm/usage` records final input and output counts. The plugin does not deliberately log message bodies or prompt text. Review and redact session IDs, model selections, tool names and configuration paths before sharing traces.

Check `request/header` in the session log for the model, tools and controls, and `system/message` for the system prompt.

### About the defaults

- `defaultThinking: off` applies to the first turn of a session with no recorded reasoning level, and only on DeepSeek routes; restored or continued sessions keep their recorded level, and a level you pick in the UI later wins.
- Tone, temperature and Search overrides live in memory. `/chat save` writes the tone, custom prompt and web setting. An explicit temperature saves a number, `/temp off` saves `null` and `/temp auto` leaves any saved temperature untouched. In automatic mode, `creative` uses `creativeTemperature`. The host manages the thinking level separately.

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

A `file` block with a valid `attachmentId` on the current user message enables `read_attachment` even for a short file. `agent/pre-step` replaces file blocks with text previews or unsupported-format notices. The tool accepts only an `attachment_id` on the current list, never a filesystem path. The next text-only message clears the list without changing Search.

The loader checks for cancellation between reads of at most 1 MiB. Inline text and paged reads both recheck the current message's attachment list before returning. A new upload invalidates pending results even when its file ID is unchanged.

| Kind | Handling |
| --- | --- |
| Native image block | Handled by the host and a vision-capable model without adding the attachment tool. Upload pictures as images rather than documents |
| Text, source code, CSV, etc. | The first 8,192 UTF-16 code units are inlined. Further reads take `offset` and `limit`, up to 32,768 code units at a time |
| DOCX | Read paragraphs and table text from `word/document.xml` with an 8 MiB decompression cap, then use the same paging rules |
| PDF, legacy `.doc`, Excel / PowerPoint documents, archives and similar files | No text extraction. Convert the file, send a screenshot or use Standard |
| Files over 32 MiB | Skipped. Split the upload or use Standard |

Text supports UTF-8 and BOM-marked UTF-16 (LE or BE). Offsets are zero-based UTF-16 units. Page boundaries adjust to keep surrogate pairs together. Use the exact `offset` from the previous page; the final page has no continuation hint. The 8 MiB DOCX limit also applies to uncompressed document parts. Oversized parts are not returned as partial documents.

DOCX extraction reads only the main document. For common tracked edits, it keeps inserted and moved-to text and skips deleted and moved-from runs. It reads stored field results without copying or evaluating field instructions. Rows use line breaks and columns use tabs. This is plain text extraction, not a Word renderer or a redaction tool.

Inline previews go to the model and may appear in the conversation bubble or remain in history. Expiring tool access does not delete text already sent. The plugin does not rewrite earlier messages.

## Known limits

- Required host context and user-role messages injected by other plugins (such as memory reminders) are separate from the system prompt. Neither `empty` nor `includeDate: false` removes them.
- Thinking being off by default is this plugin's choice, not a DSH limitation; set `defaultThinking: follow-ui` to follow the adapter default.
- Even in `empty`, the host may request a session title separately. Host settings determine whether this runs and how much output it allows.
- A DSH build that composes the preset roster is required: the desktop/web UI works; `dsh headless` does not compose presets and cannot use it.

## Development

```sh
pnpm install --frozen-lockfile
pnpm run typecheck   # tsc --noEmit + checkJs
pnpm test            # node:test
```

The host loads `src/index.js` directly and the client is a classic script. No build step is required. Both `dependencies` and `peerDependencies` are empty. Type checking and tests use development dependencies only.

Install from the default branch with `dsh plugin --profile desktop add github:XiaoFeng7418/dsh-plugin-chat-mode` or link a local directory with `dsh plugin --profile desktop add /absolute/path/to/dsh-plugin-chat-mode`. Replace the profile name and path as needed. Fully restart the desktop app after editing the client.
