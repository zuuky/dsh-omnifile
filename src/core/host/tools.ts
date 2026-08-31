/**
 * dsh-omnifile — 模型工具「dshomnifile」：把图片交给插件配置的多模态模型解析返回。
 *
 * 定位（用户诉求）：纯文本基座模型没有图片输入能力，触发内置 read_image 反而报错。
 * 新增专用工具：模型拿到消息里的「图片源文件」路径后，按需调用本工具 → 走已配置的
 * 多模态 provider 解析图片并返回内容。基座本身支持图片时，工具描述指引优先用内置 read_image。
 */
import { defineTool } from '@deepseek-ai/dsh-tools'
import fs from 'node:fs/promises'
import { messageOf } from '../index.js'
import { fileKind } from './extensions.js'
import { describeImageCached } from './vision.js'

const TOOL_NAME = 'dshomnifile'

/** dsh-tools 的 value-schema DSL（plain JSON schema）：输出为 { text: string }。 */
const OUTPUT_SCHEMA = {
    type: 'object',
    additionalProperties: false,
    properties: {
        text: { type: 'string', required: true },
    },
} as const

/** 校验 path 是本插件上传到 uploads 目录内的图片（供模型从「图片源文件」提示中取用）。 */
async function resolveUploadImage(rawPath: string): Promise<string> {
    const raw = String(rawPath ?? '').trim()
    if (raw === '') throw new Error('缺少图片路径 path')
    const norm = raw.replace(/\\/g, '/')
    if (!/\/uploads\//.test(norm)) throw new Error('仅支持解析本插件上传到 uploads 目录内的图片：' + raw)
    let st
    try {
        st = await fs.stat(raw)
    } catch (error) {
        throw new Error('图片不存在或不可读：' + messageOf(error))
    }
    if (!st.isFile()) throw new Error('路径不是文件：' + raw)
    if (fileKind(raw) !== 'image') throw new Error('不是支持的图片格式：' + raw)
    return raw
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
            '解析一张图片并返回其中的完整文字与内容描述（由插件配置的多模态大模型识别）。'
            + '使用条件：只有当你的基座模型本身不支持直接查看图片（没有图片输入能力）时，'
            + '才用本工具把图片交给多模态模型解析；如果你的基座模型支持图片输入，请直接使用'
            + '内置 read_image 工具，不要调用本工具。图片路径来自用户消息中的“图片源文件”。',
        parameters: {
            path: {
                type: 'string',
                required: true,
                description: '图片文件的绝对路径，取自用户消息中的“图片源文件：<路径>”。',
            },
            question: {
                type: 'string',
                description: '可选：针对这张图片的具体问题或要求（例如转写所有文字、总结内容）。',
            },
        },
        output: {
            schema: OUTPUT_SCHEMA,
            render: (_args: any, value: any) => [{ type: 'text', text: String((value && value.text) ?? '') }],
        },
        execute: async (args: any) => {
            const raw = await resolveUploadImage(String(args?.path ?? ''))
            const question = typeof args?.question === 'string' && args.question.trim() !== ''
                ? args.question.trim()
                : undefined
            const cfg = getConfig()
            const text = await describeImageCached(ctx, cfg, raw, question)
            return { text: '\n图片解析结果（' + raw + '）：\n' + text }
        },
        presentCall: (args: any) => ({
            card: 'generic',
            title: 'dshomnifile 解析图片',
            kind: 'vision',
            rawInput: String(args?.path ?? ''),
        }),
    }))
}

export { TOOL_NAME }
