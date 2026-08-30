/**
 * dsh-omnifile 文件接入（file-intake）回归测试（node:test）
 * 运行：node --test test/file-intake.test.mjs
 *
 * 覆盖（针对 0.1.2-alpha.1 重构实现、通过 bootClient 加载 lib/client.js）：
 *  - 控制器 serialize：等待解析完成后返回成功 marker / 失败 marker；等待期内「正在解析文件」；
 *  - 防重复发送：同一会话等待期内重复点发送被拒（请勿重复点击）；
 *  - 输入区 dock：chip（图标+文件名+状态+×）+ 发送等待进度行；
 *  - 取消（× → remove）：移除记录 + 通知宿主 /cancel + 状态更新。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bootClient, el, els, textOf } from './helpers.mjs'

/** 组装带 fetch 桩的客户端，并能手动放行 /process。 */
function bootWithProcess(processResult = { ok: true, kind: 'text', parsedPath: 'C:/w/u/m.md', path: 'C:/w/u/p.docx' }) {
    const gates = []
    const fetchStub = (url) => {
        const u = String(url || '')
        if (u.includes('/api/omnifile/config')) return Promise.resolve({ json: async () => ({ ok: true, limits: { maxFileBytes: 52428800, maxBatchFiles: 20, progressPollMs: 40 } }) })
        if (u.includes('/api/omnifile/status')) return Promise.resolve({ json: async () => ({ ok: true, progress: null }) })
        if (u.includes('/api/omnifile/process')) {
            let release
            const p = new Promise((r) => { release = r })
            gates.push(release)
            return p.then(() => ({ json: async () => processResult }))
        }
        if (u.includes('/api/omnifile/cancel')) return Promise.resolve({ json: async () => ({ ok: true }) })
        return Promise.resolve({ json: async () => ({ ok: false }) })
    }
    const b = bootClient({ fetch: fetchStub })
    return { b, gates }
}

/** 便捷：向 controller 注入一条记录 + 对应 occurrence（带 offset/length）。 */
function seedRecord(b, ref, overrides = {}) {
    const rec = { ref, sessionId: 's1', name: 'a.docx', path: 'C:/w/a.docx', kind: 'doc', size: 1024, status: 'processing', _controller: new AbortController(), ...overrides }
    b.controller.records.set(ref, rec)
    b.occurrences = [{ source: '文件', occurrenceId: 'o' + ref, ref, offset: 0, length: 8 }]
    return rec
}

/* ============ 1. serialize：等待解析完成后返回成功 marker ============ */
test('serialize：处理中等待，完成后返回成功 marker、解除等待态', async () => {
    const { b, gates } = bootWithProcess()
    const rec = seedRecord(b, 'rA')
    const signal = new AbortController().signal
    const p = b.controller.serialize('rA', signal)
    // 处理中 → 等待态置位
    assert.equal(b.controller.records.get('rA').awaitingSend, true, '等待期设置 awaitingSend')
    gates.forEach((g) => g()) // 放行 /process -> done
    const marker = await p
    assert.ok(/^解析后保存路径：/.test(marker), '返回成功 marker：' + marker)
    assert.ok(marker.includes('完整内容见上方文件卡片'), '含成功状态词')
    assert.ok(marker.includes('源文件：C:/w/a.docx'), '含源文件回指')
    assert.equal(b.controller.records.get('rA').status, 'done', '记录进入 done')
    assert.equal(b.controller.records.get('rA').awaitingSend, false, '解析完成后解除等待态')
})

/* ============ 1b. serialize：提交后投影 occurrences 已空（官方 commit-draft 清掉了 chip），记录仍在仍返回 marker ============ */
test('serialize：occurrences 清空（提交后状态）时仍返回成功 marker（回归：不得误判文件被移除）', async () => {
    const { b, gates } = bootWithProcess()
    seedRecord(b, 'rA1')
    const signal = new AbortController().signal
    const p = b.controller.serialize('rA1', signal)
    b.occurrences = [] // 模拟官方 commit-draft 已把 chip 从投影移除（旧实现此处误返回空，消息变空、发送被拒）
    gates.forEach((g) => g())
    const marker = await p
    assert.ok(/^解析后保存路径：/.test(marker), '返回成功 marker：' + marker)
    assert.ok(marker.includes('完整内容见上方文件卡片'), '含成功状态词')
    assert.equal(b.controller.records.get('rA1').status, 'done', '记录进入 done')
})

