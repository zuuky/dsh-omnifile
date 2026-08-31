/**
 * dsh-omnifile 聊天文件卡片（chat-card）回归测试（node:test）
 * 运行：node --test test/chat-card.test.mjs
 *
 * 覆盖（针对 0.1.2-alpha.1 重构实现）：
 *  - marker 提取：extractFiles 从消息正文提取文件清单（去 .md、回指源文件）；
 *  - hasFileCard：是否含文件卡片标记；
 *  - omnifileChatDefinition：match（user/message + append + 含文件卡）→ start → buildViewNode
 *    （anchorSeq = seq - 0.5，渲染为 omnifile-files 节点，req 7）；
 *  - 卡片渲染（bootClient 加载 lib/client.js）：文件行（图标+名+箭头+📂），📂 打开源文件。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bootClient, loadCardUtils, el, els, textOf } from './helpers.mjs'

const { omnifileChatDefinition, extractFilesAll, hasFileCard } = loadCardUtils()

// 用真实 marker 格式构造消息内容（text 块）
const marker = '解析后保存路径：C:/w/uploads/报告.md（完整内容见上方文件卡片，可点击展开；源文件：C:/w/docs/报告.docx）'
const badMarker = '解析后保存路径：C:/w/uploads/x.bin（无法按文本读取：二进制内容）'
const imageMarker = '图片源文件：C:/w/uploads/pic.png'
const content = (text) => [{ type: 'text', text }]

/* ============ 1. extractFilesAll ============ */
test('extractFilesAll：从消息正文提取文件清单，去 .md、回指源文件', () => {
    const files = extractFilesAll(content('正文…\n' + marker + '\n' + badMarker))
    assert.equal(files.length, 2, '提取两条文件记录')
    const ok = files[0]
    assert.equal(ok.path, 'C:/w/uploads/报告.md')
    assert.equal(ok.name, '报告', '保存路径去 .md 后缀')
    assert.equal(ok.sourcePath, 'C:/w/docs/报告.docx', '携带源文件回指')
    const fail = files[1]
    assert.equal(fail.path, 'C:/w/uploads/x.bin')
    assert.equal(fail.name, 'x.bin', '失败条目保留源文件名')
})

test('extractFilesAll：图片源引用 → 缩略图条目（image=true，无解析）', () => {
    const files = extractFilesAll(content(imageMarker))
    assert.equal(files.length, 1, '提取图片条目')
    assert.equal(files[0].image, true, '标记为图片')
    assert.equal(files[0].path, 'C:/w/uploads/pic.png')
    assert.equal(files[0].sourcePath, 'C:/w/uploads/pic.png')
    assert.equal(files[0].name, 'pic.png')
})

test('extractFilesAll：无标记 → 空；重复路径去重', () => {
    assert.equal(extractFilesAll(content('普通文本')).length, 0, '无标记返回空')
    assert.equal(extractFilesAll(content(marker + '\n' + marker)).length, 1, '重复路径去重')
})

/* ============ 2. hasFileCard ============ */
test('hasFileCard：含成功/失败/图片标记 → true；不含 → false', () => {
    assert.equal(hasFileCard(content(marker)), true, '成功标记命中')
    assert.equal(hasFileCard(content(badMarker)), true, '失败标记命中')
    assert.equal(hasFileCard(content(imageMarker)), true, '图片源引用命中（触发缩略图卡片）')
    assert.equal(hasFileCard(content('普通文本')), false, '无标记未命中')
})

/* ============ 3. omnifileChatDefinition：match → start → buildViewNode ============ */
test('omnifileChatDefinition：user/message+append+含文件卡 → 渲染为 omnifile-files 节点', () => {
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
    // 框架会把 match 结果增补 .event 后再交给 start
    const state = def.start({}, { ...match, event })
    assert.ok(state && Array.isArray(state.files) && state.files.length === 1, 'start 提取文件清单')
    assert.equal(state.files[0].path, 'C:/w/uploads/报告.md')
    assert.equal(state.seq, 12, '保留 event.seq')
    const node = def.buildViewNode({ state, key: 'k', id: 'msg-1' })
    assert.equal(node.kind, 'omnifile-files')
    assert.equal(node.target, 'chat')
    assert.equal(node.anchorSeq, 12 - 0.5, 'anchorSeq = seq - 0.5')
    assert.equal(node.visibility, 'visible')
    assert.equal(node.data.files[0].sourcePath, 'C:/w/docs/报告.docx')
})

