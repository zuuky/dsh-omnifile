/**
 * 设置页「DshOmniFile」小节：选择多模态模型（providerRef，仅多模态模型）+ 并发/识图提示词/maxTokens 等参数。
 * 模型目录来自 /api/omnifile/models（DSH 已配置且支持图片输入的模型）；未选择时默认使用当前会话模型。
 */
import * as React from 'react'
import { NAMESPACE } from '../core/index.js'
import { setPath, useStore } from '../core/client/util.js'
import { logger } from '../core/client/logger.js'

function OmnifileSettings(props: any): any {
    const scope = props.scope
    const [draft, setDraft] = React.useState<any>(null)
    const [catalog, setCatalog] = React.useState<any>(null)
    const [catalogError, setCatalogError] = React.useState<string | null>(null)
    const [savedTick, setSavedTick] = React.useState(0)
    if (scope === undefined) {
        return React.createElement('div', { className: 'omnifile-hint' }, '设置服务不可用。可在 $DSH_HOME/settings.yaml 的 omnifile: 小节配置。')
    }
    const snap = useStore(scope)
    const base = snap && snap.value ? snap.value : {}
    const value = draft || base

    const update = (path: string[], val: any) => {
        const next = JSON.parse(JSON.stringify(draft || base || {}))
        setPath(next, path, val)
        setDraft(next)
        setSavedTick(0)
    }

    const loadCatalog = () => {
        setCatalogError(null)
        fetch('/api/omnifile/models')
            .then((res) => res.json())
            .catch(() => ({ ok: false }))
            .then((json: any) => {
                if (json && json.ok === true && Array.isArray(json.providers)) {
                    setCatalog(json.providers)
                } else {
                    setCatalog([])
                    setCatalogError((json && json.error) || '读取已配置模型失败')
                }
            })
    }
    React.useEffect(() => { loadCatalog() }, [])

    const commit = () => {
        const target = draft || base
        const fields = ['providerRef', 'describePrompt', 'concurrency', 'maxTokens',
            'maxBatchFiles', 'maxFileBytes', 'timeoutMs', 'logLevel', 'pdfScan']
        const writes: Array<[string, any]> = fields
            .filter((key) => target[key] !== undefined && target[key] !== null)
            .map((key) => [key, target[key]])
        writes.push(['providerRef', typeof target.providerRef === 'string' ? target.providerRef : ''])
        writes.reduce((chain, [key, val]) => chain.then(() => scope.set(key, val)), Promise.resolve())
            .then(() => setSavedTick(1))
            .catch((err: any) => logger.error('settings set failed', { field: undefined, error: err }))
    }

    const activeRef = (value && value.providerRef) || ''
    const field = (label: string, control: any, hint?: string) =>
        React.createElement('div', { className: 'omnifile-cfg-field' },
            React.createElement('span', { className: 'omnifile-cfg-label', title: hint || label }, label),
            control)
    const numberInput = (key: string, fallback: number, min: number, step: number, integer?: boolean) =>
        React.createElement('input', {
            className: 'omnifile-cfg-input',
            type: 'number',
            min, step,
            value: value[key] === undefined || value[key] === null ? fallback : Number(value[key]),
            onChange: (e: any) => {
                const n = parseFloat(e.target.value)
                const raw = !Number.isFinite(n) ? fallback
                    : integer ? (n >= 1 ? Math.floor(n) : fallback) : n
                update([key], raw)
            },
        })

    return React.createElement('div', { className: 'omnifile-cfg' },
        React.createElement('div', { className: 'omnifile-cfg-head' }, [
            React.createElement('h3', { className: 'omnifile-cfg-title' }, '多模态模型配置'),
            React.createElement('p', { className: 'omnifile-cfg-desc' },
                '用于识别用户添加的图片、文档内嵌图片、扫描 PDF 页。从「设置-模型」中选择一个支持图片输入的模型（🖼 标注）。'),
        ]),
        React.createElement('div', { className: 'omnifile-cfg-group' }, [
            React.createElement('span', { className: 'omnifile-cfg-label' }, '多模态模型（来自「设置-模型」）'),
            React.createElement('select', {
                className: 'omnifile-cfg-select',
                value: activeRef,
                disabled: catalog === null,
                onChange: (e: any) => update(['providerRef'], e.target.value),
            }, [
                React.createElement('option', { key: '', value: '', disabled: true },
                    catalog === null ? '正在读取已配置模型...' : '—— 请选择多模态模型 ——'),
                (catalog || []).map((item: any) =>
                    React.createElement('option', { key: item.ref, value: item.ref },
                        (item.image === true ? '🖼 ' : '📝 ') + String(item.providerDisplay || item.modelId)
                        + ' · ' + (item.modelName || item.modelId)),
                ),
            ]),
            activeRef === ''
                ? React.createElement('span', { className: 'omnifile-cfg-hint' }, '未选择时默认使用当前会话选中的模型（若其支持图片输入）。')
                : null,
            catalogError && React.createElement('div', { className: 'omnifile-cfg-error' }, '⚠ ' + catalogError),
            catalog !== null && catalog.length === 0 && !catalogError
                ? React.createElement('div', { className: 'omnifile-cfg-empty' },
                    React.createElement('p', null, '暂无可选模型。请先到「设置-模型」配置至少一个支持图片输入的模型，然后点「刷新列表」。'),
                )
                : null,
        ]),
        React.createElement('hr', { className: 'omnifile-cfg-divider' }),
        React.createElement('div', { className: 'omnifile-cfg-grid' }, [
            field('并发数', numberInput('concurrency', 10, 1, 1, true), '同时识别图片的任务数，超过的自动排队等待，不拒绝（默认 10）'),
            field('最大 token', numberInput('maxTokens', 16384, 1, 128, true), '单次识图输出最大 token 数（默认 16384）'),
            field('超时 ms', numberInput('timeoutMs', 60000, 1000, 1000, true), '单次多模态调用超时毫秒数（默认 60000）'),
            field('单文件大小（MB）', React.createElement('input', {
                className: 'omnifile-cfg-input',
                type: 'number',
                min: 1,
                step: 1,
                value: value.maxFileBytes === undefined || value.maxFileBytes === null
                    ? 50
                    : Math.max(1, Math.floor(Number(value.maxFileBytes) || 50)),
                onChange: (e: any) => {
                    const n = parseFloat(e.target.value)
                    update(['maxFileBytes'], Number.isFinite(n) && n >= 1 ? Math.floor(n) : 50)
                },
            }), '单个上传文件大小上限，单位 MB（默认 50MB）'),
            field('单次上传文件数', numberInput('maxBatchFiles', 20, 1, 1, true), '一次拖拽/粘贴/多选加入的文件总数上限（图片也是文件）'),
        ]),
        React.createElement('hr', { className: 'omnifile-cfg-divider' }),
        React.createElement('div', { className: 'omnifile-cfg-group' }, [
            React.createElement('span', { className: 'omnifile-cfg-label', title: '发送给多模态模型识图时的固定提问', }, '识图提示词'),
            React.createElement('textarea', {
                className: 'omnifile-cfg-text',
                rows: 2,
                value: typeof value.describePrompt === 'string' ? value.describePrompt : '',
                onChange: (e: any) => update(['describePrompt'], e.target.value),
            }),
        ]),
        React.createElement('div', { className: 'omnifile-cfg-actions' }, [
            React.createElement('button', { type: 'button', className: 'omnifile-cfg-btn', onClick: commit }, '保存配置'),
            savedTick > 0 && React.createElement('span', { key: 'saved', className: 'omnifile-cfg-saved' }, '✓ 已保存'),
            React.createElement('button', { type: 'button', className: 'omnifile-cfg-btn omnifile-cfg-btn-ghost', onClick: loadCatalog }, '刷新列表'),
        ]),
    )
}

/** 安装设置页小节。 */
export function installSettings(ctx: any): void {
    ctx.slots.inject('settings.section', function () {
        return ctx.slots.register({
            name: 'settings.section',
            id: 'omnifile',
            order: 30,
            label: () => 'DshOmniFile',
            inject: () => {
                let scope: any
                try {
                    /* DSH 0.3.0 起，设置壳通过 configForms 按命名空间服务插件配置
                     * （ctx.configForms.get(ns) 返回带 getSnapshot/subscribe/set 的表单作用域）。
                     * 旧的 settingsScope 绑定器（0.1.x/0.2.x）保留为旧宿主的回退路径。 */
                    const forms = ctx.get('configForms')
                    if (forms && typeof forms.get === 'function') scope = forms.get(NAMESPACE)
                    if (scope === undefined || scope === null) {
                        const binder = ctx.get('settingsScope')
                        if (binder && typeof binder.bind === 'function') scope = binder.bind({ namespace: NAMESPACE })
                    }
                } catch (e) {
                    logger.error('settings scope bind failed', { error: (e && e.message) ? e.message : String(e) })
                    scope = undefined
                }
                return { scope }
            },
        }, OmnifileSettings)
    })
}
