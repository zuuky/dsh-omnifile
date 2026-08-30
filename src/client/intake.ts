/**
 * 客户端文件接入：上传按钮 + 输入区 dock（文件 chip + 进度）+ 全局拖拽/粘贴捕获
 * + 本插件引用 chip 的 inputTriggers codec（提交期被官方 await）。
 */
import * as React from 'react'
import { SOURCE } from '../core/index.js'
import { useStore, iconFor, collectFiles, humanBytes } from '../core/client/util.js'
import { logger } from '../core/client/logger.js'
import { OmnifileController } from './controller.js'

const LBL_ADD_FILES = '添加本地文件（可多选，支持拖拽/粘贴）'
const LBL_OPEN = '（点击用本地软件打开预览）'

/** 输入区 dock：文件 chip（图标+文件名+状态+×）+ 发送等待进度行。 */
function OmnifileDock(props: any): any {
    const controller = props.controller as OmnifileController
    useStore(controller)
    const occurrences = ((props.input && props.input.occurrences) || []).filter((o: any) => o && o.source === SOURCE)
    const sessionId = props.sessionId
    const queued = typeof sessionId === 'string' && controller._waitingSend.has(sessionId)
    const sendingIntent = typeof sessionId === 'string' && controller._sendSignal.has(sessionId)
    /* 提交后（官方 commit-draft 清空草稿/chip）输入区没有了 chip，但发送意图仍在：dock 必须继续
     * 常驻显示「正在解析…自动发送 + 取消」，否则用户会误以为发送被重置。 */
    if (occurrences.length === 0 && !sendingIntent && !queued) return null
    const pendingRefs = typeof sessionId === 'string' ? controller.pendingRefs(sessionId) : []
    const sessionRecords = typeof sessionId === 'string'
        ? Array.from(controller.records.values()).filter((r) => r.sessionId === sessionId)
        : []
    const batchTotal = sessionRecords.length
    const batchDone = sessionRecords.filter((r) => r.status === 'done' || r.status === 'error').length
    const sendWaitRow = (queued && batchTotal > 0)
        ? React.createElement('div', { className: 'omnifile-sendwait' },
            React.createElement('span', { className: 'omnifile-sendwait-icon', 'aria-hidden': 'true' }, '⏳'),
            React.createElement('span', { className: 'omnifile-sendwait-text' },
                '正在解析文件 ' + batchDone + '/' + batchTotal + '（解析完成后自动发送；再按回车/发送或点右侧按钮取消）'),
            React.createElement('button', {
                type: 'button',
                className: 'omnifile-sendwait-cancel',
                'aria-label': '取消等待中的自动发送',
                title: '取消等待中的自动发送',
                onClick: (ev: any) => {
                    ev.stopPropagation()
                    controller.cancelWaitingSend(sessionId)
                },
            }, '取消发送'),
        )
        : null
    const parsingNow = pendingRefs.length
    const lockHintRow = (parsingNow > 0 && !queued)
        ? React.createElement('div', { className: 'omnifile-lockhint', role: 'status' },
            '🔒 文件解析中：按回车/发送将排队，解析完成后自动发送（排队后输入框锁定、草稿保留；可点文件 × 移除以提前解锁）')
        : null
    const locked = !!(props.input && props.input.phase !== 'plain')
    return React.createElement('div', { className: 'omnifile-dock', role: 'status', 'aria-label': '已附加文件' },
        lockHintRow,
        occurrences.map((occurrence: any) => {
            const record = controller.records.get(occurrence.ref)
            if (record === undefined) return null
            const detail = record.awaitingSend ? '等待解析完成后发送...'
                : record.status === 'processing' ? (record.progressDetail || '解析中...')
                    : record.status === 'done' ? '已就绪'
                        : record.status === 'error' ? (record.error || '失败')
                            : humanBytes(record.size)
            return React.createElement('div', {
                    key: occurrence.occurrenceId,
                    className: 'omnifile-chip',
                    'data-status': record.status,
                    'data-clickable': locked ? 'false' : 'true',
                    title: (record.error || record.path || '') + LBL_OPEN,
                    onClick: (ev: any) => {
                        if (locked) return
                        ev.stopPropagation()
                        if (typeof props.openPath === 'function' && record.path) props.openPath(record.path)
                    },
                },
                React.createElement('span', { className: 'omnifile-chip-icon' }, iconFor(record.kind, record.name)),
                React.createElement('span', { className: 'omnifile-chip-name' }, record.name),
                React.createElement('span', { className: 'omnifile-chip-detail' }, detail),
                React.createElement('button', {
                    type: 'button',
                    className: 'omnifile-chip-remove',
                    'aria-label': '移除 ' + record.name,
                    disabled: locked,
                    onClick: (ev: any) => { ev.stopPropagation(); props.remove(occurrence) },
                }, '×'),
            )
        }),
        sendWaitRow,
    )
}

