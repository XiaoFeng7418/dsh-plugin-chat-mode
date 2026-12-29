# Changelog

All notable changes to this project are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this
project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.7.11] - 2026-12-30

### Fixed

- Add exact compatibility entries for DSH `0.4.0-rc.2` and `0.4.1-alpha.1`.
  Preserve the existing host range and reject unlisted 0.4 builds.
- Update the manifest test to accept both versions and reject neighboring
  prereleases and stable releases. Runtime code and dependencies are unchanged.

### Documentation

- Explain the Agent Mode (`ptc`) and Legacy Mode (`standard`) names in DSH
  `0.4.1-alpha.1`. The independent `chat-mode` preset remains visible when
  Legacy Mode and the built-in Chat Mode are both disabled.
- Update installation examples to the v0.7.11 tag and release archive.

## [0.7.10]

### Fixed

- Allow DSH `0.4.0-rc.1` and `0.4.0-alpha.3` to load the Chat Mode preset
  and composer buttons. Previous hosts remain supported. Runtime code,
  animations and dependencies are unchanged.
- Test the compatibility range against both new versions and guard against
  opting into untested release candidates or the stable 0.4.0 release.

## [0.7.9]

### Fixed

- Allow DSH `0.4.0-alpha.2` to load the Chat Mode preset and composer buttons.
  Keep support for DSH Go, the 0.3 series and `0.4.0-alpha.1`. The runtime,
  animations and dependencies are unchanged.
- Extend the manifest test to cover alpha.2 and reject untested 0.4 builds.

## [0.7.8]

### Fixed

- Omit the automatic working directory snapshot in Chat Mode on hosts with
  scoped context support. Keep directory validation, other required context
  and other presets intact. Start a new conversation after updating to avoid
  resending paths saved in earlier messages or summaries.
- Treat double braces in `/tone custom` and `customPrompt` as literal text.
  DSH no longer substitutes `{{model}}` or rejects unknown placeholders.
- Clarify that `/tone empty` adds no prompt text. The adapter decides
  whether to omit the system field.

## [0.7.7]

### Fixed

- Allow DSH `0.4.0-alpha.1` to load Chat Mode instead of skipping the bundle.
  Preserve the existing DSH Go and 0.3 range without opting into untested
  0.4 builds. No runtime code, animation or dependency changes.
- Test the manifest against supported and unsupported host versions using
  the same prerelease matching option as the DSH loader.

## [0.7.6]

### Fixed

- DOCX extraction now reads text runs rather than all text between XML tags.
  Skip deleted and moved-from runs and field instructions, while keeping
  inserted text and the displayed field result.
- Preserve table rows and columns, tabs, consecutive spaces and line breaks
  across inline previews and subsequent pages. Ignore XML indentation and
  paragraph tab-stop settings.

## [0.7.5]

### Changed

- When another preset is selected, the composer stops observing the theme,
  model directory and Search state. Returning to Chat restores the current
  selection without replaying the Search animation.

### Fixed

- Stop reading cancelled attachments between 1 MiB chunks and discard stale
  pages, even if the next message uploads the same file again.
- Prevent delayed hooks from restoring tool restrictions or counting usage
  for another preset after switching away from Chat.

## [0.7.4]

### Fixed

- Respect the last pending `/think` choice and cancellation. Report invalid
  command arguments and failed saves as errors. Clarify temperature receipts.
- Preserve multiline custom prompts and omit raw `/tone` input from the
  command log on hosts that support `recordInput`.
- Load UTF-8 BOM settings, expand home-relative trace paths, save via a
  same-directory temporary file and back up malformed settings before replacement.
- Release attachment access along with tool restrictions on session disposal
  and plugin unload, even when the tool service was unavailable at startup.

## [0.7.3]

### Added

- Read UTF-16 LE/BE text with a byte order mark, including Windows CSV exports.
- Declare the composer animation and token comparison images for the marketplace.

### Fixed

- Keep surrogate pairs intact across attachment pages, return exact continuation
  offsets and stop at the end. Re-uploading a file no longer changes history.
- Refuse oversized stored DOCX parts instead of returning partial text. Decode XML
  entities once and report unsupported encodings instead of showing broken text.
- Keep partial search results, deduplicate queries and sources, cap provider text
  across the batch, and stop waiting on cancellation even for slow providers.
- Share pending Search state across composer remounts, bound the confirmation cache
  and ignore clicks on stale controls after switching away from Chat Mode.

