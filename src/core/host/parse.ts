/**
 * 统一文件解析管线（图片/文档/文本）。
 *
 *  - anydoc 通过 npx 子进程运行（@firecrawl/anydoc 转 Markdown），不再打包 anydoc、
 *    不再依赖 python/pymupdf；PDF 分页渲染为进程内 pdfjs-dist（见 ./pdfrender.ts，
 *    配置了 wasmUrl，兼容 CCITT 传真 / JBIG2 扫描件）。
 *  - 图片：交给配置的多模态模型识别；文档：npx anydoc 提取 Markdown；
 *    扫描 PDF：进程内渲染每页 → 多模态逐页识别后按页序组装。
 * 备注：anydoc CLI 只输出 Markdown 文本，文档内嵌图片在该输出中退化为 alt 占位文本（无法取回原图）。
 */
import fs from 'node:fs/promises'
import { basename, join } from 'node:path'
import { messageOf } from '../index.js'
import { DEFAULT_DESCRIBE_PROMPT } from './config.js'
import { describeImageCached } from './vision.js'
import { uploadsImagesDir } from './paths.js'
import { logger } from './logger.js'
import { processText } from './text.js'
import { anydocToMarkdown, extractZip } from './npx.js'
import { pdfHasRasterImages, renderPdfPages } from './pdfrender.js'
import { mimeFor } from './extensions.js'

/** PDF 扫描页兜底策略：auto=anydoc 提取不到文本或页面含位图时逐页渲染识别；force=总是渲染逐页识别。 */
function shouldScanPdfFallback(cfg: Record<string, any>, isPdf: boolean, mdLooksUnsupported: boolean, hasRasterImages = false): boolean {
    const mode = String(cfg.pdfScan || 'auto').toLowerCase()
    if (mode === 'force') return isPdf
    return isPdf && (mdLooksUnsupported || hasRasterImages === true)
}

/** 文档归档格式（zip 结构，内嵌图片可通过解压提取）。 */
const ZIP_DOC_EXTENSIONS = new Set(['docx', 'docm', 'pptx', 'pptm', 'xlsx', 'xlsm', 'odt', 'ods', 'odp', 'epub'])

const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|bmp|svg|avif|tiff?)$/i

/** 数值感知排序：image2.png 排在 image10.png 前（与 Office 媒体命名习惯一致）。 */
function naturalCompare(a: string, b: string): number {
    return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' })
}

/** 递归收集目录下全部图片文件（按路径自然序），返回绝对路径。 */
async function collectImageFiles(root: string): Promise<string[]> {
    const hits: string[] = []
    const walk = async (dir: string): Promise<void> => {
        let entries: any[] = []
        try { entries = await fs.readdir(dir, { withFileTypes: true }) } catch { return }
        for (const e of entries) {
            const full = join(dir, e.name)
            if (e.isDirectory()) await walk(full)
            else if (e.isFile() && IMAGE_EXT_RE.test(e.name)) hits.push(full)
        }
    }
    await walk(root)
    return hits.sort(naturalCompare)
}

/** docx：按 document.xml 中 <a:blip r:embed="rId…"> 的文档顺序返回媒体文件相对路径。 */
function docxEmbeddedImageOrder(documentXml: string, relsXml: string): string[] {
    const relMap = new Map<string, string>()
    const relRe = /<Relationship\b[^>]*\bId="([^"]+)"[^>]*\bTarget="([^"]+)"/g
    let m: RegExpExecArray | null
    while ((m = relRe.exec(relsXml)) !== null) relMap.set(m[1], m[2])
    const ordered: string[] = []
    const seen = new Set<string>()
    const embedRe = /<a:blip\b[^>]*\br:embed="([^"]+)"/g
    while ((m = embedRe.exec(documentXml)) !== null) {
        const target = relMap.get(m[1])
        if (target !== undefined && !seen.has(target)) { seen.add(target); ordered.push(target) }
    }
    return ordered
}

/**
 * 提取文档内嵌图片（npx extract-zip 解压 → 按文档内顺序排列），返回绝对路径列表。
 * docx 用 document.xml 的 r:embed 顺序；其他归档格式用文件名自然序。
 */
