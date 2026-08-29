/**
 * dsh-omnifile 客户端 bundle 冒烟验证（DSH 0.1.2-alpha.1 适配后）。
 *
 * 模拟 DSH web shell 的 ModuleLoader：
 *   window.__ModuleLoader__.load({ id, factory }) 捕获注册；
 *   factory(require) 内 require 仅解析 'react'（外部化清单里唯一的模块）。
 * 校验：
 *   1. bundle 求值不抛错（import 阶段安全）；
 *   2. 注册 id 为 dsh-omnifile；
 *   3. 导出 apply / inject / common / SOURCE，inject 含 uiConversation 且不含 conversationEvents；
 *   4. 全文件不再引用 dsh-client-runtime / conversationEvents。
 */
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const bundlePath = join(here, '..', 'lib', 'client.js')
const code = readFileSync(bundlePath, 'utf8')

let registered = null
const windowStub = {
    __ModuleLoader__: {
        load(payload) {
            if (registered !== null) throw new Error('duplicate load call')
            registered = payload
        },
    },
}

const requireFromWorkspace = createRequire(join(here, '..', 'package.json'))
const sandboxRequire = (id) => {
    if (id === 'react') return requireFromWorkspace('react')
    throw new Error(`unexpected external require: ${id}`)
}

const context = vm.createContext({
    window: windowStub,
    require: sandboxRequire,
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    Symbol,
    Object,
    Array,
    Map,
    Set,
    RegExp,
    Promise,
    URL,
})

vm.runInContext(code, context, { filename: 'client.js' })

if (registered === null) throw new Error('bundle did not call __ModuleLoader__.load')

const exports = registered.factory(sandboxRequire)

const failures = []
if (registered.id !== 'dsh-omnifile') failures.push(`id mismatch: ${registered.id}`)
if (typeof exports.apply !== 'function') failures.push('apply missing')
if (!Array.isArray(exports.inject)) failures.push('inject missing')
if (!exports.inject.includes('uiConversation')) failures.push('inject lacks uiConversation')
if (exports.inject.includes('conversationEvents')) failures.push('inject still has conversationEvents')
if (!exports.inject.includes('slots')) failures.push('inject lacks slots')
if (!exports.inject.includes('sessions')) failures.push('inject lacks sessions')
if (!exports.inject.includes('conversation')) failures.push('inject lacks conversation')
if (!exports.inject.includes('remote')) failures.push('inject lacks remote')
if (typeof exports.common !== 'object' || exports.common === null) failures.push('common missing')
if (exports.SOURCE !== '文件') failures.push(`SOURCE mismatch: ${exports.SOURCE}`)

const sourceNoRuntime = !code.includes('dsh-client-runtime')
const sourceNoConvEvents = !code.includes('conversationEvents')

if (!sourceNoRuntime) failures.push('bundle still references dsh-client-runtime')
if (!sourceNoConvEvents) failures.push('bundle still references conversationEvents')

if (failures.length > 0) {
    console.error('SMOKE FAIL:')
    for (const f of failures) console.error('  - ' + f)
    process.exit(1)
}

console.log('SMOKE OK')
console.log('  id      =', registered.id)
console.log('  inject  =', JSON.stringify(exports.inject))
console.log('  exports =', Object.keys(exports).join(', '))
console.log('  no dsh-client-runtime / conversationEvents references in bundle')