## [0.7.2] - 2026-12-22

### Changed

- Declare `engines.dsh` as `>=0.2.2-rc.1 <0.4.0-0` for the marketplace
  compatibility label and the DSH plugin loader.

### Fixed

- Keep agent-local tools such as `cua_run_code` out of Chat Mode on DSH
  `0.3.0-rc.4`. The preset filters both declarations and dispatch. A four-turn
  check on the Windows desktop runtime with a synthetic model confirmed
  0 → 2 → 3 → 0 tools for chat, Search, Search with a file and chat again.
- Respect the host's subagent model selection rules and resolve `auto`
  against the model default rather than offering it as a thinking level.
- Track confirmed Search state while the composer is unmounted. Ignore
  usage hints and stale click responses after a newer command receipt.

## [0.7.1] - 2026-12-15

### Changed

- Adapted Chat Mode to DSH `0.3.0-rc.2`. On a clean, real host with
  `agent-team` enabled, plain chat exposed 0 tools, Search exposed 2 and
  adding a large text attachment exposed 3. The next text-only turn with
  Search off exposed 0. This check used a synthetic model with no external
  calls. On `0.3.0-rc.1`, agent-local team tools can still remain visible.

### Fixed

- Replace per-agent tool restrictions when Search or attachments change
  and release them when leaving Chat Mode or disposing of the agent.
- Count final assistant usage once per step in `/chat savings`, including
  cache reads and writes. Exclude interim counts and title generation.
- Use the prepared request’s effort for temperature. Refresh the plugin’s
  previous value on `/temp auto` and tone changes.
- Respect model-specific thinking levels, validate `/think` before saving
  a selection and honour `/think auto` on the first turn.
- Use the preset’s isolated web service by default. Pass the request’s LLM
  provider to search and stop issuing queries after cancellation. Keep
  newer Search confirmations when an earlier click finishes late.

## [0.7.0] - 2026-12-14

### Changed

- DeepThink now pulses its centre and compresses two fixed diagonal orbits in
  sequence. Search moves three continuous meridians through the centre of the
  globe. Both 420 ms animations reverse in place and respect reduced motion.
- Moved the controls to the left of the composer to keep them still when the
  model selector changes width. Updated pill spacing, labels and hover feedback.
- Added a preview rendered from the new controls to both READMEs and clarified installation,
  attachment limits and the scope of the input-token comparison.

### Fixed

- Follow pending model selections immediately and restore the previous state on
  failure. `/chat` now reflects model changes made after a `/think` command.
- Handle DSH's positional command events, sync Search on `/web` and `/chat`,
  and roll back failed command receipts without persisting the failed choice.
- Handle a missing model during startup. Only build request diagnostics when
  enabled and report the temperature actually passed to the provider.
- Check upload and stored file sizes before reading attachments, use asynchronous
  file reads and keep host storage paths out of file error messages to the model.
- Use the same provider description for `/web` and `/chat` without hardcoded
  fees or token estimates.

## [0.6.0] - 2026-12-14

### Changed

- **The preset now spells its own id.** DSH `0.3.0` ships an official chat preset
  (`preset-chat` / `chat`), and `agent-preset-registry` throws on a duplicate
  preset id, so this plugin moves to loader row `preset-chat-mode`, preset id
  `chat-mode` and the display name **Chat Mode（轻量增强）/ Chat Mode
  (lightweight+)**. The official preset stays untouched and both can be
  installed side by side. Sessions created with an older `chat` preset are not
  migrated automatically.

### Added

- **DSH `0.3.0` engine support.** `tools.register` receives a `when` only on
  `0.2.2-rc.5`, the one engine that honours it: `0.3.0-rc.1` takes a single
  argument and drops the second silently, so a conditional registration there
  would have been permanent — the agent-level `allow` list is the gate instead.
  Tool masking still tries `allow` first, then a `deny` list built from
  `tools.definitions()` (`0.2.2`) or `tools.getAll()` (`0.3`), because the 0.3
  engine validates an `allow` list against *inherited* names and a preset scope
  can no longer allow its own chat tools. When even the enumeration is
  unavailable — a 0.3 preset scope has no selected root at mount time — the mask
  falls back to `restrict({ allow: [] })`, which needs no names and leaves the
  scope's own tools visible. `run_code` is always excluded because the engine
  rejects it. `0.2.2-rc.1`, `0.2.2-rc.5` and `0.3.0-rc.1` are covered by the same
  chain, with unit tests for each engine shape, and a test pins that
  `agent/request` never rewrites `provider` / `model` / `reasoningEffort`.
