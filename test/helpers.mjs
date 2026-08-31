/**
 * dsh-omnifile 回归测试共享工具（针对 0.1.2-alpha.1 重构实现）。
 * 所有功能测试都针对 lib/ 构建产物。
 */
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { KIND_IMAGE, KIND_DOC, KIND_TEXT, KIND_MEDIA, KIND_OTHER, SOURCE_REF } from '../lib/common.js'

const ROOT = path.resolve(import.meta.dirname, '..')

/** lib/client.js（DSH ModuleLoader 单文件 bundle）源码文本。 */
const clientSrc = fs.readFileSync(path.join(ROOT, 'lib', 'client.js'), 'utf8')
/** lib/index.js（宿主 bundle）源码文本。 */
const indexSrc = fs.readFileSync(path.join(ROOT, 'lib', 'index.js'), 'utf8')

/** 用括号配对从源码提取以 anchor 开头的完整函数定义。 */
function extractFn(src, anchor) {
    const start = src.indexOf(anchor)
    if (start < 0) return null
    const open = src.indexOf('{', start)
    let depth = 0
    for (let i = open; i < src.length; i++) {
        const c = src[i]
        if (c === '{') depth++
        else if (c === '}') { depth--; if (depth === 0) return src.slice(start, i + 1) }
    }
    return null
}

function el(elements, cls) { return elements.find((e) => e.props && e.props.className === cls) }
function els(elements, cls) { return elements.filter((e) => e.props && e.props.className === cls) }
function textOf(node) {
    if (!node) return ''
    const kids = Array.isArray(node.kids) ? node.kids : [node.kids]
    return kids.map((k) => (k && typeof k === 'object' && Array.isArray(k.kids) ? k.kids.join('') : k === null || k === undefined ? '' : String(k))).join('')
}

/**
 * 加载 client.js（react/DOM/ModuleLoader 桩）并返回可操作的 controller / slots / elements。
 */
