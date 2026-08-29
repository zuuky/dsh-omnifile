/**
 * dsh-omnifile 文件接入（file-intake）功能块回归测试（node:test）
 * 运行：node --test test/file-intake.test.mjs
 *
 * 覆盖：客户端控制器（上传/发送等待/防重复/移除解耦/提示清理）、
 *       输入区 dock chip + 发送等待进度行渲染、chip 置顶插入、@ 过滤，
 *       以及本功能块 CSS 静态断言。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clientSrc, bootClient, el, els, textOf } from './helpers.mjs'

/* ============ 1. CSS / 常量静态断言 ============ */
test('CSS：dock/chip/sendwait/上传按钮/拖拽遮罩存在且全宽', () => {
    assert.ok(clientSrc.indexOf('.omnifile-dock{') >= 0, 'dock 样式存在');
    assert.ok(clientSrc.indexOf('.omnifile-sendwait{') >= 0, 'sendwait 进度行样式存在');
    assert.ok(clientSrc.indexOf('.omnifile-chip{') >= 0, 'chip 样式存在');
    assert.ok(clientSrc.indexOf('.omnifile-upload-btn{') >= 0, '上传按钮样式存在');
    assert.ok(clientSrc.indexOf('.omnifile-overlay{') >= 0, '拖拽遮罩样式存在');
    assert.ok(clientSrc.indexOf('[data-input-backdrop] span[data-decoration="chip"]{') >= 0, '输入框 chip 指引样式存在');
});

/* ============ 2. 渲染：dock chip + sendwait 进度行 ============ */
test('渲染：草稿态 chip + 发送中 sendwait 进度行', async () => {
    const b = bootClient()
    b.controller.records.set('r1', { ref: 'r1', sessionId: 's1', name: '报告.docx', path: 'C:/x/1.docx', kind: 'doc', size: 12, status: 'processing', progressDetail: '识别内嵌图片 2/5' })
    b.occurrences = [{ source: '文件', occurrenceId: 'o1', ref: 'r1' }]
    b.elements.length = 0
    b.dock({ controller: b.controller, input: { occurrences: b.occurrences, phase: 'plain' }, openPath: () => {}, remove: () => {} })
    assert.equal(els(b.elements, 'omnifile-chip').length, 1, 'chip 渲染')
    assert.equal(els(b.elements, 'omnifile-sendwait').length, 0, '未发送 → 无进度行')
    assert.equal(textOf(el(b.elements, 'omnifile-chip-name')), '报告.docx', 'chip 文件名')

    /* 点发送 → awaitingSend → 对话区进度行实时显示 */
    const rec = b.controller.records.get('r1'); rec.awaitingSend = true; rec._waitNotified = true; rec.progressDetail = '识别内嵌图片 3/5'
    b.elements.length = 0
    b.dock({ controller: b.controller, input: { occurrences: b.occurrences, phase: 'plain' }, openPath: () => {}, remove: () => {} })
    const sw = els(b.elements, 'omnifile-sendwait')
    assert.equal(sw.length, 1, '发送中显示进度行')
    assert.ok(/正在解析文件 0\/1/.test(textOf(sw[0])) && /识别内嵌图片 3\/5/.test(textOf(sw[0])), '进度行内容实时')

    /* 全部完成 → 进度行消失 */
    rec.status = 'done'; rec.awaitingSend = false
    b.elements.length = 0
    b.dock({ controller: b.controller, input: { occurrences: b.occurrences, phase: 'plain' }, openPath: () => {}, remove: () => {} })
    assert.equal(els(b.elements, 'omnifile-sendwait').length, 0, '完成后进度行消失')
});

/* ============ 3. 渲染：处理中 × 可用（单个文件取消） ============ */
test('渲染：处理中文件 × 可用，点击触发 remove', () => {
    const b = bootClient()
    b.controller.records.set('r1', { ref: 'r1', sessionId: 's1', name: 'x.docx', path: 'C:/x/x.docx', kind: 'doc', size: 1, status: 'processing' })
    b.occurrences = [{ source: '文件', occurrenceId: 'o1', ref: 'r1' }]
    b.elements.length = 0
    let removed = false
    b.dock({ controller: b.controller, input: { occurrences: b.occurrences, phase: 'plain' }, openPath: () => {}, remove: () => { removed = true } })
    const rm = el(b.elements, 'omnifile-chip-remove')
    assert.ok(rm && rm.props.disabled === false, '处理中 × 可用')
    rm.props.onClick({ stopPropagation() {} })
    assert.ok(removed, '点击 × 触发 remove')
});

