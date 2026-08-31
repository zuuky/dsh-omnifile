/**
 * 聊天文件卡片：用户消息气泡上方一行文件名，点击展开/收缩查看解析 md（限高），
 * 右侧 📂 用本地程序打开原文件。基于官方 `conversation.chat.node`（keyed slot）+
 * `uiConversation.events.register(definition)` 双路接入（goal 插件同款范例）。
 */
import * as React from 'react'
import {
    KIND_DOC,
    KIND_OTHER,
    KIND_TEXT,
    MARKER_PREFIX,
    MARKER_STATUS_FAILED,
    MARKER_STATUS_OK,
    MARKER_STATUS_UNREADABLE,
    sourcePathOf,
} from '../core/index.js'
import {basenameOf, escapeRegExp, iconFor, messageOf, textOf} from '../core/client/util.js'
import {OmnifileController} from './controller.js'
import {logger} from '../core/client/logger.js'

const LBL_OPEN_SOURCE = '本地预览'
const LBL_EXPAND = '展开'
const LBL_COLLAPSE = '收起'
const FILES_ANCHOR_OFFSET = -0.5

/* ═══════════════════════════════════════════════════════════════════
 * marker 解析（与宿主 markerText 同形）
 * ═══════════════════════════════════════════════════════════════════ */

let PARSE_RE: RegExp | null = null
let PARSE_MARKER_RE: RegExp | null = null

function rebuildParsers(): void {
    const statusGroup = '(?:' + MARKER_STATUS_OK + '|' + MARKER_STATUS_UNREADABLE
        + '|' + MARKER_STATUS_FAILED + ')'
    PARSE_RE = new RegExp(MARKER_PREFIX + '(.+?)（(' + statusGroup + '[^）]*)）', 'g')
    PARSE_MARKER_RE = new RegExp(MARKER_PREFIX + '.+?（(' + statusGroup + '[^）]*)）')
}
rebuildParsers()

interface ParsedFile {
    name: string
    kind?: string
    path?: string
    sourcePath?: string
    image?: boolean
}

/** 从消息正文提取展示用文件清单（marker 条目）。 */
function extractFiles(content: any): ParsedFile[] {
    const files: ParsedFile[] = []
    const text = textOf(content)
    const seen: Record<string, boolean> = {}
    if (PARSE_RE === null) return files
    PARSE_RE.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = PARSE_RE.exec(text)) !== null) {
        const path = String(m[1] || '').trim()
        if (path === '' || seen[path]) continue
        const statusTail = String(m[2] || '')
        const parsed = statusTail.indexOf(MARKER_STATUS_OK) === 0
        const sourcePath = sourcePathOf(statusTail)
        const name = parsed ? basenameOf(path).replace(/\.md$/i, '') : basenameOf(path)
        seen[path] = true
        files.push({
            name: name || '文件',
            kind: parsed ? KIND_DOC : KIND_OTHER,
            path,
            sourcePath,
            image: /\.(png|jpe?g|gif|webp|bmp|svg|avif|tiff?)$/i.test(String(sourcePath || path)),
        })
    }
    return files
}

/** 发送的追加型 user/message 是否含文件卡片标记。 */
export function hasFileCard(content: any): boolean {
    const text = textOf(content)
    return PARSE_MARKER_RE !== null && PARSE_MARKER_RE.test(text)
}

/** 伪造 chatNode 节点构造（与官方 chatNode 同形）。 */
function chatNode(context: any, anchorSeq: number, data: any): any {
    return {
        key: context.key,
        kind: 'omnifile-files',
        id: context.id,
        target: 'chat',
        anchorSeq,
        location: (context.start && context.start.location)
            || (context.matches && context.matches[0] && context.matches[0].location)
            || { kind: 'unresolved' },
        visibility: 'visible',
        data,
    }
}

const SURFACE_EVENT_TYPES = new Set(['user/message', 'assistant/message', 'tool/result'])
function isAppendSurfaceEvent(event: any): boolean {
    return SURFACE_EVENT_TYPES.has(event.type) && event.surfaceOp === 'append'
}

/** 聊天文件卡片的事件定义（match → start → buildViewNode）。
 *  report 为可选遥测（controller.report），用于在真实环境定位卡片是否生成/渲染。 */
