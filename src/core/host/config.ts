/**
 * 宿主配置：settings schema（Config）、默认常量与运行期可变限额。
 */
import z from '@deepseek-ai/schemastery'

/** 统一描述提示词兜底（configured describePrompt 缺省）。 */
export const DEFAULT_DESCRIBE_PROMPT = '请按要求描述这张图片。'

/** 识图时的系统提示词（无图片能力模型的替代说明）。 */
export const DESCRIBE_SYSTEM = [
    '你是图像识别助手。用户消息包含一张图片，请客观、详尽地描述它的全部内容，供一个无法查看图片的 AI 助手使用。要求：',
    '1. 完整转写图片中出现的所有文字（代码、报错、日志、界面文案等按原样转写，保留换行与缩进）。',
    '2. 描述界面布局、图表结构、颜色和其他显著视觉元素。',
    '3. 只陈述图片中可见的信息，不要推测或评价。',
    '使用与图片中文字相同的语言作答；图片没有文字时使用中文。',
].join('\n')

/** 请求 JSON body 上限（进程/状态/打开等小型请求用）；上传走 /save 按 maxFileBytes 单独放大。 */
export const MAX_REQUEST_BODY_BYTES = 8 * 1024 * 1024
/** base64 相对原始字节的体积膨胀系数（base64 长度 ≈ 字节数 × 4/3）。 */
export const BASE64_INFLATE = 4 / 3
/** /save 兜底的单文件上限（Config.maxFileBytes 缺省时使用）。 */
export const MAX_SAVE_FALLBACK_BYTES = 50 * 1024 * 1024

/** 文件名清洗后的默认最大长度（sanitizeName 截断用，apply 时按 cfg.maxNameChars 覆盖）。 */
let maxNameChars = 120
/** 多模态识图缓存默认条数（apply 时按 cfg.describeCacheMax 覆盖）。 */
let describeCacheMax = 300

/** 当前生效的文件名最大长度（字符）。 */
export function nameCharLimit(): number {
    return maxNameChars
}

/** 当前生效的识图缓存条数上限（LRU）。 */
export function describeCacheLimit(): number {
    return describeCacheMax
}

/** 把可配置上限同步到模块级可变常量（sanitizeName 与识图缓存宽度在配置变更后即时生效）。 */
export function syncRunLimits(cfg: Record<string, any>): void {
    maxNameChars = Math.max(8, Number(cfg.maxNameChars) || 120)
    describeCacheMax = Math.max(16, Number(cfg.describeCacheMax) || 300)
}

/* 多模态模型配置：仅供「设置-模型」（模型配置页面）选择，不保存多份模型配置。
 * providerRef 是所选模型的唯一引用，格式为 <设置命名空间>/<提供商>/<模型id>（与枚举接口返回的 ref 一致）； */
export const Config = z.object({
    providerRef: z.string().default('').description('「设置-模型」中选择的多模态模型引用（<设置命名空间>/<提供商>/<模型id>）'),
    describePrompt: z.string().default(DEFAULT_DESCRIBE_PROMPT).description('发送给多模态模型识图时的固定提问'),
    timeoutMs: z.number().default(60000).description('单次多模态调用的超时（毫秒）'),
    maxFileBytes: z.number().default(50 * 1024 * 1024).description('单个上传文件大小上限'),
    concurrency: z.number().default(10).description('调用多模态模型的并发数（默认 10）'),
    temperature: z.number().default(0.7).description('多模态模型采样温度（0-2，默认 0.7）'),
    maxTokens: z.number().default(8192).description('多模态模型单次输出最大 token 数（默认 8192）'),
    maxBatchFiles: z.number().default(20).description('单次上传文件总数上限（图片也是文件；默认 20）'),
    logLevel: z.string().default('warn').description('日志级别：debug/info/warn/error（debug 最详细，便于排障）'),
    pdfScan: z.string().default('auto').description('PDF 扫描页兜底：auto=仅当提取不到文本时逐页渲染识别；force=无论是否有文本都逐页渲染识别（适合扫描件与图文混排文档，成本较高）'),
    pdfPython: z.string().default('').description('PDF 扫描页渲染所用 Python 解释器（已装好 pymupdf/fitz 模块）的路径；留空自动探测 python3/python。可用环境变量 DSH_OMNIFILE_PYTHON 覆盖'),
})

/* 说明：以下旧字段已从 schema 移除（回归固定合理默认值，不再作为可配置项）：
 * maxNameChars / describeCacheMax / progressPollMs / reasoningEffort / thinking / topP /
 * enableVariants / maxDocImages / docMaxChars / maxBatchImages。
 * 旧 settings.yaml 中的多余键由 DSH settings 层自动忽略，不报错。 */
