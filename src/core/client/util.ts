/**
 * 客户端通用工具函数。
 */
import * as React from 'react'
import { messageOf } from '../util.js'
import { KIND_DOC, KIND_IMAGE, KIND_MEDIA } from '../index.js'

/** 生成唯一 id（优先 crypto.randomUUID）。 */
function id(): string {
    if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') return globalThis.crypto.randomUUID()
    return 'omnifile-' + Date.now() + '-' + Math.floor(Math.random() * 1e6)
}

/** 订阅 store：封装 useSyncExternalStore；优先 getSnapshot，兼容仅暴露 snapshot() 的旧 store。 */
function useStore(store: any): any {
    const read = typeof store.getSnapshot === 'function'
        ? function () { return store.getSnapshot() }
        : function () { return store.snapshot() }
    return React.useSyncExternalStore(
        function (onStoreChange: () => void) { return store.subscribe(onStoreChange) },
        read,
        read,
    )
}

/** 文件类别 → 图标。 */
function iconFor(kind: string, name: string): string {
    const ext = String(name || '').split('.').pop().toLowerCase()
    if (kind === KIND_IMAGE) return '🖼'
    if (kind === KIND_DOC) {
        if (ext === 'pdf') return '📕'
        if (['doc', 'docx', 'docm', 'rtf', 'odt'].indexOf(ext) >= 0) return '📘'
        if (['xls', 'xlsx', 'xlsm', 'xlsb', 'ods', 'csv'].indexOf(ext) >= 0) return '📗'
        if (['ppt', 'pptx', 'pptm', 'pps', 'ppsx', 'pot', 'ppsm', 'odp'].indexOf(ext) >= 0) return '📙'
        if (ext === 'epub') return '📚'
        return '📄'
    }
    if (kind === KIND_MEDIA) return '🎞'
    return '📝'
}

/** 从拖拽/粘贴事件数据收集文件。 */
function collectFiles(data: any): File[] {
    if (data === null || data === undefined) return []
    const itemFiles = Array.from(data.items || [])
        .filter(function (item: any) {
            return item.kind === 'file'
        })
        .map(function (item: any) {
            return item.getAsFile()
        })
        .filter(function (file: File | null) {
            return file !== null
        })
    return itemFiles.length > 0 ? itemFiles : Array.from(data.files || [])
}

/** 取消息内容块中的纯文本。 */
function textOf(content: any): string {
    if (!Array.isArray(content)) return ''
    return content
        .filter(function (block: any) {
            return block && block.type === 'text'
        })
        .map(function (block: any) {
            return String(block.text || '')
        })
        .join('\n')
}

/** 取路径 basename（兼容 / 与 \）。 */
function basenameOf(path: string): string {
    return String(path || '').split(/[\\/]/).pop() || ''
}

/** 宿主 /api/omnifile/media 图片读取 URL（工作区路径可相对，宿主按会话 cwd 解析）。 */
function mediaUrl(sessionId: string, path: string): string {
    return '/api/omnifile/media?sessionId=' + encodeURIComponent(String(sessionId || '')) + '&path=' + encodeURIComponent(String(path))
}

/** 是否图片路径（按扩展名判断）。 */
function isImagePath(path: string): boolean {
    return /\.(png|jpe?g|gif|webp|bmp|svg|avif|tiff?)$/i.test(String(path || ''))
}

/** RegExp 转义（用于把 common 常量安全拼进正则；避免 $& / 隐患，逐字符处理）。 */
function escapeRegExp(text: string): string {
    const special = '\\^$.*+?()[]{}|'
    const s = String(text || '')
    let out = ''
    for (let i = 0; i < s.length; i++) {
        const c = s.charAt(i)
        if (special.indexOf(c) >= 0) out += '\\'
        out += c
    }
    return out
}

/** 按路径段设置嵌套对象的值（设置页表单用）。 */
function setPath(obj: any, segs: string[], val: any): any {
    let target = obj
    for (let i = 0; i < segs.length - 1; i++) {
        if (typeof target[segs[i]] !== 'object' || target[segs[i]] === null) target[segs[i]] = {}
        target = target[segs[i]]
    }
    target[segs[segs.length - 1]] = val
    return obj
}

export { id, messageOf, useStore, iconFor, collectFiles, textOf, basenameOf, mediaUrl, isImagePath, escapeRegExp, setPath }