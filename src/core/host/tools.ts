/**
 * dsh-omnifile — 模型工具「dshomnifile」：按需解析用户上传的文件。
 *
 * 定位（用户诉求）：所有文件不提前解析，由模型自行调用本工具——
 *  - 图片：交给插件配置的多模态大模型识别（带用户问题）；
 *  - 文档（doc/media）：用 anydoc 提取 Markdown；
 *  - 文本：直接读取；
 *  - 其余（二进制等）：忽略，提示用本地软件打开。
 * 基座本身支持图片输入时，工具描述指引图片优先用内置 read_image。
 */
import { defineTool } from '@deepseek-ai/dsh-tools'
import fs from 'node:fs/promises'
import { formatFromPath, toMarkdownBytes } from '@firecrawl/anydoc'
import { messageOf } from '../index.js'
import { fileKind } from './extensions.js'
import { describeImageCached } from './vision.js'
import { appendTelemetry } from './routes.js'

const TOOL_NAME = 'dshomnifile'

/** dsh-tools 的 value-schema DSL（plain JSON schema）：输出为 { text: string }。 */
const OUTPUT_SCHEMA = {
    type: 'object',
    additionalProperties: false,
    properties: {
        text: { type: 'string', required: true },
    },
} as const

/** 校验 path 是本插件上传到 uploads 目录内的文件（供模型从「文件：<路径>」提示中取用）。 */
async function resolveUploadFile(rawPath: string): Promise<string> {
    const raw = String(rawPath ?? '').trim()
    if (raw === '') throw new Error('缺少文件路径 path')
    const norm = raw.replace(/\\/g, '/')
    if (!/\/uploads\//.test(norm)) throw new Error('仅支持解析本插件上传到 uploads 目录内的文件：' + raw)
    let st
    try {
        st = await fs.stat(raw)
    } catch (error) {
        throw new Error('文件不存在或不可读：' + messageOf(error))
    }
    if (!st.isFile()) throw new Error('路径不是文件：' + raw)
    return raw
}

/** 按文件类型解析：图片→多模态（带问题）；文档→anydoc；文本→直读；其他→忽略。 */
async function parseForTool(ctx: any, cfg: Record<string, any>, raw: string, question: string | undefined): Promise<string> {
    const kind = fileKind(raw)
    if (kind === 'image') {
        const text = await describeImageCached(ctx, cfg, raw, question)
        return '\n图片解析结果（' + raw + '）：\n' + text
    }
    if (kind === 'text') {
        const text = await fs.readFile(raw, 'utf8')
        return '\n文本内容（' + raw + '）：\n' + text
    }
    if (kind === 'doc' || kind === 'media') {
        const bytes = await fs.readFile(raw)
        const fmt = typeof formatFromPath === 'function' ? formatFromPath(raw) : undefined
        const md = await toMarkdownBytes(bytes, fmt ?? undefined)
        return '\n文档解析结果（' + raw + '）：\n' + (md && md.length > 0 ? md : '（anydoc 未能提取到内容）')
    }
    return '\n该文件类型暂不支持解析（已忽略，可用本地软件打开查看）：' + raw
}

/** 注册模型工具（ctx.tools）。getConfig 由组合根注入（读取当前生效配置）。 */
export function registerOmnifileTool(ctx: any, getConfig: () => Record<string, any>): void {
    let tools: any
    try {
        tools = ctx && typeof ctx.get === 'function' ? ctx.get('tools') : undefined
    } catch {
        tools = undefined
    }
    if (tools === undefined || typeof tools.register !== 'function') return

    tools.register((defineTool as any)({
        name: TOOL_NAME,
        description:
            '按需解析用户上传的文件并返回内容。'
            + '用户会话中每个上传文件的引用形如「文件：<绝对路径>」：当你需要读取其中的内容时，'
            + '调用本工具并把 path 设为该路径：'
            + '  - 图片：交给插件配置的多模态大模型识别（会自动携带你对图片的问题/要求）；'
            + '    如果基座模型本身支持图片输入，请优先使用内置 read_image 工具，不要用本工具看图；'
            + '  - 文档（Word/Excel/PDF/PPT 等）：用 anydoc 提取 Markdown 文本；'
            + '  - 纯文本：直接返回内容；'
            + '  - 其他类型（二进制等）：返回不支持提示，可建议用户用本地软件打开。',
        parameters: {
            path: {
                type: 'string',
                required: true,
                description: '文件的绝对路径，取自用户消息中的“文件：<路径>”引用。',
            },
            question: {
                type: 'string',
                description: '可选：针对该文件的具体问题或要求（例如图片转写所有文字、总结要点、数据提取）。',
            },
        },
        output: {
            schema: OUTPUT_SCHEMA,
            render: (_args: any, value: any) => [{ type: 'text', text: String((value && value.text) ?? '') }],
        },
        execute: async (args: any) => {
            const started = Date.now()
            let rawValue: string
            let kind = 'unknown'
            try {
                rawValue = await resolveUploadFile(String(args?.path ?? ''))
                const question = typeof args?.question === 'string' && args.question.trim() !== ''
                    ? args.question.trim()
                    : undefined
                const cfg = getConfig()
                kind = fileKind(rawValue)
                void appendTelemetry('info', 'tool-start', { path: rawValue, kind, question: question ? question.slice(0, 60) : undefined, execMs: Date.now() - started })
                const text = await parseForTool(ctx, cfg, rawValue, question)
                void appendTelemetry('info', 'tool-done', { path: rawValue, kind, len: text.length, execMs: Date.now() - started })
                return { text }
            } catch (error) {
                const msg = messageOf(error)
                void appendTelemetry('warn', 'tool-error', { path: String(args?.path ?? ''), kind, error: msg.slice(0, 200), execMs: Date.now() - started })
                throw error
            }
        },
        presentCall: (args: any) => ({
            card: 'generic',
            title: 'dshomnifile 解析文件',
            kind: 'vision',
            rawInput: String(args?.path ?? ''),
        }),
    }))
}

export { TOOL_NAME }
