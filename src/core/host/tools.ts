/**
 * dshomnifile 工具：按需解析用户上传/引用的文件。
 *  - 图片：交给配置的多模态大模型识别（模板 + 用户问题，未配置时默认当前会话模型，模型不支持图片则提示用户）；
 *  - 文档：anydoc 提取文本，文档内嵌图片提取后交给多模态识别并按原位置组装；
 *    若 anydoc 无法提取（如扫描 PDF），把每一页转为图片逐页识别后按页序组装；
 *  - 文本：直接读取；
 *  - 其余（二进制等）：忽略，提示用本地软件打开。
 */
import { defineTool } from '@deepseek-ai/dsh-tools'
import fs from 'node:fs/promises'
import { basename } from 'node:path'
import { messageOf } from '../index.js'
import { DEFAULT_DESCRIBE_PROMPT } from './config.js'
import { fileKind } from './extensions.js'
import { describeImageCached } from './vision.js'
import { resolveToolPath } from './paths.js'
import { processFile } from './parse.js'

const TOOL_NAME = 'dshomnifile'

/** dsh-tools 的 value-schema DSL（plain JSON schema）：输出为 { text: string }。 */
const OUTPUT_SCHEMA = {
    type: 'object',
    additionalProperties: false,
    properties: {
        text: { type: 'string', required: true },
    },
} as const

/** 组装识别提示词：配置模板（describePrompt）+ 用户问题。 */
function describePromptFor(cfg: Record<string, any>, question: string | undefined): string {
    const base = typeof cfg.describePrompt === 'string' && cfg.describePrompt !== ''
        ? cfg.describePrompt
        : DEFAULT_DESCRIBE_PROMPT
    if (typeof question !== 'string' || question === '') return base
    return base + '\n\n用户的问题是：「' + question.slice(0, 600)
        + '」。请围绕该问题重点描述图片中相关的关键细节（文字、数据、界面元素等），供一个无法看到图片的 AI 助手参考。'
}

/** 按文件类型解析：图片→多模态（模板+问题）；文档→anydoc 全管线（内嵌图片原位组装/逐页识别）；文本→直读；其他→忽略。 */
async function parseForTool(
    ctx: any,
    cfg: Record<string, any>,
    cwd: string,
    raw: string,
    question: string | undefined,
    agent?: any,
    signal?: AbortSignal,
): Promise<string> {
    if (signal !== undefined && signal.aborted === true) throw new Error('解析已取消')
    /* @ 可能指向文件夹或会话等非文件引用：不是单个文件就不解析，避免遍历大量文件。 */
    const stat = await fs.stat(raw).catch(() => null)
    if (stat === null) return '\n引用的路径不存在（' + raw + '）：请确认是会话工作区内的单个文件'
    if (stat.isDirectory()) return '\n引用的路径是文件夹（' + raw + '）：不支持解析，请引用具体的单个文件'
    const kind = fileKind(raw)
    if (kind === 'image') {
        const text = await describeImageCached(ctx, cfg, raw, describePromptFor(cfg, question), signal, agent)
        return '\n图片解析结果（' + raw + '）：\n' + text
    }
    if (kind === 'text' || kind === 'doc') {
        /* 统一走 processFile：文本走多编码解码（UTF-16/GB18030/BOM 等）+ JSON/HTML 处理，
         * 文档走 anydoc 全管线（内嵌图片/扫描页兜底）。
         * 用运行时 kind 变量（不用字面量）传入，避免打包器常量折叠掉其他分支。 */
        const result = await processFile(ctx, cfg, cwd, raw, kind, basename(raw), undefined, signal)
        const head = kind === 'text' ? '文本内容' : '文档解析结果'
        return '\n' + head + '（' + raw + '）：\n' + result.markdown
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
            '按需解析用户上传或引用的文件并返回内容。'
            + '用户会话中上传文件的引用形如「文件：<绝对路径>」，DSH 的 @ 文件引用形如 「@<路径>」 等等；'
            + '当你需要读取其中的内容时，调用本工具并把 path 设为该引用或路径：'
            + '  - 图片：交给配置的多模态大模型识别（自动携带识图模板与你对图片的问题/要求）；'
            + '    如果基座模型本身支持图片输入，请优先使用内置 read_image 工具，不要用本工具看图；'
            + '  - 文档（Word/Excel/PDF/PPT 等）：用 anydoc 提取文本，文档内嵌图片自动提取后交给多模态识别'
            + '    并按原位置组装为最终文本；若 anydoc 无法提取（如扫描 PDF），会把每一页转为图片识别后按页序组装；'
            + '  - 纯文本：直接返回内容；'
            + '  - 其他类型（二进制等）：返回不支持提示，可建议用户用本地软件打开。'
            + '若需要一次查看/识别多个文件（如多张截图），把它们的路径放入 paths 数组，会并发解析并逐文件返回。'
            + '只解析文件类型数，文件夹、会话、引用等非文件类型请勿传入本工具。',
        parameters: {
            path: {
                type: 'string',
                description: '单个文件的绝对路径或引用（「文件：<路径>」或「@<路径>」），取自用户消息。',
            },
            paths: {
                type: 'array',
                items: { type: 'string' },
                description: '可选：多个文件的路径数组；一次调用并发识别/解析多个文件（多图片时请用本参数提高效率），每项格式同 path。',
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
        execute: async (args: any, exec: any) => {
            const cwd = exec?.agent?.session?.header?.cwd
            if (typeof cwd !== 'string' || cwd === '') throw new Error('当前会话没有工作目录')
            const question = typeof args?.question === 'string' && args.question.trim() !== ''
                ? args.question.trim()
                : undefined
            /* 单路径（兼容）或 paths 数组；多文件并发解析，互不阻塞。 */
            const raws = Array.isArray(args?.paths) && args.paths.length > 0
                ? args.paths.map((it) => resolveToolPath(cwd, it))
                : [resolveToolPath(cwd, args?.path)]
            const signal = exec?.signal
            try {
                const cfg = getConfig()
                /* 逐文件解析并互相隔离：单个文件失败不拖垮整批，失败信息内联到对应文件的结果里。 */
                const results = await Promise.all(raws.map(async (raw, index) => {
                    try {
                        return await parseForTool(ctx, cfg, cwd, raw, question, exec?.agent, signal)
                    } catch (error) {
                        /* 取消（abort）必须向外传播终止整批；只有真实的单文件错误才内联隔离。 */
                        if (signal !== undefined && signal.aborted) throw error
                        return '\n文件' + String(index + 1) + '（' + raw + '）解析失败：' + messageOf(error)
                    }
                }))
                const text = results.length === 1
                    ? results[0]
                    : results.map((chunk, index) => {
                        const head = '文件' + String(index + 1) + '（' + raws[index] + '）'
                        return '\n' + head + ' 解析结果：\n' + chunk
                    }).join('\n\n')
                return { text }
            } catch (error) {
                const label = raws.length === 1 ? raws[0] : '多个文件'
                throw new Error('解析文件失败（' + label + '）：' + messageOf(error))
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