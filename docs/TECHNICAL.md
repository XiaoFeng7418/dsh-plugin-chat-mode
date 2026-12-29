简体中文 | [English](TECHNICAL_en.md)

# 技术说明

面向想了解实现细节、排查差异或自行验证的读者。日常使用看 [README](../README.md) 即可。

## 工作原理

- **预设与工具**：`cordis.patch.yml` 插入 `preset-chat-mode` 行（`config.id: chat-mode`）。它不挂载常规工作工具。`chat-mode` 插件按会话和当前消息决定是否提供联网与附件工具。
- **系统提示**：`chat-mode` 通过 `complete: true` 替换其他系统提示段。`text` 从 `context.agent` 读取会话语气，不再拼接工程规则和默认身份段。
- **工作目录**　`suppressRuntimeContext()` 只关闭可选上下文。v0.7.8 在 `chat-mode` 预设内将 `working-directory:current` 注册为可选项，首次组装和发送前刷新时都不再自动附带目录。宿主照常校验目录，其他必需上下文与其他预设不受影响。旧宿主缺少相应接口或同名注册冲突时，沿用原有行为，仍可能发送目录。
- **历史与路径**　插件不会改写历史消息或压缩摘要。用 v0.7.7 创建会话再升级续聊时，宿主虽然标记旧快照失效，仍会把原文发给模型。要避免重发旧路径，请新建会话。主动切换目录的通知、手动输入的路径以及附件内容仍可能进入请求。
- **工具过滤**在预设和智能体两层调用 `tools.restrict`。搜索或附件状态变化时，先释放旧限制再设置新名单，避免多次限制取交集。切换到其他预设、销毁智能体或卸载插件时释放相应限制。
- **温度**由 `agent/request` 按本次请求已确定的 `reasoningEffort` 处理。切换下一轮模型不会改变当前请求。插件不改写 `provider`、`model` 或 `reasoningEffort`。
- **压缩**：预设挂载 `compaction-basic`，在上下文压力下自动压缩，不为普通对话添加工具定义。
- **预设隔离**：使用独立的 Loader 行和预设 ID，不替换 `standard`、`ptc`、`minimal` 或官方 `chat`。
- **安装流程**：`dsh plugin add` 把包写进 profile 依赖与 `dsh.profile.bundles`，bundle 的 `dsh.bundle.patch` 指向 `cordis.patch.yml`，Loader 启动时插入 `preset-chat-mode` 行。

## 请求体形态

以下以空历史的 DeepSeek 首轮请求为例。实际字段取决于模型、适配器和插件。

| 字段 | Standard（不是内置 `chat`） | Chat Mode（`web-tone`） |
| --- | --- | --- |
| `system` | 编码助手身份与工作流规则 | 简短的中文语气提示，要求用提问者的语言回答 |
| `tools` | 取决于预设和已启用的插件 | 默认不带工具定义，按需提供联网和附件工具 |
| `thinking` | 取决于模型和适配器 | 未选档时默认 `off`（需宿主派发 `agent/inbox/claimed`） |
| `temperature` | 取决于调用配置 | 确认关闭思考时默认为 `1` |
| `max_tokens` | Harness 配置的上限 | 同一上限（本插件不修改） |

`promptMode: "empty"` 返回空提示词。是否省略 `system` 字段由适配器决定。无工具时也可能发送 `"tools": []`。两者都不意味着整次请求没有输入开销。

`web-tone`、`concise` 和 `creative` 默认带有本地日期前缀 `今天是YYYY-MM-DD。`。前缀在同一天保持不变，避免逐分钟改变提示词。设置 `includeDate: false` 可以关闭日期。`empty` 与 `custom` 始终不加日期。

### 引擎版本差异

v0.7.11（待发布）的 `engines.dsh` 声明如下。

```text
>=0.2.2-rc.1 <0.4.0-0 || 0.4.0-alpha.1 || 0.4.0-alpha.2 || 0.4.0-alpha.3 || 0.4.0-rc.1 || 0.4.0-rc.2 || 0.4.1-alpha.1
```

市集和宿主匹配时包含预发布版。第一段保留 DSH Go 和 0.3 系列，后续各项逐个放行指定的 0.4 版本。v0.7.10 尚未放行 `0.4.0-rc.2` 和 `0.4.1-alpha.1`；v0.7.11 补上这两项，不自动接受后续预发布版或正式版。以下旧版本功能记录来自 v0.7.10 的验证，不代表已对新版本重复全部场景。

