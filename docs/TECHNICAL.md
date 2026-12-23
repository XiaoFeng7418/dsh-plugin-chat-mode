简体中文 | [English](TECHNICAL_en.md)

# 技术说明

面向想了解实现细节、排查差异或自行验证的读者。日常使用看 [README](../README.md) 即可。

## 工作原理

- **预设与工具**：`cordis.patch.yml` 插入 `preset-chat-mode` 行（`config.id: chat-mode`）。它不挂载常规工作工具。`chat-mode` 插件按会话和当前消息决定是否提供联网与附件工具。
- **系统提示整体替换**：`chat-mode` 行注册一个 `complete: true` 的 system-prompt section，`assemble()` 之后它成为唯一的 section，Harness 身份、工程规范、persona 段落全部被丢弃。`text` 是个函数，按 `context.agent` 读取会话状态，所以同一个 section 能给不同会话不同语气。`empty` 档的文本为空，序列化时 `system` 字段直接消失。
- **环境快照**：调用 `suppressRuntimeContext()`，OS / Git / cwd / 文件树上下文不再进入提示词。其他插件以 **user 消息**方式注入的内容（工作目录 reminder、记忆插件提示块）不受影响，仍会出现在上下文里。
- **工具过滤**在预设和智能体两层调用 `tools.restrict`。搜索或附件状态变化时，先释放旧限制再设置新名单，避免多次限制取交集。切换到其他预设、销毁智能体或卸载插件时释放相应限制。
- **温度**由 `agent/request` 按本次请求已确定的 `reasoningEffort` 处理。切换下一轮模型不会改变当前请求。插件不改写 `provider`、`model` 或 `reasoningEffort`。
- **压缩**：preset 内挂标准 `compaction-basic` 后端，只在上下文压力下触发，普通轮次不往系统提示里加内容。
- **不改默认预设**：新增 Loader / preset id（`preset-chat-mode` / `chat-mode`），不覆写 `standard` / `ptc` / `minimal` 等既有行——Cordis patch 对同名 id 是整块替换，所以这里坚持用新 id。
- **安装流程**：`dsh plugin add` 把包写进 profile 依赖与 `dsh.profile.bundles`，bundle 的 `dsh.bundle.patch` 指向 `cordis.patch.yml`，Loader 启动时插入 `preset-chat-mode` 行。

## 请求体形态

以下以空历史的 DeepSeek 首轮请求为例。实际字段取决于模型、适配器和插件。

| 字段 | 标准模式 | Chat 模式（`web-tone`） |
| --- | --- | --- |
| `system` | 上万字符工作流规则 + 环境快照 | 简短的中文语气提示，要求用提问者的语言回答 |
| `tools` | 约 20–103 个 schema（视安装插件而定） | 按需放行搜索和附件工具，无工具时仍可能为 `[]` |
| `thinking` | 取决于模型和适配器 | 未选档时默认 `off`（需宿主派发 `agent/inbox/claimed`） |
| `temperature` | 取决于调用配置 | 确认关闭思考时默认为 `1` |
| `max_tokens` | Harness 配置的上限 | 同一上限（本插件不修改） |

`promptMode: "empty"` 时 `system` 字段不存在。

`web-tone`、`concise` 和 `creative` 默认带有本地日期前缀 `今天是YYYY-MM-DD。`。前缀在同一天保持不变，避免逐分钟改变提示词。设置 `includeDate: false` 可以关闭日期。`empty` 与 `custom` 始终不加日期。

### 引擎版本差异

`engines.dsh` 为 `>=0.2.2-rc.1 <0.4.0-0 || 0.4.0-alpha.1`。市集和宿主判断时包含预发布版。前一段保留 DSH Go 和 0.3 系列，后一段只放行已验证的 0.4 预览版。v0.7.6 的上限会让 alpha.1 在加载插件前跳过整个预设；升级插件即可，不需要版本豁免。

在 Windows 桌面端自带的 `0.3.0-rc.4` 和 npm 提供的 `0.4.0-alpha.1` 上分别使用独立 Web 配置复测。两版均通过宿主调用了搜索、抓取和附件翻页工具；模型与联网结果由测试程序模拟。第三轮同时上传 PNG、UTF-16 CSV 和带修订的 DOCX。

| 请求 | 工具数 | 工具名 |
| --- | ---: | --- |
| 普通对话 | 0 | 无 |
| 开启智能搜索 | 2 | `web_search`、`web_fetch` |
| 保持搜索开启，附加图片与文件 | 3 | `web_search`、`web_fetch`、`read_attachment` |
| 关闭搜索，下一轮只发文字 | 0 | 无 |

附件权限只保留一轮。若搜索保持开启，下一轮纯文本仍有两个联网工具。宿主可能把空列表序列化为 `"tools": []`。