/* ============ 4. serialize：等待解析完成后发送 ============ */
test('serialize：等待解析完成后返回成功标记、解除等待态', async () => {
    let gates = []
    const b = bootClient({
        fetch: (url) => {
            const u = String(url || '')
            if (u.indexOf('/api/omnifile/config') >= 0) return Promise.resolve({ json: async () => ({ ok: true, limits: { maxFileBytes: 52428800, maxBatchFiles: 20, progressPollMs: 40 } }) })
            if (u.indexOf('/api/omnifile/status') >= 0) return Promise.resolve({ json: async () => ({ ok: true, progress: null }) })
            if (u.indexOf('/api/omnifile/process') >= 0) { let rel; const p = new Promise((r) => { rel = r }); gates.push(rel); return p.then(() => ({ json: async () => ({ ok: true, kind: 'text', parsedPath: 'C:/x/u/m.md', path: 'C:/x/u/p.docx' }) })) }
            return Promise.resolve({ json: async () => ({ ok: false }) })
        },
    })
    b.controller.records.set('rA', { ref: 'rA', sessionId: 's1', name: 'a.docx', path: 'C:/x/a.docx', kind: 'doc', size: 1, status: 'processing' })
    b.occurrences = [{ source: '文件', occurrenceId: 'oA', ref: 'rA' }]
    const ctl = new AbortController()
    const p = Promise.all([b.controller.serialize('rA', ctl.signal)])
    await new Promise((r) => setTimeout(r, 5)) // ensureCommon 微任务 + fetch 入队
    gates.forEach((g) => g())
    const parts0 = await p
    assert.ok(parts0.length === 1 && /解析后保存路径：/.test(parts0[0]), '返回成功 marker')
    assert.equal(b.controller.records.get('rA').awaitingSend, false, '解析后解除等待态')
});

/* ============ 5. 防重复发送 ============ */
test('防重复：等待期再次点发送被拒，首周期照常完成', async () => {
    let gates = []
    const b = bootClient({
        fetch: (url) => {
            const u = String(url || '')
            if (u.indexOf('/api/omnifile/config') >= 0) return Promise.resolve({ json: async () => ({ ok: true, limits: { maxFileBytes: 52428800, maxBatchFiles: 20, progressPollMs: 40 } }) })
            if (u.indexOf('/api/omnifile/status') >= 0) return Promise.resolve({ json: async () => ({ ok: true, progress: null }) })
            if (u.indexOf('/api/omnifile/process') >= 0) { let rel; const p = new Promise((r) => { rel = r }); gates.push(rel); return p.then(() => ({ json: async () => ({ ok: true, kind: 'text', parsedPath: 'C:/x/u/m.md', path: 'C:/x/u/p.docx' }) })) }
            return Promise.resolve({ json: async () => ({ ok: false }) })
        },
    })
    b.controller.records.set('rA', { ref: 'rA', sessionId: 's1', name: 'a.docx', path: 'C:/x/a.docx', kind: 'doc', size: 1, status: 'processing' })
    b.occurrences = [{ source: '文件', occurrenceId: 'oA', ref: 'rA' }]

    const c1 = new AbortController()
    const cyc1 = Promise.all([b.controller.serialize('rA', c1.signal)])
    const c2 = new AbortController()
    let dupErr = null
    try { await Promise.all([b.controller.serialize('rA', c2.signal), b.controller.serialize('rA', c2.signal)]) } catch (e) { dupErr = e && e.message || String(e) }
    assert.ok(dupErr && dupErr.indexOf('请勿重复点击') >= 0, '重复点击被拒：' + (dupErr || ''))

    gates.forEach((g) => g())
    const parts0 = await cyc1
    assert.ok(parts0.length === 1 && /解析后保存路径：/.test(parts0[0]), '首周期正常完成')
});

/* ============ 5.6 同会话连续两次发送：首次提交后锁必须释放 ============ */
test('锁释放：同一会话第一次发送（提交/草稿清空）后，第二次上传文件还能正常发送（不再误报请勿重复点击）', async () => {
    let calls = 0
    const b = bootClient({
        fetch: (url) => {
            const u = String(url || '')
            if (u.indexOf('/api/omnifile/config') >= 0) return Promise.resolve({ json: async () => ({ ok: true, limits: { maxFileBytes: 52428800, maxBatchFiles: 20, progressPollMs: 40 } }) })
            if (u.indexOf('/api/omnifile/status') >= 0) return Promise.resolve({ json: async () => ({ ok: true, progress: null }) })
            if (u.indexOf('/api/omnifile/process') >= 0) { calls += 1; return Promise.resolve({ json: async () => ({ ok: true, kind: 'doc', parsedPath: 'C:/x/u/m' + calls + '.md', path: 'C:/x/u/p' + calls + '.pdf' }) }) }
            return Promise.resolve({ json: async () => ({ ok: false }) })
        },
    })
    b.controller.records.set('rA', { ref: 'rA', sessionId: 's1', name: 'a.pdf', path: 'C:/x/a.pdf', kind: 'doc', size: 1, status: 'processing' })
    b.occurrences = [{ source: '文件', occurrenceId: 'oA', ref: 'rA' }]

    /* 第一次发送（文件 A） */
    const c1 = new AbortController()
    const first = await b.controller.serialize('rA', c1.signal)
    assert.ok(/解析后保存路径：/.test(first), '首次发送成功：' + first)

    /* 关键：模拟消息提交 → DSH 清空草稿（本会话所有 omnifile chip 占位符消失）→ 发布状态变更。
     * 订阅回调应在此时释放发送锁（旧实现 setTimeout(0) 在这里检测太早，锁残留 → 第二次必被误判）。 */
    b.occurrences = []
    b.publishState()

    /* 第二次发送（文件 B）：用户上传新文件后再次点发送，不再被「请勿重复点击」拦截。 */
    b.controller.records.set('rB', { ref: 'rB', sessionId: 's1', name: 'b.pdf', path: 'C:/x/b.pdf', kind: 'doc', size: 1, status: 'processing' })
    b.occurrences = [{ source: '文件', occurrenceId: 'oB', ref: 'rB' }]
    const c2 = new AbortController()
    const second = await b.controller.serialize('rB', c2.signal)
    assert.ok(/解析后保存路径：/.test(second) && calls === 2, '第二次发送正常发起 /process：' + second)

    /* 第三次（重复点击防护仍然有效：在解析等待期内再次点击/新信号 → 拒绝） */
    const c3 = new AbortController()
    let dupErr = null
    try { await b.controller.serialize('rB', c3.signal) } catch (e) { dupErr = e && e.message || String(e) }
    assert.ok(dupErr && dupErr.indexOf('请勿重复点击') >= 0, '等待期内重复点击仍被拦截：' + (dupErr || ''))
});