- **The technical notes document the official chat preset** (`persona` with the
  brand prefix and no runtime context, `latest-reminder`, `tool-web`,
  `compaction-basic`) and the id-collision rule.

### Fixed

- `README` upgrade notes now explain the reinstall requirement and the
  duplicate-id failure mode of `0.5.0` next to the official preset.

## [0.5.0] - 2026-12-11

### Added

- **The filled tones know today's date.** `web-tone`, `concise` and `creative`
  now open with `今天是 YYYY-MM-DD。` (local date). Granularity is the day only,
  so the prefix is byte-identical for the whole day and DeepSeek's prefix cache
  survives; it is rebuilt once per date change. `includeDate: false` turns it
  off, and `promptMode: empty` / `custom` never receive it.

### Changed

- **`web-tone` reads less like a rulebook.** The prompt no longer limits itself
  to Chinese or to short answers: answer in the user's language, keep everyday
  chat short, expand on genuinely complex questions, disagree when you disagree,
  admit uncertainty, no support-desk voice.
- **The active pill uses the web app's single blue.** The label is `#4D6BFE`
  again, matching the border, per an explicit design decision to mirror the web
  client over the darker AA-tuned label shipped in 0.4.1. The dark theme keeps
  `#a0b4ff`.

### Fixed

- **Temperature is no longer withheld when the model reports it cannot think.**
  On `auto` / unset effort, `temperature` is sent only when the model catalog
  explicitly says the model has no thinking mode (`supportsThinking === false`);
  an unknown capability keeps the strict rule and sends nothing, and explicit
  levels (`low` … `max`) never carry a temperature, so `/think auto` keeps its
  default.

## [0.4.1] - 2026-11-27

### Changed

- **The two Chat toggles now move the way the web app does.** The thinking icon
  is a layered atom (fixed core plus two tilted orbits) instead of one rotating
  glyph: turning it on sweeps the orbits in opposite directions with a slight
  perspective squash, and turning it off runs the same motion backwards and fades
  out. The search icon keeps its ring and equator still while three meridians
  slide inside a clip path. Both play once per real state change — the first
  mount, unrelated re-renders and theme switches stay still — and respect
  `prefers-reduced-motion`.
- **No more disabled cursor.** The search pill no longer goes `disabled` (and
  never shows the red "no" cursor) while its command runs: the pill flips
  optimistically, an internal lock swallows double clicks, and a failed command
  rolls the state back.
- **Tooltip matches the web app.** Dark charcoal bubble with white text in both
  themes, still a 380 ms hover delay, still suppressed from the click until the
  pointer leaves.

### Fixed

- The active pill's label keeps a 5.2:1 contrast ratio in the light theme
  (`#3555e0` on the 10% ice-blue fill) while `#4D6BFE` paints the border and
  icon; the dark theme keeps its lighter blue pair.

## [0.4.0] - 2026-11-22

### Added

- **Attachments in Chat mode, without giving up zero tools.** Images keep using
  the host's native vision (no tool, ≤1024 tokens each). Small text files
  (≤8 KiB) are inlined into the message. DOCX text is extracted with a
  zero-dependency reader (`word/document.xml` via `zlib.inflateRawSync`, 8 MiB
  per-part cap, XML entities decoded); PDF and legacy `.doc` files get one
  honest note that suggests a screenshot or Standard mode instead of failing.
- A `read_attachment` tool appears **only for the step whose current user
  message carries an upload**, and pages through larger files with
  `offset`/`limit`. It accepts only the `sha256:` ids of that message, so no
  path is ever read. Next to `/web on`, the allow list becomes
  `web_search` + `web_fetch` + `read_attachment`.
- `/chat` reports attachments indirectly: a text-only turn still shows zero
  tools in the request, so the token table in the README is unchanged.

### Changed

- Attachment state is captured from `agent/inbox/claimed` (the host evaluates
  conditional tool registrations before any `agent/pre-step` hook), with the
  pre-step projection kept as the fallback for engines that never emit it.

### Notes

- The current message's `file` block is replaced by its extracted text so the
  model can read it; that text is what the transcript shows for the turn, and
  history is not rewritten.

## [0.3.3] - 2026-11-22

### Fixed