export function omnifileChatDefinition(report?: (tag: string, detail?: Record<string, any>) => void): any {
    const rep = (tag: string, detail?: Record<string, any>) => {
        if (typeof report === 'function') { try { report(tag, detail) } catch { /* ignore */ } }
    }
    return {
        kind: 'omnifile-files',
        target: 'chat',
        match: (event: any) => {
            try {
                if (event.type !== 'user/message') return null
                if (!isAppendSurfaceEvent(event)) return null
                if (!hasFileCard(event.data.content)) return null
                rep('card-match', { id: String(event.data.id), seq: event.seq })
                return { id: String(event.data.id), role: 'start' }
            } catch (error) {
                rep('card-match-error', { error: String((error as any)?.message || error).slice(0, 160), id: String(event?.data?.id || '') })
                return null
            }
        },
        start: (context: any, match: any) => {
            try {
                const files = extractFiles(match.event.data.content)
                if (files.length === 0) return null
                rep('card-start', { id: match.event.data.id, files: files.map((f) => f.name) })
                return {
                    kind: 'omnifile-files',
                    files,
                    messageId: match.event.data.id,
                    seq: match.event.seq,
                    time: match.event.time,
                }
            } catch (error) {
                rep('card-start-error', { error: String((error as any)?.message || error).slice(0, 160) })
                return null
            }
        },
        update: (context: any) => context.state,
        buildViewNode: (context: any) => {
            try {
                if (context.state === undefined || context.state === null) return null
                /* 锚点必须落在「turn 起始（processStartSeq=turn.start.seq）」之前，否则渲染层会把
                 * 非官方 kind 的节点当成 turn-process 成员，折叠进「第 x 次工具调用」展开区，
                 * 而不是显示在用户消息气泡上方。 */
                let anchorBase = context.state.seq
                const location = (context.start && context.start.location)
                    || (context.matches && context.matches[0] && context.matches[0].location)
                if (location && (location.kind === 'turn' || location.kind === 'step')
                    && location.turn && typeof location.turn.start?.seq === 'number') {
                    anchorBase = Math.min(anchorBase, location.turn.start.seq)
                }
                const anchorSeq = anchorBase - 0.5
                rep('card-build', { seq: context.state.seq, anchorSeq, turnStart: anchorBase, files: (context.state.files || []).length })
                return chatNode(context, anchorSeq, context.state)
            } catch (error) {
                rep('card-build-error', { error: String((error as any)?.message || error).slice(0, 160) })
                return null
            }
        },
    }
}

/* ═══════════════════════════════════════════════════════════════════
 * 卡片组件
 * ═══════════════════════════════════════════════════════════════════ */

/** 单个解析卡片：一行（图标+文件名+箭头+📂），点击展开/收缩，展开区懒加载 md 全文。 */
function ParseBlock(props: any): any {
    const file = props.file
    const sourcePath = file.sourcePath || file.path
    const [expanded, setExpanded] = React.useState(false)
    const [body, setBody] = React.useState<string | null>(null)
    const [error, setError] = React.useState<string | null>(null)
    const toggle = (ev: any) => {
        ev.stopPropagation()
        if (expanded) { setExpanded(false); return }
        setExpanded(true)
        if (body !== null || error !== null) return
        if (typeof props.loadParsed !== 'function') { setError('加载解析内容不可用'); return }
        props.loadParsed(props.sessionId, file)
            .then((text: string) => setBody(text))
            .catch((e: any) => setError(messageOf(e)))
    }
    const onKeyDown = (e: any) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(e) }
    }
    const bodyView = expanded
        ? body !== null
            ? React.createElement('div', { className: 'omnifile-parse-body' },
                React.createElement('pre', { className: 'omnifile-parse-pre' }, body))
            : error !== null
                ? React.createElement('div', { className: 'omnifile-parse-hint omnifile-parse-error' }, '加载解析内容失败：' + error)
                : React.createElement('div', { className: 'omnifile-parse-hint' }, '正在加载...')
        : null
    return React.createElement('div', { className: 'omnifile-parse-block' },
        React.createElement('div', {
            className: 'omnifile-parse-row',
            role: 'button',
            tabIndex: 0,
            'aria-expanded': expanded,
            'aria-label': (expanded ? LBL_COLLAPSE : LBL_EXPAND) + '：' + file.name,
            title: expanded ? LBL_COLLAPSE : LBL_EXPAND,
            onClick: toggle,
            onKeyDown,
        },
            React.createElement('span', { className: 'omnifile-parse-icon' }, iconFor(file.kind, file.name)),
            React.createElement('span', { className: 'omnifile-parse-title' }, file.name),
            React.createElement('span', { className: 'omnifile-parse-caret', 'aria-hidden': 'true' }, expanded ? '▾' : '▸'),
            React.createElement('button', {
                type: 'button',
                className: 'omnifile-parse-open',
                'aria-label': LBL_OPEN_SOURCE + '：' + file.name,
                title: (sourcePath || '') + '（' + LBL_OPEN_SOURCE + '）',
                onClick: (ev: any) => {
                    ev.stopPropagation()
                    if (typeof props.openPath === 'function') props.openPath(sourcePath)
                },
                onKeyDown: (e: any) => e.stopPropagation(),
            }, '📂'),
        ),
        bodyView,
    )
}

