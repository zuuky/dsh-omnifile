/**
 * dsh-omnifile — 文件适配插件（客户端组合根）。
 *
 * 组装：文件接入（上传/dock/拖拽/码编）+ 聊天文件卡片 + 设置小节。样式统一注入。
 * 由 Vite 构建为 lib/client.js（DSH ModuleLoader 单文件 bundle）；core 双端共用元素内联。
 */
import { SOURCE } from '../core/index.js'
import { installStyles } from './styles.js'
import { installIntake } from './intake.js'
import { installChatCard } from './card.js'
import { installSettings } from './settings.js'
import { OmnifileController } from './controller.js'
import { logger } from '../core/client/logger.js'

/** 把双端共用的核心元素（常量/标记/工具）作为 `common` 命名空间对外导出，
 *  供测试与需要复用 marker/常量定义的调用方使用（与 lib/common.js 同源）。 */
export * as common from '../core/index.js'

export function apply(ctx: any): void {
    logger.debug('client apply: install omnifile features')
    const controller = new OmnifileController(ctx)
    ctx.effect(() => installStyles(), 'dsh-omnifile: styles')
    installIntake(ctx, controller)
    installChatCard(ctx, controller)
    installSettings(ctx)
}

export const inject = ['slots', 'sessions', 'conversation', 'uiConversation', 'inputTriggers', 'remote', 'remote.fileReferences', 'configForms']

export { SOURCE, OmnifileController }