- **Leaving Chat no longer leaves the session tool-starved.** A blank session
  can switch presets, and the host keeps the same Agent scope while it swaps the
  preset in the parent chain. The per-step allow list used to be appended to
  that shared scope without keeping its disposer, so after Chat -> PTC (or Chat
  -> Standard) every inherited tool stayed filtered out and `tools.compress`
  went missing. Each mask now owns its disposer and is released when the
  session's preset changes, when the agent is disposed, or when the plugin
  unloads; switching presets and switching back both rebuild the mask from the
  new state.

## [0.3.2] - 2026-11-20

### Changed

- Activation motion now matches the DeepSeek chat web app: the icon rotates once
  on a real off -> on transition (thinking 0 -> 180deg, 440ms
  `cubic-bezier(0.22, 1, 0.36, 1)`; web -24 -> 0deg, 400ms) and simply eases its
  colors back when switched off. The marker is derived from the previous render,
  so a theme change or any other re-render never spins the icon again.
- A click suppresses the hover hint until the pointer leaves the button, so the
  bubble no longer covers the composer after toggling.

### Fixed

- **No more square black frame around the pills.** The buttons now own every
  border, outline, appearance and tap-highlight property
  (`appearance: none`, explicit `border-style/width/color`, `outline: none`,
  `box-shadow: none`) under a container-scoped, element-qualified selector, so
  the Electron host reset can no longer paint its own rectangular border. Only
  `:focus-visible` (keyboard) shows a soft 2px rounded glow; a mouse click leaves
  a clean pill.

### Notes

- Client halves are served with a content revision taken from the file's
  timestamps, and bundles ship with `cache-control: immutable`. Editing
  `client.js` therefore needs a Host restart to recompute the revision — a
  browser hard refresh alone is not enough, and on desktop DSH has to exit
  completely (including the tray) before relaunching.

## [0.3.1] - 2026-11-20

### Added

- Toggle icons follow the DeepSeek chat UI: two-tone SVG line icons (no emoji),
  Chinese labels "深度思考" / "联网搜索" (English builds use "DeepThink" /
  "Search"), 34px pills with a 13px label, and a DeepSeek-blue active state
  instead of the theme's near-black brand token.
- Hover hints are a CSS-only bubble that fades in after 380ms
  ("先思考后回答，解决推理问题" / "按需搜索网页") and collapses the moment the
  button is pressed, so a click never waits for a tooltip.
- Subtle motion: 180ms color/elevation easing, a 120ms press-in,
  `scale(0.95)` while held, a 220ms icon pop when a toggle turns on, and a soft
  2px glow instead of a hard ring. All of it respects
  `prefers-reduced-motion: reduce`.

### Fixed

- **The Chat request could still carry a tool it does not belong to.**
  `working_directory` (a global tool added by newer DSH builds) leaked into the
  request because the mask only denied names it already knew. The mask now uses
  a per-session allow list (`web_search` / `web_fetch`, or nothing) that is
  immune to tools introduced later.
- Older engines: `@deepseek-ai/dsh` 0.2.1-rc.2 accepts `tools.restrict` only in
  an agent scope and ignores `register(definition, { when })`, so the web tools
  are registered unconditionally there and the allow list does the gating
  (`allow-own` -> `allow-none` -> deny fallback). Reasoning and web toggles now
  behave the same on rc.2 and rc.5.
- Two-tone icon colors were re-checked against WCAG AA: 5.07:1 (idle label),
  4.68:1 (hover), 6.31:1 / 5.38:1 in dark mode.

## [0.3.0] - 2026-11-20

### Added

- **Composer toggles** in the Chat preset: a "Think" switch (`off` <-> `high`)
  and a "Web" switch (`/web on` / `/web off`). They render only while the
  session runs under the `chat` preset, share the session state with the slash
  commands and the model chip, and click through `ctx.remote.commands.execute`,
  so a toggle never costs a model request.
- A `clientOnly` root patch row and a hand-written classic-script `client.js`
  that registers through `window.__ModuleLoader__` (no build step for users).
- Static client checks: classic-script shape, module id, slot id, preset gate,
  command plumbing, and the root row wiring.

### Fixed

- The host half now returns immediately for the `clientOnly` row, so mounting
  the client half cannot register the preset twice.
## [0.2.0] - 2026-11-20

### Added

- Local slash commands that never reach the model: `/chat` (status and help),
  `/tone` (`web` / `empty` / `concise` / `creative` / `custom <text>`),
  `/temp` (`auto` / `off` / `0`–`1.5`), `/think` (`on` = `high`,
  `off` / `low` / `max` / `auto`), `/web` (`on` / `off`), `/chat savings`
  and `/chat save`.
