/**
 * 客户端文件接入：上传按钮 + 输入区 dock（文件 chip）+ 全局拖拽/粘贴捕获
 * + 本插件引用 chip 的 inputTriggers codec（提交期被官方 await）。
 */
import * as React from 'react'
import { SOURCE } from '../core/index.js'
import { basenameOf, collectFiles, iconFor, isImagePath, useStore } from '../core/client/util.js'
import { logger } from '../core/client/logger.js'
import { OmnifileController } from './controller.js'

const LBL_ADD_FILES = '添加本地文件（可多选，支持拖拽/粘贴）'
const LBL_OPEN = '（本地预览）'

/** 输入区 dock：文件 chip（图标+文件名+状态+×）。不提前解析、不锁定发送。 */
function OmnifileDock(props: any): any {
    const controller = props.controller as OmnifileController
    useStore(controller)
    const occurrences = ((props.input && props.input.occurrences) || []).filter((o: any) => o && o.source === SOURCE)
    if (occurrences.length === 0) return null
    const locked = !!(props.input && props.input.phase !== 'plain')
    return React.createElement('div', { className: 'omnifile-dock', role: 'status', 'aria-label': '已附加文件' },
        occurrences.map((occurrence: any) => {
            const record = controller.records.get(occurrence.ref)
            if (record === undefined) return null
            const preview = record.kind === 'image' ? controller.mediaUrlOf(record, props.sessionId) : undefined
            /* 图片 chip：缩略图预览；其他文件：图标+文件名。 */
            return React.createElement('div', {
                    key: occurrence.occurrenceId,
                    className: record.kind === 'image' ? 'omnifile-chip omnifile-chip-image' : 'omnifile-chip',
                    'data-status': record.status,
                    'data-clickable': locked ? 'false' : 'true',
                    title: (record.error || record.path || '') + LBL_OPEN,
                    onClick: (ev: any) => {
                        if (locked) return
                        ev.stopPropagation()
                        if (typeof props.openPath === 'function' && record.path) props.openPath(record.path)
                    },
                },
                preview !== undefined
                    ? React.createElement('img', { className: 'omnifile-chip-thumb', src: preview, alt: record.name || '', loading: 'lazy' })
                    : React.createElement('span', { className: 'omnifile-chip-icon' }, iconFor(record.kind, record.name)),
                React.createElement('span', { className: 'omnifile-chip-name' }, record.name),
                React.createElement('button', {
                    type: 'button',
                    className: 'omnifile-chip-remove',
                    'aria-label': '移除 ' + record.name,
                    disabled: locked,
                    onClick: (ev: any) => { ev.stopPropagation(); props.remove(occurrence) },
                }, '×'),
            )
        }),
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
        /* 可编辑目标（输入区/任何编辑器）粘贴文件都接管：阻止 DSH 原生把图片当附件
         * 塞进会话（当前模型非多模态会报“不支持图片”），统一走「上传→chip→文件引用」。 */
        const target: any = e.target
        const editable = target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT'
            || target.isContentEditable === true)
        if (!editable) return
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

/** 注册 @-文件源（trigger '@' + 名称「文件」）：候选列出会话工作区文件，
 *  选中后走与上传一致的「记录 → chip → 序列化为「文件：<路径>」引用」流程；
 *  官方 codec 对每个 occurrence await serializeReference(source, ref) → codec.serialize。 */
function registerFileCodec(ctx: any, controller: OmnifileController): void {
    const triggers = ctx.get('inputTriggers')
    if (triggers === undefined || typeof triggers.registerSource !== 'function') {
        logger.debug('inputTriggers 服务不可用，上传文件 chip 无法序列化')
        return
    }
    ctx.effect(() => {
        return triggers.registerSource({
            trigger: '@',
            name: SOURCE,
            order: -10, /* 排在最前：@ 选中文件默认走本插件同一套「chip + 文件引用」流程 */
            candidates: async (session: any, req: any) => {
                /* 复用 DSH 官方工作区文件索引（remote.fileReferences），只列文件（不递归目录）。 */
                const fileRefs = ctx.remote && ctx.remote.fileReferences
                if (fileRefs === undefined || typeof fileRefs.list !== 'function') return []
                const result = await fileRefs.list(session.sessionId, req.query, req.signal)
                    .then((r: any) => (r && r.ok === true && Array.isArray(r.value) ? r.value : []), () => [])
                if (req.signal !== undefined && req.signal.aborted === true) return []
                return result
                    .filter((c: any) => c && c.kind === 'file' && typeof c.path === 'string')
                    .map((c: any) => {
                        const name = basenameOf(c.path) || '文件'
                        const slash = String(c.path).lastIndexOf('/')
                        const parent = slash < 0 ? '' : String(c.path).slice(0, slash)
                        return {
                            name,
                            ...(parent !== '' ? { description: parent } : {}),
                            icon: isImagePath(c.path) ? 'file-image' : 'file',
                            section: '文件',
                            value: JSON.stringify({ kind: 'file', path: c.path, name, size: Number(c.size) || 0 }),
                        }
                    })
            },
            onPick: (req: any) => {
                let parsed: any
                try { parsed = JSON.parse(String(req.candidate?.value || '')) } catch { parsed = undefined }
                if (parsed === undefined || parsed.kind !== 'file' || typeof parsed.path !== 'string') return undefined
                const ref = controller.addWorkspaceFile(parsed.path, parsed.name || '文件', parsed.size)
                return { insert: { source: SOURCE, ref, label: (parsed.name || '文件').slice(0, 30), appearance: 'file', clipboardText: '[' + SOURCE + ': ' + (parsed.name || '') + ']' } }
            },
            codec: {
                clipboardText: (ref: string) => {
                    const record = controller.records.get(ref)
                    return record ? '[' + SOURCE + ': ' + record.name + ']' : '[' + SOURCE + ']'
                },
                serialize: (ref: string, _signal?: AbortSignal) => controller.serialize(ref),
            },
        })
    }, 'dsh-omnifile: @ file source')
}

/** 安装文件接入能力（样式/码编/拖拽/槽位）。 */
export function installIntake(ctx: any, controller: OmnifileController): void {
    registerFileCodec(ctx, controller)
    installPasteAndDrag(ctx, controller)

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