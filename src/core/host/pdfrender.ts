/**
 * PDF 分页渲染（进程内，跨平台通用）。
 *
 * 背景：早期实现通过 `npx pdf-to-png-converter` 渲染，但该包向 pdf.js 传参时漏配
 * `wasmUrl`，导致含 CCITT 传真 / JBIG2 图像（1-bit 扫描件）的 PDF 在 Node 下解码失败
 * 并静默渲染成纯白页。本模块改为进程内直接使用 `pdfjs-dist` + `@napi-rs/canvas`，
 * 并正确配置 `wasmUrl / cMapUrl / standardFontDataUrl`：
 *  - pdf.js v6 的 1-bit（CCITT/JBIG2）解码依赖 wasm 或 JS 兜底（jbig2.wasm /
 *    jbig2_nowasm_fallback.js），必须给出 `wasmUrl`（指向包内 `wasm/` 目录）；
 *  - `cmaps/` 用于 CID 字体，`standard_fonts/` 用于标准 14 字体回退。
 *
 * 依赖均为跨平台预编译（pdfjs-dist 纯 JS；@napi-rs/canvas 各平台预构建），
 * Windows / macOS / Linux 通用，无需本机预装任何工具。
 */
import { createCanvas } from '@napi-rs/canvas'
import fs from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const require = createRequire(import.meta.url)

/** 渲染默认缩放倍率（输出 ≈ 2× 屏幕分辨率，兼顾清晰度与体积）。 */
export const PDF_RENDER_DEFAULT_SCALE = 2

/** 单页像素上限防护（约 8k×8k），避免超大页面拖垮内存。 */
const MAX_CANVAS_PIXELS = 64_000_000

export interface RenderPdfPagesOptions {
    /** 单次操作超时（毫秒）；缺省不限制。 */
    timeoutMs?: number
    /** 取消信号：页与页之间检查，中止时间片内的长渲染。 */
    signal?: AbortSignal
    /** 渲染缩放倍率，至少 1。 */
    scale?: number
}

/** pdfjs-dist 包根目录（从入口文件反推，兼容 npm / pnpm 各自的产物布局）。 */
function pdfjsPackageRoot(): string {
    const entry = require.resolve('pdfjs-dist/legacy/build/pdf.mjs')
    /* .../pdfjs-dist/legacy/build/pdf.mjs -> 往上级三级即包根 */
    return path.resolve(entry, '../..', '..')
}

/** 把本机目录转成 pdf.js 需要的带尾斜杠 file:// URL（Windows 盘符由 Node 转换）。 */
function dirUrl(dir: string): string {
    const withSep = dir.endsWith(path.sep) || dir.endsWith('/') ? dir : dir + path.sep
    return pathToFileURL(withSep).href
}

/* pdf.js 类型入口与 Worker 模块均未在类型层声明，按 any 处理（运行时由 Node 解析）。 */
let pdfjsPromise: Promise<any> | undefined
function loadPdfjs(): Promise<any> {
    if (pdfjsPromise === undefined) {
        pdfjsPromise = import(pathToFileURL(require.resolve('pdfjs-dist/legacy/build/pdf.mjs')).href)
    }
    return pdfjsPromise
}

function abortError(): Error {
    const e = new Error('PDF 渲染已取消')
    e.name = 'AbortError'
    return e
}

async function failIfAborted(signal?: AbortSignal): Promise<void> {
    if (signal !== undefined && signal.aborted) {
        throw abortError()
    }
}

/** 带超时的 Promise 包装（超时仅中断等待，不实际中止 pdf.js 内部任务）。 */
function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
    if (timeoutMs <= 0) return promise
    let timer: NodeJS.Timeout | undefined
    return new Promise<T>((resolve, reject) => {
        timer = setTimeout(() => reject(new Error('PDF 渲染超时（' + timeoutMs + 'ms）')), timeoutMs)
        promise.then(
            (value) => { if (timer !== undefined) clearTimeout(timer); resolve(value) },
            (error) => { if (timer !== undefined) clearTimeout(timer); reject(error) },
        )
    })
}

