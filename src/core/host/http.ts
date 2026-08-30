/**
 * 宿主 HTTP 辅助：请求体读取 / JSON 响应。
 * 注：识图不再自己拼 HTTP 请求（走官方 ctx.llm.stream），因此不含 API Key 解析逻辑。
 */
import { MAX_REQUEST_BODY_BYTES } from './config.js'

function readBody(req: any, maxBytes: number): Promise<Buffer> {
    return new Promise((resolveBody, reject) => {
        const chunks: Buffer[] = []
        let total = 0
        let aborted = false
        req.on('data', (chunk: Buffer) => {
            total += chunk.length
            if (total > maxBytes) {
                aborted = true
                req.destroy()
                reject(new Error('request body too large'))
                return
            }
            chunks.push(chunk)
        })
        req.on('end', () => {
            if (aborted) return
            try {
                resolveBody(Buffer.concat(chunks))
            } catch (error) {
                reject(error)
            }
        })
        req.on('error', reject)
    })
}

function writeJson(res: any, status: number, body: unknown): void {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
    res.end(JSON.stringify(body))
}

async function readJsonBody(req: any, maxBytes: number = MAX_REQUEST_BODY_BYTES): Promise<Record<string, any>> {
    const buf = await readBody(req, maxBytes)
    try {
        return buf.length === 0 ? {} : JSON.parse(buf.toString('utf8'))
    } catch {
        throw new Error('请求体不是有效 JSON')
    }
}

export { readBody, writeJson, readJsonBody }
