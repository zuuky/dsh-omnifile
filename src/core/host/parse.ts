/**
 * 统一文件解析管线（图片/文档/文本）——核心是「内嵌图片按位置组装」。
 *
 * - 图片：交给多模态模型识别为文字描述（describeImageCached），落盘 {源名}.md；
 * - 文本：多编码解码（json/txt/md/html/shtml，见 text.ts）；
 * - 文档：优先用 anydoc「结构化模型」（toDocument → Document{blocks, assets}），
 *   自写 block→MD 序列化，内嵌图片 inline 在原位置替换为多模态描述——这是 req 4 的
 *   要求（旧实现只是把图片结果追加在文末，不符合「按图片所在位置组装」）。
 *   anydoc 的 toMarkdownBytes 会丢弃内嵌图片（实测），因此带图文档必须走结构化模型。
 * - PDF：anydoc 无文档模型（仅 toMarkdownBytes 直出）。文本走 toMarkdownBytes；
 *   扫描/图文混排时用 PyMuPDF 逐页渲染 PNG，多模态逐页识别，按页序 append。
 */
import fs from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { basename, join } from 'node:path'
import { formatFromPath, toDocument, toMarkdown, toMarkdownBytes } from '@firecrawl/anydoc'
import { messageOf } from '../index.js'
import { DEFAULT_DESCRIBE_PROMPT } from './config.js'
import { extnameOfMedia, describeImageCached } from './vision.js'
import { sanitizeName, uploadsImagesDir } from './paths.js'
import { createLimiter } from './limiter.js'
import { logger } from './logger.js'
import { processText } from './text.js'

/* ═══════════════════════════════════════════════════════════════════
 * PyMuPDF 扫描 PDF 兜底
 * ═══════════════════════════════════════════════════════════════════ */

function resolvePythonCandidates(cfg: Record<string, any>): string[] {
    const list: string[] = []
    const push = (bin: unknown) => {
        if (typeof bin !== 'string' || bin.trim() === '') return
        const b = bin.trim()
        if (list.indexOf(b) < 0) list.push(b)
    }
    push(cfg?.pdfPython)
    push(process.env.DSH_OMNIFILE_PYTHON)
    if (process.platform === 'win32') {
        push('python')
        push('python3')
    } else {
        push('python3')
        push('python')
    }
    if (list.length === 0) list.push(process.platform === 'win32' ? 'python' : 'python3')
    return list
}

