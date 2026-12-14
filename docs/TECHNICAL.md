简体中文 | [English](TECHNICAL_en.md)

# 技术说明

面向想了解实现细节、排查差异或自行验证的读者。日常使用看 [README](../README.md) 即可。

## 工作原理

- **模式就是 preset 行**：`cordis.patch.yml` 插入 `preset-chat-mode` 行（`@deepseek-ai/dsh-agent-preset`，`config.id: chat-mode`），它的 `plugins` 就是该模式的全部子插件——不列任何 `tool-*` 行，所以预设本身不声明工具。
- **系统提示整体替换**：`chat-mode` 行注册一个 `complete: true` 的 system-prompt section，`assemble()` 之后它成为唯一的 section，Harness 身份、工程规范、persona 段落全部被丢弃。`text` 是个函数，按 `context.agent` 读取会话状态，所以同一个 section 能给不同会话不同语气。`empty` 档的文本为空，序列化时 `system` 字段直接消失。
- **环境快照**：调用 `suppressRuntimeContext()`，OS / Git / cwd / 文件树上下文不再进入提示词。其他插件以 **user 消息**方式注入的内容（工作目录 reminder、记忆插件提示块）不受影响，仍会出现在上下文里。
- **零工具是两层保证**：预设不声明工具只解决「本模式自己的工具」；部署级插件（agent-teams、MCP、记忆、检索等）注册的**全局**工具必须由插件在 preset scope 上 `tools.restrict({ deny })` 掩蔽，并在每个 agent 的首步再掩蔽一次，防止插件延迟注册。掩蔽名单会排除本模式自己的 `web_search` / `web_fetch`。
- **温度**：`agent/request` waterfall 里给调用配置补 `temperature`。仅非思考请求发送；思考开启时即使配置里 pin 了温度也会被剔除。该钩子在上游已标记 deprecated（每次请求的控制项「没有替代 API」），未来若被移除，这个选项会静默失效但不会中断聊天。
- **压缩**：preset 内挂标准 `compaction-basic` 后端，只在上下文压力下触发，普通轮次不往系统提示里加内容。
- **不改默认预设**：新增 Loader / preset id（`preset-chat-mode` / `chat-mode`），不覆写 `standard` / `ptc` / `minimal` 等既有行——Cordis patch 对同名 id 是整块替换，所以这里坚持用新 id。
- **安装不动 `node_modules`**：`dsh plugin add` 把包写进 profile 依赖与 `dsh.profile.bundles`，bundle 的 `dsh.bundle.patch` 指向 `cordis.patch.yml`，Loader 启动时插入 `preset-chat-mode` 行。

## 请求体形态

同一条消息、会话历史为空时的近似对比：

| 字段 | 标准模式 | Chat 模式（`web-tone`） |
| --- | --- | --- |
| `system` | 上万字符工作流规则 + 环境快照 | 61 字语气提示（英文 253 字符） |
| `tools` | 约 20–103 个 schema（视安装插件而定） | 不存在（`empty` 与 `web-tone` 都一样） |
| `thinking` | 默认 `enabled`、effort `high` | 默认 `disabled` |
| `temperature` | 不发送（服务端默认） | `1` |
| `max_tokens` | Harness 配置的上限 | 同一上限（本插件不修改） |

`promptMode: "empty"` 时 `system` 字段不存在。

三个非空风格（`web-tone`／`concise`／`creative`）会在最前面加一句本地日期

`今天是 YYYY-MM-DD。`：粒度只到「日」，同一个自然日里前缀完全不变，所以 DeepSeek 的

前缀缓存不会因为时间流逝而失效；跨天时才会重建一次。`includeDate: false` 可关掉，

`promptMode: empty` 与 `custom` 永远不加日期。

### 引擎版本差异（`rc.1` / `rc.5` / `0.3`）

| 现象 | `rc.5`（桌面） | `rc.1`（DSH Go 固定版本） | `0.3`（`dsh-v0.3.0-alpha.1` 起，最新 `dsh-v0.3.0-rc.1`） |
| --- | --- | --- | --- |
| 无工具时的请求体 | 仍有空 `"tools": []`（约 15 字节、不含 schema，`dsh-llm` 层产生，插件无法移除） | 同上 | 同上 |
| 全局工具掩蔽 | `allow` 收紧到本模式自己的两个工具 | 同左 | 预设作用域本来就不可能 `allow` 自己的名字（引擎只拿继承层名单校验），这条路径失败后改走 **deny 枚举**，逐名 `deny` 非本模式的工具；挂载时该作用域还没有选中 root，`getAll()` 会抛错，于是退到 **`allow: []`**——限制只过滤继承层，本层注册的联网/附件工具照常可见 |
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
| `includeDate` | `true` / `false` | `true` | 给 `web-tone`／`concise`／`creative` 前置「今天是 YYYY-MM-DD。」；`empty` 与 `custom` 永不加 |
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
- 会话内切换只保存在内存；DSH 重启回到配置文件默认值，`/chat save` 才会持久化。

## 客户端半（v0.3.0 的输入框按钮）

浏览器侧不能直接 `import` 插件源码：宿主把 `dsh.client` 声明的包拼成 **classic script**（`document.createElement('script')`，不是 `type="module"`），脚本必须自己调用 `window.__ModuleLoader__.load({ id, factory })` 注册一个工厂；工厂第一次被 materialize 时执行，`require('react')` 由浏览器的模块表提供，所以无需打包也能写。

