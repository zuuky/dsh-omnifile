/**
 * 统一 /api/omnifile/* 路由：
 *   save      上传文件字节 → <workspace>/uploads/
 *   process   解析文件 → md（多模态/anydoc 位置组装/文本），带进度存储
 *   status    客户端轮询解析进度
 *   cancel    取消正在进行的解析（token → AbortController）
 *   parsed    懒加载 {源名}.md 全文（折叠卡片展开）
 *   open      用本地默认程序打开源文件（📂 按钮）
 *   config    当前生效配置 + 客户端限额
 *   models    「设置-模型」可枚举的多模态模型目录（设置页下拉）
 */
import fs from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { basename, join } from 'node:path'
import { messageOf } from '../index.js'
import { BASE64_INFLATE, MAX_SAVE_FALLBACK_BYTES } from './config.js'
import { fileKind, mimeFor } from './extensions.js'
import { readJsonBody, writeJson } from './http.js'
import { logger } from './logger.js'
import { assertWorkspacePath, parsedMarkdownPath, sanitizeName, sessionCwd, uploadsDir, writeParsedMarkdown } from './paths.js'
import { progressStore, setProgress, clearProgress } from './progress.js'
import { processFile } from './parse.js'
import { describeImageCached, resolveProvider } from './vision.js'
import { enumerateModels } from './models.js'

/** client 遥测落盘路径（绝对可见；插件 logger 不进 DSH 日志文件，故直接写临时 JSONL）。
 *  用全局 process.env（vite lib 构建不会为 node:os 生成 import，避免 os undefined）。 */
export const TELEMETRY_LOG = join(
    (typeof process !== 'undefined' && (process.env.TEMP || process.env.TMP || process.env.TMPDIR)) || '/tmp',
    'dsh-omnifile-client.jsonl',
)

/** 追加一行遥测 JSONL（client 或 host 侧共用；排障必见）。 */
export async function appendTelemetry(level: string, message: string, data?: Record<string, any>): Promise<void> {
    try {
        await fs.appendFile(TELEMETRY_LOG, JSON.stringify({ time: Date.now(), level, message, data }) + '\n', 'utf8')
    } catch { /* ignore */ }
}

/** 解析进行中的取消注册表：token → AbortController。 */
const cancellations = new Map<string, AbortController>()
function registerCancel(token: string): AbortController {
    const controller = new AbortController()
    cancellations.set(token, controller)
    return controller
}
function releaseCancel(token: string): void {
    cancellations.delete(token)
}

