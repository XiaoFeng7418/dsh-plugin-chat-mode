简体中文 | [English](TECHNICAL_en.md)

# 技术说明

面向想了解实现细节、排查差异或自行验证的读者。日常使用看 [README](../README.md) 即可。

## 工作原理

- **预设与工具**：`cordis.patch.yml` 插入 `preset-chat-mode` 行（`config.id: chat-mode`）。它不挂载常规工作工具。`chat-mode` 插件按会话和当前消息决定是否提供联网与附件工具。
- **系统提示整体替换**：`chat-mode` 行注册一个 `complete: true` 的 system-prompt section，`assemble()` 之后它成为唯一的 section，Harness 身份、工程规范、persona 段落全部被丢弃。`text` 是个函数，按 `context.agent` 读取会话状态，所以同一个 section 能给不同会话不同语气。`empty` 档的文本为空，序列化时 `system` 字段直接消失。
- **环境快照**：调用 `suppressRuntimeContext()`，OS / Git / cwd / 文件树上下文不再进入提示词。其他插件以 **user 消息**方式注入的内容（工作目录 reminder、记忆插件提示块）不受影响，仍会出现在上下文里。
- **过滤继承的工具**：在预设和智能体两层调用 `tools.restrict`，优先使用 `allow`，必要时改用 `deny` 或空的 `allow`。直接注册在智能体上的工具可能保留，具体取决于引擎，见下表。
- **温度**：`agent/request` waterfall 里给调用配置补 `temperature`。仅非思考请求发送；思考开启时即使配置里 pin 了温度也会被剔除。该钩子在上游已标记 deprecated（每次请求的控制项「没有替代 API」），未来若被移除，这个选项会静默失效但不会中断聊天。
- **压缩**：preset 内挂标准 `compaction-basic` 后端，只在上下文压力下触发，普通轮次不往系统提示里加内容。
- **不改默认预设**：新增 Loader / preset id（`preset-chat-mode` / `chat-mode`），不覆写 `standard` / `ptc` / `minimal` 等既有行——Cordis patch 对同名 id 是整块替换，所以这里坚持用新 id。
- **安装流程**：`dsh plugin add` 把包写进 profile 依赖与 `dsh.profile.bundles`，bundle 的 `dsh.bundle.patch` 指向 `cordis.patch.yml`，Loader 启动时插入 `preset-chat-mode` 行。

## 请求体形态

同一条消息、会话历史为空时的近似对比：

| 字段 | 标准模式 | Chat 模式（`web-tone`） |
| --- | --- | --- |
| `system` | 上万字符工作流规则 + 环境快照 | 简短的中文语气提示，要求用提问者的语言回答 |
| `tools` | 约 20–103 个 schema（视安装插件而定） | 按需放行搜索和附件工具，无工具时仍可能为 `[]` |
| `thinking` | 默认 `enabled`、effort `high` | 默认 `disabled` |
| `temperature` | 不发送（服务端默认） | `1` |
| `max_tokens` | Harness 配置的上限 | 同一上限（本插件不修改） |

`promptMode: "empty"` 时 `system` 字段不存在。

`web-tone`、`concise` 和 `creative` 默认带有本地日期前缀 `今天是YYYY-MM-DD。`。前缀在同一天保持不变，避免逐分钟改变提示词。设置 `includeDate: false` 可以关闭日期。`empty` 与 `custom` 始终不加日期。

### 引擎版本差异（`rc.1` / `rc.5` / `0.3`）

