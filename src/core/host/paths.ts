/**
 * 工作区路径与会话工作目录解析 + 解析结果落盘。
 */
import fs from 'node:fs/promises'
import { basename, join, resolve, sep } from 'node:path'
import { messageOf } from '../index.js'
import { NAME_CHAR_LIMIT } from './config.js'
import { logger } from './logger.js'

/** 无会话工作目录的错误文案。 */
const ERR_NO_CWD = '当前会话没有工作目录'

/** 会话工作区 uploads 目录（文件落盘/图片落盘共用）。 */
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
 * 由源文件路径推导解析结果路径（<workspace>/uploads/<源文件名>.md）。
 * 源文件名默认取源文件 basename，也可显式传入原始文件名（./process 收到 body.name 时）。
 * 形态统一为「{源文件名}.md」，便于大模型直接对保存路径触发 read 工具。
 */
function parsedMarkdownPath(cwd: string, sourcePath: string, sourceName?: string): string {
    const name = sanitizeName(sourceName || basename(sourcePath)) || 'file'
    return join(resolve(cwd), 'uploads', name + '.md')
}

/** 把解析出的 Markdown 落盘到 <uploads>/<源文件名>.md，供折叠卡片懒加载与大模型 read。 */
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

export { uploadsDir, uploadsImagesDir, sessionCwd, assertWorkspacePath, sanitizeName, parsedMarkdownPath, writeParsedMarkdown }
