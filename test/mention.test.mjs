/**
 * dsh-omnifile 官方 @ 文件 mention 采纳（item 2）回归测试（node:test）
 * 运行：node --test test/mention.test.mjs
 *
 * 覆盖：
 *  1. 纯函数解析（mentionPathOf / extractFileMentions / hasFileMention）：路径/带空格/目录 drill/
 *     会话 mention/email 边界；
 *  2. 控制器 adoptMention / resolveMention：命中宿主 /api/omnifile/mention 并缓存；
 *  3. watchMentions：草稿里出现官方 reference/file 型 occurrence → 自动采纳；取消订阅后不再采纳。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clientSrc, extractFn, bootClient } from './helpers.mjs'

/* 纯函数按名字从 bundle 提取（构建保留函数名/结构）。 */
function loadMentionUtils() {
  const anchors = ['function mentionPathOf', 'function extractFileMentions', 'function hasFileMention']
  let scope = '(function(){'
  /* extractFileMentions 内部以自由变量调用 basenameOf（bundle 同名函数未内联），本地提供等价实现。 */
  scope += '\nfunction basenameOf(p){const i=Math.max(p.lastIndexOf("/"),p.lastIndexOf("\\\\"));return i<0?p:p.slice(i+1)}'
  for (const anchor of anchors) {
    const fn = extractFn(clientSrc, anchor)
    if (!fn) throw new Error('可提取 ' + anchor)
    scope += '\n' + fn
  }
  scope += '\nreturn { mentionPathOf, extractFileMentions, hasFileMention };\n})'
  return eval('(' + scope + ')')()
}

const utils = loadMentionUtils()

/* 可解析 mention 的宿主响应（测试用）：按请求 body 里的 path 回显绝对路径与解析 md 路径。 */
const mentionFetch = (overrides = {}) => (url, init) => {
  const u = String(url)
  if (u.indexOf('/api/omnifile/mention') >= 0) {
    let path = 'a.txt'
    try {
      const parsed = JSON.parse((init && init.body) || '{}')
      if (typeof parsed.path === 'string' && parsed.path !== '') path = parsed.path
    } catch { /* ignore */ }
    const md = path.replace(/\.[^.]+$/, '') + '.md'
    const base = { ok: true, kind: 'text', name: 'a.txt', path: 'C:/ws/' + path, size: 12, parsedPath: 'C:/ws/uploads/' + md }
    return Promise.resolve({ json: async () => ({ ...base, ...(overrides || {}) }) })
  }
  return Promise.resolve({ json: async () => ({ ok: true, limits: { maxFileBytes: 52428800, maxBatchFiles: 20, progressPollMs: 40 } }) })
}

/* ============ 1. 纯函数解析 ============ */
test('mention 解析：无空格/带空格路径、目录 drill、会话 mention、email 边界', () => {
  /* mentionPathOf */
  assert.equal(utils.mentionPathOf('@foo/bar.txt'), 'foo/bar.txt')
  assert.equal(utils.mentionPathOf('@"dir/a b.txt"'), 'dir/a b.txt')
  assert.equal(utils.mentionPathOf('@single'), 'single')
  assert.equal(utils.mentionPathOf('@dir/'), null, '目录 drill（结尾 /）不是最终文件')
  assert.equal(utils.mentionPathOf('@"dir/'), null, '未闭合引号忽略')
  assert.equal(utils.mentionPathOf('@[Label](dsh-session:abc)'), null, '会话 mention 忽略')
  assert.equal(utils.mentionPathOf('plain'), null, '无 @ 前缀无效')
  assert.equal(utils.mentionPathOf(''), null)

  /* extractFileMentions：边界（行首/空白/括号后触发） */
  let f = utils.extractFileMentions('请阅读 @a/b.txt')
  assert.equal(f.length, 1)
  assert.equal(f[0].path, 'a/b.txt')
  assert.equal(f[0].name, 'b.txt')
  assert.equal(f[0].mention, '@a/b.txt')

  f = utils.extractFileMentions('见 @"c d.pdf"')
  assert.equal(f.length, 1)
  assert.equal(f[0].path, 'c d.pdf')

  /* @ 在右括号/词中间 → 不触发（email 场景） */
  assert.equal(utils.extractFileMentions('mail a@b.com').length, 0, 'email 不误判')
  assert.equal(utils.extractFileMentions('x@y/z.txt').length, 0, '字符后紧跟 @ 不触发')

  /* 目录 drill 与会话 mention 不产生卡片条目 */
  assert.equal(utils.extractFileMentions('打开 @dir/ 看看').length, 0)
  assert.equal(utils.extractFileMentions('看 @[A](dsh-session:s1)').length, 0)
})

