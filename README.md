<h1 align="center">Chat Mode for DeepSeek Harness</h1>

<p align="center">简体中文 · <a href="README_en.md">English</a></p>

<p align="center">
  <a href="https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/releases/latest"><img src="https://img.shields.io/github/v/release/XiaoFeng7418/dsh-plugin-chat-mode?color=3863fd" alt="GitHub release"></a>
  <a href="https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/actions/workflows/ci.yml"><img src="https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT"></a>
</p>

<p align="center"><strong>官方聊天模式的超省 Token 增强版。</strong><br>日常对话默认不带工具定义，需要时再开启搜索或上传文件。免构建，零运行时依赖。</p>

<p align="center"><img src="assets/toggles.gif" width="430" alt="深度思考与智能搜索按钮依次开启、关闭"></p>

<p align="center"><a href="#安装与升级">安装与升级</a> · <a href="#常用命令">常用命令</a> · <a href="#能减少多少输入">用量实测</a> · <a href="docs/TECHNICAL.md">技术说明</a> · <a href="CHANGELOG.md">更新记录</a></p>

只想打开就聊，选 DSH 内置的 `chat`。想自己决定何时带上联网工具、切换回答风格或阅读长文档，选独立插件 `chat-mode`。两者可以并存。

| 场景 | DSH 内置 `chat` | Chat Mode · `chat-mode` |
| --- | --- | --- |
| 纯文本对话 | 搜索与抓取服务就绪时提供相应工具 | **默认 0 个工具**，开启搜索后提供 2 个¹ |
| 输入框 | 宿主原生控件 | 增加「深度思考」「智能搜索」双按钮 |
| 回答风格 | 内置身份提示，另附日期等提醒 | 5 种语气、可选日期（`includeDate`）、思考时不发 `temperature` |
| 阅读文件 | 预设未提供 `read_attachment` | 文本、源码、CSV、DOCX 自动预览，长文按需翻页 |
| 长对话与控制 | 自动压缩及 `/compact` | 自动压缩、本地控制命令、用量估算 |
| 使用方式 | DSH 0.3 系列及下列 0.4 预览版内置 | 另装插件，兼容 DSH Go、0.3 系列及下列预览版 |

