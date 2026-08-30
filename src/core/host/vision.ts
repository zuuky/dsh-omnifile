/**
 * 多模态识图：provider 解析、内容哈希缓存、官方 ctx.llm.stream 调用。
 *
 * 设计（对照 DSH 0.1.2-alpha.1 官方实现）：
 * - 不自己拼 HTTP 请求（官方 deepseek/pi-ai adapter 的图片输入都走
 *   attachments.readImageRequest；直接调用同样会被 adapter 接受）；
 * - 识图 = 把图片字节存入官方附件库（ctx.attachments.saveImages）→ 构造
 *   {type:'image', attachment:ref} 消息 → ctx.llm.stream + BlockAssembler 拼文本；
 * - 同一图片内容（sha256）+ 同一提示词 + 同一 provider/model 复用缓存，不重复调用。
 */
import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import { BlockAssembler, createUserMessage } from '@deepseek-ai/dsh-llm'
import { DEFAULT_DESCRIBE_PROMPT, DESCRIBE_SYSTEM, describeCacheLimit } from './config.js'
import { createLimiter } from './limiter.js'
import { logger } from './logger.js'

/* ═══════════════════════════════════════════════════════════════════
 * 缓存：图片内容哈希（path→size/mtime/hash）+ 描述结果（hash|prompt|provider|model→text）。
 * ═══════════════════════════════════════════════════════════════════ */

const imageHashCache = new Map<string, { size: number; mtimeMs: number; hash: string }>()
const describeCache = new Map<string, { value: string }>()

async function imageHash(imagePath: string): Promise<string | null> {
    const stat = await fs.stat(imagePath).catch(() => undefined)
    if (stat === undefined) return null
    const cached = imageHashCache.get(imagePath)
    if (cached !== undefined && cached.size === stat.size && cached.mtimeMs === stat.mtimeMs) return cached.hash
    const data = await fs.readFile(imagePath)
    const hash = createHash('sha256').update(data).digest('hex')
    imageHashCache.set(imagePath, { size: stat.size, mtimeMs: stat.mtimeMs, hash })
    const limit = describeCacheLimit()
    if (imageHashCache.size > limit * 2) {
        for (const key of imageHashCache.keys()) {
            imageHashCache.delete(key)
            if (imageHashCache.size <= limit) break
        }
    }
    return hash
}

function describeCacheGet(key: string): string | undefined {
    const entry = describeCache.get(key)
    if (entry === undefined) return undefined
    describeCache.delete(key)
    describeCache.set(key, entry) // 命中即视为最近使用
    return entry.value
}

function describeCacheSet(key: string, value: string): void {
    describeCache.delete(key)
    describeCache.set(key, { value })
    if (describeCache.size > describeCacheLimit()) {
        const oldest = describeCache.keys().next().value
        if (oldest !== undefined) describeCache.delete(oldest)
    }
}

/* ═══════════════════════════════════════════════════════════════════
 * 全局多模态并发排队：所有来源（图片/文档内嵌图/扫描 PDF 页）统一按
 * cfg.concurrency 排队执行；满员时等待，绝不拒绝。
 * ═══════════════════════════════════════════════════════════════════ */

let describeActive = 0
const describeWaiters: Array<() => void> = []
async function withDescribeConcurrency<T>(cfg: Record<string, any>, task: () => Promise<T>): Promise<T> {
    const limit = Math.max(1, Math.floor(Number(cfg.concurrency) || 10))
    while (describeActive >= limit) {
        await new Promise<void>((resolveWaiter) => { describeWaiters.push(resolveWaiter) })
    }
    describeActive += 1
    try {
        return await task()
    } finally {
        describeActive -= 1
        const next = describeWaiters.shift()
        if (next !== undefined) next()
    }
}

/* ═══════════════════════════════════════════════════════════════════
 * provider / model 解析（providerRef → {provider, model}）
 * ═══════════════════════════════════════════════════════════════════ */

/** 模型 id/name 中常见的“视觉/多模态”特征关键字（用于 adapter 未声明能力时推断）。 */
const VISION_HINT_RE = /(^|[-_.\s])(vision|vl|visual|omni|image|img|vlm|multimodal)([-_.\s]|$)/i