function bootClient(overrides = {}) {
    const stateBoxes = {}; let currentComp = null; let hookIdx = 0; const elements = []
    const timers = new Map(); let timerSeq = 0
    const setInterval = (fn) => { const id = ++timerSeq; timers.set(id, fn); return id }
    const clearInterval = (id) => { timers.delete(id) }
    const react = {
        createElement: (type, props, ...kids) => { const el = { type, props, kids }; elements.push(el); return el },
        useState: (init) => { const key = (currentComp || 'x') + '|' + (hookIdx++); if (!stateBoxes[key]) stateBoxes[key] = { val: init }; const box = stateBoxes[key];  return [box.val, (v) => { box.val = typeof v === 'function' ? v(box.val) : v;  }] },
        useRef: (init) => ({ current: init }),
        useSyncExternalStore: (sub, read) => read(),
        useEffect: () => {},
        Fragment: (props) => props.children,
    }
    globalThis.window = globalThis
    window.__ModuleLoader__ = {
        load(entry) { const module = { exports: {} }; const exports = module.exports; Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' }); const req = (name) => name === 'react' ? react : { __dshModule: name }; const ret = entry.factory(req); window.__EX__ = ret ?? module.exports; return window.__EX__ },
    }
    const noopEl = () => ({ style: {}, dataset: {}, className: '', textContent: '', appendChild() {}, remove() {}, setAttribute() {}, getAttribute: () => null, removeChild() {} })
    const _defaultComposer = {
        disabled: false,
        readOnly: false,
        getClientRects: () => [{}],
        focus() { document.activeElement = this },
    }
    const composerTextarea = overrides.composerTextarea !== undefined
        ? overrides.composerTextarea
        : _defaultComposer
    const document = {
        activeElement: null,
        createElement: () => noopEl(), addEventListener() {}, removeEventListener() {},
        querySelector: (sel) => sel === '[data-composer-card] textarea' ? composerTextarea : null,
        querySelectorAll: (sel) => sel === '[data-composer-card] textarea' ? [composerTextarea] : [],
        body: null, head: noopEl(), documentElement: { appendChild() {} },
        createDocumentFragment: () => ({ appendChild() {} }), createTreeWalker: () => ({ nextNode: () => null }),
    }
    const MutationObserver = class { observe() {} disconnect() {} }
    let occurrences = []
    let noticeValue = null
    const stateListeners = new Set()
    let stateSeq = 0
    function publishState() { stateSeq += 1; for (const fn of stateListeners) { try { fn() } catch { /* ignore */ } } }
    const fakeInput = {
        notify() {},
        notices: { set: (v) => { noticeValue = v } },
        // 供 controller 的 addNonImage / remove 在测试中模拟编辑成功（span.draftRev 需匹配当前 rev）
        insertText: (_text, span) => { try { return span === undefined || span.draftRev === 0 } catch { return false } },
        insertReference: () => true,
        state: {
            getSnapshot: () => ({ occurrences, phase: 'plain', draft: '', draftRev: 0 }),
            subscribe: (fn) => { stateListeners.add(fn); return () => stateListeners.delete(fn) },
        },
    }
    const registered = {}
    const slotsStub = { register(opts, Component) { registered[opts.name] = { opts, Component }; return {} }, inject(name, factory) { const c2 = { slots: slotsStub }; factory.call(c2) } }
    const ctx = { effect(fn) { return typeof fn === 'function' ? fn() : undefined }, slots: slotsStub, inject() {}, get: (k) => { if (k === 'sessions') return { scope: () => ({}) }; if (k === 'conversation') return { input: { for: () => fakeInput } }; return undefined }, ...(overrides.ctx || {}) }
    const fetchStub = overrides.fetch || (() => Promise.resolve({ json: async () => ({ ok: false }) }))
    const sandbox = { window, document, MutationObserver, NodeFilter: { SHOW_TEXT: 4 }, console, Promise, Set, Map, Array, Object, String, Date, Math, JSON, RegExp, Number, encodeURIComponent, Symbol, Error, Uint8Array, AbortController, FileReader: class {}, fetch: fetchStub, setInterval, clearInterval, setTimeout, clearTimeout, ...(overrides.sandbox || {}) }
    vm.runInNewContext(clientSrc, sandbox, { filename: 'client.js' })
    const ex = window.__EX__; ex.apply(ctx)
    const dockEntry = registered['conversation.input.dock']
    const chatEntry = registered['conversation.chat.node']
    return {
        ex,
        controller: dockEntry ? dockEntry.opts.inject('s1')?.controller : undefined,
        dock: dockEntry ? dockEntry.Component : undefined,
        chat: chatEntry ? chatEntry.Component : undefined,
        registered,
        elements,
        get occurrences() { return occurrences },
        set occurrences(v) { occurrences = v },
        publishState,
        get noticeValue() { return noticeValue },
        setNotice(v) { noticeValue = v },
        renderComp(fn, props) { currentComp = fn.name || 'Comp'; hookIdx = 0; const out = fn(props); currentComp = null; return out },
        fakeInput,
    }
}

/** 提取 fileKind / mimeFor（从宿主 bundle 提取并按需注入等价依赖）。 */
function loadExtensionUtils() {
    const start = indexSrc.indexOf('const IMAGE_EXTENSIONS')
    const mimeFn = extractFn(indexSrc, 'function mimeFor')
    if (start < 0 || mimeFn === null) throw new Error('无法定位文件类别模块')
    const end = indexSrc.indexOf(mimeFn) + mimeFn.length
    const chunk = indexSrc.slice(start, end)
    const extname = path.posix.extname
    const factory = eval('(function(extname, KIND_IMAGE, KIND_DOC, KIND_TEXT, KIND_MEDIA, KIND_OTHER){ ' + chunk + '\nreturn { IMAGE_EXTENSIONS, TEXT_EXTENSIONS, MEDIA_EXTENSIONS, MIME_BY_EXT, DOC_EXTENSIONS_FALLBACK, fileKind, mimeFor };\n})')
    return factory(extname, KIND_IMAGE, KIND_DOC, KIND_TEXT, KIND_MEDIA, KIND_OTHER)
}

/** 提取 decodeText/isBinaryish 及其依赖的辅助函数。 */
function loadTextUtils() {
    const anchors = ['function countReplacement', 'function decodeWith', 'function utf32Decode',
        'function tryUtf16NoBom', 'function decodeText', 'function isBinaryish']
    let scope = '(function(){'
    for (const anchor of anchors) {
        const fn = extractFn(indexSrc, anchor)
        if (!fn) throw new Error('可提取 ' + anchor)
        scope += '\n' + fn
    }
    scope += '\nreturn { decodeText, isBinaryish };\n})'
    return eval('(' + scope + ')')()
}

/** 提取宿主文档解析相关纯函数（shouldScanPdfFallback：PDF 扫描页兜底策略）。 */
function loadHostUtils() {
    const anchors = ['function shouldScanPdfFallback']
    let scope = '(function(){'
    for (const anchor of anchors) {
        const fn = extractFn(indexSrc, anchor)
        if (!fn) throw new Error('可提取 ' + anchor)
        scope += '\n' + fn
    }
    scope += '\nreturn { shouldScanPdfFallback };\n})'
    return eval('(' + scope + ')')()
}

/** 提取宿主多模态相关纯函数（parseProviderRef / resolveProviderName / resolveProvider /
 *  modelSupportsImage / assertModelSupportsImage / enumerateModels / createLimiter）。
 *  currentModelOf 为私有函数，由调用方注入桩以验证“未配置时默认当前会话模型”。 */
function loadVisionUtils(currentModelOfStub) {
    const anchors = ['function parseProviderRef', 'function resolveProviderName', 'async function resolveProvider',
        'async function modelSupportsImage', 'async function assertModelSupportsImage',
'const VISION_HINT_RE =', 'function catalogByNs', 'function looksVision',
        'async function enumerateModels', 'function createLimiter']
    let scope = '(function(currentModelOf){'
    for (const anchor of anchors) {
        const fn = extractFn(indexSrc, anchor)
        if (!fn) throw new Error('可提取 ' + anchor)
        scope += '\n' + fn
    }
    scope += '\nreturn { parseProviderRef, resolveProviderName, resolveProvider, modelSupportsImage, assertModelSupportsImage, enumerateModels, looksVision, createLimiter };\n})'
    const factory = eval('(' + scope + ')')
    return factory(currentModelOfStub || (() => undefined))
}

/** 提取 npx 调用参数构造纯函数（npxArgs）。 */
function loadNpxArgs() {
    const fn = extractFn(indexSrc, 'function npxArgs')
    if (!fn) throw new Error('可提取 function npxArgs')
    const scope = '(function(){' + '\n' + fn + '\nreturn npxArgs;\n})'
    return eval('(' + scope + ')')()
}

/** 提取文档内嵌图片顺序相关纯函数（docxEmbeddedImageOrder / naturalCompare）。 */
function loadDocMediaUtils() {
    const anchors = ['function docxEmbeddedImageOrder', 'function naturalCompare']
    let scope = '(function(){'
    for (const anchor of anchors) {
        const fn = extractFn(indexSrc, anchor)
        if (!fn) throw new Error('可提取 ' + anchor)
        scope += '\n' + fn
    }
    scope += '\nreturn { docxEmbeddedImageOrder, naturalCompare };\n})'
    return eval('(' + scope + ')')()
}

/** 提取聊天卡片相关纯函数（omnifileChatDefinition / extractFilesAll / hasFileCard / chatNode /
 *  isAppendSurfaceEvent）及它们依赖的模块级常量。依赖的常量与 util 通过工厂入参注入（避免 client 外部依赖）。 */
function loadCardUtils() {
    const anchors = ['function extractFilesAll', 'function hasFileCard',
        'function omnifileChatDefinition', 'function chatNode', 'function isAppendSurfaceEvent']
    let scope = '(function(SOURCE_REF){'
    scope += '\nconst IMG_SRC_RE = new RegExp(SOURCE_REF + "\\s*([^\\r\\n]+)", "g");'
    scope += '\nconst AT_IMG_RE = /@("[^"\\n]+"|[^\\s"@]+)/g;'
    scope += '\nconst isImagePath = function (p) { return /\.(png|jpe?g|gif|webp|bmp|svg|avif|tiff?)$/i.test(String(p || "")); };'
    scope += '\nconst SURFACE_EVENT_TYPES = new Set(["user/message","assistant/message","tool/result"]);'
    scope += '\nconst textOf = function (content) { return Array.isArray(content) ? content.filter(function (b) { return b && b.type === "text"; }).map(function (b) { return String(b.text || ""); }).join("\\n") : ""; };'
    scope += '\nconst basenameOf = function (p) { return String(p || "").split(/[\\\\/]/).pop() || ""; };'
    scope += '\nconst escapeRegExp = function (text) { const special = "\\^$.*+?()[]{}|"; let out = ""; for (const c of String(text || "")) { if (special.indexOf(c) >= 0) out += "\\\\"; out += c } return out; };'
    for (const anchor of anchors) {
        const fn = extractFn(clientSrc, anchor)
        if (!fn) throw new Error('可提取 ' + anchor)
        scope += '\n' + fn
    }
    scope += '\nreturn { omnifileChatDefinition, extractFilesAll, hasFileCard, chatNode, isAppendSurfaceEvent };'
    scope += '\n})'
    const factory = eval('(' + scope + ')')
    return factory(SOURCE_REF)
}

export { ROOT, clientSrc, indexSrc, extractFn, el, els, textOf, bootClient, loadExtensionUtils, loadTextUtils, loadHostUtils, loadNpxArgs, loadDocMediaUtils, loadVisionUtils, loadCardUtils }