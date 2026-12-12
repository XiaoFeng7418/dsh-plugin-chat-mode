[English](README_en.md) | [简体中文](README.md)

# dsh-plugin-chat-mode

[![CI](https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/XiaoFeng7418/dsh-plugin-chat-mode)](https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

A minimal, **tool-free, low-token** `Chat` mode for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH): same harness, same sessions and UI — just without what an everyday conversation does not need.

**Standard mode (36K tokens / ¥0.0361)**

![Standard mode, 36K tokens](assets/standard-36k.png)

**Chat mode (1.9K tokens / ¥0.0021)**

![Chat mode, 1.9K tokens](assets/chat-mode-1.9k.png)

| | Standard | Chat (`web-tone`) | Chat (`empty`) |
| --- | --- | --- | --- |
| `tools` field | 103 schemas | **absent** | **absent** |
| `system` | 14,476 characters | 61 characters (253 for the English tone line) | **empty (field absent)** |
| thinking | on, effort `high` | off by default | off by default |
| `temperature` | not sent | **1.0** | **1.0** |
| input tokens | 35,967 | **1,880** | **1,842** |

About **19x fewer input tokens**, with no tool schemas in the request at all. Numbers come from one desktop install with several plugins loaded; absolute values vary, the ratio and the absent `tools` field do not. **No default preset is modified**: Standard, PTC, Minimal, Creative and any preset you installed stay untouched.

## Install

**Desktop app**: open **Plugins → Add plugin** and enter

```
github:XiaoFeng7418/dsh-plugin-chat-mode
```

**CLI / other DSH clients**:

```sh
dsh plugin --profile <profile> add github:XiaoFeng7418/dsh-plugin-chat-mode
```

Then start a new chat and pick **Chat Mode (lightweight+)** in the mode switcher.

> **Upgrading from v0.5.0 or earlier (v0.6.0+)**: DSH 0.3 ships its own chat preset with the id `chat` and the loader row `preset-chat`, and the preset registry throws on a duplicate id. This plugin therefore uses **preset id `chat-mode`**, loader row `preset-chat-mode` and the display name **Chat Mode (lightweight+)** so both can be installed. Re-install the plugin once after upgrading (or use *Check for updates*); existing `chat` sessions are not migrated automatically — just pick the mode again in a new chat. With v0.5.0 installed next to the official chat preset, whichever is installed second fails on the duplicate preset id.

> **Compatibility**: `0.2.2-rc.1` (pinned by DSH Go), `0.2.2-rc.5` (desktop) and `0.3.0` are all supported; on `0.3` the tool mask automatically switches to a `deny` enumeration (see `docs/TECHNICAL_en.md`).

<details>
<summary>Other install paths (release tarball / pinned version / local checkout)</summary>

```sh
# packaged release tarball (no source build)
dsh plugin --profile <profile> add https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/releases/download/v0.2.0/dsh-plugin-chat-mode-0.2.0.tgz

# pin a release
dsh plugin --profile <profile> add github:XiaoFeng7418/dsh-plugin-chat-mode#v0.2.0

# local development (links the directory into the profile)
dsh plugin --profile <profile> add /absolute/path/to/dsh-plugin-chat-mode
```

</details>

## Slash commands

Type them in the composer. Everything runs **locally**: no tokens, no extra request, no effect on other sessions.

| Command | Effect |
| --- | --- |
| `/chat` | Show this session's tone, temperature, web switch and usage |
| `/chat savings` | Estimate input tokens saved this session against the Standard baseline |
| `/chat save` | Persist the current choice into `~/.dsh/chat-mode.json` for new sessions |
| `/tone web\|empty\|concise\|creative` | Natural chat / no system prompt / terse / brainstorm |
| `/tone custom <text>` | Use a short custom system prompt for this session |
| `/think on\|off\|low\|high\|max` | Deep thinking: `on` = `high` (the web client's level); no temperature is sent while it is on |
| `/web on\|off` | Allow the `web_search` / `web_fetch` tools (off by default) |
| `/temp auto\|off\|0-1.5` | Temperature: follow the tone default / never send / pin a value |

Switches live in memory for the current session only; a DSH restart falls back to the configured defaults — run `/chat save` to keep a choice.

### Composer toggles (v0.3.0, motion refreshed in v0.4.1)

In **Chat Mode (lightweight+)** mode two switches appear to the right of the composer, the same way the web client does it:

- **Think**: highlighted while the level is `low` / `high` / `max`; a click flips between `off` and `high`;
- **Web**: the button for `/web on` / `/web off`; only then are the two web tools offered.

Both buttons read and write the same per-session state as the slash commands and the model chip, so typing `/think off` (or picking another reasoning level) updates them immediately, and clicking one is equivalent to running the command — no extra model request. They disappear in Standard / PTC / Minimal and other presets, so work modes keep their composer untouched.

### Attachments and images (v0.4.0)

Chat mode accepts images and documents without switching to Standard:

- **Images** use native vision (≤1024 tokens each) and need no tool at all;
- **Small text** (≤8 KiB) is inlined into the message;
- **DOCX** text is extracted with zero dependencies; PDF and legacy `.doc` get one honest note and a suggestion to send a screenshot or use Standard mode;
- Large files show the first 8 KiB and page the rest through `read_attachment`, which only exists for that step.

With no attachment the request stays at `toolCount: 0`, and the allow list is bound to the current message: the next text-only turn returns to zero tools immediately. Format table, limits and the safety boundary live in [the technical notes](docs/TECHNICAL_en.md#attachments-and-images-v040).

## On DSH Go (Android)

1. In the web UI open **Plugins → +**, enter `github:XiaoFeng7418/dsh-plugin-chat-mode` (or a release tarball / a local directory on the phone), install, then tap "enable".
2. The native UI only offers DSH Go's own modes; tap **Switch to web interface** in the sidebar and pick **Chat Mode (lightweight+)** in the new-session mode picker.
3. For casual chat you can temporarily disable **`agent-teams`** in the plugin manager to drop its extra tools and context. Web search was verified on-device (app 1.1.0 / 1.2.0, bundled engine `0.2.2-rc.1`): `/web on` adds about **+455 input tokens** and uses `deepseek-official` server search, billed as model tokens only.

See [TECHNICAL_en](docs/TECHNICAL_en.md) for details and known differences.

## Configuration

Preset sub-rows are **read-only** in the settings UI, so tune the mode with `~/.dsh/chat-mode.json` (`$DSH_HOME/chat-mode.json`):

```json
{
  "promptMode": "web-tone",
  "includeDate": true,
  "temperature": 1.0,
  "defaultThinking": "off"
}
```

Priority: built-in defaults → row config in `cordis.patch.yml` → this file. Full option table, `traceFile` diagnostics and request shape live in [TECHNICAL_en](docs/TECHNICAL_en.md); changes per version are in [CHANGELOG](CHANGELOG.md).

## Development

```sh
pnpm install
pnpm run typecheck
pnpm test
```

Re-mount after changes: `dsh plugin --profile <name> add /absolute/path/to/dsh-plugin-chat-mode` (re-installing the same path in the desktop app asks for a restart; installing from a fresh directory reloads the running app).

`client.js` is a client half: the Host derives its `rev` from the file timestamps and serves bundles as `immutable`. Any edit therefore needs a DSH restart (on desktop, quit the app completely, tray included) — a browser hard refresh is not enough.

## Credits and license

Preset/bundle conventions, `tools.restrict` and the `agent/request` hook come from [deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness); request-shape conventions were informed by [deepseek-ai/chat-demo](https://github.com/deepseek-ai/chat-demo). Code is [MIT](LICENSE).