/** providerRef → {provider, model}；无法解析返回 null。 */
export function parseProviderRef(providerRef: string): { provider: string; model: string } | null {
    if (typeof providerRef !== 'string' || providerRef === '') return null
    const parts = providerRef.split('/')
    if (parts.length < 3) return null
    return { provider: parts[1], model: parts.slice(2).join('/') }
}

/**
 * 从中解析「provider 名」（adapter 注册名）。设置-模型目录里的 entry 用
 * {provider, displayName, settingsNs, settingsPath} 描述；settingsNs 是命名空间，
 * route 是 settingsPath[1]（pi-ai 的 providers/<route>）或 provider 本身（deepseek）。
 */
export function resolveProviderName(ctx: any, providerRef: string): string | null {
    const parsed = parseProviderRef(providerRef)
    if (parsed === null) return null
    const llm = ctx.get('llm')
    if (llm === undefined || typeof llm.listConfigurableProviders !== 'function') return null
    let directory: any[] = []
    try { directory = llm.listConfigurableProviders() } catch { return null }
    const ns = providerRef.split('/')[0]
    const entry = (Array.isArray(directory) ? directory : []).find((e) => e && e.settingsNs === ns)
    if (entry === undefined) return null
    const settingsPath = Array.isArray(entry.settingsPath) ? entry.settingsPath : []
    const route = settingsPath[1] ?? entry.provider ?? parsed.provider
    return String(route || parsed.provider)
}

/** 由 providerRef 解析当前生效的多模态调用参数（{provider, model}）。失败抛可操作错误。 */
export async function resolveProvider(ctx: any, cfg: Record<string, any>): Promise<{ provider: string; model: string }> {
    const ref = String(cfg.providerRef || '')
    if (ref === '') {
        throw new Error('未配置多模态模型：请在设置 → DshOmniFile → 从「设置-模型」中选择一个多模态模型')
    }
    const parsed = parseProviderRef(ref)
    if (parsed === null) {
        throw new Error('多模态模型配置无效：providerRef="' + ref + '" 格式应为 <设置命名空间>/<提供商>/<模型id>')
    }
    const provider = resolveProviderName(ctx, ref) ?? parsed.provider
    return { provider, model: parsed.model }
}

/** 判断该 provider 是否支持图片输入（adapter 声明 inputModalities 时权威；否则按模型名特征推断）。 */
export async function modelSupportsImage(ctx: any, provider: string, model: string): Promise<boolean | undefined> {
    const llm = ctx.get('llm')
    if (llm === undefined || typeof llm.resolveModelInfo !== 'function') return undefined
    try {
        const info = await llm.resolveModelInfo(provider, model)
        if (Array.isArray(info?.inputModalities) && info.inputModalities.length > 0) {
            return info.inputModalities.includes('image')
        }
        const haystack = String(info?.name ?? '') + ' ' + model
        return VISION_HINT_RE.test(haystack)
    } catch {
        return undefined
    }
}

/* ═══════════════════════════════════════════════════════════════════
 * 识图本体（官方 ctx.llm.stream + BlockAssembler）
 * ═══════════════════════════════════════════════════════════════════ */

/** 归一化发送给多模态模型的提示词：显式传入优先，否则用配置默认。 */
function effectivePrompt(cfg: Record<string, any>, prompt?: string): string {
    return typeof prompt === 'string' && prompt !== '' ? prompt : (cfg.describePrompt || DEFAULT_DESCRIBE_PROMPT)
}

/** mediaType → 扩展名（图片落盘用）。 */
export function extnameOfMedia(mediaType: string): string {
    switch (String(mediaType).toLowerCase()) {
        case 'image/png': return '.png'
        case 'image/jpeg': return '.jpg'
        case 'image/webp': return '.webp'
        case 'image/gif': return '.gif'
        case 'image/bmp': return '.bmp'
        case 'image/avif': return '.avif'
        case 'image/svg+xml': return '.svg'
        default: return '.img'
    }
}

/** 附件库可接受的图片 mediaType（与官方 LocalAttachmentStore 一致）。 */
const ADMITTED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])

/**
 * 调用一次多模态模型描述图片（官方路径）。
 * @param imagePath - 图片文件绝对路径（已落盘在会话工作区）。
 * @param prompt - 发送给模型的提问（缺省用 cfg.describePrompt）。
 */