| 现象 | `rc.5`（桌面） | `rc.1`（DSH Go 固定版本） | `0.3`（`dsh-v0.3.0-alpha.1` 至 `dsh-v0.3.0-rc.1`） |
| --- | --- | --- | --- |
| 无工具时的请求体 | 仍有空 `"tools": []`（约 15 字节、不含 schema，`dsh-llm` 层产生，插件无法移除） | 同上 | 同上 |
| 全局工具掩蔽 | `allow` 收紧到本模式的联网和附件工具 | 同左 | 预设作用域本来就不可能 `allow` 自己的名字（引擎只拿继承层名单校验），这条路径失败后改走 **deny 枚举**，逐名 `deny` 非本模式的工具；挂载时该作用域还没有选中 root，`getAll()` 会抛错，于是退到 **`allow: []`**——限制只过滤继承层，本层注册的联网/附件工具照常可见 |
| 工具枚举 | `tools.definitions()` | 无（只能 `allow`） | `definitions()` 已移除，改用 `tools.getAll(scope)`；scope 是引擎内部的不透明键，插件只能取全局视图 |
| `register` 的 `when` 选项 | 支持 | 不支持（恒定注册，靠 `allow` 隐藏） | 不支持：`register` 只收一个参数，第二条会被静默忽略；插件只在提供 `definitions()` 的 `rc.5` 上传 `when`，其余版本靠 agent 级 `allow` 掩蔽 |
| `agent-teams` 的 9 个工具 | 全局注册，可被 `tools.restrict` 移除 | 注册在**每个 agent 自己的 scope**，`tools.restrict` 按设计只作用于全局，无法移除 | 同 rc.1 |
| `agent/inbox/claimed` | 正常派发 | **不派发**；v0.2.0 的会话覆盖与默认非思考改走 `pre-step` / `request`，因此不依赖它 | 仍派发 |
| 短会话输入 | 约 1.9K tokens | 约 3.9K tokens（残留 scoped 工具与其他插件注入的上下文） | 约 1.9K tokens |

插件三档共用一条掩蔽链：先 `restrict({ allow })`（agent 作用域和 DSH Go 上直接生效）；被拒后，preset 作用域枚举当前可见工具（`definitions()` → `getAll()`）并 `deny` 掉不属于本模式的名字；连枚举都拿不到时（0.3 的 preset 作用域在挂载时还没有选中 root），退到 `restrict({ allow: [] })`——限制只过滤继承层，本层注册的联网/附件工具照常可见。`run_code` 永远不进名单（引擎拒绝）。`agent/request` 只改 `temperature`，从不改写 `provider` / `model` / `reasoningEffort`（改这些引擎会直接抛错）。以上 0.3 的结论按 `dsh-v0.3.0-rc.1` 的引擎源码核对。

### 与官方 `chat` 预设共存

DSH 0.3 自带一个「聊天模式」：`packages/bundle/web-app/presets/chat.patch.yml` 注入 Loader 行 `preset-chat`、preset id `chat`，其 plugins 为 `persona`（品牌前缀 + 关闭运行时上下文）、`latest-reminder`（日期以 user 角色 `<system-reminder>` 注入）、`tool-web`（搜索/抓取按可用性挂载）、`compaction-basic`。它面向「导入的 DeepSeek 账号会话」，普通 API Key 或第三方模型同样可选，但与官方 Web 端的工具集对齐（有搜索/抓取工具）。

`agent-preset-registry` 的 `register()` 对重复 preset id 直接抛错，所以本插件从 v0.6.0 起使用 Loader 行 `preset-chat-mode`、preset id `chat-mode`、显示名 `Chat Mode（轻量增强）`，可与官方 `chat` 同时安装。

## 思考档位映射

DeepSeek Messages 协议只有两种思考状态，插件按档位映射（`@deepseek-ai/dsh-llm-deepseek/src/serialize.ts`）：

```ts
effort = options.reasoningEffort
      ?? connection.defaults.reasoningEffort
      ?? (connection.defaults.thinking === 'disabled' ? 'off' : 'high')
```

| 档位 | 请求体字段 |
| --- | --- |
| `off` | `thinking: { type: "disabled" }`，不出现 `output_config` |
| `low` / `high` / `max` | `thinking: { type: "enabled" }` + `output_config: { effort: "low" \| "high" \| "max" }` |

未记录档位时适配器默认 `high`，也就是 DeepSeek 网页端「深度思考」那一档。`temperature` 只在确定不思考的请求上发送：`off` 档一律发送；`auto`／未记录档位时，只有模型目录明确标注 `supportsThinking === false` 才发送，思考能力未知则沿用严格规则（不发送），因为此时适配器默认按思考处理。`/think` 通过 `agent.model.select()` 写入会话记录，切换后立即影响下一轮。

