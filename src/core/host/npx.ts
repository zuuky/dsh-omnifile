/**
 * 外部工具统一走 npx 运行（anydoc 文档解析、extract-zip 提取文档内嵌图片）。
 * PDF 分页渲染为进程内 pdfjs-dist（见 ./pdfrender.ts），不走 npx。
 */
import { spawn } from 'node:child_process'

/** npx 拉取的 CLI 工具固定版本：首次使用时按需下载并缓存，避免取到未验证的 latest。 */
const ANYDOC_CLI = '@firecrawl/anydoc@0.1.9'
const EXTRACT_ZIP_CLI = 'extract-zip@2.0.1'

interface CliResult {
    code: number
    stdout: string
    stderr: string
}

/** 拼接 npx 调用参数（纯函数，便于测试）：npx -y <pkg> <args...>。 */
function npxArgs(rest: string[]): string[] {
    return ['-y', ...rest]
}

/**
 * spawn 执行命令并收集输出；超时/外部信号中止会 kill 子进程。
 * Windows 下用 npx.cmd（批处理），shell:true 由 Node 负责正确处理参数引号。
 */
function runCli(
    command: string,
    args: string[],
    opts: { timeoutMs?: number; signal?: AbortSignal; cwd?: string } = {},
): Promise<CliResult> {
    const isWin = process.platform === 'win32'
    const bin = isWin ? command + '.cmd' : command
    return new Promise((resolvePromise, rejectPromise) => {
        let child: any
        try {
            child = spawn(bin, args, {
                shell: isWin,
                windowsHide: true,
                cwd: opts.cwd,
                stdio: ['ignore', 'pipe', 'pipe'],
            })
        } catch (error) {
            rejectPromise(error instanceof Error ? error : new Error(String(error)))
            return
        }
        let stdout = ''
        let stderr = ''
        let codeOf = -1
        let settled = false
        let killTimer: any
        let onAbort = () => { /* noop */ }
        const finish = (error?: Error) => {
            if (settled) return
            settled = true
            if (killTimer !== undefined) clearTimeout(killTimer)
            if (opts.signal !== undefined) {
                try { opts.signal.removeEventListener('abort', onAbort) } catch { /* ignore */ }
            }
            if (error !== undefined) rejectPromise(error)
            else resolvePromise({ code: codeOf, stdout, stderr })
        }
        child.stdout?.on('data', (d: Buffer) => { stdout += String(d) })
        child.stderr?.on('data', (d: Buffer) => { stderr += String(d) })
        child.on('error', (error: Error) => finish(error))
        child.on('close', (code: number | null) => { codeOf = code ?? -1; finish() })
        if (opts.timeoutMs !== undefined && opts.timeoutMs > 0) {
            killTimer = setTimeout(() => { try { child.kill() } catch { /* ignore */ } }, opts.timeoutMs)
        }
        onAbort = () => { try { child.kill() } catch { /* ignore */ } }
        if (opts.signal !== undefined && typeof opts.signal.addEventListener === 'function') {
            opts.signal.addEventListener('abort', onAbort, { once: true })
        }
    })
}

/** 运行 npx 命令（npx -y <args...>），返回 stdout；非 0 退出码抛错。 */
async function npxRun(
    rest: string[],
    opts: { timeoutMs?: number; signal?: AbortSignal; cwd?: string; label?: string } = {},
): Promise<string> {
    const isWin = process.platform === 'win32'
    const result = await runCli(isWin ? 'npx' : 'npx', npxArgs(rest), opts)
    if (result.code !== 0) {
        const detail = (result.stderr || result.stdout || '').trim().slice(0, 400)
        throw new Error((opts.label ?? 'npx 命令') + '失败（exit=' + result.code + '）' + (detail !== '' ? '：' + detail : ''))
    }
    return result.stdout
}

/** anydoc CLI：把文档（doc/docx/odt/pdf/ppt/pptx/rtf/epub/xlsx...）转成 Markdown 输出。 */
export async function anydocToMarkdown(
    filePath: string,
    opts: { timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<string> {
    return npxRun([ANYDOC_CLI, filePath], {
        timeoutMs: opts.timeoutMs,
        signal: opts.signal,
        label: 'anydoc 文档解析',
    })
}

/**
 * extract-zip：把 zip 压缩包（docx/pptx/xlsx/odt/epub 等文档格式）解压到绝对路径 outDir，
 * 用于提取文档内嵌图片。
 */
export async function extractZip(
    filePath: string,
    outDir: string,
    opts: { timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<void> {
    await npxRun([EXTRACT_ZIP_CLI, filePath, outDir], {
        timeoutMs: opts.timeoutMs,
        signal: opts.signal,
        label: '解压文档提取图片',
    })
}
