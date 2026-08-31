/**
 * dsh-omnifile 聊天文件卡片（chat-card）回归测试（node:test）
 * 运行：node --test test/chat-card.test.mjs
 *
 * 覆盖（新需求）：
 *  - extractFilesAll：「文件：<绝对路径>」引用提取为用户消息气泡上方的文件清单；
 *  - hasFileCard：是否含文件卡片标记；
 *  - omnifileChatDefinition：match（user/message + append + 含文件引用）→ start → buildViewNode
 *    （anchorSeq = seq - 0.5，渲染为 omnifile-files 节点）；
 *  - 卡片渲染（bootClient 加载 lib/client.js）：一行一个文件，点击 📂/文件行本地打开。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bootClient, loadCardUtils, el, els, textOf } from './helpers.mjs'

const { omnifileChatDefinition, extractFilesAll, hasFileCard } = loadCardUtils()

const marker = '文件：C:/w/uploads/报告.docx'
const imageMarker = '文件：C:/w/uploads/pic.png'
const content = (text) => [{ type: 'text', text }]

/* ============ 1. extractFilesAll ============ */
test('extractFilesAll：从消息正文提取文件清单（一行一个文件，取文件名）', () => {
    const files = extractFilesAll(content('正文…\n' + marker + '\n' + imageMarker))
    assert.equal(files.length, 2, '提取两条文件记录')
    assert.equal(files[0].path, 'C:/w/uploads/报告.docx')
    assert.equal(files[0].name, '报告.docx', '文件名取自路径 basename')
    assert.equal(files[0].sourcePath, 'C:/w/uploads/报告.docx')
    assert.equal(files[0].image, false, 'docx 非图片')
    assert.equal(files[1].image, true, 'png 标记为图片')
})

test('extractFilesAll：无标记 → 空；重复路径去重', () => {
    assert.equal(extractFilesAll(content('普通文本')).length, 0, '无标记返回空')
    assert.equal(extractFilesAll(content(marker + '\n' + marker)).length, 1, '重复路径去重')
})

/* ============ 2. hasFileCard ============ */
test('hasFileCard：含「文件：」引用 → true；不含 → false', () => {
    assert.equal(hasFileCard(content(marker)), true, '文件引用命中')
    assert.equal(hasFileCard(content(imageMarker)), true, '图片引用命中')
    assert.equal(hasFileCard(content('普通文本')), false, '无标记未命中')
})

/* ============ 3. omnifileChatDefinition：match → start → buildViewNode ============ */
test('omnifileChatDefinition：user/message+append+含文件引用 → 渲染为 omnifile-files 节点', () => {
    const def = omnifileChatDefinition()
    const event = {
        type: 'user/message',
        surfaceOp: 'append',
        data: { id: 'msg-1', content: content('怎么理解这个文件？\n' + marker) },
        seq: 12,
        time: 1000,
    }
    const match = def.match(event)
    assert.deepEqual(match, { id: 'msg-1', role: 'start' }, 'match 返回 start 锚点')
    const state = def.start({}, { ...match, event })
    assert.ok(state && Array.isArray(state.files) && state.files.length === 1, 'start 提取文件清单')
    assert.equal(state.files[0].path, 'C:/w/uploads/报告.docx')
    assert.equal(state.seq, 12, '保留 event.seq')
    const node = def.buildViewNode({ state, key: 'k', id: 'msg-1' })
    assert.equal(node.kind, 'omnifile-files')
    assert.equal(node.target, 'chat')
    assert.equal(node.anchorSeq, 12 - 0.5, 'anchorSeq = seq - 0.5')
    assert.equal(node.visibility, 'visible')
})

test('omnifileChatDefinition：非 append / 无文件引用 / 非 user 事件 → match 为 null', () => {
    const def = omnifileChatDefinition()
    assert.equal(def.match({ type: 'assistant/message', surfaceOp: 'append' }), null, '非 user 事件')
    assert.equal(def.match({ type: 'user/message', surfaceOp: 'append', data: { content: content('无标记') } }), null, '无文件引用')
    assert.equal(def.match({ type: 'user/message', surfaceOp: 'replace', data: { content: content(marker) } }), null, '非 append')
})

/* ============ 4. 卡片渲染（bootClient） ============ */
test('卡片渲染：一行一个文件，点击文件行调用 openPath 本地打开', () => {
    const b = bootClient()
    b.elements.length = 0
    let opened = null
    b.renderComp(b.chat, {
        node: { data: { files: [
            { path: 'C:/w/uploads/a.docx', name: 'a.docx', sourcePath: 'C:/w/uploads/a.docx', image: false },
            { path: 'C:/w/uploads/p.png', name: 'p.png', sourcePath: 'C:/w/uploads/p.png', image: true },
        ] } },
        sessionId: 's1',
        openPath: (p) => { opened = p },
    })
    assert.equal(els(b.elements, 'omnifile-chat-group').length, 1, '分组渲染')
    assert.equal(els(b.elements, 'omnifile-chat-files').length, 2, '一行一个文件')
    const names = els(b.elements, 'omnifile-chat-name').map((e) => textOf(e))
    assert.deepEqual(names, ['a.docx', 'p.png'], '两个文件名')
    const card = el(b.elements, 'omnifile-chat-card')
    assert.ok(card, '可点击打开的文件行')
    card.props.onClick()
    assert.equal(opened, 'C:/w/uploads/a.docx', '点击文件行调用 openPath 本地打开')
})

test('卡片渲染：无文件 → 不渲染', () => {
    const b = bootClient()
    b.elements.length = 0
    b.renderComp(b.chat, {
        node: { data: { files: [] } },
        sessionId: 's1',
        openPath: () => {},
    })
    assert.equal(els(b.elements, 'omnifile-chat-group').length, 0, '无文件不渲染')
})