/* ============ 5.5 解析失败后重试 ============ */
test('重试：多模态 401/超时 解析失败后，再次发送会重新发起 /process 而非复用已失败的 promise', async () => {
    let calls = 0
    const b = bootClient({
        fetch: (url) => {
            const u = String(url || '')
            if (u.indexOf('/api/omnifile/config') >= 0) return Promise.resolve({ json: async () => ({ ok: true, limits: { maxFileBytes: 52428800, maxBatchFiles: 20, progressPollMs: 40 } }) })
            if (u.indexOf('/api/omnifile/status') >= 0) return Promise.resolve({ json: async () => ({ ok: true, progress: null }) })
            if (u.indexOf('/api/omnifile/process') >= 0) {
                calls += 1
                /* 第一次 500（多模态端点 401 等），第二次成功。 */
                if (calls === 1) return Promise.resolve({ json: async () => ({ ok: false, error: '多模态模型请求失败 HTTP 401' }), status: 500 })
                return Promise.resolve({ json: async () => ({ ok: true, kind: 'doc', parsedPath: 'C:/x/u/m.md', path: 'C:/x/u/p.pdf' }) })
            }
            return Promise.resolve({ json: async () => ({ ok: false }) })
        },
    })
    b.controller.records.set('rA', { ref: 'rA', sessionId: 's1', name: 'a.pdf', path: 'C:/x/a.pdf', kind: 'doc', size: 1, status: 'processing' })
    b.occurrences = [{ source: '文件', occurrenceId: 'oA', ref: 'rA' }]

    /* 首次发送：/process 失败 → record 进入 error 状态，标记携带失败原因与源路径。 */
    const c1 = new AbortController()
    const first = await b.controller.serialize('rA', c1.signal)
    assert.ok(/解析失败/.test(first), '首次失败标记：' + first)
    assert.equal(b.controller.records.get('rA').status, 'error', 'record 进入 error 态')
    assert.equal(calls, 1, '首次恰好发起一次 /process')

    /* 模拟上一发送周期结束（abort 释放防重复锁，等同发送取消后重新点发送）。 */
    c1.abort()
    await new Promise((r) => setTimeout(r, 5))

    /* 再次发送：重试应重新发起 /process（不再复用已 reject 的 promise）。 */
    const rec = b.controller.records.get('rA')
    const c2 = new AbortController()
    const second = await b.controller.serialize('rA', c2.signal)
    assert.ok(/解析后保存路径：/.test(second) && !/解析失败/.test(second), '重试成功标记：' + second)
    assert.equal(calls, 2, '重试重新发起 /process')
    assert.equal(b.controller.records.get('rA').status, 'done', '重试后 record 完成')
});

/* ============ 6. 移除与发送解耦 ============ */
test('移除文件不取消发送：被移除引用返回空、剩余照发', async () => {
    let gates = []
    const b = bootClient({
        fetch: (url) => {
            const u = String(url || '')
            if (u.indexOf('/api/omnifile/config') >= 0) return Promise.resolve({ json: async () => ({ ok: true, limits: { maxFileBytes: 52428800, maxBatchFiles: 20, progressPollMs: 40 } }) })
            if (u.indexOf('/api/omnifile/status') >= 0) return Promise.resolve({ json: async () => ({ ok: true, progress: null }) })
            if (u.indexOf('/api/omnifile/process') >= 0) { let rel; const p = new Promise((r) => { rel = r }); gates.push(rel); return p.then(() => ({ json: async () => ({ ok: true, kind: 'text', parsedPath: 'C:/x/u/m.md', path: 'C:/x/u/p.docx' }) })) }
            return Promise.resolve({ json: async () => ({ ok: false }) })
        },
    })
    b.controller.records.set('rA', { ref: 'rA', sessionId: 's1', name: 'a.docx', path: 'C:/x/a.docx', kind: 'doc', size: 1, status: 'processing' })
    b.controller.records.set('rB', { ref: 'rB', sessionId: 's1', name: 'b.pdf', path: 'C:/x/b.pdf', kind: 'doc', size: 1, status: 'processing' })
    b.occurrences = [{ source: '文件', occurrenceId: 'oA', ref: 'rA' }, { source: '文件', occurrenceId: 'oB', ref: 'rB' }]

    const ctl = new AbortController()
    const cycA = b.controller.serialize('rA', ctl.signal)
    const cycB = b.controller.serialize('rB', ctl.signal)
    await new Promise((r) => setTimeout(r, 5)) // 让两个 serialize 进入 /process

    /* 模拟用户移除 rA：记录删除 + 从草稿去掉（真实输入 state 会就此发布一次状态变更） */
    b.controller.records.delete('rA')
    b.occurrences = b.occurrences.filter((o) => o.ref !== 'rA')
    b.publishState()

    gates.forEach((g) => g())
    const markerA = await cycA
    const markerB = await cycB
    assert.equal(markerA, '', '被移除引用返回空（丢弃）')
    assert.ok(/解析后保存路径：/.test(markerB), '剩余文件 marker 正常')
    /* rB 仍在草稿中（发送未完）→ 订阅不应误释放锁 */
    assert.ok(b.controller._sendSignal.has('s1'), 'rB 等待解析期间锁仍持有')
    /* 消息提交：草稿全部清空 → 订阅收到状态变更 → 锁释放 */
    b.occurrences = []
    b.publishState()
    assert.ok(!b.controller._sendSignal.has('s1'), '提交后锁释放')
});

