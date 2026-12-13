/**
 * dsh-omnifile 宿主端 apply() 集成冒烟。
 *
 * 用桩服务模拟桌面宿主组合（settings / webServer / llm / credentials / sessions / agents），
 * 完整执行 lib/index.js 的 apply()，验证并锁定：
 *   1. apply 不抛错、返回 disposer；
 *   2. settings.register 注册了 omnifile 命名空间；
 *   3. 注册 5 条 /api/omnifile/* 精确路由（save/media/open/config/models）；
 *   4. 恰好注册 1 个 dshomnifile 工具；
 *   5. inject 含 sessions / agents；disposer 可调用且不抛错。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply, inject } from '../lib/index.js'

const EXPECTED_ROUTE_PATHS = [
    '/api/omnifile/save',
    '/api/omnifile/media',
    '/api/omnifile/open',
    '/api/omnifile/config',
    '/api/omnifile/models',
]

/** 构造宿主 apply() 需要的桩组合。 */
function makeCtx() {
    const routes = []
    const settingsNs = []
    const toolsRegistered = []
    const ctx = {
        settings: {
            get: () => ({}),
            register: (ns, _schema, _opts) => { settingsNs.push(ns) },
        },
        logger: { debug() {}, info() {}, warn() {}, error() {} },
        get: (key) => {
            if (key === 'webServer') return { register: (route) => { routes.push(route) } }
            if (key === 'tools') return { register: (tool) => { toolsRegistered.push(tool) } }
            if (key === 'credentials') return { resolve: async () => ({ value: '' }) }
            if (key === 'sessions') return { get: () => undefined }
            if (key === 'agents') return { selectionFor: () => ({ current: undefined }) }
            if (key === 'llm') return { listProviders: () => [], listModels: async () => [], listConfigurableProviders: () => [], resolveModelInfo: async () => ({ inputModalities: [] }) }
            return undefined
        },
        effect: (fn) => { const r = fn(); return typeof r === 'function' ? r : () => {} },
    }
    return { ctx, routes, settingsNs, toolsRegistered }
}

test('apply：注册 omnifile 命名空间 + 5 条精确路由 + 仅注册 dshomnifile 工具', () => {
    const { ctx, routes, settingsNs, toolsRegistered } = makeCtx()
    let dispose
    assert.doesNotThrow(() => { dispose = apply(ctx, {}) }, 'apply 不抛错')
    assert.equal(typeof dispose, 'function', 'apply 返回 disposer')

    assert.ok(settingsNs.includes('omnifile'), 'settings 命名空间为 omnifile，实际：' + JSON.stringify(settingsNs))

    // 关键注入：sessions（/save、/open 经 sessionCwd 取 cwd）与 agents（工具默认当前会话模型）
    assert.ok(Array.isArray(inject) && inject.includes('sessions'), 'host inject 包含 sessions')
    assert.ok(Array.isArray(inject) && inject.includes('agents'), 'host inject 包含 agents')
    assert.ok(Array.isArray(inject) && inject.includes('webServer'), 'host inject 包含 webServer')
    assert.ok(Array.isArray(inject) && inject.includes('settings'), 'host inject 包含 settings')
    assert.ok(Array.isArray(inject) && inject.includes('llm'), 'host inject 包含 llm')

    // 路由：4 条 exact，路径集合与顺序一致，handler 为函数
    assert.equal(routes.length, EXPECTED_ROUTE_PATHS.length, '注册了 ' + EXPECTED_ROUTE_PATHS.length + ' 条路由')
    const paths = routes.map((r) => r.path)
    assert.deepEqual(paths, EXPECTED_ROUTE_PATHS, '路由路径集合与顺序一致')
    for (const r of routes) {
        assert.equal(r.kind, 'exact', r.path + ' 为 exact')
        assert.equal(typeof r.handler, 'function', r.path + ' 有 handler')
    }

    // 仅注册 1 个 dshomnifile 工具（不干预官方 read/read_image）
    assert.equal(toolsRegistered.length, 1, '仅注册 1 个工具：' + JSON.stringify(toolsRegistered.map((t) => t && t.name)))
    assert.equal(toolsRegistered[0]?.name, 'dshomnifile', '工具名为 dshomnifile')
    assert.equal(typeof toolsRegistered[0]?.execute, 'function', 'dshomnifile 有 execute')
    assert.ok(typeof toolsRegistered[0]?.description === 'string' && toolsRegistered[0].description.length > 20, '有完整 description')

    // disposer 可调用且不抛错
    assert.doesNotThrow(() => dispose(), 'disposer 可调用')
})

