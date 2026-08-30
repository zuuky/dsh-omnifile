# dsh-omnifile 0.1.2-alpha.1 重构设计

> 分支：`refactor-0.1.2`　构建：符合 DSH `0.1.2-alpha.1`（`@deepseek-ai/dsh-*` 均为该版本）。
> 目标：完全基于 DSH 0.1.2-alpha.1 官方 API 重构，只保留「文件 + 图片」逻辑，删除其它无关功能，代码精简、不重复造轮子。

## 需求→官方能力映射

| 需求 | 实现方式 | 官方复用点 / 自建点 |
|---|---|---|
| 1 任意文件上传（单/多） | 上传按钮（`conversation.input.left` 槽）+ 全局拖拽/粘贴捕获；每个文件 → `/save` 落盘 → 插入**引用 chip**（`conversation.input.insertReference`） | chip 机制 + input facade 全部官方 |
| 2 图片用配置的多模态模型解析（带用户问题） | host 侧 `describeImage`：经官方 `ctx.llm.stream` + `BlockAssembler` 调配置的多模态模型；发送消息带「用户当前输入草稿」作问题上下文 | 官方 `ctx.llm.stream` / plain message 构造 |
| 3 非图片优先 anydoc→md，不支持按文本→md | `processFile`：doc→`@firecrawl/anydoc`，text→`processText`（多编码解码） | anydoc 第三方库 |
| 4 文件内嵌图片提取→多模态并发解析→按位置组装回 md；纯扫描件 likewise；anydoc 提取不了图片用 python | `toDocument` 结构化模型（blocks 含图片 inline 位置）+ `assets` 字节 → 自写 block→md 序列化，图片 inline 处替换为多模态描述；PDF 无文档模型 → `toMarkdownBytes` + PyMuPDF 逐页渲染兜底 | anydoc `Document` 模型是官方向第三方能力 |
| 5 解析中输入框上方显示文件名+进度，点击打开预览 | `conversation.input.dock` 槽：文件 chip（图标+名+状态+进度），点击 → `/open` 用本地程序打开 | 官方 dock 槽位 |
| 6 全部解析完才允许发送；未完成点发送提示"正在解析文件"；支持取消并正确更新状态 | `codec.serialize(ref, signal)` 被官方提交期 `Promise.all` await → 天然阻塞发送；dock 显示“正在解析文件 x/y”；× 移除=取消；`AbortSignal` 传给 /process | 官方 codec.serialize + signal 传递 |
| 7 发送后气泡上方一行文件名，可展开/收缩 md（限高），右侧 📂 打开原文件 | `uiConversation.events.register(def)` 生成 `omnifile-files` 节点（`anchorSeq = userEvent.seq - 0.5`），`conversation.chat.node` keyed slot 渲染卡片 | 官方 events + chat.node 两条注册并行 |
| 8 仅处理文件/图片逻辑，其它删除 | 删除 navigation / variants / omnifile-tool / mention / settings-raw / common.js 兼容路由 | — |
| 9 优先官方功能，tool 不与 read/read_image 冲突 | 不注册任何工具；识图走 `ctx.llm.stream`（官方），open 原文件走自建 RPC（官方无此能力） | 官方 llm / credentials |
| 10 上传完自动聚焦 + 自动换行 | `focusComposer()` + 文本末尾补一个 `\n`（换行后再聚焦） | — |
| 12 ts+vite，新分支 | 沿用三种构建目标（host/common/client）+ ModuleLoader 客户端 | 现有构建脚本 |
| 13 保存测试用例 | `test/` 按模块重写回归用例（针对新实现与官方约束） | — |

## 目标架构（精简版）

```
src/
  core/
    constants.ts       # NAMESPACE / SOURCE / KIND_* / MARKER_*（唯一来源）
    markers.ts         # markerText / sourcePathOf（宿主工具与客户端共用同形）
    util.ts            # messageOf
    host/              # 宿主基础设施
      logger.ts        # 4 级日志（[dsh-omnifile] 前缀）
      http.ts          # readJsonBody / writeJson / resolveApiKey
      limiter.ts       # 并发限制器（识图并发用，默认 10）
      progress.ts      # 解析进度存储（token → 阶段/详情）
      extensions.ts    # fileKind（image/doc/text/media/other）+ mimeFor
      paths.ts         # sessionCwd / uploadsDir / sanitizeName / parsedMarkdownPath / writeParsedMarkdown
      config.ts        # Config schema（字段精简，concurrency 默认 10）
      vision.ts        # 多模态识图：resolveProvider / describeImage（ctx.llm.stream）+ 内容哈希缓存
      models.ts        # enumerateModels（供设置页选择模型）
      parse.ts         # 统一解析：processFile / processDocument（按位置组装）/ processText / PyMuPDF 兜底
      routes.ts        # 全部 /api/omnifile/* 路由（save/process/status/cancel/parsed/open/config/models）
    client/            # 浏览器 bundle（构建期内联 core）
      util.ts          # useStore / iconFor / isImageFile / collectFiles / focusComposer / textOf / basenameOf
      controller.ts    # OmnifileController（records / addFiles / startProcess / serialize / remove / openPath / loadParsed）
      intake.ts        # 上传按钮 + 拖拽/粘贴 + dock chip + codec 注册
      card.ts          # chat.node 卡片（events definition + 展开/收缩 + 📂）
      settings.ts      # 设置页小节（settings.section + settingsScope）
      styles.ts        # 统一 CSS
  host/index.ts        # apply()：settings.register + 各功能装配
  client/index.ts      # apply()：安装 intake/card/settings
```

