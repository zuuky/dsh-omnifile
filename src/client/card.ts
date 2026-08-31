/**
 * 聊天文件卡片：用户消息气泡正上方一行一个文件——图片显示原图缩略图（点击预览），
 * 其他文件显示文件行（点击用本地程序打开）。基于官方 conversation.chat.node（keyed slot）
 * + uiConversation.events.register 双路接入。
 */
import * as React from 'react'
import { SOURCE_REF } from '../core/index.js'
import { basenameOf, escapeRegExp, iconFor, isImagePath, textOf } from '../core/client/util.js'
import { OmnifileController } from './controller.js'
import { logger } from '../core/client/logger.js'

const LBL_OPEN_SOURCE = '本地预览'

/* ═══════════════════════════════════════════════════════════════════
 * 文件引用解析：「文件：<路径>」（本插件序列化）+「@<路径>」图片提及（DSH @ 文件选择器）
 * ═══════════════════════════════════════════════════════════════════ */

const IMG_SRC_RE = new RegExp(escapeRegExp(SOURCE_REF) + '\\s*([^\\r\\n]+)', 'g')

/** @ 提及 token（@path/file.png 或 @"dir/a b.png"）；仅取图片后缀。 */
const AT_IMG_RE = /@("[^"\n]+"|[^\s"@]+)/g

interface ParsedFile {
    name: string
    path: string
    sourcePath: string
    image: boolean
}

/** 发送的追加型 user/message 是否含文件（「文件：」引用或 @ 图片提及）。 */
export function hasFileCard(content: any): boolean {
    const text = textOf(content)
    if (text.indexOf(SOURCE_REF) >= 0) return true
    AT_IMG_RE.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = AT_IMG_RE.exec(text)) !== null) {
        const token = String(m[1] || '')
        const path = token.startsWith('"') && token.endsWith('"') ? token.slice(1, -1) : token
        if (isImagePath(path)) return true
    }
    return false
}

/** 从消息正文提取展示用文件清单（「文件：」引用 + @ 图片提及；重复去重）。 */
export function extractFilesAll(content: any): ParsedFile[] {
    const files: ParsedFile[] = []
    const text = textOf(content)
    const seen = new Set<string>()
    IMG_SRC_RE.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = IMG_SRC_RE.exec(text)) !== null) {
        const path = String(m[1] || '').trim()
        if (path === '' || seen.has(path)) continue
        seen.add(path)
        files.push({ name: basenameOf(path) || '文件', path, sourcePath: path, image: isImagePath(path) })
    }
    AT_IMG_RE.lastIndex = 0
    while ((m = AT_IMG_RE.exec(text)) !== null) {
        const token = String(m[1] || '').trim()
        const path = token.startsWith('"') && token.endsWith('"') ? token.slice(1, -1) : token
        if (path === '' || seen.has(path) || !isImagePath(path)) continue
        seen.add(path)
        files.push({ name: basenameOf(path) || '文件', path, sourcePath: path, image: true })
    }
    return files
}

