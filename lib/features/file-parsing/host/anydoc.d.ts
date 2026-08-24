/**
 * 用 Python(PyMuPDF) 把 PDF 每页渲染为 PNG——当 anydoc 转不出文本（pdfScan=auto）
 * 或强制逐页渲染（pdfScan=force）时的兜底。
 * 旧实现只 spawn 'python'：Linux 常见只有 python3，spawn 直接 ENOENT → 一张都渲染不出，
 * 表现为「扫描件一个图都没有/只有第一个」。这里按平台依次尝试 python/python3 并记录实际使用；
 * 若解释器存在但没装 pymupdf，报错会明确给出「请安装 PyMuPDF」与可操作命令（此前把最终原因
 * 误报成备用解释器 ENOENT，非常误导）。
 */
declare function renderPdfPagesWithPymupdf(filePath: string, candidates?: string[]): Promise<Array<{
    data: Buffer;
    mediaType: string;
    page: number;
}>>;
/** 判断 PDF 是否应走逐页渲染兜底：pdfScan=force 强制；auto 仅在提取不到文本/报错时。 */
declare function shouldScanPdfFallback(cfg: Record<string, any>, isPdf: boolean, mdLooksUnsupported: boolean): boolean;
/**
 * 纯扫描/纯图片 PDF 的多模态兜底：anydoc 转不出文本（或 pdfScan=force）时，
 * 用 PyMuPDF 把每页渲染为 PNG，交给多模态模型逐页识别（不依赖任何 PDF 解析库的图片提取，
 * PyMuPDF 是唯一兜底通道）。
 */
declare function describePdfFallback(cfg: Record<string, any>, filePath: string): Promise<{
    images: Array<{
        data: Buffer;
        mediaType: string;
        page: number;
    }>;
    errors: string[];
    source?: string;
}>;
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
declare function processDocument(ctx: any, cfg: Record<string, any>, cwd: string, filePath: string, fileName: string, limitImages?: number, onProgress?: (patch: {
    stage: string;
    detail: string;
    done: number;
    total: number;
}) => void): Promise<{
    markdown: string;
    images: Array<Record<string, any>>;
    truncated: boolean;
    textError?: string;
}>;
export { renderPdfPagesWithPymupdf, describePdfFallback, processDocument, shouldScanPdfFallback };
