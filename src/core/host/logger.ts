/**
 * 宿主日志：复用双端共用 logger，附加 Cordis logger 绑定与环境变量级别覆盖。
 * 级别可在「设置 → DshOmniFile → 日志级别」配置（live 生效），也可用环境变量覆盖：
 *   DSH_OMNIFILE_LOG_LEVEL=debug|info|warn|error（旧开关 DSH_OMNIFILE_DEBUG=1 兼容映射为 debug）
 */
import { setLogLevel, bindLogger, unbindLogger } from '../logger.js'

export { LOG_PREFIX, LOG_LEVELS, logger, setLogLevel, getLogLevel, isLevelEnabled } from '../logger.js'
export type { LogLevel } from '../logger.js'

/** 绑定/解绑宿主 Cordis logger（apply 时绑定，dispose 时解绑）。 */
export function bindHostLogger(ctx: any): void {
    bindLogger(ctx?.logger)
}

export function unbindHostLogger(): void {
    unbindLogger()
}

/** 按配置/环境同步日志级别（live）；环境变量优先级最高。 */
export function syncLogLevel(cfg: Record<string, any>): void {
    const env = process.env.DSH_OMNIFILE_LOG_LEVEL
    if (typeof env === 'string' && env.trim() !== '') { setLogLevel(env); return }
    if (process.env.DSH_OMNIFILE_DEBUG === '1') { setLogLevel('debug'); return }
    setLogLevel(cfg?.logLevel)
}
