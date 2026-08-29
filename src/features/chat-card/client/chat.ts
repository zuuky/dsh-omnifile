/**
 * 聊天卡片（conversation chat.node）事件定义：用户消息上方展示已解析文件卡片。
 */
import { FILES_ANCHOR_OFFSET } from './constants.js'
import { chatNode, extractFiles, hasFileCard, markStartedCard } from './parse.js'

/* DSH 0.1.2-alpha.1 起事件带 surfaceOp 字段（追加型 append / 替代型 replacement）。
 * 只有追加型事件是可展示正文的来源（替代型如压缩检查点不应锚定卡片）。
 * 原 dsh-client-runtime 导出的 isAppendSurfaceEvent 已随 0.1.2 拆包，这里内联等价实现
 * （与 dsh-client-ui-chat 客户端内置副本一致）。 */
const SURFACE_EVENT_TYPES = new Set(['user/message', 'assistant/message', 'tool/result'])

function isAppendSurfaceEvent(event: any): boolean {
    return SURFACE_EVENT_TYPES.has(event.type) && event.surfaceOp !== undefined && event.surfaceOp === 'append'
}

function omnifileChatDefinition(): any {
    return {
        kind: 'omnifile-files',
        target: 'chat',
        match: function (event: any) {
            if (event.type !== 'user/message') return null
            if (!isAppendSurfaceEvent(event)) return null
            /* 解析标记（上传/拖拽）+ 官方 @ 文件（@file mention）都锚定卡片。 */
            if (!hasFileCard(event.data.content)) return null
            return { id: String(event.data.id), role: 'start' }
        },
        start: function (context: any, match: any, reader: any) {
            const messageId = String(match.event.data && match.event.data.id || '')
            /* 0.1.2 conversation 引擎要求 start 返回非 undefined 状态（requireState 校验）；
             * 无可建卡片（防重命中/无文件）时返回 null 表示“无状态”，buildViewNode 据此不渲染。 */
            if (messageId !== '' && markStartedCard(messageId)) return null
            const files = extractFiles(match.event.data.content)
            if (files.length === 0) return null
            return {
                kind: 'omnifile-files',
                files: files,
                messageId: match.event.data.id,
                seq: match.event.seq,
                time: match.event.time,
            }
        },
        update: function (context: any) {
            return context.state
        },
        buildViewNode: function (context: any) {
            if (context.state === undefined || context.state === null) return null
            /* 锚点取(用户消息 seq - 0.5)：折叠卡片稳定排在用户消息上方，不再混入 AI 回复。 */
            return chatNode(context, 'omnifile-files', context.state.seq + FILES_ANCHOR_OFFSET, context.state)
        },
    }
}

export { omnifileChatDefinition }
