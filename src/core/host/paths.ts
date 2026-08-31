/**
 * 工作区路径与会话工作目录解析 + 文件落盘。
 */
import fs from 'node:fs/promises'
import { basename, join, resolve, sep } from 'node:path'
import { messageOf, SOURCE_REF } from '../index.js'
import { NAME_CHAR_LIMIT } from './config.js'
import { logger } from './logger.js'

/** 无会话工作目录的错误文案。 */
const ERR_NO_CWD = '当前会话没有工作目录'

/** 会话工作区 uploads 目录（上传文件/解析结果落盘共用）。 */
function uploadsDir(cwd: string): string {
    return join(resolve(cwd), 'uploads')
}

/** 会话工作区 uploads/images 目录（文档内嵌图片/PDF 扫描页落盘共用）。 */
function uploadsImagesDir(cwd: string): string {
    return join(resolve(cwd), 'uploads', 'images')
}

async function sessionCwd(ctx: any, sessionId: string): Promise<string> {
    const session = typeof sessionId === 'string' && sessionId !== '' ? ctx.sessions.get(sessionId) : undefined
    const cwd = session?.header?.cwd
    if (typeof cwd !== 'string' || cwd === '') throw new Error(ERR_NO_CWD)
    return cwd
}

function assertWorkspacePath(cwd: string, rawPath: unknown): string {
    if (typeof rawPath !== 'string' || rawPath === '') throw new Error('缺少文件路径')
    const target = resolve(rawPath)
    const root = resolve(cwd) + sep
    if (target !== resolve(cwd) && !target.startsWith(root)) throw new Error('路径不在会话工作区内')
    return target
}

/** 把相对/绝对路径按会话 cwd 归一为工作区绝对路径（@ 提及/文件引用中的相对路径在此解析）。 */
function workspaceResolve(cwd: string, rawPath: unknown): string {
    if (typeof rawPath !== 'string' || rawPath === '') throw new Error('缺少文件路径')
    return assertWorkspacePath(cwd, resolve(cwd, rawPath))
}

/** 文件名清洗（与 /api/omnifile/save 落盘名一致）。 */
function sanitizeName(name: string): string {
    const base = String(name || '').split(/[\\/]/).pop() || ''
    const cleaned = base
        .replace(/[^\w\u4e00-\u9fa5.\- ]/gu, '_')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/[. ]+$/, '')
    if (cleaned === '' || cleaned === '.' || cleaned === '..') return 'file'
    return cleaned.slice(0, NAME_CHAR_LIMIT)
}

/**
 * 归一化 dshomnifile 工具的 path 参数为工作区绝对路径：
 *   - 去掉「文件：」前缀（本插件上传引用）与「@」提及（DSH @ 文件选择器引用）；
 *   - 相对路径按会话 cwd 解析；绝对路径直接使用；
 *   - 校验路径落在会话工作区内。
 */
function resolveToolPath(cwd: string, rawPath: unknown): string {
    let raw = String(rawPath ?? '').trim()
    if (raw === '') throw new Error('缺少文件路径 path')
    if (raw.startsWith(SOURCE_REF)) raw = raw.slice(SOURCE_REF.length).trim()
    if (raw.startsWith('@')) {
        raw = raw.slice(1).trim()
        if (raw.length >= 2 && raw.startsWith('"') && raw.endsWith('"')) raw = raw.slice(1, -1)
    }
    raw = raw.replace(/[\\/]+$/, '')
    /* 相对路径（@ 工作区文件选择）按会话 cwd 归一，绝对路径原样保留。 */
    return workspaceResolve(cwd, raw)
}

/** 由源文件路径推导解析结果路径（<workspace>/uploads/<源文件名>.md）。 */
function parsedMarkdownPath(cwd: string, sourcePath: string, sourceName?: string): string {
    const name = sanitizeName(sourceName || basename(sourcePath)) || 'file'
    return join(resolve(cwd), 'uploads', name + '.md')
}


/** 把解析出的 Markdown 落盘到 <uploads>/<源文件名>.md，供大模型 read。 */
async function writeParsedMarkdown(cwd: string, sourcePath: string, markdown: string, sourceName?: string): Promise<string | undefined> {
    try {
        const parsedPath = parsedMarkdownPath(cwd, sourcePath, sourceName)
        await fs.mkdir(uploadsDir(cwd), { recursive: true })
        await fs.writeFile(parsedPath, String(markdown ?? ''), 'utf8')
        return parsedPath
    } catch (error) {
        logger.warn('写解析结果失败（' + sourcePath + '）：' + messageOf(error))
        return undefined
    }
}
export { uploadsDir, uploadsImagesDir, sessionCwd, assertWorkspacePath, workspaceResolve, sanitizeName, resolveToolPath, parsedMarkdownPath, writeParsedMarkdown }