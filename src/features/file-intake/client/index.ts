/**
 * 功能块：文件接入（file-intake）客户端入口。
 *
 * 装配输入区两个槽位（文件 chip dock + 上传按钮）、全局拖拽/粘贴捕获、
 * 官方 @ 文件 mention 的采纳监听（omnifile 不再注册自己的 @ 源）、
 * 本插件上传 chip（source '文件'）的输入触发器序列化器，并注入本功能块样式。
 */
import { installStyles } from '../../../core/client/styles.js'
import { OmnifileController, common } from './controller.js'
import { installPasteAndDrag } from './dom.js'
import { OmnifileDock, UploadButton } from './components.js'
import { logger } from '../../../core/client/logger.js'
import { css } from './styles.js'

/** 本功能块样式（由组合根统一注入）。 */
export { css }

/** 给本插件上传 chip（source '文件'）注册序列化 codec：DSH 提交草稿时对每个引用 occurrence
 *  调 inputTriggers.serializeReference(source, ref)，按 name 找到本源并调 codec.serialize。
 *  0.1.2 自带 source 'reference'（官方 @file）序列化为原样 mention；我们的 '文件' 源需要自己的
 *  codec（→ controller.serialize，产出「解析后保存路径：…」标记并等待解析完成）。
 *  trigger 用 '#'（输入机里不会被触发），避免在 @ 菜单里再冒出一个「文件」组。 */
function registerFileCodec(ctx: any, controller: OmnifileController): void {
    const triggers = ctx.get('inputTriggers')
    if (triggers === undefined || typeof triggers.registerSource !== 'function') {
        logger.debug('inputTriggers 服务不可用，上传文件 chip 无法序列化（send 会报 no serializer for reference source）')
        return
    }
    ctx.effect(function () {
        return triggers.registerSource({
            trigger: '#',
            name: common.SOURCE,
            order: 1000,
            candidates: function () {
                return Promise.resolve([])
            },
            codec: {
                clipboardText: function (ref: string) {
                    const record = controller.records.get(ref)
                    return '[文件: ' + (record ? record.name : '附件') + ']'
                },
                serialize: function (ref: string, signal?: AbortSignal) {
                    return controller.serialize(ref, signal)
                },
            },
        })
    }, 'dsh-omnifile: file reference codec')
}

function installFileIntake(ctx: any, controller: OmnifileController): void {
    ctx.effect(() => installStyles(css, 'file-intake'), 'dsh-omnifile: file-intake styles')

    /* 上传 chip 的序列化 codec（DSH 0.1.2 需要，否则 send 报 no serializer for reference source "文件"）。 */
    registerFileCodec(ctx, controller)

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
