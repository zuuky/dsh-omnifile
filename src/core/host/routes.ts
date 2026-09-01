/**
 * /api/omnifile/* 路由：
 *   save    上传文件字节 → <workspace>/uploads/
 *   media   按工作区路径读取图片字节（输入区 chip 缩略图 / 气泡上方图片预览）
 *   open    用本地默认程序打开源文件（📂/预览按钮）
 *   config  当前生效配置 + 客户端限额
 *   models  DSH 已配置的多模态模型目录（设置页下拉，仅多模态）
 */
import fs from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { messageOf } from '../index.js'
import { BASE64_INFLATE, MAX_SAVE_FALLBACK_BYTES } from './config.js'
import { fileKind, mimeFor } from './extensions.js'
import { readJsonBody, writeJson } from './http.js'
import { logger } from './logger.js'
import { sanitizeName, sessionCwd, uploadsDir, workspaceResolve } from './paths.js'
import { enumerateModels } from './models.js'

/** 用系统默认程序在本地打开路径。 */
function openLocally(path: string): Promise<{ ok: boolean; error?: string }> {
    let child: any
    try {
        if (process.platform === 'win32') {
            child = spawn('cmd', ['/c', 'start', '', path], { detached: true, stdio: 'ignore' })
        } else if (process.platform === 'darwin') {
            child = spawn('open', [path], { detached: true, stdio: 'ignore' })
        } else {
            child = spawn('xdg-open', [path], { detached: true, stdio: 'ignore' })
        }
    } catch (error) {
        return Promise.resolve({ ok: false, error: messageOf(error) })
    }
    child?.unref?.()
    return Promise.resolve({ ok: true })
}

/** 单文件上限（MB→字节）：cfg.maxFileBytes 单位 MB（默认 50），输出字节用于比对。 */
function maxFileBytesOf(cfg: Record<string, any>): number {
    const bytes = Math.max(1, Number(cfg.maxFileBytes) || Math.round(MAX_SAVE_FALLBACK_BYTES / (1024 * 1024)))
    return Math.round(bytes * 1024 * 1024)
}

/** 注册 /api/omnifile/* 路由。getConfig 由组合根注入（每次请求读取当前生效配置）。 */
export function registerRoutes(ctx: any, getConfig: () => Record<string, any>): void {
    const webServer = ctx.get('webServer')
    if (webServer === undefined) return

    /* ── 上传落地 ── */
    ctx.effect(() => webServer.register({
        kind: 'exact',
        path: '/api/omnifile/save',
        handler: async (req: any, res: any) => {
            try {
                const cfg = getConfig()
                const maxFileBytes = maxFileBytesOf(cfg)
                const maxBodyBytes = Math.ceil(maxFileBytes * BASE64_INFLATE) + 1024 * 1024
                const body = await readJsonBody(req, maxBodyBytes)
                const sessionId = typeof body.sessionId === 'string' ? body.sessionId : ''
                const name = typeof body.name === 'string' ? body.name : ''
                const base64 = typeof body.base64 === 'string' ? body.base64 : ''
                if (sessionId === '' || name === '' || base64 === '') {
                    return writeJson(res, 400, { ok: false, error: '参数不完整（sessionId/name/base64）' })
                }
                let bytes: Buffer
                try { bytes = Buffer.from(base64, 'base64') } catch {
                    return writeJson(res, 400, { ok: false, error: '文件内容无效' })
                }
                if (bytes.length > maxFileBytes) {
                    return writeJson(res, 400, { ok: false, error: '文件超过大小上限 ' + Math.round(maxFileBytes / 1024 / 1024) + 'MB' })
                }
                const cwd = await sessionCwd(ctx, sessionId)
                const fileName = Date.now() + '-' + sanitizeName(name)
                const dir = uploadsDir(cwd)
                await fs.mkdir(dir, { recursive: true })
                const path = join(dir, fileName)
                await fs.writeFile(path, bytes)
                logger.info('save ok', { name, kind: fileKind(name), path, size: bytes.length })
                return writeJson(res, 200, { ok: true, path, name: fileName, mime: mimeFor(name), size: bytes.length, kind: fileKind(name) })
            } catch (error) {
                logger.error('save failed', { error: messageOf(error) })
                return writeJson(res, 500, { ok: false, error: '保存失败：' + messageOf(error) })
            }
        },
    }), 'dsh-omnifile.save')

/* ── 图片字节读取（输入区 chip 缩略图 / 气泡上方图片预览） ── */
    ctx.effect(() => webServer.register({
        kind: 'exact',
        path: '/api/omnifile/media',
        handler: async (req: any, res: any) => {
            try {
                const url = new URL(String(req?.url ?? '/'), 'http://localhost')
                const sessionId = url.searchParams.get('sessionId') || ''
                const cwd = await sessionCwd(ctx, sessionId)
                const target = workspaceResolve(cwd, url.searchParams.get('path'))
                const mime = mimeFor(target)
                const bytes = await fs.readFile(target)
                res.statusCode = 200
                res.setHeader('content-type', mime)
                res.setHeader('cache-control', 'private, max-age=3600')
                return res.end(bytes)
            } catch (error) {
                return writeJson(res, 404, { ok: false, error: '图片读取失败：' + messageOf(error) })
            }
        },
    }), 'dsh-omnifile.media')

    /* ── 本地打开源文件 ── */
    ctx.effect(() => webServer.register({
        kind: 'exact',
        path: '/api/omnifile/open',
        handler: async (req: any, res: any) => {
            try {
                const body = await readJsonBody(req)
                const sessionId = typeof body.sessionId === 'string' ? body.sessionId : ''
                const cwd = await sessionCwd(ctx, sessionId)
                const target = workspaceResolve(cwd, body.path)
                const result = await openLocally(target)
                return writeJson(res, result.ok ? 200 : 500, { ok: result.ok, error: result.error })
            } catch (error) {
                return writeJson(res, 500, { ok: false, error: messageOf(error) })
            }
        },
    }), 'dsh-omnifile.open')

    /* ── 配置查询 ── */
    ctx.effect(() => webServer.register({
        kind: 'exact',
        path: '/api/omnifile/config',
        handler: async (_req: any, res: any) => {
            try {
                const cfg = getConfig()
                return writeJson(res, 200, {
                    ok: true,
                    config: cfg,
                    limits: {
                        maxFileBytes: maxFileBytesOf(cfg),
                        maxBatchFiles: Math.max(1, Number(cfg.maxBatchFiles) || 20),
                    },
                })
            } catch (error) {
                logger.error('config query failed: ' + messageOf(error))
                return writeJson(res, 500, { ok: false, error: messageOf(error) })
            }
        },
    }), 'dsh-omnifile.config')

    /* ── 多模态模型目录（设置页点选）：仅 DSH 已配置且支持图片输入的模型 ── */
    ctx.effect(() => webServer.register({
        kind: 'exact',
        path: '/api/omnifile/models',
        handler: async (_req: any, res: any) => {
            try {
                const providers = (await enumerateModels(ctx)).filter((p: any) => p.image === true)
                return writeJson(res, 200, { ok: true, providers })
            } catch (error) {
                return writeJson(res, 500, { ok: false, error: messageOf(error) })
            }
        },
    }), 'dsh-omnifile.models')
}