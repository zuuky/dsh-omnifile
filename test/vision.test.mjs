/**
 * dsh-omnifile 多模态识图（vision）回归测试（node:test）
 * 运行：node --test test/vision.test.mjs
 *
 * 覆盖（针对新需求）：
 *  - providerRef 解析：格式、非法输入、provider 名反查；
 *  - resolveProvider：由 cfg.providerRef 求 {provider, model}；未配置时默认当前会话模型（agent）；
 *  - modelSupportsImage / assertModelSupportsImage：配置模型非多模态时提示用户；
 *  - enumerateModels：枚举候选模型（image 标注、ref 合成、omnifile-* 变体跳过）；
 *  - createLimiter：并发限制器（不拒绝、排队等待）。
 * 实现从 lib/index.js（宿主 bundle）按源码提取纯函数。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadVisionUtils } from './helpers.mjs'

const {
    parseProviderRef, resolveProviderName, resolveProvider, modelSupportsImage, assertModelSupportsImage,
    extnameOfMedia, enumerateModels, looksVision, createLimiter,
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
test('resolveProvider：由 providerRef 求 provider/model；缺失且无 agent 抛可操作错误', async () => {
    const ctx = { get: (k) => k === 'llm' ? { listConfigurableProviders: () => [] } : undefined }
    const ok = await resolveProvider(ctx, { providerRef: 'llm-pi-ai/vision/general-model' })
    assert.deepEqual(ok, { provider: 'vision', model: 'general-model' })

    await assert.rejects(() => resolveProvider(ctx, {}), /未配置多模态模型/, '缺失抛可操作错误')
    await assert.rejects(() => resolveProvider(ctx, { providerRef: 'bad/ref' }), /providerRef=/, '非法格式抛错')
})

/* ============ 3.5 resolveProvider：未配置时默认当前会话模型 ============ */
test('resolveProvider：未配置 providerRef 时默认当前会话选中的模型', async () => {
    const { resolveProvider: withCurrent } = loadVisionUtils((_ctx, agent) =>
        agent === undefined ? undefined : { provider: 'vision', model: 'general-model' })
    const ctx = { get: (k) => k === 'llm' ? { listConfigurableProviders: () => [] } : undefined }
    assert.deepEqual(
        await withCurrent(ctx, {}, { id: 'agent-1' }),
        { provider: 'vision', model: 'general-model' },
        'agent 存在时返回其当前模型')
    await assert.rejects(() => withCurrent(ctx, {}, undefined), /未配置多模态模型/, '无 agent 时仍抛可操作错误')
})

/* ============ 3.7 多模态校验（配置模型不支持图片时提示用户） ============ */
test('modelSupportsImage：按 inputModalities 判定；resolveModelInfo 缺失返回 undefined', async () => {
    const llm = { resolveModelInfo: async () => ({ inputModalities: ['text', 'image'] }) }
    assert.equal(await modelSupportsImage({ get: () => llm }, 'p', 'm'), true, '含 image → true')
    const llmText = { resolveModelInfo: async () => ({ inputModalities: ['text'] }) }
    assert.equal(await modelSupportsImage({ get: () => llmText }, 'p', 'm'), false, '仅 text → false')
    assert.equal(await modelSupportsImage({ get: () => undefined }, 'p', 'm'), undefined, 'llm 缺失 → undefined')
})

test('assertModelSupportsImage：非多模态模型抛可操作错误（不对图片识别，提示用户）', async () => {
    const llmText = { resolveModelInfo: async () => ({ inputModalities: ['text'] }) }
    await assert.rejects(
        () => assertModelSupportsImage({ get: () => llmText }, 'p', 'm'),
        /不支持图片输入.*多模态/, '提示用户改选多模态模型')
    const llmImage = { resolveModelInfo: async () => ({ inputModalities: ['text', 'image'] }) }
    await assert.doesNotReject(
        () => assertModelSupportsImage({ get: () => llmImage }, 'p', 'm'),
        '多模态模型不抛错')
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