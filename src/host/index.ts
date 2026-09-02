/**
 * dsh-omnifile — 文件适配插件（宿主端组合根）。
 *
 * 职责：注册设置命名空间（settings）+ 装配最小 /api/omnifile/* 路由 + 注册 dshomnifile 工具。
 */
import { NAMESPACE } from '../core/index.js'
import { Config } from '../core/host/config.js'
import { bindHostLogger, getLogLevel, LOG_PREFIX, logger, syncLogLevel, unbindHostLogger } from '../core/host/logger.js'
import { registerRoutes } from '../core/host/routes.js'
import { registerOmnifileTool } from '../core/host/tools.js'

export const name = 'dsh-omnifile'
/* sessions 必须注入：/save、/open 的 handler 经 sessionCwd 访问 ctx.sessions.get(...).header.cwd
 * （cordis 属性访问必须显式 inject，否则抛 cannot get property "sessions" without inject）。
 * agents 用于 dshomnifile 工具未配置时默认使用当前会话模型。 */
export const inject = ['webServer', 'settings', 'credentials', 'llm', 'sessions', 'agents', 'tools']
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
/* 供测试与外部复用：进程内 PDF 分页渲染与位图检测（pdfjs-dist + @napi-rs/canvas）。 */
export { pdfHasRasterImages, renderPdfPages } from '../core/host/pdfrender.js'
/* 供测试与外部复用：图片读取与转码（BMP/SVG 等 → PNG）。 */
export { prepareImageBytes } from '../core/host/vision.js'