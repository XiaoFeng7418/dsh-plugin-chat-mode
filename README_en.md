<h1 align="center">Chat Mode for DeepSeek Harness</h1>

<p align="center"><a href="README.md">简体中文</a> · English</p>

<p align="center">
  <a href="https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/releases/latest"><img src="https://img.shields.io/github/v/release/XiaoFeng7418/dsh-plugin-chat-mode?color=3863fd" alt="GitHub release"></a>
  <a href="https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/actions/workflows/ci.yml"><img src="https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT"></a>
</p>

<p align="center"><strong>A token-efficient alternative to DSH’s built-in Chat mode.</strong><br>Start with no tool definitions for plain chat. Add Search or files when needed. No build step or runtime dependencies.</p>

<p align="center"><img src="assets/toggles.gif" width="430" alt="DeepThink and Search turning on and off in the Chinese composer"></p>

<p align="center"><a href="#install-or-update">Install or update</a> · <a href="#commands">Commands</a> · <a href="#how-much-input-does-it-save">Measured usage</a> · <a href="docs/TECHNICAL_en.md">Technical notes</a> · <a href="CHANGELOG.md">Changelog</a></p>

Choose the built-in `chat` preset to start chatting without installing anything. Choose `chat-mode` to control when web tools are available, change the tone or read long documents. The two presets coexist.

| Use case | Built-in `chat` | Chat Mode · `chat-mode` |
| --- | --- | --- |
| Plain text | Offers search and fetch when their providers are ready | **0 tools by default**, 2 with Search on¹ |
| Composer | Native controls | Adds DeepThink and Search buttons |
| Responses | Built-in identity prompt plus a separate date reminder | 5 tones, optional date (`includeDate`), no `temperature` while thinking |
| Files | No preset-specific `read_attachment` tool | Inline previews and paging for text, code, CSV and DOCX |
| Long chats and controls | Automatic compaction and `/compact` | Automatic compaction, local commands and usage estimates |
| Availability | Included in DSH 0.3 and the 0.4 previews below | Separate plugin for DSH Go, 0.3 and the previews below |