- alpha.1 移除的工具注册表选择器不影响本预设，它直接调用 `tools.setRoot()`。客户端注入仍使用 `remote.commands`，以兼容旧版；alpha.1 的 Cordis 会将该服务键规范化为 `remote:commands`。后续预览版需复测此行为和输入框插槽。
- rc.4 的 `cua_run_code` 直接注册在智能体上，绕过继承层限制。提供 `tools.setRoot()` 的宿主额外使用预设级白名单：声明和调用都只能从当前可见工具中选择上述三个名称。不修改其他预设，也不要求旧宿主安装新的工具注册表包。
- 在不支持该机制的旧宿主上，直接注册到智能体的团队工具仍可能保留。此前在 `0.3.0-rc.1` 上曾观察到 9 个额外工具。
- `0.2.2-rc.1`（DSH Go）也可能保留团队工具，且不派发 `agent/inbox/claimed`。插件在 `agent/pre-step` 读取当前用户消息。
- `0.2.2-rc.5` 支持 `tools.definitions()` 和注册时的 `when`。`0.3` 用 `tools.getAll()` 枚举工具，按智能体的 `allow` 名单控制可见性。

两层限制都优先用 `allow`。预设无法放行本层工具时，改用枚举得到的 `deny` 名单，无法枚举时用 `allow: []` 屏蔽继承工具。智能体若无法应用指定名单，优先尝试空名单。`run_code` 不进入限制名单。

### 与官方 `chat` 预设共存

DSH 0.3 自带一个「聊天模式」：`packages/bundle/web-app/presets/chat.patch.yml` 注入 Loader 行 `preset-chat`、preset id `chat`，其 plugins 为 `persona`（品牌前缀 + 关闭运行时上下文）、`latest-reminder`（日期以 user 角色 `<system-reminder>` 注入）、`tool-web`（搜索/抓取按可用性挂载）、`compaction-basic`。它面向「导入的 DeepSeek 账号会话」，普通 API Key 或第三方模型同样可选，但与官方 Web 端的工具集对齐（有搜索/抓取工具）。

`agent-preset-registry` 的 `register()` 对重复 preset id 直接抛错，所以本插件从 v0.6.0 起使用 Loader 行 `preset-chat-mode`、preset id `chat-mode`、显示名 `Chat Mode（轻量增强）`，可与官方 `chat` 同时安装。

## 思考档位与温度

可选档位取决于当前提供商和模型。按钮从 `off` 开启时优先选 `high`，其次选模型默认的思考档位，再选第一个非 `off` 档。模型必须同时支持关闭和开启思考才能切换。

`/think on` 明确请求 `high`。`/think` 在宿主提供 `resolveCallConfig` 时先校验，再调用 `agent.model.select()`。连续执行时只接受该会话最后一次校验；取消、切换模型或不支持的档位都不会覆盖原选择。`/think auto` 清除指定档位，首轮也沿用适配器默认值。

仅当本次请求的档位为 `off`，或档位为 `auto`／未指定且同一路由的模型明确不支持思考时，才允许发送 `temperature`。其他情况和 `/temp off` 都会移除已有温度。`/temp auto` 和切换语气会更新插件上次写入的值，保留其他来源设置的不同值。

## 搜索通道与用量

`chat-mode` 与 `web` 服务同在 `chat-web` 隔离组，默认使用 `deepseek-official` 搜索和 `http` 抓取。`webSearchProvider: "inherit"` 优先使用宿主根级 `web`，不可用时回退到预设通道。`web_search` 将当前请求的提供商作为 `llmProvider` 传给各条查询，取消后不再发起后续查询。

`/chat savings` 只统计本模式下 `assistant/message` 提交的最终 `usage`，助手每步上报的用量只计一次。输入为 `inputTokens + cacheReadTokens + cacheWriteTokens`，输出为 `outputTokens`。不另加 `totalTokens` 或 `reasoningTokens`，不计流式中间值和标题生成。会话从宿主释放时清除计数。

多条搜索按去重后的顺序执行（最多 10 条），每条最多保留 10 个不同的来源链接。一次搜索共享 20,000 个 UTF-16 代码单元的提供商内容预算，优先保留完整链接。部分查询失败时保留其余结果，全部失败才报错。取消会立即停止等待，不保证上游服务也停止处理。

## 配置

`~/.dsh/chat-mode.json`（`$DSH_HOME/chat-mode.json`）覆盖 `cordis.patch.yml` 里的行配置。优先级：内置默认值 → 行配置 → 用户文件。文件缺失就是纯默认；JSON 写坏或字段非法只报警告，不会让模式失效。