/** 输入区左侧「上传」按钮（隐藏 input[type=file] 触发多选）。 */
function UploadButton(props: any): any {
    const inputRef = React.useRef<any>(null)
    const controller = props.controller
    return React.createElement('button', {
            type: 'button',
            className: 'omnifile-upload-btn',
            'aria-label': LBL_ADD_FILES,
            title: LBL_ADD_FILES,
            onClick: () => { if (inputRef.current) inputRef.current.click() },
        },
        React.createElement('input', {
            ref: inputRef,
            type: 'file',
            multiple: true,
            style: { display: 'none' },
            onChange: (e: any) => {
                const files = Array.from(e.target.files || [])
                if (files.length > 0 && props.sessionId) controller.addFiles(props.sessionId, files)
                e.target.value = ''
            },
        }),
        React.createElement('svg', {
                width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none',
                stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round',
                style: { flex: 'none', display: 'block' },
            },
            React.createElement('path', { d: 'M8 10V3' }),
            React.createElement('path', { d: 'M4.5 6L8 2.5L11.5 6' }),
            React.createElement('path', { d: 'M3 11.5v1.5h10v-1.5' }),
        ),
    )
}

/** 全局拖拽/粘贴文件捕获。 */
function installPasteAndDrag(ctx: any, controller: OmnifileController): void {
    const hasFiles = (e: any) => e.dataTransfer && Array.from(e.dataTransfer.types || []).indexOf('Files') >= 0
    let overlay: any = null
    let overlayDepth = 0
    const showOverlay = () => {
        overlayDepth += 1
        if (overlay === null && typeof document !== 'undefined') {
            overlay = document.createElement('div')
            overlay.className = 'omnifile-overlay'
            const box = document.createElement('div')
            box.className = 'omnifile-overlay-box'
            box.textContent = '松开鼠标把文件添加进对话'
            overlay.appendChild(box)
            (document.body || document.documentElement).appendChild(overlay)
        }
    }
    const hideOverlay = () => {
        overlayDepth = Math.max(0, overlayDepth - 1)
        if (overlayDepth === 0 && overlay !== null) {
            overlay.remove()
            overlay = null
        }
    }
    const onDragEnter = (e: any) => { if (!hasFiles(e)) return; e.preventDefault(); e.stopPropagation(); showOverlay() }
    const onDragOver = (e: any) => { if (!hasFiles(e)) return; e.preventDefault(); e.stopPropagation() }
    const onDragLeave = (e: any) => { if (!hasFiles(e)) return; hideOverlay() }
    const onDrop = (e: any) => {
        if (!hasFiles(e)) return
        e.preventDefault(); e.stopPropagation(); hideOverlay()
        const files = collectFiles(e.dataTransfer)
        if (files.length === 0) return
        const sessionId = controller.currentSessionId()
        if (sessionId === undefined) return
        controller.addFiles(sessionId, files)
    }
    const onPaste = (e: any) => {
        const files = collectFiles(e.clipboardData)
        if (files.length === 0) return
        const target: any = e.target
        if (!(target && target.tagName === 'TEXTAREA') || !(target.closest && target.closest('[data-composer-card]'))) return
        e.preventDefault(); e.stopPropagation()
        if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation()
        const sessionId = controller.currentSessionId()
        if (sessionId === undefined) return
        controller.addFiles(sessionId, files)
    }
    ctx.effect(() => {
        document.addEventListener('dragenter', onDragEnter, true)
        document.addEventListener('dragover', onDragOver, true)
        document.addEventListener('dragleave', onDragLeave, true)
        document.addEventListener('drop', onDrop, true)
        document.addEventListener('paste', onPaste, true)
        return () => {
            document.removeEventListener('dragenter', onDragEnter, true)
            document.removeEventListener('dragover', onDragOver, true)
            document.removeEventListener('dragleave', onDragLeave, true)
            document.removeEventListener('drop', onDrop, true)
            document.removeEventListener('paste', onPaste, true)
            if (overlay !== null) { overlay.remove(); overlay = null }
        }
    }, 'dsh-omnifile: paste & drop capture')
}

/** 方案 C（排队）：解析未完成时触发发送 = 排队（锁输入、保留草稿+chip，解析完自动发送）：
 *  1) Enter 在 composer textarea 上被拦截（capture preventDefault）→ 未排队则 enterWaitingSend，
 *     已排队则 cancelWaitingSend；
 *  2) 发送按钮：未排队且解析中 → 可用（点击 = 排队，capture click 拦截官方提交）；排队中 → 禁用。 */
