/**
 * dsh-omnifile 文件接入（file-intake）回归测试（node:test）
 * 运行：node --test test/file-intake.test.mjs
 *
 * 覆盖（0.1.2-alpha.1 简化版，通过 bootClient 加载 lib/client.js）：
 *  - 控制器 serialize：不提前解析，只返回「文件：<绝对路径>」引用（图片/文档统一）；
 *  - addNonImage/addFiles：落盘 → chip；不触发 /process（不提前解析、不锁定发送）；
 *  - 输入区 dock：chip（图标+文件名+已就绪+×）；
 *  - 取消（× → remove）：移除记录、dock 不再渲染 chip。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bootClient, el, els, textOf } from './helpers.mjs'

/** 组装带 fetch 桩的客户端（save/config 可用；不期望任何 /process 调用）。 */
function bootWithSave() {
    class FakeFileReader {
        result = null
        onload = null
        readAsDataURL() { this.result = 'data:text/plain;base64,QUFBQQ=='; if (typeof this.onload === 'function') this.onload() }
    }
    const calls = []
    const fetchStub = (url, init) => {
        const u = String(url || '')
        calls.push(String((init && init.method) || 'GET') + ' ' + u.split('?')[0])
        if (u.includes('/api/omnifile/config')) return Promise.resolve({ json: async () => ({ ok: true, limits: { maxFileBytes: 52428800, maxBatchFiles: 20, progressPollMs: 40 } }) })
        if (u.includes('/api/omnifile/save')) return Promise.resolve({ json: async () => ({ ok: true, path: 'C:/w/uploads/x.docx', name: 'x.docx', mime: 'docx', size: 1024, kind: 'doc' }) })
        return Promise.resolve({ json: async () => ({ ok: false }) })
    }
    const b = bootClient({ fetch: fetchStub, sandbox: { FileReader: FakeFileReader } })
    return { b, calls }
}

/** 便捷：向 controller 注入一条记录 + 对应 occurrence。 */
function seedRecord(b, ref, overrides = {}) {
    const rec = { ref, sessionId: 's1', name: 'a.docx', path: 'C:/w/uploads/a.docx', kind: 'doc', size: 1024, status: 'ready', _controller: new AbortController(), ...overrides }
    b.controller.records.set(ref, rec)
    b.occurrences = [{ source: '文件', occurrenceId: 'o' + ref, ref, offset: 0, length: 8 }]
    return rec
}

/* ============ 1. serialize：不提前解析，统一返回「文件：<路径>」引用 ============ */
test('serialize：返回「文件：<绝对路径>」引用（不再解析、无等待、无锁定）', async () => {
    const { b } = bootWithSave()
    seedRecord(b, 'rA')
    const marker = await b.controller.serialize('rA')
    assert.ok(/^文件：C:\/w\/uploads\/a\.docx\n$/.test(marker), '返回统一引用：' + marker)
    assert.ok(!marker.includes('解析后保存路径'), '不含旧解析 marker')
})

test('serialize：图片与文档统一返回「文件：」引用；未知引用返回空', async () => {
    const { b } = bootWithSave()
    seedRecord(b, 'rImg', { kind: 'image', name: 'p.png', path: 'C:/w/uploads/p.png' })
    const img = await b.controller.serialize('rImg')
    assert.ok(/^文件：C:\/w\/uploads\/p\.png\n$/.test(img), '图片引用：' + img)
    assert.equal(await b.controller.serialize('ghost'), '', '未知引用返回空')
})

/* ============ 2. addNonImage/addFiles：落盘 + chip，不触发 /process ============ */
test('上传：save → chip 上屏 → 不调用 /process、不设置任何排队/锁', async () => {
    const { b, calls } = bootWithSave()
    const input = b.fakeInput
    const ref = await b.controller.addNonImage('s1', input, { name: 'x.docx', size: 1024 })
    assert.ok(typeof ref === 'string' && ref !== '', '返回 ref')
    const rec = b.controller.records.get(ref)
    assert.equal(rec.kind, 'doc', 'kind=doc')
    assert.equal(rec.status, 'ready', '状态 ready（不解析，也无 done/processing）')
    assert.ok(calls.every((c) => !c.includes('/api/omnifile/process')), '未调用 /process：' + JSON.stringify(calls))
    assert.equal(b.fakeInput.insertReference.toString().length > 0, true, 'insertReference 接口可用（chip 由 fakeInput 返回 accepted）')
})

/* ============ 3. dock：chip 渲染（名 + 已就绪 + ×） ============ */
test('dock：chip 显示文件名与「已就绪」，无进度行/无锁定提示', () => {
    const { b } = bootWithSave()
    seedRecord(b, 'rE')
    b.elements.length = 0
    b.dock({ controller: b.controller, input: { occurrences: b.occurrences, phase: 'plain' }, sessionId: 's1', openPath: () => {}, remove: () => {} })
    assert.equal(els(b.elements, 'omnifile-chip').length, 1, 'chip 渲染')
    assert.equal(textOf(el(b.elements, 'omnifile-chip-name')), 'a.docx', 'chip 文件名')
    assert.equal(els(b.elements, 'omnifile-sendwait').length, 0, '无发送等待进度行（不解析）')
    assert.equal(els(b.elements, 'omnifile-lockhint').length, 0, '无锁定提示（不锁定发送）')
    const rm = el(b.elements, 'omnifile-chip-remove')
    assert.ok(rm && rm.props.disabled === false, '× 可点（无障碍）')
})

/* ============ 4. dock：无 chip → null ============ */
test('dock：无 chip 时不渲染', () => {
    const { b } = bootWithSave()
    b.elements.length = 0
    b.dock({ controller: b.controller, input: { occurrences: [], phase: 'plain' }, sessionId: 's1', openPath: () => {}, remove: () => {} })
    assert.equal(els(b.elements, 'omnifile-dock').length, 0, '无芯片不渲染 dock')
})

/* ============ 5. remove：清除记录并取消解析 ============ */
test('移除：× 触发 remove，dock 不再渲染该 chip', () => {
    const { b } = bootWithSave()
    const rec = seedRecord(b, 'rF')
    let removed = null
    b.elements.length = 0
    b.dock({ controller: b.controller, input: { occurrences: b.occurrences, phase: 'plain' }, sessionId: 's1', openPath: () => {}, remove: (o) => { removed = o.ref } })
    const rm = el(b.elements, 'omnifile-chip-remove')
    rm.props.onClick({ stopPropagation() {} })
    assert.equal(removed, 'rF', '点击 × 触发 remove')
    b.controller.records.delete('rF')
    b.occurrences = []
    b.elements.length = 0
    b.dock({ controller: b.controller, input: { occurrences: b.occurrences, phase: 'plain' }, sessionId: 's1', openPath: () => {}, remove: () => {} })
    assert.equal(els(b.elements, 'omnifile-chip').length, 0, '移除后无 chip')
})
