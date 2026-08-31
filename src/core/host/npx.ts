/**
 * 外部工具统一走 npx 运行（anydoc 文档解析、pdf-to-png-converter PDF 分页渲染），
 * 不打包、不依赖本机预装；首次运行 npx 会自动拉取对应平台的包。
 */
import { spawn } from 'node:child_process'
import { glob } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'

export interface CliResult {
    code: number
    stdout: string
    stderr: string
}

/** 拼接 npx 调用参数（纯函数，便于测试）：npx -y <pkg> <args...>。 */
export function npxArgs(rest: string[]): string[] {
    return ['-y', ...rest]
}

/**
 * spawn 执行命令并收集输出；超时/外部信号中止会 kill 子进程。
 * Windows 下用 npx.cmd（批处理），shell:true 由 Node 负责正确处理参数引号。
 */
export function runCli(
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
export async function npxRun(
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
    return npxRun(['@firecrawl/anydoc', filePath], {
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
    await npxRun(['extract-zip', filePath, outDir], {
        timeoutMs: opts.timeoutMs,
        signal: opts.signal,
        label: '解压文档提取图片',
    })
}

/**
 * pdf-to-png-converter：把 PDF 每页渲染为 PNG 写进 outDir，返回按页序排列的 PNG 绝对路径。
 * 输出文件命名为 <输入名>_page_<n>.png（pdfjs + @napi-rs/canvas，跨平台免编译，npx 可直接跑）。
 */
export async function renderPdfPages(
    filePath: string,
    outDir: string,
    opts: { timeoutMs?: number; signal?: AbortSignal; scale?: number; cwd?: string } = {},
): Promise<string[]> {
    const scale = Math.max(1, Number(opts.scale) || 2)
    /* 部分页面失败也保留已渲染页：非 0 退出但产出 PNG 时接受，完全没有输出才抛错。 */
    let renderError: unknown = undefined
    try {
        await npxRun([
            'pdf-to-png-converter', filePath,
            '--output-folder', outDir,
            '--viewport-scale', String(scale),
            '--process-pages-in-parallel',
            '--silent',
        ], {
            timeoutMs: opts.timeoutMs,
            signal: opts.signal,
            cwd: opts.cwd,
            label: 'PDF 转图片',
        })
    } catch (error) {
        renderError = error
    }
    /* 收集 <basename>_page_<n>.png 并按页序排序。 */
    const base = basename(filePath, extname(filePath))
    const hits: Array<{ n: number; path: string }> = []
    const searchDir = opts.cwd ? join(opts.cwd, outDir) : outDir
    for await (const p of glob(join(searchDir, base + '_page_*.png'))) {
        const m = /_page_(\d+)\.png$/i.exec(p)
        const n = m === null ? -1 : Number(m[1])
        hits.push({ n, path: p })
    }
    hits.sort((a, b) => a.n - b.n)
    if (hits.length === 0 && renderError !== undefined) throw renderError
    return hits.map((h) => h.path)
}