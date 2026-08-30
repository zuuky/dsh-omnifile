// 临时取证：最新会话末尾的 user/message 与 assistant 事件（确认发送是否发生）
import { createZstdDecompress } from 'node:zlib'
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { join } from 'node:path'
const root = process.argv[2]
if (!root || !existsSync(root)) { console.error('no root'); process.exit(1) }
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
async function dec(f) {
  const out = []; await new Promise((res, rej) => {
    const st = createZstdDecompress()
    st.on('data', (c) => out.push(c)); st.on('end', res); st.on('error', rej)
    st.end(f)
  })
  return Buffer.concat(out).toString('utf8')
}
const list = []
for (const name of readdirSync(root)) {
  const p = join(root, name)
  if (!name.startsWith('session-') || !statSync(p).isDirectory()) continue
  const f = join(p, 'session.jsonl.zstd')
  if (existsSync(f)) list.push({ id: name, f, m: statSync(f).mtimeMs })
}
list.sort((a, b) => b.m - a.m)
for (const s of list.slice(0, 3)) {
  let lines = []
  try {
    const fs0 = frames(readFileSync(s.f))
    const plain = []
    for (const fr of fs0) plain.push(await dec(readFileSync(s.f).subarray(fr.s, fr.e)))
    lines = plain.join('\n').split('\n').filter((l) => l.trim() !== '')
  } catch { continue }
  const events = lines.map((l) => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean)
  const ums = events.filter((e) => e.type === 'user/message').slice(-6)
  const asm = events.filter((e) => e.type === 'assistant/message').slice(-3)
  console.log('\n===== ' + s.id + ' mtime=' + new Date(s.m).toISOString() + ' lines=' + lines.length + ' =====')
  for (const e of ums) {
    const c = JSON.stringify(e.data?.content || '')
    console.log('UM seq=' + e.seq + ' :: ' + (c.length > 400 ? c.slice(0, 400) + '…' : c))
  }
  if (asm.length) console.log('  assistant/message seq=' + asm.map((a) => a.seq).join(',') + ' (最近 ' + asm.length + ' 条)')
}