/* ============ 7. composer 提示清理 ============ */
test('发送提交后清理由"请勿重复点击"残留的提示', async () => {
    let gates = []
    const b = bootClient({
        fetch: (url) => {
            const u = String(url || '')
            if (u.indexOf('/api/omnifile/config') >= 0) return Promise.resolve({ json: async () => ({ ok: true, limits: { maxFileBytes: 52428800, maxBatchFiles: 20, progressPollMs: 40 } }) })
            if (u.indexOf('/api/omnifile/status') >= 0) return Promise.resolve({ json: async () => ({ ok: true, progress: null }) })
            if (u.indexOf('/api/omnifile/process') >= 0) { let rel; const p = new Promise((r) => { rel = r }); gates.push(rel); return p.then(() => ({ json: async () => ({ ok: true, kind: 'text', parsedPath: 'C:/x/u/m.md', path: 'C:/x/u/p.docx' }) })) }
            return Promise.resolve({ json: async () => ({ ok: false }) })
        },
    })
    b.controller.records.set('rA', { ref: 'rA', sessionId: 's1', name: 'a.docx', path: 'C:/x/a.docx', kind: 'doc', size: 1, status: 'processing' })
    b.occurrences = [{ source: '文件', occurrenceId: 'oA', ref: 'rA' }]
    const cth = new AbortController()
    const p = Promise.all([b.controller.serialize('rA', cth.signal)])
    await new Promise((r) => setTimeout(r, 5))
    /* 重复点击产生的提示（模拟 composer notices 已有值） */
    b.setNotice('请勿重复点击')
    gates.forEach((g) => g())
    await p
    /* 发送提交（草稿清空）→ 发布状态变更 → 订阅触发 clearNotice + 释放锁 */
    b.occurrences = []
    b.publishState()
    assert.equal(b.noticeValue, null, '发送提交后提示被清理')
});

/* ============ 8. 文件 chip 置顶（#3）：无论输入框有无文字，chip 都在最前 ============ */
test('chip 位置：frontInsertSpan 始终返回正文之前（DETECT 坐标）的位置', () => {
    const b = bootClient()
    /* 输入框已有正文、无 chip → 插到最前（start=0） */
    const s1 = b.controller.frontInsertSpan({ state: { getSnapshot: () => ({ occurrences: [], draft: '你好 world', draftRev: 1 }) } })
    assert.equal(s1.start, 0, '无 chip 时插到正文最前')
    /* 已有 1 个文件 chip（clipboard offset=0，length=4，如 '@报告'），detect 里占 1 个 U+FFFC
     * → 下一个 chip 紧跟其后（detect 偏移 1，chip 区间 [0,1)） */
    const s2 = b.controller.frontInsertSpan({ state: { getSnapshot: () => ({ occurrences: [{ source: '文件', offset: 0, length: 4 }], draft: '￼ hello', draftRev: 2 }) } })
    assert.equal(s2.start, 1, '已有 1 个 chip 时紧跟其后（detect 坐标）')
    /* 2 个文件 chip（detect '￼ ￼ hello'，clipboard '@ab @ab hello' → chip@clip0 与 chip@clip4）
     * → 紧跟最后一个 chip（detect 偏移 3） */
    const s3 = b.controller.frontInsertSpan({ state: { getSnapshot: () => ({ occurrences: [{ source: '文件', offset: 0, length: 3 }, { source: '文件', offset: 4, length: 3 }], draft: '￼ ￼ hello', draftRev: 3 }) } })
    assert.equal(s3.start, 3, '紧跟最后一个 chip 之后（detect 坐标）')
    /* 其它来源（非本插件）不参与：仍插最前 */
    const s4 = b.controller.frontInsertSpan({ state: { getSnapshot: () => ({ occurrences: [{ source: '其它', offset: 0, length: 3 }], draft: '￼ hello', draftRev: 4 }) } })
    assert.equal(s4.start, 0, '只看本插件 chip')
});

