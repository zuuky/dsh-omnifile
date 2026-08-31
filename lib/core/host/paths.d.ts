/** 会话工作区 uploads 目录（文件落盘/图片落盘共用）。 */
declare function uploadsDir(cwd: string): string;
/** 会话工作区 uploads/images 目录（文档内嵌图片/PDF 扫描页落盘共用）。 */
declare function uploadsImagesDir(cwd: string): string;
declare function sessionCwd(ctx: any, sessionId: string): Promise<string>;
declare function assertWorkspacePath(cwd: string, rawPath: unknown): string;
/** 文件名清洗（与 /api/omnifile/save 落盘名一致）。 */
declare function sanitizeName(name: string): string;
/**
 * 由源文件路径推导解析结果路径（<workspace>/uploads/<源文件名>.md）。
 * 源文件名默认取源文件 basename，也可显式传入原始文件名（./process 收到 body.name 时）。
 * 形态统一为「{源文件名}.md」，便于大模型直接对保存路径触发 read 工具。
 */
declare function parsedMarkdownPath(cwd: string, sourcePath: string, sourceName?: string): string;
/** 把解析出的 Markdown 落盘到 <uploads>/<源文件名>.md，供折叠卡片懒加载与大模型 read。 */
declare function writeParsedMarkdown(cwd: string, sourcePath: string, markdown: string, sourceName?: string): Promise<string | undefined>;
export { uploadsDir, uploadsImagesDir, sessionCwd, assertWorkspacePath, sanitizeName, parsedMarkdownPath, writeParsedMarkdown };