export async function describeImage(
    ctx: any,
    cfg: Record<string, any>,
    imagePath: string,
    prompt?: string,
    signal?: AbortSignal,
): Promise<string> {
    const { provider, model } = await resolveProvider(ctx, cfg)
    const attachments = ctx.get('attachments')
    const llm = ctx.get('llm')
    if (attachments === undefined || typeof attachments.saveImages !== 'function') {
        throw new Error('附件服务不可用：无法为多模态模型持久化图片（请确认宿主已挂载 dsh-attachment）')
    }
    if (llm === undefined || typeof llm.stream !== 'function') {
        throw new Error('LLM 服务不可用：无法调用多模态模型')
    }
    const data = await fs.readFile(imagePath)
    const mime = mimeForMedia(imagePath)
    if (!ADMITTED_IMAGE_TYPES.has(mime)) {
        throw new Error('该图片格式（' + (mime || '未知') + '）不受附件库支持，识别失败（仅支持 PNG/JPEG/WebP/GIF）')
    }
    signal?.throwIfAborted()
    const [ref] = await attachments.saveImages([{ data, mediaType: mime }])
    const finalPrompt = effectivePrompt(cfg, prompt)
    const userMessage = createUserMessage({
        source: { kind: 'plugin', plugin: 'dsh-omnifile' },
        content: [
            { type: 'text', text: DESCRIBE_SYSTEM + '\n\n' + finalPrompt },
            { type: 'image', attachment: ref },
        ],
    })
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), cfg.timeoutMs || 60000)
    const outerSignal = signal
    if (outerSignal !== undefined && typeof outerSignal.addEventListener === 'function') {
        outerSignal.addEventListener('abort', () => controller.abort(), { once: true })
    }
    const assembler = new BlockAssembler()
    try {
        logger.debug('describeImage stream', { image: imagePath, provider, model, promptLen: finalPrompt.length })
        for await (const chunk of llm.stream({
            provider,
            model,
            messages: [userMessage],
            maxTokens: cfg.maxTokens >= 1 ? cfg.maxTokens : 8192,
            signal: controller.signal,
        })) {
            assembler.push(chunk)
        }
        const text = assembler.blocks()
            .filter((b: any) => b.type === 'text')
            .map((b: any) => String(b.text ?? ''))
            .join('\n')
            .trim()
        if (text === '') throw new Error('多模态模型返回空内容')
        logger.debug('describeImage ok', { image: imagePath, len: text.length })
        return text
    } finally {
        clearTimeout(timer)
    }
}

/**
 * 带缓存的多模态识别：同一图片内容 + 同一提示词 + 同一 provider/model 时复用结果。
 */
export async function describeImageCached(
    ctx: any,
    cfg: Record<string, any>,
    imagePath: string,
    prompt?: string,
    signal?: AbortSignal,
): Promise<string> {
    const finalPrompt = effectivePrompt(cfg, prompt)
    const { provider, model } = await resolveProvider(ctx, cfg)
    const hash = await imageHash(imagePath)
    const key = hash === null ? imagePath : hash + '|' + finalPrompt + '|' + provider + '|' + model
    const cached = describeCacheGet(key)
    if (cached !== undefined) {
        logger.debug('describe cache HIT', { image: imagePath, hash: hash ? hash.slice(0, 8) : null })
        return cached
    }
    logger.debug('describe cache MISS -> describe', { image: imagePath, hash: hash ? hash.slice(0, 8) : null, provider, model })
    const text = await withDescribeConcurrency(cfg, () => describeImage(ctx, cfg, imagePath, finalPrompt, signal))
    describeCacheSet(key, text)
    logger.debug('describe cached', { image: imagePath, len: text.length })
    return text
}

/** 由文件路径推断 mediaType（仅图片场景使用；其余返回 application/octet-stream）。 */
function mimeForMedia(path: string): string {
    const ext = String(path).split('.').pop()?.toLowerCase() ?? ''
    switch (ext) {
        case 'png': return 'image/png'
        case 'jpg':
        case 'jpeg': return 'image/jpeg'
        case 'webp': return 'image/webp'
        case 'gif': return 'image/gif'
        case 'bmp': return 'image/bmp'
        case 'avif': return 'image/avif'
        case 'svg': return 'image/svg+xml'
        default: return 'application/octet-stream'
    }
}

export { imageHashCache, describeCache, effectivePrompt }