## 配置

`~/.dsh/chat-mode.json`（`$DSH_HOME/chat-mode.json`）覆盖 `cordis.patch.yml` 里的行配置。优先级：内置默认值 → 行配置 → 用户文件。文件缺失就是纯默认；JSON 写坏或字段非法只报警告，不会让模式失效。

| 选项 | 取值 | 默认 | 作用 |
| --- | --- | --- | --- |
| `promptMode` | `web-tone`、`empty`、`concise`、`creative`、`custom` | `web-tone` | 系统提示风格 |
| `customPrompt` | 字符串 | `""` | `promptMode: custom` 时使用 |
| `includeDate` | `true` / `false` | `true` | 给 `web-tone`／`concise`／`creative` 前置「今天是YYYY-MM-DD。」；`empty` 与 `custom` 永不加 |
| `temperature` | `0`–`1.5` 的数字或 `null` | `1` | `off` 档发送；`auto`／未记录档位时仅当模型目录明确 `supportsThinking === false` 才发送（未知不发）；`null` 永不发送 |
| `creativeTemperature` | `0`–`1.5` | `1.28` | `creative` 风格且温度仍是 `auto` 时使用 |
| `webSearch` | `true` / `false` | `false` | 新会话默认是否放行联网工具 |
| `webSearchProvider` | `deepseek-official` / `inherit` | `deepseek-official` | Chat 预设内隔离的搜索通道；`inherit` 使用宿主全局 `web` 设置 |
| `savingsBaseline` | 整数 | `35967` | `/chat savings` 对照的 Standard 输入 token 基线 |
| `defaultThinking` | `off` / `follow-ui` | `off` | 对「尚未记录思考档位」的会话首轮关闭思考 |
| `traceFile` | 路径或 `null` | `null` | 可选诊断输出，见下 |

### `traceFile` 诊断

```json
{ "traceFile": "~/.dsh/chat-mode-trace.jsonl" }
```

每行一个 JSON：挂载（`via: apply`）、全局工具掩蔽（`via: maskGlobalTools`）、首轮思考决策（`via: agent/inbox/claimed`，`rc.1` 上没有该行）、每次模型调用解析结果（`via: agent/request`，含 provider / model / effort / temperature / maxTokens）。**不记录**消息正文或系统提示原文。

请求本身可由会话日志核对：`request/header`（模型、工具、控制项）与 `system/message`（系统提示）就是序列化输入，两者加一行 trace 即可证明请求形态。

### 关于默认值

- `defaultThinking: off` 只作用于还没有记录思考档位的会话首轮，且只在 DeepSeek 路由上；恢复/继续的会话保留原有记录，你之后在界面里的选择优先。
- 插件每次请求都会读取当前档位，所以在界面里打开思考后，它立刻停止注入 `temperature`。
- 会话的语气、温度和搜索设置保存在内存中。`/chat save` 将语气、自定义提示、联网开关和显式指定的温度写入配置。思考档位由宿主的模型选择记录管理。

## 输入框按钮与动画

宿主以普通脚本加载 `client.js`。脚本通过 `window.__ModuleLoader__.load({ id, factory })` 注册，从宿主取用 React。客户端扫描器只读取已激活的 Loader 行，因此补丁提供根级 `chat-mode-client` 行。`clientOnly: true` 让服务端跳过该行的智能体初始化。

