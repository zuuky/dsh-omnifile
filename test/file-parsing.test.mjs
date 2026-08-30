/**
 * dsh-omnifile 文件解析管线回归测试（node:test）
 * 运行：node --test test/file-parsing.test.mjs
 *
 * 覆盖：
 *  - 多编码文本解码（UTF-8/16/32 BOM、无 BOM UTF-16、GB18030 回退、二进制检测）；
 *  - anydoc 结构化 Document 的「位置组装」：内嵌图片 inline 在原位置替换为多模态描述，
 *    heading/paragraph/list/table 内的图片同样命中（req 4 核心）。
 * 实现从 lib/index.js（宿主 bundle）按源码提取纯函数：decodeText/isBinaryish、serializeDocument。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadTextUtils, loadHostUtils } from './helpers.mjs'

/* ============ 1. 文本解码（多编码） ============ */
test('decodeText：UTF-8 BOM / UTF-16LE BOM / UTF-32LE BOM / 无 BOM UTF-16', () => {
    const { decodeText, isBinaryish } = loadTextUtils()

    // UTF-8 BOM
    assert.equal(decodeText(Buffer.from([0xef, 0xbb, 0xbf, 0x68, 0x69])), 'hi', 'UTF-8 BOM 剥离')
    // UTF-16LE BOM
    assert.equal(decodeText(Buffer.from([0xff, 0xfe, 0x68, 0x00, 0x69, 0x00])), 'hi', 'UTF-16LE BOM')
    // UTF-16BE BOM
    assert.equal(decodeText(Buffer.from([0xfe, 0xff, 0x00, 0x68, 0x00, 0x69])), 'hi', 'UTF-16BE BOM')
    // UTF-32LE BOM（'hi' = 0x68 0x00 0x00 0x00 | 0x69 0x00 0x00 0x00）
    assert.equal(decodeText(Buffer.from([0xff, 0xfe, 0x00, 0x00, 0x68, 0x00, 0x00, 0x00, 0x69, 0x00, 0x00, 0x00])), 'hi', 'UTF-32LE BOM')
    // 无 BOM UTF-16LE：'abcd' 每字节后跟 0x00
    const noBom = Buffer.from([0x61, 0x00, 0x62, 0x00, 0x63, 0x00, 0x64, 0x00, 0x65, 0x00, 0x66, 0x00, 0x67, 0x00, 0x68, 0x00])
    assert.equal(decodeText(noBom), 'abcdefgh', '无 BOM UTF-16LE 检测')
})

test('decodeText：纯 UTF-8 / GB18030 回退 / 空输入', () => {
    const { decodeText } = loadTextUtils()
    assert.equal(decodeText(Buffer.from('hello 世界', 'utf8')), 'hello 世界', 'UTF-8 直读')
    assert.equal(decodeText(Buffer.from('')), '', '空输入返回空')
    // GBK 编码的中文（0xBBC3 等）不能被 UTF-8 判定 -> 回退 gb18030
    const gbk = Buffer.from([0xc4, 0xe3, 0xba, 0xc3]) // "你好" GBK
    const out = decodeText(gbk)
    assert.ok(out.length > 0 && out !== '', 'GB18030 回退得到非空文本')
})

test('isBinaryish：文本 vs 二进制（NUL 占比 / 控制字符占比）', () => {
    const { isBinaryish } = loadTextUtils()
    assert.equal(isBinaryish(Buffer.from('hello world'), 'hello world'), false, '纯文本非二进制')
    assert.equal(isBinaryish(Buffer.from([0x00, 0x00, 0x00, 0x00, 0x41, 0x00, 0x00]), undefined), true, '高 NUL 占比判二进制')
    // 控制字符占比高的解码文本 → 判二进制
    const ctrl = '\x01\x02\x03\x04\x05\x06\x07\x08\x0e\x0f\x10\x11'
    assert.equal(isBinaryish(Buffer.from(ctrl, 'utf8'), ctrl), true, '控制字符占比高判二进制')
})

/* ============ 2. 位置组装（req 4 核心） ============ */
const imgInline = (assetId, alt) => ({ kind: 'image', source: { kind: 'asset', assetId }, alt })

test('serializeDocument：段落内嵌图片在原位置替换为多模态描述', async () => {
    const { serializeDocument } = loadHostUtils()
    const doc = {
        blocks: [
            { kind: 'heading', level: 2, content: [{ kind: 'text', text: '标题' }] },
            // 第一段：文 A + 图片 + 文 B —— 图片被 onImage 描述替换，保持「A 图 B」顺序
            { kind: 'paragraph', content: [{ kind: 'text', text: 'A' }, imgInline(0, '图表'), { kind: 'text', text: 'B' }] },
            { kind: 'paragraph', content: [{ kind: 'text', text: '第二段' }] },
        ],
    }
    const md = await serializeDocument(doc, async (assetId) => '【图片 描述' + assetId + '】')
    assert.ok(md.includes('## 标题'), 'heading 输出')
    assert.ok(md.indexOf('A') < md.indexOf('【图片 描述0】'), '图片描述位于文 A 之后')
    assert.ok(md.indexOf('【图片 描述0】') < md.indexOf('B'), '图片描述位于文 B 之前')
    assert.ok(md.includes('第二段'), '后续段落保留')
})

test('serializeDocument：列表/引用内图片命中 + 外部图片保留 URL + 无模型图片保留 alt', async () => {
    const { serializeDocument } = loadHostUtils()
    const doc = {
        blocks: [
            { kind: 'list', list: { marker: 'bullet', items: [{ blocks: [{ kind: 'paragraph', content: [imgInline(1, '图1'), { kind: 'text', text: '条目说明' }] }] }] } },
            { kind: 'blockQuote', blocks: [{ kind: 'paragraph', content: [imgInline(2, '图2')] }] },
            { kind: 'paragraph', content: [{ kind: 'image', source: { kind: 'external', url: 'http://x/a.png' }, alt: '外链图' }] },
            // assetId 为 undefined，onImage 返回空 → 回退保留 alt 占位
            { kind: 'paragraph', content: [{ kind: 'image', source: { kind: 'asset', assetId: undefined }, alt: '无模型图' }] },
        ],
    }
    const md = await serializeDocument(doc, async (assetId) => assetId === undefined ? '' : '【识别结果】')
    assert.ok(md.includes('- 【识别结果】条目说明'), '列表内图片替换并保持结构')
    assert.ok(md.includes('> 【识别结果】'), '引用内图片替换')
    assert.ok(md.includes('![外链图](http://x/a.png)'), '外部图片保留 markdown 链接')
    assert.ok(md.includes('（图片：无模型图）'), '无 assetId 图片回退保留 alt 占位')
})

test('serializeDocument：表格网格内图片替换', async () => {
    const { serializeDocument } = loadHostUtils()
    const doc = {
        blocks: [
            {
                kind: 'table',
                table: {
                    headerRows: 1,
                    grid: [
                        [{ cell: { blocks: [{ kind: 'paragraph', content: [{ kind: 'text', text: '列' }] }] } }],
                        [{ cell: { blocks: [{ kind: 'paragraph', content: [imgInline(3, '表内图')] }] } }],
                    ],
                },
            },
        ],
    }
    const md = await serializeDocument(doc, async () => '【表内识别】')
    assert.ok(md.includes('【表内识别】'), '表格单元格内图片替换为描述')
    assert.ok(md.includes('|'), '表格分隔符保留')
})
