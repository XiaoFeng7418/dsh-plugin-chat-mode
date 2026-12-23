<h1 align="center">Chat Mode for DeepSeek Harness</h1>

<p align="center">简体中文 · <a href="README_en.md">English</a></p>

<p align="center">
  <a href="https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/releases/latest"><img src="https://img.shields.io/github/v/release/XiaoFeng7418/dsh-plugin-chat-mode?color=3863fd" alt="GitHub release"></a>
  <a href="https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/actions/workflows/ci.yml"><img src="https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT"></a>
</p>

<p align="center">在 DSH 里轻松聊天。省去工作流提示和环境快照，需要时再打开深度思考与智能搜索。</p>

<p align="center"><img src="assets/toggles.gif" width="430" alt="新版输入框的深度思考与智能搜索按钮依次开启、关闭"></p>

<p align="center"><a href="#安装与升级">安装与升级</a> · <a href="#常用命令">常用命令</a> · <a href="docs/TECHNICAL.md">技术说明</a> · <a href="CHANGELOG.md">更新记录</a></p>

## 安装与升级

**适配版本**：DSH `>=0.2.2-rc.1 <0.4.0-0`，以及预览版 `0.4.0-alpha.1`。使用 `0.3.0-rc.4` 无需升级 DSH；切换到 alpha.1 前请先将插件更新至 v0.7.7 或更高版本。

在桌面端打开 **插件 → 添加插件**，粘贴下面的地址安装 [v0.7.7](https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/releases/tag/v0.7.7)。

```text
github:XiaoFeng7418/dsh-plugin-chat-mode#v0.7.7
```

完全退出 DSH（包括系统托盘）并重新打开。新建会话，选择 **Chat Mode（轻量增强）**。输入框左侧出现两个开关就可以使用了。只刷新网页可能仍会加载缓存的旧版按钮。

本插件与 DSH 0.3 自带的「聊天模式」可以并存，也不会改动 Standard 等预设。从 v0.5.0 或更早版本升级时，旧的 `chat` 会话不会自动迁移，请在新会话里选用 `chat-mode`。

<details>
<summary>CLI、发行包与本地开发安装</summary>

按需选择一种方式。使用其他配置时，把 `desktop` 换成对应的 profile 名称。

```sh
# 固定版本
dsh plugin --profile desktop add github:XiaoFeng7418/dsh-plugin-chat-mode#v0.7.7

# 直接安装发行包
dsh plugin --profile desktop add https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/releases/download/v0.7.7/dsh-plugin-chat-mode-0.7.7.tgz

# 使用默认分支的源码
dsh plugin --profile desktop add github:XiaoFeng7418/dsh-plugin-chat-mode

# 挂载本地目录
dsh plugin --profile desktop add /absolute/path/to/dsh-plugin-chat-mode
```

</details>

<details>
<summary>DSH Go（安卓）与引擎兼容性</summary>

在 DSH Go 侧栏切换到**网页界面**，通过 **插件 → +** 添加上面的 GitHub 地址并启用。新建会话时选择 **Chat Mode（轻量增强）**。原生界面不显示 DSH 的预设列表。

在 DSH `0.3.0-rc.4` 和 `0.4.0-alpha.1` 的独立 Web 环境中，普通对话请求包含 0 个工具，开启搜索后有 2 个，再附上文件时共 3 个。关闭搜索后，下一轮纯文本请求恢复为 0 个。验证使用合成模型和模拟搜索结果。

`0.3.0-rc.1` 上直接注册到智能体的团队工具仍可能保留。插件也兼容 `0.2.2-rc.1`（DSH Go）和 `0.2.2-rc.5`，详见[引擎差异](docs/TECHNICAL.md)。

</details>

## 在输入框里切换