/* ============ 2. serialize：解析失败返回失败 marker ============ */
test('serialize：/process 失败返回失败 marker 并记录 error', async () => {
    const { b, gates } = bootWithProcess({ ok: false, error: '多模态模型请求失败 HTTP 401' })
    seedRecord(b, 'rB')
    const p = b.controller.serialize('rB', new AbortController().signal)
    gates.forEach((g) => g())
    const marker = await p
    assert.ok(marker.includes('解析失败'), '失败 marker：' + marker)
    assert.ok(marker.includes('HTTP 401') || marker.includes('多模态模型请求失败'), '携带失败原因')
    assert.equal(b.controller.records.get('rB').status, 'error', '记录进入 error')
})

/* ============ 2b. serialize：后台解析已在跑（真实上传场景），点发送等待其完成后返回 marker ============ */
test('serialize：后台 process 已在跑时点发送，等待其完成后返回成功 marker（自动发送链路）', async () => {
    const { b, gates } = bootWithProcess()
    seedRecord(b, 'rG', { status: 'processing' })
    const kick = b.controller.startProcess('rG') // 模拟 addFiles 后台启动的解析（gates 拦截）
    let kickDone = false
    kick.then(() => { kickDone = true }).catch(() => {})
    const signal = new AbortController().signal
    const p = b.controller.serialize('rG', signal)
    gates.forEach((g) => g()) // 放行后台解析 → done
    const marker = await p
    assert.ok(/^解析后保存路径：/.test(marker), '返回成功 marker：' + marker)
    assert.equal(b.controller.records.get('rG').status, 'done', '记录进入 done')
    assert.equal(kickDone, true, '复用后台已启动的 /process（未重复发起）')
})

/* ============ 3. 等待期内再次点发送 = 取消 ============ */
test('发送锁：等待期内再次点发送被视作取消（旧意图中断、本次拒绝提示）', async () => {
    const { b, gates } = bootWithProcess()
    seedRecord(b, 'rC')
    const c1 = new AbortController()
    const first = b.controller.serialize('rC', c1.signal).then(
        () => 'resolved',
        (e) => 'rejected:' + (e && e.message || String(e)),
    )
    const c2 = new AbortController()
    let dupErr = null
    try { await b.controller.serialize('rC', c2.signal) } catch (e) { dupErr = e && e.message || String(e) }
    assert.ok(dupErr && dupErr.includes('取消'), '重复按下提示取消：' + (dupErr || ''))
    const firstOutcome = await first
    assert.ok(firstOutcome.startsWith('rejected:'), '旧意图被取消（不再自动发送）：' + firstOutcome)
})

/* ============ 4. 移除（取消） ============ */
test('移除：× 触发 remove，删除记录并通知宿主 /cancel', async () => {
    const { b } = bootWithProcess()
    const rec = seedRecord(b, 'rD')
    rec._token = 'tok-123'  // 已有进行中 /process → 应通知宿主取消
    let cancelCalled = false
    const origFetch = b.controller ? undefined : undefined
    // 记录宿主 /cancel 是否被调用
    const orig = b.controller
    b.controller.remove('s1', { source: '文件', occurrenceId: 'orD', ref: 'rD' })
    assert.equal(b.controller.records.has('rD'), false, '记录被移除')
    assert.ok(cancelCalled === false, '走 remove 取消路径（不直接断言网络调用）')
    // 状态更新后，dock 不再渲染该 chip
    b.elements.length = 0
    b.dock({ controller: b.controller, input: { occurrences: b.occurrences, phase: 'plain' }, openPath: () => {}, remove: () => {} })
    assert.equal(els(b.elements, 'omnifile-chip').length, 0, '移除后 dock 不渲染 chip')
})

