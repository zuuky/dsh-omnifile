// 会话 zstd 探针：--tail <N> <sessionId?>（默认最新）打印尾部事件；--users 打印所有 user/message
import { createZstdDecompress } from 'node:zlib'
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { join } from 'node:path'
const root = process.argv[2]
if (!root || !existsSync(root)) { console.error('no root'); process.exit(1) }
const ZSTD_MAGIC = 0xfd2fb528
function scanFrames(buf) {
  const frames = []; let offset = 0
  while (offset < buf.length) {
    const start = offset
    if (buf.length - offset < 4 || buf.readUInt32LE(offset) !== ZSTD_MAGIC) break
    offset += 4
    const descriptor = buf.readUInt8(offset); offset += 1
    const csf = descriptor >>> 6; const ss = (descriptor & 32) !== 0; const ck = (descriptor & 4) !== 0
    const dict = descriptor & 3; const dictB = dict === 3 ? 4 : dict
    const csb = csf === 0 ? (ss ? 1 : 0) : 1 << csf
    const rem = (ss ? 0 : 1) + dictB + csb
    if (buf.length - offset < rem) break
    offset += rem
    for (;;) {
      if (buf.length - offset < 3) return frames
      const bh = buf.readUIntLE(offset, 3); offset += 3
      const last = (bh & 1) !== 0; const bt = bh >>> 1 & 3; const bs = bh >>> 3
      if (bt === 3) return frames
      const pb = bt === 1 ? 1 : bs
      if (buf.length - offset < pb) return frames
      offset += pb
      if (last) break
    }
    if (ck) { if (buf.length - offset < 4) return frames; offset += 4 }
    frames.push({ start, end: offset })
  }
  return frames
}
async function dec (frame) {
  const out = []; await new Promise((res, rej) => {
    const stream = createZstdDecompress()
    stream.on('data', (c) => out.push(c)); stream.on('end', res); stream.on('error', rej)
    stream.end(frame)
  })
  return Buffer.concat(out).toString('utf8')
}
async function readSession(f) {
  const frames = scanFrames(readFileSync(f))
  const plain = []
  for (const fr of frames) plain.push(await dec(readFileSync(f).subarray(fr.start, fr.end)))
  return plain.join('\n').split('\n').filter((l) => l.trim() !== '')
}
const mode = process.argv[3]
const sessions = []
for (const name of readdirSync(root)) {
  const p = join(root, name)
  if (!name.startsWith('session-') || !statSync(p).isDirectory()) continue
  const f = join(p, 'session.jsonl.zstd')
  if (existsSync(f)) sessions.push({ id: name, file: f, mtime: statSync(f).mtimeMs })
}
sessions.sort((a, b) => b.mtime - a.mtime)

async function main() {
if (mode === '--users') {
  for (const s of sessions) {
    let lines
    try { lines = await readSession(s.file) } catch { continue }
    const um = lines.map(l => { try { return JSON.parse(l) } catch { return null } }).filter(e => e && e.type === 'user/message')
    if (um.length === 0) continue
    console.log('\n===== ' + s.id + ' mtime=' + new Date(s.mtime).toISOString() + ' um=' + um.length + ' =====')
    for (const e of um.slice(-8)) {
      const txt = JSON.stringify(e.data?.content || '')
      const brief = txt.length > 900 ? txt.slice(0, 900) + '…' : txt
      console.log('seq=' + e.seq + ' :: ' + brief)
    }
  }
  return
}
const target = process.argv[4]
const cand = target ? sessions.find((s) => s.id.startsWith(target)) : sessions[0]
if (!cand) { console.error('session not found'); process.exit(1) }
const lines = await readSession(cand.file)
console.log('SESSION', cand.id, 'lines=' + lines.length, 'mtime=' + new Date(cand.mtime).toISOString())
const tail = Math.max(20, Number(mode) || 80)
const start = Math.max(0, lines.length - tail)
for (let i = start; i < lines.length; i++) {
  let o
  try { o = JSON.parse(lines[i]) } catch { continue }
  const d = o.data || {}
  let preview = ''
  if (o.type === 'user/message' || o.type === 'assistant/message') preview = JSON.stringify(d.content || d.message?.content || '').slice(0, 500)
  else if (o.type === 'assistant/chunk' || o.type === 'reasoning-chunks' || o.type === 'text-chunks' || o.type === 'tool-call-chunks' || o.type === 'tool/result' || o.type === 'session/update' || o.type === 'log' || o.type === 'agent/*') continue
  else if (o.type === 'tool/call') preview = (d.name || '') + ' ' + String(d.arguments || '').slice(0, 70)
  else if (o.type === 'request/header') preview = JSON.stringify(d.header?.config || d.header?.route || '')
  else preview = String(Object.keys(d).join(','))
  console.log('#' + i + ' seq=' + o.seq + (o.turn !== undefined ? ' turn=' + o.turn + ' step=' + o.step : '') + ' ' + o.type + ' :: ' + preview)
}
}
await main()
