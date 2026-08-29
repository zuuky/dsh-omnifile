/**
 * dsh-omnifile 宿主端 apply 集成冒烟（DSH 0.1.2-alpha.1 适配后）。
 *
 * 用桩服务模拟桌面宿主组合（webServer/tools/settings/credentials/sessions/llm），
 * 完整执行 lib/index.js 的 apply()，验证：
 *   1. apply 不抛错、返回 disposer；
 *   2. settings.register 注册了 omnifile 命名空间；
 *   3. tools.register 注册了 dshomnifile 工具；
 *   4. 各功能块的 webServer 路由全部注册（common-js 1 + file-intake 2(save/mention)
 *      + file-parsing 2 + vision 1 + chat-card 2 + settings 2 = 10 条 exact 路由）。
 */
import { apply } from '../lib/index.js'

const routes = []
const toolDefs = []
const settingsNs = []

const ctx = {
    settings: {
        get: () => ({}),
        register: (ns, _schema, _opts) => {
            settingsNs.push(ns)
        },
    },
    get: (key) => {
        switch (key) {
            case 'webServer':
                return { register: (route) => { routes.push(route) } }
            case 'tools':
                return { register: (definition) => { toolDefs.push(definition) } }
            case 'credentials':
                return { resolve: async () => ({ value: '' }) }
            case 'sessions':
                return { get: () => undefined }
            case 'llm':
                return { listProviders: () => [], listModels: async () => [], registerAdapter: () => () => {} }
            default:
                return undefined
        }
    },
    on: () => {},
    effect: (fn) => {
        const result = fn()
        return typeof result === 'function' ? result : () => {}
    },
    logger: { info() {}, warn() {}, debug() {}, error() {} },
}

const failures = []
let dispose
try {
    dispose = apply(ctx, {})
} catch (error) {
    failures.push(`apply threw: ${error.stack || error.message}`)
}

if (typeof dispose !== 'function') failures.push('apply did not return a disposer function')

if (!settingsNs.includes('omnifile')) failures.push(`settings namespace not registered: ${JSON.stringify(settingsNs)}`)

const toolNames = toolDefs.map((d) => d && d.name)
if (toolNames.length !== 1 || toolNames[0] !== 'dshomnifile') {
    failures.push(`tool registration mismatch: ${JSON.stringify(toolNames)}`)
}

const expectedRouteCount = 10
if (routes.length !== expectedRouteCount) {
    failures.push(`route count ${routes.length} != expected ${expectedRouteCount}; paths: ${JSON.stringify(routes.map((r) => r.path))}`)
} else {
    const bad = routes.filter((r) => r.kind !== 'exact' || typeof r.path !== 'string' || typeof r.handler !== 'function')
    if (bad.length > 0) failures.push(`route shape mismatch: ${JSON.stringify(bad.map((r) => ({ kind: r.kind, path: r.path })))}`)
}

if (failures.length > 0) {
    console.error('HOST BOOT SMOKE FAIL:')
    for (const f of failures) console.error('  - ' + f)
    process.exit(1)
}

console.log('HOST BOOT SMOKE OK')
console.log('  disposer      = function')
console.log('  settings ns   =', settingsNs.join(', '))
console.log('  tool          =', toolNames[0])
console.log('  routes (' + routes.length + '):')
for (const r of routes) console.log('    ' + r.kind + ' ' + r.path)

// 清理：disposer 应可调用且不抛错
try {
    dispose()
    console.log('  disposer call = ok')
} catch (error) {
    console.error('  disposer call FAILED: ' + error.message)
    process.exit(1)
}
