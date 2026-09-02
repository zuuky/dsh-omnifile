/**
 * 传真/扫描 PDF 渲染回归测试（进程内 pdfjs-dist 渲染器，见 src/core/host/pdfrender.ts）。
 * 运行：node --test
 *
 * 背景：早期实现依赖 `npx pdf-to-png-converter`，该包向 pdf.js 传参时未配置 `wasmUrl`，
 * 导致 CCITT 传真 / JBIG2 编码的 1-bit 扫描件解码失败并被静默渲染成纯白页。
 * 本测试使用真实 CCITT 传真样本（test/fixtures/scanned-ccitt.pdf）做回归：
 * 渲染出的 PNG 必须包含非白色像素，且体积远超全白页。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pdfHasRasterImages, renderPdfPages } from '../lib/index.js'
import { createCanvas, loadImage } from '@napi-rs/canvas'

const fixture = path.resolve(import.meta.dirname, 'fixtures', 'scanned-ccitt.pdf')
const textFixture = path.resolve(import.meta.dirname, 'fixtures', 'pure-text.pdf')

test('pdfHasRasterImages：传真扫描 PDF 判为含位图（智能闸门触发条件）', { timeout: 30000 }, async () => {
    assert.ok(fs.existsSync(fixture), 'fixture 文件存在')
    assert.equal(await pdfHasRasterImages(fixture), true, '扫描页整页是位图 → true')
})

test('pdfHasRasterImages：纯文字 PDF 判为不含位图（保持轻量直取）', { timeout: 30000 }, async () => {
    assert.ok(fs.existsSync(textFixture), '纯文字 fixture 存在')
    assert.equal(await pdfHasRasterImages(textFixture), false, '纯文字页无位图 → false')
})

test('renderPdfPages：CCITT 传真扫描 PDF 渲染出非白页（回归，缺失 wasmUrl 会输出全白页）', { timeout: 30000 }, async () => {
    assert.ok(fs.existsSync(fixture), 'fixture 文件存在')
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-omnifile-ccitt-'))
    try {
        const pages = await renderPdfPages(fixture, outDir, { scale: 2 })
        assert.equal(pages.length, 1, '应输出 1 页')
        const png = fs.readFileSync(pages[0])

        /* 全白 A4@2x 页压缩后仅 ~11KB；内容页远大于此（旧 bug 的典型信号就是 11617B 白页）。 */
        assert.ok(png.length > 20000, 'PNG 体积应远大于全白页（~11KB），实际 ' + png.length + 'B')

        /* 解码 PNG 统计非白像素：全白说明传真图像未被解码。 */
        const img = await loadImage(png)
        const canvas = createCanvas(img.width, img.height)
        const ctx = canvas.getContext('2d')
        ctx.drawImage(img, 0, 0)
        const data = ctx.getImageData(0, 0, img.width, img.height).data
        let nonWhite = 0
        for (let i = 0; i < data.length; i += 4) {
            if (data[i] < 240 || data[i + 1] < 240 || data[i + 2] < 240) nonWhite++
        }
        assert.ok(nonWhite > 0, '非白像素应大于 0（实际 ' + nonWhite + '）')
    } finally {
        fs.rmSync(outDir, { recursive: true, force: true })
    }
})

test('renderPdfPages：不存在的文件抛出错误（不产出半成品目录）', async () => {
    await assert.rejects(
        () => renderPdfPages(path.join(os.tmpdir(), 'no-such-' + Date.now() + '.pdf'), os.tmpdir()),
        (e) => e instanceof Error,
        '文件不存在应抛错',
    )
})
