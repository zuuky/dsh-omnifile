/**
 * 双端共用日志（宿主/客户端同一实现）。
 * 前缀 LOG_PREFIX + 4 级（debug/info/warn/error）级别开关；宿主可经 bindLogger 镜像到 Cordis logger（持久化到 dsh-*.log）。
 */
export const LOG_PREFIX = '[dsh-omnifile]'

export const LOG_LEVELS = ['debug', 'info', 'warn', 'error'] as const
export type LogLevel = (typeof LOG_LEVELS)[number]

const LEVEL_RANK: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 }

let currentLevel: LogLevel = 'warn'
let sink: Record<LogLevel, (...a: unknown[]) => void> | undefined

/** 绑定/解绑宿主 Cordis logger（apply 时绑定，dispose 时解绑）。 */
export function bindLogger(next: unknown): void {
    sink = next as Record<LogLevel, (...a: unknown[]) => void>
}

export function unbindLogger(): void {
    sink = undefined
}

function normalizeLevel(level: unknown): LogLevel {
    const s = String(level ?? '').toLowerCase().trim()
    return (LOG_LEVELS as readonly string[]).indexOf(s) >= 0 ? s as LogLevel : 'warn'
}

/** 设置当前生效级别。 */
export function setLogLevel(level: unknown): void {
    currentLevel = normalizeLevel(level)
}

/** 读取当前生效级别。 */
export function getLogLevel(): LogLevel {
    return currentLevel
}

export function isLevelEnabled(level: LogLevel): boolean {
    return LEVEL_RANK[level] >= LEVEL_RANK[currentLevel]
}

function write(level: LogLevel, args: unknown[]): void {
    if (sink !== undefined) {
        try { sink[level](...args) } catch { /* 镜像失败不影响 console 输出 */ }
    }
    if (!isLevelEnabled(level)) return
    console.error(LOG_PREFIX, '[' + level.toUpperCase() + ']', ...args)
}

export const logger = {
    debug(...args: unknown[]) { write('debug', args) },
    info(...args: unknown[]) { write('info', args) },
    warn(...args: unknown[]) { write('warn', args) },
    error(...args: unknown[]) { write('error', args) },
}