¹ 统计默认设置下、未上传文件时模型可见的工具定义数。部分旧宿主可能保留额外工具。见[实测版本与引擎差异](docs/TECHNICAL.md#引擎版本差异)。

## 安装与升级

**适配范围**

- v0.7.11（待发布）支持 DSH `0.4.0-alpha.1`、`0.4.0-alpha.2`、`0.4.0-alpha.3`、`0.4.0-rc.1`、**`0.4.0-rc.2` 和 `0.4.1-alpha.1`**，不自动放行其他 0.4 版本。
- 旧版范围保持为 `>=0.2.2-rc.1 <0.4.0-0`，包含 DSH Go、`0.2.2-rc.5` 和 0.3 系列。

以下安装示例仍固定为 [v0.7.10](https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/releases/tag/v0.7.10)；DSH `0.4.0-rc.2` 和 `0.4.1-alpha.1` 请等待 v0.7.11 发布。在 **插件 → 添加插件** 中粘贴下方地址。

```text
github:XiaoFeng7418/dsh-plugin-chat-mode#v0.7.10
```

完全退出 DSH（含系统托盘）并重启，**新建会话**，选择 **Chat Mode（轻量增强）**。旧会话里的工作目录可能随历史再次发送。从 v0.5.0 或更早版本升级时，旧 `chat` 会话不会自动迁移。

DSH `0.4.1-alpha.1` 将 `ptc` 显示为「智能体模式」、`standard` 显示为「传统模式」。关闭「传统模式」，甚至同时关闭官方「聊天模式」，本插件的 `chat-mode` 依然默认可见，无需额外开启开关。

<details>
<summary>CLI 安装与 DSH Go（安卓）</summary>

桌面端也可任选一条命令安装，其他配置请替换 `desktop`：

```sh
dsh plugin --profile desktop add github:XiaoFeng7418/dsh-plugin-chat-mode#v0.7.10
dsh plugin --profile desktop add https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/releases/download/v0.7.10/dsh-plugin-chat-mode-0.7.10.tgz
```

DSH Go 请先在侧栏切换到**网页界面**，通过 **插件 → +** 添加上面的 GitHub 地址并启用。原生界面不列出预设。

</details>

## 在输入框里切换

- **深度思考**：优先开启 `high`，否则选模型支持的其他思考档位。模型不能在思考和 `off` 之间切换时，按钮不可用。
- **智能搜索**：为当前会话提供 `web_search` 和 `web_fetch`。点击开关不会立即联网。重启或跨设备操作后若状态不同步，输入 `/chat` 校准。
- **图片与文件**：图片交给支持视觉的模型。文件支持 UTF-8、带 BOM 的 UTF-16 文本及 DOCX；不提取 PDF 或旧版 `.doc`，单个文件上限 32 MiB。见[附件规则](docs/TECHNICAL.md#附件与图片)。

两个按钮仅在本预设显示，支持动效中途反向播放和系统「减少动态效果」设置。

## 常用命令

控制命令由 DSH 本地执行，**命令本身消耗 0 个模型 Token**。之后的对话、工具结果和附件内容仍计入用量。

| 命令 | 作用 |
| --- | --- |
| `/chat`、`/chat status`、`/chat help` | 查看会话状态或帮助 |
| `/think on`、`/think off`、`/think auto` | 请求 `high`、关闭思考或恢复模型默认；也可指定 `low`、`high`、`max` |
| `/web on`、`/web off` | 开关搜索与网页抓取 |
| `/tone web`、`/tone empty`、`/tone concise`、`/tone creative`、`/tone custom <文案>` | 自然对话、空提示、简洁、创意或自定义 |
| `/temp auto`、`/temp off`、`/temp 0.9` | 跟随语气、停发温度或指定 `0`–`1.5`；仅确认不思考时发送 |
| `/chat savings` | 按可配置的 Standard 基线估算输入量差额，不是账单 |
| `/chat save` | 保存语气、自定义提示词、联网开关和显式温度设置，不保存思考档位 |

## 能减少多少输入？

用 DSH `0.3.0-rc.4` 和 `deepseek-flash` 测试 v0.7.8。关闭思考，分别新建三个会话，发送同一句「用一句话打个招呼。」

| 内置 `chat`（两项联网工具可用） | 插件默认 | 插件 `/web on` |
| ---: | ---: | ---: |
| 416 tokens | **58 tokens** | 402 tokens |

本次首轮输入包含缓存读取。插件默认比内置 `chat` 少 **86.1%**，开启搜索后少 14 个 Token。三次都没有调用工具。实际差异取决于模型、历史、工具和宿主上下文。[测试方法与统计口径](docs/TECHNICAL.md#首轮输入实测)

<details>
<summary>历史对照：Standard 与旧版插件（不是内置 chat）</summary>

早期在一台装有较多插件的桌面端上，Standard 与旧版 `web-tone` 的首轮输入分别为 35,967 和 1,880 tokens，相差约 94.8%。截图显示的是旧预设名称和取整后的用量。

| Standard | 旧版 Chat Mode |
| :---: | :---: |
| ![Standard 历史用量](assets/standard-36k.png) | ![旧版插件历史用量](assets/chat-mode-1.9k.png) |

</details>

## 配置与开发

常用设置可用 `/chat save` 保存。关闭日期前缀等选项请编辑 `~/.dsh/chat-mode.json`（设置了 `DSH_HOME` 时为 `$DSH_HOME/chat-mode.json`），重启后生效。见[完整配置](docs/TECHNICAL.md#配置)。

在[已验证的宿主](docs/TECHNICAL.md#引擎版本差异)上，Chat Mode 的新会话不会自动附带当前工作目录。手动切换目录的记录、历史消息和附件正文仍可能包含路径。[了解上下文范围](docs/TECHNICAL.md#工作原理)

开发环境：Node.js 20+ 和 pnpm。`pnpm install --frozen-lockfile` → `pnpm run typecheck` → `pnpm test`。用户安装无需构建。

基于 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)，按钮参考 [DeepSeek Chat Demo](https://github.com/deepseek-ai/chat-demo)。[MIT 许可](LICENSE) · [第三方声明](NOTICE)