/** 用 Python(PyMuPDF) 把 PDF 每页渲染为 PNG（anydoc 转不出文本或 pdfScan=force 时）。 */
export async function renderPdfPagesWithPymupdf(
    filePath: string,
    candidates?: string[],
): Promise<Array<{ data: Buffer; mediaType: string; page: number }>> {
    /* 文本协议（避免二进制里出现分隔符把一张图拆成两张）：每页一行 `PDFIMG:<真实页码0基>:<base64长度>` + 一行 base64。
     * page 取真实页号 i（fitz 0-based），不再用「已产出张数」当页码（曾导致 2 页 pdf 报 3 页）。 */
    const script = [
        'import sys, base64',
        'try:',
        '    import pymupdf as fitz',
        'except Exception:',
        '    try:',
        '        import fitz',
        '    except Exception:',
        '        print("__PYMUPDF_MISSING__", file=sys.stderr)',
        '        sys.exit(3)',
        'doc = fitz.open(sys.argv[1])',
        'for i, page in enumerate(doc):',
        '    pix = page.get_pixmap(matrix=fitz.Matrix(2, 2))',
        '    data = base64.b64encode(pix.tobytes("png")).decode("ascii")',
        '    sys.stdout.write("PDFIMG:%d:%d\\n" % (i, len(data)))',
        '    sys.stdout.write(data + "\\n")',
        '    sys.stdout.flush()',
    ].join('\n')

    const bins = (candidates !== undefined && candidates.length > 0) ? candidates : resolvePythonCandidates({})
    let moduleMissingAt: string | undefined = undefined
    const spawnFailures: string[] = []
    const otherCauses: string[] = []

    for (const bin of bins) {
        const output: Array<Buffer> = []
        let meta = ''
        let spawnFailed: unknown = undefined
        try {
            await new Promise<void>((resolveRun, rejectRun) => {
                const child = spawn(bin, ['-c', script, filePath], { stdio: ['ignore', 'pipe', 'pipe'] })
                child.stdout.on('data', (chunk: Buffer) => { output.push(chunk) })
                child.stderr.on('data', (chunk: Buffer) => { meta += chunk.toString('utf8') })
                child.on('error', (err: Error) => { spawnFailed = err; rejectRun(err) })
                child.on('close', (code) => {
                    if (code !== 0 && spawnFailed === undefined && !meta.includes('__PYMUPDF_MISSING__')) {
                        rejectRun(new Error(bin + ' 退出码 ' + code + '（stderr 尾部：' + meta.slice(-300).trim() + '）'))
                        return
                    }
                    resolveRun()
                })
            })
        } catch (error) {
            spawnFailures.push(bin + ': ' + messageOf(error))
            logger.warn('pymupdf spawn failed with ' + bin + ': ' + messageOf(error) + '（尝试下一个解释器）')
            continue
        }
        if (meta.includes('__PYMUPDF_MISSING__')) {
            moduleMissingAt = moduleMissingAt ?? bin
            logger.warn('pymupdf not installed under ' + bin + '（尝试下一个解释器）')
            continue
        }
        const text = Buffer.concat(output).toString('utf8')
        const pages: Array<{ data: Buffer; mediaType: string; page: number }> = []
        const lines = text.split('\n')
        for (let k = 0; k < lines.length; k++) {
            const m = /^PDFIMG:(\d+):(\d+)$/.exec(lines[k].trim())
            if (m === null) continue
            const pageIdx = Number(m[1])
            const expectedLen = Number(m[2])
            const b64 = String(lines[k + 1] ?? '').trim()
            if (b64.length !== expectedLen) {
                logger.warn('pymupdf page frame length mismatch', { bin, page: pageIdx, expected: expectedLen, got: b64.length })
                continue
            }
            const png = Buffer.from(b64, 'base64')
            if (png.length > 0) pages.push({ data: png, mediaType: 'image/png', page: pageIdx })
            k += 1
        }
        logger.info('pymupdf render OK: python=' + bin + ' pages=' + pages.length + ' file=' + basename(filePath))
        if (pages.length === 0) {
            otherCauses.push(bin + ' 未渲染出页面（stderr 尾部：' + meta.slice(-300).trim() + '）')
            continue
        }
        return pages
    }

    if (moduleMissingAt !== undefined) {
        throw new Error('PDF 扫描页渲染所需的 PyMuPDF 未安装（解释器 ' + moduleMissingAt + ' 可用但缺少 pymupdf/fitz 模块）。'
            + '请安装：' + moduleMissingAt + ' -m pip install pymupdf；'
            + '或在设置 → DshOmniFile → PDF 扫描页中把 pdfPython 填成已装好 pymupdf 的解释器路径'
            + '（或用环境变量 DSH_OMNIFILE_PYTHON=<解释器路径> 启动 DSH）。'
            + (spawnFailures.length > 0 ? ' 其余候选：' + spawnFailures.join('；') : ''))
    }
    if (otherCauses.length > 0) throw new Error('pymupdf 渲染失败：' + otherCauses.join('；'))
    throw new Error('pymupdf 渲染失败（找不到可用 Python 解释器）：' + (spawnFailures.length > 0 ? spawnFailures.join('；') : '无候选可用'))
}

/** 判断 PDF 是否应走逐页渲染兜底：pdfScan=force 强制；auto 仅在提取不到文本/报错时。 */
export function shouldScanPdfFallback(cfg: Record<string, any>, isPdf: boolean, mdLooksUnsupported: boolean): boolean {
    if (!isPdf) return false
    const mode = String(cfg.pdfScan || 'auto').toLowerCase()
    if (mode === 'force') return true
    return mdLooksUnsupported
}

/* ═══════════════════════════════════════════════════════════════════
 * anydoc 结构化模型（Document）→ Markdown 序列化 + 内嵌图片原位替换
 * ═══════════════════════════════════════════════════════════════════ */

const LIST_MARKER: Record<string, string> = {
    bullet: '-', decimal: '1.', lowerAlpha: '1.', upperAlpha: '1.', lowerRoman: '1.', upperRoman: '1.',
}

function inlineText(inline: any): string {
    if (inline === null || typeof inline !== 'object') return ''
    switch (inline.kind) {
        case 'text': {
            const s = String(inline.text ?? '')
            const st = inline.style
            if (!st) return s
            let out = s
            if (st.code) out = '`' + out + '`'
            if (st.bold) out = '**' + out + '**'
            if (st.italic) out = '*' + out + '*'
            if (st.strike) out = '~~' + out + '~~'
            return out
        }
        case 'link': {
            const target = inline.target?.value ?? ''
            const body = (Array.isArray(inline.content) ? inline.content : []).map(inlineText).join('')
            return '[' + body + '](' + target + ')'
        }
        case 'lineBreak':
            return '\n'
        default:
            return ''
    }
}

