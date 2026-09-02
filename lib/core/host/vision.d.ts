/**
 * 读取图片；附件库/直连端点不支持的格式（BMP/SVG/AVIF/TIFF 等）先用 @napi-rs/canvas
 * 解码并重编码为 PNG，保证「所有被 fileKind 判为图片的格式」都能识别。
 * 返回 { data, mediaType }：mediaType 恒为附件库可接收的实际类型。
 */
export declare function prepareImageBytes(imagePath: string): Promise<{
    data: Buffer;
    mediaType: string;
    originalMime: string;
}>;
/**
 * 带缓存的多模态识别：同一图片内容 + 同一提示词 + 同一 provider/model 时复用结果。
 */
export declare function describeImageCached(ctx: any, cfg: Record<string, any>, imagePath: string, prompt?: string, signal?: AbortSignal, agent?: any): Promise<string>;