- Two new tone presets: `concise` (answer first, one sentence when one is
  enough) and `creative` (more associations, a little playfulness, paired with
  the higher `creativeTemperature` while the temperature is still `auto`).
- Optional `web_search` and `web_fetch` tools, off by default and enabled per
  session with `/web on`. While they are off the request carries no tool
  schemas. Turning them on adds about **+455 input tokens** as measured on
  0.2.2-rc.5 (16,230 → 18,050 request bytes).
- An isolated `web` runtime inside the Chat preset, pinned to
  `deepseek-official` search and `http` fetch, so enabling web tools does not
  depend on the user's global Search Provider and model-triggered search is
  billed as tokens instead of per call. `webSearchProvider: "inherit"` in
  `~/.dsh/chat-mode.json` falls back to the host runtime.
- `/think` switches the session's reasoning effort through `agent.model.select`;
  `on` maps to `high` (the DeepSeek web client's deep-thinking level) and no
  temperature is sent while thinking is on.
- `.github/workflows/ci.yml` (typecheck + tests), `CHANGELOG.md` and README
  badges.

### Fixed

- `/temp` now overrides the temperature the harness pinned in the request
  header after the first request, and `/temp off` removes it again; an empty
  `/temp` reports usage instead of silently meaning `0`.
- The per-session mask no longer denies the preset's own `web_search` /
  `web_fetch` tools, so `/web on` really reaches the request.
- Session overrides are keyed by `session.id`, so two windows no longer share
  a tone or web toggle.
- On engines without `agent/inbox/claimed` (DSH Go pins `0.2.2-rc.1`) the
  plugin keeps masking and temperature behaviour through `agent/created` /
  `agent/pre-step` / `agent/request`.

### Note

- DSH Go pins its bundled engine to `0.2.2-rc.1` for stability; `0.2.0` uses
  the `pre-step` / `request` paths for its session overrides so the slash
  commands keep working on that engine as well.
- Engines from 0.2.2-rc.5 on still emit an empty `"tools": []` (about 15 bytes,
  no schema) when the preset has no tools, because the engine's `dsh-llm`
  layer always passes an array; plugins cannot remove that field.
## [0.1.3] - 2026-11-19

### Added

- Every registered tool is masked per turn from `agent/created` and
  `agent/pre-step`, so tools a plugin registers after the preset mounted stay
  out of the request.

## [0.1.2] - 2026-11-18

### Added

- Chinese tone prompt, Chinese first README, Chinese preset name and locale.
- Release tarball install path.

### Changed

- Preset name is `Chat（轻量对话）` in Chinese installs.

## [0.1.1] - 2026-11-18

### Added

- `web-tone`, `empty` and `custom` prompt modes.
- `defaultThinking` and `temperature` options.
- `traceFile` diagnostics.

### Fixed

- Tools inherited from other plugins are masked at the agent scope.
- The default non-thinking choice is applied on the first turn of a new session.

## [0.1.0] - 2026-11-18

### Added

- Initial release: a `Chat` preset with no tool rows, a short tone prompt, no
  environment snapshot and a `temperature` of 1.

[0.7.11]: https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/compare/v0.7.10...v0.7.11
[0.7.10]: https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/compare/v0.7.9...v0.7.10
[0.7.9]: https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/compare/v0.7.8...v0.7.9
[0.7.8]: https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/compare/v0.7.7...v0.7.8
[0.7.7]: https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/compare/v0.7.6...v0.7.7
[0.7.6]: https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/compare/v0.7.5...v0.7.6
[0.7.5]: https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/compare/v0.7.4...v0.7.5
[0.7.4]: https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/compare/v0.7.3...v0.7.4
[0.7.3]: https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/compare/v0.7.2...v0.7.3
[0.7.2]: https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/compare/v0.7.1...v0.7.2
[0.7.1]: https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/compare/v0.7.0...v0.7.1
[0.7.0]: https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/compare/v0.4.1...v0.5.0
[0.4.1]: https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/compare/v0.3.3...v0.4.0
[0.3.3]: https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/compare/v0.3.2...v0.3.3
[0.3.2]: https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/compare/v0.3.1...v0.3.2
[0.3.1]: https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/compare/v0.1.3...v0.2.0
[0.1.3]: https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/compare/v0.1.2...v0.1.3
[0.1.2]: https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/releases/tag/v0.1.0
