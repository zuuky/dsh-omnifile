/**
 * 客户端核心控制器：文件记录、上传管线、chip 插入（始终置顶）、序列化与移除。
 *
 * 统一管线（0.1.2-alpha.1 简化版）：任意文件 → /save 落盘 → 插入引用 chip → 发送时
 * serialize 只返回「文件：<绝对路径>」引用；不提前解析、不锁定/干预发送——模型按需调用
 * dshomnifile 工具解析（图片带问题多模态 / 文档 anydoc / 二进制忽略）。
 */
import {
    KIND_DOC,
    KIND_IMAGE,
    KIND_TEXT,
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
    _processRunning = 0
    _processWaiters: Array<() => void> = []
    limits = Object.assign({}, DEFAULT_LIMITS)

    constructor(ctx: any) {
        this.ctx = ctx
        this.loadLimits()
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
        /* 统一「落盘 → chip」：不提前解析，也不锁定/干预发送——由模型按需调用 dshomnifile 工具解析。 */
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
        this.report('info', 'send-ref', { ref, sessionId: record.sessionId, kind: record.kind, name: String(record.name || '').slice(0, 24) })
        return '文件：' + (record.path || record.name) + '\n'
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
