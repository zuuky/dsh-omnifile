# DSH 消息重投 / 消息池 排查结论（0.1.2-alpha.1）

> 结论来自两路对官方源码的深读（实读 `dsh-session` / `dsh-agent` / `dsh-agent-loop` / `dsh-api-session-controller` 等），未改动任何源码。用于解释「同一批用户意图反复回到模型」现象。

## 一句话结论

DSH **没有「基于已消费/已读标记的消息去重」**；模型每轮看到的都是 session 事件日志的**位置式投影**。同一批意图反复出现，唯一解释是：**日志 / surface 里真的出现了多条等价的 `user/message` 事件**（被再次入队/注入/追加），而不是某个「消费游标没更新导致重投」。

## 核心事实（已确认）

1. **模型每轮看到的 = `session.deriveMessages()` 的位置式投影，无内容/ID 去重。**
    - `dsh-session/lib/index.js:1602-1617`：逐 surface 节点调 `deriveEventMessage`（`dsh-session/lib/types/surface.js:71-103`），纯按 `seq` 折叠。
    - `createUserMessage`（`dsh-llm/lib/index.js:177`）**每次生成新 `id: randomUUID()`**——相同文字也是两条不同消息，系统无法识别「同一意图重投」。
    - `user/message` 的 append 点与 `buildRequest`/`deriveMessages` 均不做任何去重。调用点 `dsh-agent-loop/lib/index.js:616`。

2. **不存在「模型已读到哪」的游标。** 两个近似「水位」都不是这个语义：
    - 投影 watermark（`observedSeq`/`asOfSeq`，`dsh-session-projection/lib/index.js`）= 折叠检查点（缓存定位），非模型消费游标。
    - acceptance watermark（`dsh-session-log-deepseek` 的 `acceptedThrough`/`delivery-accepted`）= 日志投递确认记录，**默认关闭（`enabled:false`）**。

3. **「消息池/队列」在 DSH 里的实体 = `Inbox`（`next-turn`/`next-step`）**，唯一持久化记录是 `agent/inbox/spliced` 事件。
    - `consumed` 的唯一定义 = `inbox.claim()` 把消息从 queue 移除（`dsh-agent/lib/types/inbox.js:50-58`，写 durable 删除 splice）。
    - 「旧消息没被消费而反复重投」的真实对应 = 已 `splice` 进 Inbox 但从未被 `claim` 的 pending 消息，**重启后由 Inbox 从 `session.events.slice(seedLength)` 重放并重新 claim/append**（`inbox.js:14,22`）——这是对**真正未投递**工作的一次性（at-least-once）投递，本身是正确设计。

## 关键收窄：不会自动重投的路径（已排除）

**不存在任何「把已消费消息批次当作新 turn 再发给模型」的代码路径**。restart / replay / repair / torn-tail / compaction 都不会重发已消费历史：
- append 严格连续，重复被拒（`dsh-session-persistence/lib/index.js:904` 的 `append seq mismatch`；`:1458` 只写 `seq >= cursor` 的新事件）。
- torn-tail 修复是**截断**并补合成 closers（`repair.js:21-125`，新增 seq），不重放历史。
- compaction 的 `surfaceOp: replace` 是**压缩**（旧节点遮蔽成摘要），非重投。

**因此「模型只出 ack 文本、没新 tool call」不会触发自动重投**（`dsh-agent-loop/lib/index.js:688`，`toolCalls.length===0 → {kind:'completed'}` 结束本轮）。「每次只回承认文本」是模型自身行为，不是引擎喂回去。

## 真正的触发点（去查这三处）

- **(A) pending 未消费重放（与「消息池卡住」最吻合）**：`Inbox.nextTurn/nextStep` 里的消息从未被 `claim`（崩溃发生在 splice 与 claim 之间，或循环一直没消费），重启后被重新投递。
- **(B) 等价内容被再次入队/注入**：客户端重连重发、SDK 重发（`dsh-sdk-jsonrpc-server/lib/index.js:153`）、插件反复 `agent.followup/steer/inject`（`dsh-cordis-host-runner:2397-2471`、`dsh-goal-round-driver:99/154`、`dsh-plan-mode:255/411`、`dsh-hooks-*`、`dsh-agent-instructions:1214-1215`、`dsh-subagent` 等）。每次 `createUserMessage` 都是**新 id**，DSH 无从识别「同一意图」，于是再叠一条 surface 节点 → 模型再看到一次。
- **(C) 窄的边界分裂（理论性）**：`inbox.claim` 的删除事件（`inbox.js:149`）与 `session.append("user/message")`（`dsh-agent-loop/lib/index.js:556`）是**两个互不相关、非事务性的 append**。若「user/message 已持久化、claim 删除未持久化」，恢复后消息仍在 pending、surface 已有该节点 → 再 claim/append → 模型重复。正常同进程同日志不易触发。

## 可配置项

**几乎没有任何针对「重投」的开关。** 相关命名的只有：
- `session-log-deepseek.enabled`（**默认 false**）——唯一「resend uncertain tail」，且发的是 `dsh_session_log` 请求字段而非新模型 turn；默认关。
- `agent-loop.maxParallelToolCalls`（默认 10）。
- `dsh-compaction-basic.*`（thresholdRatio 0.8 / retainRatio 0.16 / maxTokens 8192 / auto true）——压缩策略。
- 持久化/投影缓存项（`writeBatchMaxDelayMs 200`、`writeEveryEvents`、sqlite wal）——只影响落盘/性能。

没有 `env` 控制消息投递语义；`dsh-llm-retry` 的 `Config` 为空。

## 建议介入层（按优先级）

1. **先确认是「真未投递」而非死循环**：看 `agent.inbox.nextTurn`/`nextStep`（`dsh-agent/lib/index.js:32-42`）是否还有未 claim 的 pending 消息。
2. **幂等地清空/取消 pending**（不要再用纯文本 ack 去"消化"）：走 session-controller 的 cancel/清空队列路径（`dsh-api-session-controller` → `agent.inbox.clear()`，`dsh-agent/lib/index.js:44-47`，写成 `agent/inbox/spliced` 删除）。
3. **关闭唯一会 "resend tail" 的插件**：确认 `session-log-deepseek.enabled=false`（默认）。
4. **怀疑投影缓存**：清掉该 session 的 `session_projcache` 记录（设计为"只陈旧、不错误"，清掉最多触发更长尾部重放，fail-soft）。
5. **重启该会话**（`resume`/`create` 重建一致 surface + 仅含真 pending 的 Inbox；`deriveMessages` 每 `replaceGeneration` 重建，历史会被精确重现一次，不翻倍）。

避免去改依赖源码——没有「模型读水位」可重置，也没有任何未关闭的插件（除默认关的 `session-log-deepseek`）会自行重发已消费消息。

## 相关文件速查

| 机制 | 位置 |
|---|---|
| 模型消息视图 | `dsh-session/lib/index.js:1602-1617` + `surface.js:71-103` |
| Inbox 队列 / claim 删除 | `dsh-agent/lib/types/inbox.js:50-58` |
| 驱动 turn / buildRequest | `dsh-agent-loop/lib/index.js:392-397, 556, 616, 688` |
| 取消/清空队列 | `dsh-agent/lib/index.js:44-47` + `dsh-api-session-controller` |
| 日志投递水位（默认关） | `dsh-session-log-deepseek/lib/index.js:15,22-71` |
