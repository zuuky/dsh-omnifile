/**
 * 客户端核心控制器：文件记录、上传落盘、chip 插入（始终置顶）、序列化与移除。
 *
 * 统一管线：任意文件 → /save 落盘 → 插入引用 chip → 发送时 serialize 只返回「文件：<绝对路径>」引用；
 * 不提前解析、不锁定/干预发送——模型按需调用 dshomnifile 工具解析。
 */
import { SOURCE, SOURCE_REF } from '../core/index.js'
import { id, isImagePath, messageOf } from '../core/client/util.js'
import { logger, setLogLevel } from '../core/client/logger.js'

/** 与 shell 一致的 UI 限额缺省值（启动时由 /api/omnifile/config 覆盖）。 */
const DEFAULT_LIMITS = {
    maxFileBytes: 50 * 1024 * 1024,
    maxBatchFiles: 20,
}

/** 输入框内 chip 的显示标签最大长度（字符）。 */
const CHIP_LABEL_MAX = 24

function chipLabel(name: string): string {
    const s = String(name || '')
    if (s.length <= CHIP_LABEL_MAX) return s
    return s.slice(0, Math.max(1, CHIP_LABEL_MAX - 1)) + '…'
}

/** 由 occurrence（clipboard 坐标）推导每个 chip 在 DETECT 文本里的起止区间。 */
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
    status: 'ready' | 'error'
    error?: string
    /** 本地选择的图片即时缩略图（data URL）；@ 选择的工作区图片无此字段。 */
    dataUrl?: string
}

/** 图片缩略图/预览 URL（工作区路径可相对，宿主按会话 cwd 解析）。 */
function mediaUrl(sessionId: string, path: string): string {
    return '/api/omnifile/media?sessionId=' + encodeURIComponent(String(sessionId || '')) + '&path=' + encodeURIComponent(String(path))
}

class OmnifileController {
    ctx: any
    records = new Map<string, OmnifileRecord>()
    listeners = new Set<() => void>()
    revision = 0
    limits = Object.assign({}, DEFAULT_LIMITS)

    constructor(ctx: any) {
        this.ctx = ctx
        this.loadLimits()
    }

    /** 启动时读取宿主生效配置（限额 / 日志级别）。 */
    loadLimits(): void {
        fetch('/api/omnifile/config')
            .then((res) => res.json())
            .catch(() => ({}))
            .then((json: any) => {
                if (json && json.ok === true) {
                    const limits = json.limits || {}
                    const maxFileBytes = Number(limits.maxFileBytes)
                    const maxBatchFiles = Number(limits.maxBatchFiles)
                    if (Number.isFinite(maxFileBytes) && maxFileBytes > 0) this.limits.maxFileBytes = maxFileBytes
                    if (Number.isFinite(maxBatchFiles) && maxBatchFiles > 0) this.limits.maxBatchFiles = maxBatchFiles
                }
                const level = json && json.config && json.config.logLevel
                if (typeof level === 'string' && level !== '') {
                    try { setLogLevel(level) } catch { /* ignore */ }
                }
            })
    }

    subscribe(fn: () => void): () => void {
        this.listeners.add(fn)
        return () => { this.listeners.delete(fn) }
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

    /** 聚焦输入框文本域（chip 之后输入从新行开始）。 */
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

    async saveOne(sessionId: string, file: File): Promise<{ ok: boolean; error?: string; path?: string; kind?: string; size?: number; dataUrl?: string }> {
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
            return { ok: true, path: json.path, kind: json.kind, size: json.size, dataUrl }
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

    /** 返回 { ref, message }：失败时 ref 为 null，message 为真实原因（不再吞成笼统提示）。 */
    async addNonImage(
        sessionId: string,
        input: any,
        file: File,
    ): Promise<{ ref: string | null; message?: string }> {
        const saved = await this.saveOne(sessionId, file)
        if (!saved.ok) {
            const message = saved.error || '文件未添加'
            try { input.notify('error', message) } catch { /* ignore */ }
            return { ref: null, message }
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
            dataUrl: saved.dataUrl,
        }
        this.records.set(ref, record)
        const span = this.frontInsertSpan(input)
        const accepted = input.insertReference({
            source: SOURCE,
            ref,
            label: chipLabel(file.name),
            appearance: 'file',
            clipboardText: '文件: ' + file.name,
        }, { start: span.start, end: span.start, draftRev: span.draftRev })
        if (!accepted) {
            this.records.delete(ref)
            return { ref: null, message: '「' + file.name + '」未能加入输入区（输入状态已变化，请重试）' }
        }
        this.changed()
        return { ref }
    }

    /** 记录一个已在会话工作区的文件（@ 菜单选择，无需再上传）；返回引用 ref。 */
    addWorkspaceFile(path: string, name: string, size?: number): string {
        const ref = id()
        const record: OmnifileRecord = {
            ref,
            sessionId: '',
            name: name || (String(path || '').split(/[\\/]/).pop() || '文件'),
            path,
            kind: isImagePath(path) ? 'image' : String(path || '').toLowerCase().split('.').pop() === 'md' ? 'text' : 'doc',
            size: Number(size) || 0,
            status: 'ready',
        }
        this.records.set(ref, record)
        this.changed()
        return ref
    }

    /** 图片预览 URL（chip 缩略图）；@ 选择的工作区图片无 dataUrl，按宿主会话 cwd 读取。 */
    mediaUrlOf(record: OmnifileRecord, sessionId?: string): string | undefined {
        if (record.kind !== 'image') return undefined
        if (record.dataUrl !== undefined && record.dataUrl !== '') return record.dataUrl
        if (typeof record.path === 'string' && record.path !== '') {
            return mediaUrl(String(sessionId || record.sessionId || ''), record.path)
        }
        return undefined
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
        /* 统一「落盘 → chip」，多文件并发上传互不阻塞：不提前解析，也不锁定/干预发送——
         * 由模型按需调用 dshomnifile 工具解析。 */
        const refs: string[] = []
        const outcomes = await Promise.all(allowed.map(async (file) => {
            try {
                const result = await this.addNonImage(sessionId, input, file)
                return { ok: result.ref !== null, ref: result.ref, message: result.message }
            } catch (error) {
                return { ok: false, message: '「' + file.name + '」添加失败：' + messageOf(error) }
            }
        }))
        outcomes.forEach((outcome) => {
            if (outcome.ok) {
                if (typeof outcome.ref === 'string') refs.push(outcome.ref)
            } else {
                failures.push(outcome.message || '文件未添加')
            }
        })
        if (failures.length > 0) {
            try { input.notify('error', failures.join('；')) } catch { /* ignore */ }
        }
        if (refs.length > 0) this.focusComposer()
    }

    /** 发送期序列化 codec：返回「文件：<绝对路径>」引用（模型据此按需解析）。 */
    async serialize(ref: string): Promise<string> {
        const record = this.records.get(ref)
        if (record === undefined) {
            logger.warn('serialize: 未知引用（records 无此文件）', { ref })
            return ''
        }
        return SOURCE_REF + (record.path || record.name) + '\n'
    }

    /** 移除 chip：删草稿 DETECT 区间 + 清除记录。 */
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
}

export { OmnifileController }