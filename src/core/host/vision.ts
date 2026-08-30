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
import { messageOf } from '../index.js'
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
 * 直连兜底：官方 llm.stream + pi-ai adapter 链路不可用时，按 providerRef 直连
 * OpenAI 兼容 /chat/completions（image_url base64 + 非流式）——与旧版本验证过的
 * 调用方式一致（local-vision 等 vLLM 服务实测可用）。仅作为故障转移，官方链路优先。
 */
export async function describeViaDirectHttp(
    ctx: any,
    cfg: Record<string, any>,
    imagePath: string,
    prompt?: string,
    signal?: AbortSignal,
): Promise<string> {
    const ref = String(cfg.providerRef || '')
    const parsed = parseProviderRef(ref)
    if (parsed === null) throw new Error('providerRef 无效，无法直连兜底：' + ref)
    const ns = String(ref.split('/')[0] || '')
    const providerRoute = resolveProviderName(ctx, ref) ?? parsed.provider

    /** 从 host settings 读取该命名空间的 providers.<route> profile（baseURL/apiKeyEnv）。 */
    let profile: any = undefined
    try {
        const settingsValue = ctx.settings && typeof ctx.settings.get === 'function' ? ctx.settings.get(ns) : undefined
        profile = settingsValue && settingsValue.providers ? settingsValue.providers[providerRoute] : undefined
    } catch { profile = undefined }
    if (profile === undefined || typeof profile.baseURL !== 'string' || profile.baseURL === '') {
        throw new Error('直连配置缺失：settings 命名空间 "' + ns + '" 的 providers.' + providerRoute + ' 没有 baseURL')
    }
    const apiKeyEnv = typeof profile.apiKeyEnv === 'string' ? profile.apiKeyEnv : ''
    let apiKey = ''
    if (apiKeyEnv !== '') {
        try {
            const credentials = ctx.get && typeof ctx.get === 'function' ? ctx.get('credentials') : undefined
            const resolved = credentials && typeof credentials.resolve === 'function' ? await credentials.resolve(apiKeyEnv) : undefined
            apiKey = String((resolved && resolved.value) || '')
        } catch { apiKey = '' }
        if (apiKey === '') { try { apiKey = String(process.env[apiKeyEnv] || '') } catch { apiKey = '' } }
    }

    const baseUrl = String(profile.baseURL).replace(/\/+$/, '')
    const endpoint = baseUrl + '/chat/completions'
    const data = await fs.readFile(imagePath)
    const mime = mimeForMedia(imagePath)
    const finalPrompt = effectivePrompt(cfg, prompt)
    const body: Record<string, any> = {
        model: parsed.model,
        messages: [
            { role: 'system', content: DESCRIBE_SYSTEM },
            {
                role: 'user',
                content: [
                    { type: 'image_url', image_url: { url: 'data:' + mime + ';base64,' + data.toString('base64') } },
                    { type: 'text', text: finalPrompt },
                ],
            },
        ],
        stream: false,
        max_tokens: cfg.maxTokens >= 1 ? cfg.maxTokens : 8192,
    }
    if (typeof cfg.temperature === 'number' && Number.isFinite(cfg.temperature)) body.temperature = cfg.temperature
    if (signal !== undefined && signal.aborted) throw new Error('解析已取消')
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), cfg.timeoutMs || 60000)
    if (signal !== undefined && typeof signal.addEventListener === 'function') {
        signal.addEventListener('abort', () => controller.abort(), { once: true })
    }
    try {
        logger.debug('describeImage direct', { endpoint, model: parsed.model, hasKey: apiKey !== '', promptLen: finalPrompt.length })
        const response = await fetch(endpoint, {
            method: 'POST',
            headers: {
                'content-type': 'application/json',
                ...(apiKey !== '' ? { authorization: 'Bearer ' + apiKey } : {}),
            },
            body: JSON.stringify(body),
            signal: controller.signal,
        })
        if (!response.ok) {
            const detail = (await response.text().catch(() => '')).slice(0, 400)
            throw new Error('直连请求失败 HTTP ' + response.status + '（endpoint=' + endpoint + '，model=' + parsed.model + '）' + (detail !== '' ? '：' + detail : ''))
        }
        const json: any = await response.json().catch(() => null)
        const contentValue = json && json.choices && json.choices[0] && json.choices[0].message ? json.choices[0].message.content : undefined
        const text = Array.isArray(contentValue) ? contentValue.map((part: any) => part?.text ?? '').join('') : contentValue
        const trimmed = String(text ?? '').trim()
        if (trimmed === '') throw new Error('直连请求返回空内容')
        return trimmed
    } finally {
        clearTimeout(timer)
    }
}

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
        const blocks: any[] = assembler.blocks()
        const text = blocks
            .filter((b: any) => b.type === 'text')
            .map((b: any) => String(b.text ?? ''))
            .join('\n')
            .trim()
        if (text !== '') {
            logger.debug('describeImage ok', { image: imagePath, len: text.length })
            return text
        }
        /* 无 text 块：先记诊断，再尝试直连兜底（官方链路不可用时保持可用性）。 */
        const finish: any = assembler.finish
        const failureText = finish?.failure instanceof Error
            ? finish.failure.message
            : JSON.stringify(finish?.failure ?? null).slice(0, 500)
        const usage = assembler.usage
        const detail: Record<string, any> = { provider, model, finishKind: finish?.kind }
        if (usage !== undefined) detail.usage = usage
        if (typeof failureText === 'string' && failureText !== '') detail.failure = failureText
        logger.warn('describeImage empty, trying direct fallback', { image: imagePath, ...detail })
        const reasoning = blocks
            .filter((b: any) => b.type === 'reasoning')
            .map((b: any) => String(b.text ?? ''))
            .join('\n')
            .trim()
        if (reasoning !== '') {
            logger.warn('describeImage reasoning-only fallback', { image: imagePath, len: reasoning.length })
            return reasoning
        }
        /* 直连兜底：官方链路（llm.stream）未能产出描述文本时，按 providerRef 直连 OpenAI 兼容端点。 */
        let primaryError: string
        if (finish?.kind === 'error') primaryError = '官方链路失败：' + (failureText || '未知 adapter 错误')
        else if (finish?.kind === 'aborted') primaryError = '官方链路中止' + (signal?.aborted ? '（请求被取消）' : '（等待超时）')
        else if (finish?.kind === 'max-tokens') primaryError = '官方链路输出超过 maxTokens（仅思考、无描述文本）'
        else primaryError = '官方链路返回空（finish=' + String(finish?.kind ?? 'stop') + '，provider=' + provider + '/' + model + '）'
        try {
            const direct = await describeViaDirectHttp(ctx, cfg, imagePath, prompt, signal)
            logger.warn('describeImage direct fallback ok', { image: imagePath, len: direct.length })
            return direct
        } catch (directError) {
            throw new Error('多模态识别失败：' + primaryError + '；直连兜底也失败：' + messageOf(directError).slice(0, 400))
        }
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
