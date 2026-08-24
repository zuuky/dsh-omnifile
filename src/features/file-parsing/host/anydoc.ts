/**
 * 用 @firecrawl/anydoc 解析文档 + 纯扫描 PDF 的 PyMuPDF 兜底。
 */
import { formatFromPath, toDocument, toMarkdown, toMarkdownBytes } from '@firecrawl/anydoc'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import { basename, join } from 'node:path'
import { messageOf } from '../../../core/index.js'
import { DEFAULT_DESCRIBE_PROMPT } from '../../../core/host/config.js'
import { extnameOfMedia, describeImageCached } from '../../vision/host/describe.js'
import { sanitizeName, uploadsImagesDir } from '../../../core/host/paths.js'
import { createLimiter } from '../../../core/host/limiter.js'
import { logger } from '../../../core/host/logger.js'

/* ═══════════════════════════════════════════════════════════════════
 * 纯扫描/纯图片 PDF 兜底：anydoc 转不出文本时，用 Python(PyMuPDF) 把每页
 * 渲染为 PNG，交给多模态模型逐页识别（纯 JS 提取器已弃用，PyMuPDF 为唯一兜底）。
 * ═══════════════════════════════════════════════════════════════════ */

/**
 * 解析候选 Python 解释器（按优先级）：
 *  1) 配置 pdfPython（设置页可填已装好 pymupdf 的解释器绝对路径）；
 *  2) 环境变量 DSH_OMNIFILE_PYTHON（容器/无 GUI 场景，不依赖设置）；
 *  3) 平台默认：Linux 常只有 python3（先试），Windows 常只有 python（先试），再加对方兜底。
 * 去重后返回。
 */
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

/**
 * 用 Python(PyMuPDF) 把 PDF 每页渲染为 PNG——当 anydoc 转不出文本（pdfScan=auto）
 * 或强制逐页渲染（pdfScan=force）时的兜底。
 * 旧实现只 spawn 'python'：Linux 常见只有 python3，spawn 直接 ENOENT → 一张都渲染不出，
 * 表现为「扫描件一个图都没有/只有第一个」。这里按平台依次尝试 python/python3 并记录实际使用；
 * 若解释器存在但没装 pymupdf，报错会明确给出「请安装 PyMuPDF」与可操作命令（此前把最终原因
 * 误报成备用解释器 ENOENT，非常误导）。
 */