test('config/models 路由 handler：收到 (req, res)，把 JSON 写入真实 res（回归）', async () => {
    const { ctx, routes } = makeCtx()
    let dispose
    dispose = apply(ctx, {})
    const byPath = Object.fromEntries(routes.map((r) => [r.path, r.handler]))
    const writeJsonRes = () => {
        const parts = []
        return {
            setHeader() {}, writeHead: (code, headers) => { parts.push(['head', code]) }, end: (body) => { parts.push(['end', String(body ?? '')]) },
            _parts: parts,
        }
    }
    const req = { url: '/api/omnifile/config' }

    const resCfg = writeJsonRes()
    await byPath['/api/omnifile/config'](req, resCfg)
    const cfgOut = resCfg._parts.filter((x) => x[0] === 'end').map((x) => x[1]).join('')
    const cfgJson = JSON.parse(cfgOut)
    assert.equal(cfgJson.ok, true, 'config 返回 ok:true，而不是 res=req 的 400')
    assert.ok(cfgJson.limits && cfgJson.limits.maxFileBytes > 0, 'config 带 limits')

    const resMod = writeJsonRes()
    await byPath['/api/omnifile/models'](req, resMod)
    const modOut = resMod._parts.filter((x) => x[0] === 'end').map((x) => x[1]).join('')
    const modJson = JSON.parse(modOut)
    assert.equal(modJson.ok, true, 'models 返回 ok:true')
    assert.ok(Array.isArray(modJson.providers), 'models 返回 providers 数组')
    dispose()
})

test('dshomnifile execute：paths 数组并发解析；文件夹/不存在路径不解析；abort 立即取消', async () => {
    const { ctx, toolsRegistered } = makeCtx()
    let dispose
    dispose = apply(ctx, {})
    const tool = toolsRegistered[0]

    /* paths 数组逐条并发处理：不存在的路径返回提示而非抛错/遍历。 */
    const multi = await tool.execute(
        { paths: ['a.png', 'b.png'] },
        { agent: { session: { header: { cwd: 'C:/w' } } }, signal: undefined },
    )
    assert.ok(String(multi.text).includes('a.png'), '第一条路径被处理')
    assert.ok(String(multi.text).includes('b.png'), '第二条路径被处理')
    assert.ok(String(multi.text).includes('引用的路径不存在'), '不存在路径返回提示，不抛错、不遍历')

    /* 目录照：@ 到文件夹时直接返回“不支持解析”，绝不递归/触发多模态。
     * cwd 用自建临时目录——不依赖任何机器上的既有路径（原硬编码 cwd 在别的机器上是“路径不存在”）。 */
    const dirCwd = mkdtempSync(join(tmpdir(), 'dsh-omnifile-'))
    const dir = await tool.execute(
        { path: '.' },
        { agent: { session: { header: { cwd: dirCwd } } }, signal: undefined },
    )
    assert.ok(String(dir.text).includes('文件夹'), '文件夹引用返回不支持提示，不解析不遍历')
    assert.ok(String(dir.text).includes('dsh-omnifile'), '提示带目录名')

    /* 单路径：信号已中止时立即抛“解析已取消”，不进入多模态调用。 */
    const aborted = new AbortController()
    aborted.abort()
    await assert.rejects(
        () => tool.execute(
            { path: 'a.png' },
            { agent: { session: { header: { cwd: 'C:/w' } } }, signal: aborted.signal },
        ),
        /解析已取消/,
        'abort 信号已触发时立即取消',
    )
    dispose()
})