/** 图片文件卡片：缩略图 + 展开/收缩解析 md；点缩略图 → 灯箱预览大图。 */
function ImageBlock(props: any): any {
    const file = props.file
    const sourcePath = file.sourcePath || file.path
    const [expanded, setExpanded] = React.useState(false)
    const [body, setBody] = React.useState<string | null>(null)
    const [error, setError] = React.useState<string | null>(null)
    const mediaUrl = (typeof props.sessionId === 'string' && props.sessionId !== '' && sourcePath)
        ? '/api/omnifile/media?sessionId=' + encodeURIComponent(props.sessionId) + '&path=' + encodeURIComponent(sourcePath)
        : null
    const toggle = (ev: any) => {
        ev.stopPropagation()
        if (expanded) { setExpanded(false); return }
        setExpanded(true)
        if (body !== null || error !== null) return
        if (typeof props.loadParsed !== 'function') { setError('加载解析内容不可用'); return }
        props.loadParsed(props.sessionId, file)
            .then((text: string) => setBody(text))
            .catch((e: any) => setError(messageOf(e)))
    }
    const onKeyDownRow = (e: any) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(e) }
    }
    const bodyView = expanded
        ? body !== null
            ? React.createElement('div', { className: 'omnifile-parse-body' },
                React.createElement('pre', { className: 'omnifile-parse-pre' }, body))
            : error !== null
                ? React.createElement('div', { className: 'omnifile-parse-hint omnifile-parse-error' }, '加载解析内容失败：' + error)
                : React.createElement('div', { className: 'omnifile-parse-hint' }, '正在加载...')
        : null
    const thumb = mediaUrl !== null
        ? React.createElement('img', {
            className: 'omnifile-thumb',
            src: mediaUrl,
            alt: file.name,
            loading: 'lazy',
        })
        : React.createElement('span', { className: 'omnifile-thumb-fallback', 'aria-hidden': 'true' }, '🖼️')
    return React.createElement('div', { className: 'omnifile-parse-block' },
        React.createElement('div', { className: 'omnifile-parse-row omnifile-parse-row-image' },
            React.createElement('button', {
                type: 'button',
                className: 'omnifile-thumb-btn',
                'aria-label': '预览图片：' + file.name,
                title: '点击预览',
                onClick: (ev: any) => {
                    ev.stopPropagation()
                    props.onPreview({ file, url: mediaUrl })
                },
            }, thumb),
            React.createElement('div', { className: 'omnifile-parse-meta' },
                React.createElement('div', {
                    className: 'omnifile-parse-row',
                    role: 'button',
                    tabIndex: 0,
                    'aria-expanded': expanded,
                    'aria-label': (expanded ? LBL_COLLAPSE : LBL_EXPAND) + '：' + file.name,
                    title: expanded ? LBL_COLLAPSE : LBL_EXPAND,
                    onClick: toggle,
                    onKeyDown: onKeyDownRow,
                },
                    React.createElement('span', { className: 'omnifile-parse-icon' }, iconFor(file.kind, file.name)),
                    React.createElement('span', { className: 'omnifile-parse-title' }, file.name),
                    React.createElement('span', { className: 'omnifile-parse-caret', 'aria-hidden': 'true' }, expanded ? '▾' : '▸'),
                ),
                React.createElement('button', {
                    type: 'button',
                    className: 'omnifile-parse-open',
                    'aria-label': LBL_OPEN_SOURCE + '：' + file.name,
                    title: (sourcePath || '') + '（' + LBL_OPEN_SOURCE + '）',
                    onClick: (ev: any) => {
                        ev.stopPropagation()
                        if (typeof props.openPath === 'function') props.openPath(sourcePath)
                    },
                }, '📂'),
            ),
        ),
        bodyView,
    )
}

