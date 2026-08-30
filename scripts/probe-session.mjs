// dump 指定 session 的尾部事件概览（type/seq/turn + 内容摘要截断）
import { createZstdDecompress } from 'node:zlib'
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'

const file = process.argv[2]
const tail = Number(process.argv[3] || 60)
if (!existsSync(file)) { console.error('no file'); process.exit(1) }
const ZSTD_MAGIC = 0xfd2fb528
function scanFrames(buf) {
  const frames = []; let offset = 0
  while (offset < buf.length) {
    const start = offset
    if (buf.length - offset < 4 || buf.readUInt32LE(offset) !== ZSTD_MAGIC) break
    offset += 4
    const descriptor = buf.readUInt8(offset); offset += 1
    const contentSizeFlag = descriptor >>> 6
    const singleSegment = (descriptor & 32) !== 0
    const checksum = (descriptor & 4) !== 0
    const dictionaryFlag = descriptor & 3
    const dictionaryBytes = dictionaryFlag === 3 ? 4 : dictionaryFlag
    const contentSizeBytes = contentSizeFlag === 0 ? (singleSegment ? 1 : 0) : 1 << contentSizeFlag
    const remainingHeaderBytes = (singleSegment ? 0 : 1) + dictionaryBytes + contentSizeBytes
    if (buf.length - offset < remainingHeaderBytes) break
    offset += remainingHeaderBytes
    for (;;) {
      if (buf.length - offset < 3) return frames
      const blockHeader = buf.readUIntLE(offset, 3); offset += 3
      const lastBlock = (blockHeader & 1) !== 0
      const blockType = blockHeader >>> 1 & 3
      const blockSize = blockHeader >>> 3
      if (blockType === 3) return frames
      const payloadBytes = blockType === 1 ? 1 : blockSize
      if (buf.length - offset < payloadBytes) return frames
      offset += payloadBytes
      if (lastBlock) break
    }
    if (checksum) { if (buf.length - offset < 4) return frames; offset += 4 }
    frames.push({ start, end: offset })
  }
  return frames
}
async function decompress (frame) {
  const out = []; await new Promise((res, rej) => {
    const stream = createZstdDecompress()
    stream.on('data', (c) => out.push(c)); stream.on('end', res); stream.on('error', rej)
    stream.end(frame)
  })
  return Buffer.concat(out).toString('utf8')
}
const frames = scanFrames(readFileSync(file))
const plain = []
for (const fr of frames) plain.push(await decompress(readFileSync(file).subarray(fr.start, fr.end)))
const lines = plain.join('\n').split('\n').filter((l) => l.trim() !== '')
const start = Math.max(0, lines.length - tail)
const SKIP = /agent-instructions|available_skills|Current runtime context/i
for (let i = start; i < lines.length; i++) {
  const l = lines[i]
  let o
  try { o = JSON.parse(l) } catch { continue }
  if (SKIP.test(l) && o.type === 'user/message') continue
  const d = o.data || {}
  let preview = ''
  if (o.type === 'user/message') preview = JSON.stringify(d.content || '').slice(0, 200)
  else if (o.type === 'assistant/message') preview = JSON.stringify((d.message && d.message.content || []).map(b => b.type + ':' + String(b.text || b.name || '').slice(0, 60)).slice(0, 4))
  else if (o.type === 'assistant/chunk') preview = JSON.stringify(d.chunk).slice(0, 160)
  else if (o.type === 'tool/call') preview = d.name + ' ' + String(d.arguments || '').slice(0, 120)
  else if (o.type === 'tool/result') preview = 'result len=' + JSON.stringify(d.message && d.message.content || '').length
  else if (o.type === 'request/header') preview = 'provider=' + JSON.stringify(d.header && d.header.config)
  else if (o.type === 'agent/inbox/spliced') preview = JSON.stringify((d.inserted || []).map(x => (x.content || []).map(b => b.type).join(','))).slice(0, 200)
  else preview = String(Object.keys(d).join(','))
  console.log('#' + i + ' seq=' + o.seq + ' ' + o.type + (o.turn !== undefined ? ' turn=' + o.turn + ' step=' + o.step : '') + ' :: ' + preview)
}