test('chip 位置：addNonImage 在输入框已有文字时调用 insertReference 于最前位置', async () => {
    const calls = []
    const b = bootClient({
        sandbox: {
            FileReader: class {
                onerror = null
                onload = null
                readAsDataURL(file) {
                    /* 模拟 readAsDataURL：'x' → data:application/octet-stream;base64,eA== */
                    if (this.onload) this.onload({ target: { result: 'data:application/octet-stream;base64,' + Buffer.from('x').toString('base64') } })
                    else this.onerror({ message: 'no onload' })
                }
            },
        },
        fetch: (url) => {
            const u = String(url || '')
            if (u.indexOf('/api/omnifile/config') >= 0) return Promise.resolve({ json: async () => ({ ok: true, limits: { maxFileBytes: 52428800, maxBatchFiles: 20, progressPollMs: 40 } }) })
            if (u.indexOf('/api/omnifile/save') >= 0) return Promise.resolve({ json: async () => ({ ok: true, path: 'C:/u/1.save', kind: 'doc', size: 12 }) })
            if (u.indexOf('/api/omnifile/process') >= 0) return Promise.resolve({ json: async () => ({ ok: true, kind: 'doc', parsedPath: 'C:/u/1.md' }) })
            if (u.indexOf('/api/omnifile/status') >= 0) return Promise.resolve({ json: async () => ({ ok: true, progress: null }) })
            return Promise.resolve({ json: async () => ({ ok: false }) })
        },
    })
    let snap = { occurrences: [{ ref: 'old', source: '文件', occurrenceId: 'o0', offset: 0 }], draft: '￼ 已有正文', draftRev: 9, phase: 'plain' }
    const customInput = {
        notify() {},
        notices: { set() {} },
        state: { getSnapshot: () => snap },
        insertReference(ref, span) {
            calls.push({ ref: ref.ref, label: ref.label, appearance: ref.appearance, clipboardText: ref.clipboardText, start: span.start, end: span.end })
            snap = { ...snap, draft: '￼ ￼ 已有正文', draftRev: snap.draftRev + 1, occurrences: [...snap.occurrences, { ref: ref.ref, source: '文件', occurrenceId: 'o' + snap.occurrences.length, offset: span.start }] }
            return true
        },
        addImages() {},
    }
    b.controller.ctx.get = (k) => {
        if (k === 'conversation') return { input: { for: () => customInput } }
        if (k === 'sessions') return { scope: () => ({}) }
        return undefined
    }
    await b.controller.addNonImage('s1', customInput, new File(['x'], '报告.txt', { type: 'text/plain' }))
    assert.equal(calls.length, 1, 'insertReference 被调用一次')
    /* 已有 chip 在 detect 偏移 [0,1)（1 个 U+FFFC），正文从第 2 字符开始 →
     * 新 chip 插在 detect 偏移 1（紧跟 chip、正文之前）；DSH 输入机在 0.1.2 用探测坐标。 */
    assert.equal(calls[0].start, 1, '输入框已有文字时 chip 插到最前（正文之前，detect 坐标）')
    /* issue2 修复：chip 显示标签用短名（不超最长显示宽度），并带文件图标 appearance，避免 @+完整长文件名溢出 */
    assert.ok(calls[0].label && calls[0].label.length <= 24, 'chip label 被缩短：' + calls[0].label)
    assert.equal(calls[0].appearance, 'file', 'chip 渲染为文件图标引用')
    assert.equal(calls[0].clipboardText, '[文件: 报告.txt]', 'clipboardText 保留完整文件名')
});

test('chip 位置：输入框只有文字（无 chip）时上传 → insertReference 于 start=0（最前）', async () => {
    const calls = []
    const b = bootClient({
        sandbox: {
            FileReader: class {
                onerror = null
                onload = null
                readAsDataURL() { if (this.onload) this.onload({ target: { result: 'data:application/octet-stream;base64,eA==' } }); else this.onerror({ message: 'no onload' }) }
            },
        },
        fetch: (url) => {
            const u = String(url || '')
            if (u.indexOf('/api/omnifile/config') >= 0) return Promise.resolve({ json: async () => ({ ok: true, limits: { maxFileBytes: 52428800, maxBatchFiles: 20, progressPollMs: 40 } }) })
            if (u.indexOf('/api/omnifile/save') >= 0) return Promise.resolve({ json: async () => ({ ok: true, path: 'C:/u/9.save', kind: 'text', size: 5 }) })
            if (u.indexOf('/api/omnifile/process') >= 0) return Promise.resolve({ json: async () => ({ ok: true, kind: 'text', parsedPath: 'C:/u/9.md' }) })
            if (u.indexOf('/api/omnifile/status') >= 0) return Promise.resolve({ json: async () => ({ ok: true, progress: null }) })
            return Promise.resolve({ json: async () => ({ ok: false }) })
        },
    })
    let snap = { occurrences: [], draft: '我已经输入了一些文字内容', draftRev: 3, phase: 'plain' }
    const customInput = {
        notify() {},
        notices: { set() {} },
        state: { getSnapshot: () => snap },
        insertReference(ref, span) {
            calls.push({ ref: ref.ref, start: span.start, end: span.end, draftRev: span.draftRev })
            snap = { ...snap, draft: '￼ ' + snap.draft, draftRev: snap.draftRev + 1, occurrences: [{ ref: ref.ref, source: '文件', occurrenceId: 'o1', offset: span.start }] }
            return true
        },
        addImages() {},
    }
    b.controller.ctx.get = (k) => {
        if (k === 'conversation') return { input: { for: () => customInput } }
        if (k === 'sessions') return { scope: () => ({}) }
        return undefined
    }
    await b.controller.addNonImage('s1', customInput, new File(['y'], '说明.txt', { type: 'text/plain' }))
    assert.equal(calls.length, 1, 'insertReference 被调用一次')
    assert.equal(calls[0].start, 0, '输入框只有文字时 chip 插到最前（start=0）')
    assert.equal(calls[0].end, 0, 'end=start')
    assert.equal(calls[0].draftRev, 3, '使用读取时的 draftRev 做 CAS')
});

