/**
 * 双端共用日志（宿主/客户端同一实现）。
 * 前缀 LOG_PREFIX + 4 级（debug/info/warn/error）级别开关；宿主可经 bindLogger 镜像到 Cordis logger（持久化到 dsh-*.log）。
 */
export declare const LOG_PREFIX = "[dsh-omnifile]";
export declare const LOG_LEVELS: readonly ['debug', 'info', 'warn', 'error'];
export type LogLevel = (typeof LOG_LEVELS)[number];
/** 绑定/解绑宿主 Cordis logger（apply 时绑定，dispose 时解绑）。 */
export declare function bindLogger(next: unknown): void;
export declare function unbindLogger(): void;
/** 设置当前生效级别。 */
export declare function setLogLevel(level: unknown): void;
/** 读取当前生效级别。 */
export declare function getLogLevel(): LogLevel;
export declare function isLevelEnabled(level: LogLevel): boolean;
export declare const logger: {
    debug(...args: unknown[]): void;
    info(...args: unknown[]): void;
    warn(...args: unknown[]): void;
    error(...args: unknown[]): void;
};
