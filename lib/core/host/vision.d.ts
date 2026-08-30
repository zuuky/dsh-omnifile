declare const imageHashCache: Map<string, {
    size: number;
    mtimeMs: number;
    hash: string;
}>;
declare const describeCache: Map<string, {
    value: string;
}>;
/** providerRef → {provider, model}；无法解析返回 null。 */
export declare function parseProviderRef(providerRef: string): {
    provider: string;
    model: string;
} | null;
/**
 * 解析「provider 名」= providerRef 的第二段（providerRef 格式 <ns>/<provider>/<model>，
 * 该段本身就是多模态模型所在 provider/adapter 的注册名，是唯一权威来源）。
 *
 * 之前实现用 listConfigurableProviders 目录 find(settingsNs) 取首个 entry 再经
 * settingsPath[1] 反查 route——目录里可能混入同命名空间下的其它内置路由（实测出现
 * amazon-bedrock），find 误命中后 provider 被解析成错误 adapter →
 * `no adapter registered for provider "amazon-bedrock"`（官方 NO_ADAPTER）与
 * 直连查 providers.amazon-bedrock 无 baseURL。直接使用 parsed.provider 即可。
 */
export declare function resolveProviderName(_ctx: any, providerRef: string): string | null;
/** 由 providerRef 解析当前生效的多模态调用参数（{provider, model}）。失败抛可操作错误。 */
export declare function resolveProvider(ctx: any, cfg: Record<string, any>): Promise<{
    provider: string;
    model: string;
}>;
/** 判断该 provider 是否支持图片输入（adapter 声明 inputModalities 时权威；否则按模型名特征推断）。 */
export declare function modelSupportsImage(ctx: any, provider: string, model: string): Promise<boolean | undefined>;
/** 归一化发送给多模态模型的提示词：显式传入优先，否则用配置默认。 */
declare function effectivePrompt(cfg: Record<string, any>, prompt?: string): string;
/** mediaType → 扩展名（图片落盘用）。 */
export declare function extnameOfMedia(mediaType: string): string;
/**
 * 直连兜底：官方 llm.stream + pi-ai adapter 链路不可用时，按 providerRef 直连
 * OpenAI 兼容 /chat/completions（image_url base64 + 非流式）——与旧版本验证过的
 * 调用方式一致（local-vision 等 vLLM 服务实测可用）。仅作为故障转移，官方链路优先。
 */
export declare function describeViaDirectHttp(ctx: any, cfg: Record<string, any>, imagePath: string, prompt?: string, signal?: AbortSignal): Promise<string>;
/**
 * 调用一次多模态模型描述图片（官方路径）。
 * @param imagePath - 图片文件绝对路径（已落盘在会话工作区）。
 * @param prompt - 发送给模型的提问（缺省用 cfg.describePrompt）。
 */
export declare function describeImage(ctx: any, cfg: Record<string, any>, imagePath: string, prompt?: string, signal?: AbortSignal): Promise<string>;
/**
 * 带缓存的多模态识别：同一图片内容 + 同一提示词 + 同一 provider/model 时复用结果。
 */
export declare function describeImageCached(ctx: any, cfg: Record<string, any>, imagePath: string, prompt?: string, signal?: AbortSignal): Promise<string>;
export { imageHashCache, describeCache, effectivePrompt };
