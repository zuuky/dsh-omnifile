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

test('extractFilesAll：@ 图片提及（DSH @ 文件选择器）同样提取为图片条目', () => {
    const files = extractFilesAll(content('看图 @pics/a.png 和 @"dir/b c.jpg"'))
    assert.equal(files.length, 2, '提取两条 @ 图片')
    assert.equal(files[0].path, 'pics/a.png')
    assert.equal(files[0].image, true, '@ 图片标记为图片')
    assert.equal(files[1].path, 'dir/b c.jpg', '带引号的 @ 路径去引号')
    assert.equal(extractFilesAll(content('@notes/readme.md')).length, 0, '@ 非图片不提取')
})

test('hasFileCard：@ 图片提及 → true', () => {
    assert.equal(hasFileCard(content('看图 @pics/a.png')), true, '@ 图片命中')
    assert.equal(hasFileCard(content('@notes/readme.md')), false, '@ 非图片不命中')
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
    assert.equal(node.location.kind, 'unresolved', 'location 固定 unresolved：按 seq 纯位置排序保证卡片在气泡上方')
})

test('omnifileChatDefinition：非 append / 无文件引用 / 非 user 事件 → match 为 null', () => {
    const def = omnifileChatDefinition()
    assert.equal(def.match({ type: 'assistant/message', surfaceOp: 'append' }), null, '非 user 事件')
    assert.equal(def.match({ type: 'user/message', surfaceOp: 'append', data: { content: content('无标记') } }), null, '无文件引用')
    assert.equal(def.match({ type: 'user/message', surfaceOp: 'replace', data: { content: content(marker) } }), null, '非 append')
})

/* ============ 4. 卡片渲染（bootClient） ============ */
test('卡片渲染：一行一个文件（图片走缩略图行，其他走文件行），点击文件行本地打开', () => {
    const b = bootClient()
    b.elements.length = 0
    let opened = null
    b.renderComp(b.chat, {
        node: { data: { files: [
            { path: 'C:/w/uploads/a.docx', name: 'a.docx', sourcePath: 'C:/w/uploads/a.docx', image: false },
            { path: 'C:/w/uploads/p.png', name: 'p.png', sourcePath: 'C:/w/uploads/p.png', image: true },
        ] } },
        sessionId: 's1',
        openPath: (pa) => { opened = pa },
    })
    assert.equal(els(b.elements, 'omnifile-chat-group').length, 1, '分组渲染')
    assert.equal(els(b.elements, 'omnifile-chat-files').length, 2, '一行一个文件')
    assert.equal(textOf(els(b.elements, 'omnifile-chat-name')[0]), 'a.docx', '文件行文件名')
    assert.ok(el(b.elements, 'omnifile-chat-card'), '文件行可点击本地打开')
    assert.equal(textOf(els(b.elements, 'omnifile-chat-image-name')[0]), 'p.png', '图片行文件名')
    const card = el(b.elements, 'omnifile-chat-card')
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

test('卡片渲染：图片显示缩略图点击预览（lightbox），可本地打开', () => {
    const b = bootClient()
    let opened = null
    const props = {
        node: { data: { files: [{ path: 'C:/w/uploads/p.png', name: 'p.png', sourcePath: 'C:/w/uploads/p.png', image: true }] } },
        sessionId: 's1',
        openPath: (pa) => { opened = pa },
    }

    /* 点击图片缩略图 → 父卡片渲染出 lightbox 组件描述 */
    b.elements.length = 0
    b.renderComp(b.chat, props)
    const imageBtn = el(b.elements, 'omnifile-chat-image')
    assert.ok(imageBtn, '图片渲染为可点击缩略图按钮')
    assert.equal(textOf(els(b.elements, 'omnifile-chat-image-name')[0]), 'p.png')
    imageBtn.props.onClick()
    b.elements.length = 0
    b.renderComp(b.chat, props)
    const lightboxDesc = b.elements.find((e) => e.type && e.type.name === 'OmnifileImageLightbox')
    assert.ok(lightboxDesc, '点击后渲染 Lightbox 组件')

    /* 渲染 lightbox 组件本体：大图 /media + 本地打开 */
    b.elements.length = 0
    b.renderComp(lightboxDesc.type, lightboxDesc.props)
    assert.ok(el(b.elements, 'omnifile-lightbox'), 'lightbox 壳渲染')
    const img = els(b.elements, 'omnifile-lightbox-img')[0]
    assert.ok(img && img.props && String(img.props.src).startsWith('/api/omnifile/media?'), '大图走 /media')
    const openBtn = el(b.elements, 'omnifile-lightbox-openbtn')
    openBtn.props.onClick()
    assert.equal(opened, 'C:/w/uploads/p.png', '预览内「本地打开」打开源文件')

    /* 关闭 → 重新渲染父卡片不再出现 lightbox 描述 */
    el(b.elements, 'omnifile-lightbox-close').props.onClick()
    b.elements.length = 0
    b.renderComp(b.chat, props)
    assert.ok(b.elements.find((e) => e.type && e.type.name === 'OmnifileImageLightbox') === undefined, '关闭后不再渲染 lightbox')
})