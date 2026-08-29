/**
 * 功能块：文件接入（file-intake）——宿主侧 /api/omnifile/{save,mention} 路由。
 *
 * - /save：接收客户端上传的 base64 文件字节并落盘到 <workspace>/uploads/；
 * - /mention：把 DSH 官方 @ 文件（@file 补全）选中的工作区路径解析为绝对路径，
 *   并按「解析结果 {源文件名}.md 是否新鲜」决定复用或重新解析（图片走多模态识图）——
 *   omnifile 不再注册自己的 @ 选择源，这里只承接官方 @ 选中后的「识别组装 md」流程。
 *
 * 注意：配置是 live 生效的，因此每个 handler 内部都要重新调用 getConfig()，
 * 不能把配置快照在注册期。
 */
import fs from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import { messageOf } from '../../../core/index.js'
import { BASE64_INFLATE, MAX_SAVE_FALLBACK_BYTES } from '../../../core/host/config.js'
import { fileKind, mimeFor } from '../../../core/host/extensions.js'
import { readJsonBody, writeJson } from '../../../core/host/http.js'
import { logger } from '../../../core/host/logger.js'
import { assertWorkspacePath, parsedMarkdownPath, sanitizeName, sessionCwd, uploadsDir, writeParsedMarkdown } from '../../../core/host/paths.js'
import { describeImageCached } from '../../vision/host/describe.js'
import { processDocument } from '../../file-parsing/host/anydoc.js'
import { processText } from '../../file-parsing/host/text.js'

/** 注册文件接入相关路由。getConfig 由组合根注入（每次请求读取当前生效配置）。 */
export function registerFileIntake(ctx: any, getConfig: () => Record<string, any>): void {
    const webServer = ctx.get('webServer')
    if (webServer === undefined) return

    /* 上传：客户端把文件以 base64 传给宿主落盘到会话 uploads/。 */
    ctx.effect(() => webServer.register({
        kind: 'exact',
        path: '/api/omnifile/save',
        handler: async (req: any, res: any) => {
            try {
                const cfg = getConfig()
                /* 上限统一由 cfg.maxFileBytes 派生：base64 字符数 ≈ 字节数×4/3，JSON 外壳再加余量。 */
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
                try {
                    bytes = Buffer.from(base64, 'base64')
                } catch {
                    return writeJson(res, 400, { ok: false, error: '文件内容无效' })
                }
                if (bytes.length > maxFileBytes) {
                    return writeJson(res, 400, {
                        ok: false,
                        error: '文件超过大小上限 ' + Math.round(maxFileBytes / 1024 / 1024) + 'MB',
                    })
                }
                const cwd = await sessionCwd(ctx, sessionId)
                const fileName = Date.now() + '-' + sanitizeName(name)
                const dir = uploadsDir(cwd)
                await fs.mkdir(dir, { recursive: true })
                const path = join(dir, fileName)
                await fs.writeFile(path, bytes)
                logger.info('save ok', { name, kind: fileKind(name), path, size: bytes.length })
                return writeJson(res, 200, {
                    ok: true,
                    path,
                    name: fileName,
                    mime: mimeFor(name),
                    size: bytes.length,
                    kind: fileKind(name),
                })
            } catch (error) {
                logger.error('save failed', { error: messageOf(error) })
                return writeJson(res, 500, { ok: false, error: '保存失败：' + messageOf(error) })
            }
        },
    }), 'dsh-omnifile.save')

    /* 官方 @ 文件（@file mention）解析：接受相对/绝对工作区路径，解析 → （必要/过期时）识别 → 返回 md 路径。
     * 客户端在「选中 @ 文件」与「聊天卡片展开」两处调用；md 新鲜则直接复用，避免重复解析。 */
    ctx.effect(() => webServer.register({
        kind: 'exact',
        path: '/api/omnifile/mention',
        handler: async (req: any, res: any) => {
            try {
                const body = await readJsonBody(req)
                const sessionId = typeof body.sessionId === 'string' ? body.sessionId : ''
                const rawPath = typeof body.path === 'string' ? body.path.trim() : ''
                if (sessionId === '' || rawPath === '') {
                    return writeJson(res, 400, { ok: false, error: '参数不完整（sessionId/path）' })
                }
                const cwd = await sessionCwd(ctx, sessionId)
                /* 相对路径按会话工作目录解析；绝对路径直接校验在工作区内。 */
                const isAbsolute = /^[\\/]/.test(rawPath) || /^[A-Za-z]:[\\/]/.test(rawPath)
                const target = assertWorkspacePath(cwd, isAbsolute ? rawPath : resolve(cwd, rawPath))
                const stat = await fs.stat(target)
                if (!stat.isFile()) {
                    return writeJson(res, 200, { ok: false, code: 'not-a-file', error: '不是有效文件' })
                }
                const kind = fileKind(target)
                const name = basename(target)
                const cfg = getConfig()
                let parsedPath: string | undefined = undefined
                let note: string | undefined = undefined
                if (kind === 'image' || kind === 'doc' || kind === 'text') {
                    try {
                        const mdPath = parsedMarkdownPath(cwd, target, name)
                        const mdStat = await fs.stat(mdPath).catch(() => undefined)
                        if (mdStat !== undefined && mdStat.isFile() && mdStat.mtimeMs >= stat.mtimeMs) {
                            /* md 比源文件新 → 直接复用，不再重新识别/解析。 */
                            parsedPath = mdPath
                            logger.debug('mention reuse parsed md', { path: target, md: mdPath })
                        } else {
                            /* 需要解析：图片走多模态识图，文档走 anydoc，文本直接解码。 */
                            if (kind === 'image') {
                                const text = await describeImageCached(ctx, cfg, target)
                                parsedPath = await writeParsedMarkdown(cwd, target, text, name)
                            } else if (kind === 'doc') {
                                const result = await processDocument(ctx, cfg, cwd, target, name)
                                parsedPath = await writeParsedMarkdown(cwd, target, result.markdown, name)
                            } else {
                                const result = await processText(ctx, cfg, cwd, target, name)
                                parsedPath = await writeParsedMarkdown(cwd, target, result.markdown, name)
                            }
                            logger.debug('mention parsed', { path: target, kind, md: parsedPath })
                        }
                    } catch (error) {
                        /* 解析失败不致命：仍返回路径与原因，客户端卡片只展示「打开源文件」，不展开 md。 */
                        parsedPath = undefined
                        note = messageOf(error)
                        logger.warn('mention parse failed', { path: target, kind, error: note })
                    }
                }
                logger.info('mention ok', { path: target, kind, name, size: stat.size, parsed: parsedPath !== undefined })
                return writeJson(res, 200, {
                    ok: true,
                    kind,
                    name,
                    path: target,
                    size: stat.size,
                    mtimeMs: stat.mtimeMs,
                    parsedPath: parsedPath ?? null,
                    ...(note !== undefined ? { note } : {}),
                })
            } catch (error) {
                logger.error('mention failed', { error: messageOf(error) })
                return writeJson(res, 200, { ok: false, error: messageOf(error) || '无法解析该文件' })
            }
        },
    }), 'dsh-omnifile.mention')
}
