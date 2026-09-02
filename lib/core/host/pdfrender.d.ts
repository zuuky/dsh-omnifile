/** 渲染默认缩放倍率（输出 ≈ 2× 屏幕分辨率，兼顾清晰度与体积）。 */
export declare const PDF_RENDER_DEFAULT_SCALE = 2;
export interface RenderPdfPagesOptions {
    /** 单次操作超时（毫秒）；缺省不限制。 */
    timeoutMs?: number;
    /** 取消信号：页与页之间检查，中止时间片内的长渲染。 */
    signal?: AbortSignal;
    /** 渲染缩放倍率，至少 1。 */
    scale?: number;
}
/**
 * 把 PDF 每页渲染为 PNG 写进 outDir，返回按页序排列的 PNG 绝对路径。
 * 输出命名 `<输入名>_page_<n>.png`，与早期 npx 方案保持一致。
 * 单页失败不拖垮整体：只要有产出页即成功；所有页都失败才抛错。
 */
export declare function renderPdfPages(filePath: string, outDir: string, opts?: RenderPdfPagesOptions): Promise<string[]>;
/**
 * 检测 PDF 页面中是否含位图（外部图片 XObject / 内联图片 / JPEG 直通）。
 * 智能闸门：anydoc 虽能提出文字，但只要页面含位图仍需走渲染+OCR 兜底，
 * 避免图文混排或贴图内容被静默丢弃；纯矢量内容不计为位图。
 * 命中即提前返回（不渲染、不生成像素）。
 */
export declare function pdfHasRasterImages(filePath: string, opts?: RenderPdfPagesOptions): Promise<boolean>;