/** 用系统默认程序在本地打开路径。 */
export function openLocally(path: string): Promise<{ ok: boolean; error?: string }> {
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

/** 注册全部 /api/omnifile/* 路由。getConfig 由组合根注入（每次请求读取当前生效配置）。 */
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
                const maxFileBytes = Math.max(1, Number(cfg.maxFileBytes) || MAX_SAVE_FALLBACK_BYTES)
                const maxBase64Chars = Math.ceil(maxFileBytes * BASE64_INFLATE) + 1024
                const maxBodyBytes = Math.ceil(maxBase64Chars) + 1024 * 1024
                const body = await readJsonBody(req, maxBodyBytes)
                const sessionId = typeof body.sessionId === 'string' ? body.sessionId : ''
                const name = typeof body.name === 'string' ? body.name : ''
                const base64 = typeof body.base64 === 'string' ? body.base64 : ''
                if (sessionId === '' || name === '' || base64 === '') {
                    return writeJson(res, 400, { ok: false, error: '参数不完整（sessionId/name/base64）' })
                }
                if (base64.length > maxBase64Chars) {
                    return writeJson(res, 400, { ok: false, error: '文件过大（超过上传上限）' })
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

    /* ── 解析（选中即后台执行；客户端发送时 await 同一结果） ── */
    ctx.effect(() => webServer.register({
        kind: 'exact',
        path: '/api/omnifile/process',
        handler: async (req: any, res: any) => {
            let token = ''
            try {
                const body = await readJsonBody(req)
                token = typeof body.token === 'string' ? body.token : ''
                const sessionId = typeof body.sessionId === 'string' ? body.sessionId : ''
                const cwd = await sessionCwd(ctx, sessionId)
                const target = assertWorkspacePath(cwd, body.path)
                const cfg = getConfig()
                const kind = typeof body.kind === 'string' && body.kind !== '' ? body.kind : fileKind(target)
                const srcName = typeof body.name === 'string' && body.name !== '' ? body.name : basename(target)
                /* 用户当前输入草稿（选文件时已带上）→ 作为识图的「用户问题」上下文 */
                const question = typeof body.question === 'string' && body.question !== '' ? body.question : undefined
                const controller = registerCancel(token)
                const aborted = new Promise<never>((_resolve, reject) => {
                    controller.signal.addEventListener('abort', () => reject(new Error('解析已取消')), { once: true })
                })
                logger.info('process request', { kind, path: target, name: srcName, sessionId, hasToken: token !== '' })
                const setP = (patch: { stage: string; detail: string; done: number; total: number }) => setProgress(token, patch)
                if (kind === 'image') {
                    setP({ stage: 'image', detail: '正在调用多模态模型识别图片...', done: 0, total: 1 })
                    const describe = async (): Promise<string> => {
                        const base = cfg.describePrompt
                        const prompt = question !== undefined && question !== ''
                            ? base + '\n\n用户的问题是：「' + String(question).slice(0, 600) + '」。请围绕该问题重点描述图片中相关的关键细节（文字、数据、界面元素等），供一个无法看到图片的 AI 助手参考。'
                            : base
                        return describeImageCached(ctx, cfg, target, prompt, controller.signal)
                    }
                    ctrlRace(aborted, describe()).then(async (text) => {
                        const parsedPath = await writeParsedMarkdown(cwd, target, text, srcName)
                        setP({ stage: 'image', detail: '识别完成', done: 1, total: 1 })
                        return writeJson(res, 200, { ok: true, kind: 'image', text, parsedPath, path: target })
                    }).catch((error) => handleProcessError(res, error)).finally(() => releaseCancel(token))
                    return
                }
                if (kind === 'text') {
                    setP({ stage: 'text', detail: '正在读取文本文件...', done: 0, total: 1 })
                    const result = await processFile(ctx, cfg, cwd, target, kind, srcName, setP)
                    const parsedPath = await writeParsedMarkdown(cwd, target, result.markdown, srcName)
                    setP({ stage: 'text', detail: '读取完成', done: 1, total: 1 })
                    return writeJson(res, 200, { ok: true, kind: 'text', parsedPath, ...result, path: target })
                }
                if (kind === 'doc') {
                    setP({ stage: 'doc', detail: '正在解析文档...', done: 0, total: 1 })
                    const result = await ctrlRace(aborted, processFile(ctx, cfg, cwd, target, kind, srcName, setP))
                    const parsedPath = await writeParsedMarkdown(cwd, target, result.markdown, srcName)
                    setP({ stage: 'doc', detail: '解析完成', done: 1, total: 1 })
                    return writeJson(res, 200, { ok: true, kind: 'doc', parsedPath, ...result, path: target })
                }
                /* 其它格式：按文本读取 */
                setP({ stage: 'text', detail: '正在解析文件...', done: 0, total: 1 })
                try {
                    const result = await processFile(ctx, cfg, cwd, target, 'other', srcName, setP)
                    const parsedPath = await writeParsedMarkdown(cwd, target, result.markdown, srcName)
                    setP({ stage: 'text', detail: '解析完成', done: 1, total: 1 })
                    return writeJson(res, 200, { ok: true, kind: 'text', parsedPath, ...result, path: target, note: '未知格式，已按文本读取。' })
                } catch (error) {
                    const stat = await fs.stat(target).catch(() => undefined)
                    return writeJson(res, 200, {
                        ok: true, kind: 'other', path: target, size: stat?.size,
                        note: messageOf(error) || '无法按文本读取该文件',
                    })
                }
            } catch (error) {
                handleProcessError(res, error)
            } finally {
                clearProgress(token)
            }
        },
    }), 'dsh-omnifile.process')

    /* ── 进度查询 ── */
    ctx.effect(() => webServer.register({
        kind: 'exact',
        path: '/api/omnifile/status',
        handler: async (req: any, res: any) => {
            try {
                const url = new URL(req.url, 'http://localhost')
                const token = url.searchParams.get('token') ?? ''
                const entry = typeof token === 'string' && token !== '' ? progressStore.get(token) : undefined
                return writeJson(res, 200, { ok: true, progress: entry ?? null })
            } catch (error) {
                return writeJson(res, 500, { ok: false, error: messageOf(error) })
            }
        },
    }), 'dsh-omnifile.status')

    /* ── 取消解析 ── */
    ctx.effect(() => webServer.register({
        kind: 'exact',
        path: '/api/omnifile/cancel',
        handler: async (req: any, res: any) => {
            try {
                const body = await readJsonBody(req)
                const token = typeof body.token === 'string' ? body.token : ''
                if (token !== '') {
                    const controller = cancellations.get(token)
                    if (controller !== undefined) controller.abort(new Error('解析已取消'))
                    releaseCancel(token) // 端口空闲：post-abort 清理
                }
                return writeJson(res, 200, { ok: true })
            } catch (error) {
                return writeJson(res, 200, { ok: false, error: messageOf(error) })
            }
        },
    }), 'dsh-omnifile.cancel')

    /* ── 懒加载解析全文（{源名}.md） ── */
    ctx.effect(() => webServer.register({
        kind: 'exact',
        path: '/api/omnifile/parsed',
        handler: async (req: any, res: any) => {
            try {
                const url = new URL(req.url, 'http://localhost')
                const sessionId = url.searchParams.get('sessionId') ?? ''
                const cwd = await sessionCwd(ctx, sessionId)
                const rawPath = url.searchParams.get('path') ?? ''
                const target = assertWorkspacePath(cwd, rawPath)
                const parsedPath = String(target).toLowerCase().endsWith('.md') ? target : parsedMarkdownPath(cwd, target)
                const data = await fs.readFile(parsedPath)
                res.writeHead(200, {
                    'content-type': 'text/markdown; charset=utf-8',
                    'content-length': data.length,
                    'cache-control': 'no-store',
                })
                res.end(data)
            } catch (error) {
                writeJson(res, 404, { ok: false, error: messageOf(error) })
            }
        },
    }), 'dsh-omnifile.parsed')

    /* ── 图片原始字节（卡片缩略图/预览）：仅允许 uploads 内的图片扩展名 ── */
    ctx.effect(() => webServer.register({
        kind: 'exact',
        path: '/api/omnifile/media',
        handler: async (req: any, res: any) => {
            try {
                const url = new URL(req.url, 'http://localhost')
                const sessionId = url.searchParams.get('sessionId') ?? ''
                const cwd = await sessionCwd(ctx, sessionId)
                const rawPath = url.searchParams.get('path') ?? ''
                const target = assertWorkspacePath(cwd, rawPath)
                if (fileKind(target) !== 'image') {
                    return writeJson(res, 400, { ok: false, error: '仅支持图片文件' })
                }
                const data = await fs.readFile(target)
                res.writeHead(200, {
                    'content-type': mimeFor(target),
                    'content-length': data.length,
                    'cache-control': 'no-store',
                })
                res.end(data)
            } catch (error) {
                writeJson(res, 404, { ok: false, error: messageOf(error) })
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
                const target = assertWorkspacePath(cwd, body.path)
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
        handler: async (req: any, res: any) => {
            try {
                const cfg = getConfig()
                return writeJson(res, 200, {
                    ok: true,
                    config: cfg,
                    limits: {
                        maxFileBytes: Math.max(1, Number(cfg.maxFileBytes) || MAX_SAVE_FALLBACK_BYTES),
                        maxBatchFiles: Math.max(1, Number(cfg.maxBatchFiles) || 20),
                        progressPollMs: Math.max(50, Number(cfg.progressPollMs) || 400),
                    },
                })
            } catch (error) {
                logger.error('config query failed: ' + messageOf(error))
                return writeJson(res, 500, { ok: false, error: messageOf(error) })
            }
        },
    }), 'dsh-omnifile.config')

    /* ── 多模态模型目录（设置页点选） ── */
    ctx.effect(() => webServer.register({
        kind: 'exact',
        path: '/api/omnifile/models',
        handler: async (req: any, res: any) => {
            try {
                const providers = await enumerateModels(ctx)
                return writeJson(res, 200, { ok: true, providers })
            } catch (error) {
                return writeJson(res, 500, { ok: false, error: messageOf(error) })
            }
        },
    }), 'dsh-omnifile.models')

    /* ── client 遥测：把浏览器端发送/解析链路关键事件写进 DSH 宿主日志（排障定位用） ── */
    ctx.effect(() => webServer.register({
        kind: 'exact',
        path: '/api/omnifile/log',
        handler: async (req: any, res: any) => {
            try {
                const body = await readJsonBody(req, 64 * 1024)
                const level = typeof body.level === 'string' ? body.level : 'info'
                const message = typeof body.message === 'string' ? body.message : ''
                const data = (body.data && typeof body.data === 'object') ? body.data : undefined
                /* 双路：logger（可能不落盘）+ 直接写固定 JSONL 文件（排障必见）。 */
                try {
                    await fs.appendFile(TELEMETRY_LOG, JSON.stringify({ time: Date.now(), level, message, data }) + '\n', 'utf8')
                } catch { /* ignore */ }
                const line = '[omnifile-client] ' + message + (data !== undefined ? ' ' + JSON.stringify(data).slice(0, 600) : '')
                if (level === 'error') logger.error(line)
                else logger.warn(line)
                return writeJson(res, 200, { ok: true })
            } catch {
                return writeJson(res, 200, { ok: true })
            }
        },
    }), 'dsh-omnifile.log')
}

/** 竞速：任一先完成（取消优先 reject）。 */
function ctrlRace<T>(aborted: Promise<never>, task: Promise<T>): Promise<T> {
    return Promise.race([aborted, task])
}

function handleProcessError(res: any, error: unknown): void {
    const isCancel = error instanceof Error && /取消/i.test(String(error.message))
    logger.warn(isCancel ? 'process cancelled' : 'process failed', { error: messageOf(error) })
    if (isCancel) return
    try {
        writeJson(res, 500, { ok: false, error: messageOf(error) || '解析失败' })
    } catch { /* response closed */ }
}
