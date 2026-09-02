/** anydoc CLI：把文档（doc/docx/odt/pdf/ppt/pptx/rtf/epub/xlsx...）转成 Markdown 输出。 */
export declare function anydocToMarkdown(filePath: string, opts?: {
    timeoutMs?: number;
    signal?: AbortSignal;
}): Promise<string>;
/**
 * extract-zip：把 zip 压缩包（docx/pptx/xlsx/odt/epub 等文档格式）解压到绝对路径 outDir，
 * 用于提取文档内嵌图片。
 */
export declare function extractZip(filePath: string, outDir: string, opts?: {
    timeoutMs?: number;
    signal?: AbortSignal;
}): Promise<void>;
