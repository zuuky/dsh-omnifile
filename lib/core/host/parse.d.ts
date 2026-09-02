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