| 选项 | 取值 | 默认 | 作用 |
| --- | --- | --- | --- |
| `promptMode` | `web-tone`、`empty`、`concise`、`creative`、`custom` | `web-tone` | 系统提示风格 |
| `customPrompt` | 字符串 | `""` | `promptMode: custom` 时使用 |
| `includeDate` | `true` / `false` | `true` | 给 `web-tone`／`concise`／`creative` 前置「今天是YYYY-MM-DD。」；`empty` 与 `custom` 永不加 |
| `temperature` | `0`–`1.5` 的数字或 `null` | `1` | 非创意语气的默认温度。`null` 关闭该默认值 |
| `creativeTemperature` | `0`–`1.5` | `1.28` | `creative` 风格且温度仍是 `auto` 时使用 |
| `webSearch` | `true` / `false` | `false` | 新会话默认是否放行联网工具 |
| `webSearchProvider` | `deepseek-official` / `inherit` | `deepseek-official` | Chat 预设内隔离的搜索通道；`inherit` 使用宿主全局 `web` 设置 |
| `savingsBaseline` | 整数 | `35967` | `/chat savings` 对照的 Standard 输入 token 基线 |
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

每行一个 JSON 对象。`agent/inbox/claimed` 记录首轮默认档位决策（`0.2.2-rc.1` 不派发此事件），`agent/request` 记录已解析的路由、档位与温度，`llm/usage` 记录最终输入输出量。**不记录**消息正文或系统提示原文。

可在会话日志中核对 `request/header` 中的模型、工具与控制项，以及 `system/message` 中的系统提示。

### 关于默认值

- `defaultThinking: off` 只作用于还没有记录思考档位的会话首轮，且只在 DeepSeek 路由上；恢复/继续的会话保留原有记录，你之后在界面里的选择优先。
- 会话的语气、温度和搜索设置保存在内存中。`/chat save` 将语气、自定义提示、联网开关和显式指定的温度写入配置。思考档位由宿主的模型选择记录管理。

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

`agent/pre-step` 将当前用户消息中的文件块转换为可读文本。`read_attachment` 只接受该消息里允许的 `attachment_id`，不接收本地路径。下一条纯文本消息会清除附件列表，不影响独立的联网开关或宿主工具。

读取时每块最多 1 MiB，块间检查取消信号。内联和分页返回前都会再次核对当前消息的附件列表；即使下一条消息上传同一个文件，也不会沿用旧请求的读取结果。

| 类型 | 处理方式 |
| --- | --- |
| 图片 | 保留原生图片块，由宿主与模型处理 |
| 文本、源码、CSV 等 | 默认内联前 8,192 个 UTF-16 代码单元，余下内容按 `offset` 和 `limit` 分页。单次最多 32,768 个代码单元 |
| DOCX | 从 `word/document.xml` 提取段落与表格文字，解压上限为 8 MiB，提取后沿用文本分页规则 |
| PDF、旧版 `.doc` 或其他二进制文件 | 不抽取正文，建议转为支持的格式、上传截图或使用 Standard |
| 大于 32 MiB 的文件 | 不解析，请拆分上传或使用 Standard |

支持 UTF-8 与带 BOM 的 UTF-16（小端和大端）。分页沿用从 0 开始的 UTF-16 偏移量，遇到代理对会调整边界。继续读取时请使用上一页给出的 `offset`，末页不再提示续读。DOCX 的 8 MiB 限制同样适用于未压缩的正文，超限时不返回残缺内容。

DOCX 只提取主文档的文字。常见修订中保留插入和移入的内容，跳过删除和移出的文字；域保留已存的显示结果，不读取指令或重新计算。表格按行换行、列间用制表符分隔。该功能不还原 Word 排版，也不能用于清除文档中的隐私信息。

替换后，提取的文本可能直接显示在会话气泡里，便于后续追问。既有历史消息不会被改写。

## 已知限制

- 其他插件注入的 **user 消息**（工作目录 reminder、记忆插件提示块等）不属于本插件的系统提示范围，仍会进入上下文；只装本插件时不会出现。
- 思考默认关闭是插件策略，不是 DSH 的限制；想默认跟随适配器就设 `defaultThinking: follow-ui`。
- `empty` 档首条消息仍会触发一次会话标题生成小请求（DSH 自带行为，约 64 token 上限），与模式无关。
- 需要支持 preset roster 的 DSH 构建：桌面端（Web 界面）可用；`dsh headless` 不组合 preset，无法使用。

## 开发

```sh
pnpm install
pnpm run typecheck   # tsc --noEmit + checkJs
pnpm test            # node:test
```

改完重新挂载即可生效：`dsh plugin --profile <name> add /绝对路径/dsh-plugin-chat-mode`。桌面端同一路径重装会提示重启；换一个新目录安装可以让运行中的应用重新加载。