/* ============ 多文件一次性添加：frontInsertSpan 用 DETECT 坐标（chip=1 个 U+FFFC）定位 ============ */
/** 镜像 DSH 0.1.2 输入机的 fake input：
 *  - detect 文本中 chip 占 1 个 U+FFFC；clipboard 文本中 chip 为 '@'+label（长度可大于 1）；
 *  - occurrence.offset/length 是 clipboard 坐标（与 true DSH projection 一致）；
 *  - insertReference 收到 DETECT span，写 '￼'，按其后是否有空格补一个分隔空格，并产生
 *    clipboard 坐标的 occurrence（clip 偏移 = detect 偏移 + 之前所有 chip 的 (clipLen-1) 之和）。 */
function dshLikeInput(initial = {}) {
    let detect = String(initial.detect ?? '')
    let draftRev = initial.draftRev ?? 0
    let chips = (Array.isArray(initial.occurrences) ? initial.occurrences.map((o) => ({ ...o })) : [])
    const listeners = new Set()
    const occs = () => chips.map((c) => ({
        source: c.source,
        ref: c.ref,
        occurrenceId: c.occurrenceId,
        label: c.label,
        appearance: c.appearance,
        offset: c.clipOffset,
        length: c.clipLen,
    }))
    const state = {
        getSnapshot: () => ({ occurrences: occs(), draft: detect, draftRev, phase: 'plain' }),
        subscribe: (fn) => { listeners.add(fn); return () => listeners.delete(fn) },
    }
    const insertReference = (ref, span) => {
        if (span.draftRev !== draftRev) return false
        const start = span.start
        const clipText = '@' + ref.label
        const clipLen = clipText.length
        /* detect→clipboard：该位置之前所有 chip 各多占 (clipLen-1) 个 clipboard 字符 */
        const before = chips.filter((c) => c.detectStart < start)
        const clipOffset = start + before.reduce((sum, c) => sum + (c.clipLen - 1), 0)
        const tail = detect.slice(start)
        const gap = tail.length === 0 || tail[0] !== ' ' ? ' ' : ''
        detect = detect.slice(0, start) + '￼' + gap + detect.slice(start)
        chips = [...chips, {
            ref: ref.ref,
            source: '文件',
            occurrenceId: 'o' + (chips.length + 1),
            label: ref.label,
            appearance: 'file',
            detectStart: start,
            clipOffset,
            clipLen,
        }].sort((a, b) => a.detectStart - b.detectStart)
        draftRev += 1
        publish()
        return true
    }
    const publish = () => { for (const fn of listeners) fn() }
    return {
        state,
        insertReference,
        get occurrences() { return occs() },
        get draft() { return detect },
        notify() {},
        notices: { set() {} },
        addImages() {},
    }
}

