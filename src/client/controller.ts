/**
 * 客户端核心控制器：文件记录、上传/解析管线、chip 插入（始终置顶）、序列化与移除。
 *
 * 统一管线：任意文件（图片/文档/文本）→ /save 落盘 → 插入引用 chip → 后台 /process
 * 解析成 md（图片走配置的多模态模型）→ 发送时 serialize 等待完成并返回 marker 标记。
 * 因此「全部解析完才允许发送」由官方 codec.serialize 的 Promise.all 天然保证。
 */
import {
    KIND_DOC,
    KIND_IMAGE,
    KIND_TEXT,
    MARKER_STATUS_FAILED,
    MARKER_STATUS_OK,
    MARKER_STATUS_UNREADABLE,
    markerText,
    SOURCE
} from '../core/index.js'
import {id, messageOf} from '../core/client/util.js'
import {logger, setLogLevel} from '../core/client/logger.js'

/* 与 shell 一致的 UI 文案/限额缺省值（启动时由 /api/omnifile/config 覆盖）。 */
const DEFAULT_LIMITS = {
    maxFileBytes: 50 * 1024 * 1024,
    maxBatchFiles: 20,
    progressPollMs: 400,
}

/** 输入框内 chip 的显示标签最大长度（字符）。 */
const CHIP_LABEL_MAX = 24

function chipLabel(name: string): string {
    const s = String(name || '')
    if (s.length <= CHIP_LABEL_MAX) return s
    return s.slice(0, Math.max(1, CHIP_LABEL_MAX - 1)) + '…'
}

/** 由 occurrence（clipboard 坐标）推导每个 chip 在 DETECT 文本里的起止区间。
 *  官方 composer：DETECT 里一个 chip 正好 1 个 U+FFFC；occurrence.offset/length 是 clipboard
 *  坐标（含 @+label）。换算：detect 偏移 = clipboard 偏移 - Σ(前面各 chip 的 (clipLen-1))。 */
function detectSpanOfOccurrences(occurrences: any[]): Array<{ occ: any; start: number; end: number }> {
    const sorted = (Array.isArray(occurrences) ? occurrences : [])
        .filter((o) => o && typeof o === 'object' && typeof o.offset === 'number')
        .slice()
        .sort((a, b) => a.offset - b.offset)
    const list: Array<{ occ: any; start: number; end: number }> = []
    let clip = 0
    let detect = 0
    for (const occ of sorted) {
        const off = Math.max(0, Number(occ.offset) || 0)
        if (off > clip) detect += off - clip
        clip = off
        list.push({ occ, start: detect, end: detect + 1 })
        detect += 1
        const len = typeof occ.length === 'number' && occ.length > 0 ? occ.length : 1
        clip += Math.max(1, len)
    }
    return list
}

interface OmnifileRecord {
    ref: string
    sessionId: string
    name: string
    path?: string
    kind: string
    size: number
    status: 'ready' | 'processing' | 'done' | 'error'
    error?: string
    progressDetail?: string
    awaitingSend?: boolean
    _waitNotified?: boolean
    _processPromise?: Promise<any>
    _result?: any
    parsedPath?: string
    _token?: string
    _controller: AbortController
}

class OmnifileController {
    ctx: any
    records = new Map<string, OmnifileRecord>()
    listeners = new Set<() => void>()
    revision = 0
    _parsedCache = new Map<string, Promise<string>>()
    _sendSignal = new Map<string, AbortSignal>()
    _sendControllers = new Map<string, AbortController>()
    /** 排队中的会话（解析中触发发送 → 锁输入 → 解析完自动发送）。 */
    _waitingSend = new Set<string>()
    /** 官方 composer 输入锁（conversation.blocks）：仅排队中锁定。 */
    blocks: any = undefined
    _lockedSessions = new Set<string>()
    _processRunning = 0
    _processWaiters: Array<() => void> = []
    limits = Object.assign({}, DEFAULT_LIMITS)

    constructor(ctx: any) {
        this.ctx = ctx
        this.loadLimits()
    }

