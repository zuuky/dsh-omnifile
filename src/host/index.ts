/**
 * dsh-omnifile — 文件适配插件（宿主端组合根）。
 *
 * 职责：注册设置命名空间（settings）+ 装配统一 /api/omnifile/* 路由。
 * 不再注册任何模型工具（官方 read/read_image 已覆盖模型侧读文件）；不复用旧 feature 结构。
 */
import {NAMESPACE} from '../core/index.js'
import {Config, syncRunLimits} from '../core/host/config.js'
import {bindHostLogger, getLogLevel, LOG_PREFIX, logger, syncLogLevel, unbindHostLogger} from '../core/host/logger.js'
import {registerRoutes} from '../core/host/routes.js'
import {registerOmnifileTool} from '../core/host/tools.js'

export const name = 'dsh-omnifile'
/* sessions 必须注入：/save、/process、/parsed、/open 的 handler 经 sessionCwd 访问
 * ctx.sessions.get(sessionId).header.cwd（cordis 属性访问必须显式 inject，否则抛
 * `cannot get property "sessions" without inject` → 保存/解析全部失败）。 */
export const inject = ['webServer', 'settings', 'credentials', 'llm', 'sessions', 'tools']
export { Config }

function loadConfig(ctx: any): Record<string, any> {
    let stored: any
    try {
        stored = ctx.settings ? ctx.settings.get(NAMESPACE) : undefined
    } catch {
        stored = undefined
    }
    return stored !== undefined && stored !== null && typeof stored === 'object' ? stored : {}
}

export function apply(ctx: any, config: Record<string, any> = {}): () => void {
    const forced = { ...config }
    if (typeof ctx.settings?.register === 'function') {
        ctx.settings.register(NAMESPACE, Config, { base: forced, applies: 'live' })
    }
    const getConfig = (): Record<string, any> => {
        const stored = loadConfig(ctx)
        const effective = Object.keys(stored).length > 0 ? { ...forced, ...stored } : forced
        try { syncLogLevel(effective) } catch { /* 忽略 */ }
        return effective
    }
    syncRunLimits(getConfig())
    bindHostLogger(ctx)
    logger.info('host loaded: namespace=' + NAMESPACE + ' logLevel=' + (getLogLevel() || 'warn'))

    registerRoutes(ctx, getConfig)
    registerOmnifileTool(ctx, getConfig)
    logger.debug('host apply complete')

    return () => {
        unbindHostLogger()
        logger.debug('host disposed')
    }
}

export { LOG_PREFIX }