- **删除**：`src/features/navigation`、`src/features/variants`、`src/features/omnifile-tool`、mention 相关、`serve-common.ts`（common.js 兼容路由）、settings-raw 勘路。
- **host 端不再注册任何 `ctx.tools` 工具**（req 9：不与官方 read/read_image 冲突）。
- **图片不再走官方原生附件（createDraftImages）**：统一走「chip + marker + 卡片」管线（req 2/7：图片也要被配置的多模态模型解析成 md，展示成可展开卡片）。多模态主模型如需看原图，marker 里附 `源文件：` 绝对路径，模型可用官方 `read_image`。

## 核心机制（官方 API 精确契约）

### A. 文件 chip 插入与提交序列化
- `sessions.scope(id)` → `conversation.input.for(actx)` 拿 `SessionInputShell`。
- `insertReference({source:'omnifile', ref, label, appearance:'file', clipboardText:'[文件: 名]'}, {start, end, draftRev})`（DETECT 坐标；chip 在 DETECT 里占 1 个 U+FFFC；draftRev 必须匹配当前 rev）。
- 注册 `ctx.inputTriggers.registerSource({trigger:'#', name:'omnifile', order:1000, candidates:()=>[], codec:{clipboardText, serialize:async (ref, signal)=>controller.serialize(ref, signal)}})`。
- 提交期官方 `sinkSerialized` 对 occurrence 并行 `await inputTriggers.serializeReference('omnifile', ref, attempt.signal)` → 我们返回 marker 文本 → 按 clipboard offset/length 替换回草稿 → `sendSession`。
- **任一 serialize 拒绝 → 整次发送失败 + 草稿还原**。所以「全部解析完才允许发送」零成本达成；等待期 dock 显示进度；拒绝时给 reasons。

### B. `conversation.chat.node` 卡片
- `ctx.inject(['uiConversation'])` 拿 `uiConversation.events.register(definition)`。
- definition：`kind:'omnifile-files'`, `target:'chat'`, `match: event.type==='user/message' && isAppendSurfaceEvent(event) && hasFileCard(content)` → `{id, role:'start'}`；`start` 解析 marker 提取 files；`buildViewNode` → `{key, kind:'omnifile-files', anchorSeq: state.seq - 0.5, data:{files}}`。
- `ctx.slots.inject('conversation.chat.node', () => ctx.slots.register({name:'conversation.chat.node', key:'omnifile-files'}, OmnifileFilesCard))`。
- 卡片组件：行 = 图标 + 文件名 + 箭头 + 📂；点击行展开（限高 360px 滚动，`loadParsed` 懒加载 md）；📂 → `/open`。

### C. `conversation.input.dock` 文件 chip + 进度
- `ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({name:'conversation.input.dock', id:'omnifile', order:5, inject:(sid)=>({...})}, OmnifileDock))`。
- Dock 组件订阅 controller（useSyncExternalStore），按 occurrence/records 渲染 chip：图标+文件名+状态（解析中…/已就绪/失败）+ × 移除；解析中发发送等待时显示「正在解析文件 x/y：…」。
- 上传按钮注册到 `conversation.input.left`。

### D. 识图（`ctx.llm.stream` 官方路径）— 已定稿
- **结论**：deepseek / pi-ai 两个官方 adapter 的图片输入都走 `attachments.readImageRequest(ref, policy, signal)`（deepseek lib/index.js:1445、pi-ai lib/index.js:1127/1152）。因此**用 `ctx.llm.stream` 识图必须先把图片存进官方附件库**。
- `resolveProvider(ctx, cfg)`：providerRef（`<settingsNs>/<provider>/<modelId>`）→ `{provider, model}`（用 `llm.listConfigurableProviders()` 反查）。
- `describeImage(ctx, cfg, imagePath, prompt, signal)`：
  1. 读图字节 + mediaType（仅 png/jpeg/webp/gif 能被附件库接受）。
  2. `const [ref] = await ctx.get('attachments').saveImages([{data, mediaType}])` → durable ref。
  3. `messages = [createUserMessage({content:[{type:'text', text:prompt},{type:'image', attachment:ref}]})]`。
  4. `for await (chunk of ctx.llm.stream({provider, model, messages, maxTokens, signal})) assembler.push(chunk)`。
  5. `assembler.blocks().filter(b=>b.type==='text').map(b=>b.text).join('\n')`。