function inlineList(inlines: any): string {
    return (Array.isArray(inlines) ? inlines : []).map(inlineText).join('')
}

/**
 * 把 anydoc 的 Document 模型序列化为 Markdown。
 * 图片 inline 在原位置调用 onImage(assetId, alt)（返回描述文本）。
 * 逐块深度优先遍历；list/table/blockQuote 内嵌的图片也会命中。
 */
export async function serializeDocument(
    document: any,
    onImage: (assetId: number | undefined, alt: string) => Promise<string>,
): Promise<string> {
    if (document === null || document === undefined) return ''
    const out: string[] = []
    const write = (text: string) => { out.push(text) }

    const describe = async (inline: any): Promise<string> => {
        const alt = String(inline?.alt ?? '')
        const source = inline?.source
        if (source?.kind === 'asset') {
            const desc = await onImage(source.assetId, alt)
            return desc !== '' ? desc : (alt !== '' ? '（图片：' + alt + '）' : '（图片）')
        }
        if (source?.kind === 'external') return '![' + alt + '](' + (source.url ?? '') + ')'
        return alt !== '' ? '（图片：' + alt + '）' : '（图片）'
    }

    const render = async (blocks: any, depth: number): Promise<void> => {
        for (const block of (Array.isArray(blocks) ? blocks : [])) {
            if (block === null || typeof block !== 'object') continue
            switch (block.kind) {
                case 'heading': {
                    const level = Math.min(6, Math.max(1, Number(block.level) || 1))
                    const parts: string[] = []
                    for (const inline of (Array.isArray(block.content) ? block.content : [])) {
                        parts.push(inline?.kind === 'image' ? await describe(inline) : inlineText(inline))
                    }
                    write('\n' + '#'.repeat(level) + ' ' + parts.join('') + '\n')
                    break
                }
                case 'paragraph': {
                    const parts: string[] = []
                    for (const inline of (Array.isArray(block.content) ? block.content : [])) {
                        parts.push(inline?.kind === 'image' ? await describe(inline) : inlineText(inline))
                    }
                    write(parts.join('') + '\n')
                    break
                }
                case 'list': {
                    const marker = LIST_MARKER[block.list?.marker] ?? '-'
                    for (const item of (Array.isArray(block.list?.items) ? block.list.items : [])) {
                        const inner: string[] = []
                        const mark = depth + 1
                        const before = out.length
                        await render(Array.isArray(item.blocks) ? item.blocks : [], mark)
                        inner.push(out.splice(before).join('').trim())
                        write('  '.repeat(depth) + marker + ' ' + inner[0] + '\n')
                    }
                    break
                }
                case 'table': {
                    write(await tableToMd(block, describe))
                    break
                }
                case 'blockQuote': {
                    const before = out.length
                    await render(Array.isArray(block.blocks) ? block.blocks : [], depth + 1)
                    const inner = out.splice(before).join('').trim()
                    write('> ' + inner.replace(/\n/g, '\n> ') + '\n')
                    break
                }
                case 'codeBlock':
                    write('\n```' + String(block.lang ?? '') + '\n' + String(block.text ?? '') + '\n```\n')
                    break
                case 'rule':
                    write('\n---\n')
                    break
                default:
                    break
            }
        }
    }

    await render(document.blocks, 0)
    return out.join('').replace(/\n{3,}/g, '\n\n').trim()
}