- **深度思考**开启时优先选 `high`，否则选模型支持的其他思考档位。模型无法在思考和 `off` 之间切换时，按钮不可用。
- **智能搜索**为当前会话启用 `web_search` 和 `web_fetch`。默认用预设独立的 `deepseek-official` 搜索和 `http` 抓取。设 `webSearchProvider` 为 `inherit` 可跟随宿主设置。点击开关本身不会发起搜索。
- **图片与附件**可直接拖入对话。图片由宿主和模型处理，支持 UTF-8、带 BOM 的 UTF-16 文本和 DOCX。长文件按需分页，翻页不会截断表情或生僻字。插件不加载超过 32 MiB 的文件，也不提取 PDF 和旧版 `.doc`，可改传截图或转换格式。

两个开关只在本预设显示。切换时图标会像 DeepSeek 网页版一样收放或转动，途中反向切换会接着当前进度播放。启用系统的「减少动态效果」后，图标直接切换到最终状态。

## 常用命令

在聊天框里输入即可。这些命令由 DSH 在本地执行，不会额外请求模型。

| 命令 | 作用 |
| --- | --- |
| `/chat` 或 `/chat status` | 查看语气、温度、联网、思考档位、提示词长度和搜索通道。也可用来校准本机的搜索按钮 |
| `/chat help` | 查看命令帮助 |
| `/think on`、`/think off` | 开关思考，`on` 对应 `high` |
| `/think low`、`/think high`、`/think max`、`/think auto` | 选择模型支持的档位。`auto` 恢复适配器默认值，首轮也生效 |
| `/web on`、`/web off` | 开关智能搜索 |
| `/tone web`、`/tone empty`、`/tone concise`、`/tone creative` | 自然对话、清空系统提示、简洁直答、创意发散 |
| `/tone custom <文案>` | 使用自己的提示词，保留正文中的换行和缩进 |
| `/temp auto`、`/temp off`、`/temp 0.9` | 跟随语气、停发温度或指定 `0` 到 `1.5` 的数值。仅在确认本次请求不思考时发送 |
| `/chat savings` | 按本会话每步助手回复的最终用量，估算相对 Standard 基线节省的输入量 |
| `/chat save` | 保存语气、自定义提示词、联网开关和明确指定的温度设置，不保存思考档位 |

如果在另一台设备上操作过搜索开关，或重启后按钮与实际状态不一致，在当前客户端输入 `/chat` 即可同步。

## 能减少多少输入？

在一台装有较多插件的桌面端上，用同一句话开启新会话时，从 Standard 切换到 `web-tone`，输入量由 **35,967 降到 1,880 tokens**，这次测量减少了约 **94.8%**。`empty` 档为 1,842 tokens。

<details>
<summary>查看这次测量的用量截图</summary>

| Standard | Chat Mode · web-tone |
| :---: | :---: |
| ![Standard 输入用量](assets/standard-36k.png) | ![Chat Mode 输入用量](assets/chat-mode-1.9k.png) |

</details>

这次测量的结果受插件、会话历史、附件和搜索状态影响。`/chat savings` 的输入量包含缓存读取和写入，不重复累加流式用量，也不计标题生成。默认基线为每次 35,967 个输入 token，可用自己的测量值设置 `savingsBaseline`。估算未按费率折算。

## 配置与开发

通常用 `/chat save` 就够了。也可以编辑 `~/.dsh/chat-mode.json`（设置了 `DSH_HOME` 时为 `$DSH_HOME/chat-mode.json`），重启后使用新默认值。

支持带 BOM 的 UTF-8 文件。若原配置无法解析，保存时会先在同一目录留下 `.bak` 备份。备份失败则不覆盖原文件。

```json
{
  "promptMode": "web-tone",
  "includeDate": true,
  "temperature": 1,
  "defaultThinking": "off",
  "webSearch": false
}
```

完整字段、诊断日志和请求示例见[技术说明](docs/TECHNICAL.md)。本地开发使用 Node.js 20+ 和 pnpm。

```sh
pnpm install --frozen-lockfile
pnpm run typecheck
pnpm test
```

插件基于 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 的预设和客户端扩展机制，按钮设计参考 [DeepSeek Chat Demo](https://github.com/deepseek-ai/chat-demo)。采用 [MIT 许可](LICENSE)，第三方声明见 [NOTICE](NOTICE)。
