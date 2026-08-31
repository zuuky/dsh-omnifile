/** 会话工作区 uploads 目录（上传文件/解析结果落盘共用）。 */
declare function uploadsDir(cwd: string): string;
/** 会话工作区 uploads/images 目录（文档内嵌图片/PDF 扫描页落盘共用）。 */
declare function uploadsImagesDir(cwd: string): string;
declare function sessionCwd(ctx: any, sessionId: string): Promise<string>;
declare function assertWorkspacePath(cwd: string, rawPath: unknown): string;
/** 把相对/绝对路径按会话 cwd 归一为工作区绝对路径（@ 提及/文件引用中的相对路径在此解析）。 */
declare function workspaceResolve(cwd: string, rawPath: unknown): string;
/** 文件名清洗（与 /api/omnifile/save 落盘名一致）。 */
declare function sanitizeName(name: string): string;
/**
 * 归一化 dshomnifile 工具的 path 参数为工作区绝对路径：
 *   - 去掉「文件：」前缀（本插件上传引用）与「@」提及（DSH @ 文件选择器引用）；
 *   - 相对路径按会话 cwd 解析；绝对路径直接使用；
 *   - 校验路径落在会话工作区内。
 */
declare function resolveToolPath(cwd: string, rawPath: unknown): string;
/** 由源文件路径推导解析结果路径（<workspace>/uploads/<源文件名>.md）。 */
declare function parsedMarkdownPath(cwd: string, sourcePath: string, sourceName?: string): string;
/** 把解析出的 Markdown 落盘到 <uploads>/<源文件名>.md，供大模型 read。 */
declare function writeParsedMarkdown(cwd: string, sourcePath: string, markdown: string, sourceName?: string): Promise<string | undefined>;
export { uploadsDir, uploadsImagesDir, sessionCwd, assertWorkspacePath, workspaceResolve, sanitizeName, resolveToolPath, parsedMarkdownPath, writeParsedMarkdown };
