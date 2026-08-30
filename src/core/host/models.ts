/**
 * 多模态候选模型枚举（设置页「选择多模态模型」下拉）。
 *
 * 数据源：
 *  1) ctx.llm.listProviders() + listModels(provider)：已注册 adapter 实时公布的模型；
 *     inputModalities 含 image 即支持图片输入——多模态模型的官方权威判断。
 *  2) 可配置提供商目录（listConfigurableProviders）的 settings 命名空间：反查
 *     settingsNs → provider 名，并合成 providerRef（<settingsNs>/<provider>/<modelId>）。
 *  - 每项标注 image（是否支持图片输入），设置页据此提示用户选 🖼 模型。
 */
import { logger } from './logger.js'

const VISION_HINT_RE = /(^|[-_.\s])(vision|vl|visual|omni|image|img|vlm|multimodal)([-_.\s]|$)/i

interface CatalogEntry {
    provider: string
    settingsNs: string
    settingsPath: string[]
    route: string
}

/** 整理「设置-模型」目录：settingsNs → {provider, route}。 */
function catalogByNs(ctx: any): Map<string, CatalogEntry> {
    const llm = ctx.get('llm')
    const map = new Map<string, CatalogEntry>()
    if (llm === undefined || typeof llm.listConfigurableProviders !== 'function') return map
    let directory: any[]
    try { directory = llm.listConfigurableProviders() } catch { return map }
    for (const entry of (Array.isArray(directory) ? directory : [])) {
        if (entry === null || typeof entry !== 'object') continue
        const ns = String(entry.settingsNs ?? '')
        const provider = String(entry.provider ?? '')
        const settingsPath = Array.isArray(entry.settingsPath) ? entry.settingsPath.map(String) : []
        if (ns === '' || provider === '') continue
        map.set(ns, { provider, settingsNs: ns, settingsPath, route: settingsPath[1] ?? provider })
    }
    return map
}

/** 推断一个模型名是否包含视觉特征关键字（adapter 未声明能力时兜底）。 */
function looksVision(modelId: string, modelName: string): boolean {
    return VISION_HINT_RE.test(String(modelName ?? '') + ' ' + String(modelId ?? ''))
}

/** 全面枚举当前生效的多模态候选模型（供 /api/omnifile/models 与设置页）。 */
export async function enumerateModels(ctx: any): Promise<any[]> {
    const llm = ctx.get('llm')
    const providers: any[] = []
    const seen = new Set<string>()
    if (llm === undefined) return providers
    if (typeof llm.listProviders !== 'function' || typeof llm.listModels !== 'function') return providers

    const nsCatalog = catalogByNs(ctx)
    let liveProviders: any[] = []
    try { liveProviders = await llm.listProviders() } catch { liveProviders = [] }
    for (const providerInfo of liveProviders) {
        const providerId = String(providerInfo?.id ?? '')
        if (providerId === '') continue
        if (providerId.startsWith('omnifile-')) continue
        let models: any[] = []
        try { models = await llm.listModels(providerId) } catch { continue }
        for (const model of (Array.isArray(models) ? models : [])) {
            if (model === null || typeof model !== 'object') continue
            const modelId = String(model.id ?? '')
            if (modelId === '') continue
            const modalities = Array.isArray(model.inputModalities) ? model.inputModalities.map(String) : []
            const image = modalities.includes('image') || looksVision(modelId, String(model.name ?? ''))
            /* 反查 settingsNs：匹配 entry.provider 或 route。 */
            let entry: CatalogEntry | undefined
            for (const e of nsCatalog.values()) {
                if (e.provider === providerId || e.route === providerId) { entry = e; break }
            }
            const settingsNs = entry?.settingsNs ?? ''
            const route = entry?.route ?? providerId
            const ref = settingsNs !== '' ? settingsNs + '/' + route + '/' + modelId : providerId + '/' + modelId
            const dedupe = ref
            if (seen.has(dedupe)) continue
            seen.add(dedupe)
            providers.push({
                ref,
                provider: route,
                providerDisplay: String(providerInfo?.name ?? providerId),
                settingsNs,
                modelId,
                modelName: typeof model.name === 'string' && model.name !== '' ? model.name : modelId,
                image,
                modalities: image ? ['text', 'image'] : modalities,
                source: 'adapter',
            })
        }
    }

    providers.sort((a, b) =>
        String(a.providerDisplay ?? '').localeCompare(String(b.providerDisplay ?? ''))
        || String(a.modelId ?? '').localeCompare(String(b.modelId ?? '')))
    if (providers.length === 0) logger.debug('enumerateModels empty')
    return providers
}

export { VISION_HINT_RE, catalogByNs, looksVision }