test('mention 判断：hasFileMention', () => {
  assert.equal(utils.hasFileMention('内容见 @notes/readme.txt'), true)
  assert.equal(utils.hasFileMention('内容见 @"我的 文档/说明.md"'), true)
  assert.equal(utils.hasFileMention('无文件'), false)
  assert.equal(utils.hasFileMention('a@b.com'), false)
})

/* ============ 2. 控制器 adoptMention / resolveMention ============ */
test('控制器：adoptMention 命中 /mention 并缓存；resolveMention 复用缓存', async () => {
  const b = bootClient({ fetch: mentionFetch() })
  const controller = b.controller
  const rec = await controller.adoptMention('s1', '@a.txt')
  assert.ok(rec, 'adoptMention 返回信息')
  assert.equal(rec.name, 'a.txt')
  assert.equal(rec.kind, 'text')
  assert.equal(rec.path, 'C:/ws/a.txt')
  assert.equal(rec.parsedPath, 'C:/ws/uploads/a.md')
  /* 命中缓存：再次 resolve 返回同一记录（不再发起新请求）。 */
  const again = await controller.resolveMention('s1', '@a.txt')
  assert.equal(again, rec, 'resolveMention 复用缓存的记录')
  /* 无效 mention：直接 undefined，不请求宿主。 */
  const bad = await controller.adoptMention('s1', '@dir/')
  assert.equal(bad, undefined)
  /* 会话间隔离：不同会话同名 mention 各自解析。 */
  const rec2 = await controller.adoptMention('s2', '@a.txt')
  assert.ok(rec2 !== rec, '不同会话缓存独立')
})

/* ============ 3. watchMentions：草稿 occurrence → 自动采纳 ============ */
test('watchMentions：官方 reference/file occurrence 出现即采纳；取消订阅后不再采纳', async () => {
  const b = bootClient({ fetch: mentionFetch() })
  const controller = b.controller
  const off = controller.watchMentions('s1')

  /* 草稿里出现官方文件型引用 → subscribe 首轮 reconcile 即采纳 */
  let hits = []
  const originalCall = controller.adoptMention
  // 包一层计数（不替换实现）
  controller.adoptMention = function () {
    hits.push(Array.from(arguments))
    return originalCall.apply(controller, arguments)
  }
  b.occurrences = [
    { source: 'reference', appearance: 'file', ref: 'a.txt' },   // 无 @ 前缀 → mentionPathOf null，空采纳（不发请求）
    { source: 'reference', appearance: 'file', ref: '@my.txt' }, // 有效引用
    { source: 'reference', appearance: 'session', ref: '@[A](dsh-session:s1)' }, // 会话型，忽略
    { source: 'omnifile', appearance: 'file', ref: '@x' },       // 非官方源，忽略
  ]
  b.publishState()
  await new Promise((r) => setTimeout(r, 10))

  assert.equal(hits.length, 2, '只采纳官方 reference/file 的 occurrence（1 个空采纳 + 1 个有效引用）')
  assert.ok(hits.every((h) => h[0] === 's1'), '采纳均针对当前会话')
  assert.ok(hits.some((h) => h[1] === '@my.txt'), '有效 @mention 被采纳')
  assert.ok(hits.some((h) => h[1] === 'a.txt'), '无 @ 前缀的引用也会进入采纳（解析为空，不请求宿主）')
  const rec = await controller.resolveMention('s1', '@my.txt')
  assert.ok(rec && rec.parsedPath === 'C:/ws/uploads/my.md', '采纳结果可被 resolveMention 取到')

  /* 取消订阅后，再出现新 mention 不再采纳 */
  hits = []
  off()
  b.occurrences = [
    { source: 'reference', appearance: 'file', ref: '@b.txt' },
  ]
  b.publishState()
  await new Promise((r) => setTimeout(r, 10))
  assert.equal(hits.length, 0, '取消订阅后不再监听')
})