/** 灯箱：全屏遮罩预览大图，点击任意处或按 Esc 关闭。 */
function ImagePreviewOverlay(props: any): any {
    const target = props.target
    if (target === null) return null
    const close = () => props.onClose()
    React.useEffect(() => {
        const onKey = (e: any) => { if (e.key === 'Escape') close() }
        document.addEventListener('keydown', onKey, true)
        return () => document.removeEventListener('keydown', onKey, true)
    }, [target])
    return React.createElement('div', { className: 'omnifile-lightbox', role: 'dialog', 'aria-modal': 'true', onClick: close },
        React.createElement('div', { className: 'omnifile-lightbox-inner', onClick: (ev: any) => ev.stopPropagation() },
            React.createElement('div', { className: 'omnifile-lightbox-head' },
                React.createElement('span', { className: 'omnifile-lightbox-name' }, target.file.name),
                React.createElement('button', {
                    type: 'button',
                    className: 'omnifile-lightbox-close',
                    'aria-label': '关闭预览',
                    onClick: close,
                }, '✕'),
            ),
            target.url !== null
                ? React.createElement('img', { className: 'omnifile-lightbox-img', src: target.url, alt: target.file.name })
                : React.createElement('div', { className: 'omnifile-lightbox-empty' }, '图片不可用'),
            React.createElement('div', { className: 'omnifile-lightbox-open' },
                React.createElement('button', {
                    type: 'button',
                    className: 'omnifile-lightbox-openbtn',
                    onClick: () => {
                        if (typeof target.openPath === 'function') target.openPath()
                    },
                }, '用本地默认程序打开'),
            ),
        ),
    )
}

/** 聊天卡片分组：一条消息的所有文件，逐行展示。图片显示缩略图并可预览。 */
export function OmnifileFilesCard(props: any): any {
    const node = props.node
    const files = ((node && node.data && node.data.files) || []).filter((f: any) =>
        f && f.path !== undefined && f.path !== null && f.path !== '')
    const [preview, setPreview] = React.useState<any>(null)
    if (files.length === 0) return null
    return React.createElement('div', { className: 'omnifile-chat-group' },
        files.map((file: any) => {
            const key = 'p:' + file.path
            if (file.image) {
                return React.createElement(ImageBlock, {
                    key,
                    file,
                    sessionId: props.sessionId,
                    openPath: props.openPath,
                    loadParsed: props.loadParsed,
                    onPreview: (t: any) => setPreview({ ...t, openPath: () => props.openPath && props.openPath(file.sourcePath || file.path) }),
                })
            }
            if (file.kind === KIND_DOC || file.kind === KIND_TEXT) {
                return React.createElement(ParseBlock, {
                    key,
                    file,
                    sessionId: props.sessionId,
                    openPath: props.openPath,
                    loadParsed: props.loadParsed,
                })
            }
            return React.createElement('div', { key, className: 'omnifile-chat-files' },
                React.createElement('button', {
                    type: 'button',
                    className: 'omnifile-chat-card',
                    title: (file.sourcePath || file.path) + '（' + LBL_OPEN_SOURCE + '）',
                    onClick: () => {
                        if (typeof props.openPath === 'function') props.openPath(file.sourcePath || file.path)
                    },
                },
                    React.createElement('span', { className: 'omnifile-chip-icon' }, iconFor(file.kind, file.name)),
                    React.createElement('span', { className: 'omnifile-chat-name' }, file.name),
                ),
            )
        }),
        React.createElement(ImagePreviewOverlay, { target: preview, onClose: () => setPreview(null) }),
    )
}