/** 图片预览 URL（宿主按会话 cwd 解析，支持相对路径）。 */
function mediaUrl(sessionId: string, path: string): string {
    return '/api/omnifile/media?sessionId=' + encodeURIComponent(String(sessionId || '')) + '&path=' + encodeURIComponent(String(path))
}
/** 伪造 chatNode 节点构造（与官方 chatNode 同形）。 */
export function chatNode(context: any, anchorSeq: number, data: any): any {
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
export function isAppendSurfaceEvent(event: any): boolean {
    return SURFACE_EVENT_TYPES.has(event.type) && event.surfaceOp === 'append'
}

/** 聊天文件卡片的事件定义（match → start → buildViewNode）。 */
export function omnifileChatDefinition(): any {
    return {
        kind: 'omnifile-files',
        target: 'chat',
        match: (event: any) => {
            if (event.type !== 'user/message') return null
            if (!isAppendSurfaceEvent(event)) return null
            if (!hasFileCard(event.data.content)) return null
            return { id: String(event.data.id), role: 'start' }
        },
        start: (_context: any, match: any) => {
            const files = extractFilesAll(match.event.data.content)
            if (files.length === 0) return null
            return {
                kind: 'omnifile-files',
                files,
                messageId: match.event.data.id,
                seq: match.event.seq,
                time: match.event.time,
            }
        },
        update: (context: any) => context.state,
        buildViewNode: (context: any) => {
            if (context.state === undefined || context.state === null) return null
            let anchorBase = context.state.seq
            const location = (context.start && context.start.location)
                || (context.matches && context.matches[0] && context.matches[0].location)
            if (location && (location.kind === 'turn' || location.kind === 'step')
                && location.turn && typeof location.turn.start?.seq === 'number') {
                anchorBase = Math.min(anchorBase, location.turn.start.seq)
            }
            return chatNode(context, anchorBase - 0.5, context.state)
        },
    }
}

/* ═══════════════════════════════════════════════════════════════════
 * 卡片组件
 * ═══════════════════════════════════════════════════════════════════ */

/** 图片大图预览（点击遮罩关闭；「本地打开」用系统程序查看原文件）。 */
export function OmnifileImageLightbox(props: any): any {
    const file = props.file
    const src = mediaUrl(props.sessionId, file.sourcePath || file.path)
    return React.createElement('div', {
        className: 'omnifile-lightbox',
        onClick: (e: any) => { if (e.target === e.currentTarget) props.onClose() },
    },
        React.createElement('div', { className: 'omnifile-lightbox-inner' },
            React.createElement('div', { className: 'omnifile-lightbox-head' },
                React.createElement('span', { className: 'omnifile-lightbox-name' }, file.name || ''),
                React.createElement('div', { className: 'omnifile-lightbox-actions' },
                    React.createElement('button', { type: 'button', className: 'omnifile-lightbox-openbtn', title: LBL_OPEN_SOURCE, onClick: () => { if (typeof props.openPath === 'function') props.openPath(file.sourcePath || file.path) } }, '本地打开'),
                    React.createElement('button', { type: 'button', className: 'omnifile-lightbox-close', 'aria-label': '关闭预览', onClick: () => props.onClose() }, '×'),
                ),
            ),
            React.createElement('div', { className: 'omnifile-lightbox-body' },
                React.createElement('img', { className: 'omnifile-lightbox-img', src, alt: file.name }),
            ),
        ),
    )
}
/** 聊天文件卡片：一行一个文件——图片显示原图缩略图（点击预览），其他为文件行（点击本地打开）。 */
export function OmnifileFilesCard(props: any): any {
    const node = props.node
    const sessionId = props.sessionId
    const files = ((node && node.data && node.data.files) || []).filter((f: any) =>
        f && f.path !== undefined && f.path !== null && f.path !== '')
    if (files.length === 0) return null
    const [lightbox, setLightbox] = React.useState(-1)
    const openPath = (path: string) => { if (typeof props.openPath === 'function') props.openPath(path) }
    const group = React.createElement('div', { className: 'omnifile-chat-group' },
        files.map((file: any, index: number) =>
            React.createElement('div', { key: file.path, className: 'omnifile-chat-files' },
                file.image
                    ? React.createElement('button', {
                        type: 'button',
                        className: 'omnifile-chat-image',
                        title: (file.sourcePath || file.path) + '（点击预览）',
                        onClick: () => setLightbox(index),
                    },
                        React.createElement('img', {
                            className: 'omnifile-chat-image-thumb',
                            src: mediaUrl(sessionId, file.sourcePath || file.path),
                            alt: file.name,
                            loading: 'lazy',
                        }),
                        React.createElement('span', { className: 'omnifile-chat-image-name' }, file.name),
                    )
                    : React.createElement('button', {
                        type: 'button',
                        className: 'omnifile-chat-card',
                        title: (file.sourcePath || file.path) + '（' + LBL_OPEN_SOURCE + '）',
                        onClick: () => openPath(file.sourcePath || file.path),
                    },
                        React.createElement('span', { className: 'omnifile-chip-icon' }, iconFor('other', file.name)),
                        React.createElement('span', { className: 'omnifile-chat-name' }, file.name),
                    ),
            ),
        ),
    )
    const preview = lightbox >= 0 && files[lightbox] !== undefined
        ? React.createElement(OmnifileImageLightbox, { file: files[lightbox], sessionId, onClose: () => setLightbox(-1), openPath })
        : null
    return React.createElement(React.Fragment, null, group, preview)
}

/** 用户气泡里「文件：」引用段与 @ 图片提及隐藏（保留在 content 供模型处理，视觉由卡片/预览展示）。 */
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
    const collectRanges = (text: string): Array<{ start: number; end: number }> => {
        const ranges: Array<{ start: number; end: number }> = []
        const srcRe = new RegExp('(\\r?\\n)?' + escapeRegExp(SOURCE_REF) + '\\s*[^\\r\\n]+(\\r?\\n)?', 'g')
        let m: RegExpExecArray | null
        while ((m = srcRe.exec(text)) !== null) ranges.push({ start: m.index, end: m.index + m[0].length })
        AT_IMG_RE.lastIndex = 0
        while ((m = AT_IMG_RE.exec(text)) !== null) {
            const token = String(m[1] || '')
            const path = token.startsWith('"') && token.endsWith('"') ? token.slice(1, -1) : token
            if (isImagePath(path)) ranges.push({ start: m.index, end: m.index + m[0].length })
        }
        return ranges
    }
    const hideIn = (textNode: any): void => {
        if (textNode.parentNode === null || insideHidden(textNode)) return
        const text = String(textNode.nodeValue || '')
        if (text.indexOf(SOURCE_REF) < 0 && text.indexOf('@') < 0) return
        const ranges = collectRanges(text)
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
        if (root === null || root === undefined || root.nodeType !== 1 || insideHidden(root)) return
        if (root.textContent === undefined || (root.textContent.indexOf(SOURCE_REF) < 0 && root.textContent.indexOf('@') < 0)) return
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null)
        const hits: any[] = []
        for (let n = walker.nextNode(); n !== null; n = walker.nextNode()) {
            if (n.nodeValue && (n.nodeValue.indexOf(SOURCE_REF) >= 0 || n.nodeValue.indexOf('@') >= 0)) hits.push(n)
        }
        for (const node of hits) hideIn(node)
    }
    const observer = new MutationObserver((mutations: any[]) => {
        for (const mutation of mutations) {
            for (const added of mutation.addedNodes) {
                if (added.nodeType === 3) {
                    if (added.nodeValue && (added.nodeValue.indexOf(SOURCE_REF) >= 0 || added.nodeValue.indexOf('@') >= 0)) hideIn(added)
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
            }),
        }, OmnifileFilesCard)
    })

    const events = ctx && ctx.uiConversation && ctx.uiConversation.events
    if (events && typeof events.register === 'function') {
        try {
            events.register(omnifileChatDefinition())
        } catch (error) {
            logger.warn('uiConversation.events.register 失败：' + String((error as any)?.message || error).slice(0, 200))
        }
    } else {
        logger.warn('uiConversation.events 不可用，文件卡片无法注册')
    }
}