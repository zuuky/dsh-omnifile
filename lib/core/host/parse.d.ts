/** PDF 扫描页兜底策略：auto=anydoc 提取不到文本或页面含位图时逐页渲染识别；force=总是渲染逐页识别。 */
declare function shouldScanPdfFallback(cfg: Record<string, any>, isPdf: boolean, mdLooksUnsupported: boolean, hasRasterImages?: boolean): boolean;
/** 数值感知排序：image2.png 排在 image10.png 前（与 Office 媒体命名习惯一致）。 */
declare function naturalCompare(a: string, b: string): number;
/** docx：按 document.xml 中 <a:blip r:embed="rId…"> 的文档顺序返回媒体文件相对路径。 */
declare function docxEmbeddedImageOrder(documentXml: string, relsXml: string): string[];
export interface ParseResult {
    markdown: string;
    images: Array<{
        path?: string;
        name?: string;
        mediaType?: string;
        description?: string;
        pdfPage?: number;
        error?: string;
    }>;
    textError?: string;
}
/** 统一入口：图片→多模态；文档→npx anydoc + 扫描页兜底；文本→直读；未知→按文本尝试。 */
export declare function processFile(ctx: any, cfg: Record<string, any>, cwd: string, filePath: string, kind: string, srcName: string, onProgress?: (patch: {
    stage: string;
    detail: string;
    done: number;
    total: number;
}) => void, signal?: AbortSignal): Promise<ParseResult>;
/** 文档解析：npx anydoc 提取 Markdown；扫描 PDF 逐页渲染后多模态识别按页序组装。 */
declare function processDocument(ctx: any, cfg: Record<string, any>, cwd: string, filePath: string, fileName: string, onProgress?: (patch: {
    stage: string;
    detail: string;
    done: number;
    total: number;
}) => void, signal?: AbortSignal): Promise<ParseResult>;
export { processDocument, shouldScanPdfFallback, docxEmbeddedImageOrder, naturalCompare };