/** 用户气泡里 marker 段隐藏（保留在 content 供模型 read 工具识别，视觉上不显示）。 */
function installMarkerHiding(ctx: any): void {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return
    const insideHidden = (node: any): boolean => {
        let cur = node
        while (cur !== null && cur !== document) {
            if (cur.nodeType === 1 && cur.getAttribute && cur.getAttribute('data-omnifile-hidden')) return true
            cur = cur.parentNode
        }
        return false
    }
    const hideMarkerInText = (textNode: any) => {
        if (textNode.parentNode === null || insideHidden(textNode)) return
        const text = String(textNode.nodeValue || '')
        const statusGroup = '(?:' + MARKER_STATUS_OK + '|' + MARKER_STATUS_UNREADABLE
            + '|' + MARKER_STATUS_FAILED + ')'
        const markerRe = new RegExp('(\\r?\\n)?' + escapeRegExp(MARKER_PREFIX)
            + '(.+?)（(' + statusGroup + '[^）]*)）(\\r?\\n)?', 'g')
        const ranges: Array<{ start: number; end: number }> = []
        let m: RegExpExecArray | null
        while ((m = markerRe.exec(text)) !== null) {
            ranges.push({ start: m.index, end: m.index + m[0].length })
        }
        if (ranges.length === 0) return
        const parent = textNode.parentNode
        if (parent === null) return
        const fragment = document.createDocumentFragment()
        let cursor = 0
        for (const range of ranges) {
            if (range.start > cursor) fragment.appendChild(document.createTextNode(text.slice(cursor, range.start)))
            const hidden = document.createElement('span')
            hidden.className = 'omnifile-hidden-marker'
            hidden.setAttribute('data-omnifile-hidden', '1')
            hidden.textContent = text.slice(range.start, range.end)
            fragment.appendChild(hidden)
            cursor = range.end
        }
        if (cursor < text.length) fragment.appendChild(document.createTextNode(text.slice(cursor)))
        parent.replaceChild(fragment, textNode)
    }
    const scanNode = (root: any) => {
        if (root === null || root === undefined || root.nodeType !== 1) return
        if (insideHidden(root)) return
        if (root.textContent === undefined || root.textContent.indexOf(MARKER_PREFIX) < 0) return
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null)
        const hits: any[] = []
        for (let n = walker.nextNode(); n !== null; n = walker.nextNode()) {
            if (n.nodeValue && n.nodeValue.indexOf(MARKER_PREFIX) >= 0) hits.push(n)
        }
        for (const node of hits) hideMarkerInText(node)
    }
    const observer = new MutationObserver((mutations: any[]) => {
        for (const mutation of mutations) {
            for (const added of mutation.addedNodes) {
                if (added.nodeType === 3) {
                    if (added.nodeValue && added.nodeValue.indexOf(MARKER_PREFIX) >= 0) hideMarkerInText(added)
                } else if (added.nodeType === 1) {
                    scanNode(added)
                }
            }
        }
    })
    if (document.body !== null) scanNode(document.body)
    observer.observe(document.documentElement, { subtree: true, childList: true })
    ctx.effect(() => () => observer.disconnect())
}

/** 安装聊天卡片能力（样式/事件定义/chat.node 槽位/marker 隐藏）。 */
export function installChatCard(ctx: any, controller: OmnifileController): void {
    installMarkerHiding(ctx)

    ctx.slots.inject('conversation.chat.node', function () {
        return ctx.slots.register({
            name: 'conversation.chat.node',
            key: 'omnifile-files',
            inject: (sessionId: string) => ({
                sessionId: String(sessionId),
                openPath: (path: string) => controller.openPath(String(sessionId), path),
                loadParsed: (sid: string, file: any) => controller.loadParsed(String(sid || sessionId), file),
            }),
        }, OmnifileFilesCard)
    })

    /* 与官方 goal 插件同款：直接经 ctx.uiConversation.events 注册会话事件定义（req 7）。 */
    const uiConversation = ctx && ctx.uiConversation
    const events = uiConversation && uiConversation.events
    if (events && typeof events.register === 'function') {
        try {
            events.register(omnifileChatDefinition((tag, detail) => controller.report('info', 'card-' + tag, detail)))
            controller.report('info', 'card-registered', {})
        } catch (error) {
            const msg = String((error as any)?.message || error).slice(0, 200)
            logger.warn('uiConversation.events.register 失败：' + msg)
            controller.report('warn', 'card-register-error', { error: msg })
        }
    } else {
        logger.warn('uiConversation.events 不可用，文件卡片无法注册')
        controller.report('warn', 'card-unavailable', {})
    }
}
