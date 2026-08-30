/** 用 Python(PyMuPDF) 把 PDF 每页渲染为 PNG（anydoc 转不出文本或 pdfScan=force 时）。 */
export declare function renderPdfPagesWithPymupdf(filePath: string, candidates?: string[]): Promise<Array<{
    data: Buffer;
    mediaType: string;
    page: number;
}>>;
/** 判断 PDF 是否应走逐页渲染兜底：pdfScan=force 强制；auto 仅在提取不到文本/报错时。 */
export declare function shouldScanPdfFallback(cfg: Record<string, any>, isPdf: boolean, mdLooksUnsupported: boolean): boolean;
/**
 * 把 anydoc 的 Document 模型序列化为 Markdown。
 * 图片 inline 在原位置调用 onImage(assetId, alt)（返回描述文本）。
 * 逐块深度优先遍历；list/table/blockQuote 内嵌的图片也会命中。
 */
export declare function serializeDocument(document: any, onImage: (assetId: number | undefined, alt: string) => Promise<string>): Promise<string>;
export interface ParseResult {
    markdown: string;
    images: Array<Record<string, any>>;
    textError?: string;
}
/** 处理已落盘文件（图片/文档/文本/其它），返回 Markdown 文本（由调用方 writeParsedMarkdown）。 */
export declare function processFile(ctx: any, cfg: Record<string, any>, cwd: string, filePath: string, kind: string, srcName: string, onProgress?: (patch: {
    stage: string;
    detail: string;
    done: number;
    total: number;
}) => void): Promise<ParseResult>;
/** 处理文档（含内嵌图片按位置组装 / PDF 扫描页兜底）。 */
declare function processDocument(ctx: any, cfg: Record<string, any>, cwd: string, filePath: string, fileName: string, onProgress?: (patch: {
    stage: string;
    detail: string;
    done: number;
    total: number;
}) => void): Promise<ParseResult>;
export { processDocument };