function installSendLock(ctx: any, controller: OmnifileController): () => void {
    if (typeof document === 'undefined') return () => {}
    let disposed = false

    /* 1) Enter 拦截：解析中按 Enter = 排队/取消 */
    const onKeyDown = (e: any) => {
        if (disposed) return
        if (e.key !== 'Enter' || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) return
        const target: any = e.target
        if (!(target && target.tagName === 'TEXTAREA')) return
        if (!(target.closest && target.closest('[data-composer-card]'))) return
        if (e.isComposing === true || e.keyCode === 229) return
        const sessionId = controller.currentSessionId()
        if (sessionId === undefined || !controller.hasPendingFiles(sessionId)) return
        e.preventDefault()
        e.stopPropagation()
        if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation()
        try {
            if (controller._waitingSend.has(sessionId)) controller.cancelWaitingSend(sessionId)
            else controller.enterWaitingSend(sessionId)
        } catch { /* ignore */ }
    }

    /* 2) 发送按钮：排队中禁用；解析中未排队可点（capture click 转排队，拦官方提交） */
    const SEND_HINT = /发送|send/i
    const applySendButtons = () => {
        if (disposed || typeof document === 'undefined') return
        let sessionId: string | undefined
        try { sessionId = controller.currentSessionId() } catch { /* ignore */ }
        const pending = sessionId !== undefined && controller.hasPendingFiles(sessionId)
        const queued = sessionId !== undefined && controller._waitingSend.has(sessionId)
        const cards = Array.from(document.querySelectorAll('[data-composer-card]'))
        for (const card of cards) {
            const buttons = Array.from(card.querySelectorAll('button'))
            for (const btn of buttons) {
                const aria = String((btn as any).getAttribute?.('aria-label') || '')
                const title = String((btn as any).getAttribute?.('title') || '')
                const textContent = String((btn as any).textContent || '')
                if (!SEND_HINT.test(aria + ' ' + title + ' ' + textContent)) continue
                /* capture click：解析中点击发送 = 排队（拦截官方提交），排队中再点 = 取消 */
                if (!(btn as any).__omnifileSendLocked) {
                    ;(btn as any).__omnifileSendLocked = true
                    btn.addEventListener('click', (ev: any) => {
                        if (disposed) return
                        const sid = controller.currentSessionId()
                        if (sid === undefined || !controller.hasPendingFiles(sid)) return
                        ev.preventDefault()
                        ev.stopPropagation()
                        if (controller._waitingSend.has(sid)) controller.cancelWaitingSend(sid)
                        else controller.enterWaitingSend(sid)
                    }, true)
                }
                if (queued && !(btn as any).disabled) {
                    ;(btn as any).disabled = true
                    ;(btn as any).setAttribute('data-omnifile-send-locked', '1')
                } else if (!queued && (btn as any).getAttribute?.('data-omnifile-send-locked')) {
                    ;(btn as any).disabled = false
                    ;(btn as any).removeAttribute('data-omnifile-send-locked')
                }
            }
        }
        /* 排队中且锁定期，甚至可把提示写到按钮旁？——交由 dock 提示。 */
        void pending
    }
    const observer = typeof MutationObserver === 'function'
        ? new MutationObserver(() => { applySendButtons() })
        : undefined

    document.addEventListener('keydown', onKeyDown, true)
    if (observer !== undefined) {
        observer.observe(document.documentElement, { childList: true, subtree: true })
    }
    applySendButtons()
    const tick = setInterval(applySendButtons, 800)

    return () => {
        disposed = true
        document.removeEventListener('keydown', onKeyDown, true)
        if (observer !== undefined) observer.disconnect()
        clearInterval(tick)
        applySendButtons()
    }
}

/** 给本插件上传 chip（source 文件）注册 inputTriggers codec：提交期官方 sinkSerialized
 *  对每个 occurrence await inputTriggers.serializeReference(source, ref, signal) →
 *  调 codec.serialize（→ controller.serialize），返回 marker 文本并等待解析完成。 */
function registerFileCodec(ctx: any, controller: OmnifileController): void {
    const triggers = ctx.get('inputTriggers')
    if (triggers === undefined || typeof triggers.registerSource !== 'function') {
        logger.debug('inputTriggers 服务不可用，上传文件 chip 无法序列化')
        return
    }
    ctx.effect(() => {
        return triggers.registerSource({
            trigger: '#',
            name: SOURCE,
            order: 1000,
            candidates: () => Promise.resolve([]),
            codec: {
                clipboardText: (ref: string) => {
                    const record = controller.records.get(ref)
                    return record ? '[文件: ' + record.name + ']' : '[文件]'
                },
                serialize: (ref: string, signal?: AbortSignal) => {
                    controller.report('info', 'codec-serialize-called', { ref })
                    return controller.serialize(ref, signal)
                },
            },
        })
    }, 'dsh-omnifile: file reference codec')
}

/** 安装文件接入能力（样式/码编/拖拽/槽位）。 */
export function installIntake(ctx: any, controller: OmnifileController): void {
    registerFileCodec(ctx, controller)
    installPasteAndDrag(ctx, controller)
    ctx.effect(() => installSendLock(ctx, controller), 'dsh-omnifile: send lock')

    ctx.slots.inject('conversation.input.dock', function () {
        return ctx.slots.register({
            name: 'conversation.input.dock',
            id: 'omnifile',
            order: 5,
            inject: (sessionId: string) => ({
                controller,
                sessionId: String(sessionId),
                remove: (occurrence: any) => controller.remove(String(sessionId), occurrence),
                openPath: (path: string) => controller.openPath(String(sessionId), path),
            }),
        }, OmnifileDock)
    })

    ctx.slots.inject('conversation.input.left', function () {
        return ctx.slots.register({
            name: 'conversation.input.left',
            id: 'omnifile',
            order: 10,
            inject: (sessionId: string) => ({ controller, sessionId: String(sessionId) }),
        }, UploadButton)
    })
}
