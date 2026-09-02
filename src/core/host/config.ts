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

/** 请求 JSON body 上限（小型请求用）；上传走 /save 按 maxFileBytes 单独放大。 */
export const MAX_REQUEST_BODY_BYTES = 8 * 1024 * 1024
/** base64 相对原始字节的体积膨胀系数（base64 长度 ≈ 字节数 × 4/3）。 */
export const BASE64_INFLATE = 4 / 3
/** /save 兜底的单文件上限（Config.maxFileBytes 缺省时使用）。 */
export const MAX_SAVE_FALLBACK_BYTES = 50 * 1024 * 1024

/** 文件名清洗后的最大长度（sanitizeName 截断用）。 */
export const NAME_CHAR_LIMIT = 120
/** 多模态识图缓存条数上限（LRU）。 */
export const DESCRIBE_CACHE_LIMIT = 300

/* 多模态模型配置：仅供「设置-模型」（模型配置页面）选择，不保存多份模型配置。
 * providerRef 是所选模型的唯一引用，格式为 <设置命名空间>/<提供商>/<模型id>（与枚举接口返回的 ref 一致）；
 * 显式类型标注（ReturnType<typeof z.object>）：避免 d.ts 生成时把推断类型落到
 * schemastery 的具体安装路径（TS2883），改为按包名引用，跨版本/包管理器可移植。 */
export const Config: ReturnType<typeof z.object> = z.object({
    providerRef: z.string().default('').description('「设置-模型」中选择的多模态模型引用（<设置命名空间>/<提供商>/<模型id>）'),
    describePrompt: z.string().default(DEFAULT_DESCRIBE_PROMPT).description('发送给多模态模型识图时的固定提问'),
    timeoutMs: z.number().default(60000).description('单次多模态调用的超时（毫秒）'),
    maxFileBytes: z.number().default(50).description('单个上传文件大小上限（MB，默认 50MB，代码按字节转换）'),
    concurrency: z.number().default(10).description('调用多模态模型的并发数（默认 10）'),
    maxTokens: z.number().default(16384).description('多模态模型单次输出最大 token 数（默认 16384）'),
    maxBatchFiles: z.number().default(20).description('单次上传文件总数上限（图片也是文件；默认 20）'),
    logLevel: z.string().default('warn').description('日志级别：debug/info/warn/error（debug 最详细，便于排障）'),
    pdfScan: z.string().default('auto').description('PDF 处理策略：auto=默认智能模式，anydoc 提取不到文本或检测到页面含位图（图文混排/扫描件）时自动逐页渲染识别，纯文字 PDF 保持轻量直取；force=无论是否可提取文字都逐页渲染识别（最完整但成本最高）'),
})

/* 旧 settings.yaml 中的多余键由 DSH settings 层自动忽略，不报错。 */