async function renderPdfPagesWithPymupdf(filePath: string, candidates?: string[]): Promise<Array<{ data: Buffer; mediaType: string; page: number }>> {
    const script = [
        'import sys',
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
        '    print("__PAGE__%d__" % i, file=sys.stderr)',  // 页面标记只走 stderr，避免污染二进制 stdout
        '    sys.stdout.buffer.write(b"PDFIMG:" + pix.tobytes("png"))',
        '    sys.stdout.buffer.flush()',
        'sys.stdout.buffer.flush()',
    ].join('\n')

    const bins = (candidates !== undefined && candidates.length > 0) ? candidates : resolvePythonCandidates({})
    /* 错误聚合：pymupdf 缺失是「可操作主因」，spawn 失败是环境问题（解释器不存在/权限等）。 */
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
                child.stdout.on('data', (chunk: Buffer) => {
                    output.push(chunk)
                })
                child.stderr.on('data', (chunk: Buffer) => {
                    meta += chunk.toString('utf8')
                })
                child.on('error', (err: Error) => {
                    spawnFailed = err
                    rejectRun(err)
                })
                child.on('close', (code) => {
                    if (code !== 0 && spawnFailed === undefined && !meta.includes('__PYMUPDF_MISSING__')) {
                        /* 非零退出但没 spawn 失败：把退出码与 stderr 尾部汇总进错误。 */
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
        const outputBuf = Buffer.concat(output)
        const marker = 'PDFIMG:'
        const markerBuf = Buffer.from(marker, 'latin1')
        const pages: Array<{ data: Buffer; mediaType: string; page: number }> = []
        let idx = 0
        while (idx < outputBuf.length) {
            const pos = outputBuf.indexOf(markerBuf, idx)
            if (pos < 0) break
            const start = pos + markerBuf.length
            const next = outputBuf.indexOf(markerBuf, start)
            const end = next < 0 ? outputBuf.length : next
            const png = outputBuf.subarray(start, end)
            if (png.length > 0) pages.push({ data: Buffer.from(png), mediaType: 'image/png', page: pages.length + 1 })
            idx = end
        }
        logger.info('pymupdf render OK: python=' + bin + ' pages=' + pages.length + ' file=' + basename(filePath))
        if (pages.length === 0) {
            otherCauses.push(bin + ' 未渲染出页面（stderr 尾部：' + meta.slice(-300).trim() + '）')
            continue
        }
        return pages
    }

    /* 全部失败：优先报「可操作的主因」。 */
    if (moduleMissingAt !== undefined) {
        throw new Error('PDF 扫描页渲染所需的 PyMuPDF 未安装（解释器 ' + moduleMissingAt + ' 可用但缺少 pymupdf/fitz 模块）。'
            + '请安装：' + moduleMissingAt + ' -m pip install pymupdf；'
            + '或在设置 → DshOmniFile → PDF 扫描页中把 pdfPython 填成已装好 pymupdf 的解释器路径'
            + '（或用环境变量 DSH_OMNIFILE_PYTHON=<解释器路径> 启动 DSH）。'
            + (spawnFailures.length > 0 ? ' 其余候选：' + spawnFailures.join('；') : ''))
    }
    if (otherCauses.length > 0) {
        throw new Error('pymupdf 渲染失败：' + otherCauses.join('；'))
    }
    throw new Error('pymupdf 渲染失败（找不到可用 Python 解释器）：' + (spawnFailures.length > 0 ? spawnFailures.join('；') : '无候选可用'))
}

/** 判断 PDF 是否应走逐页渲染兜底：pdfScan=force 强制；auto 仅在提取不到文本/报错时。 */
function shouldScanPdfFallback(cfg: Record<string, any>, isPdf: boolean, mdLooksUnsupported: boolean): boolean {
    if (!isPdf) return false
    const mode = String(cfg.pdfScan || 'auto').toLowerCase()
    if (mode === 'force') return true
    return mdLooksUnsupported
}

/**
 * 纯扫描/纯图片 PDF 的多模态兜底：anydoc 转不出文本（或 pdfScan=force）时，
 * 用 PyMuPDF 把每页渲染为 PNG，交给多模态模型逐页识别（不依赖任何 PDF 解析库的图片提取，
 * PyMuPDF 是唯一兜底通道）。
 */
async function describePdfFallback(cfg: Record<string, any>, filePath: string): Promise<{ images: Array<{ data: Buffer; mediaType: string; page: number }>; errors: string[]; source?: string }> {
    const errors: string[] = []
    /* 候选解释器：配置/环境优先（见 resolvePythonCandidates）。 */
    const candidates = resolvePythonCandidates(cfg)
    try {
        const pages = await renderPdfPagesWithPymupdf(filePath, candidates)
        if (pages.length > 0) return { images: pages, errors: [], source: 'pymupdf' as string }
        errors.push('pymupdf 未渲染出页面')
    } catch (error) {
        logger.warn('pymupdf 渲染失败（' + filePath + '）：' + messageOf(error))
        errors.push('pymupdf 渲染失败：' + messageOf(error))
    }
    return { images: [], errors }
}

/**
 * 用 @firecrawl/anydoc 解析文档。要点（对照 anydoc 0.1.9 API）：
 * - toMarkdownBytes(bytes, format) 对所有格式（含 PDF）都能转 Markdown；
 * - toDocument(bytes, format) 返回 Document.assets（内嵌图片字节），但 PDF 不支持（仅 Markdown 直出）；
 * - formatFromPath 识别格式并显式传给上面两个函数（CSV 等无签名的格式必须显式命名）；
 * - 任一步失败都容错降级，绝不因"含图片/无法转换"而整体报错：文本拿不到就只描述内嵌图片，
 *   图片描述失败只记录该图片错误，都不会中断整份文档的解析。
 * - 不设上限：文档 Markdown 全文保留（不截断），内嵌图片/扫描页全部交给多模态识别（按 concurrency 排队）。
 * - 日志覆盖每个决策点（格式 / toDocument assets / toMarkdown 长度与错误 / 是否走扫描兜底 /
 *   每张图片落盘与识别结果），Linux 上跑一次即可从宿主线日【dsh-omnifile】定位问题。
 */
async function processDocument(
    ctx: any,
    cfg: Record<string, any>,
    cwd: string,
    filePath: string,
    fileName: string,
    /* 已废弃：不再限制图片数量（保留参数仅为调用方签名兼容）。 */
    limitImages?: number,
    onProgress?: (patch: { stage: string; detail: string; done: number; total: number }) => void,
): Promise<{ markdown: string; images: Array<Record<string, any>>; truncated: boolean; textError?: string }> {
    const imagesDir = uploadsImagesDir(cwd)
    const bytes = await fs.readFile(filePath)
    const fmt = typeof formatFromPath === 'function' ? formatFromPath(filePath) : undefined
    const isPdf = fmt === 'pdf'
    onProgress?.({ stage: 'doc', detail: '正在解析文档...', done: 0, total: 1 })
    logger.info('processDocument start', { file: fileName, fmt: fmt ?? 'unknown', isPdf, bytes: bytes.length })
    const scanMode = String(cfg.pdfScan || 'auto').toLowerCase()

    // 1) 文档模型 + 内嵌图片（PDF 无文档模型，跳过）
    let assets: any[] = []
    if (!isPdf) {
        try {
            const document = await toDocument(bytes, fmt ?? undefined)
            assets = Array.isArray(document?.assets) ? document.assets : []
            logger.debug('toDocument assets', { file: fileName, count: assets.length, imageLike: assets.filter((a: any) => String(a.mediaType || '').startsWith('image/')).length })
        } catch (error) {
            logger.warn('toDocument failed（' + fileName + '）：' + messageOf(error))
        }
    }

    // 2) Markdown：优先 toMarkdownBytes（字节 → Markdown，含 PDF），失败回退 toMarkdown(path)
    let markdownRaw = ''
    let mdError: unknown = undefined
    try {
        markdownRaw = await toMarkdownBytes(bytes, fmt ?? undefined)
    } catch (error) {
        mdError = error
    }
    if (typeof markdownRaw !== 'string' || markdownRaw === '') {
        try {
            markdownRaw = await toMarkdown(filePath)
        } catch (error) {
            mdError = mdError ?? error
        }
    }
    markdownRaw = String(markdownRaw || '')
    logger.info('toMarkdownBytes result', { file: fileName, len: markdownRaw.length, mdError: mdError !== undefined ? messageOf(mdError).slice(0, 200) : undefined })

    // 图片识别结果统一收集（PDF 兜底图片 + anydoc 内嵌图片）
    const savedImages: Array<Record<string, any>> = []

    // 2.5) 扫描页兜底：
    //      - pdfScan=force：任何 PDF 都逐页渲染识别（适合「图文混排/扫描+文字共存」的文件——
    //        anydoc 能抽出部分文字时 markdown 非空，auto 模式下 mdLooksUnsupported=false 就不会触发
    //        渲染，扫描页会整批丢失）；
    //      - pdfScan=auto（默认）：仅当 Markdown 失败/空/像扫描时才渲染。
    const mdLooksUnsupported = markdownRaw === ''
        || mdError !== undefined
        || /unsupported|OCR|no extractable text|scanned/i.test(markdownRaw)
    const doPdfScan = shouldScanPdfFallback(cfg, isPdf, mdLooksUnsupported)
    logger.info('scan fallback decision', { file: fileName, isPdf, mdLooksUnsupported, scanMode, doPdfScan, pythonCandidates: resolvePythonCandidates(cfg) })
    if (isPdf && doPdfScan) {
        try {
            const fallback = await describePdfFallback(cfg, filePath)
            if (fallback.images.length > 0) {
                /* 不设页数上限：扫描 PDF 全部页都渲染并交给多模态识别（按 cfg.concurrency 排队）。
                 * 注意 Linux「只有第一个 image」的常见诱因：renderPdfPagesWithPymupdf 用到了 python3
                 * （旧代码只有 python）。这里保留每页独立的 UUID 命名 + 按页序索引，多页不互相覆盖。 */
                const chosen = fallback.images
                logger.info('scan fallback pages to OCR', { file: fileName, pages: chosen.length })
                const limitPdf = createLimiter(cfg.concurrency || 1)
                /* 并行识别完成顺序不定，必须按 index（=页码顺序）对齐收集后再拼装，保证扫描件页序不乱。 */
                const pdfResults = new Array(chosen.length)
                await Promise.all(chosen.map(async (img, index) => {
                    try {
                        const ext = img.mediaType === 'image/jpeg' ? '.jpg' : '.png'
                        const stamp = randomUUID().slice(0, 8)
                        const base = sanitizeName(fileName).replace(/\.[^.]+$/, '')
                        const assetPath = join(imagesDir, base + '-pdf-' + stamp + '-' + (index + 1) + ext)
                        await fs.mkdir(imagesDir, { recursive: true })
                        await fs.writeFile(assetPath, img.data)
                        logger.debug('scan page saved', { file: fileName, page: index + 1, assetPath })
                        onProgress?.({ stage: 'image', detail: '识别扫描页 ' + (index + 1) + '/' + chosen.length, done: index + 1, total: chosen.length })
                        const description = await limitPdf(() => describeImageCached(ctx, cfg, assetPath, cfg.describePrompt || DEFAULT_DESCRIBE_PROMPT))
                        pdfResults[index] = {
                            path: assetPath,
                            name: basename(assetPath),
                            mediaType: img.mediaType,
                            description,
                            pdfPage: img.page,
                        }
                    } catch (error) {
                        logger.warn('scan page OCR failed', { file: fileName, page: index + 1, error: messageOf(error) })
                        pdfResults[index] = {
                            path: undefined,
                            name: 'pdf-page-' + (index + 1),
                            mediaType: img.mediaType,
                            error: messageOf(error),
                        }
                    }
                }))
                for (const entry of pdfResults) savedImages.push(entry)
            }
        } catch (error) {
            logger.warn('PDF 图片兜底失败（' + fileName + '）：' + messageOf(error))
        }
    }

    // 3) 提取并识别内嵌图片（单独保存到 uploads/images/，交给多模态模型；不设数量上限）
    const limit = createLimiter(cfg.concurrency || 1)
    const candidates = assets.filter((asset: any) => {
        const mt = String(asset.mediaType || '').toLowerCase()
        return mt.startsWith('image/') && Buffer.isBuffer(asset.data) && asset.data.length > 0
    })
    const chosen = candidates
    logger.debug('embedded images to describe', { file: fileName, count: chosen.length })
    /* 保持文档内嵌图片原有顺序：并行识别后按索引对齐再拼装。 */
    const imageResults = new Array(chosen.length)
    await Promise.all(chosen.map(async (asset: any, index: number) => {
        try {
            const ext = extnameOfMedia(asset.mediaType)
            const stamp = randomUUID().slice(0, 8)
            const base = sanitizeName(fileName).replace(/\.[^.]+$/, '')
            const assetPath = join(imagesDir, base + '-' + stamp + '-' + (index + 1) + ext)
            await fs.mkdir(imagesDir, { recursive: true })
            await fs.writeFile(assetPath, asset.data)
            logger.debug('embedded image saved', { file: fileName, index: index + 1, assetPath })
            onProgress?.({ stage: 'image', detail: '识别内嵌图片 ' + (index + 1) + '/' + chosen.length, done: index + 1, total: chosen.length })
            const description = await limit(() => describeImageCached(ctx, cfg, assetPath, cfg.describePrompt || DEFAULT_DESCRIBE_PROMPT))
            imageResults[index] = { path: assetPath, name: basename(assetPath), mediaType: asset.mediaType, description }
        } catch (error) {
            logger.warn('embedded image OCR failed', { file: fileName, index: index + 1, error: messageOf(error) })
            imageResults[index] = {
                path: undefined,
                name: 'image-' + (index + 1),
                mediaType: asset.mediaType,
                error: messageOf(error),
            }
        }
    }))
    for (const entry of imageResults) savedImages.push(entry)

    // 4) 组装最终文本：Markdown 全文（不截断，交由大模型上下文长度自行处理）+ 内嵌图片识别结果
    let body = ''
    if (markdownRaw !== '') {
        body = markdownRaw
    } else if (savedImages.length > 0) {
        body = '（该文档文本内容无法提取，已提取其中 ' + savedImages.length + ' 张图片并识别如下；文件绝对路径：' + filePath + '）'
    } else {
        body = '（该文档无法解析出文本内容，文件已保存，绝对路径：' + filePath + '）'
    }
    const textError = mdError !== undefined ? messageOf(mdError).slice(0, 300) : undefined
    if (textError !== undefined) {
        body += '\n\n【解析提示】文本转换未成功：' + textError + '（内容可能仍包含图片，见下方识别结果）'
    }
    if (savedImages.length > 0) {
        const imageSection = savedImages.map((img, i) => {
            if (img.error !== undefined) return '- 图片 ' + (i + 1) + '：识别失败（' + img.error + '）'
            const pageTag = img.pdfPage !== undefined ? '（PDF 第 ' + img.pdfPage + ' 页）' : ''
            return '- 图片 ' + (i + 1) + pageTag + '（' + img.name + '）：' + img.description
        }).join('\n')
        body += '\n\n【文档内嵌图片识别结果】\n' + imageSection
    }
    logger.info('processDocument done', { file: fileName, savedImages: savedImages.length, okImages: savedImages.filter((i: any) => i.error === undefined).length, bodyLen: body.length })
    return { markdown: body, images: savedImages, truncated: false, textError }
}

export { renderPdfPagesWithPymupdf, describePdfFallback, processDocument, shouldScanPdfFallback }
