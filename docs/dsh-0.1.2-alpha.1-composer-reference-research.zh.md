# DSH 0.1.2-alpha.1 官方客户端源码研究报告：composer 引用 chip 与提交/序列化机制

> 研究基线（全部为已安装的编译产物，未压缩、含 `//#region` 标记）：
> 根目录 `D:\DSH Desktop\resources\app.asar.unpacked\node_modules\@deepseek-ai\`，所有包版本均 `0.1.2-alpha.1`。
> 本报告所有行号均指该目录下对应 `lib/*.js` 的实际行号（`read` 工具的行号）。
>
> **重要更正**：`dsh-tools` 等包**不存在 `.d.ts` 文件**；类型就是 `lib/types/*.js`（带 JSDoc）。用户题设中的 `dsh-tools/lib/types/*.d.ts` 应理解为 `lib/types/*.js`。

---

## 目录

1. [conversation.input.for(actx) facade：完整方法清单与签名](#s1)
2. [引用 chip 的内部表示（occurrences / U+FFFC / detect vs clipboard 坐标）](#s2)
3. [提交（submit）完整流程：occurrence 序列化、content 构造、注入/拦截扩展点](#s3)
4. [abort/cancel 机制：signal 来源、codec.serialize 契约、abort 后果](#s4)
5. [input trigger source 注册与 codec.serialize 契约；官方 @file source 实现](#s5)
6. [各 slot 渲染位置/顺序与插件 UI 放哪里](#s6)
7. [dsh-tools / dsh-tool-fs：read、read_image 名称与 schema；ctx.tools 注册 API](#s7)
8. [dsh-llm：LlmAdapter 完整公开方法、prepareCall 签名与官方调用方式](#s8)
9. [dsh-credentials：credentialRef 与 ctx.credentials.resolve 精确用法](#s9)
10. [对 omnifile 插件重构的直接结论](#s10)

---

<a id="s1"></a>
## 1. `conversation.input.for(actx)` facade：完整方法清单与签名

### 1.1 facade 的"真身"

`conversation.input` 是 root 生命周期上的一个服务字段，由 `ConversationController` 承载，指向 `InputHub` 实例：

- `dsh-client-ui-conversation/lib/client.js` 行 1740-1756：
  ```js
  var ConversationController = class extends _deepseek_ai_cordis.Service {
      input;            // 1742  (SessionInputResolver face)
      blocks;           // 1744  (ComposerBlockRegistry)
      ...
      constructor(ctx, config) {
          super(ctx, "conversation");   // 以 "conversation" 服务名注册
          this.input = config.input;    // InputHub 实例
          this.blocks = config.blocks;
      }
  }
  ```
  - 实例化见行 15794-15816：`const inputHub = new InputHub(ctx, t); ... ctx.plugin(ConversationController, { input: inputHub, blocks: composerBlocks });`
- `InputHub`（行 12113-12266）：注释 `Session-addressed input facade registry (SessionInputResolver face + composer-layer extras)`。
- **`conversation.input.for(actx)`**（行 12131-12135）：
  ```js
  for(actx) {
      const id = this.sessions().scopeOf(actx);
      if (id === void 0) throw new Error("conversation.input.for requires a session scope");
      return this.shell(id);
  }
  ```
  即：**需要 session 作用域 ctx**；返回该 session 的常驻 `SessionInputShell`（行 11342-12110 的类）。会话绑定销毁时 shell 随之 dispose。

### 1.2 SessionInputShell 公开方法与签名（= `conversation.input.for(actx)` 的面）

> 该类全部成员在编译产物中均为公开；"resolver face" 即这个类的实例。以下按官方 JSDoc 整理**与插件相关**的完整面：

| 成员 | 类型/签名 | 作用（行号） |
|---|---|---|
| `state` | snapshot store `{ draft, imageIds, draftRev, phase, claim?, occurrences, queue }`（`compose()` 行 12090-12100） | 发布的 InputState，`createSnapshotStore`（行 12156 / 11344-11345）|
| `notices` | `createSnapshotStore(null)`；快照形如 `{level, text, seq}` | 最外层 notice，栏渲染为错误 banner / 信息内联（行 11347）|
| `editor` | Lexical `createEditor`，`namespace: "dsh-composer"`，nodes 含 `ReferenceChipNode` | shell 拥有的编辑器（行 11349, 11399-11405）|
| `actions` | `{ setDraft(text), addImages(ids), removeImage(id), pruneImages(ids), submit() }`（行 11351-11365） | **提供通道的 `inputActions`**，由 `ctx.uiSession.provide` 作为标准 prop 暴露（行 15796-15809）|
| `setDraft(text)` | `(text: string) => void` | 替换整份草稿（占位符消毒；换行分段；合并进 undo 历史）（行 11482）|
| `addImages(ids)` | `(ids: string[]) => boolean` | 追加图片 id；adjudicating/submitting 时拒绝返回 false（行 11500）|
| `removeImage(id)` | `(id: string) => void` | 移除一张图（同上锁）（行 11512）|
| `pruneImages(available)` | `(available: string[]) => void` | 只保留仍在浏览器附件注册表中的 id（行 11523）|
| `submit(mode="queue")` | `(mode?: "queue"|"steer") => void` | 进入 adjudication + submit 事务 / 默认 sink（行 11568-11608）|
| `insertReference(ref, span)` | `(ref, span) => boolean` | 用 chip 节点替换 span（span 是 detect 坐标；纯 plain/claimed 阶段；draftRev CAS）；chip 后自动补空格（行 11699-11709）|
| `insertText(text, span, keepCompleting=false)` | `(text, span, keep?) => boolean` | 用纯文本替换 span（plain-text 引用路径，无 chip 节点）（行 11743-11750）|
| `beginCommand(claim, span)` | 见行 11672 | 命令 claim 落地 |
| `consumeToken(guard)` | 见行 11717 | 业务成功后消费命令 token |
| `arbitrate(key, composing)` | `(key, composing) => "consumed"\|"pick-highlighted"\|"pass"` | 键盘裁决（行 11615）|
| `space()` | `() => boolean` | 空格裁决（行 11631）|
| `steerQueue()` | `() => void` | 空草稿加速 Enter 插话（行 11624）|
| `dismissPopup()` / `caretSpan()` | 行 11637 / 11646 | 弹窗外壳 / 当前选区 detect 坐标 span |
| `notify(level, text)` | `(level, text) => void` | 机器外 notice（行 11756-11763）|
| `lexicon` | `{ getSnapshot, subscribe }` | 热引用词典聚合（行 11660-11663）|
| `snapshot` | getter `state.getSnapshot()`（行 11787）| 当前 InputState |
| `bindMirror(write)` | 见行 11798 | 草稿持久化镜像 |

**没有的方法（重要）**：
- **没有 `removeReference`**：引用 chip 的删除是纯编辑器行为（`ReferenceChipNode.isKeyboardSelectable() === false`，Backspace/Delete 整颗删除，行 10698-10707；没有 API 暴露）。
- **没有 `serialize`**：occurrence 的序列化**不在 facade 上**，而在提交期由 `inputTriggers.serializeReference(...)` 完成（见 §3、§5）。用户若想从插件命令 `serialize`，需走 `ctx.inputTriggers`（root service）拿 controller 后调 `sessionOf(...).serializeReference(...)`。
- `inputActions` 是**标准 prop**：`ctx.uiSession.provide({ hooks: ["conversation","input"], props: ["inputActions"], resolve: (binding) => ({ hooks: { conversation, input: shell.state }, props: { inputActions: shell.actions } }) })`（行 15796-15809）。任何 slot 组件可通过 `useInput`/`useConversation`/`inputActions` props 拿到。

---

<a id="s2"></a>
## 2. 引用 chip 的内部表示（occurrences / U+FFFC / detect vs clipboard 坐标）

### 2.1 Lexical 节点 `ReferenceChipNode`（行 10606-10748）

字段（行 10607-10619）：
```js
__source: string        // owning source name（序列化路由键，如 "reference"）
__ref: string           // owner-scoped reference id（如 @path mention）
__label: string         // 行内显示标签（插入时缓存）
__appearance?: ...      // 领域图标（"file" | "folder" | "session"），可选
__clipboardText: string // 剪贴板/持久化投影（如 @path；绝不是模型形式）
__invalid: boolean      // owner 解析失败位：chip 渲染 invalid，序列化必须失败
```
- `static getType()` → `"reference-chip"`（行 10621-10623）。
- `getTextContent()` 返回 `__clipboardText`（行 10709-10711）——原生复制/持久化读的就是它。
- `createDOM` 挂锚点：`data-composer-chip=<source>`、`contenteditable=false`（行 10684-10689）。
- JSON 形式（`exportJSON` 行 10667-10679）：`{ type:"reference-chip", version:1, source, ref, label, appearance?, clipboardText, invalid }`。

### 2.2 投影 occurrences 结构（`$projectComposer` 行 11172-11207）

对每个 chip 段（行 11178-11188）：
```js
occurrences.push({
    occurrenceId: idOf(chip.getKey()),          // 按 NodeKey 稳定（undo 恢复 key → id 存活）；行 11203/11469-11475
    source: chip.getSource(),                    // owner 名
    ref: chip.getReference(),                    // owner 内 ref id
    offset: segment.clipboardStart,              // ❗ clipboard 坐标起点
    length: segment.clipboardLength,             // ❗ clipboard 坐标长度（= mention 字符串长度）
    label: chip.getLabel(),
    ...(chip.getAppearance() === void 0 ? {} : { appearance: chip.getAppearance() }),
    clipboardText: chip.getTextContent(),
    ...(chip.isInvalid() ? { invalid: true } : {})
});
```
其中 `idOf = (key) => this.occurrenceIdOf(key)`（行 11454；实现 11469-11475：`occurrenceIds` Map + 递增 `occurrenceSeq`）。

**occurrence 的 `offset`/`length` 是 clipboard 坐标，不是 detect 坐标**——这点对序列化拼接至关重要（§3）。

### 2.3 chip 在 DETECT 文本里占几个字符？→ **正好 1 个 U+FFFC**

`$composerLayout()`（行 11049-11124）构建两种投影：
- 行 11074：`if ($isReferenceChipNode(kid)) pushLeaf("chip", kid, "￼", kid.getTextContent())`
  - `detectPiece` = `"￼"`（源码里的字面就是 **U+FFFC**，1 个码点，`detectLength: 1`）
  - `clipboardPiece` = `kid.getTextContent()` = `__clipboardText`（整个 mention 字符串）
- 行 11115-11123 返回 `{ segments, detectLength, detectText, clipboardText, byKey, children, bounds }`。

**结论**：
- `clipboardText`（供草稿、提交、持久化）：chip 展开为 `clipboardText`（如 `@path/to/file`）。
- `detectText`（供触发检测 `track`、菜单）：chip 只占 **1 个 U+FFFC**。
- 占位符消毒 `REFERENCE_PLACEHOLDER_RE = /[\uE100-\uE11D\uFFFC]/gu`（行 11334），`setDraft`/`paste` 都会把它剥掉（行 11483, 11549），防止伪造 chip 位置。
- 提交序列化（§3）使用 **clipboard 坐标** 的 `offset/length`，与 `attempt.draftSnapshot = projection.clipboardText` 对齐。

---

<a id="s3"></a>
## 3. 提交（submit）完整流程

### 3.1 入口：Enter → keymap → shell.submit

- keymap `registerComposerKeymap`（行 14507-14569）：Enter 命令 `cn$1`（行 14545-14556）→ `handlers.arbitrate("enter", false) !== "pass"`（菜单先裁决）→ `handlers.submit(event.ctrlKey || event.metaKey)`（accelerated）。
- `submit(accelerated)`（行 15253-15260）：若 `accelerated && canSteerQueue` → `keyboard.steerQueue()`；否则 `keyboard.submit(resolveSubmitMode(...))`。
- `resolveSubmitMode` 由 composer.bar 注入（行 15944/15974 `submissionPolicy.resolve`）→ 返回 `"queue"` 或 `"steer"`。
- `keyboard.submit(mode)` = `shell.submit(mode)`（行 15253-15260 的 `keyboard` 是 shell；InputBar 注入 `keyboard: shell` 行 15958）。
- 主按钮路径：`onPrimary`（行 15287-15295）→ `if (!empty && !disabled && !machineBusy) inputActions.submit()` → `shell.submit("queue")`。

### 3.2 shell.submit（行 11568-11608）

1. 草稿为空但有图 → 图片专用 flight（另建 `AbortController`，行 11572-11590）。否则继续。
2. `this.dispatchRun({ type:"enter", mode, draft: this.projection.clipboardText })`（行 11598）。
3. dispatch → `SubmitMachine.onEnter`。

### 3.3 SubmitMachine（行 ~10303-10540）

- `mintAttempt(mode, draft)`（行 10380-10392）：
  ```js
  const controller = new AbortController();
  this.seq += 1;
  return {
      attempt: { seq: this.seq, signal: controller.signal, draftSnapshot: draft, mode },
      controller
  };
  ```
- `onEnter(mode, draft)`（行 10419-10443）：
  - 阶段 `adjudicating`/`submitting` → 拒绝继续，返回 `[]`。
  - 阶段 `claimed` → `beginAttempt`（`phase="submitting"`）→ `[{type:"begin-submit", attempt, claim, args}]`。
  - `trimmed === ""` → 返回 `[]`（空草稿）。
  - `trimmed.startsWith("/")` → `beginAttempt`（`phase="adjudicating"`）→ `[{type:"adjudicate", attempt, draft}]`。
  - **普通文本** → `this.detachedEffects(this.beginDetached(mode, draft))`：
    ```js
    detachedEffects(attempt) {                       // 行 10408-10418
        return [{ type:"default-sink", attempt, draft: attempt.draftSnapshot, mode },
                { type:"commit-draft", retainSuffixOf: attempt.draftSnapshot }];
    }
    ```
    `beginDetached`（行 10400-10406）：`phase` 保持 `"plain"`（乐观提交），把 controller 记入 `this.detached` Map。
- shell 的 `execute(fx)`（行 11819-11842）把 `default-sink` 映射到 `sinkSerialized(fx.attempt, fx.draft, fx.mode)`。

### 3.4 🎯 `sinkSerialized` —— occurrence 序列化的权威实现（行 11874-11915）

```js
sinkSerialized(attempt, draft, mode) {
    const imageIds = [...this.imageIds];            // 快照图片
    this.imageIds = [];
    const occurrences = this.projection.occurrences;// 快照 occurrence
    const record = { draft, occurrences, imageIds };
    this.detachedDrafts.set(attempt.seq, record);   // 失败还原用
    if (occurrences.length === 0) {
        this.settleSink(attempt, this.deps.defaultSink(draft.trim(), imageIds, mode, attempt.signal));
        return;
    }
    const inputTriggers = this.deps.inputTriggers?.();
    Promise.all(occurrences.map(async (o) => {
        if (inputTriggers === void 0) throw new Error(`no serializer for reference source "${o.source}"`);
        return {
            offset: o.offset,                        // clipboard 坐标
            length: o.length,
            text: await inputTriggers.serializeReference(o.source, o.ref, attempt.signal)
        };
    })).then((parts) => {
        if (this.disposed) return;
        let out = ""; let cursor = 0;
        for (const part of parts) {
            out += draft.slice(cursor, part.offset) + part.text;   // 用序列化文本替换 chip 的 clipboard 区间
            cursor = part.offset + part.length;
        }
        out += draft.slice(cursor);
        this.settleSink(attempt, this.deps.defaultSink(out.trim(), imageIds, mode, attempt.signal));
    }, (error) => {
        if (this.dead(attempt)) return;
        this.settleDetachedFailure(attempt, error instanceof Error ? error.message : String(error));
    });
}
```

- **所有 occurrence 并行序列化**（`Promise.all`），任一失败 → 整个发送失败（`settleDetachedFailure` → 还原草稿 + notice）。
- `defaultSink` = `(text, imageIds, mode, signal) => conversation.sendSession(session, text, imageIds, mode, signal)`（行 12153, 12223-12226）。

### 3.5 content 构造：`ConversationController.sendSession`（行 1789-1830）

```js
async sendSession(session, text, imageIds, mode, signal) {
    const attachments = this.draftImages(imageIds);
    ...
    const submission = session.beginSubmission({ text, images: [...], onRetire });
    let content;
    await nextPaint();
    content = [...await this.serializeImages(attachments.map(a => a.file)),
               ...(text === "" ? [] : [{ type: "text", text }])];
    if (!(await session.prompt(content, mode, signal, submission.requestId)).ok) return { kind: "error" };
    ...
}
```
- `serializeImages(images)`（行 1942-1947）+ `encodeImage`（行 1949-1955）：
  ```js
  { type: "image", mediaType, data: <base64>, ...(name ? { name } : {}) }
  ```
- `session.prompt(content, mode, signal, requestId)`（`dsh-api-session-controller/lib/types/client/sessions/session.js` 行 147-229）：content 是 `[{type:"text", text}]` / `[{type:"image", mediaType, data(base64), name?}]` 数组；`mode` ∈ `"queue"|"steer"`；返回 `{ok:boolean, value?:{accepted}, error?}`。Host 端 `durablePromptContent`（`dsh-api-session-controller/lib/index.js` 行 904-918）把 base64 图片转成持久化 `{type:"image", attachment: ref}`。
- 图片-only 发送走 `submit()` 里的 `imageFlights`（行 11569-11590）。

### 3.6 官方扩展点：插件能注入/等待异步内容、能拦截提交吗？

**能注入/等待，且官方就是这么设计的**：
- 每个 reference occurrence 的序列化就是扩展点，且**官方契约强制异步 + 可 await**：`serializeReference` 返回 `Promise<string>`，`sinkSerialized` 会 `Promise.all` 等待所有 chip 展开完毕才真正调用 `sendSession`。
- 唯一的注入渠道是 **source 的 `codec.serialize(ref, signal)`**（§5）。received signal 即该提交尝试的 `attempt.signal`。
- 没有"提交钩子"来在 text blocks 之外追加任意内容；也没有用 `codec` 之外的方式异步改写 content 的官方通道。

**不能真正"拦截/阻塞"标准提交**：
- `session.prompt` 没有可被业务插件注入的前置 veto（Host 的 `remote.session.prompt` 只有 agent-busy / model-unavailable / attachment-error 之类自动拒绝）。
- 标准发送路径是固定的：Enter/按钮 → `submit` → `onEnter` → 状态机。插件**无法**在用户的 Enter 流程里插入 `preventDefault`（除非自己 `registerComposerKeymap` 覆盖或整个替换 `conversation.composer.bar`，但那属于"接管 composer"，不是扩展）。
- 插件能做的"软拦截"手段：
  1. **ComposerBlockRegistry（`ctx.conversation.blocks`）**：`blocks.set(sessionId, block)` 让该 session 的输入变 inert（只读 + placeholder reason）——这是官方"另一个插件停止一个 session 输入的唯一方式"（行 1971-2005；注入行 15864）。不是按提交拦截，是整体锁输入。
  2. 通过 `matchEnter`（斜杠/引用 source）在 `adjudicate` 阶段抢走以某行开头的提交（行 535-543）：`adjudicate(line, signal, envelope)` 轮询所有 source 的 `matchEnter`，第一个非 undefined 的 outcome 会成为命令 claim/处理——即"某些行由插件接管"。普通文本行（不以 `/` 或已 claim）不受影响。
  3. 在 `codec.serialize` 里拒绝对某些 ref 的序列化（throw）→ 该次发送失败、草稿还原。这是"软拒绝单个 chip"但不是"拦截整次提交"。

---

<a id="s4"></a>
## 4. abort/cancel 机制：signal 来源、codec.serialize 契约、abort 后果

### 4.1 signal 来源：**每次提交尝试一个 `AbortController`**

- `SubmitMachine.mintAttempt`（行 10380-10392，见 §3.3）：`attempt.signal = controller.signal`，`seq` 自增。
- 该 signal 一路传给：
  - `sinkSerialized` → `defaultSink(..., attempt.signal)`（行 11889/11909）→ `sendSession(session, text, imageIds, mode, signal)`（行 12225）→ `session.prompt(content, mode, signal, requestId)`。
  - `inputTriggers.serializeReference(o.source, o.ref, attempt.signal)`（行 11898）→ **`owner.codec.serialize(ref, signal)`**（§5.2）。
- 所以**`codec.serialize(ref, signal)` 的 signal 是"提交尝试级"的**：每个 attempt 一个 signal，不是全局、也不是会话级。同一次 Enter 产生的多个 chip 共享同一个 signal。

### 4.2 abort 在哪些时刻发生

- `onRelease()`（行 10529-10539）：session scope 销毁时 `inflight.controller.abort()` + 对所有 `detached` controller `abort()`。（正常 UI 流程不触发——乐观提交下 phase 已回 plain。）
- `SessionInputShell.dispose()`（行 11769-11785）：对未决的 `imageFlights` abort。
- `dead(attempt)` 守卫（行 12087-12089）：`return this.disposed || attempt.signal.aborted;`——**abort 后一切迟到的结算被静默丢弃**（不还原、不删记录、不发 notice）。
- 注意：**没有"取消某次排队发送"的 UI**。点击 Stop（行 15288-15290, 15989-15991 `stop()` → `scopedConversation(...).cancel()`）取消的是**正在运行的那一轮 turn**（`session.cancel`），与正在等待序列化的 detached 提交是两回事（`cancel` 保留 inbox，见 `session.js` 行 269-298）。
- 图片-only flight 的 controller 是 `submit()` 里另外 `new AbortController()` 的（行 11572），失败时 `restoreImages` + notice。

### 4.3 codec.serialize 与 abort 的精确契约

- **签名**：`serialize(reference, signal) => string | Promise<string>`（官方返回任意字符串，可含换行；拼接后整体 `.trim()`（行 11909），后作为一个 text block 发送）。
- **Controller 侧**（`dsh-client-ui-input-trigger/lib/client.js` 行 519-523）：
  ```js
  serializeReference(source, ref, signal) {
      const owner = this.deps.roster.all().find((s) => s.name === source);
      if (owner?.codec === void 0)
          return Promise.reject(new Error(`slash: no serializer for reference source "${source}"`));
      return owner.codec.serialize(ref, signal);
  }
  ```
  - **按 `source.name` 匹配 source**（与 trigger 无关）。没有 source / 没有 codec → reject → 整个发送失败（§3.4）。
- **codec 不必响应 signal**：官方 `@file` codec（§5.3）甚至没接 signal。abort 语义是"提交尝试中止后，其迟到结果被丢弃"（`dead` 守卫），而不是"codec 必须抛 AbortError"。若 codec 自己监听 signal 抛错，也会走同一失败路径（`settleDetachedFailure`，但 `dead` 会先把迟到结算丢掉）。

---

<a id="s5"></a>
## 5. input trigger source 注册与 codec 契约；官方 @file source 实现

### 5.1 注册 API（root 服务 `ctx.inputTriggers` = `InputTriggerService`）

`dsh-client-ui-input-trigger/lib/client.js` 行 750-819：
```js
var InputTriggerService = class extends Service {
    static inject = ["sessions"];
    constructor(ctx) { super(ctx, "inputTriggers"); }
    registerSource(src) {                                 // 行 769-784
        if (live.sources.some(s => s.trigger === src.trigger && s.name === src.name))
            throw new Error(`slash source "${src.trigger}${src.name}" is already registered`);
        live.sources.push(src);
        for (const controller of live.controllers.values()) controller.sourceAdded(src);
        return () => { ... live.sources.splice(...); for (...) controller.sourceRemoved(src); };  // 幂等 disposer
    }
    sessionOf(actx) {                                     // 行 793-813
        const id = this.sessions().scopeOf(actx);
        // 惰性创建 InputTriggerController；actx.effect 里 dispose
        return controller;
    }
}
```
- 插件写法：`ctx.effect(() => inputTriggers.registerSource(source), "label")`（官方 `ui-reference` 行 156-157 就是这么用的）。

### 5.2 source 对象字段（官方 @file 为准 + controller 使用点）

以下字段全部在 controller 中被读取（行号来自 `dsh-client-ui-input-trigger/lib/client.js`）：

| 字段 | 签名 | 被谁调（行） |
|---|---|---|
| `trigger` | `"@"` / `"/"` | 分组 key；roster 按 trigger 过滤（行 803) |
| `name` | string | 分组名 & **序列化路由键**（`serializeReference` 用 `s.name === source` 匹配，行 520）|
| `order` | number（默认 0）| 同 trigger 内排序：`sort((a,b)=>(a.order??0)-(b.order??0))`（行 803）|
| `showGroupTitle` | boolean | 菜单是否显示分组标题（行 139, 946）|
| `warm?(projection)` | `(projection)=>void` | 预热（行 318, 569）|
| `candidates(projection, req)` | `async (session, {query, quoted, position, drilled, signal}) => Candidate[]` | 菜单候选；失败静默丢组并 console（行 642-671）|
| `header?(projection, req)` | `({query, quoted, drilled}) => Crumb[] \| undefined` | 分组上方面包屑（行 702-722）|
| `onPick(input)` | `({candidate, session, position, via, action, span}) => Outcome` | 行 687-700；Outcome 见下 |
| `matchSpace?(projection, token)` | `(projection, token) => Outcome \| void` | 空格裁决（行 495-508）|
| `matchEnter?(projection, line, signal, envelope)` | `async (session, line, signal, envelope) => Outcome \| void` | 提交前最后裁决（行 535-543）|
| `codec` | `{ serialize(ref, signal)?, clipboardText(ref)? }` | 序列化（行 519-523）|
| `lexicon?(projection)` | `(projection) => string[] \| undefined` | 热词典（纯文本引用装饰扫描）（行 610-627）|
| `subscribeLexicon?(projection, notify)` | `(projection, ()=>void) => disposer` | 词典失效通知（行 629-640）|

**Outcome（onPick / matchSpace / matchEnter 的返回）**——由 `execute`（行 592-608）消费并路由到 scoped 输入事件：
- `{ claim, ... }` → `slash/input-begin-command` 事件（行 595-598）。
- `{ text, continue? }` → `slash/input-insert-text` 事件（行 599-603）——纯文本插入（**不产生 chip**）。
- `{ insert, ... }` → `slash/input-insert-reference` 事件（行 604-607）——**产生 ReferenceChip**。
- `"handled"` / `undefined` → 无插入。

插入 outcome 的 `{ insert }` 对象即 `ReferenceChipNode` 构造入参：`{ source, ref, label, appearance?, clipboardText }`（见 §2.1）。

候选 `Candidate` 形状（MenuView 渲染用，行 968-1031）：`{ name, description?, icon?, section?, value, drill? }`（`icon` 是文本，`ReferenceIcon kind`）。

### 5.3 🎯 官方 `@file`/`@session` source（`dsh-client-ui-reference/lib/client.js` 行 110-157）

```js
const source = {
    trigger: "@",
    name: "reference",                  // ← source 名 = "reference"
    showGroupTitle: false,
    async candidates(session, { query, quoted, drilled, signal }) { ... },
    header(_session, req) { return crumbsFor(req.query, req.quoted === true, req.drilled, t); },
    onPick({ candidate, action }) {
        const value = parseCandidate(candidate.value);
        if (value?.kind === "file") {
            if (value.fileKind === "directory" && action === "drill")
                return { text: value.mention, continue: true };      // 进入目录：文本
            return { insert: {
                source: "reference",
                ref: value.mention,                                  // mention = @path / @"path with spaces"
                label: value.fileKind === "directory" ? `${value.label}/` : value.label,
                appearance: value.fileKind === "directory" ? "folder" : "file",
                clipboardText: value.mention
            } };
        }
        if (value?.kind === "session")
            return { insert: { source: "reference", ref: value.mention, label: value.label,
                               appearance: "session", clipboardText: value.mention } };
    },
    codec: {
        clipboardText: (ref) => ref,
        serialize: (ref) => Promise.resolve(ref)      // ← 官方 @file 的 serialize：原样返回 mention
    }
};
ctx.effect(() => inputTriggers.registerSource(source), "ui-reference: @ source");
```

结论（对 omnifile 插件）：
- 官方 @file chip 的 `source` 字段 = `"reference"`，`ref` = mention 字符串，`codec.serialize` 直接把 `ref` 原样返回（所以官方文件 chip 发送时文本就是 `@path` 本身）。
- 你的插件想要"每个文件解析成一行文本标记"，应**注册自己的 source**（如 `name: "omnifile"`、`trigger: "@"`、可设 `order` 排在 reference 之后），`onPick` 产出 `{ insert: { source: "omnifile", ref: <绝对路径>, label, clipboardText } }`，并给 `codec.serialize(ref, signal)` 实现你的解析逻辑（返回 `Promise<string>`，如 `解析后保存路径：<path>...`）。提交时 `serializeReference` 按 `source.name` 精确匹配到你的 source → 调用你的 `codec.serialize`。
- 不必担心与官方重名：`registerSource` 只校验 `(trigger, name)` 唯一；`name:"omnifile"` 与 `name:"reference"` 是不同 source，会在 `@` 菜单里成为两个分组（`showGroupTitle` 控制标题）。

---

<a id="s6"></a>
## 6. 各 slot 渲染位置/顺序与插件 UI 放哪里

### 6.1 声明（kind/scope）（`dsh-client-ui-conversation/lib/client.js` 行 15810-15862）

| slot | kind | scope |
|---|---|---|
| `conversation` | root | - |
| `conversation.session` / `.header` | single | session |
| `conversation.composer` | **chain** | session |
| `conversation.composer.bar` | single | **session-maybe** |
| `conversation.input.overlay` | list | session |
| `conversation.input.dock` | list | session |
| `conversation.composer.dock` | list | session |
| `conversation.input.left` | list | session |
| `conversation.input.right` | list | session |
| composer.bar 的 children：`conversation.input.attachments`（single, session-maybe）、`conversation.input.plan`（single, session）、`conversation.input.model`（single, session）| | |

### 6.2 ConversationRoot 的组装（行 14221-14262）

```jsx
const zone = session === void 0 || inputState === void 0 ? void 0 : { session, input: inputState }; // 行 14186-14189

const inputBar = renderSlot("conversation.composer.bar", {
    variant, disabled/placeholder/blocked...,
    overlay:    sessionId === void 0 ? void 0 : renderSlot("conversation.input.overlay", {}),   // 行 14235
    leftItems:  zone === void 0 ? null : renderSlot("conversation.input.left", zone),           // 行 14236
    rightItems: zone === void 0 ? null : renderSlot("conversation.input.right", zone),          // 行 14237
    footer:     !hero && zone !== void 0 ? renderSlot("conversation.composer.dock", zone) : null // 行 14238
});
const composerBar = (
  <div className={composerStack}>                                // 行 14240-14252
    {hero && <HeroGlow/>}
    {hero && <HeroShell/>}
    {hero && heroWorkspaceRow}
    {zone !== undefined && renderSlot("conversation.input.dock", zone)}   // ← dock 在输入框上方
    {inputBar}
  </div>
);
const composer = renderSlotChain("conversation.composer", { sessionId, session, pendingInteraction },
    { fallback: composerBar, fallbackOnly: sessionId===undefined, overlay: true });  // 行 14254-14262
```

- `zone = { session, input: inputState }`：传给 left/right/dock/composer.dock 的 props（`inputState` 即 `shell.state` 快照）。

### 6.3 InputBar 内部渲染顺序（行 15312-15492）＝ 插件的着陆点

```
<div className={root}>                        // 行 15312
  {toast}                                     // 行 15315（错误/信息 toast）
  {notice?.level==="info" && <div className=notice>}   // 行 15321 信息 banner
  <div className={card} data-composer-card>   // 行 15326
    // ── 1. overlay 锚点（绝对定位，inset:0 0 auto，高度0，z 由菜单自身）──
    {overlay !== undefined && <div className=overlayAnchor>{overlay}</div>}   // 行 15335-15338  ← conversation.input.overlay
    // ── 2. accessory（InputBar 的 prop，不是 slot；composer.bar 覆盖者可传）──
    {accessory !== undefined && <div className=accessory>{accessory}</div>}   // 行 15339-15342
    // ── 3. 附件栏 ──
    {renderSlot("conversation.input.attachments", { attachments, canAcceptDrop, onAddImages, onRemoveImage, dropLimits })}  // 行 15343-15354
    // ── 4. 文本滚动区（ComposerContentEditable + DecoratorPortals）──
    <div className=scroll data-input-scroll>...
      <div className=grow>
        <ComposerContentEditable/>            // 行 15362-15375
        {placeholder}                         // 行 15376
        <DecoratorPortals/>                   // 行 15382
    // ── 5. 底部工具行 ──
    <div className=row>                       // 行 15386
      <div className=tools>                   // 行 15388
        [命令 + 按钮]                         // 行 15391-15406
        <div className=modes>                 // 行 15407
          {accessSelect}                      // 权限选择
          {renderSlot("conversation.input.plan", { locked })}   // 行 15409
        </div>
        {leftItems}                           // 行 15411  ← conversation.input.left（tools 内、靠左）
      </div>
      <div className=trailing>                // 行 15413
        {rightItems}                          // 行 15416  ← conversation.input.right（trailing 内）
        {renderSlot("conversation.input.model", { locked })}   // 行 15417
        <ContextMeter/>                       // 行 15418
        {interruptible && stop按钮}           // 行 15422
        {主发送/停止按钮}                     // 行 15449-15485
      </div>
    </div>
  </div>
  {footer}                                    // 行 15490  ← conversation.composer.dock（卡片下方）
</div>
```

### 6.4 插件 UI 该往哪个槽位

| 需求 | 槽位 | 位置 |
|---|---|---|
| **输入框上方**（需要竖排列在 composer 卡片之上） | `conversation.input.dock`（list）| `composerStack` 内、`inputBar` 之前（行 14249）。官方 todo dock（行 15682-15693, order 0）与 queue dock（行 13664-13691, order 20）都在这 |
| 输入框下方（卡片之外、同一列） | `conversation.composer.dock`（list）| `footer` prop，卡片之后的兄弟节点（行 14238, 15490）|
| 弹出层（浮在卡片上方、绝对定位、可滚动菜单） | `conversation.input.overlay`（list）| `.overlayAnchor` 内（行 15335-15338）。**官方候选菜单 MenuView 就注册在这**（`dsh-client-ui-input-trigger` 行 1091-1117）|
| 工具行左侧（命令按钮旁） | `conversation.input.left`（list）| `.tools` 内、plan 之后（行 15411）|
| 工具行右侧（context 计前） | `conversation.input.right`（list）| `.trailing` 内、model 之前（行 15416）|
| 图片/附件轨道内 | `conversation.input.attachments`（single）| 卡片内、文本区上方（行 15343）|
| 覆盖/替换整个输入框组件 | `conversation.composer.bar`（single，可替换）或 `conversation.composer`（chain，临时接管，见 README 例）| 行 15921-16005 / 14254-14262、README 行 50-93 |
| plan / model 选择位 | `conversation.input.plan` / `conversation.input.model`（single）| 行 15409 / 15417 |

> 若你的插件 UI 要"出现在输入框上方"，**`conversation.input.dock` 是官方正解**（todo 与 queue 都在用）。注意 left/right/dock/composer.dock 的注入 props 是 `zone = { session, input }`；overlay 的注入为空对象（只需 session scope 读取，如 MenuView 的 `inject(sessionId)`）。
>
> `accessory` 是 `conversation.composer.bar` 的**组件 prop**（`InputBar` 形参，行 15094），不是注册 slot；只有替换/覆盖 composer.bar 的插件才能给它传值。**当前官方默认 entry 没传 accessory**，所以 `.accessory` 分支不渲染。

### 6.5 补充：composer chain 的"临时接管"（README 行 47-93）

`conversation.composer` 是 chain（select 调度，`priority` 升序 + 注册顺序）；业务包可在 Remote 请求 pending 期间用 `ctx.slots.register({ name:"conversation.composer", select }, Component)` 接管 composer，`PropsRuntime<'conversation.composer'>` 提供标准 Session/global props。

---

<a id="s7"></a>
## 7. dsh-tools / dsh-tool-fs：read、read_image 名称与 schema；ctx.tools 注册 API

### 7.1 官方 `read` 与 `read_image`（dsh-tool-fs/lib/index.js）——确保插件不要重名

**`read`**（行 332-436）：
```js
ctx.tools.register(defineTool({
    name: "read",
    description: "Read a UTF-8 text file and return line-numbered content.",
    parameters: {
        file_path: { type: "string", required: true, description: "Path to read, resolved by the filesystem backend." },
        offset:    { type: "number", description: "1-based first line to return. Defaults to 1." },
        limit:     { type: "number", description: `Maximum number of lines to return. Defaults to ${caps.limit}.` }
    },
    output: { schema: {
        type: "object", additionalProperties: false,
        properties: {
            path:       { type:"string", required:true },
            offset:     { type:"integer", required:true },
            lines:      { type:"array", required:true, items: { type:"object", additionalProperties:false,
                          properties: { number:{type:"integer",required:true}, text:{type:"string",required:true} } } },
            totalLines: { type:"integer", required:true }
        }
    }, render, presentationMeta },
    isConcurrencySafe: () => true,
    async execute(args, exec) { ... }
}));
```

**`read_image`**（行 1005-1083）：
```js
ctx.tools.register(defineTool({
    name: "read_image",
    description: "Read a PNG/JPEG/WebP/GIF file and return the image itself. ... Requires the current model to accept image input.",
    parameters: { file_path: { type:"string", required:true, description:"Path to the image file, resolved by the filesystem backend." } },
    output: { schema: { type:"object", additionalProperties:false,
        properties: { path:{type:"string",required:true}, image: IMAGE_VALUE_SCHEMA } },
        render: (_args, value) => imageReadContent(value) },
    isConcurrencySafe: () => true,
    async execute(args, exec) { ... }
}));
```
- `IMAGE_VALUE_SCHEMA` 形状（由 `attachments.saveImage` 输出，行 1061-1072）：`{ attachmentId, mediaType, bytes, width, height, name?, originalDimensions? }`。
- **注意**：`read_image` 只在 `attachments` service 挂载时才注册（`applyReadImageTool(imageCtx)` 行 1230）。

**结论**：不要注册 `name: "read"`、`name: "read_image"`、`name: "write"`、`name: "edit"`（run_code 亦被保留，行 2789）。你的解析工具应取别的名字（如 `omnifile`）。

### 7.2 `ctx.tools` 注册 API（`dsh-tools/lib/index.js`）

- `ToolRuntime` 服务名 `"tools"`（行 2613-2614 `super(ctx, "tools")`）。
- **`register(definition)`**（行 2782-2791）：
  ```js
  register(definition) {
      const name = definition.name;
      const output = definition.output;
      if (output === void 0 || typeof output !== "object" || typeof output.render !== "function" || (output.presentationMeta !== void 0 && typeof output.presentationMeta !== "function"))
          throw new TypeError(`tool "${name}" must declare output { schema, render, presentationMeta? }`);
      assertSupportedJsonSchema(output.schema);
      ...
      if (name === "run_code") throw new Error(...reserved...);
      return this.layers.effect(this.ctx, (layer) => layer.tools.insert(name, definition), { label: "tools.register()" });
  }
  ```
  返回**精确的 unregister disposer**。默认注册在 root 层（对所有 agent 可见）。
- **`defineTool(options)`**（行 837-883）字段：`{ name, description, parameters, output: { schema, render, presentationMeta? }, timeoutMs?, execute(args, exec), presentCall?, presentResult?, isConcurrencySafe?, finalizeContent? }`。
  - `parameters` 是 author-schema 对象（每字段 `{type, required?, description}`）；`output.schema` 是受支持的 JSON Schema 子集（须 `assertSupportedJsonSchema` 通过）。
  - `execute(args, exec)`：`exec` 携带 `{ signal, ... }`（见 `read` 实现里 `ctx.fs.streamText(target, exec.signal)`）。
- 其它：`presentAs(mode)`（行 2713）、`restrict(filter)`（行 2799）、`guard(guard)`（行 2825）、`resolveCallConfig` 等。
- **没有 `namespace` 概念**：工具的全局唯一命名就是 `name`（`insert(name, definition)`）。

---

<a id="s8"></a>
## 8. dsh-llm：LlmAdapter 完整公开方法、prepareCall 签名与官方调用方式

### 8.1 `LlmAdapter` 抽象类（`dsh-llm/lib/index.js` 行 1143-1212 / `lib/types/index.js` 行 139-205）

```js
class LlmAdapter {
    providerInfo(provider)                         // => { id, name }（id === provider）
    providerRetryPolicy(provider)                  // => RetryPolicy | undefined
    imageRequestPricing(provider, model)           // => {imageTokens?, fixedCost?, perImage?} | undefined
    listModels(provider)                           // => Promise<ModelInfo[]>（advisory）
    resolveModel(provider, model, signal)          // => Promise<{provider,id,name, context?, inputModalities?, defaultMaxTokens?, reasoning?>}
    async prepareCall(provider, model, signal) {   // 默认实现
        return {
            model: await this.resolveModel(provider, model, signal),
            stream: (options) => this.stream(options)
        };
    }
}
```
动态适配器（如 DeepSeek）会**重写 `prepareCall`**（见 `dsh-llm-deepseek/lib/index.js` 行 1584-1586），保证 prepare 与 dispatch 绑定同一 adapter 世代。

注册：`ctx.llm.registerAdapter(providers, adapter)`（行 1305，返回带 `.replace` 的 disposer）；provider 目录 `ctx.llm.registerConfigurableProviders(entries)`（行 1368/368）。

### 8.2 `ctx.llm`（LlmRuntime，"llm" 服务）公共方法

| 方法 | 签名 | 行 |
|---|---|---|
| `registerAdapter(providers, adapter)` | disposer（`handle.replace(next)`）| 1305 |
| `registerConfigurableProviders(entries)` | 目录声明 | 1368 |
| `registerModelDiscovery(settingsNs, discover)` | 端点探测 | 1446 |
| `discoverModels(settingsNs, request, signal)` | 探测实现 | 1467 |
| `listProviders()` / `listConfigurableProviders()` | 提供方列表 | 357/427 |
| `providerRetryPolicy(provider)` | | 1513 |
| `imageRequestPricing(provider, model)` | | 1525 |
| `listModels(provider)` | | 1538 |
| `resolveModelInfo(provider, model, signal)` | 规范化模型元数据 | 1563 |
| `resolveCallConfig(config, signal)` | 校验 + 物料化默认（不绑定 dispatch）| 1620 |
| `prepareCall(config, signal)` | **见下** | 1662 |
| `stream(options)` | 原始 chunk 流（`llm/stream` waterfall）| 1802 |

### 8.3 🎯 `prepareCall` 与 `stream` 的官方"推荐"调用模型

```js
// 行 1662-1692
async prepareCall(config, signal) {
    const registration = this.registration(config.provider);          // 没有该 provider 的 adapter → LlmError NO_ADAPTER
    const adapterCall = await registration.adapter.prepareCall(config.provider, config.model, signal);
    const modelInfo = this.normalizeModelInfo(registration, config.model, adapterCall.model);
    const resolved = this.resolveCallWithInfo(config, modelInfo);      // 校验 reasoningEffort/maxTokens，物料化默认
    ...
    return Object.freeze({
        config: resolvedConfig,          // 冻结的完整调用配置（provider/model/maxTokens/...）
        retryPolicy: registration.retryPolicy,
        adapterDefaults,
        ...(context ? { context } : {}),
        ...(modelInfo.inputModalities ? { inputModalities } : {}),
        stream: (options) => {          // 一次性：只能 dispatch 一次；config 不能变
            if (dispatched) throw new LlmError("a prepared LLM call can only be dispatched once", "INVALID_PREPARED_CALL");
            if (!callConfigEquals(options, resolvedConfig)) throw new LlmError(...);
            dispatched = true;
            return this.streamWithRegistration(options, { registration, config: resolvedConfig, modelInfo, dispatch: (o) => adapterCall.stream(o) });
        }
    });
}

// 行 1802-1807
stream(options) { return this.streamWithRegistration(options); }
streamWithRegistration(options, prepared) {
    return this.ctx.waterfall(this, "llm/stream", options, () => this.adapterStream(options, prepared));
}
```

**options（`stream` 的入参）**：`{ provider, model, messages, signal, ...(config fields: maxTokens, reasoningEffort, ...) }`——也就是 `GenerateOptions`（`options.provider` 选定 adapter，行 1799-1800）。

**messages**：`createUserMessage({ content: [{ type:"text", text }, ...] })`（`lib/types/message.js` 行 45-50）。content part 相关：
- text part：`{ type:"text", text }`。
- image part（**适配器层契约**）：`{ type:"image", attachment: { mediaType, bytes, width, height, name?, originalDimensions? } }`（即 `read_image` 输出 / `readImage` 持久化 ref 的形状，见 `dsh-tool-fs` 行 1063-1071 与 `dsh-llm/content` 的 `block.attachment.bytes` 读取，行 99-107）。
- 工具 result 可嵌套：`{ type:"tool-result", toolCallId, content, isError }`。

**消费 chunk**：`adapterStream`（行 1725-1790）产出 token 级原始 chunk；实现是一条 async generator，最终 `{ type:"finish", reason:{kind:"aborted"|"error"|"stop"|..., failure?} }`（行 1811-1822）。官方用 `BlockAssembler`（`lib/types/assembler.js`，行 848+：`chunks()`, `add()`, `blocks()`, `message()`, `usage`, `finish`, `interruptedBlocks()`）把 block 型 chunk 拼成消息。最简单用法：
```js
const prepared = await ctx.llm.prepareCall({ provider, model, ...config }, signal);
const assembler = new BlockAssembler();
for await (const chunk of prepared.stream({ provider, model, messages, signal })) assembler.add(chunk);
const message = assembler.message();   // assistant 消息（含 content blocks）
```

### 8.4 插件要调用「配置的多模态模型」识图——官方路径

**没有"一个函数把图丢进去返回文字"的官方 helper**。官方推荐（也是 session 提交底层做法）：
1. 取当前配置的 provider/model：Host 端 `ctx.get("agentDefaultModel").currentSelection()` → `{ provider, model, reasoningEffort? }`（`dsh-agent-default-model/lib/index.js` 行 56-58）；或按会话读取模型的 selection（host 端 `agents.selectionFor(agent).current`，见 `dsh-api-session-controller` 行 739）。客户端侧也可用 `conversation.input.model` slot 的注入面。
2. 构造消息：`createUserMessage({ content: [{ type:"text", text: "..." }, { type:"image", attachment: { mediaType, bytes, width, height } }] })`。
3. `const prepared = await ctx.llm.prepareCall({ provider, model }, signal);` 然后 `prepared.stream({ provider, model, messages, signal })` + `BlockAssembler`。
4. 若目标模型 `inputModalities` 不含 image，`adapterStream` 会自动把图片投影成文本占位（行 1751-1757, `projectImagesForTextModel`）——即识图前应检查 `inputModalities`。
5. 你的插件若要用自己的 provider 协议，就 `class MyAdapter extends LlmAdapter` 重写 `prepareCall`/stream，再 `ctx.llm.registerAdapter([...], adapter)`；每个 provider HTTP 请求必须带 `attributionHeaders()`（行 1138-1141 的硬约束）。

**备选（不推荐但可行）**：直接 `credentials.resolve(ref)` + 自建 OpenAI 兼容 HTTP。这不是官方推荐路径，且会丢失重试、回放、usage 统计等 LlmRuntime 的能力。

---

<a id="s9"></a>
## 9. dsh-credentials：credentialRef 与 ctx.credentials.resolve 精确用法

> 更正用户题设：`dsh-tools/lib/types/*.js` 里**没有** `credentialRef`/`providerRef`。这些在 `dsh-credentials` 与 `dsh-llm`。

### 9.1 `dsh-credentials`（`dsh-credentials/lib/index.js`）

- `credentialRef(value)`（行 20-23）：把字符串**品牌化**为 `CredentialRef`（必须是 POSIX shell 环境变量名，`REF_PATTERN`；否则抛 `TypeError`）。用法：`credentialRef(config.apiKeyEnv ?? "DEEPSEEK_API_KEY")`（`dsh-llm-deepseek` 行 1963）。
- `isCredentialRefName(value)`（行 33-35）。
- `credentialKey(scope, id)` / `parseCredentialKey(value)` / `credentialKeyScope(key)` / `credentialKeyId(key)`（行 55-90）：`<scope>/<id>` 双段品牌，供"插件持有的具名凭据记录"。
- `CredentialProvider` 抽象服务（行 107+）：`resolve` / `describe` / `set` / `unset` / `readRecord` / `describeRecord` / `listRecords` / `notifyRefValueUpdated` / `notifyRecordUpdated`。注册名由具体实现给定。

### 9.2 具体实现：`LocalCredentialProvider`（`dsh-credentials-local/lib/index.js`）

以 **`credentials`** 服务名提供（`dsh-llm-deepseek` 行 2011 `ctx.get("credentials")`）。`resolve(ref)`（行 473-490）：
```js
resolve(ref) {
    const inherited = this.inherited(ref);          // 进程环境（行 428-431）
    if (inherited !== void 0) return Promise.resolve({ value: inherited, source: "env" });
    const stored = this.values.get(ref);            // 托管存储（credentials 文件）
    if (stored !== void 0) return Promise.resolve({ value: stored, source: "file" });
    const fallback = this.dotenvFallback(ref);      // .env 回退（项目 > 用户）
    if (fallback !== void 0) return Promise.resolve({ value: fallback.value, source: fallback.source });
    return Promise.resolve(void 0);
}
```
- **返回**：`Promise<{ value: string, source: "env" | "file" | "project-env" | "user-env" } | undefined>`。空串视为未配置。
- `describe(ref)` 返回 `{ configured, source?, writable }`（行 491-512）。
- 官方消费样例（`dsh-llm-deepseek` 行 2009-2019）：
  ```js
  const ref = connection.apiKeyEnv;
  const credentials = ctx.get("credentials");
  if (credentials !== void 0) {
      const hit = await credentials.resolve(ref);
      if (hit !== void 0) return assertUsableApiKey(hit.value, "llm-deepseek", ref);
  } else { /* 环境变量直读 */ }
  throw new LlmError(`...: no API key ...`, "MISSING_CREDENTIAL");
  ```
- `assertUsableApiKey(raw, pkg, ref)`（`dsh-llm/lib/types/index.js` 行 119-132）：trim + 校验，失败抛含 `ref` 的 `INVALID_CREDENTIAL` 诊断（值永不进日志）。

---

<a id="s10"></a>
## 10. 对 omnifile 插件重构的直接结论

1. **注册独立 source 而非改官方**：`ctx.effect(() => inputTriggers.registerSource({ trigger: "@", name: "omnifile", order: ..., candidates, onPick, codec: { serialize } }))`。`onPick` 返回 `{ insert: { source: "omnifile", ref: <绝对路径>, label, appearance?: "file", clipboardText } }` → 自动变成 chip；你的 `codec.serialize(ref, signal)` 在提交时被 `serializeReference(source="omnifile", ref, attempt.signal)` 精确命中并 `await`。
2. **`codec.serialize` 契约**：签名 `(ref, signal) => string | Promise<string>`；返回任意字符串（可含换行，会随拼接整体 `.trim()`）；抛错 = 该次发送失败 + 草稿还原。它拿到的 `signal` 是**本次提交尝试**的 AbortController.signal（每个 chip 共享）；abort 后迟到结算被静默丢弃。不要重名 `name`（`(trigger,name)` 唯一）。
3. **chip 表示**：Occurrence = `{ occurrenceId, source, ref, offset(clipboard), length(clipboard), label, appearance?, clipboardText, invalid? }`；detect 文本里 chip 是 1 个 U+FFFC，clipboard（提交用）里是 `mention` 全文。你的 `serialize` 展开的正是这个 clipboard 区间。
4. **提交顺序**：Enter → `shell.submit(mode)` → `SubmitMachine.onEnter` → `sinkSerialized`：先 `Promise.all` 并行 `codec.serialize` 所有 chip → 拼成 `out` → `conversation.sendSession(out.trim(), imageIds, mode, signal)` → `session.prompt(content, "queue"|"steer", signal, requestId)`。content 形如 `[{type:"text",text}, ...({type:"image",mediaType,data,name?})...]`。
5. **没有官方"拦截提交"钩子**；要"接管某类行"用 `matchEnter`；要锁整会话输入用 `conversation.blocks.set(sessionId, block)`；要整体替换输入框用 `conversation.composer.bar`（single）或 `conversation.composer`（chain）。
6. **UI 槽位**：输入框上方 → `conversation.input.dock`；下方 → `conversation.composer.dock`；悬浮菜单 → `conversation.input.overlay`；左/右 → `conversation.input.left/right`；工具槽 props 是 `zone = { session, input }`。（`conversation.input.accessory` 不是注册槽位，是 `InputBar` 的 prop。）
7. **工具命名**：别用 `read`/`read_image`/`write`/`edit`/`run_code`；`ctx.tools.register(defineTool({...}))` 返回 disposer。
8. **识图（若走 Host 侧）**：`ctx.get("agentDefaultModel").currentSelection()` 取 provider/model → `ctx.llm.prepareCall({provider, model}, signal)` → `prepared.stream({provider, model, messages, signal})` + `BlockAssembler`；image part 用 `{type:"image", attachment:{mediaType, bytes, ...}}`。检查 `inputModalities` 含 `"image"`。
9. **凭据**：`ctx.get("credentials")?.resolve(credentialRef("xxx"))` → `{value, source}` 或 `undefined`（进程 env → 托管文件 → .env）。
