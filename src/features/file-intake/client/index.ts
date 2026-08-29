/**
 * 功能块：文件接入（file-intake）客户端入口。
 *
 * 装配输入区两个槽位（文件 chip dock + 上传按钮）、全局拖拽/粘贴捕获、
 * 官方 @ 文件 mention 的采纳监听（omnifile 不再注册自己的 @ 源），并注入本功能块样式。
 */
import { installStyles } from '../../../core/client/styles.js'
import { OmnifileController } from './controller.js'
import { installPasteAndDrag } from './dom.js'
import { OmnifileDock, UploadButton } from './components.js'
import { css } from './styles.js'

/** 本功能块样式（由组合根统一注入）。 */
export { css }

function installFileIntake(ctx: any, controller: OmnifileController): void {
    ctx.effect(() => installStyles(css, 'file-intake'), 'dsh-omnifile: file-intake styles')

    /* 全局拖拽/粘贴文件捕获。 */
    installPasteAndDrag(ctx, controller)
    /* 官方 @ 文件 mention 采纳（选中即解析）。 */
    installMentionWatcher(ctx, controller)

    /* 输入区 dock：文件 chip + 发送等待进度行。 */
    ctx.slots.inject('conversation.input.dock', function () {
        return ctx.slots.register({
            name: 'conversation.input.dock',
            id: 'omnifile',
            order: 5,
            inject: function (sessionId: string) {
                return {
                    controller: controller,
                    remove: function (occurrence: any) {
                        controller.remove(String(sessionId), occurrence)
                    },
                    /* 点击 dock 缩略图/文件卡片 → 用系统默认程序预览 */
                    openPath: function (path: string) {
                        controller.openPath(String(sessionId), path)
                    },
                }
            },
        }, OmnifileDock)
    })

    /* 输入区左侧「上传」按钮。 */
    ctx.slots.inject('conversation.input.left', function () {
        return ctx.slots.register({
            name: 'conversation.input.left',
            id: 'omnifile',
            order: 10,
            inject: function (sessionId: string) {
                return { controller: controller, sessionId: String(sessionId) }
            },
        }, UploadButton)
    })
}

/** 官方 @ 文件 mention 采纳：跟随当前会话挂载监听（会话切换时重挂），
 *  选中即后台解析组装 md（保持旧的「选中即解析」体验）。 */
function installMentionWatcher(ctx: any, controller: OmnifileController): void {
    try {
        ctx.inject(['sessions'], function (scope: any) {
            const sessions = scope ? scope.get('sessions') : undefined
            if (sessions === undefined || sessions.list === undefined) return
            let offWatcher: (() => void) | null = null
            const resubscribe = function () {
                try {
                    if (offWatcher !== null) {
                        offWatcher()
                        offWatcher = null
                    }
                    const snapshot = typeof sessions.list.getSnapshot === 'function' ? sessions.list.getSnapshot() : undefined
                    const current = snapshot && snapshot.current !== undefined ? String(snapshot.current) : undefined
                    if (current === undefined || current === '') return
                    offWatcher = controller.watchMentions(current)
                } catch (e) { /* ignore */ }
            }
            resubscribe()
            const offList = typeof sessions.list.subscribe === 'function'
                ? sessions.list.subscribe(resubscribe)
                : function () {}
            const cleanup = function () {
                try { offList() } catch (e) { /* ignore */ }
                if (offWatcher !== null) {
                    try { offWatcher() } catch (e) { /* ignore */ }
                }
            }
            if (scope !== undefined && typeof scope.effect === 'function') {
                try { scope.effect(cleanup, 'dsh-omnifile: mention watcher') } catch (e) { /* ignore */ }
            } else {
                /* 兜底：宿主 ctx 级挂回收。 */
                try { ctx.effect(cleanup, 'dsh-omnifile: mention watcher (fallback)') } catch (e) { /* ignore */ }
            }
        })
    } catch (e) {
        /* 旧宿主无 sessions 注入时静默降级：仅保留上传/解析能力。 */
    }
}

export { installFileIntake }
