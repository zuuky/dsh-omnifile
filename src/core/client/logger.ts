/**
 * 客户端侧日志：与 host logger 同款 API（4 级 debug/info/warn/error）。
 *
 * 级别来源：客户端启动时请求 /api/omnifile/config 读取 cfg.logLevel（见 controller.loadLimits），
 * 通过 setLogLevel 同步；也可直接用 DSH_OMNIFILE_LOG_LEVEL 环境变量（不生效于浏览器）。
 * 默认 warn。所有输出统一前缀 LOG_PREFIX + 级别标签，便于在浏览器 DevTools Console 里 grep。
 */

export const LOG_PREFIX = '[dsh-omnifile]'

export const LOG_LEVELS = ['debug', 'info', 'warn', 'error'] as const
export type LogLevel = (typeof LOG_LEVELS)[number]

const LEVEL_RANK: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 }

/** 当前生效级别。 */
let currentLevel: LogLevel = 'warn'

function normalizeLevel(level: unknown): LogLevel {
    const s = String(level ?? '').toLowerCase().trim()
    return (LOG_LEVELS as readonly string[]).indexOf(s) >= 0 ? s as LogLevel : 'warn'
}

/** 设置当前生效级别。 */
function setLogLevel(level: unknown): void {
    currentLevel = normalizeLevel(level)
}

/** 读取当前生效级别。 */
function getLogLevel(): LogLevel {
    return currentLevel
}

function isLevelEnabled(level: LogLevel): boolean {
    return LEVEL_RANK[level] >= LEVEL_RANK[currentLevel]
}

function write(level: LogLevel, args: unknown[]): void {
    if (!isLevelEnabled(level)) return
    console.error(LOG_PREFIX, '[' + level.toUpperCase() + ']', ...args)
}

export const logger = {
    debug(...args: unknown[]) { write('debug', args) },
    info(...args: unknown[]) { write('info', args) },
    warn(...args: unknown[]) { write('warn', args) },
    error(...args: unknown[]) { write('error', args) },
}

export { setLogLevel, getLogLevel, isLevelEnabled }
