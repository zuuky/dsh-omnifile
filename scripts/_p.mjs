// 查会话 user/message + assistant（含报错）
import { createZstdDecompress } from 'node:zlib'
import { readFileSync, existsSync } from 'node:fs'
const f = process.argv[2]
if (!existsSync(f)) { console.error('no file'); process.exit(1) }
const MAGIC = 0xfd2fb528
function frames(buf) {
  const out = []; let o = 0
  while (o < buf.length) {
    if (buf.length - o < 4 || buf.readUInt32LE(o) !== MAGIC) break
    const s = o; o += 4
    const desc = buf.readUInt8(o); o += 1
    const csf = desc >>> 6, ss = (desc & 32) !== 0, ck = (desc & 4) !== 0, dict = desc & 3
    const dictB = dict === 3 ? 4 : dict
    const csb = csf === 0 ? (ss ? 1 : 0) : 1 << csf
    const rem = (ss ? 0 : 1) + dictB + csb
    if (buf.length - o < rem) break
    o += rem
    for (;;) {
      if (buf.length - o < 3) return out
      const bh = buf.readUIntLE(o, 3); o += 3
      const last = (bh & 1) !== 0, bt = bh >>> 1 & 3, bs = bh >>> 3
      if (bt === 3) return out
      const pb = bt === 1 ? 1 : bs
      if (buf.length - o < pb) return out
      o += pb
      if (last) break
    }
    if (ck) { if (buf.length - o < 4) return out; o += 4 }
    out.push({ s, e: o })
  }
  return out
}
async function dec(b) {
  const out = []; await new Promise((res, rej) => {
    const st = createZstdDecompress()
    st.on('data', (c) => out.push(c)); st.on('end', res); st.on('error', rej)
    st.end(b)
  })
  return Buffer.concat(out).toString('utf8')
}
const fs0 = frames(readFileSync(f))
const plain = []
for (const fr of fs0) plain.push(await dec(readFileSync(f).subarray(fr.s, fr.e)))
const lines = plain.join('\n').split('\n').filter((l) => l.trim() !== '')
const events = lines.map((l) => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean)
const ums = events.filter((e) => e.type === 'user/message')
console.log('lines=' + lines.length + ' user/message=' + ums.length)
console.log('\n--- last user/messages ---')
for (const e of ums.slice(-6)) {
  const c = JSON.stringify(e.data?.content || '')
  const tag = /解析后保存路径/.test(c) ? 'MARKER' : 'plain'
  console.log('[' + tag + '] seq=' + e.seq + ' :: ' + (c.length > 780 ? c.slice(0, 780) + '…' : c) + '\n')
}
console.log('--- last 12 events (type+seq) ---')
for (const e of events.slice(-12)) {
  const c = JSON.stringify(e.data?.content || '')
  console.log(e.type + ' seq=' + e.seq + ' op=' + e.surfaceOp + ' :: ' + (c.length > 300 ? c.slice(0, 300) + '…' : c))
}
