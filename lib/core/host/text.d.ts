/** 统计字符串中的替换字符（U+FFFD）个数。 */
declare function countReplacement(text: string): number;
/** 用 TextDecoder 解码（label 不可用时返回 null，由调用方降级）。 */
declare function decodeWith(label: string, bytes: Uint8Array): string | null;
/** UTF-32 手工解码（Node 的 TextDecoder 不支持 utf-32le/utf-32be）。 */
declare function utf32Decode(bytes: Uint8Array, be: boolean): string;
/**
 * 无 BOM 的 UTF-16 检测：统计 2 字节单元里 NUL 字节的奇/偶对齐。
 *  - UTF-16LE：ASCII 字符编码为 [低位, 0x00]，NUL 落在奇数位；
 *  - UTF-16BE：ASCII 字符编码为 [0x00, 高位]，NUL 落在偶数位；
 *  - 严格模式要求 ≥8 个可打印 ASCII 对且对齐占比 ≥80%，避免误伤 UTF-8/GBK。
 */
declare function tryUtf16NoBom(bytes: Uint8Array): string | null;
/**
 * 将文件字节解码为文本。按 BOM 优先识别编码，避免把文本误判为二进制：
 * UTF-8/16/32 BOM、无 BOM UTF-16 识别、UTF-8 优先、替换字符过多回退 GB18030。
 */
declare function decodeText(bytes: Uint8Array): string;
/** 极简 HTML → 可读文本：去 script/style，剥标签，还原常用实体并收拢空白。 */
declare function htmlToText(raw: unknown): string;
/**
 * 判断文件内容是否更像二进制而非文本（以「解码后的文本」为主判据，避免 UTF-8/GBK 多字节误判）。
 */
declare function isBinaryish(bytes: Uint8Array, decoded?: string): boolean;
/**
 * 解析纯文本格式（json/txt/md/html/shtml）：直接解码为文字，不经过 anydoc。
 * JSON 尝试美化；HTML 剥标签。全文保留不截断。
 */
declare function processText(ctx: any, cfg: Record<string, any>, cwd: string, filePath: string, fileName: string): Promise<{
    markdown: string;
    images: never[];
    truncated: boolean;
}>;
export { countReplacement, decodeWith, utf32Decode, tryUtf16NoBom, decodeText, htmlToText, isBinaryish, processText, };
