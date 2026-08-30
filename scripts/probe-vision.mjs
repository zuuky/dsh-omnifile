// 验证 local-vision 在带 reasoning 参数时是否只出思考、无 content
import { readFileSync } from 'node:fs'
const cred = readFileSync(process.env.USERPROFILE + '/.dsh/.credentials.yaml', 'utf8')
const m = cred.match(/LOCAL_VISION_API_KEY:\s*["']?([^"'\s]+)/)
const key = m[1]
const base = 'http://10.218.230.4:8005/v1'
const headers = { 'content-type': 'application/json', authorization: 'Bearer ' + key }
const png = readFileSync('D:/deepseek/dsh-omnifile/uploads/1788062562652-333.png').toString('base64')

async function call(label, extra) {
  console.error('\n===== ' + label + ' =====')
  const body = {
    model: 'general-model', max_tokens: 2048,
    messages: [{ role: 'user', content: [
      { type: 'text', text: '请简要描述这张图片的内容' },
      { type: 'image_url', image_url: { url: 'data:image/png;base64,' + png } },
    ] }],
    ...(extra || {}),
  }
  const res = await fetch(base + '/chat/completions', { method: 'POST', headers, body: JSON.stringify(body) })
  const text = await res.text()
  console.error('HTTP', res.status)
  if (res.status !== 200) { console.log(text.slice(0, 900)); return }
  const o = JSON.parse(text)
  const ch = o.choices && o.choices[0]
  const msg = (ch && ch.message) || {}
  console.log('keys:', Object.keys(msg).join(','))
  if (msg.reasoning_content) console.log('reasoning_content len:', msg.reasoning_content.length, 'head:', msg.reasoning_content.slice(0, 120))
  console.log('content:', JSON.stringify(msg.content).slice(0, 400))
  console.log('finish_reason:', ch && ch.finish_reason)
}

await call('with reasoning=max', { reasoning: 'max' })
await call('with reasoning=low', { reasoning: 'low' })
