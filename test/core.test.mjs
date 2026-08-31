/**
 * dsh-omnifile 共享层（core/）回归测试（node:test）
 * 运行：node --test test/core.test.mjs
 *
 * 覆盖：
 *  - extensions（文件类别判定/扩展名→MIME）：从 lib/index.js 提取宿主实现做行为验证。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadExtensionUtils } from './helpers.mjs'

/* ============ 1. extensions：文件类别判定 ============ */
test('extensions：图片扩展名判为 image 且 MIME 正确', () => {
    const { fileKind, mimeFor } = loadExtensionUtils()
    for (const ext of ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.svg', '.avif']) {
        assert.equal(fileKind('a' + ext), 'image', ext + ' 判为 image')
    }
    assert.equal(mimeFor('a.png'), 'image/png', 'png MIME')
    assert.equal(mimeFor('a.svg'), 'image/svg+xml', 'svg MIME')
});

test('extensions：文档扩展名判为 doc，未知扩展默认 other', () => {
    const { fileKind } = loadExtensionUtils()
    for (const ext of ['.docx', '.pdf', '.xlsx', '.pptx', '.odt', '.csv']) {
        assert.equal(fileKind('a' + ext), 'doc', ext + ' 判为 doc')
    }
    assert.equal(fileKind('a.bin'), 'other', '未知扩展判 other')
});

test('extensions：文本扩展名判为 text，音视频判 media', () => {
    const { fileKind } = loadExtensionUtils()
    for (const ext of ['.json', '.txt', '.md', '.html', '.shtml']) {
        assert.equal(fileKind('a' + ext), 'text', ext + ' 判为 text')
    }
    assert.equal(fileKind('a.mp4'), 'media', 'mp4 判 media')
    assert.equal(fileKind('a.mp3'), 'media', 'mp3 判 media')
});