    /** 方案 B''（只锁发送）：会话是否存在「未解析完成」的文件（发送应被拦截）。 */
    hasPendingFiles(sessionId: string): boolean {
        if (typeof sessionId !== 'string' || sessionId === '') return false
        for (const r of this.records.values()) {
            if (r.sessionId === sessionId && r.status !== 'done' && r.status !== 'error') return true
        }
        return false
    }

    /** 排队中的会话是否仍有未解析文件。 */
    pendingRefs(sessionId: string): Array<{ ref: string; name: string }> {
        const out: Array<{ ref: string; name: string }> = []
        if (typeof sessionId !== 'string' || sessionId === '') return out
        for (const r of this.records.values()) {
            if (r.sessionId === sessionId && r.status !== 'done' && r.status !== 'error') out.push({ ref: r.ref, name: r.name })
        }
        return out
    }

    /** 延迟解析官方 composer.blocks（服务可能晚于 controller 构造可用）。 */
    private resolveBlocks(): void {
        if (this.blocks === undefined) {
            try {
                this.blocks = this.ctx && typeof this.ctx.get === 'function' ? this.ctx.get('conversation')?.blocks : undefined
            } catch { this.blocks = undefined }
        }
    }

    /** 官方 blocks 只在「排队中且仍有未解析文件」时锁定输入（只读保留草稿+chip）；否则解锁。 */
    refreshSendLocks(): void {
        this.resolveBlocks()
        const blocks = this.blocks
        if (blocks === undefined || typeof blocks.set !== 'function') return
        for (const sid of this.recordsSessionIds()) {
            const shouldLock = this._waitingSend.has(sid) && this.hasPendingFiles(sid)
            if (shouldLock) {
                blocks.set(sid, { reason: '文件解析中：完成后自动发送；再按回车/发送取消' })
                this._lockedSessions.add(sid)
            } else if (this._lockedSessions.delete(sid)) {
                try { blocks.set(sid, undefined) } catch { /* ignore */ }
            }
        }
    }

    recordsSessionIds(): Set<string> {
        const sids = new Set<string>()
        for (const r of this.records.values()) { if (typeof r.sessionId === 'string' && r.sessionId !== '') sids.add(r.sessionId) }
        return sids
    }

    /** 解析中触发发送 → 排队：锁输入（草稿+chip 保留只读），解析完自动发送。 */
    enterWaitingSend(sessionId: string): void {
        if (typeof sessionId !== 'string' || sessionId === '') return
        if (this._waitingSend.has(sessionId)) return
        if (!this.hasPendingFiles(sessionId)) return
        this._waitingSend.add(sessionId)
        this.report('info', 'queue-enter', { sessionId })
        this.refreshSendLocks()
        this.changed()
        this.maybeAutoSend(sessionId)
    }

    /** 排队中再按回车/发送（或点 dock 取消）→ 取消排队：解锁，草稿保留可继续编辑。 */
    cancelWaitingSend(sessionId: string): void {
        if (typeof sessionId !== 'string' || sessionId === '') return
        if (!this._waitingSend.delete(sessionId)) return
        this.report('info', 'queue-cancel', { sessionId })
        this.refreshSendLocks()
        this.changed()
    }

    /** 解析全部完成且已排队 → 解锁并触发官方提交（chip 仍在草稿 → occurrences → serialize 秒回 marker）。 */
    maybeAutoSend(sessionId: string): void {
        if (typeof sessionId !== 'string' || sessionId === '') return
        if (!this._waitingSend.has(sessionId)) return
        if (this.hasPendingFiles(sessionId)) return
        this._waitingSend.delete(sessionId)
        this.report('info', 'queue-auto-send', { sessionId })
        this.refreshSendLocks()
        this.changed()
        try {
            const input = this.inputFor(sessionId)
            if (input !== undefined && typeof input.submit === 'function') {
                input.submit('enter')
                return
            }
            if (input !== undefined && typeof input.notify === 'function') {
                input.notify('error', '无法自动发送：输入组件缺少提交接口')
            }
        } catch (error) {
            this.report('warn', 'queue-auto-send-fail', { sessionId, error: messageOf(error).slice(0, 160) })
        }
    }

