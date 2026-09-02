/**
 * 解析纯文本格式（json/txt/md/html/shtml）：直接解码为文字，不经过 anydoc。
 * JSON 尝试美化；HTML 剥标签。全文保留不截断。
 */
declare function processText(filePath: string, fileName: string): Promise<{
    markdown: string;
    images: never[];
    truncated: boolean;
}>;
export { processText };
