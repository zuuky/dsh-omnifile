export interface CliResult {
    code: number;
    stdout: string;
    stderr: string;
}
/** 拼接 npx 调用参数（纯函数，便于测试）：npx -y <pkg> <args...>。 */
export declare function npxArgs(rest: string[]): string[];
/**
 * spawn 执行命令并收集输出；超时/外部信号中止会 kill 子进程。
 * Windows 下用 npx.cmd（批处理），shell:true 由 Node 负责正确处理参数引号。
 */
export declare function runCli(command: string, args: string[], opts?: {
    timeoutMs?: number;
    signal?: AbortSignal;
    cwd?: string;
}): Promise<CliResult>;
/** 运行 npx 命令（npx -y <args...>），返回 stdout；非 0 退出码抛错。 */
export declare function npxRun(rest: string[], opts?: {
    timeoutMs?: number;
    signal?: AbortSignal;
    cwd?: string;
    label?: string;
}): Promise<string>;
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
/**
 * pdf-to-png-converter：把 PDF 每页渲染为 PNG 写进 outDir，返回按页序排列的 PNG 绝对路径。
 * 输出文件命名为 <输入名>_page_<n>.png（pdfjs + @napi-rs/canvas，跨平台免编译，npx 可直接跑）。
 */
export declare function renderPdfPages(filePath: string, outDir: string, opts?: {
    timeoutMs?: number;
    signal?: AbortSignal;
    scale?: number;
    cwd?: string;
}): Promise<string[]>;
