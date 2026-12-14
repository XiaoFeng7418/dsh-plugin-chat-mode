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

In the desktop app, open **Plugins → Add plugin** and paste the address for [v0.7.0](https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/releases/tag/v0.7.0).

```text
github:XiaoFeng7418/dsh-plugin-chat-mode#v0.7.0
```

Quit DSH completely, including the system tray, and reopen it. Start a conversation and select **Chat Mode (lightweight+)**. Look for two buttons on the left of the composer. A browser refresh alone may keep the old client bundle.

This plugin coexists with the built-in `chat` preset in DSH 0.3 and leaves Standard and other presets untouched. If you are upgrading from v0.5.0 or earlier, choose `chat-mode` in a new conversation. Existing `chat` sessions do not migrate automatically.

<details>
<summary>CLI, release archive and local development</summary>

Choose one command. Replace `desktop` with your profile name if needed.

```sh
# Pin the release
dsh plugin --profile desktop add github:XiaoFeng7418/dsh-plugin-chat-mode#v0.7.0

# Install the release archive
dsh plugin --profile desktop add https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/releases/download/v0.7.0/dsh-plugin-chat-mode-0.7.0.tgz

# Install from the default branch
dsh plugin --profile desktop add github:XiaoFeng7418/dsh-plugin-chat-mode

# Link a local directory
dsh plugin --profile desktop add /absolute/path/to/dsh-plugin-chat-mode
```

</details>

<details>
<summary>DSH Go on Android and engine compatibility</summary>

Switch to the **web interface** from the DSH Go sidebar. Under **Plugins → +**, add the GitHub address above and enable the plugin. Choose **Chat Mode (lightweight+)** in a new conversation. The native interface does not list DSH presets.

The plugin supports the tool interfaces in `0.2.2-rc.1` (DSH Go), `0.2.2-rc.5` and `0.3.0-rc.1`. On some engines, `agent-teams` registers tools directly on individual agents. If you do not use teams, disabling that plugin can further reduce input size. See the [engine notes](docs/TECHNICAL_en.md).

</details>

## In the composer

- **DeepThink** switches between `off` and `high`. The button also reflects `low`, `high` or `max` selected through the model picker or `/think`.
- **Search** enables `web_search` and `web_fetch` for the current conversation. Clicking the button makes no model call. Subsequent replies can use the web as needed.
- **Images and files** can go straight into the conversation. The host and model handle images. Text and DOCX files include the first 8,192 characters inline, with the rest available on demand. Files over 32 MiB are skipped. For PDFs and legacy `.doc` files, send a screenshot or convert the file first.

Both buttons appear only in this preset. The icons follow the motion of the DeepSeek web composer and can reverse mid-animation. With reduced motion enabled, they switch directly to their final state.

## Commands

Type these commands into the composer. DSH handles them locally without calling the model.

| Command | Effect |
| --- | --- |
| `/chat` or `/chat status` | Show tone, temperature, web access, thinking level, prompt length and search provider. Also refreshes the local Search button |
| `/chat help` | List commands |
| `/think on`, `/think off` | Toggle thinking. `on` selects `high` |
| `/think low`, `/think high`, `/think max`, `/think auto` | Choose an effort level or restore the adapter default |
| `/web on`, `/web off` | Toggle Search |
| `/tone web`, `/tone empty`, `/tone concise`, `/tone creative` | Choose conversational, no system prompt, direct answers or brainstorming |
| `/tone custom <text>` | Supply a custom prompt |
| `/temp auto`, `/temp off`, `/temp 0.9` | Follow the tone, omit temperature or set a value from `0` to `1.5`. Thinking requests omit temperature |
| `/chat savings` | Compare recorded input usage with the configured Standard baseline |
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

Plugins, history, attachments and search all affect the result. Some hosts serialize an empty `tools` array. Other plugins can still add tools or context. `/chat savings` uses a default baseline of 35,967 input tokens per call. Set `savingsBaseline` to your own measurement for a more useful estimate. Actual billing can differ.

## Configuration and development

Use `/chat save` for common settings. You can also edit `~/.dsh/chat-mode.json` (or `$DSH_HOME/chat-mode.json` if set) and restart DSH to load new defaults.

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