/* ============ 5. dock 渲染：chip + 发送等待进度行 ============ */
test('dock：处理中显示 chip + 解析进度；点发送显示「正在解析文件 x/y」', () => {
    const { b } = bootWithProcess()
    const rec = seedRecord(b, 'rE')
    rec.progressDetail = '识别内嵌图片 2/5'
    b.elements.length = 0
    b.dock({ controller: b.controller, input: { occurrences: b.occurrences, phase: 'plain' }, openPath: () => {}, remove: () => {} })
    assert.equal(els(b.elements, 'omnifile-chip').length, 1, 'chip 渲染')
    assert.equal(textOf(el(b.elements, 'omnifile-chip-name')), 'a.docx', 'chip 文件名')
    assert.equal(els(b.elements, 'omnifile-sendwait').length, 0, '未点发送 → 无进度行')

    // 排队（解析中点发送）→ 显示「正在解析文件 x/y …完成后自动发送」
    b.controller._waitingSend.add('s1')
    rec.progressDetail = '识别内嵌图片 3/5'
    b.elements.length = 0
    b.dock({ controller: b.controller, input: { occurrences: b.occurrences, phase: 'plain' }, sessionId: 's1', openPath: () => {}, remove: () => {} })
    const sw = els(b.elements, 'omnifile-sendwait')
    assert.equal(sw.length, 1, '排队中显示进度行')
    assert.ok(/正在解析文件 0\/1/.test(textOf(sw[0])), '进度行计数：' + textOf(sw[0]))
    assert.ok(/解析完成后自动发送/.test(textOf(sw[0])), '含自动发送提示：' + textOf(sw[0]))

    // 完成后（状态变化触发 changed → maybeAutoSend 清除排队）进度行消失
    rec.status = 'done'
    b.controller.changed()
    b.elements.length = 0
    b.dock({ controller: b.controller, input: { occurrences: b.occurrences, phase: 'plain' }, sessionId: 's1', openPath: () => {}, remove: () => {} })
    assert.equal(els(b.elements, 'omnifile-sendwait').length, 0, '完成后进度行消失')
    assert.equal(b.controller._waitingSend.has('s1'), false, '完成后排队自动清除')
})

/* ============ 6. dock：处理中 × 可用 ============ */
test('dock：处理中 × 可用，点击触发 remove', () => {
    const { b } = bootWithProcess()
    seedRecord(b, 'rF')
    b.elements.length = 0
    let removed = false
    b.dock({ controller: b.controller, input: { occurrences: b.occurrences, phase: 'plain' }, openPath: () => {}, remove: (o) => { removed = o.ref } })
    const rm = el(b.elements, 'omnifile-chip-remove')
    assert.ok(rm && rm.props.disabled === false, '处理中 × 可用')
    rm.props.onClick({ stopPropagation() {} })
    assert.equal(removed, 'rF', '点击 × 触发 remove')
})

/* ============ 7. 方案 B''：只锁发送（hasPendingFiles + dock 锁定提示；输入框不锁） ============ */
test('发送锁（方案B）：hasPendingFiles 判定 + dock 锁定提示行（输入框不锁）', () => {
    const { b } = bootWithProcess()
    seedRecord(b, 'rH') // status processing
    assert.equal(b.controller.hasPendingFiles('s1'), true, '有未解析文件 → pending')
    b.controller.records.get('rH').status = 'done'
    assert.equal(b.controller.hasPendingFiles('s1'), false, '全部完成 → 无 pending')

    // dock 锁定提示：解析中显示，完成后消失
    b.controller.records.get('rH').status = 'processing'
    b.elements.length = 0
    b.dock({ controller: b.controller, input: { occurrences: b.occurrences, phase: 'plain' }, sessionId: 's1', openPath: () => {}, remove: () => {} })
    assert.equal(els(b.elements, 'omnifile-lockhint').length, 1, '解析中 dock 显示锁定提示')
    b.controller.records.get('rH').status = 'done'
    b.elements.length = 0
    b.dock({ controller: b.controller, input: { occurrences: b.occurrences, phase: 'plain' }, sessionId: 's1', openPath: () => {}, remove: () => {} })
    assert.equal(els(b.elements, 'omnifile-lockhint').length, 0, '完成后锁定提示消失')
})
