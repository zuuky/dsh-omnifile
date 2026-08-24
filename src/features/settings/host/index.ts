/**
 * 功能块：设置（settings）——宿主侧 /api/omnifile/config 路由。
 *
 * 返回当前生效配置与客户端限额（文件大小/图片批量/轮询间隔/@ 列表等），
 * 客户端控制器据此初始化本地限额（配置是 live 生效的，请求时实时读取）。
 * 另提供 /api/omnifile/settings-raw：只读回显宿主持久化里本插件命名空间的原始值，
 * 用于 Linux 等环境排查「设置保存是否真的落盘」（与客户端 scope 看到的 user 对比）。
 */
import { NAMESPACE, messageOf } from '../../../core/index.js'
import { MAX_SAVE_FALLBACK_BYTES } from '../../../core/host/config.js'
import { writeJson } from '../../../core/host/http.js'
import { getLogLevel, logger } from '../../../core/host/logger.js'

/** 注册配置查询路由。getConfig 由组合根注入。 */
export function registerSettings(ctx: any, getConfig: () => Record<string, any>): void {
    const webServer = ctx.get('webServer')
    if (webServer === undefined) return

    /* 返回当前生效配置与客户端限额。 */
    ctx.effect(() => webServer.register({
        kind: 'exact',
        path: '/api/omnifile/config',
        handler: async (req: any, res: any) => {
            try {
                const cfg = getConfig()
                logger.debug('config queried: keys=' + Object.keys(cfg).length)
                return writeJson(res, 200, {
                    ok: true,
                    config: cfg,
                    /* 生效日志级别：host 端经 env(DSH_OMNIFILE_LOG_LEVEL)/设置 sync 后真正生效的值，
                     * 客户端据此同步浏览器 Console 的日志级别（即使设置没保存，env 强制 debug 也能生效）。 */
                    effectiveLogLevel: getLogLevel(),
                    limits: {
                        maxFileBytes: Math.max(1, Number(cfg.maxFileBytes) || MAX_SAVE_FALLBACK_BYTES),
                        /* 新键 maxBatchFiles；旧 maxBatchImages 兼容兜底。 */
                        maxBatchFiles: Math.max(1, Number(cfg.maxBatchFiles) > 0 ? Number(cfg.maxBatchFiles) : (Number(cfg.maxBatchImages) || 20)),
                        progressPollMs: Math.max(50, Number(cfg.progressPollMs) || 400),
                        listMaxFiles: Math.max(1, Number(cfg.listMaxFiles) || 2000),
                        listMaxDepth: Math.max(1, Number(cfg.listMaxDepth) || 12),
                    },
                })
            } catch (error) {
                logger.error('config query failed: ' + messageOf(error))
                return writeJson(res, 500, { ok: false, error: messageOf(error) })
            }
        },
    }), 'dsh-omnifile.config')

    /* 排障端点：宿主持久化里本插件命名空间的原始存储值（未合并 forced 默认）。
     * 用 curl http://127.0.0.1:<port>/api/omnifile/settings-raw 即可在 Linux 上确认保存是否落盘。 */
    ctx.effect(() => webServer.register({
        kind: 'exact',
        path: '/api/omnifile/settings-raw',
        handler: async (req: any, res: any) => {
            try {
                let stored: any
                try {
                    stored = ctx.settings?.get ? ctx.settings.get(NAMESPACE) : undefined
                } catch (e) {
                    stored = { error: messageOf(e) }
                }
                const keys = stored !== undefined && stored !== null && typeof stored === 'object' ? Object.keys(stored) : []
                logger.info('settings-raw queried: ' + keys.length + ' stored keys')
                return writeJson(res, 200, { ok: true, namespace: NAMESPACE, stored, keys })
            } catch (error) {
                logger.error('settings-raw failed: ' + messageOf(error))
                return writeJson(res, 500, { ok: false, error: messageOf(error) })
            }
        },
    }), 'dsh-omnifile.settings-raw')
}
