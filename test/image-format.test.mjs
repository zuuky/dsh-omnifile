/**
 * 图片格式适配测试：fileKind 判为 image 的格式都必须能被识别——附件库/直连只收
 * PNG/JPEG/WebP/GIF，其余（BMP/SVG/AVIF/TIFF）经 prepareImageBytes 转码为 PNG。
 * 运行：node --test
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { prepareImageBytes } from '../lib/index.js'

const fixtures = path.resolve(import.meta.dirname, 'fixtures')

test('prepareImageBytes：PNG 原样透传（附件库直接支持）', async () => {
    const p = path.join(fixtures, 'img-sample.png')
    const { data, mediaType, originalMime } = await prepareImageBytes(p)
    assert.equal(mediaType, 'image/png')
    assert.equal(originalMime, 'image/png')
    assert.deepEqual(data, fs.readFileSync(p), 'PNG 不应被转码')
})

test('prepareImageBytes：BMP 转码为 PNG', async () => {
    const { data, mediaType, originalMime } = await prepareImageBytes(path.join(fixtures, 'img-sample.bmp'))
    assert.equal(mediaType, 'image/png')
    assert.equal(originalMime, 'image/bmp')
    assert.equal(data.subarray(1, 4).toString('ascii'), 'PNG', '输出应为 PNG 签名')
    assert.ok(data.length > 40)
})

test('prepareImageBytes：SVG 转码为 PNG', async () => {
    const { data, mediaType, originalMime } = await prepareImageBytes(path.join(fixtures, 'img-sample.svg'))
    assert.equal(mediaType, 'image/png')
    assert.equal(originalMime, 'image/svg+xml')
    assert.equal(data.subarray(1, 4).toString('ascii'), 'PNG', '输出应为 PNG 签名')
    assert.ok(data.length > 60, 'SVG 渲染后应有内容，而不是空图')
})

test('prepareImageBytes：不存在的文件抛错', async () => {
    await assert.rejects(
        () => prepareImageBytes(path.join(fixtures, 'no-such.png')),
        (e) => e instanceof Error,
    )
})