    loadLimits(): void {
        fetch('/api/omnifile/config')
            .then((res) => res.json())
            .catch(() => ({}))
            .then((json: any) => {
                if (json && json.ok === true) {
                    const limits = json.limits || {}
                    const next: Record<string, number> = {}
                    const mb = Number(limits.maxFileBytes)
                    if (Number.isFinite(mb) && mb > 0) next.maxFileBytes = mb
                    const batch = Number(limits.maxBatchFiles)
                    if (Number.isFinite(batch) && batch > 0) next.maxBatchFiles = batch
                    const poll = Number(limits.progressPollMs)
                    if (Number.isFinite(poll) && poll > 0) next.progressPollMs = Math.max(50, poll)
                    if (Object.keys(next).length > 0) this.limits = Object.assign({}, this.limits, next)
                }
                const cfg = json && json.config
                const effLevel = cfg && (cfg.effectiveLogLevel || cfg.logLevel)
                if (typeof effLevel === 'string' && effLevel !== '') {
                    try { setLogLevel(effLevel) } catch { /* ignore */ }
                }
            })
    }

    subscribe(fn: () => void): () => void {
        this.listeners.add(fn)
        return () => { this.listeners.delete(fn) }
    }

    /** 遥测：把 client 链路关键事件上报宿主日志（/api/omnifile/log），排障定位用。 */
    report(level: 'info' | 'warn' | 'error', tag: string, detail?: Record<string, any>): void {
        try {
            if (typeof fetch !== 'function') return
            fetch('/api/omnifile/log', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ level, message: tag, data: detail }),
            }).catch(() => {})
        } catch { /* ignore */ }
    }

    getSnapshot(): number {
        return this.revision
    }

    changed(): void {
        this.revision += 1
        for (const sid of this._waitingSend) {
            try { this.maybeAutoSend(String(sid)) } catch { /* ignore */ }
        }
        this.refreshSendLocks()
        for (const fn of this.listeners) {
            try { fn() } catch { /* ignore */ }
        }
    }

    currentSessionId(): string | undefined {
        const list = this.ctx.get('sessions')
        const current = list && list.list && list.list.getSnapshot ? list.list.getSnapshot().current : undefined
        return current === undefined ? undefined : String(current)
    }

    inputFor(sessionId: string): any {
        const sessions = this.ctx.get('sessions')
        const conversation = this.ctx.get('conversation')
        if (sessions === undefined || conversation === undefined) return undefined
        const actx = sessions.scope(sessionId)
        if (actx === undefined) return undefined
        try {
            return conversation.input.for(actx)
        } catch {
            return undefined
        }
    }

    /** 聚焦输入框文本域 + 自动换行（chip 之后补一个空行，输入从新行开始）。 */
    focusComposer(): void {
        try {
            const candidates = () => (typeof document !== 'undefined' && typeof document.querySelectorAll === 'function')
                ? Array.from(document.querySelectorAll('[data-composer-card] textarea')).filter((el: any) =>
                    el && typeof el.focus === 'function' && !el.disabled && !el.readOnly
                    && (typeof el.getClientRects !== 'function' || el.getClientRects().length > 0))
                : []
            let attempts = 0
            const tryFocus = () => {
                attempts += 1
                const list = candidates()
                if (list.length === 0) return
                try { (list[0] as any).focus({ preventScroll: true }) } catch { /* ignore */ }
            }
            tryFocus()
            if (attempts < 4) setTimeout(tryFocus, 60)
        } catch { /* ignore */ }
    }

    async saveOne(sessionId: string, file: File): Promise<{ ok: boolean; error?: string; path?: string; kind?: string; size?: number }> {
        const cap = this.limits.maxFileBytes || DEFAULT_LIMITS.maxFileBytes
        if (file.size > cap) return { ok: false, error: '「' + file.name + '」超过 ' + Math.round(cap / 1024 / 1024) + 'MB，已跳过' }
        const dataUrl = await new Promise<string>((resolveRead, rejectRead) => {
            const reader = new FileReader()
            reader.onerror = () => rejectRead(new Error('读取失败'))
            reader.onload = () => resolveRead(String(reader.result || ''))
            reader.readAsDataURL(file)
        })
        const comma = dataUrl.indexOf(',')
        const base64 = comma >= 0 ? dataUrl.slice(comma + 1) : ''
        const response = await fetch('/api/omnifile/save', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ sessionId, name: file.name, base64 }),
        })
        const json = await response.json().catch(() => ({}))
        if (json && json.ok === true) {
            return { ok: true, path: json.path, kind: json.kind, size: json.size }
        }
        logger.warn('save failed', { name: file.name, error: (json && json.error) || ('HTTP ' + response.status) })
        return { ok: false, error: (json && json.error) || ('上传失败（HTTP ' + response.status + '）') }
    }

    /** 计算新 chip 的插入位置：始终放在输入区最前（正文之前），已有本插件 chip 时紧跟其后。 */
    frontInsertSpan(input: any): { start: number; draftRev: number } {
        const snapshot = input.state.getSnapshot()
        const list = detectSpanOfOccurrences(snapshot.occurrences)
        let start = 0
        for (const item of list) {
            if (item.occ && item.occ.source === SOURCE) start = Math.max(start, item.end)
        }
        return { start, draftRev: snapshot.draftRev }
    }

    async addNonImage(sessionId: string, input: any, file: File): Promise<string | null> {
        const saved = await this.saveOne(sessionId, file)
        if (!saved.ok) {
            try { input.notify('error', saved.error || '') } catch { /* ignore */ }
            return null
        }
        const ref = id()
        const record: OmnifileRecord = {
            ref,
            sessionId,
            name: file.name,
            path: saved.path,
            kind: saved.kind || 'other',
            size: saved.size || file.size,
            status: 'ready',
            _controller: new AbortController(),
        }
        this.records.set(ref, record)
        const span = this.frontInsertSpan(input)
        const accepted = input.insertReference({
            source: SOURCE,
            ref,
            label: chipLabel(file.name),
            appearance: 'file',
            clipboardText: '[文件: ' + file.name + ']',
        }, { start: span.start, end: span.start, draftRev: span.draftRev })
        if (!accepted) {
            this.records.delete(ref)
            return null
        }
        this.changed()
        return ref
    }

    async addFiles(sessionId: string, files: File[]): Promise<void> {
        if (!Array.isArray(files) || files.length === 0) return
        const input = this.inputFor(sessionId)
        if (input === undefined) return
        const maxBatch = Math.max(1, Number(this.limits.maxBatchFiles) || DEFAULT_LIMITS.maxBatchFiles)
        const allowed = files.slice(0, maxBatch)
        const dropped = files.length - allowed.length
        const failures: string[] = []
        if (dropped > 0) {
            failures.push('本次一次最多添加 ' + maxBatch + ' 个文件，已自动截断：后 ' + dropped + ' 个（共 ' + files.length + ' 个）未添加')
        }
        /* 全部文件（图片与非图片）统一走「落盘 → chip → 解析」管线（req 2/7）。 */
        const refs: string[] = []
        for (const file of allowed) {
            try {
                const ref = await this.addNonImage(sessionId, input, file)
                if (ref === null) failures.push('「' + file.name + '」未添加')
                else refs.push(ref)
            } catch (error) {
                failures.push('「' + file.name + '」添加失败：' + messageOf(error))
            }
        }
        if (failures.length > 0) {
            try { input.notify('error', failures.join('；')) } catch { /* ignore */ }
        }
        /* 全部芯片上屏后再统一触发后台解析（客户端并发闸控制同时进行的 /process 数）。
         * 图片不提前解析：图片直接就绪（status=done），由模型按需用 dshomnifile 工具
         * 或内置 read_image 处理，避免占用解析与发送等待。 */
        for (const ref of refs) {
            const rec = this.records.get(ref)
            if (rec !== undefined && rec.kind === 'image') {
                rec.status = 'done'
                continue
            }
            this.startProcess(ref).catch(() => {})
        }
        /* 选完文件后自动聚焦 + 输入区保持可换行。 */
        if (refs.length > 0) this.focusComposer()
    }

    /** 轮询宿主端处理进度，把实时阶段写入 chip 详情。 */
    pollProgress(token: string, signal: AbortSignal | undefined, record: OmnifileRecord): () => void {
        let stopped = false
        const poll = () => {
            if (stopped) return
            fetch('/api/omnifile/status?token=' + encodeURIComponent(token), { signal: signal || undefined })
                .then((res) => res.json())
                .catch(() => ({}))
                .then((json: any) => {
                    if (stopped) return
                    const p = json && json.progress
                    if (p && typeof p.detail === 'string' && p.detail !== '') record.progressDetail = p.detail
                    else if (p && typeof p.stage === 'string' && p.stage !== '') record.progressDetail = p.stage
                    this.changed()
                })
        }
        const timer = setInterval(poll, this.limits.progressPollMs || DEFAULT_LIMITS.progressPollMs)
        poll()
        return () => { stopped = true; clearInterval(timer) }
    }

    /** 后台/发送共用：同一 ref 只发起一次 /process；可携带 question（用户当前草稿上下文）。 */
    startProcess(ref: string, signal?: AbortSignal, question?: string): Promise<any> {
        const record = this.records.get(ref)
        if (record === undefined) return Promise.reject(new Error('文件已从草稿移除'))
        if (record.path === undefined || record.path === '') return Promise.reject(new Error('文件尚未保存完成'))
        if (record.status === 'done' && record._result !== undefined) return Promise.resolve(record._result)
        if (record.status === 'error' && record._processPromise !== undefined) {
            record._processPromise = undefined
            record.error = undefined
        }
        if (record._processPromise !== undefined) return record._processPromise
        record.status = 'processing'
        record._result = undefined
        record.error = undefined
        record.progressDetail = ''
        this.changed()
        const token = id()
        record._token = token
        const stopPoll = this.pollProgress(token, signal, record)
        const self = this
        const promise = (async () => {
            try {
                const json = await self._processGate(async () => {
                    const response = await fetch('/api/omnifile/process', {
                        method: 'POST',
                        headers: { 'content-type': 'application/json' },
                        body: JSON.stringify({
                            sessionId: record.sessionId,
                            path: record.path,
                            name: record.name,
                            kind: record.kind,
                            token,
                            ...(typeof question === 'string' && question !== '' ? { question } : {}),
                        }),
                        signal: signal || undefined,
                    })
                    return await response.json().catch(() => ({}))
                })
                if (!json || json.ok !== true) {
                    const msg = (json && json.error) || ('处理失败（HTTP ' + (json && json.status) + '）')
                    throw new Error(msg)
                }
                record.status = 'done'
                record._result = json
                if (typeof json.parsedPath === 'string' && json.parsedPath !== '') record.parsedPath = json.parsedPath
                this.report('info', 'process-done', { ref: record.ref, sessionId: record.sessionId, name: String(record.name || '').slice(0, 24), parsedPath: json.parsedPath || '' })
                this.changed()
                return json
            } catch (error) {
                record.status = 'error'
                record.error = messageOf(error)
                this.report('warn', 'process-error', { ref: record.ref, sessionId: record.sessionId, error: messageOf(error).slice(0, 200) })
                this.changed()
                throw error
            } finally {
                stopPoll()
            }
        })()
        record._processPromise = promise
        promise.catch(() => {})
        return promise
    }

    /** 客户端 /process 并发闸：满员时排队等待（先到先出），绝不拒绝。 */
    _processGate(task: () => Promise<any>): Promise<any> {
        const PROCESS_CONCURRENCY = 3
        const run = (): Promise<any> => {
            this._processRunning += 1
            return task().finally(() => {
                this._processRunning -= 1
                const next = this._processWaiters.shift()
                if (next !== undefined) next()
            })
        }
        if (this._processRunning >= PROCESS_CONCURRENCY) {
            return new Promise((resolve) => { this._processWaiters.push(() => { run().then(resolve, resolve) }) })
        }
        return run()
    }

    /** 发送期序列化 codec：官方提交期并行 await 本文件及同会话其余文件全部解析完成。
     *  交互语义（与用户要求一致）：
     *   - 首次进入（无进行中意图）：挂起等待该会话全部文件解析完成 → 完成后返回 marker → 官方自动发送。
     *   - 等待期间再次触发（新提交 signal）：取消上一个意图（不发送、草稿由官方还原），本次拒绝并提示。 */
    async serialize(ref: string, signal?: AbortSignal): Promise<string> {
        const record = this.records.get(ref)
        if (record === undefined) {
            /* chip 还在输入框但记录丢失（如页面重载后旧 chip 被还原）：返回空会让消息少了文件标记，
             * 记一条告警便于排查「发送后无文件卡片」。 */
            logger.warn('serialize: 未知引用（records 无此文件）', { ref })
            return ''
        }
        const sid = record.sessionId
        /* 提交时刻同会话的文件集合：只等「这批」，不加塞后来新增的文件。 */
        const refsAtSend = [...this.records.values()]
            .filter((r) => r.sessionId === sid && r.path !== undefined && r.path !== '')
            .map((r) => r.ref)
        this.report('info', 'send-start', { ref, sessionId: sid, signalAborted: !!signal?.aborted, refsAtSend: refsAtSend.length, rec: record.status })

        const existingSig = this._sendSignal.get(sid)
        if (existingSig !== undefined && existingSig !== signal) {
            /* 新提交（重复回车/发送）→ 取消上一个等待中的自动发送：abort 其等待，使旧 intent settle 失败。 */
            logger.info('serialize cancel previous send intent', { sessionId: sid, ref })
            this.cancelSendIntent(sid)
            return Promise.reject(new Error('已取消等待中的自动发送（文件解析期间再次按下回车/发送）'))
        }
        if (existingSig === undefined) {
            this._sendSignal.set(sid, signal as AbortSignal)
            this._sendControllers.set(sid, new AbortController())
            this.report('info', 'send-intent', { sessionId: sid, refsAtSend: refsAtSend.length })
            const self = this
            if (typeof signal?.addEventListener === 'function') {
                signal.addEventListener('abort', () => {
                    if (self._sendSignal.get(sid) !== signal) return
                    const ctl = self._sendControllers.get(sid)
                    if (ctl !== undefined) { try { ctl.abort() } catch { /* ignore */ } }
                    self._sendSignal.delete(sid)
                    self._sendControllers.delete(sid)
                })
            }
        }
        if (record.status !== 'done' && !record._waitNotified) {
            record._waitNotified = true
            record.awaitingSend = true
            this.changed()
        }
        /* 点发送时把当前输入草稿作为「用户问题」上下文传给识图。 */
        let question = ''
        try {
            const input = this.inputFor(sid)
            const draft = input?.state?.getSnapshot()?.draft
            if (typeof draft === 'string') question = draft.replace(/￼\s*/g, '').trim()
        } catch { /* ignore */ }
        /* 图片：不提前解析/不等待/不发卡片——把源文件路径交给模型，由其按需用
         * dshomnifile 工具（基座非多模态）或内置 read_image（基座多模态）处理。 */
        if (record.kind === 'image') {
            this.report('info', 'send-image-ref', { ref, sessionId: sid })
            return '图片源文件：' + (record.path || record.name) + '\n'
        }
        /* 确保本文件解析已启动（后台/发送共用同一 _processPromise）；不 await——统一等待在下方，
         * 使「取消（再次按下）」随时可中断，而不被某个尚未完成的 /process 卡住。 */
        this.startProcess(ref, signal, question).catch(() => {})
        const waitCtl = this._sendControllers.get(sid) ?? new AbortController()
        try {
            await this.waitSessionParsed(sid, waitCtl, refsAtSend)
        } catch (waitError) {
            /* 取消（再次按下）或提交中止：清理意图并向上抛（官方 settleDetachedFailure 显示取消提示）。 */
            this.report('warn', 'send-wait-fail', { sessionId: sid, error: messageOf(waitError).slice(0, 200) })
            this._sendSignal.delete(sid)
            this._sendControllers.delete(sid)
            for (const r of this.records.values()) {
                if (r.sessionId === sid) { r.awaitingSend = false; r._waitNotified = false }
            }
            this.changed()
            throw waitError
        }
        /* 全部完成后再读取本文件解析结果（startProcess 成功时写入 _result；失败则为 error 态）。 */
        const fresh = this.records.get(ref)
        const json = fresh === undefined ? null : (fresh._result ?? null)
        this.report('info', 'send-wait-done', { sessionId: sid, ref, status: fresh ? fresh.status : 'gone', refsAtSend: refsAtSend.length })
        /* 文件在本周期内被移除（仅 remove() 会删记录）：丢弃其标记，不取消发送。
         * 注意：不能按「当前投影 occurrences」判断——官方 detached 提交已 commit-draft 把 chip
         * 从编辑器移除，此刻 occurrences 恒为空，按它判断会把每个 marker 都误删（消息变空、发送被拒）。 */
        if (fresh === undefined) {
            if (record.awaitingSend) { record.awaitingSend = false; this.changed() }
            this.releaseSendIntent(sid, signal, waitCtl)
            return ''
        }
        if (record.awaitingSend) { record.awaitingSend = false; this.changed() }
        this.releaseSendIntent(sid, signal, waitCtl)
        if (json !== null && json.ok === true) {
            const p = (typeof json.parsedPath === 'string' && json.parsedPath !== '') ? json.parsedPath : record.path
            if (json.kind === 'other') {
                const marker = markerText(p, { ok: MARKER_STATUS_UNREADABLE, note: json.note || '' }) + '\n'
                this.report('info', 'send-marker', { ref, ok: 'unreadable', path: record.path })
                return marker
            }
            this.report('info', 'send-marker', { ref, ok: 'ok', path: record.path })
            return markerText(p, { ok: MARKER_STATUS_OK, source: record.path }) + '\n'
        }
        this.report('info', 'send-marker', { ref, ok: 'failed', error: (record.error || '').slice(0, 120) })
        return markerText(record.path, { ok: MARKER_STATUS_FAILED, note: record.error || '' }) + '\n'
    }

    /** 释放本次发送意图（仅当仍归本提交所有；多 chip 并行提交共享同一 intent，先到先清）。 */
    private releaseSendIntent(sid: string, signal: AbortSignal | undefined, waitCtl: AbortController): void {
        if (this._sendSignal.get(sid) === signal) this._sendSignal.delete(sid)
        if (this._sendControllers.get(sid) === waitCtl) this._sendControllers.delete(sid)
    }

    /** 取消进行中的「等待自动发送」意图（等待结束/失败即取消；由 dock「取消发送」、新提交等触发）。 */
    cancelSendIntent(sid: string): void {
        const ctl = this._sendControllers.get(sid)
        if (ctl !== undefined) { try { ctl.abort() } catch { /* ignore */ } }
        this._sendSignal.delete(sid)
        this._sendControllers.delete(sid)
        for (const r of this.records.values()) {
            if (r.sessionId === sid) { r.awaitingSend = false; r._waitNotified = false }
        }
        this.report('info', 'send-cancelled', { sessionId: sid })
        this.changed()
    }

    /** 等待本会话在提交时刻存在的文件全部解析完成（done 或 error 均视为完成）。 */
    private waitSessionParsed(sid: string, controller: AbortController, refsAtSend: string[]): Promise<void> {
        return new Promise<void>((resolveNext, rejectNext) => {
            let settled = false
            const fail = (message: string) => {
                if (settled) return
                settled = true
                rejectNext(new Error(message))
            }
            const finish = () => {
                if (settled) return
                settled = true
                resolveNext()
            }
            const check = () => {
                if (controller.signal.aborted) {
                    fail('已取消等待中的自动发送（文件解析期间再次按下回车/发送）')
                    return
                }
                const pending = refsAtSend.filter((ref) => {
                    const rec = this.records.get(ref)
                    return rec !== undefined && rec.sessionId === sid && rec.status !== 'done' && rec.status !== 'error'
                })
                if (pending.length === 0) { finish(); return }
                for (const ref of pending) {
                    const rec = this.records.get(ref)
                    if (rec !== undefined && rec._processPromise === undefined) {
                        this.startProcess(ref).catch(() => {})
                    }
                }
            }
            check()
            if (settled) {
                this.report('info', 'send-wait-settled', { sessionId: sid, refsAtSend: refsAtSend.length, note: 'initial' })
                return
            }
            this.report('info', 'send-wait-start', { sessionId: sid, refsAtSend: refsAtSend.length, pending: refsAtSend.filter((r) => { const rec = this.records.get(r); return rec !== undefined && rec.sessionId === sid && rec.status !== 'done' && rec.status !== 'error' }).length })
            const off = this.subscribe(() => {
                check()
                if (settled) {
                    off()
                    this.report('info', 'send-wait-settled', { sessionId: sid, refsAtSend: refsAtSend.length, note: 'changed' })
                }
            })
            controller.signal.addEventListener('abort', () => {
                off()
                fail('已取消等待中的自动发送（文件解析期间再次按下回车/发送）')
            }, { once: true })
        })
    }

    /** 移除 chip：删草稿 DETECT 区间 + 清除记录 + 取消解析。 */
    remove(sessionId: string, occurrence: any): void {
        const input = this.inputFor(sessionId)
        if (input === undefined) return
        const snapshot = input.state.getSnapshot()
        if (snapshot.phase !== 'plain') return
        const list = detectSpanOfOccurrences(snapshot.occurrences)
        const target = list.find((item) => item.occ && item.occ.occurrenceId === occurrence.occurrenceId && item.occ.ref === occurrence.ref)
        if (target === undefined) return
        const accepted = input.insertText('', { start: target.start, end: target.end, draftRev: snapshot.draftRev })
        if (!accepted) return
        const record = this.records.get(occurrence.ref)
        if (record) {
            try { record._controller.abort() } catch { /* ignore */ }
            /* 若有进行中的 /process：通知宿主取消。 */
            if (typeof record._token === 'string' && record._token !== '') {
                fetch('/api/omnifile/cancel', {
                    method: 'POST', headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({ token: record._token }),
                }).catch(() => {})
            }
        }
        this.records.delete(occurrence.ref)
        this.changed()
    }

    async openPath(sessionId: string, path: string): Promise<void> {
        try {
            await fetch('/api/omnifile/open', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ sessionId, path }),
            })
        } catch { /* ignore */ }
    }

    /** 懒加载解析结果（<uploads>/<源文件名>.md）：按 会话|路径 缓存。 */
    loadParsed(sessionId: string, file: any): Promise<string> {
        const path = file && file.path
        if (typeof path !== 'string' || path === '') return Promise.reject(new Error('没有可加载的解析文件'))
        const key = String(sessionId || '') + '|' + path
        if (this._parsedCache.has(key)) return Promise.resolve(this._parsedCache.get(key) as Promise<string>)
        const promise = fetch('/api/omnifile/parsed?sessionId=' + encodeURIComponent(String(sessionId || ''))
            + '&path=' + encodeURIComponent(path))
            .then((response) => { if (!response.ok) throw new Error('加载解析内容失败（HTTP ' + response.status + '）'); return response.text() })
            .then((text) => { if (text === '') throw new Error('解析内容为空'); return text })
        this._parsedCache.set(key, promise)
        promise.catch(() => this._parsedCache.delete(key))
        return promise
    }
}

export type { OmnifileRecord }
export { OmnifileController, SOURCE, KIND_IMAGE, KIND_DOC, KIND_TEXT, DEFAULT_LIMITS }