test('多文件一次性添加：每个文件都成为独立 chip，互不覆盖，且都进入解析', async () => {
    const processCalls = []
    const b = bootClient({
        sandbox: {
            FileReader: class {
                onerror = null
                onload = null
                readAsDataURL() { if (this.onload) this.onload({ target: { result: 'data:application/octet-stream;base64,' + Buffer.from('x').toString('base64') } }); else this.onerror({ message: 'no onload' }) }
            },
        },
        fetch: (url) => {
            const u = String(url || '')
            if (u.indexOf('/api/omnifile/config') >= 0) return Promise.resolve({ json: async () => ({ ok: true, limits: { maxFileBytes: 52428800, maxBatchFiles: 20, progressPollMs: 40 } }) })
            if (u.indexOf('/api/omnifile/save') >= 0) return Promise.resolve({ json: async () => ({ ok: true, path: 'C:/u/x.save', kind: 'doc', size: 12 }) })
            if (u.indexOf('/api/omnifile/process') >= 0) { processCalls.push(u); return Promise.resolve({ json: async () => ({ ok: true, kind: 'doc', parsedPath: 'C:/u/m.md' }) }) }
            if (u.indexOf('/api/omnifile/status') >= 0) return Promise.resolve({ json: async () => ({ ok: true, progress: null }) })
            return Promise.resolve({ json: async () => ({ ok: false }) })
        },
    })
    const input = dshLikeInput()
    b.controller.ctx.get = (k) => {
        if (k === 'conversation') return { input: { for: () => input } }
        if (k === 'sessions') return { scope: () => ({}) }
        return undefined
    }
    await b.controller.addFiles('s1', [
        new File(['x'], '资产管理部&信息技术部20211203会议纪要.pdf', { type: 'application/pdf' }),
        new File(['x'], 'IT预算管理项目需求说明书.doc', { type: 'application/msword' }),
        new File(['x'], '数字化精细化转型工作推进-客户收入贡献-管理费统计.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }),
    ])
    /* 三份文件都要插成独立 chip（不相交、不互相挤掉），且都触发后台解析 */
    assert.equal(input.occurrences.length, 3, '3 个文件各成独立 chip：' + JSON.stringify(input.occurrences))
    const spans = input.occurrences.map((o) => [o.offset, o.offset + o.length])
    for (let i = 0; i < spans.length; i++) {
        for (let j = i + 1; j < spans.length; j++) {
            assert.ok(spans[i][1] <= spans[j][0] || spans[j][1] <= spans[i][0], 'chip 区间不重叠')
        }
    }
    assert.equal(processCalls.length, 3, '3 个文件都进入后台解析（不再只有第一个被解析）')
    assert.equal(b.controller.records.size, 3, '3 个文件都有记录')
});

/* ============ 选完文件/图片后自动聚焦输入框 ============ */
test('聚焦：addFiles 添加文件/图片后自动 focus composer textarea', async () => {
    /* document 桩默认不引以为真；这里显式提供带可见性的 fake textarea，
     * focus 时把（vm 沙箱内的）document.activeElement 指向自身（模拟真实聚焦成功）。 */
    let focused = false
    const focusable = {
        disabled: false,
        readOnly: false,
        getClientRects: () => [{}],
        focus() { focused = true; if (typeof document !== 'undefined') document.activeElement = this },
    }
    const b = bootClient({
        composerTextarea: focusable,
        sandbox: {
            FileReader: class {
                onerror = null
                onload = null
                readAsDataURL() { if (this.onload) this.onload({ target: { result: 'data:application/octet-stream;base64,' + Buffer.from('x').toString('base64') } }); else this.onerror({ message: 'no onload' }) }
            },
        },
        fetch: (url) => {
            const u = String(url || '')
            if (u.indexOf('/api/omnifile/config') >= 0) return Promise.resolve({ json: async () => ({ ok: true, limits: { maxFileBytes: 52428800, maxBatchFiles: 20, progressPollMs: 40 } }) })
            if (u.indexOf('/api/omnifile/save') >= 0) return Promise.resolve({ json: async () => ({ ok: true, path: 'C:/u/x.save', kind: 'doc', size: 12 }) })
            if (u.indexOf('/api/omnifile/process') >= 0) return Promise.resolve({ json: async () => ({ ok: true, kind: 'doc', parsedPath: 'C:/u/m.md' }) })
            if (u.indexOf('/api/omnifile/status') >= 0) return Promise.resolve({ json: async () => ({ ok: true, progress: null }) })
            return Promise.resolve({ json: async () => ({ ok: false }) })
        },
    })
    const input = dshLikeInput()
    b.controller.ctx.get = (k) => {
        if (k === 'conversation') return { input: { for: () => input } }
        if (k === 'sessions') return { scope: () => ({}) }
        return undefined
    }
    await b.controller.addFiles('s1', [new File(['x'], 'a.pdf', { type: 'application/pdf' })])
    await new Promise((r) => setTimeout(r, 20))
    assert.ok(focused, 'addFiles 后 composer textarea 被 focus()')
    await new Promise((r) => setTimeout(r, 80))
    assert.equal(b.controller.records.size, 1, '文件已真实加入（记录存在）')
});

/* ============ 单次上传文件总数上限（图片+文档都计入） ============ */
test('上传上限：超过 maxBatchFiles 时按总数截断并提示，其余不再处理', async () => {
    const notices = []
    const processCalls = []
    const b = bootClient({
        sandbox: {
            FileReader: class {
                onerror = null
                onload = null
                readAsDataURL() { if (this.onload) this.onload({ target: { result: 'data:application/octet-stream;base64,' + Buffer.from('x').toString('base64') } }); else this.onerror({ message: 'no onload' }) }
            },
        },
        fetch: (url) => {
            const u = String(url || '')
            if (u.indexOf('/api/omnifile/config') >= 0) return Promise.resolve({ json: async () => ({ ok: true, limits: { maxFileBytes: 52428800, maxBatchFiles: 20, progressPollMs: 40 } }) })
            if (u.indexOf('/api/omnifile/save') >= 0) return Promise.resolve({ json: async () => ({ ok: true, path: 'C:/u/x.save', kind: 'doc', size: 12 }) })
            if (u.indexOf('/api/omnifile/process') >= 0) { processCalls.push(u); return Promise.resolve({ json: async () => ({ ok: true, kind: 'doc', parsedPath: 'C:/u/m.md' }) }) }
            if (u.indexOf('/api/omnifile/status') >= 0) return Promise.resolve({ json: async () => ({ ok: true, progress: null }) })
            return Promise.resolve({ json: async () => ({ ok: false }) })
        },
    })
    /* loadLimits 是异步的，测试里直接设上限（真实场景由 /config 加载）。 */
    b.controller.limits.maxBatchFiles = 3
    const input = dshLikeInput()
    b.controller.ctx.get = (k) => {
        if (k === 'conversation') return { input: { for: () => input } }
        if (k === 'sessions') return { scope: () => ({}) }
        return undefined
    }
    const realNotify = input.notify
    input.notify = (level, text) => { notices.push(String(text)) }
    /* 5 个文件，上限 3 → 只加前 3 个，其余截断并提示 */
    await b.controller.addFiles('s1', [
        new File(['x'], '一.pdf', { type: 'application/pdf' }),
        new File(['x'], '二.pdf', { type: 'application/pdf' }),
        new File(['x'], '三.pdf', { type: 'application/pdf' }),
        new File(['x'], '四.pdf', { type: 'application/pdf' }),
        new File(['x'], '五.pdf', { type: 'application/pdf' }),
    ])
    assert.equal(input.occurrences.length, 3, '只添加前 3 个文件：' + JSON.stringify(input.occurrences))
    assert.equal(b.controller.records.size, 3, '只登记前 3 个文件')
    assert.equal(processCalls.length, 3, '只解析前 3 个文件')
    const msg = notices.join('；')
    assert.ok(/一次最多添加 3 个文件/.test(msg), '提示携带上限与截断数量：' + msg)
    assert.ok(/后 2 个/.test(msg), '提示说明被截断的数量：' + msg)
});

/* ============ 多文件「先全部显示、再排队解析」 ============ */
test('多文件上屏顺序：所有 chip 立即插入（不等 /process），/process 以限并发排队执行', async () => {
    /* /process 不 resolve（模拟长跑中的多模态解析）——即使如此，全部文件也应先上屏。 */
    const started = []
    const processOrder = []
    const b = bootClient({
        sandbox: {
            FileReader: class {
                onerror = null
                onload = null
                readAsDataURL() { if (this.onload) this.onload({ target: { result: 'data:application/octet-stream;base64,' + Buffer.from('x').toString('base64') } }); else this.onerror({ message: 'no onload' }) }
            },
        },
        fetch: (url) => {
            const u = String(url || '')
            if (u.indexOf('/api/omnifile/config') >= 0) return Promise.resolve({ json: async () => ({ ok: true, limits: { maxFileBytes: 52428800, maxBatchFiles: 20, progressPollMs: 40 } }) })
            if (u.indexOf('/api/omnifile/save') >= 0) return Promise.resolve({ json: async () => ({ ok: true, path: 'C:/u/' + Math.random() + '.save', kind: 'doc', size: 12 }) })
            if (u.indexOf('/api/omnifile/process') >= 0) {
                started.push(u)
                processOrder.push('process@' + started.length)
                /* 挂起：只记录“发起”，不返回结果 */
                return new Promise(() => {})
            }
            if (u.indexOf('/api/omnifile/status') >= 0) return Promise.resolve({ json: async () => ({ ok: false }) })
            return Promise.resolve({ json: async () => ({ ok: false }) })
        },
    })
    const input = dshLikeInput()
    b.controller.ctx.get = (k) => {
        if (k === 'conversation') return { input: { for: () => input } }
        if (k === 'sessions') return { scope: () => ({}) }
        return undefined
    }
    /* 7 个文件；/process 全部挂起 */
    await b.controller.addFiles('s1', [
        new File(['x'], '1.pdf', { type: 'application/pdf' }),
        new File(['x'], '2.pdf', { type: 'application/pdf' }),
        new File(['x'], '3.pdf', { type: 'application/pdf' }),
        new File(['x'], '4.pdf', { type: 'application/pdf' }),
        new File(['x'], '5.pdf', { type: 'application/pdf' }),
        new File(['x'], '6.pdf', { type: 'application/pdf' }),
        new File(['x'], '7.pdf', { type: 'application/pdf' }),
    ])
    /* 全部 7 个 chip 都要已经上屏（此前版本只显示 5 个，后面被挂起的 /process 卡住） */
    assert.equal(input.occurrences.length, 7, '7 个 chip 全部立即显示：' + JSON.stringify(input.occurrences.map((o) => o.ref)))
    assert.equal(b.controller.records.size, 7, '7 个记录全部登记')
    /* 客户端并发闸：同时进行的 /process 不超过 3（其余等待） */
    assert.equal(started.length, 3, '并发闸：首批只发起 3 个 /process（其余排队等待）：' + started.length)
    assert.deepEqual(processOrder, ['process@1', 'process@2', 'process@3'], '排队先到先出')
});

/* ============ 移除 chip（×）：按 DETECT 坐标删掉对应 chip ============ */
test('移除：remove 用 DETECT 坐标把目标 chip 从草稿删掉，并清除记录', async () => {
    const removes = []
    const b = bootClient()
    /* 两个文件 chip：clipboard offset 0(length 4='@aa') 与 4(length 4='@bb')，detect '￼ ￼ xx' */
    let snap = {
        occurrences: [
            { source: '文件', occurrenceId: 'o1', ref: 'r1', offset: 0, length: 4 },
            { source: '文件', occurrenceId: 'o2', ref: 'r2', offset: 4, length: 4 },
        ],
        draft: '￼ ￼ xx',
        draftRev: 7,
        phase: 'plain',
    }
    b.controller.records.set('r1', { ref: 'r1', sessionId: 's1', name: 'aa.txt', kind: 'text', size: 1, status: 'done' })
    b.controller.records.set('r2', { ref: 'r2', sessionId: 's1', name: 'bb.txt', kind: 'text', size: 1, status: 'done' })
    const customInput = {
        notify() {},
        notices: { set() {} },
        state: { getSnapshot: () => snap },
        insertText(text, span) {
            removes.push({ text, start: span.start, end: span.end, draftRev: span.draftRev })
            snap = { ...snap, occurrences: snap.occurrences.filter((o) => o.occurrenceId !== 'o1'), draftRev: snap.draftRev + 1 }
            return true
        },
    }
    b.controller.ctx.get = (k) => {
        if (k === 'conversation') return { input: { for: () => customInput } }
        if (k === 'sessions') return { scope: () => ({}) }
        return undefined
    }
    b.controller.remove('s1', { occurrenceId: 'o1', ref: 'r1' })
    /* 目标 chip 的 DETECT 区间为 [0,1)（clipboard offset 0 → detect 偏移 0 的 1 个 U+FFFC） */
    assert.equal(removes.length, 1, 'insertText 被调用一次')
    assert.equal(removes[0].start, 0, '删除起点 = chip 的 detect 偏移')
    assert.equal(removes[0].end, 1, '删除区间长度 = 1（detect 里 chip 只占 1 字符）')
    assert.equal(removes[0].draftRev, 7, '用读取时的 draftRev')
    assert.equal(b.controller.records.has('r1'), false, '被删 chip 的记录已清除')
    assert.equal(b.controller.records.has('r2'), true, '其它 chip 的记录保留')
});

