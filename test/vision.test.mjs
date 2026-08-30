/**
 * dsh-omnifile 多模态识图（vision）回归测试（node:test）
 * 运行：node --test test/vision.test.mjs
 *
 * 覆盖（针对 0.1.2-alpha.1 重构实现）：
 *  - providerRef 解析：格式、非法输入、provider 名反查（settingsNs → route）；
 *  - resolveProvider：由 cfg.providerRef 求 {provider, model}，缺失/非法抛可操作错误；
 *  - enumerateModels：枚举候选多模态模型（image 标注、ref 合成、omnifile-* 变体跳过）；
 *  - createLimiter：并发限制器（不拒绝、排队等待，识图并发默认 10 的底层）。
 * 实现从 lib/index.js（宿主 bundle）按源码提取纯函数：parseProviderRef / resolveProviderName /
 * resolveProvider / enumerateModels / createLimiter。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadVisionUtils } from './helpers.mjs'

const {
    parseProviderRef, resolveProviderName, resolveProvider, extnameOfMedia, enumerateModels, looksVision, createLimiter,
} = loadVisionUtils()

/* ============ 1. providerRef 解析 ============ */
test('parseProviderRef：`<ns>/<provider>/<model>` → {provider, model}；非法输入 → null', () => {
    assert.deepEqual(parseProviderRef('llm-pi-ai/vision/general-model'), { provider: 'vision', model: 'general-model' })
    assert.deepEqual(parseProviderRef('llm-deepseek/deepseek-official/deepseek-v4-flash'), { provider: 'deepseek-official', model: 'deepseek-v4-flash' })
    // 模型 id 本身含 `/` 时，取前两个段为 provider，余下拼回 model
    assert.deepEqual(parseProviderRef('a/b/c/d'), { provider: 'b', model: 'c/d' })
    assert.equal(parseProviderRef(''), null, '空字符串')
    assert.equal(parseProviderRef('a/b'), null, '少于三段')
    assert.equal(parseProviderRef(undefined), null, 'undefined')
})

/* ============ 2. provider 名解析（providerRef 第二段即权威，不做目录反查） ============ */
test('resolveProviderName：返回 providerRef 第二段；非法输入 null（回归：不因目录混入 amazon-bedrock 而解析错）', () => {
    // 目录反查（settingsPath[1]）会被同命名空间下其它内置路由误导（曾把 local-vision 解析成
    // amazon-bedrock → NO_ADAPTER）；现直接返回 parsed.provider，目录/ctx 均不参与。
    const ctx = { get: (k) => k === 'llm' ? { listConfigurableProviders: () => [
        { provider: 'deepseek-official', displayName: 'DeepSeek', settingsNs: 'llm-deepseek', settingsPath: [] },
        { provider: 'vision', displayName: 'local-vision', settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'vision'] },
        { provider: 'amazon-bedrock', displayName: 'Bedrock', settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'amazon-bedrock'] },
    ] } : undefined }

    assert.equal(resolveProviderName(ctx, 'llm-deepseek/deepseek-official/deepseek-v4-flash'), 'deepseek-official')
    // 即使目录里 amazon-bedrock 排在前，也返回 local-vision（ref 第二段权威）
    assert.equal(resolveProviderName(ctx, 'llm-pi-ai/local-vision/general-model'), 'local-vision')
    assert.equal(resolveProviderName(ctx, 'unknown/ns/model'), 'ns')
    // ctx 无关（空 ctx 也能解析）
    assert.equal(resolveProviderName({ get: () => undefined }, 'a/b/c'), 'b')
    assert.equal(resolveProviderName(null, ''), null)
})

/* ============ 3. resolveProvider（cfg.providerRef → {provider, model}） ============ */
test('resolveProvider：由 providerRef 求 provider/model；缺失与非法抛可操作错误', async () => {
    const ctx = { get: (k) => k === 'llm' ? { listConfigurableProviders: () => [] } : undefined }
    const ok = await resolveProvider(ctx, { providerRef: 'llm-pi-ai/vision/general-model' })
    assert.deepEqual(ok, { provider: 'vision', model: 'general-model' })

    await assert.rejects(() => resolveProvider(ctx, { providerRef: '' }), /未配置多模态模型/, '缺失抛可操作错误')
    await assert.rejects(() => resolveProvider(ctx, {}), /未配置多模态模型/, '无 providerRef 抛错')
    await assert.rejects(() => resolveProvider(ctx, { providerRef: 'bad/ref' }), /providerRef=/, '非法格式抛错')
})

