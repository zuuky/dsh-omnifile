/**
 * dsh-omnifile 文件解析管线回归测试（node:test）
 * 运行：node --test test/file-parsing.test.mjs
 *
 * 覆盖：
 *  - 多编码文本解码（UTF-8/16/32 BOM、无 BOM UTF-16、GB18030 回退、二进制检测）；
 *  - PDF 扫描页兜底策略（pdfScan auto/force）；
 *  - npx 工具参数构造（anydoc 文档解析；PDF 渲染已从 npx 改为进程内 pdfjs-dist，见 pdfrender.ts）。
 * 实现从 lib/index.js（宿主 bundle）按源码提取纯函数。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadTextUtils, loadHostUtils, loadNpxArgs, loadDocMediaUtils } from './helpers.mjs'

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

/* ============ 2. PDF 扫描页兜底策略（pdfScan） ============ */
test('shouldScanPdfFallback：auto=文本失败或含位图时扫描；force=总是逐页识别', () => {
    const { shouldScanPdfFallback } = loadHostUtils()
    assert.equal(shouldScanPdfFallback({ pdfScan: 'auto' }, true, true), true, 'auto + 文本失败 → 扫描')
    assert.equal(shouldScanPdfFallback({ pdfScan: 'auto' }, true, false), false, 'auto + 文本成功 + 无位图 → 不扫描')
    assert.equal(shouldScanPdfFallback({ pdfScan: 'auto' }, true, false, true), true, 'auto + 文本成功 + 含位图（智能闸门）→ 扫描')
    assert.equal(shouldScanPdfFallback({ pdfScan: 'auto' }, true, false, false), false, 'auto + 文本成功 + 无位图 → 不扫描')
    assert.equal(shouldScanPdfFallback({ pdfScan: 'force' }, true, true), true, 'force + 失败 → 扫描')
    assert.equal(shouldScanPdfFallback({ pdfScan: 'force' }, true, false, false), true, 'force + 成功（无论位图）→ 仍扫描')
    assert.equal(shouldScanPdfFallback({ pdfScan: 'force' }, false, true), false, '非 PDF 不扫描')
    assert.equal(shouldScanPdfFallback({ pdfScan: 'auto' }, false, false, true), false, 'auto + 非 PDF 不扫描')
    assert.equal(shouldScanPdfFallback({}, true, true), true, '缺省 auto')
})

/* ============ 3. npx 工具参数构造（仅 anydoc / extract-zip 走 npx；PDF 渲染为进程内 pdfjs） ============ */
test('npxArgs：npx -y <pkg> <args> 参数拼接', () => {
    const r = loadNpxArgs()
    assert.deepEqual(r(['@firecrawl/anydoc', 'a.pdf']), ['-y', '@firecrawl/anydoc', 'a.pdf'], 'anydoc 调用参数')
    assert.deepEqual(r(['extract-zip', 'a.docx', 'out']),
        ['-y', 'extract-zip', 'a.docx', 'out'], 'extract-zip 调用参数')
})

/* ============ 4. 文档内嵌图片顺序（docxEmbeddedImageOrder / naturalCompare） ============ */
test('docxEmbeddedImageOrder：按 document.xml 中 r:embed 顺序排定媒体文件', () => {
    const { docxEmbeddedImageOrder } = loadDocMediaUtils()
    const docXml = '<w:document><w:body><w:p><w:drawing><a:blip r:embed="rIdImg2"/></w:drawing></w:p>'
        + '<w:p><w:drawing><a:blip r:embed="rIdImg1"/></w:drawing></w:p></w:body></w:document>'
    const relsXml = '<Relationships><Relationship Id="rIdImg1" Target="media/image1.png"/>'
        + '<Relationship Id="rIdImg2" Target="media/image2.png"/></Relationships>'
    assert.deepEqual(docxEmbeddedImageOrder(docXml, relsXml), ['media/image2.png', 'media/image1.png'],
        '按正文引用顺序（image2 在前）+ rels 映射 Target')
})

test('docxEmbeddedImageOrder：rels 缺失的 rId 跳过', () => {
    const { docxEmbeddedImageOrder } = loadDocMediaUtils()
    const docXml = '<w:document><w:drawing><a:blip r:embed="rIdImg1"/></w:drawing><w:drawing><a:blip r:embed="rIdMissing"/></w:drawing></w:document>'
    const relsXml = '<Relationships><Relationship Id="rIdImg1" Target="media/a.png"/></Relationships>'
    assert.deepEqual(docxEmbeddedImageOrder(docXml, relsXml), ['media/a.png'], '缺失 rels 的引用被跳过')
})

test('naturalCompare：数值感知排序（image2 在 image10 前）', () => {
    const { naturalCompare } = loadDocMediaUtils()
    const list = ['image10.png', 'image2.png', 'image1.png', 'image20.png'].sort(naturalCompare)
    assert.deepEqual(list, ['image1.png', 'image2.png', 'image10.png', 'image20.png'], '自然数字排序')
})