/**
 * 日志：统一前缀 + 4 级（debug/info/warn/error）级别开关。
 *
 * 级别可在「设置 → DshOmniFile → 日志级别」配置（Config.logLevel），live 生效；
 * 也可用环境变量覆盖（供 Linux 等无 GUI 排障场景直接开日志，不依赖设置能否保存）：
 *   DSH_OMNIFILE_LOG_LEVEL=debug|info|warn|error
 *   （旧开关 DSH_OMNIFILE_DEBUG=1 兼容映射为 debug）
 *
 * 默认 warn：无配置时不刷屏（与旧 debugLog 仅 env 输出的行为一致）。
 * 所有 console / logger 输出统一前缀 LOG_PREFIX + 级别标签，便于 grep 定位。
 */

export const LOG_PREFIX = '[dsh-omnifile]'

export const LOG_LEVELS = ['debug', 'info', 'warn', 'error'] as const
export type LogLevel = (typeof LOG_LEVELS)[number]

const LEVEL_RANK: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 }

/** 当前生效级别（可被 env 与配置覆盖）。 */
let currentLevel: LogLevel = 'warn'

/** DSH 宿主 Cordis logger（apply() 时绑定）：存在时把每条日志镜像进去，
 *  DSH 的 FileExporter 会把它持久化到 <userData>/logs/dsh-*.log（保证「日志有确定落盘路径」），
 *  同时 console.error 仍照常输出到 stderr / 启动终端。 */
interface SinkLike { debug?(...a: any[]): void; info?(...a: any[]): void; warn?(...a: any[]): void; error?(...a: any[]): void }
let hostSink: SinkLike | undefined = undefined

/** 绑定/解绑宿主 Cordis logger（每次 apply() 绑定，dispose 时解绑）。 */
function bindHostLogger(ctx: any): void {
    hostSink = ctx?.logger ?? undefined
}

function unbindHostLogger(): void {
    hostSink = undefined
}

/** 校验并归一化级别字符串（非法/未识别回退 warn）。 */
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

/** 该级别是否应输出（按 rank 比较）。 */
function isLevelEnabled(level: LogLevel): boolean {
    return LEVEL_RANK[level] >= LEVEL_RANK[currentLevel]
}

function write(level: LogLevel, args: unknown[]): void {
    /* DSH 宿主 logger 镜像：让日志进入 <userData>/logs/dsh-*.log（FileExporter 持久化）。 */
    if (hostSink !== undefined) {
        try {
            const fn = (hostSink as any)[level]
            if (typeof fn === 'function') fn(...args)
        } catch { /* 镜像失败不影响 console 输出 */ }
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

/** 兼容旧调用点（debugLog 仅 debug 级别可见）。 */
export function debugLog(...args: unknown[]): void {
    write('debug', args)
}

/**
 * 按配置/环境同步日志级别（live）：apply() 每次 getConfig() 时调用，
 * 使设置变更即刻生效；环境变量优先级最高（Linux 无 GUI 排障用）。
 */
function syncLogLevel(cfg: Record<string, any>): void {
    const env = process.env.DSH_OMNIFILE_LOG_LEVEL
    if (typeof env === 'string' && env.trim() !== '') {
        setLogLevel(env)
        return
    }
    if (process.env.DSH_OMNIFILE_DEBUG === '1') {
        setLogLevel('debug')
        return
    }
    setLogLevel(cfg?.logLevel)
}

export { setLogLevel, getLogLevel, isLevelEnabled, syncLogLevel, bindHostLogger, unbindHostLogger }