**v0.7.11 草稿验证状态**：类型检查、全量单测、差异检查与隐私串扫描通过。两个新宿主的临时运行时均因依赖下载网络错误未完成安装，尚未取得实际加载、界面操作或附件端到端冒烟结果。`0.4.0-rc.2` 的[新文本文件权限变更](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.4.0-rc.2/docs/upgrade-guide/v0.4.0-rc.2/new-text-file-permissions/guide.zh.md)针对 POSIX 上 `write`、`apply_patch` 新建文件及 `ctx.fs.writeText`；本次未实测 POSIX 权限位。

**功能验证**　在下表六个版本的独立 Web 配置中加载 v0.7.10。宿主实际调度搜索、抓取和长文本附件翻页，模型与联网结果由测试程序模拟。每版新建的 Chat Mode 会话中，连续五次请求都没有自动附带工作目录快照。Standard 仍附带目录，内置 `chat` 仍省略目录。

| DSH 版本 | 模拟模型上下文窗口（tokens） |
| --- | ---: |
| `0.3.0-rc.4`、`0.3.0-rc.5`、`0.4.0-alpha.1` | 131,072 |
| `0.4.0-alpha.2`、`0.4.0-alpha.3`、`0.4.0-rc.1` | 65,536 |

| 请求 | 工具数 | 工具名 |
| --- | ---: | --- |
| 普通对话 | 0 | 无 |
| 开启智能搜索 | 2 | `web_search`、`web_fetch` |
| 保持搜索开启，上传长文本文件 | 3 | `web_search`、`web_fetch`、`read_attachment` |
| 关闭搜索，下一轮只发文字 | 0 | 无 |

表中统计的是模型可见的工具定义，不是实际调用次数。文件读取权限只保留到下一条用户消息；若搜索保持开启，下一轮纯文本仍有两个联网工具。