¹ Counts tool definitions visible to the model with default settings and no files. Older hosts may retain extra tools. See [tested versions and engine differences](docs/TECHNICAL_en.md#engine-differences).

## Install or update

**Compatibility**

- v0.7.11 (unreleased) supports DSH `0.4.0-alpha.1`, `0.4.0-alpha.2`, `0.4.0-alpha.3`, `0.4.0-rc.1`, **`0.4.0-rc.2` and `0.4.1-alpha.1`**. Other 0.4 builds are not enabled automatically.
- The existing range `>=0.2.2-rc.1 <0.4.0-0` includes DSH Go, `0.2.2-rc.5` and the 0.3 series.

The installation examples still pin [v0.7.10](https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/releases/tag/v0.7.10). For DSH `0.4.0-rc.2` or `0.4.1-alpha.1`, wait for v0.7.11 to be released. Open **Plugins → Add plugin** and paste the address below.

```text
github:XiaoFeng7418/dsh-plugin-chat-mode#v0.7.10
```

Quit DSH completely, including the system tray, and restart it. Start a **new conversation** and select **Chat Mode (lightweight+)**. Existing sessions can resend working directory paths stored in their history. Sessions created with the old `chat` preset in v0.5.0 or earlier do not migrate automatically.

In DSH `0.4.1-alpha.1`, `ptc` is Agent Mode and `standard` is Legacy Mode. This plugin's `chat-mode` remains visible by default with Legacy Mode disabled, even when the built-in Chat Mode is also disabled. No additional switch is required.

<details>
<summary>CLI installation and DSH Go on Android</summary>

On Desktop, run either command. Replace `desktop` if you use another profile:

```sh
dsh plugin --profile desktop add github:XiaoFeng7418/dsh-plugin-chat-mode#v0.7.10
dsh plugin --profile desktop add https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/releases/download/v0.7.10/dsh-plugin-chat-mode-0.7.10.tgz
```

On DSH Go, switch to the **web interface** from the sidebar. Under **Plugins → +**, add the GitHub address above and enable the plugin. The native interface does not list presets.

</details>

## In the composer

- **DeepThink** prefers `high`, then another supported thinking level. The button is unavailable if the model cannot switch between thinking and `off`.
- **Search** makes `web_search` and `web_fetch` available for this conversation. Clicking the button does not run a search. If the state looks stale after a restart or a change on another device, run `/chat` to sync it.
- **Images and files:** Vision-capable models handle images. Files can contain UTF-8 text, BOM-marked UTF-16 text or DOCX. The plugin skips files over 32 MiB and cannot extract PDFs or legacy `.doc` files. See [attachment handling](docs/TECHNICAL_en.md#attachments-and-images).

Both buttons appear only in this preset. The animations reverse mid-flight and respect reduced motion preferences.

## Commands

DSH handles these controls locally. **The commands themselves use zero model tokens.** Subsequent conversation turns, tool results and attachment text still count.

| Command | Effect |
| --- | --- |
| `/chat`, `/chat status`, `/chat help` | Show session status or help |
| `/think on`, `/think off`, `/think auto` | Request `high`, disable thinking or restore the model default. Also accepts `low`, `high` and `max` |
| `/web on`, `/web off` | Enable or disable search and fetch |
| `/tone web`, `/tone empty`, `/tone concise`, `/tone creative`, `/tone custom <text>` | Conversational, empty prompt, concise, creative or custom |
| `/temp auto`, `/temp off`, `/temp 0.9` | Follow the tone, omit temperature or choose `0`–`1.5`. Sent only when thinking is known to be off |
| `/chat savings` | Estimate input savings against a configurable Standard baseline, not a bill |
| `/chat save` | Save tone, custom prompt, web access and explicit temperature settings, not the thinking level |

## How much input does it save?

We tested v0.7.8 on DSH `0.3.0-rc.4` with `deepseek-flash` and thinking off. Each of three fresh sessions received “用一句话打个招呼。” (Say hello in one sentence). The table includes cache reads in the first-turn input.

| Built-in `chat` (both web tools available) | Plugin default | Plugin with `/web on` |
| ---: | ---: | ---: |
| 416 tokens | **58 tokens** | 402 tokens |

The default used **86.1% fewer** input tokens than built-in `chat` in this sample. With Search enabled, it used 14 fewer tokens. No tools ran. Results vary with the model, history, tools and host context. [Method and accounting](docs/TECHNICAL_en.md#first-turn-input-measurement)

<details>
<summary>Historical comparison: Standard vs. an earlier plugin release (not built-in chat)</summary>

On a desktop with many plugins, the first turn used 35,967 tokens in Standard and 1,880 in an earlier `web-tone` release, a 94.8% difference. The screenshots show the former preset name and rounded usage.

| Standard | Earlier Chat Mode |
| :---: | :---: |
| ![Historical Standard usage](assets/standard-36k.png) | ![Historical Chat Mode usage](assets/chat-mode-1.9k.png) |

</details>

## Configuration and development

Use `/chat save` for common settings. For options like the date prefix, edit `~/.dsh/chat-mode.json` (or `$DSH_HOME/chat-mode.json` if set) and restart DSH. See [all options](docs/TECHNICAL_en.md#configuration).

On [tested hosts](docs/TECHNICAL_en.md#engine-differences), Chat Mode omits the automatic working directory snapshot in new conversations. Directory changes, conversation history and uploaded text can still include paths. [What enters the request](docs/TECHNICAL_en.md#how-it-works)

For development, use Node.js 20+ and pnpm: `pnpm install --frozen-lockfile` → `pnpm run typecheck` → `pnpm test`. Users do not need a build step.

Built on [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness). Buttons inspired by [DeepSeek Chat Demo](https://github.com/deepseek-ai/chat-demo). [MIT license](LICENSE) · [Third-party notices](NOTICE)