test('omnifileChatDefinition：非 append / 无文件卡 / 非 user 事件 → match 为 null', () => {
    const def = omnifileChatDefinition()
    assert.equal(def.match({ type: 'assistant/message', surfaceOp: 'append' }), null, '非 user 事件')
    assert.equal(def.match({ type: 'user/message', surfaceOp: 'append', data: { content: content('无标记') } }), null, '无文件卡')
    assert.equal(def.match({ type: 'user/message', surfaceOp: 'replace', data: { content: content(marker) } }), null, '非 append')
})

/* ============ 4. 卡片渲染（bootClient） ============ */
test('卡片渲染：旧 marker（hasMd）doc 文件生成 ParseBlock，正确接线 file/openPath/loadParsed', () => {
    const b = bootClient()
    b.elements.length = 0
    let loadParsedArgs = null
    b.renderComp(b.chat, {
        node: { data: { files: [{ path: 'C:/w/uploads/报告.md', name: '报告', kind: 'doc', hasMd: true, sourcePath: 'C:/w/docs/报告.docx' }] } },
        sessionId: 's1',
        openPath: (p) => { loadParsedArgs = p },
        loadParsed: () => Promise.resolve('md'),
    })
    assert.equal(els(b.elements, 'omnifile-chat-group').length, 1, '分组渲染')
    // ParseBlock 是子组件（stub 不递归渲染），断言其 props 接线正确
    const block = b.elements.find((e) => e && e.props && e.props.file)
    assert.ok(block, 'hasMd doc 生成 ParseBlock 元素')
    assert.equal(block.props.file.path, 'C:/w/uploads/报告.md')
    assert.equal(block.props.file.name, '报告')
    assert.equal(block.props.sessionId, 's1')
    assert.equal(typeof block.props.openPath, 'function')
    assert.equal(typeof block.props.loadParsed, 'function')
})

test('卡片渲染：新「文件：」引用（无 md）渲染为一行 + 📂（本地打开）', () => {
    const b = bootClient()
    b.elements.length = 0
    let opened = null
    b.renderComp(b.chat, {
        node: { data: { files: [{ path: 'C:/w/uploads/a.docx', name: 'a.docx', kind: 'other', hasMd: false, sourcePath: 'C:/w/uploads/a.docx' }] } },
        sessionId: 's1',
        openPath: (p) => { opened = p },
        loadParsed: () => Promise.resolve(''),
    })
    assert.equal(els(b.elements, 'omnifile-chat-files').length, 1, '渲染文件行')
    const card = el(b.elements, 'omnifile-chat-card')
    assert.ok(card, '可点击打开的行')
    card.props.onClick()
    assert.equal(opened, 'C:/w/uploads/a.docx', '点击 📂 调用 openPath 本地打开')
})

test('卡片渲染：图片文件渲染为缩略图块（可预览/展开）', () => {
    const b = bootClient()
    b.elements.length = 0
    b.renderComp(b.chat, {
        node: { data: { files: [{ path: 'C:/w/uploads/图片.png.md', name: '图片.png', kind: 'doc', image: true, sourcePath: 'C:/w/图片.png' }] } },
        sessionId: 's1',
        openPath: () => {},
        loadParsed: () => Promise.resolve(''),
    })
    // stub 不递归渲染子组件：断言 ImageBlock 级联元素及其 props 接线
    const block = b.elements.find((e) => e && e.props && e.props.file && e.props.file.image === true)
    assert.ok(block, '图片文件生成 ImageBlock 元素')
    assert.equal(block.props.file.sourcePath, 'C:/w/图片.png')
    assert.equal(block.props.sessionId, 's1')
    assert.equal(typeof block.props.onPreview, 'function')
    assert.equal(typeof block.props.openPath, 'function')
    assert.equal(typeof block.props.loadParsed, 'function')
})

test('卡片渲染：非 doc/text 且非图片文件渲染为打开按钮', () => {
    const b = bootClient()
    b.elements.length = 0
    b.renderComp(b.chat, {
        node: { data: { files: [{ path: 'C:/w/uploads/文件.bin', name: '文件.bin', kind: 'other' }] } },
        sessionId: 's1',
        openPath: () => {},
        loadParsed: () => Promise.resolve(''),
    })
    assert.equal(els(b.elements, 'omnifile-chat-card').length, 1, '其他文件渲染为打开按钮')
})
