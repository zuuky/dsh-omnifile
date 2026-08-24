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
export declare const LOG_PREFIX = "[dsh-omnifile]";
export declare const LOG_LEVELS: readonly ['debug', 'info', 'warn', 'error'];
export type LogLevel = (typeof LOG_LEVELS)[number];
/** 绑定/解绑宿主 Cordis logger（每次 apply() 绑定，dispose 时解绑）。 */
declare function bindHostLogger(ctx: any): void;
declare function unbindHostLogger(): void;
/** 设置当前生效级别。 */
declare function setLogLevel(level: unknown): void;
/** 读取当前生效级别。 */
declare function getLogLevel(): LogLevel;
/** 该级别是否应输出（按 rank 比较）。 */
declare function isLevelEnabled(level: LogLevel): boolean;
export declare const logger: {
    debug(...args: unknown[]): void;
    info(...args: unknown[]): void;
    warn(...args: unknown[]): void;
    error(...args: unknown[]): void;
};
/** 兼容旧调用点（debugLog 仅 debug 级别可见）。 */
export declare function debugLog(...args: unknown[]): void;
/**
 * 按配置/环境同步日志级别（live）：apply() 每次 getConfig() 时调用，
 * 使设置变更即刻生效；环境变量优先级最高（Linux 无 GUI 排障用）。
 */
declare function syncLogLevel(cfg: Record<string, any>): void;
export { setLogLevel, getLogLevel, isLevelEnabled, syncLogLevel, bindHostLogger, unbindHostLogger };