/** 表格 → MD（图片 inline 用 describe 替换）。 */
async function tableToMd(
    block: any,
    describe: (inline: any) => Promise<string>,
): Promise<string> {
    const grid = Array.isArray(block.table?.grid) ? block.table.grid : []
    if (grid.length === 0) return '\n'
    const rows: string[][] = []
    for (const row of grid) {
        const cells: string[] = []
        for (const slot of (Array.isArray(row) ? row : [])) {
            const cell = slot?.cell
            if (!cell) { cells.push(''); continue }
            const parts: string[] = []
            for (const b of (Array.isArray(cell.blocks) ? cell.blocks : [])) {
                if (b?.kind === 'paragraph') {
                    for (const inline of (Array.isArray(b.content) ? b.content : [])) {
                        parts.push(inline?.kind === 'image' ? await describe(inline) : inlineText(inline))
                    }
                } else {
                    parts.push(String(b.text ?? ''))
                }
            }
            cells.push(parts.join('').replace(/\n+/g, ' '))
        }
        rows.push(cells)
    }
    if (rows.length === 0) return '\n'
    const width = Math.max(...rows.map((r) => r.length), 1)
    const pad = (r: string[]) => r.concat(Array(Math.max(0, width - r.length)).fill('')).slice(0, width)
    const headerRows = Math.max(0, Number(block.table?.headerRows) || 0)
    const lines: string[] = []
    for (let i = 0; i < rows.length; i++) {
        lines.push('| ' + pad(rows[i]).join(' | ') + ' |')
        if (i === Math.min(headerRows, rows.length) - 1) lines.push('|' + pad(Array(width).fill('---')).join('|') + '|')
    }
    return '\n' + lines.join('\n') + '\n'
}

/* ═══════════════════════════════════════════════════════════════════
 * 统一入口
 * ═══════════════════════════════════════════════════════════════════ */

export interface ParseResult {
    markdown: string
    images: Array<Record<string, any>>
    textError?: string
}

/** 处理已落盘文件（图片/文档/文本/其它），返回 Markdown 文本（由调用方 writeParsedMarkdown）。 */
export async function processFile(
    ctx: any,
    cfg: Record<string, any>,
    cwd: string,
    filePath: string,
    kind: string,
    srcName: string,
    onProgress?: (patch: { stage: string; detail: string; done: number; total: number }) => void,
): Promise<ParseResult> {
    if (kind === 'image') {
        onProgress?.({ stage: 'image', detail: '正在调用多模态模型识别图片...', done: 0, total: 1 })
        const text = await describeImageCached(ctx, cfg, filePath)
        onProgress?.({ stage: 'image', detail: '识别完成', done: 1, total: 1 })
        return { markdown: text, images: [] }
    }
    if (kind === 'text') {
        onProgress?.({ stage: 'text', detail: '正在读取文本文件...', done: 0, total: 1 })
        const result = await processText(ctx, cfg, cwd, filePath, basename(filePath))
        onProgress?.({ stage: 'text', detail: '读取完成', done: 1, total: 1 })
        return { markdown: result.markdown, images: [] }
    }
    if (kind === 'doc') {
        return processDocument(ctx, cfg, cwd, filePath, srcName, onProgress)
    }
    /* 未知格式：按文本读取；读不了返回错误（由调用方记录为“无法按文本读取”）。 */
    onProgress?.({ stage: 'text', detail: '正在解析文件...', done: 0, total: 1 })
    try {
        const result = await processText(ctx, cfg, cwd, filePath, basename(filePath))
        onProgress?.({ stage: 'text', detail: '解析完成', done: 1, total: 1 })
        return { markdown: result.markdown, images: [], textError: '未知格式，已按文本读取。' }
    } catch (error) {
        throw new Error(messageOf(error) || '无法按文本读取该文件')
    }
}

