export { LOG_PREFIX, LOG_LEVELS, logger, setLogLevel, getLogLevel, isLevelEnabled } from '../logger.js';
export type { LogLevel } from '../logger.js';
/** 绑定/解绑宿主 Cordis logger（apply 时绑定，dispose 时解绑）。 */
export declare function bindHostLogger(ctx: any): void;
export declare function unbindHostLogger(): void;
/** 按配置/环境同步日志级别（live）；环境变量优先级最高。 */
export declare function syncLogLevel(cfg: Record<string, any>): void;