- **不写 HTTP 兜底**（避免与官方重复；非 png/jpeg/webp/gif 的图片记录「格式不支持」，单张失败不中断整份文档）。
- **缓存**：图片内容 sha256 + 提示词 + provider/model → 复用，不重复调用。
- **并发**：全局 `createLimiter(cfg.concurrency || 10)`。

### E. 位置组装（req 4）
- 非 PDF：`toDocument(bytes, fmt)` → `Document{blocks, assets}`；自写 `serializeDocument(blocks, onImage)`：
  - 遍历 blocks：heading/paragraph/list/table/blockQuote/codeBlock/rule；
  - inline 里 `kind==='image' && source.kind==='asset'` → 用并发限流的多模态描述产出 `![图片 N: 描述](asset)`（或 `【图片 N】描述`），保持原位；
  - `source.kind==='external'` → 保留 `![](url)`；`unavailable` → 保留 alt；
  - 其余 inline（text/link/anchor/noteRef/lineBreak）按 markdown 规则输出。
- PDF：`toMarkdownBytes` 取文本；若 `pdfScan=auto` 且 md 空/报错/像扫描，或 `pdfScan=force` → PyMuPDF 逐页渲染 PNG → 并发多模态识别 → 按页序 append `【第 N 页】描述`。
- 说明：anydoc `toMarkdownBytes` 会**丢弃内嵌图片**（实测），仅 `toDocument` 保留位置 → 所以「带图片的文档」必须用自写序列化（req 4 的核心改动，旧实现是末尾追加，不符合 req 4）。

### F. 取消
- 客户端 `startProcess(ref, signal)`：/process 请求带 `signal`（AbortController）；dock × 点击 → 移除 chip（`insertText('', span)` 删 DETECT 区间）+ `controller.remove(ref)`（remove 记录、abort signal）。
- host `/process` handler 支持在 `req` 的 aborted 时中止（读字节/多模态流传 signal）。

## 设置（settings.section）精简
- host：`ctx.settings.register(NAMESPACE, Config, {base, applies:'live'})`。
- client：`ctx.slots.inject('settings.section', () => ctx.slots.register({name:'settings.section', id:'omnifile', order:30, label:'DshOmniFile'}, OmnifileSettings))`；组件经 `ctx.get('settingsScope').bind({namespace})` 读写。
- 字段（精简后）：
  - `providerRef`（设置-模型中选择的多模态模型）
  - `describePrompt`（识图提示词，默认「请按要求描述这张图片。」）
  - `concurrency`（并发数，默认 **10**）
  - `maxTokens` / `timeoutMs` / `temperature`
  - `maxFileBytes` / `maxBatchFiles`
  - `logLevel` / `pdfScan` / `pdfPython`
- 删除：reasoningEffort/thinking/topP/describeCacheMax/progressPollMs/maxNameChars/maxDocImages/docMaxChars/enableVariants（全部回归固定合理默认值）。

## 删除清单（requirement 8）
- `features/navigation/**`（会话内消息导航）
- `features/variants/**`（文本-only 主模型图像变体）
- `features/omnifile-tool/**`（dshomnifile 模型工具）
- mention 采纳（官方 @file 原生已有，插件不再二次加工）
- `serve-common.ts` + `/api/omnifile/common.js` 兼容路由
- `/api/omnifile/settings-raw` 排障端点
- `core/client/mention.ts`、`core/client/styles.ts`（样式统一进 client/styles.ts）
- 所有 `ctx.tools.register` 调用（不注册任何工具）

## 构建
- 三目标保持：host（`lib/index.js`）、common（`lib/common.js`，core 双端共用，测试 import 用）、client（`lib/client.js`，ModuleLoader 单文件）。
- `tsconfig.build.json` 输出 host + core 的类型声明。
- `pnpm build` = build.mjs（host→common→client→dts）。

## 测试计划（test/ 回归）
- `core.test.mjs`：markers 组装/解析 + extensions 判类（沿用，强 behaviors）。
- `file-parsing.test.mjs`：多编码解码/二进制检测（沿用）+ 位置组装单元（构造 Document blocks 断言序列化替换图位）。
- `vision.test.mjs`：providerRef 解析 + describe 缓存命中/未命中 + concurrency 排队。
- `file-intake.test.mjs`：控制器（save→chip→serialize 等待→marker 返回→sendSignal 去重→移除解耦）、dock 渲染、progress 状态机、取消。
- `chat-card.test.mjs`：events definition match（user/message+append）/ extractFiles / 卡片渲染（展开懒加载 + 📂）。
- `host-boot-012.mjs`：apply() 冒烟（路由注册集合 = 8 条 exact；无 tools 注册；settings ns=omnifile）。