- `/web on` 只开启网页搜索与抓取。在 `0.4.0-rc.1` 上，普通对话和开启搜索后的请求都没有 `session_search` 或 `session_event_search`。
- 六版在上表的窗口下均触发了自动压缩，摘要在当轮和下一轮生效，两轮都没有附带工具定义或工作目录快照。压缩时机取决于宿主和模型。例如，alpha.1 默认预留 65,536 tokens，用同样大小的窗口测试时未触发自动压缩。
- 在 `0.4.0-rc.1` 上分别用 `off` 和 `high` 连续发送长文本。两次都在第 11 轮发送前触发压缩，摘要请求使用同一个模型并[沿用当前思考档位](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.4.0-rc.1/packages/compaction/compaction-basic/src/summarizer.ts#L217-L233)。
- 预设直接调用 `tools.setRoot()`，不依赖 alpha.1 移除的工具注册表选择器。为兼容旧版，客户端仍注入 `remote.commands`。上述 0.4 版本的 Cordis 会将其规范化为 `remote:commands`。
- rc.4 的 `cua_run_code` 直接注册在智能体上，绕过继承层限制。提供 `tools.setRoot()` 的宿主额外使用预设级白名单：声明和调用都只能从当前可见工具中选择上述三个名称。不修改其他预设，也不要求旧宿主安装新的工具注册表包。
- 在缺少完整过滤能力的旧宿主（如 `0.3.0-rc.1`）上，直接注册到智能体的团队工具仍可能保留。
- `0.2.2-rc.1`（DSH Go）也可能保留团队工具，且不派发 `agent/inbox/claimed`。插件在 `agent/pre-step` 读取当前用户消息。
- `0.2.2-rc.5` 支持 `tools.definitions()` 和注册时的 `when`。`0.3` 用 `tools.getAll()` 枚举工具，按智能体的 `allow` 名单控制可见性。

两层限制都优先用 `allow`。预设无法放行本层工具时，改用枚举得到的 `deny` 名单，无法枚举时用 `allow: []` 屏蔽继承工具。智能体若无法应用指定名单，优先尝试空名单。`run_code` 不进入限制名单。

### 与官方 `chat` 预设共存

上表六版的内置 `preset-chat`（`id: chat`）配置文件内容相同，均使用 `compaction-basic`。可查阅 [0.3.0-rc.4](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.3.0-rc.4/packages/bundle/web-app/presets/chat.patch.yml) 与 [0.4.0-rc.1](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.4.0-rc.1/packages/bundle/web-app/presets/chat.patch.yml) 的 `chat.patch.yml`。

- **提示与提醒**　两个预设都将工作目录设为可选并关闭可选环境上下文。官方 `persona` 使用完整身份提示，`latest-reminder` 在收到用户输入时通过用户角色的 `<system-reminder>` 补充日期、星期、平台和语言。本插件按语气添加可选的本地日期，不挂载该提醒组件。
- **联网**：官方原生工具注册表仅允许 `web_search` 和 `web_fetch`，`tool-web` [按服务就绪状态](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.3.0-rc.4/packages/web/tool-web/src/readiness.ts)决定实际提供哪些工具。插件默认关闭两者，`/web on` 后才放行；能否成功调用还取决于服务和凭据。
- **控制与附件**：内置预设另挂载 `command-compact`，提供手动 `/compact`。插件保留自动压缩，提供自己的五组本地命令和仅针对当前上传文件的 `read_attachment`。这不是对宿主其他命令或附件能力的限制。

自 v0.6.0 起，[本插件的补丁](../cordis.patch.yml) 使用 `preset-chat-mode` / `chat-mode`，避免与官方 `preset-chat` / `chat` 重名。新建会话时选择「Chat Mode（轻量增强）」。旧版插件创建的 `chat` 会话不会自动迁移。

DSH `0.4.1-alpha.1` 将 `ptc` 显示为「智能体模式」、`standard` 显示为「传统模式」，默认关闭传统模式并隐藏 `minimal`。聊天开关只过滤官方内置 `chat`；传统模式开关只控制声明了 `availability: legacy` 的预设。本插件既不是 `chat`，也未声明 `availability`，所以双开关均关闭时仍默认可见、可在尚未锁定模式的会话中选择，无需额外开启开关。见官方[会话模式升级指南](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.4.1-alpha.1/docs/upgrade-guide/v0.4.1-alpha.1/session-modes/guide.zh.md)。

## 思考档位与温度

可选档位取决于当前提供商和模型。按钮从 `off` 开启时优先选 `high`，其次选模型默认的思考档位，再选第一个非 `off` 档。模型必须同时支持关闭和开启思考才能切换。

`/think on` 明确请求 `high`。`/think` 在宿主提供 `resolveCallConfig` 时先校验，再调用 `agent.model.select()`。连续执行时只接受该会话最后一次校验；取消、切换模型或不支持的档位都不会覆盖原选择。`/think auto` 清除指定档位，首轮也沿用适配器默认值。

仅当本次请求的档位为 `off`，或档位为 `auto`／未指定且同一路由的模型明确不支持思考时，才允许发送 `temperature`。其他情况和 `/temp off` 都会移除已有温度。`/temp auto` 和切换语气会更新插件上次写入的值，保留其他来源设置的不同值。

`/temp` 的有限数值超出 `0`–`1.5` 时会被限制到边界；配置文件里越界的 `temperature` 则会被忽略。`/tone web` 是 `/tone web-tone` 的别名，`/tone custom` 会去掉首尾空白，保留正文内部的换行与缩进。v0.7.8 在系统提示段设置 `interpolate: false`。`/tone custom` 和配置文件里的 `customPrompt` 都按原文保留 `{{model}}`、`{{示例}}` 等文本，不会触发宿主变量替换或未知变量错误。

## 搜索通道与用量

`chat-mode` 与 `web` 服务同在 `chat-web` 隔离组，默认使用 `deepseek-official` 搜索和 `http` 抓取。`webSearchProvider: "inherit"` 优先使用宿主根级 `web`，不可用时回退到预设通道。`web_search` 将当前请求的提供商作为 `llmProvider` 传给各条查询，取消后不再发起后续查询。

`/chat savings` 只统计本模式下 `assistant/message` 提交的最终 `usage`，助手每步上报的用量只计一次。输入为 `inputTokens + cacheReadTokens + cacheWriteTokens`，输出为 `outputTokens`。不另加 `totalTokens` 或 `reasoningTokens`，不计流式中间值和标题生成。会话从宿主释放时清除计数。

估算差额 = `savingsBaseline` × 已统计请求次数 − 累计输入。基线默认值为 35,967，源自下方较早的 Standard 测量，**不是内置 `chat` 的用量**。可用相同模型和常用工作区的实测值校准。计数包含缓存 Token，但不换算费用。

多条搜索按去重后的顺序执行（最多 10 条），每条最多保留 10 个不同的来源链接。一次搜索共享 20,000 个 UTF-16 代码单元的提供商内容预算，优先保留完整链接。部分查询失败时保留其余结果，全部失败才报错。取消会立即停止等待，不保证上游服务也停止处理。

### 首轮输入实测

在 Windows 桌面端自带的 DSH `0.3.0-rc.4` 上，以独立 Web 配置加载 v0.7.8。使用同一空目录、`deepseek-official` / `deepseek-flash`、思考 `off`、输出上限 64 tokens，关闭标题生成。每组均新建空白会话，只发一次「用一句话打个招呼。」，不上传附件。第三组先执行 `/web on`。没有实际调用工具。

| 预设 | 首轮工具定义 | 温度 | 实际输入 Token |
| --- | --- | --- | ---: |
| 内置 `chat` | `web_search`、`web_fetch` | 未指定 | 416 |
| 插件 `web-tone`（默认） | 无 | 1 | 58 |
| 插件 `web-tone` + `/web on` | `web_search`、`web_fetch` | 1 | 402 |

这次内置 `chat` 的 416 个输入 Token 包括 160 个普通输入和 256 个缓存读取。两组插件请求的缓存读写均为 0。相比内置 `chat`，插件默认少 358 个输入 Token（约 86.1%），开启搜索后少 14 个。两种预设的工具描述、提示词和宿主提醒都有差异。复测时请核对 `request/header` 中的工具和 `assistant/message` 中的最终 `usage`。`/chat savings` 使用的是 Standard 基线。

[上次 v0.7.7 实测](https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/blob/383e37623704b71f9ac8135342b7b5de17df1f58/docs/TECHNICAL.md#首轮输入实测)中，内置 `chat`、插件默认、插件开启搜索分别为 416、109、453 个输入 Token，插件默认少约 73.8%。这次两组插件请求都比上次少 51 个 Token。旧版会附带目录快照，路径长度会影响差值。两次测量都只代表各自的首轮请求。

**历史示例**：[旧版测量记录](https://github.com/XiaoFeng7418/dsh-plugin-chat-mode/blob/5b76b043bbfa077ce070a6353897581de16af19b/README.md)中的 Standard 为 35,967，旧版 `web-tone` 为 1,880，`empty` 为 1,842 个输入 Token。当时 Standard 开启思考，插件关闭思考；README 中约 94.8% 的差异只代表那次环境，不能与上表混用。

## 配置

从低到高依次为内置默认值、`cordis.patch.yml` 行配置、`~/.dsh/chat-mode.json`（设置了 `DSH_HOME` 时为 `$DSH_HOME/chat-mode.json`）。用户文件缺失时仍使用行配置。无法解析的文件会被忽略并发出警告。只需写希望覆盖的字段，例如：

```json
{
  "promptMode": "web-tone",
  "includeDate": false,
  "webSearch": false
}
```

| 选项 | 取值 | 默认 | 作用 |
| --- | --- | --- | --- |
| `promptMode` | `web-tone`、`empty`、`concise`、`creative`、`custom` | `web-tone` | 系统提示风格 |
| `customPrompt` | 字符串 | `""` | `promptMode: custom` 时使用 |
| `includeDate` | `true` / `false` | `true` | 给 `web-tone`／`concise`／`creative` 前置「今天是YYYY-MM-DD。」；`empty` 与 `custom` 永不加 |
| `temperature` | `0`–`1.5` 的数字或 `null` | `1` | 非创意语气的默认温度。`null` 关闭该默认值 |
| `creativeTemperature` | `0`–`1.5` | `1.28` | `creative` 风格且温度仍是 `auto` 时使用 |
| `webSearch` | `true` / `false` | `false` | 新会话默认是否放行联网工具 |
| `webSearchProvider` | `deepseek-official` / `inherit` | `deepseek-official` | Chat 预设内隔离的搜索通道；`inherit` 使用宿主全局 `web` 设置 |
| `savingsBaseline` | 有限正数 | `35967` | `/chat savings` 对照的 Standard 输入 Token 基线 |
| `defaultThinking` | `off` / `follow-ui` | `off` | DeepSeek 首轮未选档时关闭思考，`follow-ui` 保留宿主选择 |
| `traceFile` | 路径或 `null` | `null` | 可选诊断输出，见下 |

### 保存与恢复

- 使用 UTF-8 JSON 对象，允许带 BOM。`/chat save` 合并未管理的字段，写入同目录临时文件后替换目标。原文件无法解析时先保留一份 `chat-mode.json.<随机标识>.bak`；读取、备份或写入失败会返回错误。恢复时先检查并修正备份内容，再替换配置文件、重启 DSH。
- 在 rc.4 上，`/tone` 不再把原始参数重复写入 `command/run`。自定义提示词仍会作为系统提示发送给模型，可能出现在宿主会话记录中；执行 `/chat save` 时也会写入本地配置。
- 切换预设、销毁智能体或会话、卸载插件时清理当前附件列表和工具限制。

### `traceFile` 诊断

路径以 `~/` 或 `~\` 开头时展开为用户主目录，其他相对路径不变。

```json
{ "traceFile": "~/.dsh/chat-mode-trace.jsonl" }
```

每行一个 JSON 对象。`agent/inbox/claimed` 记录默认档位决策（`0.2.2-rc.1` 不派发此事件），`agent/request` 记录路由、档位与温度，`llm/usage` 记录最终输入输出量。插件不主动写入消息正文或系统提示原文，但日志可能包含会话 ID、模型选择、工具名称和配置文件路径。分享前请检查并脱敏。

可在会话日志中核对 `request/header` 中的模型、工具与控制项，以及 `system/message` 中的系统提示。

### 关于默认值

- `defaultThinking: off` 只作用于还没有记录思考档位的会话首轮，且只在 DeepSeek 路由上；恢复/继续的会话保留原有记录，你之后在界面里的选择优先。
- 会话的语气、温度和搜索设置保存在内存中。`/chat save` 写入语气、自定义提示和联网开关；显式温度写入数值，`/temp off` 写入 `null`，`/temp auto` 不覆盖文件中已有的温度。`creative` 在自动档下使用 `creativeTemperature`。思考档位由宿主管理，不随插件设置保存。

## 输入框按钮与动画

宿主以普通脚本加载 `client.js`。脚本通过 `window.__ModuleLoader__.load({ id, factory })` 注册，从宿主取用 React。客户端扫描器只读取已激活的 Loader 行，因此补丁提供根级 `chat-mode-client` 行。`clientOnly: true` 让服务端跳过该行的智能体初始化。

- **布局**：组件挂载到 `conversation.input.left`，只有 `agentPreset` 投影为 `chat-mode` 时才渲染。按钮靠近附件入口，不随右侧模型档位的文字宽度移动。切换会话会重建组件，避免继承上个会话的动画和请求状态。
- **切换预设**：离开 Chat 后，输入框只监听预设切换，不再测量主题或订阅模型目录和搜索开关。切回时在首次绘制前恢复主题和搜索状态，不会把恢复状态当作一次点击。已离开 Chat 的请求不会重新挂载工具限制或计入用量。
- **深度思考**：通过 `useSyncExternalStore` 订阅当前会话的模型目录，读取 `pending ?? current`。点击调用 `directory.select()`，选档失败后宿主清除 `pending`，按钮回到原档位。
- **智能搜索**：按钮调用 `remote.commands.execute(sessionId, line, [])`。只有 `ok` 为真且 `value.result.kind` 为 `success` 才保存新状态。手动输入命令时，按 `command/executed(sessionId, name, result)` 的位置参数读取 `/web` 和 `/chat` 状态回执，忽略帮助和错误文本。较早的点击回执不会覆盖后来已确认的状态。
- **切换会话**：同一会话的多个输入框共享待确认的搜索开关，输入框重建不会重复发送命令。内存保留最近 256 个确认结果，活跃或等待中的会话不被淘汰。
- **同步范围**：宿主没有提供搜索开关的实时投影。`localStorage` 只缓存本客户端最后确认的选择。在其他设备改过开关或宿主重启后，可以输入 `/chat` 重新同步。

图标使用 `14 × 14` 的 SVG 坐标系。`useIconMotion` 通过 Web Animations API 在 420 毫秒内插值。思考图标的两条椭圆保持 ±45°，短半径从 3.36 收到 1.73，最窄时刻相差约 100 毫秒。中心点单独缩放。地球图标固定外圈、赤道和两极，三条经线通过调整贝塞尔曲线的横坐标移动。第 210 毫秒，中间的经线穿过球心，保持可见。

反向切换时沿用原动画的播放进度。首次渲染、启用「减少动态效果」或浏览器不支持动画时，直接展示对应的静态图标。修改客户端脚本后需要完整重启 DSH，包括退出系统托盘，以便宿主更新缓存版本。

## 为什么预设子插件在 UI 里只读

DSH 的 settings 表单只覆盖「active、可唯一寻址的 profile entry」的 volatile 字段；preset 子行属于预设定义的一部分，插件清单里显示为「由 agent preset 提供」，不提供编辑表单——这是为了避免一个模式的行为被本地改动悄悄覆盖。因此调参走用户覆盖文件，而不是在界面上改 preset 行。

## 附件与图片

当前用户消息有带有效 `attachmentId` 的 `file` 块时，即使内容很短，也会放行 `read_attachment`。`agent/pre-step` 将文件块替换为文本预览或不支持该格式的说明。该工具只接受当前列表中的 `attachment_id`，不接收本地路径。下一条纯文本消息清除附件列表，不改变搜索开关。

读取时每块最多 1 MiB，块间检查取消信号。内联和分页返回前都会再次核对当前消息的附件列表；即使下一条消息上传同一个文件，也不会沿用旧请求的读取结果。

| 类型 | 处理方式 |
| --- | --- |
| 原生图片块 | 交给宿主和支持视觉的模型，不单独增加附件工具；以文件形式上传的图片需改为图片上传 |
| 文本、源码、CSV 等 | 默认内联前 8,192 个 UTF-16 代码单元，余下内容按 `offset` 和 `limit` 分页。单次最多 32,768 个代码单元 |
| DOCX | 从 `word/document.xml` 提取段落与表格文字，解压上限为 8 MiB，提取后沿用文本分页规则 |
| PDF、旧版 `.doc`、Excel / PowerPoint 文档、压缩包等 | 不抽取正文，建议转为支持的格式、上传截图或使用 Standard |
| 大于 32 MiB 的文件 | 不解析，请拆分上传或使用 Standard |

支持 UTF-8 与带 BOM 的 UTF-16（小端和大端）。分页沿用从 0 开始的 UTF-16 偏移量，遇到代理对会调整边界。继续读取时请使用上一页给出的 `offset`，末页不再提示续读。DOCX 的 8 MiB 限制同样适用于未压缩的正文，超限时不返回残缺内容。

DOCX 只提取主文档的文字。常见修订中保留插入和移入的内容，跳过删除和移出的文字；域保留已存的显示结果，不读取指令或重新计算。表格按行换行、列间用制表符分隔。该功能不还原 Word 排版，也不能用于清除文档中的隐私信息。

内联预览会发给模型，也可能显示在会话气泡或保留在历史记录中。工具权限到期不等于已发送的内容被删除。插件不会改写已有历史消息。

## 已知限制

- 宿主必需上下文和其他插件以用户消息注入的内容（例如记忆提醒）不属于系统提示。`empty` 或 `includeDate: false` 不能移除这些消息。
- 思考默认关闭是插件策略，不是 DSH 的限制；想默认跟随适配器就设 `defaultThinking: follow-ui`。
- 即使使用 `empty`，宿主仍可能单独请求生成会话标题。是否生成及输出上限由宿主配置决定。
- 需要支持 preset roster 的 DSH 构建：桌面端（Web 界面）可用；`dsh headless` 不组合 preset，无法使用。

## 开发

```sh
pnpm install --frozen-lockfile
pnpm run typecheck   # tsc --noEmit + checkJs
pnpm test            # node:test
```

服务端直接加载 `src/index.js`，客户端为经典脚本，安装无需构建。`dependencies` 和 `peerDependencies` 为空；类型检查和测试依赖仅用于开发。

从默认分支安装：`dsh plugin --profile desktop add github:XiaoFeng7418/dsh-plugin-chat-mode`。挂载本地目录：`dsh plugin --profile desktop add /absolute/path/to/dsh-plugin-chat-mode`。按需替换配置名和路径；修改客户端后完整重启桌面端。
