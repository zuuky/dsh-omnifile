/**
 * 客户端样式（统一注入）：文件 dock/chip、上传按钮、拖拽遮罩、
 * 聊天文件卡片（一行一个文件）、marker 隐藏、设置面板。
 */

export const css = [
    /* ── file-intake：输入区 dock / chip / 上传按钮 / 拖拽遮罩 ── */
    '.omnifile-dock{box-sizing:border-box;width:100%;max-width:var(--dsh-composer-card-max-width,960px);margin:0 auto;display:flex;flex-wrap:wrap;gap:6px;padding:2px 4px;}',
    '.omnifile-chip{box-sizing:border-box;display:inline-flex;align-items:center;gap:6px;max-width:260px;height:30px;padding:0 6px 0 8px;border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.12));border-radius:10px;background:var(--dsw-specific-tip,rgba(128,128,128,.08));font-size:12px;line-height:1;color:var(--dsw-alias-label-primary,#222);}',
    '.omnifile-chip[data-status="error"]{border-color:var(--dsw-alias-state-error-primary,#d03050);}',
    '.omnifile-chip-icon{flex:none;font-size:14px;line-height:1;}',
    '.omnifile-chip-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;flex:auto;}',
    '.omnifile-chip-detail{color:var(--dsw-alias-label-tertiary,#888);flex:none;font-size:11px;}',
    '.omnifile-chip-remove{border:none;background:transparent;color:var(--dsw-alias-label-tertiary,#888);cursor:pointer;font-size:14px;line-height:1;padding:2px;border-radius:4px;flex:none;}',
    '.omnifile-chip-remove:hover{color:var(--dsw-alias-label-primary,#222);background:rgba(0,0,0,.06);}',
    '.omnifile-chip[data-clickable="true"]{cursor:pointer;}',
    '.omnifile-chip[data-clickable="true"]:hover{background:rgba(0,0,0,.08);}',
    '.omnifile-upload-btn{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;flex:none;border:none;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary,#666);cursor:pointer;padding:0;}',
    '.omnifile-upload-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.06));}',
    '.omnifile-upload-btn:disabled{opacity:.5;cursor:default;}',
    '.omnifile-overlay{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;pointer-events:none;background:rgba(20,40,120,.08);backdrop-filter:blur(1px);font-size:15px;color:var(--dsw-alias-label-primary,#222);}',
    '.omnifile-overlay-box{background:var(--dsw-alias-bg-elevation,#fff);border:1px dashed var(--dsw-alias-brand-primary,#4b6bfb);border-radius:14px;padding:18px 28px;box-shadow:0 8px 30px rgba(0,0,0,.15);}',
    /* ── chat-card：聊天文件卡片（一行一个文件，点击本地打开）+ marker 隐藏 ── */
    '.omnifile-chat-group{box-sizing:border-box;display:flex;flex-wrap:wrap;justify-content:flex-end;gap:6px;width:100%;}',
    '.omnifile-chat-files{display:inline-flex;align-items:center;gap:6px;max-width:100%;}',
    '.omnifile-chat-card{box-sizing:border-box;display:inline-flex;align-items:center;gap:6px;max-width:220px;height:30px;padding:0 10px;border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.12));border-radius:10px;background:var(--dsw-specific-tip,rgba(128,128,128,.08));cursor:pointer;color:var(--dsw-alias-label-primary,#222);font-size:12px;text-align:left;}',
    '.omnifile-chat-card:hover{background:rgba(0,0,0,.08);}',
    '.omnifile-chat-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;flex:auto;}',
    '.omnifile-hidden-marker{display:none!important;}',
    '.omnifile-chip-image{padding-left:4px;}',
    '.omnifile-chip-thumb{width:22px;height:22px;object-fit:cover;border-radius:6px;flex:none;display:block;}',
    '.omnifile-chat-image{box-sizing:border-box;display:inline-flex;flex-direction:column;align-items:center;gap:2px;max-width:180px;padding:6px;border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.12));border-radius:10px;background:var(--dsw-specific-tip,rgba(128,128,128,.08));cursor:pointer;color:var(--dsw-alias-label-primary,#222);font-size:12px;}',
    '.omnifile-chat-image:hover{background:rgba(0,0,0,.08);}',
    '.omnifile-chat-image-thumb{width:120px;height:120px;object-fit:cover;border-radius:8px;display:block;}',
    '.omnifile-chat-image-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:160px;}',
    '.omnifile-lightbox{position:fixed;inset:0;z-index:2147483001;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.55);padding:24px;}',
    '.omnifile-lightbox-inner{display:flex;flex-direction:column;gap:8px;max-width:92vw;max-height:92vh;background:var(--dsw-alias-bg-elevation,#fff);border-radius:12px;padding:12px;box-shadow:0 12px 40px rgba(0,0,0,.3);}',
    '.omnifile-lightbox-head{display:flex;align-items:center;justify-content:space-between;gap:12px;}',
    '.omnifile-lightbox-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;color:var(--dsw-alias-label-primary,#222);}',
    '.omnifile-lightbox-actions{display:flex;align-items:center;gap:8px;flex:none;}',
    '.omnifile-lightbox-openbtn{height:28px;padding:0 10px;border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.16));border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary,#222);font-size:12px;cursor:pointer;}',
    '.omnifile-lightbox-openbtn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.06));}',
    '.omnifile-lightbox-close{width:28px;height:28px;border:none;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary,#666);font-size:16px;line-height:1;cursor:pointer;}',
    '.omnifile-lightbox-close:hover{background:rgba(0,0,0,.06);}',
    '.omnifile-lightbox-body{display:flex;align-items:center;justify-content:center;min-height:0;overflow:auto;}',
    '.omnifile-lightbox-img{max-width:100%;max-height:min(80vh,900px);object-fit:contain;border-radius:8px;display:block;}',
    /* ── settings：设置面板 ── */
    '.omnifile-hint{color:var(--dsw-alias-label-tertiary,#888);font-size:12px;line-height:1.6;}',
    '.omnifile-cfg{box-sizing:border-box;display:flex;flex-direction:column;gap:10px;max-width:860px;padding:14px;border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.12));border-radius:12px;background:var(--dsw-alias-bg-layer-1,var(--dsw-alias-bg-base,#fff));color:var(--dsw-alias-label-primary,#222);}',
    '.omnifile-cfg-head{display:flex;flex-direction:column;gap:2px;}',
    '.omnifile-cfg-title{margin:0;font:var(--dsw-font-l-strong-16,600 16px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif);color:var(--dsw-alias-label-primary,#222);}',
    '.omnifile-cfg-desc{margin:0;font-size:12px;line-height:1.6;color:var(--dsw-alias-label-tertiary,#888);}',
    '.omnifile-cfg-group{display:flex;flex-direction:column;gap:6px;}',
    '.omnifile-cfg-label{font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary,#666);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;cursor:help;}',
    '.omnifile-cfg-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:10px 12px;}',
    '.omnifile-cfg-field{display:flex;flex-direction:column;gap:4px;min-width:0;}',
    '.omnifile-cfg-input,.omnifile-cfg-select{box-sizing:border-box;width:100%;height:30px;padding:0 9px;border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.15));border-radius:8px;background:var(--dsw-specific-input-major,var(--dsw-alias-bg-base,#fff));color:var(--dsw-alias-label-primary,#222);font-size:13px;color-scheme:light dark;}',
    '.omnifile-cfg-select{appearance:none;padding-right:26px;background-image:linear-gradient(45deg,transparent 50%,var(--dsw-alias-label-secondary,#666) 50%),linear-gradient(135deg,var(--dsw-alias-label-secondary,#666) 50%,transparent 50%);background-position:calc(100% - 15px) 50%,calc(100% - 10px) 50%;background-size:5px 5px,5px 5px;background-repeat:no-repeat;cursor:pointer;}',
    '.omnifile-cfg-hint{font-size:12px;line-height:1.6;color:var(--dsw-alias-label-tertiary,#888);}',
    '.omnifile-cfg-text{box-sizing:border-box;width:100%;min-height:30px;padding:6px 9px;border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.15));border-radius:8px;background:var(--dsw-specific-input-major,var(--dsw-alias-bg-base,#fff));color:var(--dsw-alias-label-primary,#222);font-size:12px;line-height:1.5;resize:vertical;color-scheme:light dark;}',
    '.omnifile-cfg-error{display:flex;align-items:center;gap:6px;font-size:12px;line-height:1.6;color:var(--dsw-alias-state-error-primary,#d03050);}',
    '.omnifile-cfg-divider{height:1px;border:none;background:var(--dsw-alias-border-l1,rgba(0,0,0,.1));margin:2px 0;}',
    '.omnifile-cfg-actions{display:flex;align-items:center;gap:10px;flex-wrap:wrap;}',
    '.omnifile-cfg-btn{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:6px;height:32px;padding:0 14px;border:none;border-radius:8px;background:var(--dsw-alias-button-primary-fill,#4b6bfb);color:var(--dsw-alias-label-primary-foreground,#fff);cursor:pointer;font-size:13px;font-weight:500;line-height:1;color-scheme:light dark;}',
    '.omnifile-cfg-btn-ghost{background:transparent;color:var(--dsw-alias-label-primary,#222);border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.14));}',
    '.omnifile-cfg-btn-ghost:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.06));border-color:var(--dsw-alias-border-l3,rgba(0,0,0,.2));}',
    '.omnifile-cfg-saved{font-size:12px;color:var(--dsw-alias-state-success-primary,#16a34a);display:inline-flex;align-items:center;gap:4px;}',
    '.omnifile-cfg-empty{display:flex;flex-direction:column;gap:8px;padding:12px 14px;border:1px dashed var(--dsw-alias-border-l2,rgba(0,0,0,.16));border-radius:10px;background:var(--dsw-alias-bg-base,rgba(255,255,255,.4));}',
    '.omnifile-cfg-empty p{margin:0;font-size:12px;line-height:1.7;color:var(--dsw-alias-label-tertiary,#888);}',
].join('')

/** 安装样式（独立 <style> 标签，幂等）。 */
export function installStyles(): () => void {
    if (typeof document === 'undefined') return () => {}
    const fullId = '@dsh-omnifile/styles'
    if (document.querySelector('style[data-plugin-css="' + fullId + '"]') !== null) return () => {}
    const tag = document.createElement('style')
    tag.dataset.plugin = 'dsh-omnifile'
    tag.dataset.pluginCss = fullId
    tag.textContent = css
    document.head.appendChild(tag)
    return () => { tag.remove() }
}