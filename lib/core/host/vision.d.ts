/** providerRef → {provider, model}；无法解析返回 null。 */
export declare function parseProviderRef(providerRef: string): {
    provider: string;
    model: string;
} | null;
/** provider 名 = providerRef 第二段（该段就是多模态模型所在 provider/adapter 的注册名）。 */
export declare function resolveProviderName(_ctx: any, providerRef: string): string | null;
/**
 * 由配置解析当前生效的多模态调用参数（{provider, model}）。
 * 未配置 providerRef 时默认使用当前会话选中的模型；两者都不可用时抛可操作错误。
 */
export declare function resolveProvider(ctx: any, cfg: Record<string, any>, agent?: any): Promise<{
    provider: string;
    model: string;
}>;
/** 判断模型是否支持图片输入（adapter 声明 inputModalities 为准；无法确定返回 undefined）。 */
export declare function modelSupportsImage(ctx: any, provider: string, model: string): Promise<boolean | undefined>;
/** 多模态校验：模型不支持图片输入时抛可操作错误（dshomnifile 不对图片识别，提示用户）。 */
export declare function assertModelSupportsImage(ctx: any, provider: string, model: string): Promise<void>;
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
 * 直连兜底：官方 llm.stream + pi-ai adapter 链路不可用时，按 providerRef 直连
 * OpenAI 兼容 /chat/completions（image_url base64 + 非流式）。仅作为故障转移，官方链路优先。
 */
export declare function describeViaDirectHttp(ctx: any, cfg: Record<string, any>, imagePath: string, prompt?: string, signal?: AbortSignal): Promise<string>;
/**
 * 调用一次多模态模型描述图片（官方路径）。
 * @param imagePath - 图片文件绝对路径。
 * @param prompt - 发送给模型的提问（缺省用 cfg.describePrompt 模板）。
 * @param agent - 会话 agent（用于未配置时默认当前会话模型）。
 */
export declare function describeImage(ctx: any, cfg: Record<string, any>, imagePath: string, prompt?: string, signal?: AbortSignal, agent?: any): Promise<string>;
/**
 * 带缓存的多模态识别：同一图片内容 + 同一提示词 + 同一 provider/model 时复用结果。
 */
export declare function describeImageCached(ctx: any, cfg: Record<string, any>, imagePath: string, prompt?: string, signal?: AbortSignal, agent?: any): Promise<string>;
