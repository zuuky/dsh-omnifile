/**
 * 功能块：文件接入（file-intake）客户端常量——UI 文案 / 默认限额。
 */
/* UI 文案（集中收拢，避免改不全）。 */
const LBL_CHIP_OPEN = '（点击预览）'
const LBL_ADD_FILES = '添加本地文件（可多选，支持拖拽/粘贴）'
/* 客户端限额缺省值（启动时由 /api/omnifile/config 覆盖）。 */
const DEFAULT_LIMITS = {
    maxFileBytes: 50 * 1024 * 1024,
    maxBatchFiles: 20,
    progressPollMs: 400,
}

export { LBL_CHIP_OPEN, LBL_ADD_FILES, DEFAULT_LIMITS }