/** 处理文档（含内嵌图片按位置组装 / PDF 扫描页兜底）。 */
async function processDocument(
    ctx: any,
    cfg: Record<string, any>,
    cwd: string,
    filePath: string,
    fileName: string,
    onProgress?: (patch: { stage: string; detail: string; done: number; total: number }) => void,
): Promise<ParseResult> {
    const imagesDir = uploadsImagesDir(cwd)
    const bytes = await fs.readFile(filePath)
    const fmt = typeof formatFromPath === 'function' ? formatFromPath(filePath) : undefined
    const isPdf = fmt === 'pdf'
    onProgress?.({ stage: 'doc', detail: '正在解析文档...', done: 0, total: 1 })
    logger.info('processDocument start', { file: fileName, fmt: fmt ?? 'unknown', isPdf, bytes: bytes.length })

    const savedImages: Array<Record<string, any>> = []

    /* ── 1) 结构化模型 + 内嵌图片清单（PDF 无文档模型，跳过） ── */
    let document: any = null
    let assets: Array<{ data: Buffer; mediaType: string }> = []
    if (!isPdf) {
        try {
            const doc = await toDocument(bytes, fmt ?? undefined)
            document = doc
            assets = (Array.isArray(doc?.assets) ? doc.assets : []).filter((asset: any) =>
                asset && String(asset.mediaType || '').startsWith('image/')
                && Buffer.isBuffer(asset.data) && asset.data.length > 0)
            logger.debug('toDocument assets', { file: fileName, images: assets.length })
        } catch (error) {
            logger.warn('toDocument failed（' + fileName + '）：' + messageOf(error))
        }
    }

    /* ── 2) PDF：toMarkdownBytes 直出文本；扫描页兜底 ── */
    let markdownRaw = ''
    let mdError: unknown = undefined
    if (isPdf) {
        try { markdownRaw = await toMarkdownBytes(bytes, fmt ?? undefined) } catch (error) { mdError = error }
        if (typeof markdownRaw !== 'string' || markdownRaw === '') {
            try { markdownRaw = await toMarkdown(filePath) } catch (error) { mdError = mdError ?? error }
        }
        markdownRaw = String(markdownRaw || '')

        const mdLooksUnsupported = markdownRaw === '' || mdError !== undefined
            || /unsupported|OCR|no extractable text|scanned/i.test(markdownRaw)
        if (shouldScanPdfFallback(cfg, true, mdLooksUnsupported)) {
            logger.info('scan fallback decision', { file: fileName, mdLooksUnsupported, scanMode: cfg.pdfScan })
            try {
                const pages = await renderPdfPagesWithPymupdf(filePath, resolvePythonCandidates(cfg))
                if (pages.length > 0) {
                    onProgress?.({ stage: 'image', detail: '正在识别扫描页 0/' + pages.length + '...', done: 0, total: pages.length })
                    const limit = createLimiter(cfg.concurrency || 10)
                    const results = new Array(pages.length)
                    await Promise.all(pages.map(async (img, index) => {
                        try {
                            const ext = extnameOfMedia(img.mediaType)
                            const stamp = randomUUID().slice(0, 8)
                            const base = sanitizeName(fileName).replace(/\.[^.]+$/, '')
                            const assetPath = join(imagesDir, base + '-pdf-' + stamp + '-' + (index + 1) + ext)
                            await fs.mkdir(imagesDir, { recursive: true })
                            await fs.writeFile(assetPath, img.data)
                            onProgress?.({ stage: 'image', detail: '识别扫描页 ' + (index + 1) + '/' + pages.length, done: index + 1, total: pages.length })
                            const description = await limit(() => describeImageCached(ctx, cfg, assetPath, cfg.describePrompt || DEFAULT_DESCRIBE_PROMPT))
                            results[index] = { path: assetPath, name: basename(assetPath), mediaType: img.mediaType, description, pdfPage: img.page }
                        } catch (error) {
                            logger.warn('scan page OCR failed', { file: fileName, page: index + 1, error: messageOf(error) })
                            results[index] = { path: undefined, name: 'pdf-page-' + (index + 1), mediaType: img.mediaType, error: messageOf(error) }
                        }
                    }))
                    for (const entry of results) savedImages.push(entry)
                    onProgress?.({ stage: 'image', detail: '扫描页识别完成', done: pages.length, total: pages.length })
                }
            } catch (error) {
                logger.warn('PDF 图片兜底失败（' + fileName + '）：' + messageOf(error))
            }
        }
    }

    let body = ''
    /* 非 PDF 带图文档已通过 serializeDocument 把图片原位组装进 body → 第 4 步不可再 append。 */
    let inlineAssembled = false

    /* ── 3) 非 PDF 带内嵌图片：按位置组装（并发识别 + inline 原位替换） ── */
    if (!isPdf && document !== null && assets.length > 0) {
        const limit = createLimiter(cfg.concurrency || 10)
        const assetPaths = new Map<number, { path: string; mediaType: string }>()
        const rawAssets = Array.isArray(document.assets) ? document.assets : []
        for (let index = 0; index < rawAssets.length; index++) {
            const asset = rawAssets[index]
            if (!asset || !Buffer.isBuffer(asset.data) || asset.data.length === 0 || !String(asset.mediaType || '').startsWith('image/')) continue
            const ext = extnameOfMedia(asset.mediaType)
            const stamp = randomUUID().slice(0, 8)
            const base = sanitizeName(fileName).replace(/\.[^.]+$/, '')
            const assetPath = join(imagesDir, base + '-img-' + stamp + '-' + (index + 1) + ext)
            await fs.mkdir(imagesDir, { recursive: true })
            await fs.writeFile(assetPath, asset.data)
            assetPaths.set(index, { path: assetPath, mediaType: asset.mediaType })
        }
        onProgress?.({ stage: 'image', detail: '正在识别文档内嵌图片...', done: 0, total: Math.max(1, assetPaths.size) })
        const results = new Map<number, string>()
        let doneCount = 0
        await Promise.all([...assetPaths.entries()].map(async ([index, info]) => {
            try {
                doneCount += 1
                onProgress?.({ stage: 'image', detail: '识别内嵌图片 ' + doneCount + '/' + assetPaths.size, done: doneCount, total: Math.max(1, assetPaths.size) })
                const description = await limit(() => describeImageCached(ctx, cfg, info.path, cfg.describePrompt || DEFAULT_DESCRIBE_PROMPT))
                results.set(index, description)
            } catch (error) {
                logger.warn('embedded image OCR failed', { file: fileName, index, error: messageOf(error) })
                results.set(index, '（图片识别失败：' + messageOf(error).slice(0, 200) + '）')
            }
        }))
        onProgress?.({ stage: 'image', detail: '内嵌图片识别完成，正在按位置组装...', done: assetPaths.size, total: Math.max(1, assetPaths.size) })
        let imageCounter = 0
        body = await serializeDocument(document, async (assetId, alt) => {
            if (assetId === undefined) return alt !== '' ? '（图片：' + alt + '）' : '（图片）'
            const info = assetPaths.get(assetId)
            const desc = results.get(assetId)
            imageCounter += 1
            const sizeNote = info !== undefined ? '（' + info.mediaType + '，' + (rawAssets[assetId]?.data?.length ?? 0) + ' 字节）' : ''
            const prefix = '【图片 ' + imageCounter + sizeNote + '】 '
            if (desc === undefined) return prefix + '（未能读取该图片）'
            savedImages.push({ path: info?.path, name: info ? basename(info.path) : 'image-' + imageCounter, mediaType: info?.mediaType, description: desc })
            return prefix + '\n' + desc + '\n'
        })
        if (mdError !== undefined) body += '\n\n【解析提示】anydoc 文本转换异常：' + messageOf(mdError).slice(0, 200)
        inlineAssembled = true
    } else if (!isPdf) {
        /* 无文档模型或文档无图 → toMarkdownBytes 直出 */
        try { markdownRaw = await toMarkdownBytes(bytes, fmt ?? undefined) } catch (error) { mdError = error }
        if (typeof markdownRaw !== 'string' || markdownRaw === '') {
            try { markdownRaw = await toMarkdown(filePath) } catch (error) { mdError = mdError ?? error }
        }
        body = String(markdownRaw || '')
        if (markdownRaw === '' && savedImages.length === 0 && assets.length === 0 && mdError !== undefined) {
            body = '（该文档无法解析出文本内容，文件已保存，绝对路径：' + filePath + '）'
        }
    } else {
        body = markdownRaw
    }

    /* ── 4) 有识别结果（PDF 扫描页等）但未组进正文：按序 append（req 4「按位置组装」，PDF 按页序） ── */
    if (!inlineAssembled && savedImages.length > 0) {
        const section: string[] = []
        if (body === '') {
            section.push('（该文档文本内容无法提取，已提取其中 ' + savedImages.length + ' 张图片并识别如下；文件绝对路径：' + filePath + '）')
        }
        for (let index = 0; index < savedImages.length; index++) {
            const entry = savedImages[index]
            const pageLabel = entry.pdfPage !== undefined ? '（PDF 第 ' + (Number(entry.pdfPage) + 1) + ' 页）' : ''
            const nameLabel = entry.name ? '（' + entry.name + '）' : ''
            section.push('')
            if (typeof entry.description === 'string' && entry.description !== '') {
                section.push('### 图片 ' + (index + 1) + pageLabel + nameLabel)
                section.push(String(entry.description))
            } else if (entry.error !== undefined && entry.error !== '') {
                section.push('### 图片 ' + (index + 1) + pageLabel + '（识别失败：' + String(entry.error).slice(0, 200) + '）')
            } else {
                section.push('### 图片 ' + (index + 1) + pageLabel + nameLabel)
                section.push('（未能识别该图片内容）')
            }
        }
        body = body === '' ? section.join('\n') : body + section.join('\n')
    } else if (body === '' && isPdf) {
        body = '（该文档无法解析出文本内容，文件已保存，绝对路径：' + filePath + '）'
    }
    return { markdown: body, images: savedImages, textError: mdError !== undefined ? messageOf(mdError).slice(0, 300) : undefined }
}

export { processDocument }