async function extractDocImages(
    filePath: string,
    extractDir: string,
    timeoutMs: number,
    signal?: AbortSignal,
): Promise<string[]> {
    await extractZip(filePath, extractDir, { timeoutMs, signal })
    let files = await collectImageFiles(extractDir)
    if (files.length === 0) return files
    const ext = filePath.split('.').pop()?.toLowerCase() ?? ''
    if (ext === 'docx' || ext === 'docm') {
        /* 按 document.xml 顺序；未引用的媒体按自然序补在后面。 */
        const base = join(extractDir, 'word')
        const [docXml, relsXml] = await Promise.all([
            fs.readFile(join(base, 'document.xml'), 'utf8').catch(() => ''),
            fs.readFile(join(base, '_rels', 'document.xml.rels'), 'utf8').catch(() => ''),
        ])
        if (docXml !== '' && relsXml !== '') {
            const ordered = docxEmbeddedImageOrder(docXml, relsXml)
                .map((rel) => join(base, rel))
                .filter((abs) => IMAGE_EXT_RE.test(abs) && files.includes(abs))
            const fileSet = new Set(ordered)
            const rest = files.filter((f) => !fileSet.has(f))
            files = [...ordered, ...rest]
        }
    }
    return files
}

export interface ParseResult {
    markdown: string
    images: Array<{
        path?: string
        name?: string
        mediaType?: string
        description?: string
        pdfPage?: number
        error?: string
    }>
    textError?: string
}

/** 统一入口：图片→多模态；文档→npx anydoc + 扫描页兜底；文本→直读；未知→按文本尝试。 */
export async function processFile(
    ctx: any,
    cfg: Record<string, any>,
    cwd: string,
    filePath: string,
    kind: string,
    srcName: string,
    onProgress?: (patch: { stage: string; detail: string; done: number; total: number }) => void,
    signal?: AbortSignal,
): Promise<ParseResult> {
    if (kind === 'image') {
        onProgress?.({ stage: 'image', detail: '正在调用多模态模型识别图片...', done: 0, total: 1 })
        const text = await describeImageCached(ctx, cfg, filePath, undefined, signal)
        onProgress?.({ stage: 'image', detail: '识别完成', done: 1, total: 1 })
        return { markdown: text, images: [] }
    }
    if (kind === 'text') {
        onProgress?.({ stage: 'text', detail: '正在读取文本文件...', done: 0, total: 1 })
        const result = await processText(filePath, basename(filePath))
        onProgress?.({ stage: 'text', detail: '读取完成', done: 1, total: 1 })
        return { markdown: result.markdown, images: [] }
    }
    if (kind === 'doc') {
        return processDocument(ctx, cfg, cwd, filePath, srcName, onProgress, signal)
    }
    /* 未知格式：按文本读取；读不了返回错误（由调用方记录）。 */
    onProgress?.({ stage: 'text', detail: '正在解析文件...', done: 0, total: 1 })
    try {
        const result = await processText(filePath, basename(filePath))
        onProgress?.({ stage: 'text', detail: '解析完成', done: 1, total: 1 })
        return { markdown: result.markdown, images: [], textError: '未知格式，已按文本读取。' }
    } catch (error) {
        throw new Error(messageOf(error) || '无法按文本读取该文件')
    }
}