/* ============ 4. enumerateModels（候选目录） ============ */
test('enumerateModels：列出已注册 provider 模型，image 标注 + ref 合成 + 跳过 omnifile-* 变体', async () => {
    const directory = [
        { provider: 'deepseek-official', displayName: 'DeepSeek', settingsNs: 'llm-deepseek', settingsPath: [] },
        { provider: 'vision', displayName: 'local-vision', settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'vision'] },
    ]
    const providerModels = {
        'deepseek-official': [
            { id: 'deepseek-v4-flash', name: 'DeepSeek-V4-Flash', inputModalities: ['text'] },
            { id: 'deepseek-v4-flash-vision-exp', name: 'DeepSeek-V4-Vision', inputModalities: ['text'] },
        ],
        vision: [{ id: 'general-model', name: 'local-vision', inputModalities: ['text', 'image'] }],
        'omnifile-vision': [{ id: 'general-model', name: 'x', inputModalities: ['text', 'image'] }],
    }
    const ctx = {
        get: (k) => k === 'llm' ? {
            listConfigurableProviders: () => directory,
            listProviders: async () => [
                { id: 'deepseek-official', name: 'DeepSeek' },
                { id: 'vision', name: 'local-vision' },
                { id: 'omnifile-vision', name: 'x' },
            ],
            listModels: async (p) => providerModels[p] ?? [],
        } : undefined,
    }
    const list = await enumerateModels(ctx)
    const byRef = Object.fromEntries(list.map((m) => [m.ref, m]))

    assert.equal(byRef['llm-deepseek/deepseek-official/deepseek-v4-flash'].image, false, '纯文本模型 → image=false')
    // 模型名含 vision 关键字 → 推断为 image
    assert.equal(byRef['llm-deepseek/deepseek-official/deepseek-v4-flash-vision-exp'].image, true, '名称含 vision 推断 image')
    assert.equal(byRef['llm-pi-ai/vision/general-model'].image, true, 'inputModalities 含 image → image=true')
    assert.equal(byRef['llm-pi-ai/vision/general-model'].provider, 'vision', 'provider 路由=settingsPath[1]')
    // omnifile-* 变体跳过
    assert.ok(!list.some((m) => String(m.provider).startsWith('omnifile-')), 'omnifile-* 变体不出现')
    // llm 服务缺失 → 空
    const empty = await enumerateModels({ get: () => undefined })
    assert.equal(Array.isArray(empty) ? empty.length : 0, 0, 'llm 缺失返回空不崩溃')
})

test('looksVision：模型名/ID 含视觉关键字', () => {
    assert.equal(looksVision('qwen-vl', 'Qwen-VL'), true, 'vl 命中')
    assert.equal(looksVision('gpt-4o-mini', 'GPT-4o mini'), false, '无视觉关键字')
    assert.equal(looksVision('deepseek-v4-flash-vision-exp', 'DeepSeek-V4-Vision'), true, 'vision 命中')
})

/* ============ 5. createLimiter：并发限制不拒绝 ============ */
test('createLimiter：limit=2 时最多 2 个并发，等位动态恢复', async () => {
    const limit = createLimiter(2)
    let active = 0
    let peak = 0
    const run = (ms) => limit(async () => {
        active += 1
        peak = Math.max(peak, active)
        await new Promise((r) => setTimeout(r, ms))
        active -= 1
        return 'ok'
    })
    const results = await Promise.all([run(20), run(20), run(20), run(20), run(20)])
    assert.equal(peak, 2, '并发峰值不超过 2')
    assert.deepEqual(results, ['ok', 'ok', 'ok', 'ok', 'ok'], '全部任务完成')
})

/* ============ 6. extnameOfMedia ============ */
test('extnameOfMedia：mediaType → 扩展名', () => {
    assert.equal(extnameOfMedia('image/png'), '.png')
    assert.equal(extnameOfMedia('image/jpeg'), '.jpg')
    assert.equal(extnameOfMedia('image/webp'), '.webp')
    assert.equal(extnameOfMedia('image/gif'), '.gif')
    assert.equal(extnameOfMedia('image/bmp'), '.bmp')
    assert.equal(extnameOfMedia('application/octet-stream'), '.img')
})
