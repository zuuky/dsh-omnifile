/**
 * 多模态识图：provider 解析（默认当前会话模型）、多模态校验、内容哈希缓存、官方 ctx.llm.stream 调用。
 *
 * 设计（对照 DSH 0.1.2-alpha.1 官方实现）：
 * - 不自己拼 HTTP 请求（官方 deepseek/pi-ai adapter 的图片输入都走
 *   attachments.readImageRequest；直接调用同样会被 adapter 接受）；
 * - 识图 = 把图片字节存入官方附件库（ctx.attachments.saveImages）→ 构造
 *   {type:'image', attachment:ref} 消息 → ctx.llm.stream + BlockAssembler 拼文本；
 * - 未配置 providerRef 时默认使用当前会话选中的模型（若其支持图片）；
 * - 配置的模型若不支持图片输入则拒绝识图并给出可操作提示；
 * - 同一图片内容（sha256）+ 同一提示词 + 同一 provider/model 复用缓存。
 */
import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { BlockAssembler, createUserMessage } from '@deepseek-ai/dsh-llm'
import { messageOf } from '../index.js'
import { DEFAULT_DESCRIBE_PROMPT, DESCRIBE_SYSTEM, DESCRIBE_CACHE_LIMIT } from './config.js'
import { createLimiter } from './limiter.js'
import { mimeFor } from './extensions.js'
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
    if (imageHashCache.size > DESCRIBE_CACHE_LIMIT * 2) {
        for (const key of imageHashCache.keys()) {
            imageHashCache.delete(key)
            if (imageHashCache.size <= DESCRIBE_CACHE_LIMIT) break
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
    if (describeCache.size > DESCRIBE_CACHE_LIMIT) {
        const oldest = describeCache.keys().next().value
        if (oldest !== undefined) describeCache.delete(oldest)
    }
}

/* ═══════════════════════════════════════════════════════════════════
 * 全局多模态并发排队：所有来源（图片/文档内嵌图/扫描 PDF 页）统一按
 * cfg.concurrency 排队执行；满员时等待，绝不拒绝。
 * ═══════════════════════════════════════════════════════════════════ */

let gate: ReturnType<typeof createLimiter> | undefined
let gateLimit = 0

/** 按 cfg.concurrency 复用的全局并发闸（满员排队等待，绝不拒绝）。 */
function describeGate<T>(cfg: Record<string, any>, task: () => Promise<T>): Promise<T> {
    const limit = Math.max(1, Math.floor(Number(cfg.concurrency) || 10))
    if (gate === undefined || gateLimit !== limit) {
        gate = createLimiter(limit)
        gateLimit = limit
    }
    return gate(task)
}

/* ═══════════════════════════════════════════════════════════════════
 * provider / model 解析（providerRef → {provider, model}；缺省用当前会话模型）
 * ═══════════════════════════════════════════════════════════════════ */

/** providerRef → {provider, model}；无法解析返回 null。 */
export function parseProviderRef(providerRef: string): { provider: string; model: string } | null {
    if (typeof providerRef !== 'string' || providerRef === '') return null
    const parts = providerRef.split('/')
    if (parts.length < 3) return null
    return { provider: parts[1], model: parts.slice(2).join('/') }
}

/** provider 名 = providerRef 第二段（该段就是多模态模型所在 provider/adapter 的注册名）。 */
export function resolveProviderName(_ctx: any, providerRef: string): string | null {
    const parsed = parseProviderRef(providerRef)
    return parsed === null ? null : parsed.provider
}

/** 取当前会话选中的模型（{provider, model}）；取不到返回 undefined。 */
function currentModelOf(ctx: any, agent: any): { provider: string; model: string } | undefined {
    if (agent === undefined) return undefined
    try {
        const agents = ctx.get('agents')
        const current = agents && typeof agents.selectionFor === 'function' ? agents.selectionFor(agent).current : undefined
        if (current && typeof current.provider === 'string' && current.provider !== ''
            && typeof current.model === 'string' && current.model !== '') {
            return { provider: current.provider, model: current.model }
        }
    } catch { /* agents 服务不可用则忽略 */ }
    return undefined
}

/**
 * 由配置解析当前生效的多模态调用参数（{provider, model}）。
 * 未配置 providerRef 时默认使用当前会话选中的模型；两者都不可用时抛可操作错误。
 */
export async function resolveProvider(ctx: any, cfg: Record<string, any>, agent?: any): Promise<{ provider: string; model: string }> {
    const ref = String(cfg.providerRef || '')
    if (ref !== '') {
        const parsed = parseProviderRef(ref)
        if (parsed === null) {
            throw new Error('多模态模型配置无效：providerRef="' + ref + '" 格式应为 <设置命名空间>/<提供商>/<模型id>')
        }
        return { provider: resolveProviderName(ctx, ref) ?? parsed.provider, model: parsed.model }
    }
    const current = currentModelOf(ctx, agent)
    if (current !== undefined) return current
    throw new Error('未配置多模态模型：请在 设置 → DshOmniFile → 多模态模型 中选择一个多模态模型（未配置时默认使用当前会话模型）')
}

/** 判断模型是否支持图片输入（adapter 声明 inputModalities 为准；无法确定返回 undefined）。 */
export async function modelSupportsImage(ctx: any, provider: string, model: string): Promise<boolean | undefined> {
    const llm = ctx.get('llm')
    if (llm === undefined || typeof llm.resolveModelInfo !== 'function') return undefined
    try {
        const info = await llm.resolveModelInfo(provider, model)
        return Array.isArray(info?.inputModalities) && info.inputModalities.length > 0 ? info.inputModalities.includes('image') : undefined
    } catch {
        return undefined
    }
}

/** 多模态校验：模型不支持图片输入时抛可操作错误（dshomnifile 不对图片识别，提示用户）。 */
export async function assertModelSupportsImage(ctx: any, provider: string, model: string): Promise<void> {
    const image = await modelSupportsImage(ctx, provider, model)
    if (image === false) {
        throw new Error('当前配置的模型不支持图片输入（' + provider + '/' + model + '），dshomnifile 将不对图片进行识别。'
            + '请在 设置 → DshOmniFile → 多模态模型 中改选一个支持图片的多模态模型，或切换当前会话模型后重试。')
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

/** 附件库可接受的图片 mediaType（与官方 LocalAttachmentStore 一致）。 */
const ADMITTED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])

/**
 * 读取图片；附件库/直连端点不支持的格式（BMP/SVG/AVIF/TIFF 等）先用 @napi-rs/canvas
 * 解码并重编码为 PNG，保证「所有被 fileKind 判为图片的格式」都能识别。
 * 返回 { data, mediaType }：mediaType 恒为附件库可接收的实际类型。
 */
export async function prepareImageBytes(imagePath: string): Promise<{ data: Buffer; mediaType: string; originalMime: string }> {
    const originalMime = mimeFor(imagePath)
    const raw = await fs.readFile(imagePath)
    if (ADMITTED_IMAGE_TYPES.has(originalMime)) return { data: raw, mediaType: originalMime, originalMime }
    try {
        const img = await loadImage(raw)
        if (!(img.width > 0) || !(img.height > 0)) throw new Error('解码尺寸无效')
        const canvas = createCanvas(img.width, img.height)
        const ctx = canvas.getContext('2d')
        ctx.drawImage(img, 0, 0)
        return { data: canvas.toBuffer('image/png'), mediaType: 'image/png', originalMime }
    } catch (error) {
        throw new Error('该图片格式（' + (originalMime || '未知') + '）无法转码为可识别格式'
            + (error instanceof Error ? '：' + error.message.slice(0, 200) : ''))
    }
}

/**
 * 直连兜底：官方 llm.stream + pi-ai adapter 链路不可用时，按 providerRef 直连
 * OpenAI 兼容 /chat/completions（image_url base64 + 非流式）。仅作为故障转移，官方链路优先。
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
    if (parsed === null) throw new Error('providerRef 无效，无法直连兜底（当前使用会话默认模型时直连不可用）：' + ref)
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
    const prepared = await prepareImageBytes(imagePath)
    const finalPrompt = effectivePrompt(cfg, prompt)
    const body: Record<string, any> = {
        model: parsed.model,
        messages: [
            { role: 'system', content: DESCRIBE_SYSTEM },
            {
                role: 'user',
                content: [
                    { type: 'image_url', image_url: { url: 'data:' + prepared.mediaType + ';base64,' + prepared.data.toString('base64') } },
                    { type: 'text', text: finalPrompt },
                ],
            },
        ],
        stream: false,
        max_tokens: cfg.maxTokens >= 1 ? cfg.maxTokens : 8192,
    }
    /* 直连兼容 vllm/sglang/llamacpp：模板型框架显式关思考（llamacpp 忽略未知字段）。 */
    const thinkingFormat = String(profile?.compat?.thinkingFormat ?? '')
    if (/chat-template|deepseek|qwen|string-thinking|openrouter|together|baseten|zai/.test(thinkingFormat)
        && thinkingFormat !== 'openai') {
        body.chat_template_kwargs = { thinking: false }
    }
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
 * @param imagePath - 图片文件绝对路径。
 * @param prompt - 发送给模型的提问（缺省用 cfg.describePrompt 模板）。
 * @param agent - 会话 agent（用于未配置时默认当前会话模型）。
 */
export async function describeImage(
    ctx: any,
    cfg: Record<string, any>,
    imagePath: string,
    prompt?: string,
    signal?: AbortSignal,
    agent?: any,
): Promise<string> {
    const { provider, model } = await resolveProvider(ctx, cfg, agent)
    await assertModelSupportsImage(ctx, provider, model)
    const attachments = ctx.get('attachments')
    const llm = ctx.get('llm')
    if (attachments === undefined || typeof attachments.saveImages !== 'function') {
        throw new Error('附件服务不可用：无法为多模态模型持久化图片（请确认宿主已挂载 dsh-attachment）')
    }
    if (llm === undefined || typeof llm.stream !== 'function') {
        throw new Error('LLM 服务不可用：无法调用多模态模型')
    }
    signal?.throwIfAborted()
    const prepared = await prepareImageBytes(imagePath)
    const [ref] = await attachments.saveImages([{ data: prepared.data, mediaType: prepared.mediaType }])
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
    if (signal !== undefined && typeof signal.addEventListener === 'function') {
        signal.addEventListener('abort', () => controller.abort(), { once: true })
    }
    /* 识图一律禁止思考：reasoningEffort=off 时 pi-ai 的 qwen/deepseek 模板不再输出思考
     * （兼容 vllm/sglang/llamacpp），识别更快、避免超时与内容被思考挤占截断。
     * 若模型未声明 off 级别，回退到默认并告警。 */
    const runStream = async (effort?: string) => {
        const opts: Record<string, any> = {
            provider,
            model,
            messages: [userMessage],
            maxTokens: cfg.maxTokens >= 1 ? cfg.maxTokens : 8192,
            signal: controller.signal,
        }
        if (effort !== undefined) opts.reasoningEffort = effort
        const box = new BlockAssembler()
        for await (const chunk of llm.stream(opts)) box.push(chunk)
        return box
    }
    const assembler: any = await (async () => {
        try {
            const box = await runStream('off')
            return box
        } catch (error) {
            const msg = messageOf(error)
            if (/reasoning effort|UNSUPPORTED_REASONING_EFFORT|does not support/i.test(msg)) {
                logger.warn('vision 模型不支持 reasoningEffort=off，已回退到默认（可能带思考）',
                    { provider, model, error: msg.slice(0, 200) })
                return await runStream(undefined)
            }
            throw error
        }
    })()
    try {
        logger.debug('describeImage stream', { image: imagePath, provider, model, promptLen: finalPrompt.length, thinking: false })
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
    agent?: any,
): Promise<string> {
    const finalPrompt = effectivePrompt(cfg, prompt)
    const { provider, model } = await resolveProvider(ctx, cfg, agent)
    const hash = await imageHash(imagePath)
    const key = hash === null ? imagePath : hash + '|' + finalPrompt + '|' + provider + '|' + model
    const cached = describeCacheGet(key)
    if (cached !== undefined) {
        logger.debug('describe cache HIT', { image: imagePath, hash: hash ? hash.slice(0, 8) : null })
        return cached
    }
    logger.debug('describe cache MISS -> describe', { image: imagePath, hash: hash ? hash.slice(0, 8) : null, provider, model })
    const text = await describeGate(cfg, () => {
        if (signal !== undefined && signal.aborted === true) throw new Error('识别已取消')
        return describeImage(ctx, cfg, imagePath, finalPrompt, signal, agent)
    })
    describeCacheSet(key, text)
    logger.debug('describe cached', { image: imagePath, len: text.length })
    return text
}