/** 文档解析：npx anydoc 提取 Markdown；扫描 PDF 逐页渲染后多模态识别按页序组装。 */
async function processDocument(
    ctx: any,
    cfg: Record<string, any>,
    cwd: string,
    filePath: string,
    fileName: string,
    onProgress?: (patch: { stage: string; detail: string; done: number; total: number }) => void,
    signal?: AbortSignal,
): Promise<ParseResult> {
    const imagesDir = uploadsImagesDir(cwd)
    const timeoutMs = Math.max(10000, Number(cfg.timeoutMs) || 120000)
    const isPdf = /\.pdf$/i.test(filePath)
    const savedImages: ParseResult['images'] = []
    let body = ''
    let mdError: unknown = undefined

    onProgress?.({ stage: 'doc', detail: '正在解析文档（npx anydoc）...', done: 0, total: 1 })
    try {
        body = await anydocToMarkdown(filePath, { timeoutMs, signal })
    } catch (error) {
        mdError = error
        logger.warn('anydoc 解析失败（' + fileName + '）：' + messageOf(error).slice(0, 240))
    }
    body = String(body ?? '')

    /* 扫描 PDF 兜底：anydoc 提取不到文本 / 页面含位图（智能闸门）/ force 模式时，
     * 渲染每页为图片后逐页识别，避免图文混排、贴图或扫描页被静默丢弃。 */
    const mdLooksUnsupported = body === '' || mdError !== undefined
        || /unsupported|no extractable text|scanned|needsOcr|OCR/i.test(body)
    let hasRasterImages = false
    /* 注意：isPdf 必须传变量而非字面量 true——esbuild 小函数内联优化会把「所有调用点传常量 true」
     * 的函数体内 `isPdf && (...)` 折叠掉，导致导出的兜底判定函数对非 PDF 也返回 true（回归测试抓到过）。 */
    if (isPdf && !shouldScanPdfFallback(cfg, isPdf, mdLooksUnsupported, false)) {
        /* 智能闸门：anydoc 虽成功提出文字，仍检测页面是否含位图——纯文字 PDF 保持轻量直取。 */
        logger.info('pdf raster gate', { file: fileName, scanMode: cfg.pdfScan })
        try {
            hasRasterImages = await pdfHasRasterImages(filePath, { timeoutMs, signal })
        } catch (error) {
            logger.warn('pdf raster gate 检测失败（' + fileName + '）：' + messageOf(error).slice(0, 200))
        }
    }
    if (isPdf && shouldScanPdfFallback(cfg, isPdf, mdLooksUnsupported, hasRasterImages)) {
        logger.info('scan fallback decision', { file: fileName, mdLooksUnsupported, hasRasterImages, scanMode: cfg.pdfScan })
        try {
            await fs.mkdir(imagesDir, { recursive: true })
            onProgress?.({ stage: 'image', detail: '正在渲染 PDF 各页为图片...', done: 0, total: 1 })
            const pages = await renderPdfPages(filePath, imagesDir, { timeoutMs, signal, scale: 2 })
            if (pages.length > 0) {
                onProgress?.({ stage: 'image', detail: '正在识别扫描页 0/' + pages.length + '...', done: 0, total: pages.length })
                const results: ParseResult['images'] = new Array(pages.length)
                await Promise.all(pages.map(async (png, index) => {
                    try {
                        onProgress?.({ stage: 'image', detail: '识别扫描页 ' + (index + 1) + '/' + pages.length, done: index + 1, total: pages.length })
                        const description = await describeImageCached(ctx, cfg, png, cfg.describePrompt || DEFAULT_DESCRIBE_PROMPT, signal)
                        results[index] = { path: png, name: basename(png), mediaType: 'image/png', description, pdfPage: index }
                    } catch (error) {
                        logger.warn('scan page OCR failed', { file: fileName, page: index + 1, error: messageOf(error) })
                        results[index] = { path: undefined, name: 'pdf-page-' + (index + 1), mediaType: 'image/png', error: messageOf(error) }
                    }
                }))
                for (const entry of results) savedImages.push(entry)
                onProgress?.({ stage: 'image', detail: '扫描页识别完成', done: pages.length, total: pages.length })
            }
        } catch (error) {
            logger.warn('PDF 分页渲染失败（' + fileName + '）：' + messageOf(error))
        }
    }

    /* ── 文档内嵌图片（docx/pptx/xlsx/odt/epub…）：npx extract-zip 提取 → 多模态识别 → 按文档顺序组装 ── */
    const docImages: ParseResult['images'] = []
    const fileExt = filePath.split('.').pop()?.toLowerCase() ?? ''
    if (!isPdf && ZIP_DOC_EXTENSIONS.has(fileExt)) {
        /* 目录名必须唯一（Date.now + 随机后缀）：多文件并发解析时若同名会互相覆盖/串图。 */
        const mediaDir = join(imagesDir, 'doc-media-' + String(Date.now()) + '-' + Math.random().toString(36).slice(2, 10))
        try {
            onProgress?.({ stage: 'image', detail: '正在提取文档内嵌图片（npx）...', done: 0, total: 1 })
            await fs.mkdir(mediaDir, { recursive: true })
            const media = await extractDocImages(filePath, mediaDir, timeoutMs, signal)
            if (media.length > 0) {
                onProgress?.({ stage: 'image', detail: '正在识别文档内嵌图片 0/' + media.length + '...', done: 0, total: media.length })
                const tmp: ParseResult['images'] = new Array(media.length)
                await Promise.all(media.map(async (imgPath, index) => {
                    try {
                        onProgress?.({ stage: 'image', detail: '识别文档内嵌图片 ' + (index + 1) + '/' + media.length, done: index + 1, total: media.length })
                        const description = await describeImageCached(ctx, cfg, imgPath, cfg.describePrompt || DEFAULT_DESCRIBE_PROMPT, signal)
                        tmp[index] = { path: imgPath, name: basename(imgPath), mediaType: mimeFor(imgPath), description }
                    } catch (error) {
                        tmp[index] = { path: undefined, name: basename(imgPath), mediaType: mimeFor(imgPath), error: messageOf(error) }
                    }
                }))
                for (const entry of tmp) docImages.push(entry)
                onProgress?.({ stage: 'image', detail: '文档内嵌图片识别完成', done: media.length, total: media.length })
            }
        } catch (error) {
            logger.warn('文档内嵌图片提取失败（' + fileName + '）：' + messageOf(error))
        } finally {
            try { await fs.rm(mediaDir, { recursive: true, force: true }) } catch { /* ignore */ }
        }
    }

    /* 扫描页识别结果按页序组装进正文。 */
    if (savedImages.length > 0) {
        const section: string[] = []
        if (body === '') section.push('（该文档文本内容无法提取，已逐页渲染并识别如下；文件绝对路径：' + filePath + '）')
        for (let index = 0; index < savedImages.length; index++) {
            const entry = savedImages[index]
            const pageNo = entry.pdfPage !== undefined ? Number(entry.pdfPage) + 1 : index + 1
            section.push('')
            if (typeof entry.description === 'string' && entry.description !== '') {
                section.push('### PDF 第 ' + pageNo + ' 页')
                section.push(String(entry.description))
            } else if (entry.error !== undefined && entry.error !== '') {
                section.push('### PDF 第 ' + pageNo + ' 页（识别失败：' + String(entry.error).slice(0, 200) + '）')
            }
        }
        body = body === '' ? section.join('\n') : body + section.join('\n')
    }
    /* 文档内嵌图片按文档内顺序组装为独立章节。 */
    if (docImages.length > 0) {
        const section: string[] = []
        section.push('')
        section.push('### 文档内嵌图片')
        for (let index = 0; index < docImages.length; index++) {
            const entry = docImages[index]
            const num = '图片 ' + (index + 1)
            const name = entry.name !== undefined && entry.name !== '' ? '（' + entry.name + '）' : ''
            if (typeof entry.description === 'string' && entry.description !== '') {
                section.push('**' + num + name + '**：' + String(entry.description))
            } else if (entry.error !== undefined && entry.error !== '') {
                section.push('**' + num + name + '**：识别失败（' + String(entry.error).slice(0, 160) + '）')
            }
        }
        body = body === '' ? section.join('\n') : body + section.join('\n')
    }
    if (body === '' && savedImages.length === 0) {
        body = '（该文档无法解析出文本内容，文件已保存，绝对路径：' + filePath + '）'
    }
    return {
        markdown: body,
        images: savedImages,
        textError: mdError !== undefined ? messageOf(mdError).slice(0, 300) : undefined,
    }
}

export { processDocument, shouldScanPdfFallback, docxEmbeddedImageOrder, naturalCompare }