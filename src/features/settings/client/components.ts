/**
 * 设置面板：DshOmniFile 多模态模型配置（从「设置-模型」全量枚举 + 参数调整）。
 */
import * as React from 'react'
import { useStore, setPath } from '../../../core/client/util.js'
function OmnifileSettings(props: any): any {
    const scope = props.scope
    if (scope === undefined) return React.createElement('div', { className: 'omnifile-hint' }, '设置服务不可用。可在 $DSH_HOME/settings.yaml 的 omnifile: 小节配置。')
    const snap = useStore(scope)
    const [draft, setDraft] = React.useState<any>(null)
    const [savedTick, setSavedTick] = React.useState(0)
    const [catalog, setCatalog] = React.useState<any>(null)
    const [catalogError, setCatalogError] = React.useState<string | null>(null)
    const [jumpHint, setJumpHint] = React.useState(false)
    const base = snap && snap.value ? snap.value : {}
    const value = draft || base

    const update = function (path: string[], val: any) {
        const nextDraft = JSON.parse(JSON.stringify(draft || base || {}))
        setPath(nextDraft, path, val)
        setDraft(nextDraft)
        setSavedTick(0)
    }

    /* 拉取「设置-模型」里已注册的全部提供商/模型（含 DSH 内置 DeepSeek），供下拉选择（唯一配置来源）。 */
    const loadCatalog = function () {
        setCatalogError(null)
        fetch('/api/omnifile/models')
            .then(function (res) {
                return res.json()
            })
            .catch(function () {
                return { ok: false }
            })
            .then(function (json: any) {
                if (json && json.ok === true && Array.isArray(json.providers)) {
                    setCatalog(json.providers.map(function (p: any) {
                        return {
                            ref: p.ref,
                            displayName: p.providerDisplay || p.displayName || p.provider || '',
                            modelId: p.modelId,
                            modelName: p.modelName || p.modelId,
                            baseURL: p.baseURL,
                            apiKeyEnv: p.apiKeyEnv || '',
                            image: p.image === true,
                            modalities: Array.isArray(p.modalities) ? p.modalities : [],
                            settingsNs: p.settingsNs || '',
                        }
                    }))
                } else {
                    setCatalog([])
                    setCatalogError((json && json.error) || '读取已配置模型失败')
                }
            })
    }
    React.useEffect(function () {
        loadCatalog()
    }, [])

    /* 选中已配置模型 → 只保存一条 providerRef 引用（不保存多份模型配置）。 */
    const pickCatalog = function (ref: string) {
        update(['providerRef'], ref)
    }

    /* 前往「设置-模型」：优先使用平台暴露的跳转能力（当前 DSH 无公共 API，给出提示降级）。 */
    const goToModels = function () {
        let jumped = false
        try {
            if (props.settings && typeof props.settings.openSection === 'function') {
                props.settings.openSection('models')
                jumped = true
            }
        } catch (e) { /* ignore */ }
        if (jumped) return
        setJumpHint(true)
    }

    /* 保存：写入的都是顶层标量（settingsScope.set 按单段路径写入），确保真正生效；
     * 顺带清理历史遗留的旧 provider 点分键 / _auto，保证“不保存多份模型配置”。
     * 注：progressPollMs / describeCacheMax / topP / thinking / reasoningEffort /
     * maxDocImages / docMaxChars / maxNameChars / enableVariants 固定使用默认值，不在设置页显示与保存。 */
    const commit = function () {
        const target = draft || base
        const fields = ['providerRef', 'describePrompt', 'concurrency', 'temperature', 'maxTokens',
            'listMaxFiles', 'listMaxDepth', 'maxBatchFiles', 'maxFileBytes', 'timeoutMs']
        const writes: Array<[string, any]> = fields
            .filter(function (key) {
                return target[key] !== undefined && target[key] !== null
            })
            .map(function (key) {
                return [key, target[key]] as [string, any]
            })
        writes.push(['providerRef', typeof target.providerRef === 'string' ? target.providerRef : ''])
        writes.reduce(function (chain, op) {
            return chain.then(function () {
                return scope.set(op[0], op[1])
            })
        }, Promise.resolve())
            .then(function () {
                return ['provider', 'provider.baseUrl', 'provider.model', 'provider.credential', '_auto']
                    .reduce(function (chain, key) {
                        return chain.then(function () {
                            return scope.unset(key)
                        }).catch(function () {
                            /* 旧键可能不存在，忽略 */
                        })
                    }, Promise.resolve())
            })
            .then(function () {
                setSavedTick(function (n) {
                    return n + 1
                })
                scope.load()
            })
    }

    const activeRef = (value && value.providerRef) || ''
    const activeItem = (catalog || []).find(function (item: any) {
        return item.ref === activeRef
    })

    const field = function (label: string, control: any, hint?: string) {
        /* 说明放入浏览器 title 悬浮提示，正文只留「标签 + 输入框」，最大化列数与紧凑度。 */
        return React.createElement('div', { className: 'omnifile-cfg-field' },
            React.createElement('span', { className: 'omnifile-cfg-label', title: hint || label }, label),
            control,
        )
    }
    /* 通用数值输入：mb=true 以 MB 展示/落盘；integer=true 只保留正整数。 */
    const numberInput = function (key: string, fallback: number, opts: any) {
        const o = opts || {}
        const div = o.mb ? 1024 * 1024 : 1
        const current = value[key] === undefined || value[key] === null ? fallback : Number(value[key])
        return React.createElement('input', {
            className: 'omnifile-cfg-input',
            type: 'number',
            min: o.min,
            max: o.max,
            step: o.step,
            value: current / div,
            onChange: function (e: any) {
                const n = parseFloat(e.target.value)
                const raw = !Number.isFinite(n) ? fallback
                    : o.mb ? Math.round(n * div)
                        : o.integer ? (n >= 1 ? Math.floor(n) : fallback)
                            : n
                update([key], raw)
            },
        })
    }
    const numField = function (label: string, key: string, fallback: number, min: number, step: number, hint: string, mb?: boolean) {
        return field(label, numberInput(key, fallback, { min: min, step: step, mb: mb }), hint)
    }

    return React.createElement('div', { className: 'omnifile-cfg' },
        /* 头部 */
        React.createElement('div', { className: 'omnifile-cfg-head' }, [
            React.createElement('h3', { className: 'omnifile-cfg-title' }, '多模态模型配置'),
            React.createElement('p', { className: 'omnifile-cfg-desc' }, '用于识别用户添加的图片、文档内嵌图片，并为文本-only 主模型生成图像描述。页面参数与「设置-模型」保持一致。'),
        ]),
        /* 从「设置-模型」选择（唯一配置来源） */
        React.createElement('div', { className: 'omnifile-cfg-group' }, [
            React.createElement('span', { className: 'omnifile-cfg-label' }, '多模态模型（来自「设置-模型」）'),
            React.createElement('select', {
                className: 'omnifile-cfg-select',
                value: activeRef,
                disabled: catalog === null,
                onChange: function (e: any) {
                    pickCatalog(e.target.value)
                },
            }, [
                React.createElement('option', { key: '', value: '', disabled: true }, catalog === null ? '正在读取已配置模型...' : '—— 请选择多模态模型 ——'),
                (catalog || []).map(function (item: any) {
                    const badge = item.image === true ? '🖼' : '📝'
                    return React.createElement('option', { key: item.ref, value: item.ref },
                        badge + ' ' + String(item.displayName || item.modelId) + ' · ' + item.modelName + (item.image === true ? '' : ' · 无图片'))
                }),
            ]),
            activeItem
                ? React.createElement('div', {
                    className: 'omnifile-cfg-tag',
                    'data-image': activeItem.image === true ? 'yes' : 'no',
                    title: (activeItem.modalities || []).join(', ') || activeItem.baseURL || '',
                }, [
                    React.createElement('b', { key: 'b' }, (activeItem.image === true ? '🖼 ' : '📝 ') + (activeItem.displayName || activeItem.modelId)),
                    React.createElement('span', { key: 'c' }, activeItem.modelName + ' · ' + (activeItem.baseURL || '默认端点')),
                ])
                : React.createElement('span', { className: 'omnifile-cfg-hint' }, '保存后记为唯一引用 providerRef；端点/密钥来自「设置-模型」。'),
            activeItem && activeItem.image !== true
                ? React.createElement('div', { className: 'omnifile-cfg-hint' }, '⚠ 该模型不支持图片输入，识图会失败；请选 🖼 标注的模型。')
                : null,
            catalogError && React.createElement('div', { className: 'omnifile-cfg-error' }, '⚠ ' + catalogError),
            catalog !== null && catalog.length === 0 && !catalogError
                ? React.createElement('div', { className: 'omnifile-cfg-empty' }, [
                    React.createElement('p', { key: '1' }, '暂无可选模型。请先到「设置-模型」配置至少一个支持图片输入的模型（🖼 标注）。'),
                    React.createElement('div', { key: '2', className: 'omnifile-cfg-actions' },
                        React.createElement('button', { type: 'button', className: 'omnifile-cfg-btn', onClick: goToModels }, '前往「设置-模型」配置'),
                    ),
                ])
                : React.createElement('div', { className: 'omnifile-cfg-actions' }, [
                    React.createElement('button', { type: 'button', className: 'omnifile-cfg-btn omnifile-cfg-btn-ghost', onClick: loadCatalog }, '刷新列表'),
                    React.createElement('button', { type: 'button', className: 'omnifile-cfg-btn-link', onClick: goToModels }, '管理模型 →'),
                ]),
            jumpHint && React.createElement('div', { className: 'omnifile-cfg-hint' }, '请手动点击设置面板左侧导航中的「模型」标签页。'),
        ]),
        React.createElement('hr', { className: 'omnifile-cfg-divider' }),
        /* 识图调用参数（紧凑多列；top_p / thinking / reasoningEffort / enableVariants 固定默认值，不在设置页显示） */
        React.createElement('div', { className: 'omnifile-cfg-grid' }, [
            field('并发数', numberInput('concurrency', 1, { min: 1, max: 16, step: 1, integer: true }), '同时识别图片的任务数；超过的自动排队等待，不拒绝'),
            field('温度', numberInput('temperature', 0.7, { min: 0, max: 2, step: 0.1 }), '采样温度 temperature（0-2，默认 0.7）'),
            field('最大 token', numberInput('maxTokens', 8192, { min: 1, step: 128, integer: true }), '单次识图输出最大 token 数（默认 8192）'),
            field('超时 ms', numberInput('timeoutMs', 60000, { min: 1000, step: 1000, integer: true }), '单次多模态调用超时毫秒数（默认 60000）'),
        ]),
        React.createElement('hr', { className: 'omnifile-cfg-divider' }),
        /* 上限参数（紧凑多列；describeCacheMax / progressPollMs / maxDocImages / docMaxChars / maxNameChars 固定默认值，
         * 文档图/文档字符不设限制由代码处理，文件名固定 120，均不在设置页显示） */
        React.createElement('div', { className: 'omnifile-cfg-grid' }, [
            numField('单文件 MB', 'maxFileBytes', 50 * 1024 * 1024, 1, 1, '单个上传文件大小上限（MB）', true),
            numField('@ 列表文件数', 'listMaxFiles', 2000, 1, 100, '@ 文件选择器最多列出的工作区文件数'),
            numField('@ 深度', 'listMaxDepth', 12, 1, 1, '@ 文件选择器递归遍历最大深度'),
            numField('单次上传文件数', 'maxBatchFiles', 20, 1, 1, '一次拖拽/粘贴/多选加入的文件总数上限（图片也是文件）'),
        ]),
        /* 识图提示词（整行） */
        React.createElement('div', { className: 'omnifile-cfg-group' }, [
            React.createElement('span', { className: 'omnifile-cfg-label', title: '发送给多模态模型识图时的固定提问（可含 \n 换行）' }, '识图提示词'),
            React.createElement('textarea', {
                className: 'omnifile-cfg-text',
                rows: 2,
                value: typeof value.describePrompt === 'string' ? value.describePrompt : '',
                onChange: function (e: any) {
                    update(['describePrompt'], e.target.value)
                },
            }),
        ]),
        /* 底部操作 */
        React.createElement('div', { className: 'omnifile-cfg-actions' }, [
            React.createElement('button', { type: 'button', className: 'omnifile-cfg-btn', onClick: commit }, '保存配置'),
            savedTick > 0 && React.createElement('span', { key: 'saved', className: 'omnifile-cfg-saved' }, '✓ 已保存'),
            React.createElement('span', { className: 'omnifile-cfg-hint' }, '保存后：客户端项即时生效；宿主项（大小/截断/列表等）重启后完全生效。'),
        ]),
    )
}



export { OmnifileSettings }
