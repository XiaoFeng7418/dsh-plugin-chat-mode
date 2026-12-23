<h1 align="center">Chat Mode for DeepSeek Harness</h1>

<p align="center"><a href="README.md">简体中文</a> · English</p>

<p align="center">
  <a href="https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/releases/latest"><img src="https://img.shields.io/github/v/release/XiaoFeng7418/dsh-plugin-chat-mode?color=3863fd" alt="GitHub release"></a>
  <a href="https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/actions/workflows/ci.yml"><img src="https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT"></a>
</p>

<p align="center">Chat in DSH without the workflow prompt or environment snapshot. Switch on DeepThink and Search when you need them.</p>

<p align="center"><img src="assets/toggles.gif" width="430" alt="DeepThink and Search turning on and off in the Chinese composer"></p>

<p align="center"><a href="#install-or-update">Install or update</a> · <a href="#commands">Commands</a> · <a href="docs/TECHNICAL_en.md">Technical notes</a> · <a href="CHANGELOG.md">Changelog</a></p>

## Install or update

**Compatibility:** DSH `>=0.2.2-rc.1 <0.4.0-0` and the `0.4.0-alpha.1` preview. You can stay on `0.3.0-rc.4`. Before switching to alpha.1, update Chat Mode to v0.7.7 or later.

In the desktop app, open **Plugins → Add plugin** and paste the address for [v0.7.7](https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/releases/tag/v0.7.7).

```text
github:XiaoFeng7418/dsh-plugin-chat-mode#v0.7.7
```

Quit DSH completely, including the system tray, and reopen it. Start a conversation and select **Chat Mode (lightweight+)**. Look for two buttons on the left of the composer. A browser refresh alone may keep the old client bundle.

This plugin coexists with the built-in `chat` preset in DSH 0.3 and leaves Standard and other presets untouched. If you are upgrading from v0.5.0 or earlier, choose `chat-mode` in a new conversation. Existing `chat` sessions do not migrate automatically.

<details>
<summary>CLI, release archive and local development</summary>

Choose one command. Replace `desktop` with your profile name if needed.

```sh
# Pin the release
dsh plugin --profile desktop add github:XiaoFeng7418/dsh-plugin-chat-mode#v0.7.7

# Install the release archive
dsh plugin --profile desktop add https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/releases/download/v0.7.7/dsh-plugin-chat-mode-0.7.7.tgz

# Install from the default branch
dsh plugin --profile desktop add github:XiaoFeng7418/dsh-plugin-chat-mode

# Link a local directory
dsh plugin --profile desktop add /absolute/path/to/dsh-plugin-chat-mode
```

</details>

<details>
<summary>DSH Go on Android and engine compatibility</summary>

Switch to the **web interface** from the DSH Go sidebar. Under **Plugins → +**, add the GitHub address above and enable the plugin. Choose **Chat Mode (lightweight+)** in a new conversation. The native interface does not list DSH presets.

On isolated DSH `0.3.0-rc.4` and `0.4.0-alpha.1` Web hosts, a plain chat request carried 0 tools, Search added 2, and a file attachment brought the total to 3. With Search off, the next text-only turn returned to 0. The check used a synthetic model and simulated search results.

On `0.3.0-rc.1`, team tools registered directly on the agent can remain visible. The plugin also supports `0.2.2-rc.1` (DSH Go) and `0.2.2-rc.5`. See the [engine notes](docs/TECHNICAL_en.md).

</details>

## In the composer

- **DeepThink** prefers `high` when available and otherwise uses a supported thinking level. The button is unavailable if the model cannot switch between thinking and `off`.
- **Search** enables `web_search` and `web_fetch` for this session. The preset uses its own `deepseek-official` search and `http` fetch by default. Set `webSearchProvider` to `inherit` to use the host settings. Clicking the button makes no search request.
- **Images and files** can go straight into the conversation. The host and model handle images. UTF-8, BOM-marked UTF-16 and DOCX files are paged on demand without splitting emoji or other supplementary characters. Files over 32 MiB are skipped. For PDFs and legacy `.doc` files, send a screenshot or convert the file first.

Both buttons appear only in this preset. The icons follow the motion of the DeepSeek web composer and can reverse mid-animation. With reduced motion enabled, they switch directly to their final state.

## Commands

Type these commands into the composer. DSH handles them locally without calling the model.

| Command | Effect |
| --- | --- |
| `/chat` or `/chat status` | Show tone, temperature, web access, thinking level, prompt length and search provider. Also refreshes the local Search button |
| `/chat help` | List commands |
| `/think on`, `/think off` | Toggle thinking. `on` selects `high` |
| `/think low`, `/think high`, `/think max`, `/think auto` | Choose a supported level. `auto` restores the adapter default, even on the first turn |
| `/web on`, `/web off` | Toggle Search |
| `/tone web`, `/tone empty`, `/tone concise`, `/tone creative` | Choose conversational, no system prompt, direct answers or brainstorming |
| `/tone custom <text>` | Supply a custom prompt, preserving internal line breaks and indentation |
| `/temp auto`, `/temp off`, `/temp 0.9` | Follow the tone, omit temperature or set a value from `0` to `1.5`. Temperature is sent only when thinking is known to be off |
| `/chat savings` | Estimate input savings against the Standard baseline using final usage for each assistant step in this session |
| `/chat save` | Save tone, custom prompt, web access and any explicit temperature setting. Thinking level stays with the session |

If you changed web access on another device or the button looks stale after restarting DSH, run `/chat` in the current client to sync it.

## How much input does it save?

On one desktop with many plugins installed, the same opening message used **35,967 input tokens in Standard and 1,880 in `web-tone`**, a **94.8%** reduction in that setup. The `empty` tone used 1,842 tokens.

<details>
<summary>View the usage screenshots from that comparison</summary>

| Standard | Chat Mode · web-tone |
| :---: | :---: |
| ![Standard input usage](assets/standard-36k.png) | ![Chat Mode input usage](assets/chat-mode-1.9k.png) |

</details>

This earlier measurement depends on plugins, history, attachments and search. `/chat savings` includes cache reads and writes in input, skips interim stream counts and excludes title generation. The baseline is 35,967 input tokens per call. Set `savingsBaseline` to your own measurement. The estimate does not account for billing rates.

## Configuration and development

Use `/chat save` for common settings. You can also edit `~/.dsh/chat-mode.json` (or `$DSH_HOME/chat-mode.json` if set) and restart DSH to load new defaults.

UTF-8 files with a BOM are supported. If the file cannot be parsed, saving first creates a `.bak` copy beside it. If the backup fails, the original is left intact.

```json
{
  "promptMode": "web-tone",
  "includeDate": true,
  "temperature": 1,
  "defaultThinking": "off",
  "webSearch": false
}
```

See the [technical notes](docs/TECHNICAL_en.md) for all options, diagnostics and request examples. Local development requires Node.js 20+ and pnpm.

```sh
pnpm install --frozen-lockfile
pnpm run typecheck
pnpm test
```

Built on the preset and client APIs of [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness). Button design draws on [DeepSeek Chat Demo](https://github.com/deepseek-ai/chat-demo). Released under [MIT](LICENSE). See [NOTICE](NOTICE) for third-party credits.