- **布局**：组件挂载到 `conversation.input.left`，只有 `agentPreset` 投影为 `chat-mode` 时才渲染。按钮靠近附件入口，不随右侧模型档位的文字宽度移动。切换会话会重建组件，避免继承上个会话的动画和请求状态。
- **深度思考**：通过 `useSyncExternalStore` 订阅当前会话的模型目录，读取 `pending ?? current`。点击调用 `directory.select()`，选档失败后宿主清除 `pending`，按钮回到原档位。
- **智能搜索**：按钮调用 `remote.commands.execute(sessionId, line, [])`。只有 `ok` 为真且 `value.result.kind` 为 `success` 才保存新状态。手动输入命令时，按 `command/executed(sessionId, name, result)` 的位置参数读取 `/web` 和 `/chat` 状态回执，忽略帮助和错误文本。
- **同步范围**：宿主没有提供搜索开关的实时投影。`localStorage` 只缓存本客户端最后确认的选择。在其他设备改过开关或宿主重启后，可以输入 `/chat` 重新同步。

图标使用 `14 × 14` 的 SVG 坐标系。`useIconMotion` 通过 Web Animations API 在 420 毫秒内插值。思考图标的两条椭圆保持 ±45°，短半径从 3.36 收到 1.73，最窄时刻相差约 100 毫秒。中心点单独缩放。地球图标固定外圈、赤道和两极，三条经线通过调整贝塞尔曲线的横坐标移动。第 210 毫秒，中间的经线穿过球心，保持可见。

反向切换时沿用原动画的播放进度。首次渲染、启用「减少动态效果」或浏览器不支持动画时，直接展示对应的静态图标。修改客户端脚本后需要完整重启 DSH，包括退出系统托盘，以便宿主更新缓存版本。

## 为什么预设子插件在 UI 里只读

DSH 的 settings 表单只覆盖「active、可唯一寻址的 profile entry」的 volatile 字段；preset 子行属于预设定义的一部分，插件清单里显示为「由 agent preset 提供」，不提供编辑表单——这是为了避免一个模式的行为被本地改动悄悄覆盖。因此调参走用户覆盖文件，而不是在界面上改 preset 行。

## 附件与图片

`agent/pre-step` 将当前用户消息中的文件块转换为可读文本。`read_attachment` 只接受该消息里允许的 `attachment_id`，不接收本地路径。下一条纯文本消息会清除附件列表，不影响独立的联网开关或宿主工具。

| 类型 | 处理方式 |
| --- | --- |
| 图片 | 保留原生图片块，由宿主与模型处理 |
| 文本、源码、CSV 等 | 默认内联前 8,192 个 UTF-16 代码单元，余下内容按 `offset` 和 `limit` 分页。单次最多 32,768 个代码单元 |
| DOCX | 从 `word/document.xml` 提取段落与表格文字，解压上限为 8 MiB，提取后沿用文本分页规则 |
| PDF、旧版 `.doc` 或其他二进制文件 | 不抽取正文，建议转为支持的格式、上传截图或使用 Standard |
| 大于 32 MiB 的文件 | 不解析，请拆分上传或使用 Standard |

替换后，提取的文本可能直接显示在会话气泡里，便于后续追问。既有历史消息不会被改写。

## 已知限制

- 其他插件注入的 **user 消息**（工作目录 reminder、记忆插件提示块等）不属于本插件的系统提示范围，仍会进入上下文；只装本插件时不会出现。
- 思考默认关闭是插件策略，不是 DSH 的限制；想默认跟随适配器就设 `defaultThinking: follow-ui`。
- `empty` 档首条消息仍会触发一次会话标题生成小请求（DSH 自带行为，约 64 token 上限），与模式无关。
- 需要支持 preset roster 的 DSH 构建：桌面端（Web 界面）可用；`dsh headless` 不组合 preset，无法使用。
- 在 `0.2.2-rc.1` 与 `0.3.0-rc.1` 上，`agent-teams` 直接注册的 9 个工具（`list_agents`、`send_message`、`wait_agent`、`team_task_*` 等）无法由插件移除，实用做法是临时停用 `agent-teams`。

## 开发

```sh
pnpm install
pnpm run typecheck   # tsc --noEmit + checkJs
pnpm test            # node:test
```

改完重新挂载即可生效：`dsh plugin --profile <name> add /绝对路径/dsh-plugin-chat-mode`。桌面端同一路径重装会提示重启；换一个新目录安装可以让运行中的应用重新加载。