实现要点：

- `client.js` 全文是 classic script，没有顶层 `import` / `export`（有的话整段语法错误、槽位永远为空）。
- 客户端半只认 **Loader 里的真实行**；preset 子行不在其中，所以 `cordis.patch.yml` 额外加了一条根级的 `chat-mode-client` 行（`config.clientOnly: true`），宿主半见到这个标记会立刻返回，避免与 preset 行重复注册。
- 挂载点：`ctx.slots.inject('conversation.input.right', () => ctx.slots.register({ name, id, order, inject(sessionId) { … } }, Component))`；`inject` 是拿会话级数据的入口。
- 「深度思考」读 `modelDirectories.directoryFor(sessionId).store`（与顶部模型胶囊同一 store，天然双向同步），点击走 `directory.select({ …, reasoningEffort })`。
- 「联网」走 `ctx.remote.commands.execute(sessionId, '/web on' | '/web off', [])`，等价于本地命令、不产生模型请求；同时用 `localStorage` 记住开关意图，因为宿主没有把「本会话是否放行联网」投影给客户端。
- 用 `sessions.binding(id).session.projections.faceOf('agentPreset')` 判断当前 preset，仅 `chat-mode` 时渲染；其它模式返回 `null`，不污染工作模式。

已知差异：如果同一个会话在另一个客户端里执行了 `/web on|off`，本按钮要到下一次 `command/executed` 或重开页面才同步；`thinking` 则始终与模型 store 同步。

## 为什么预设子插件在 UI 里只读

DSH 的 settings 表单只覆盖「active、可唯一寻址的 profile entry」的 volatile 字段；preset 子行属于预设定义的一部分，插件清单里显示为「由 agent preset 提供」，不提供编辑表单——这是为了避免一个模式的行为被本地改动悄悄覆盖。因此调参走用户覆盖文件，而不是在界面上改 preset 行。

## 附件与图片（v0.4.0）

请求里没有附件时，本模式与之前完全一致：`tools` 不出现，附件的处理开销为 **0 token**。只有当前这条用户消息带有上传文件时，本步才会多出一个 `read_attachment`（约 85 token 的 schema），并在 `agent/pre-step` 里把它的 `file` 块就地换成文本。

| 类型 | 走法 | 结果 |
| --- | --- | --- |
| 图片（png/jpg/webp/gif） | 宿主原生多模态，不经过本插件 | 原样以 image 块发出，≤1024 token/张 |
| 纯文本（txt/md/json/csv/源码…） | 内容 ≤8 KiB 直接内联 | 模型直接读到，无需调用工具 |
| DOCX | 零依赖读取 `word/document.xml`（`zlib.inflateRawSync`，单段解压上限 8 MiB） | 段落/表格文字内联，`&amp;` 等实体还原 |
| PDF / 老式 `.doc` / 其它二进制 | 不抽取，给一行诚实说明 | 建议截图上传（原生识图）或切到 Standard 模式 |
| 大文件（>8 KiB 文本或 >32 MiB） | 内联前 8 KiB，其余用 `read_attachment(offset, limit)` 分页 | 模型按需续读，不阻塞首轮 |

安全性：工具只接受**本会话当前用户消息**里的 `attachment_id`（`sha256:…`），路径完全不经手；`/web on` 时放行列表是 `web_search` + `web_fetch` + `read_attachment`，其它任何工具（含 `bash`、`working_directory`）依旧不可见。用户下一条纯文字消息进来时，白名单清空，请求立刻回到 `toolCount: 0`。

唯一可见副作用：为了让模型读到内容，当前消息的 `file` 块被替换成文本，会话气泡里会显示这段抽取结果（历史消息不改写）。这样做的原因很直接——文本会随会话一起保留，多轮追问（“刚才第三段说了什么”）不必重新上传；内联上限 8 KiB，超出部分走分页读取，所以体积始终可控。如果你更在意气泡干净，可以在 Standard 模式处理同一份文件。

## 已知限制

- 其他插件注入的 **user 消息**（工作目录 reminder、记忆插件提示块等）不属于本插件的系统提示范围，仍会进入上下文；只装本插件时不会出现。
- 思考默认关闭是插件策略，不是 DSH 的限制；想默认跟随适配器就设 `defaultThinking: follow-ui`。
- `empty` 档首条消息仍会触发一次会话标题生成小请求（DSH 自带行为，约 64 token 上限），与模式无关。
- 需要支持 preset roster 的 DSH 构建：桌面端（Web 界面）可用；`dsh headless` 不组合 preset，无法使用。
- `rc.1` 上残留的 9 个工具（`list_agents`、`send_message`、`wait_agent`、`team_task_*` 等）无法由插件移除，实用做法是临时停用 `agent-teams`。

## 开发

```sh
pnpm install
pnpm run typecheck   # tsc --noEmit + checkJs
pnpm test            # node:test
```

改完重新挂载即可生效：`dsh plugin --profile <name> add /绝对路径/dsh-plugin-chat-mode`。桌面端同一路径重装会提示重启；换一个新目录安装可以让运行中的应用重新加载。
