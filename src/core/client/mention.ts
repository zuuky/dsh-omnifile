/**
 * 官方 @ 文件 mention 解析：omnifile 不再注册自己的 @ 源，而是直接采用 DSH 官方
 * dsh-client-ui-reference 的 @file 补全所选文件（source 'reference'、appearance 'file'），
 * 聊天里仍走「解析组装 md + 可展开卡片 + 打开源文件」。
 *
 * 官方序列化（formatFileMention）：
 *  - 无空格路径：`@path/to/file.txt`
 *  - 含空格路径：`@"dir/a b.txt"`（闭合引号）
 *  - 目录 drill：`@dir/` 或 `@"dir/`（无闭合引号）→ 不是最终文件，忽略
 *  - 会话 mention：`@[Label](dsh-session:…)` → appearance 'session'，不处理
 */
const MENTION_SOURCE = 'reference'
const MENTION_APPEARANCE = 'file'

/** 将官方 mention（@path / @"path with spaces"）解析为工作区相对路径；无效时返回 null。 */
function mentionPathOf(mention: string): string | null {
    const s = String(mention || '').trim()
    if (s === '' || s.charAt(0) !== '@') return null
    const rest = s.slice(1).trimStart()
    let path: string
    if (rest.charAt(0) === '"') {
        let out = ''
        let i = 1
        let closed = false
        while (i < rest.length) {
            const ch = rest.charAt(i)
            if (ch === '\\' && i + 1 < rest.length) {
                out += rest.charAt(i + 1)
                i += 2
                continue
            }
            if (ch === '"') {
                closed = true
                break
            }
            out += ch
            i += 1
        }
        if (!closed) return null
        path = out
    } else {
        path = rest
    }
    if (path === '') return null
    /* 排除会话 mention：@[Label](dsh-session:…) */
    if (path.indexOf('dsh-session:') >= 0) return null
    /* 目录 drill（结尾为分隔符）：不是最终文件 */
    if (/[\\/]$/.test(path)) return null
    return path
}

/** 路径的 basename（兼容 / 与 \）。 */
function basenameOf(path: string): string {
    const p = String(path || '')
    const i = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'))
    return i < 0 ? p : p.slice(i + 1)
}

/**
 * 从对话正文提取全部官方文件 mention。
 * @ 须位于行首或空白/括号/冒号之后（官方语法：输入开头或空白后的 token），避免 email
 * 等 `a@b.com` 误判；涉及会话 mention（含 dsh-session:）一律过滤。
 */
function extractFileMentions(text: string): Array<{ mention: string; path: string; name: string }> {
    const out: Array<{ mention: string; path: string; name: string }> = []
    const source = String(text || '')
    /* @ 须位于行首或空白/括号/冒号之后（官方语法：输入开头或空白后的 token），避免 email
     * 等 `a@b.com` 误判；
     * bare 路径排除 []、引号、@、闭合括号与空白——排除 `[` 使会话 mention（@[...]）不会漏进来。 */
    const re = /(^|[\s"(（[{【:：;])(@)(?:"((?:[^"\\]|\\.)*)"|([^\s"@\[\])\]}）】]+))/g
    let m: RegExpExecArray | null
    while ((m = re.exec(source)) !== null) {
        const at = m[2]
        const quoted = m[3]
        const bare = m[4]
        const mention = at + (quoted !== undefined ? '"' + quoted + '"' : bare)
        const path = mentionPathOf(mention)
        if (path === null) continue
        out.push({ mention: mention, path: path, name: basenameOf(path) })
    }
    return out
}

/** 正文是否包含官方文件 mention（聊天卡片 match 用）。 */
function hasFileMention(text: string): boolean {
    return extractFileMentions(text).length > 0
}

export { MENTION_SOURCE, MENTION_APPEARANCE, mentionPathOf, basenameOf, extractFileMentions, hasFileMention }
