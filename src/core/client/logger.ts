/** 客户端日志：直接复用双端共用 logger（级别由 loadLimits 从宿主 /config 同步）。 */
export { LOG_PREFIX, LOG_LEVELS, logger, setLogLevel, getLogLevel } from '../logger.js'
export type { LogLevel } from '../logger.js'