/** 渲染单页为 PNG 文件。 */
async function renderOnePage(
    pdfjs: any,
    doc: any,
    pageNumber: number,
    scale: number,
    outPath: string,
    timeoutMs: number,
): Promise<void> {
    const page = await doc.getPage(pageNumber)
    try {
        const viewport = page.getViewport({ scale })
        const width = Math.floor(viewport.width)
        const height = Math.floor(viewport.height)
        if (width <= 0 || height <= 0) {
            throw new Error('页面 ' + pageNumber + ' 尺寸无效：' + width + 'x' + height)
        }
        if (width * height > MAX_CANVAS_PIXELS) {
            throw new Error('页面 ' + pageNumber + ' 超出像素上限（' + width + 'x' + height + '）')
        }
        const canvas = createCanvas(width, height)
        try {
            const context = canvas.getContext('2d')
            await withTimeout(page.render({ canvasContext: context, viewport, canvas }).promise, timeoutMs)
            const png = canvas.toBuffer('image/png')
            await fs.writeFile(outPath, png)
        } finally {
            try { (canvas as any).dispose?.() } catch { /* 忽略释放失败 */ }
        }
    } finally {
        page.cleanup()
    }
}

interface OpenedPdf {
    pdfjs: any
    doc: any
    task: any
}

/** 读取并打开 PDF（统一 getDocument 配置：wasmUrl / cMapUrl / 标准字体目录），调用方负责 task.destroy()。 */
async function openPdf(filePath: string, opts: RenderPdfPagesOptions): Promise<OpenedPdf> {
    const pdfjs = await loadPdfjs()
    const data = await fs.readFile(filePath)
    const root = pdfjsPackageRoot()
    const task = pdfjs.getDocument({
        data: new Uint8Array(data),
        wasmUrl: dirUrl(path.join(root, 'wasm')),
        cMapUrl: dirUrl(path.join(root, 'cmaps')),
        cMapPacked: true,
        standardFontDataUrl: dirUrl(path.join(root, 'standard_fonts')),
        verbosity: 0,
    })
    await failIfAborted(opts.signal)
    const doc: any = await withTimeout(task.promise, Math.max(0, Number(opts.timeoutMs) || 0))
    return { pdfjs, doc, task }
}

/**
 * 把 PDF 每页渲染为 PNG 写进 outDir，返回按页序排列的 PNG 绝对路径。
 * 输出命名 `<输入名>_page_<n>.png`，与早期 npx 方案保持一致。
 * 单页失败不拖垮整体：只要有产出页即成功；所有页都失败才抛错。
 */
export async function renderPdfPages(
    filePath: string,
    outDir: string,
    opts: RenderPdfPagesOptions = {},
): Promise<string[]> {
    const scale = Math.max(1, Number(opts.scale) || PDF_RENDER_DEFAULT_SCALE)
    const timeoutMs = Math.max(0, Number(opts.timeoutMs) || 0)
    const { pdfjs, doc, task } = await openPdf(filePath, opts)
    try {
        await fs.mkdir(outDir, { recursive: true })
        const base = path.basename(filePath, path.extname(filePath))
        const outPaths: string[] = []
        let lastError: unknown = undefined
        for (let n = 1; n <= doc.numPages; n++) {
            await failIfAborted(opts.signal)
            const png = path.join(outDir, base + '_page_' + n + '.png')
            try {
                await renderOnePage(pdfjs, doc, n, scale, png, timeoutMs)
                outPaths.push(png)
            } catch (error) {
                lastError = error
                // 部分页失败可接受，继续渲染其余页
            }
        }
        if (outPaths.length === 0) {
            throw new Error('PDF 渲染失败：所有页面均无法渲染' + (lastError !== undefined ? '（' + String(lastError) + '）' : ''))
        }
        return outPaths
    } finally {
        try { await task.destroy() } catch { /* 忽略清理失败 */ }
    }
}

/**
 * 检测 PDF 页面中是否含位图（外部图片 XObject / 内联图片 / JPEG 直通）。
 * 智能闸门：anydoc 虽能提出文字，但只要页面含位图仍需走渲染+OCR 兜底，
 * 避免图文混排或贴图内容被静默丢弃；纯矢量内容不计为位图。
 * 命中即提前返回（不渲染、不生成像素）。
 */
export async function pdfHasRasterImages(
    filePath: string,
    opts: RenderPdfPagesOptions = {},
): Promise<boolean> {
    const { pdfjs, doc, task } = await openPdf(filePath, opts)
    const { OPS } = pdfjs
    try {
        for (let n = 1; n <= doc.numPages; n++) {
            await failIfAborted(opts.signal)
            const page = await doc.getPage(n)
            try {
                const opList: any = await withTimeout(page.getOperatorList(), Math.max(0, Number(opts.timeoutMs) || 0))
                for (let i = 0; i < opList.fnArray.length; i++) {
                    const fn = opList.fnArray[i]
                    if (fn === OPS.paintImageXObject
                        || fn === OPS.paintInlineImageXObject
                        || fn === OPS.paintJpegXObject) {
                        return true
                    }
                }
            } finally {
                page.cleanup()
            }
        }
        return false
    } finally {
        try { await task.destroy() } catch { /* 忽略清理失败 */ }
    }
}
