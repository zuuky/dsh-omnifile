window.__ModuleLoader__.load({
    id: "dsh-omnifile",
    factory: (require) => {
        var module = { exports: {} };
        var exports = module.exports;
        Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
"use strict";
Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
const React = require("react");
function _interopNamespaceDefault(e) {
  const n = Object.create(null, { [Symbol.toStringTag]: { value: "Module" } });
  if (e) {
    for (const k in e) {
      if (k !== "default") {
        const d = Object.getOwnPropertyDescriptor(e, k);
        Object.defineProperty(n, k, d.get ? d : {
          enumerable: true,
          get: () => e[k]
        });
      }
    }
  }
  n.default = e;
  return Object.freeze(n);
}
const React__namespace = /* @__PURE__ */ _interopNamespaceDefault(React);
const NAMESPACE = "omnifile";
const SOURCE = "文件";
const KIND_IMAGE = "image";
const KIND_DOC = "doc";
const KIND_TEXT = "text";
const KIND_MEDIA = "media";
const KIND_OTHER = "other";
const MARKER_PREFIX = "解析后保存路径：";
const MARKER_STATUS_OK = "完整内容见上方文件卡片，可点击展开";
const MARKER_STATUS_UNREADABLE = "无法按文本读取";
const MARKER_STATUS_FAILED = "解析失败";
const MARKER_UNKNOWN = "未知原因";
const MARKER_SOURCE_TAG = "源文件：";
function markerText(path, options = {}) {
  const p = String(path || "");
  const isOk = options.ok === true || options.ok === MARKER_STATUS_OK;
  if (isOk) {
    const sourceTail = typeof options.source === "string" && options.source !== "" && options.source !== p ? "；" + MARKER_SOURCE_TAG + options.source : "";
    return MARKER_PREFIX + p + "（" + MARKER_STATUS_OK + sourceTail + "）";
  }
  const status = options.ok === false ? MARKER_STATUS_FAILED : typeof options.ok === "string" && options.ok !== "" ? options.ok : MARKER_STATUS_UNREADABLE;
  const noteText = typeof options.note === "string" && options.note !== "" ? "：" + options.note : "";
  return MARKER_PREFIX + p + "（" + status + noteText + "）";
}
function sourcePathOf(statusTail) {
  const at = String(statusTail || "").indexOf(MARKER_SOURCE_TAG);
  if (at < 0) return void 0;
  const value = String(statusTail).slice(at + MARKER_SOURCE_TAG.length).trim();
  return value === "" ? void 0 : value;
}
function messageOf(error) {
  return error instanceof Error ? error.message : String(error);
}
const index = /* @__PURE__ */ Object.freeze(/* @__PURE__ */ Object.defineProperty({
  __proto__: null,
  KIND_DOC,
  KIND_IMAGE,
  KIND_MEDIA,
  KIND_OTHER,
  KIND_TEXT,
  MARKER_PREFIX,
  MARKER_SOURCE_TAG,
  MARKER_STATUS_FAILED,
  MARKER_STATUS_OK,
  MARKER_STATUS_UNREADABLE,
  MARKER_UNKNOWN,
  NAMESPACE,
  SOURCE,
  markerText,
  messageOf,
  sourcePathOf
}, Symbol.toStringTag, { value: "Module" }));
const css = [
  /* ── file-intake：输入区 dock / chip / sendwait / 上传按钮 / 拖拽遮罩 ── */
  ".omnifile-dock{box-sizing:border-box;width:100%;max-width:var(--dsh-composer-card-max-width,960px);margin:0 auto;display:flex;flex-wrap:wrap;gap:6px;padding:2px 4px;}",
  ".omnifile-sendwait{box-sizing:border-box;width:100%;display:flex;align-items:center;gap:8px;padding:8px 12px;border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.12));border-radius:10px;background:var(--dsw-specific-tip,rgba(128,128,128,.08));font-size:12px;line-height:1.6;color:var(--dsw-alias-label-secondary,#666);}",
  ".omnifile-sendwait-icon{flex:none;font-size:13px;line-height:1;}",
  ".omnifile-sendwait-text{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;flex:auto;}",
  ".omnifile-sendwait-cancel{flex:none;padding:2px 8px;border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.12));border-radius:6px;background:transparent;color:var(--dsw-alias-state-error-primary,#d03050);font-size:12px;line-height:1.6;cursor:pointer;}",
  ".omnifile-sendwait-cancel:hover{background:var(--dsw-specific-tip,rgba(128,128,128,.12));}",
  ".omnifile-lockhint{box-sizing:border-box;width:100%;padding:6px 12px;border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.12));border-radius:10px;background:var(--dsw-specific-tip,rgba(128,128,128,.08));font-size:12px;line-height:1.6;color:var(--dsw-alias-label-secondary,#666);margin-bottom:6px;}",
  ".omnifile-chip{box-sizing:border-box;display:inline-flex;align-items:center;gap:6px;max-width:260px;height:30px;padding:0 6px 0 8px;border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.12));border-radius:10px;background:var(--dsw-specific-tip,rgba(128,128,128,.08));font-size:12px;line-height:1;color:var(--dsw-alias-label-primary,#222);}",
  '.omnifile-chip[data-status="error"]{border-color:var(--dsw-alias-state-error-primary,#d03050);}',
  ".omnifile-chip-icon{flex:none;font-size:14px;line-height:1;}",
  ".omnifile-chip-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;flex:auto;}",
  ".omnifile-chip-detail{color:var(--dsw-alias-label-tertiary,#888);flex:none;font-size:11px;}",
  ".omnifile-chip-remove{border:none;background:transparent;color:var(--dsw-alias-label-tertiary,#888);cursor:pointer;font-size:14px;line-height:1;padding:2px;border-radius:4px;flex:none;}",
  ".omnifile-chip-remove:hover{color:var(--dsw-alias-label-primary,#222);background:rgba(0,0,0,.06);}",
  '.omnifile-chip[data-clickable="true"]{cursor:pointer;}',
  '.omnifile-chip[data-clickable="true"]:hover{background:rgba(0,0,0,.08);}',
  '[data-input-backdrop] span[data-decoration="chip"]{cursor:pointer;}',
  ".omnifile-upload-btn{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;flex:none;border:none;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary,#666);cursor:pointer;padding:0;}",
  ".omnifile-upload-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.06));}",
  ".omnifile-upload-btn:disabled{opacity:.5;cursor:default;}",
  ".omnifile-overlay{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;pointer-events:none;background:rgba(20,40,120,.08);backdrop-filter:blur(1px);font-size:15px;color:var(--dsw-alias-label-primary,#222);}",
  ".omnifile-overlay-box{background:var(--dsw-alias-bg-elevation,#fff);border:1px dashed var(--dsw-alias-brand-primary,#4b6bfb);border-radius:14px;padding:18px 28px;box-shadow:0 8px 30px rgba(0,0,0,.15);}",
  /* ── chat-card：聊天文件卡片 / 解析卡片 / marker 隐藏 ── */
  ".omnifile-chat-group{box-sizing:border-box;display:flex;flex-direction:column;gap:6px;width:100%;}",
  ".omnifile-chat-files{display:flex;flex-wrap:wrap;gap:6px;justify-content:flex-end;width:100%;}",
  ".omnifile-chat-card{box-sizing:border-box;display:inline-flex;align-items:center;gap:6px;max-width:300px;height:34px;padding:0 10px;border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.12));border-radius:10px;background:var(--dsw-specific-tip,rgba(128,128,128,.08));cursor:pointer;color:var(--dsw-alias-label-primary,#222);font-size:12px;text-align:left;}",
  ".omnifile-chat-card:hover{background:rgba(0,0,0,.08);}",
  ".omnifile-chat-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;flex:auto;}",
  ".omnifile-parse-block{box-sizing:border-box;display:flex;flex-direction:column;gap:4px;width:100%;min-width:0;}",
  ".omnifile-parse-row{box-sizing:border-box;display:flex;align-items:center;gap:8px;height:30px;max-width:100%;padding:0 10px;border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.12));border-radius:10px;background:var(--dsw-specific-tip,rgba(128,128,128,.08));cursor:pointer;color:var(--dsw-alias-label-primary);font-size:13px;line-height:1;user-select:none;}",
  ".omnifile-parse-row:hover{background:rgba(0,0,0,.08);}",
  ".omnifile-parse-icon{flex:none;font-size:14px;line-height:1;}",
  ".omnifile-parse-title{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;flex:auto;color:var(--dsw-alias-label-primary);}",
  ".omnifile-parse-caret{flex:none;width:12px;text-align:center;font-size:11px;line-height:1;color:var(--dsw-alias-label-tertiary,#888);}",
  ".omnifile-parse-open{flex:none;display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;padding:0;border:none;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary,#666);cursor:pointer;font-size:13px;line-height:1;}",
  ".omnifile-parse-open:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.06));color:var(--dsw-alias-label-primary,#222);}",
  ".omnifile-parse-body{box-sizing:border-box;width:100%;min-width:0;max-height:360px;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;scrollbar-width:thin;border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.12));border-radius:10px;background:var(--dsw-specific-input-major,var(--dsw-alias-bg-base,#fff));}",
  ".omnifile-parse-pre{margin:0;padding:10px 12px;white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px;line-height:1.6;color:var(--dsw-alias-label-primary,#222);}",
  ".omnifile-parse-hint{padding:10px 12px;font-size:12px;line-height:1.6;color:var(--dsw-alias-label-tertiary,#888);}",
  ".omnifile-parse-error{color:var(--dsw-alias-state-error-primary,#d03050);}",
  ".omnifile-hidden-marker{display:none!important;}",
  /* ── settings：设置面板 ── */
  ".omnifile-hint{color:var(--dsw-alias-label-tertiary,#888);font-size:12px;line-height:1.6;}",
  ".omnifile-cfg{box-sizing:border-box;display:flex;flex-direction:column;gap:10px;max-width:860px;padding:14px;border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.12));border-radius:12px;background:var(--dsw-alias-bg-layer-1,var(--dsw-alias-bg-base,#fff));color:var(--dsw-alias-label-primary,#222);}",
  ".omnifile-cfg-head{display:flex;flex-direction:column;gap:2px;}",
  '.omnifile-cfg-title{margin:0;font:var(--dsw-font-l-strong-16,600 16px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif);color:var(--dsw-alias-label-primary,#222);}',
  ".omnifile-cfg-desc{margin:0;font-size:12px;line-height:1.6;color:var(--dsw-alias-label-tertiary,#888);}",
  ".omnifile-cfg-group{display:flex;flex-direction:column;gap:6px;}",
  ".omnifile-cfg-label{font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary,#666);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;cursor:help;}",
  ".omnifile-cfg-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:10px 12px;}",
  ".omnifile-cfg-field{display:flex;flex-direction:column;gap:4px;min-width:0;}",
  ".omnifile-cfg-input,.omnifile-cfg-select{box-sizing:border-box;width:100%;height:30px;padding:0 9px;border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.15));border-radius:8px;background:var(--dsw-specific-input-major,var(--dsw-alias-bg-base,#fff));color:var(--dsw-alias-label-primary,#222);font-size:13px;color-scheme:light dark;}",
  ".omnifile-cfg-select{appearance:none;padding-right:26px;background-image:linear-gradient(45deg,transparent 50%,var(--dsw-alias-label-secondary,#666) 50%),linear-gradient(135deg,var(--dsw-alias-label-secondary,#666) 50%,transparent 50%);background-position:calc(100% - 15px) 50%,calc(100% - 10px) 50%;background-size:5px 5px,5px 5px;background-repeat:no-repeat;cursor:pointer;}",
  ".omnifile-cfg-hint{font-size:12px;line-height:1.6;color:var(--dsw-alias-label-tertiary,#888);}",
  ".omnifile-cfg-text{box-sizing:border-box;width:100%;min-height:30px;padding:6px 9px;border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.15));border-radius:8px;background:var(--dsw-specific-input-major,var(--dsw-alias-bg-base,#fff));color:var(--dsw-alias-label-primary,#222);font-size:12px;line-height:1.5;resize:vertical;color-scheme:light dark;}",
  ".omnifile-cfg-error{display:flex;align-items:center;gap:6px;font-size:12px;line-height:1.6;color:var(--dsw-alias-state-error-primary,#d03050);}",
  ".omnifile-cfg-divider{height:1px;border:none;background:var(--dsw-alias-border-l1,rgba(0,0,0,.1));margin:2px 0;}",
  ".omnifile-cfg-actions{display:flex;align-items:center;gap:10px;flex-wrap:wrap;}",
  ".omnifile-cfg-btn{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:6px;height:32px;padding:0 14px;border:none;border-radius:8px;background:var(--dsw-alias-button-primary-fill,#4b6bfb);color:var(--dsw-alias-label-primary-foreground,#fff);cursor:pointer;font-size:13px;font-weight:500;line-height:1;color-scheme:light dark;}",
  ".omnifile-cfg-btn-ghost{background:transparent;color:var(--dsw-alias-label-primary,#222);border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.14));}",
  ".omnifile-cfg-btn-ghost:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.06));border-color:var(--dsw-alias-border-l3,rgba(0,0,0,.2));}",
  ".omnifile-cfg-saved{font-size:12px;color:var(--dsw-alias-state-success-primary,#16a34a);display:inline-flex;align-items:center;gap:4px;}",
  ".omnifile-cfg-empty{display:flex;flex-direction:column;gap:8px;padding:12px 14px;border:1px dashed var(--dsw-alias-border-l2,rgba(0,0,0,.16));border-radius:10px;background:var(--dsw-alias-bg-base,rgba(255,255,255,.4));}",
  ".omnifile-cfg-empty p{margin:0;font-size:12px;line-height:1.7;color:var(--dsw-alias-label-tertiary,#888);}",
  /* 图片缩略图 + 灯箱预览 */
  ".omnifile-parse-row-image{display:flex;align-items:center;gap:10px;}",
  ".omnifile-thumb-btn{flex:none;padding:0;border:none;background:transparent;cursor:zoom-in;border-radius:8px;overflow:hidden;line-height:0;}",
  ".omnifile-thumb{display:block;width:88px;height:88px;object-fit:cover;border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.14));border-radius:8px;background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.05));}",
  ".omnifile-thumb-fallback{display:flex;align-items:center;justify-content:center;width:88px;height:88px;border:1px dashed var(--dsw-alias-border-l2,rgba(0,0,0,.16));border-radius:8px;font-size:22px;}",
  ".omnifile-parse-meta{display:flex;flex-direction:column;align-items:flex-start;gap:4px;min-width:0;flex:auto;}",
  ".omnifile-lightbox{position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.62);padding:24px;}",
  ".omnifile-lightbox-inner{display:flex;flex-direction:column;gap:10px;max-width:min(90vw,1200px);max-height:90vh;background:var(--dsw-alias-bg-base,#fff);border-radius:14px;padding:14px;box-shadow:0 18px 60px rgba(0,0,0,.4);}",
  ".omnifile-lightbox-head{display:flex;align-items:center;gap:12px;}",
  ".omnifile-lightbox-name{flex:auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;font-weight:500;color:var(--dsw-alias-label-primary,#222);}",
  ".omnifile-lightbox-close{flex:none;padding:2px 10px;border:none;border-radius:6px;background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.06));color:var(--dsw-alias-label-primary,#222);font-size:14px;cursor:pointer;}",
  ".omnifile-lightbox-img{max-width:100%;max-height:min(74vh,900px);object-fit:contain;border-radius:8px;}",
  ".omnifile-lightbox-empty{display:flex;align-items:center;justify-content:center;min-height:200px;color:var(--dsw-alias-label-tertiary,#888);font-size:13px;}",
  ".omnifile-lightbox-open{display:flex;justify-content:flex-end;}",
  ".omnifile-lightbox-openbtn{padding:6px 12px;border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.16));border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary,#222);font-size:12px;cursor:pointer;}",
  ".omnifile-lightbox-openbtn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.06));}"
].join("");
function installStyles() {
  if (typeof document === "undefined") return () => {
  };
  const fullId = "@dsh-omnifile/styles";
  if (document.querySelector('style[data-plugin-css="' + fullId + '"]') !== null) return () => {
  };
  const tag = document.createElement("style");
  tag.dataset.plugin = "dsh-omnifile";
  tag.dataset.pluginCss = fullId;
  tag.textContent = css;
  document.head.appendChild(tag);
  return () => {
    tag.remove();
  };
}
function id() {
  if (typeof globalThis.crypto !== "undefined" && typeof globalThis.crypto.randomUUID === "function") return globalThis.crypto.randomUUID();
  return "omnifile-" + Date.now() + "-" + Math.floor(Math.random() * 1e6);
}
function humanBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / 1024 / 1024).toFixed(1) + " MB";
}
function useStore(store) {
  const read = typeof store.getSnapshot === "function" ? function() {
    return store.getSnapshot();
  } : function() {
    return store.snapshot();
  };
  return React__namespace.useSyncExternalStore(
    function(onStoreChange) {
      return store.subscribe(onStoreChange);
    },
    read,
    read
  );
}
function iconFor(kind, name) {
  const ext = String(name || "").split(".").pop().toLowerCase();
  if (kind === KIND_IMAGE) return "🖼";
  if (kind === KIND_DOC) {
    if (ext === "pdf") return "📕";
    if (["doc", "docx", "docm", "rtf", "odt"].indexOf(ext) >= 0) return "📘";
    if (["xls", "xlsx", "xlsm", "xlsb", "ods", "csv"].indexOf(ext) >= 0) return "📗";
    if (["ppt", "pptx", "pptm", "pps", "ppsx", "pot", "ppsm", "odp"].indexOf(ext) >= 0) return "📙";
    if (ext === "epub") return "📚";
    return "📄";
  }
  if (kind === KIND_MEDIA) return "🎞";
  return "📝";
}
function collectFiles(data) {
  if (data === null || data === void 0) return [];
  const itemFiles = Array.from(data.items || []).filter(function(item) {
    return item.kind === "file";
  }).map(function(item) {
    return item.getAsFile();
  }).filter(function(file) {
    return file !== null;
  });
  return itemFiles.length > 0 ? itemFiles : Array.from(data.files || []);
}
function textOf(content) {
  if (!Array.isArray(content)) return "";
  return content.filter(function(block) {
    return block && block.type === "text";
  }).map(function(block) {
    return String(block.text || "");
  }).join("\n");
}
function basenameOf(path) {
  return String(path || "").split(/[\\/]/).pop() || "";
}
function escapeRegExp(text) {
  const special = "\\^$.*+?()[]{}|";
  const s = String(text);
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const c = s.charAt(i);
    if (special.indexOf(c) >= 0) out += "\\";
    out += c;
  }
  return out;
}
function setPath(obj, segs, val) {
  let target = obj;
  for (let i = 0; i < segs.length - 1; i++) {
    if (typeof target[segs[i]] !== "object" || target[segs[i]] === null) target[segs[i]] = {};
    target = target[segs[i]];
  }
  target[segs[segs.length - 1]] = val;
  return obj;
}
const LOG_PREFIX = "[dsh-omnifile]";
const LOG_LEVELS = ["debug", "info", "warn", "error"];
const LEVEL_RANK = { debug: 0, info: 1, warn: 2, error: 3 };
let currentLevel = "warn";
function normalizeLevel(level) {
  const s = String(level ?? "").toLowerCase().trim();
  return LOG_LEVELS.indexOf(s) >= 0 ? s : "warn";
}
function setLogLevel(level) {
  currentLevel = normalizeLevel(level);
}
function isLevelEnabled(level) {
  return LEVEL_RANK[level] >= LEVEL_RANK[currentLevel];
}
function write(level, args) {
  if (!isLevelEnabled(level)) return;
  console.error(LOG_PREFIX, "[" + level.toUpperCase() + "]", ...args);
}
const logger = {
  debug(...args) {
    write("debug", args);
  },
  info(...args) {
    write("info", args);
  },
  warn(...args) {
    write("warn", args);
  },
  error(...args) {
    write("error", args);
  }
};
const LBL_ADD_FILES = "添加本地文件（可多选，支持拖拽/粘贴）";
const LBL_OPEN = "（本地预览）";
function OmnifileDock(props) {
  const controller = props.controller;
  useStore(controller);
  const occurrences = (props.input && props.input.occurrences || []).filter((o) => o && o.source === SOURCE);
  const sessionId = props.sessionId;
  const queued = typeof sessionId === "string" && controller._waitingSend.has(sessionId);
  const sendingIntent = typeof sessionId === "string" && controller._sendSignal.has(sessionId);
  if (occurrences.length === 0 && !sendingIntent && !queued) return null;
  const pendingRefs = typeof sessionId === "string" ? controller.pendingRefs(sessionId) : [];
  const sessionRecords = typeof sessionId === "string" ? Array.from(controller.records.values()).filter((r) => r.sessionId === sessionId) : [];
  const batchTotal = sessionRecords.length;
  const batchDone = sessionRecords.filter((r) => r.status === "done" || r.status === "error").length;
  const sendWaitRow = queued && batchTotal > 0 ? React__namespace.createElement(
    "div",
    { className: "omnifile-sendwait" },
    React__namespace.createElement("span", { className: "omnifile-sendwait-icon", "aria-hidden": "true" }, "⏳"),
    React__namespace.createElement(
      "span",
      { className: "omnifile-sendwait-text" },
      "正在解析文件 " + batchDone + "/" + batchTotal + "（解析完成后自动发送；再按回车/发送或点右侧按钮取消）"
    ),
    React__namespace.createElement("button", {
      type: "button",
      className: "omnifile-sendwait-cancel",
      "aria-label": "取消等待中的自动发送",
      title: "取消等待中的自动发送",
      onClick: (ev) => {
        ev.stopPropagation();
        controller.cancelWaitingSend(sessionId);
      }
    }, "取消发送")
  ) : null;
  const parsingNow = pendingRefs.length;
  const lockHintRow = parsingNow > 0 && !queued ? React__namespace.createElement(
    "div",
    { className: "omnifile-lockhint", role: "status" },
    "🔒 文件解析中：按回车/发送将排队，解析完成后自动发送（排队后输入框锁定、草稿保留；可点文件 × 移除以提前解锁）"
  ) : null;
  const locked = !!(props.input && props.input.phase !== "plain");
  return React__namespace.createElement(
    "div",
    { className: "omnifile-dock", role: "status", "aria-label": "已附加文件" },
    lockHintRow,
    occurrences.map((occurrence) => {
      const record = controller.records.get(occurrence.ref);
      if (record === void 0) return null;
      const detail = record.awaitingSend ? "等待解析完成后发送..." : record.status === "processing" ? record.progressDetail || "解析中..." : record.status === "done" ? "已就绪" : record.status === "error" ? record.error || "失败" : humanBytes(record.size);
      return React__namespace.createElement(
        "div",
        {
          key: occurrence.occurrenceId,
          className: "omnifile-chip",
          "data-status": record.status,
          "data-clickable": locked ? "false" : "true",
          title: (record.error || record.path || "") + LBL_OPEN,
          onClick: (ev) => {
            if (locked) return;
            ev.stopPropagation();
            if (typeof props.openPath === "function" && record.path) props.openPath(record.path);
          }
        },
        React__namespace.createElement("span", { className: "omnifile-chip-icon" }, iconFor(record.kind, record.name)),
        React__namespace.createElement("span", { className: "omnifile-chip-name" }, record.name),
        React__namespace.createElement("span", { className: "omnifile-chip-detail" }, detail),
        React__namespace.createElement("button", {
          type: "button",
          className: "omnifile-chip-remove",
          "aria-label": "移除 " + record.name,
          disabled: locked,
          onClick: (ev) => {
            ev.stopPropagation();
            props.remove(occurrence);
          }
        }, "×")
      );
    }),
    sendWaitRow
  );
}
function UploadButton(props) {
  const inputRef = React__namespace.useRef(null);
  const controller = props.controller;
  return React__namespace.createElement(
    "button",
    {
      type: "button",
      className: "omnifile-upload-btn",
      "aria-label": LBL_ADD_FILES,
      title: LBL_ADD_FILES,
      onClick: () => {
        if (inputRef.current) inputRef.current.click();
      }
    },
    React__namespace.createElement("input", {
      ref: inputRef,
      type: "file",
      multiple: true,
      style: { display: "none" },
      onChange: (e) => {
        const files = Array.from(e.target.files || []);
        if (files.length > 0 && props.sessionId) controller.addFiles(props.sessionId, files);
        e.target.value = "";
      }
    }),
    React__namespace.createElement(
      "svg",
      {
        width: 14,
        height: 14,
        viewBox: "0 0 16 16",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.5,
        strokeLinecap: "round",
        strokeLinejoin: "round",
        style: { flex: "none", display: "block" }
      },
      React__namespace.createElement("path", { d: "M8 10V3" }),
      React__namespace.createElement("path", { d: "M4.5 6L8 2.5L11.5 6" }),
      React__namespace.createElement("path", { d: "M3 11.5v1.5h10v-1.5" })
    )
  );
}
function installPasteAndDrag(ctx, controller) {
  const hasFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).indexOf("Files") >= 0;
  let overlay = null;
  let overlayDepth = 0;
  const showOverlay = () => {
    overlayDepth += 1;
    if (overlay === null && typeof document !== "undefined") {
      overlay = document.createElement("div");
      overlay.className = "omnifile-overlay";
      const box = document.createElement("div");
      box.className = "omnifile-overlay-box";
      box.textContent = "松开鼠标把文件添加进对话";
      overlay.appendChild(box)(document.body || document.documentElement).appendChild(overlay);
    }
  };
  const hideOverlay = () => {
    overlayDepth = Math.max(0, overlayDepth - 1);
    if (overlayDepth === 0 && overlay !== null) {
      overlay.remove();
      overlay = null;
    }
  };
  const onDragEnter = (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    showOverlay();
  };
  const onDragOver = (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
  };
  const onDragLeave = (e) => {
    if (!hasFiles(e)) return;
    hideOverlay();
  };
  const onDrop = (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    hideOverlay();
    const files = collectFiles(e.dataTransfer);
    if (files.length === 0) return;
    const sessionId = controller.currentSessionId();
    if (sessionId === void 0) return;
    controller.addFiles(sessionId, files);
  };
  const onPaste = (e) => {
    const files = collectFiles(e.clipboardData);
    if (files.length === 0) return;
    const target = e.target;
    if (!(target && target.tagName === "TEXTAREA") || !(target.closest && target.closest("[data-composer-card]"))) return;
    e.preventDefault();
    e.stopPropagation();
    if (typeof e.stopImmediatePropagation === "function") e.stopImmediatePropagation();
    const sessionId = controller.currentSessionId();
    if (sessionId === void 0) return;
    controller.addFiles(sessionId, files);
  };
  ctx.effect(() => {
    document.addEventListener("dragenter", onDragEnter, true);
    document.addEventListener("dragover", onDragOver, true);
    document.addEventListener("dragleave", onDragLeave, true);
    document.addEventListener("drop", onDrop, true);
    document.addEventListener("paste", onPaste, true);
    return () => {
      document.removeEventListener("dragenter", onDragEnter, true);
      document.removeEventListener("dragover", onDragOver, true);
      document.removeEventListener("dragleave", onDragLeave, true);
      document.removeEventListener("drop", onDrop, true);
      document.removeEventListener("paste", onPaste, true);
      if (overlay !== null) {
        overlay.remove();
        overlay = null;
      }
    };
  }, "dsh-omnifile: paste & drop capture");
}
function installSendLock(ctx, controller) {
  if (typeof document === "undefined") return () => {
  };
  let disposed = false;
  const onKeyDown = (e) => {
    if (disposed) return;
    if (e.key !== "Enter" || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) return;
    const target = e.target;
    if (!(target && target.tagName === "TEXTAREA")) return;
    if (!(target.closest && target.closest("[data-composer-card]"))) return;
    if (e.isComposing === true || e.keyCode === 229) return;
    const sessionId = controller.currentSessionId();
    if (sessionId === void 0 || !controller.hasPendingFiles(sessionId)) return;
    e.preventDefault();
    e.stopPropagation();
    if (typeof e.stopImmediatePropagation === "function") e.stopImmediatePropagation();
    try {
      if (controller._waitingSend.has(sessionId)) controller.cancelWaitingSend(sessionId);
      else controller.enterWaitingSend(sessionId);
    } catch {
    }
  };
  const SEND_HINT = /发送|send/i;
  const applySendButtons = () => {
    if (disposed || typeof document === "undefined") return;
    let sessionId;
    try {
      sessionId = controller.currentSessionId();
    } catch {
    }
    sessionId !== void 0 && controller.hasPendingFiles(sessionId);
    const queued = sessionId !== void 0 && controller._waitingSend.has(sessionId);
    const cards = Array.from(document.querySelectorAll("[data-composer-card]"));
    for (const card of cards) {
      const buttons = Array.from(card.querySelectorAll("button"));
      for (const btn of buttons) {
        const aria = String(btn.getAttribute?.("aria-label") || "");
        const title = String(btn.getAttribute?.("title") || "");
        const textContent = String(btn.textContent || "");
        if (!SEND_HINT.test(aria + " " + title + " " + textContent)) continue;
        if (!btn.__omnifileSendLocked) {
          btn.__omnifileSendLocked = true;
          btn.addEventListener("click", (ev) => {
            if (disposed) return;
            const sid = controller.currentSessionId();
            if (sid === void 0 || !controller.hasPendingFiles(sid)) return;
            ev.preventDefault();
            ev.stopPropagation();
            if (controller._waitingSend.has(sid)) controller.cancelWaitingSend(sid);
            else controller.enterWaitingSend(sid);
          }, true);
        }
        if (queued && !btn.disabled) {
          btn.disabled = true;
          btn.setAttribute("data-omnifile-send-locked", "1");
        } else if (!queued && btn.getAttribute?.("data-omnifile-send-locked")) {
          btn.disabled = false;
          btn.removeAttribute("data-omnifile-send-locked");
        }
      }
    }
  };
  const observer = typeof MutationObserver === "function" ? new MutationObserver(() => {
    applySendButtons();
  }) : void 0;
  document.addEventListener("keydown", onKeyDown, true);
  if (observer !== void 0) {
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }
  applySendButtons();
  const tick = setInterval(applySendButtons, 800);
  return () => {
    disposed = true;
    document.removeEventListener("keydown", onKeyDown, true);
    if (observer !== void 0) observer.disconnect();
    clearInterval(tick);
    applySendButtons();
  };
}
function registerFileCodec(ctx, controller) {
  const triggers = ctx.get("inputTriggers");
  if (triggers === void 0 || typeof triggers.registerSource !== "function") {
    logger.debug("inputTriggers 服务不可用，上传文件 chip 无法序列化");
    return;
  }
  ctx.effect(() => {
    return triggers.registerSource({
      trigger: "#",
      name: SOURCE,
      order: 1e3,
      candidates: () => Promise.resolve([]),
      codec: {
        clipboardText: (ref) => {
          const record = controller.records.get(ref);
          return record ? "[文件: " + record.name + "]" : "[文件]";
        },
        serialize: (ref, signal) => {
          controller.report("info", "codec-serialize-called", { ref });
          return controller.serialize(ref, signal);
        }
      }
    });
  }, "dsh-omnifile: file reference codec");
}
function installIntake(ctx, controller) {
  registerFileCodec(ctx, controller);
  installPasteAndDrag(ctx, controller);
  ctx.effect(() => installSendLock(ctx, controller), "dsh-omnifile: send lock");
  ctx.slots.inject("conversation.input.dock", function() {
    return ctx.slots.register({
      name: "conversation.input.dock",
      id: "omnifile",
      order: 5,
      inject: (sessionId) => ({
        controller,
        sessionId: String(sessionId),
        remove: (occurrence) => controller.remove(String(sessionId), occurrence),
        openPath: (path) => controller.openPath(String(sessionId), path)
      })
    }, OmnifileDock);
  });
  ctx.slots.inject("conversation.input.left", function() {
    return ctx.slots.register({
      name: "conversation.input.left",
      id: "omnifile",
      order: 10,
      inject: (sessionId) => ({ controller, sessionId: String(sessionId) })
    }, UploadButton);
  });
}
const LBL_OPEN_SOURCE = "本地预览";
const LBL_EXPAND = "展开";
const LBL_COLLAPSE = "收起";
let PARSE_RE = null;
let PARSE_MARKER_RE = null;
function rebuildParsers() {
  const statusGroup = "(?:" + MARKER_STATUS_OK + "|" + MARKER_STATUS_UNREADABLE + "|" + MARKER_STATUS_FAILED + ")";
  PARSE_RE = new RegExp(MARKER_PREFIX + "(.+?)（(" + statusGroup + "[^）]*)）", "g");
  PARSE_MARKER_RE = new RegExp(MARKER_PREFIX + ".+?（(" + statusGroup + "[^）]*)）");
}
rebuildParsers();
function extractFiles(content) {
  const files = [];
  const text = textOf(content);
  const seen = {};
  if (PARSE_RE === null) return files;
  PARSE_RE.lastIndex = 0;
  let m;
  while ((m = PARSE_RE.exec(text)) !== null) {
    const path = String(m[1] || "").trim();
    if (path === "" || seen[path]) continue;
    const statusTail = String(m[2] || "");
    const parsed = statusTail.indexOf(MARKER_STATUS_OK) === 0;
    const sourcePath = sourcePathOf(statusTail);
    const name = parsed ? basenameOf(path).replace(/\.md$/i, "") : basenameOf(path);
    seen[path] = true;
    files.push({
      name: name || "文件",
      kind: parsed ? KIND_DOC : KIND_OTHER,
      path,
      sourcePath,
      image: /\.(png|jpe?g|gif|webp|bmp|svg|avif|tiff?)$/i.test(String(sourcePath || path))
    });
  }
  return files;
}
function hasFileCard(content) {
  const text = textOf(content);
  return PARSE_MARKER_RE !== null && PARSE_MARKER_RE.test(text);
}
function chatNode(context, anchorSeq, data) {
  return {
    key: context.key,
    kind: "omnifile-files",
    id: context.id,
    target: "chat",
    anchorSeq,
    location: context.start && context.start.location || context.matches && context.matches[0] && context.matches[0].location || { kind: "unresolved" },
    visibility: "visible",
    data
  };
}
const SURFACE_EVENT_TYPES = /* @__PURE__ */ new Set(["user/message", "assistant/message", "tool/result"]);
function isAppendSurfaceEvent(event) {
  return SURFACE_EVENT_TYPES.has(event.type) && event.surfaceOp === "append";
}
function omnifileChatDefinition(report) {
  const rep = (tag, detail) => {
    if (typeof report === "function") {
      try {
        report(tag, detail);
      } catch {
      }
    }
  };
  return {
    kind: "omnifile-files",
    target: "chat",
    match: (event) => {
      try {
        if (event.type !== "user/message") return null;
        if (!isAppendSurfaceEvent(event)) return null;
        if (!hasFileCard(event.data.content)) return null;
        rep("card-match", { id: String(event.data.id), seq: event.seq });
        return { id: String(event.data.id), role: "start" };
      } catch (error) {
        rep("card-match-error", { error: String(error?.message || error).slice(0, 160), id: String(event?.data?.id || "") });
        return null;
      }
    },
    start: (context, match) => {
      try {
        const files = extractFiles(match.event.data.content);
        if (files.length === 0) return null;
        rep("card-start", { id: match.event.data.id, files: files.map((f) => f.name) });
        return {
          kind: "omnifile-files",
          files,
          messageId: match.event.data.id,
          seq: match.event.seq,
          time: match.event.time
        };
      } catch (error) {
        rep("card-start-error", { error: String(error?.message || error).slice(0, 160) });
        return null;
      }
    },
    update: (context) => context.state,
    buildViewNode: (context) => {
      try {
        if (context.state === void 0 || context.state === null) return null;
        let anchorBase = context.state.seq;
        const location = context.start && context.start.location || context.matches && context.matches[0] && context.matches[0].location;
        if (location && (location.kind === "turn" || location.kind === "step") && location.turn && typeof location.turn.start?.seq === "number") {
          anchorBase = Math.min(anchorBase, location.turn.start.seq);
        }
        const anchorSeq = anchorBase - 0.5;
        rep("card-build", { seq: context.state.seq, anchorSeq, turnStart: anchorBase, files: (context.state.files || []).length });
        return chatNode(context, anchorSeq, context.state);
      } catch (error) {
        rep("card-build-error", { error: String(error?.message || error).slice(0, 160) });
        return null;
      }
    }
  };
}
function ParseBlock(props) {
  const file = props.file;
  const sourcePath = file.sourcePath || file.path;
  const [expanded, setExpanded] = React__namespace.useState(false);
  const [body, setBody] = React__namespace.useState(null);
  const [error, setError] = React__namespace.useState(null);
  const toggle = (ev) => {
    ev.stopPropagation();
    if (expanded) {
      setExpanded(false);
      return;
    }
    setExpanded(true);
    if (body !== null || error !== null) return;
    if (typeof props.loadParsed !== "function") {
      setError("加载解析内容不可用");
      return;
    }
    props.loadParsed(props.sessionId, file).then((text) => setBody(text)).catch((e) => setError(messageOf(e)));
  };
  const onKeyDown = (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      toggle(e);
    }
  };
  const bodyView = expanded ? body !== null ? React__namespace.createElement(
    "div",
    { className: "omnifile-parse-body" },
    React__namespace.createElement("pre", { className: "omnifile-parse-pre" }, body)
  ) : error !== null ? React__namespace.createElement("div", { className: "omnifile-parse-hint omnifile-parse-error" }, "加载解析内容失败：" + error) : React__namespace.createElement("div", { className: "omnifile-parse-hint" }, "正在加载...") : null;
  return React__namespace.createElement(
    "div",
    { className: "omnifile-parse-block" },
    React__namespace.createElement(
      "div",
      {
        className: "omnifile-parse-row",
        role: "button",
        tabIndex: 0,
        "aria-expanded": expanded,
        "aria-label": (expanded ? LBL_COLLAPSE : LBL_EXPAND) + "：" + file.name,
        title: expanded ? LBL_COLLAPSE : LBL_EXPAND,
        onClick: toggle,
        onKeyDown
      },
      React__namespace.createElement("span", { className: "omnifile-parse-icon" }, iconFor(file.kind, file.name)),
      React__namespace.createElement("span", { className: "omnifile-parse-title" }, file.name),
      React__namespace.createElement("span", { className: "omnifile-parse-caret", "aria-hidden": "true" }, expanded ? "▾" : "▸"),
      React__namespace.createElement("button", {
        type: "button",
        className: "omnifile-parse-open",
        "aria-label": LBL_OPEN_SOURCE + "：" + file.name,
        title: (sourcePath || "") + "（" + LBL_OPEN_SOURCE + "）",
        onClick: (ev) => {
          ev.stopPropagation();
          if (typeof props.openPath === "function") props.openPath(sourcePath);
        },
        onKeyDown: (e) => e.stopPropagation()
      }, "📂")
    ),
    bodyView
  );
}
function ImageBlock(props) {
  const file = props.file;
  const sourcePath = file.sourcePath || file.path;
  const [expanded, setExpanded] = React__namespace.useState(false);
  const [body, setBody] = React__namespace.useState(null);
  const [error, setError] = React__namespace.useState(null);
  const mediaUrl = typeof props.sessionId === "string" && props.sessionId !== "" && sourcePath ? "/api/omnifile/media?sessionId=" + encodeURIComponent(props.sessionId) + "&path=" + encodeURIComponent(sourcePath) : null;
  const toggle = (ev) => {
    ev.stopPropagation();
    if (expanded) {
      setExpanded(false);
      return;
    }
    setExpanded(true);
    if (body !== null || error !== null) return;
    if (typeof props.loadParsed !== "function") {
      setError("加载解析内容不可用");
      return;
    }
    props.loadParsed(props.sessionId, file).then((text) => setBody(text)).catch((e) => setError(messageOf(e)));
  };
  const onKeyDownRow = (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      toggle(e);
    }
  };
  const bodyView = expanded ? body !== null ? React__namespace.createElement(
    "div",
    { className: "omnifile-parse-body" },
    React__namespace.createElement("pre", { className: "omnifile-parse-pre" }, body)
  ) : error !== null ? React__namespace.createElement("div", { className: "omnifile-parse-hint omnifile-parse-error" }, "加载解析内容失败：" + error) : React__namespace.createElement("div", { className: "omnifile-parse-hint" }, "正在加载...") : null;
  const thumb = mediaUrl !== null ? React__namespace.createElement("img", {
    className: "omnifile-thumb",
    src: mediaUrl,
    alt: file.name,
    loading: "lazy"
  }) : React__namespace.createElement("span", { className: "omnifile-thumb-fallback", "aria-hidden": "true" }, "🖼️");
  return React__namespace.createElement(
    "div",
    { className: "omnifile-parse-block" },
    React__namespace.createElement(
      "div",
      { className: "omnifile-parse-row omnifile-parse-row-image" },
      React__namespace.createElement("button", {
        type: "button",
        className: "omnifile-thumb-btn",
        "aria-label": "预览图片：" + file.name,
        title: "点击预览",
        onClick: (ev) => {
          ev.stopPropagation();
          props.onPreview({ file, url: mediaUrl });
        }
      }, thumb),
      React__namespace.createElement(
        "div",
        { className: "omnifile-parse-meta" },
        React__namespace.createElement(
          "div",
          {
            className: "omnifile-parse-row",
            role: "button",
            tabIndex: 0,
            "aria-expanded": expanded,
            "aria-label": (expanded ? LBL_COLLAPSE : LBL_EXPAND) + "：" + file.name,
            title: expanded ? LBL_COLLAPSE : LBL_EXPAND,
            onClick: toggle,
            onKeyDown: onKeyDownRow
          },
          React__namespace.createElement("span", { className: "omnifile-parse-icon" }, iconFor(file.kind, file.name)),
          React__namespace.createElement("span", { className: "omnifile-parse-title" }, file.name),
          React__namespace.createElement("span", { className: "omnifile-parse-caret", "aria-hidden": "true" }, expanded ? "▾" : "▸")
        ),
        React__namespace.createElement("button", {
          type: "button",
          className: "omnifile-parse-open",
          "aria-label": LBL_OPEN_SOURCE + "：" + file.name,
          title: (sourcePath || "") + "（" + LBL_OPEN_SOURCE + "）",
          onClick: (ev) => {
            ev.stopPropagation();
            if (typeof props.openPath === "function") props.openPath(sourcePath);
          }
        }, "📂")
      )
    ),
    bodyView
  );
}
function ImagePreviewOverlay(props) {
  const target = props.target;
  if (target === null) return null;
  const close = () => props.onClose();
  React__namespace.useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [target]);
  return React__namespace.createElement(
    "div",
    { className: "omnifile-lightbox", role: "dialog", "aria-modal": "true", onClick: close },
    React__namespace.createElement(
      "div",
      { className: "omnifile-lightbox-inner", onClick: (ev) => ev.stopPropagation() },
      React__namespace.createElement(
        "div",
        { className: "omnifile-lightbox-head" },
        React__namespace.createElement("span", { className: "omnifile-lightbox-name" }, target.file.name),
        React__namespace.createElement("button", {
          type: "button",
          className: "omnifile-lightbox-close",
          "aria-label": "关闭预览",
          onClick: close
        }, "✕")
      ),
      target.url !== null ? React__namespace.createElement("img", { className: "omnifile-lightbox-img", src: target.url, alt: target.file.name }) : React__namespace.createElement("div", { className: "omnifile-lightbox-empty" }, "图片不可用"),
      React__namespace.createElement(
        "div",
        { className: "omnifile-lightbox-open" },
        React__namespace.createElement("button", {
          type: "button",
          className: "omnifile-lightbox-openbtn",
          onClick: () => {
            if (typeof target.openPath === "function") target.openPath();
          }
        }, "用本地默认程序打开")
      )
    )
  );
}
function OmnifileFilesCard(props) {
  const node = props.node;
  const files = (node && node.data && node.data.files || []).filter((f) => f && f.path !== void 0 && f.path !== null && f.path !== "");
  const [preview, setPreview] = React__namespace.useState(null);
  if (files.length === 0) return null;
  return React__namespace.createElement(
    "div",
    { className: "omnifile-chat-group" },
    files.map((file) => {
      const key = "p:" + file.path;
      if (file.image) {
        return React__namespace.createElement(ImageBlock, {
          key,
          file,
          sessionId: props.sessionId,
          openPath: props.openPath,
          loadParsed: props.loadParsed,
          onPreview: (t) => setPreview({ ...t, openPath: () => props.openPath && props.openPath(file.sourcePath || file.path) })
        });
      }
      if (file.kind === KIND_DOC || file.kind === KIND_TEXT) {
        return React__namespace.createElement(ParseBlock, {
          key,
          file,
          sessionId: props.sessionId,
          openPath: props.openPath,
          loadParsed: props.loadParsed
        });
      }
      return React__namespace.createElement(
        "div",
        { key, className: "omnifile-chat-files" },
        React__namespace.createElement(
          "button",
          {
            type: "button",
            className: "omnifile-chat-card",
            title: (file.sourcePath || file.path) + "（" + LBL_OPEN_SOURCE + "）",
            onClick: () => {
              if (typeof props.openPath === "function") props.openPath(file.sourcePath || file.path);
            }
          },
          React__namespace.createElement("span", { className: "omnifile-chip-icon" }, iconFor(file.kind, file.name)),
          React__namespace.createElement("span", { className: "omnifile-chat-name" }, file.name)
        )
      );
    }),
    React__namespace.createElement(ImagePreviewOverlay, { target: preview, onClose: () => setPreview(null) })
  );
}
function installMarkerHiding(ctx) {
  if (typeof document === "undefined" || typeof MutationObserver === "undefined") return;
  const insideHidden = (node) => {
    let cur = node;
    while (cur !== null && cur !== document) {
      if (cur.nodeType === 1 && cur.getAttribute && cur.getAttribute("data-omnifile-hidden")) return true;
      cur = cur.parentNode;
    }
    return false;
  };
  const hideMarkerInText = (textNode) => {
    if (textNode.parentNode === null || insideHidden(textNode)) return;
    const text = String(textNode.nodeValue || "");
    const statusGroup = "(?:" + MARKER_STATUS_OK + "|" + MARKER_STATUS_UNREADABLE + "|" + MARKER_STATUS_FAILED + ")";
    const markerRe = new RegExp("(\\r?\\n)?" + escapeRegExp(MARKER_PREFIX) + "(.+?)（(" + statusGroup + "[^）]*)）(\\r?\\n)?", "g");
    const ranges = [];
    let m;
    while ((m = markerRe.exec(text)) !== null) {
      ranges.push({ start: m.index, end: m.index + m[0].length });
    }
    if (ranges.length === 0) return;
    const parent = textNode.parentNode;
    if (parent === null) return;
    const fragment = document.createDocumentFragment();
    let cursor = 0;
    for (const range of ranges) {
      if (range.start > cursor) fragment.appendChild(document.createTextNode(text.slice(cursor, range.start)));
      const hidden = document.createElement("span");
      hidden.className = "omnifile-hidden-marker";
      hidden.setAttribute("data-omnifile-hidden", "1");
      hidden.textContent = text.slice(range.start, range.end);
      fragment.appendChild(hidden);
      cursor = range.end;
    }
    if (cursor < text.length) fragment.appendChild(document.createTextNode(text.slice(cursor)));
    parent.replaceChild(fragment, textNode);
  };
  const scanNode = (root) => {
    if (root === null || root === void 0 || root.nodeType !== 1) return;
    if (insideHidden(root)) return;
    if (root.textContent === void 0 || root.textContent.indexOf(MARKER_PREFIX) < 0) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    const hits = [];
    for (let n = walker.nextNode(); n !== null; n = walker.nextNode()) {
      if (n.nodeValue && n.nodeValue.indexOf(MARKER_PREFIX) >= 0) hits.push(n);
    }
    for (const node of hits) hideMarkerInText(node);
  };
  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      for (const added of mutation.addedNodes) {
        if (added.nodeType === 3) {
          if (added.nodeValue && added.nodeValue.indexOf(MARKER_PREFIX) >= 0) hideMarkerInText(added);
        } else if (added.nodeType === 1) {
          scanNode(added);
        }
      }
    }
  });
  if (document.body !== null) scanNode(document.body);
  observer.observe(document.documentElement, { subtree: true, childList: true });
  ctx.effect(() => () => observer.disconnect());
}
function installChatCard(ctx, controller) {
  installMarkerHiding(ctx);
  ctx.slots.inject("conversation.chat.node", function() {
    return ctx.slots.register({
      name: "conversation.chat.node",
      key: "omnifile-files",
      inject: (sessionId) => ({
        sessionId: String(sessionId),
        openPath: (path) => controller.openPath(String(sessionId), path),
        loadParsed: (sid, file) => controller.loadParsed(String(sid || sessionId), file)
      })
    }, OmnifileFilesCard);
  });
  const uiConversation = ctx && ctx.uiConversation;
  const events = uiConversation && uiConversation.events;
  if (events && typeof events.register === "function") {
    try {
      events.register(omnifileChatDefinition((tag, detail) => controller.report("info", "card-" + tag, detail)));
      controller.report("info", "card-registered", {});
    } catch (error) {
      const msg = String(error?.message || error).slice(0, 200);
      logger.warn("uiConversation.events.register 失败：" + msg);
      controller.report("warn", "card-register-error", { error: msg });
    }
  } else {
    logger.warn("uiConversation.events 不可用，文件卡片无法注册");
    controller.report("warn", "card-unavailable", {});
  }
}
function OmnifileSettings(props) {
  const scope = props.scope;
  const [draft, setDraft] = React__namespace.useState(null);
  const [catalog, setCatalog] = React__namespace.useState(null);
  const [catalogError, setCatalogError] = React__namespace.useState(null);
  const [savedTick, setSavedTick] = React__namespace.useState(0);
  if (scope === void 0) {
    return React__namespace.createElement("div", { className: "omnifile-hint" }, "设置服务不可用。可在 $DSH_HOME/settings.yaml 的 omnifile: 小节配置。");
  }
  const snap = useStore(scope);
  const base = snap && snap.value ? snap.value : {};
  const value = draft || base;
  const update = (path, val) => {
    const next = JSON.parse(JSON.stringify(draft || base || {}));
    setPath(next, path, val);
    setDraft(next);
    setSavedTick(0);
  };
  const loadCatalog = () => {
    setCatalogError(null);
    fetch("/api/omnifile/models").then((res) => res.json()).catch(() => ({ ok: false })).then((json) => {
      if (json && json.ok === true && Array.isArray(json.providers)) {
        setCatalog(json.providers);
      } else {
        setCatalog([]);
        setCatalogError(json && json.error || "读取已配置模型失败");
      }
    });
  };
  React__namespace.useEffect(() => {
    loadCatalog();
  }, []);
  const commit = () => {
    const target = draft || base;
    const fields = [
      "providerRef",
      "describePrompt",
      "concurrency",
      "temperature",
      "maxTokens",
      "maxBatchFiles",
      "maxFileBytes",
      "timeoutMs",
      "logLevel",
      "pdfScan",
      "pdfPython"
    ];
    const writes = fields.filter((key) => target[key] !== void 0 && target[key] !== null).map((key) => [key, target[key]]);
    writes.push(["providerRef", typeof target.providerRef === "string" ? target.providerRef : ""]);
    writes.reduce((chain, [key, val]) => chain.then(() => scope.set(key, val)), Promise.resolve()).then(() => setSavedTick(1)).catch((err) => logger.error("settings set failed", { field: void 0, error: err }));
  };
  const activeRef = value && value.providerRef || "";
  const field = (label, control, hint) => React__namespace.createElement(
    "div",
    { className: "omnifile-cfg-field" },
    React__namespace.createElement("span", { className: "omnifile-cfg-label", title: hint || label }, label),
    control
  );
  const numberInput = (key, fallback, min, step, integer) => React__namespace.createElement("input", {
    className: "omnifile-cfg-input",
    type: "number",
    min,
    step,
    value: value[key] === void 0 || value[key] === null ? fallback : Number(value[key]),
    onChange: (e) => {
      const n = parseFloat(e.target.value);
      const raw = !Number.isFinite(n) ? fallback : integer ? n >= 1 ? Math.floor(n) : fallback : n;
      update([key], raw);
    }
  });
  return React__namespace.createElement(
    "div",
    { className: "omnifile-cfg" },
    React__namespace.createElement("div", { className: "omnifile-cfg-head" }, [
      React__namespace.createElement("h3", { className: "omnifile-cfg-title" }, "多模态模型配置"),
      React__namespace.createElement(
        "p",
        { className: "omnifile-cfg-desc" },
        "用于识别用户添加的图片、文档内嵌图片、扫描 PDF 页。从「设置-模型」中选择一个支持图片输入的模型（🖼 标注）。"
      )
    ]),
    React__namespace.createElement("div", { className: "omnifile-cfg-group" }, [
      React__namespace.createElement("span", { className: "omnifile-cfg-label" }, "多模态模型（来自「设置-模型」）"),
      React__namespace.createElement("select", {
        className: "omnifile-cfg-select",
        value: activeRef,
        disabled: catalog === null,
        onChange: (e) => update(["providerRef"], e.target.value)
      }, [
        React__namespace.createElement(
          "option",
          { key: "", value: "", disabled: true },
          catalog === null ? "正在读取已配置模型..." : "—— 请选择多模态模型 ——"
        ),
        (catalog || []).map(
          (item) => React__namespace.createElement(
            "option",
            { key: item.ref, value: item.ref },
            (item.image === true ? "🖼 " : "📝 ") + String(item.providerDisplay || item.modelId) + " · " + (item.modelName || item.modelId)
          )
        )
      ]),
      activeRef === "" ? React__namespace.createElement("span", { className: "omnifile-cfg-hint" }, "保存后记为唯一引用 providerRef；端点/密钥来自「设置-模型」。") : null,
      catalogError && React__namespace.createElement("div", { className: "omnifile-cfg-error" }, "⚠ " + catalogError),
      catalog !== null && catalog.length === 0 && !catalogError ? React__namespace.createElement(
        "div",
        { className: "omnifile-cfg-empty" },
        React__namespace.createElement("p", null, "暂无可选模型。请先到「设置-模型」配置至少一个支持图片输入的模型，然后点「刷新列表」。")
      ) : null
    ]),
    React__namespace.createElement("hr", { className: "omnifile-cfg-divider" }),
    React__namespace.createElement("div", { className: "omnifile-cfg-grid" }, [
      field("并发数", numberInput("concurrency", 10, 1, 1, true), "同时识别图片的任务数，超过的自动排队等待，不拒绝（默认 10）"),
      field("温度", numberInput("temperature", 0.7, 0, 0.1), "采样温度 temperature（0-2，默认 0.7）"),
      field("最大 token", numberInput("maxTokens", 8192, 1, 128, true), "单次识图输出最大 token 数（默认 8192）"),
      field("超时 ms", numberInput("timeoutMs", 6e4, 1e3, 1e3, true), "单次多模态调用超时毫秒数（默认 60000）"),
      field("单文件 MB", numberInput("maxFileBytes", 50 * 1024 * 1024, 1, 1), "单个上传文件大小上限（MB），存储为字节数"),
      field("单次上传文件数", numberInput("maxBatchFiles", 20, 1, 1, true), "一次拖拽/粘贴/多选加入的文件总数上限（图片也是文件）")
    ]),
    React__namespace.createElement("hr", { className: "omnifile-cfg-divider" }),
    React__namespace.createElement("div", { className: "omnifile-cfg-group" }, [
      React__namespace.createElement("span", { className: "omnifile-cfg-label", title: "发送给多模态模型识图时的固定提问" }, "识图提示词"),
      React__namespace.createElement("textarea", {
        className: "omnifile-cfg-text",
        rows: 2,
        value: typeof value.describePrompt === "string" ? value.describePrompt : "",
        onChange: (e) => update(["describePrompt"], e.target.value)
      })
    ]),
    React__namespace.createElement("div", { className: "omnifile-cfg-actions" }, [
      React__namespace.createElement("button", { type: "button", className: "omnifile-cfg-btn", onClick: commit }, "保存配置"),
      savedTick > 0 && React__namespace.createElement("span", { key: "saved", className: "omnifile-cfg-saved" }, "✓ 已保存"),
      React__namespace.createElement("button", { type: "button", className: "omnifile-cfg-btn omnifile-cfg-btn-ghost", onClick: loadCatalog }, "刷新列表")
    ])
  );
}
function installSettings(ctx) {
  ctx.slots.inject("settings.section", function() {
    return ctx.slots.register({
      name: "settings.section",
      id: "omnifile",
      order: 30,
      label: () => "DshOmniFile",
      inject: () => {
        let scope;
        try {
          const binder = ctx.get("settingsScope");
          if (binder && typeof binder.bind === "function") scope = binder.bind({ namespace: NAMESPACE });
        } catch (e) {
          logger.error("settings scope bind failed", { error: e && e.message ? e.message : String(e) });
          scope = void 0;
        }
        return { scope };
      }
    }, OmnifileSettings);
  });
}
const DEFAULT_LIMITS = {
  maxFileBytes: 50 * 1024 * 1024,
  maxBatchFiles: 20,
  progressPollMs: 400
};
const CHIP_LABEL_MAX = 24;
function chipLabel(name) {
  const s = String(name || "");
  if (s.length <= CHIP_LABEL_MAX) return s;
  return s.slice(0, Math.max(1, CHIP_LABEL_MAX - 1)) + "…";
}
function detectSpanOfOccurrences(occurrences) {
  const sorted = (Array.isArray(occurrences) ? occurrences : []).filter((o) => o && typeof o === "object" && typeof o.offset === "number").slice().sort((a, b) => a.offset - b.offset);
  const list = [];
  let clip = 0;
  let detect = 0;
  for (const occ of sorted) {
    const off = Math.max(0, Number(occ.offset) || 0);
    if (off > clip) detect += off - clip;
    clip = off;
    list.push({ occ, start: detect, end: detect + 1 });
    detect += 1;
    const len = typeof occ.length === "number" && occ.length > 0 ? occ.length : 1;
    clip += Math.max(1, len);
  }
  return list;
}
class OmnifileController {
  ctx;
  records = /* @__PURE__ */ new Map();
  listeners = /* @__PURE__ */ new Set();
  revision = 0;
  _parsedCache = /* @__PURE__ */ new Map();
  _sendSignal = /* @__PURE__ */ new Map();
  _sendControllers = /* @__PURE__ */ new Map();
  /** 排队中的会话（解析中触发发送 → 锁输入 → 解析完自动发送）。 */
  _waitingSend = /* @__PURE__ */ new Set();
  /** 官方 composer 输入锁（conversation.blocks）：仅排队中锁定。 */
  blocks = void 0;
  _lockedSessions = /* @__PURE__ */ new Set();
  _processRunning = 0;
  _processWaiters = [];
  limits = Object.assign({}, DEFAULT_LIMITS);
  constructor(ctx) {
    this.ctx = ctx;
    this.loadLimits();
  }
  /** 方案 B''（只锁发送）：会话是否存在「未解析完成」的文件（发送应被拦截）。 */
  hasPendingFiles(sessionId) {
    if (typeof sessionId !== "string" || sessionId === "") return false;
    for (const r of this.records.values()) {
      if (r.sessionId === sessionId && r.status !== "done" && r.status !== "error") return true;
    }
    return false;
  }
  /** 排队中的会话是否仍有未解析文件。 */
  pendingRefs(sessionId) {
    const out = [];
    if (typeof sessionId !== "string" || sessionId === "") return out;
    for (const r of this.records.values()) {
      if (r.sessionId === sessionId && r.status !== "done" && r.status !== "error") out.push({ ref: r.ref, name: r.name });
    }
    return out;
  }
  /** 延迟解析官方 composer.blocks（服务可能晚于 controller 构造可用）。 */
  resolveBlocks() {
    if (this.blocks === void 0) {
      try {
        this.blocks = this.ctx && typeof this.ctx.get === "function" ? this.ctx.get("conversation")?.blocks : void 0;
      } catch {
        this.blocks = void 0;
      }
    }
  }
  /** 官方 blocks 只在「排队中且仍有未解析文件」时锁定输入（只读保留草稿+chip）；否则解锁。 */
  refreshSendLocks() {
    this.resolveBlocks();
    const blocks = this.blocks;
    if (blocks === void 0 || typeof blocks.set !== "function") return;
    for (const sid of this.recordsSessionIds()) {
      const shouldLock = this._waitingSend.has(sid) && this.hasPendingFiles(sid);
      if (shouldLock) {
        blocks.set(sid, { reason: "文件解析中：完成后自动发送；再按回车/发送取消" });
        this._lockedSessions.add(sid);
      } else if (this._lockedSessions.delete(sid)) {
        try {
          blocks.set(sid, void 0);
        } catch {
        }
      }
    }
  }
  recordsSessionIds() {
    const sids = /* @__PURE__ */ new Set();
    for (const r of this.records.values()) {
      if (typeof r.sessionId === "string" && r.sessionId !== "") sids.add(r.sessionId);
    }
    return sids;
  }
  /** 解析中触发发送 → 排队：锁输入（草稿+chip 保留只读），解析完自动发送。 */
  enterWaitingSend(sessionId) {
    if (typeof sessionId !== "string" || sessionId === "") return;
    if (this._waitingSend.has(sessionId)) return;
    if (!this.hasPendingFiles(sessionId)) return;
    this._waitingSend.add(sessionId);
    this.report("info", "queue-enter", { sessionId });
    this.refreshSendLocks();
    this.changed();
    this.maybeAutoSend(sessionId);
  }
  /** 排队中再按回车/发送（或点 dock 取消）→ 取消排队：解锁，草稿保留可继续编辑。 */
  cancelWaitingSend(sessionId) {
    if (typeof sessionId !== "string" || sessionId === "") return;
    if (!this._waitingSend.delete(sessionId)) return;
    this.report("info", "queue-cancel", { sessionId });
    this.refreshSendLocks();
    this.changed();
  }
  /** 解析全部完成且已排队 → 解锁并触发官方提交（chip 仍在草稿 → occurrences → serialize 秒回 marker）。 */
  maybeAutoSend(sessionId) {
    if (typeof sessionId !== "string" || sessionId === "") return;
    if (!this._waitingSend.has(sessionId)) return;
    if (this.hasPendingFiles(sessionId)) return;
    this._waitingSend.delete(sessionId);
    this.report("info", "queue-auto-send", { sessionId });
    this.refreshSendLocks();
    this.changed();
    try {
      const input = this.inputFor(sessionId);
      if (input !== void 0 && typeof input.submit === "function") {
        input.submit("enter");
        return;
      }
      if (input !== void 0 && typeof input.notify === "function") {
        input.notify("error", "无法自动发送：输入组件缺少提交接口");
      }
    } catch (error) {
      this.report("warn", "queue-auto-send-fail", { sessionId, error: messageOf(error).slice(0, 160) });
    }
  }
  loadLimits() {
    fetch("/api/omnifile/config").then((res) => res.json()).catch(() => ({})).then((json) => {
      if (json && json.ok === true) {
        const limits = json.limits || {};
        const next = {};
        const mb = Number(limits.maxFileBytes);
        if (Number.isFinite(mb) && mb > 0) next.maxFileBytes = mb;
        const batch = Number(limits.maxBatchFiles);
        if (Number.isFinite(batch) && batch > 0) next.maxBatchFiles = batch;
        const poll = Number(limits.progressPollMs);
        if (Number.isFinite(poll) && poll > 0) next.progressPollMs = Math.max(50, poll);
        if (Object.keys(next).length > 0) this.limits = Object.assign({}, this.limits, next);
      }
      const cfg = json && json.config;
      const effLevel = cfg && (cfg.effectiveLogLevel || cfg.logLevel);
      if (typeof effLevel === "string" && effLevel !== "") {
        try {
          setLogLevel(effLevel);
        } catch {
        }
      }
    });
  }
  subscribe(fn) {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }
  /** 遥测：把 client 链路关键事件上报宿主日志（/api/omnifile/log），排障定位用。 */
  report(level, tag, detail) {
    try {
      if (typeof fetch !== "function") return;
      fetch("/api/omnifile/log", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ level, message: tag, data: detail })
      }).catch(() => {
      });
    } catch {
    }
  }
  getSnapshot() {
    return this.revision;
  }
  changed() {
    this.revision += 1;
    for (const sid of this._waitingSend) {
      try {
        this.maybeAutoSend(String(sid));
      } catch {
      }
    }
    this.refreshSendLocks();
    for (const fn of this.listeners) {
      try {
        fn();
      } catch {
      }
    }
  }
  currentSessionId() {
    const list = this.ctx.get("sessions");
    const current = list && list.list && list.list.getSnapshot ? list.list.getSnapshot().current : void 0;
    return current === void 0 ? void 0 : String(current);
  }
  inputFor(sessionId) {
    const sessions = this.ctx.get("sessions");
    const conversation = this.ctx.get("conversation");
    if (sessions === void 0 || conversation === void 0) return void 0;
    const actx = sessions.scope(sessionId);
    if (actx === void 0) return void 0;
    try {
      return conversation.input.for(actx);
    } catch {
      return void 0;
    }
  }
  /** 聚焦输入框文本域 + 自动换行（chip 之后补一个空行，输入从新行开始）。 */
  focusComposer() {
    try {
      const candidates = () => typeof document !== "undefined" && typeof document.querySelectorAll === "function" ? Array.from(document.querySelectorAll("[data-composer-card] textarea")).filter((el) => el && typeof el.focus === "function" && !el.disabled && !el.readOnly && (typeof el.getClientRects !== "function" || el.getClientRects().length > 0)) : [];
      let attempts = 0;
      const tryFocus = () => {
        attempts += 1;
        const list = candidates();
        if (list.length === 0) return;
        try {
          list[0].focus({ preventScroll: true });
        } catch {
        }
      };
      tryFocus();
      if (attempts < 4) setTimeout(tryFocus, 60);
    } catch {
    }
  }
  async saveOne(sessionId, file) {
    const cap = this.limits.maxFileBytes || DEFAULT_LIMITS.maxFileBytes;
    if (file.size > cap) return { ok: false, error: "「" + file.name + "」超过 " + Math.round(cap / 1024 / 1024) + "MB，已跳过" };
    const dataUrl = await new Promise((resolveRead, rejectRead) => {
      const reader = new FileReader();
      reader.onerror = () => rejectRead(new Error("读取失败"));
      reader.onload = () => resolveRead(String(reader.result || ""));
      reader.readAsDataURL(file);
    });
    const comma = dataUrl.indexOf(",");
    const base64 = comma >= 0 ? dataUrl.slice(comma + 1) : "";
    const response = await fetch("/api/omnifile/save", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sessionId, name: file.name, base64 })
    });
    const json = await response.json().catch(() => ({}));
    if (json && json.ok === true) {
      return { ok: true, path: json.path, kind: json.kind, size: json.size };
    }
    logger.warn("save failed", { name: file.name, error: json && json.error || "HTTP " + response.status });
    return { ok: false, error: json && json.error || "上传失败（HTTP " + response.status + "）" };
  }
  /** 计算新 chip 的插入位置：始终放在输入区最前（正文之前），已有本插件 chip 时紧跟其后。 */
  frontInsertSpan(input) {
    const snapshot = input.state.getSnapshot();
    const list = detectSpanOfOccurrences(snapshot.occurrences);
    let start = 0;
    for (const item of list) {
      if (item.occ && item.occ.source === SOURCE) start = Math.max(start, item.end);
    }
    return { start, draftRev: snapshot.draftRev };
  }
  async addNonImage(sessionId, input, file) {
    const saved = await this.saveOne(sessionId, file);
    if (!saved.ok) {
      try {
        input.notify("error", saved.error || "");
      } catch {
      }
      return null;
    }
    const ref = id();
    const record = {
      ref,
      sessionId,
      name: file.name,
      path: saved.path,
      kind: saved.kind || "other",
      size: saved.size || file.size,
      status: "ready",
      _controller: new AbortController()
    };
    this.records.set(ref, record);
    const span = this.frontInsertSpan(input);
    const accepted = input.insertReference({
      source: SOURCE,
      ref,
      label: chipLabel(file.name),
      appearance: "file",
      clipboardText: "[文件: " + file.name + "]"
    }, { start: span.start, end: span.start, draftRev: span.draftRev });
    if (!accepted) {
      this.records.delete(ref);
      return null;
    }
    this.changed();
    return ref;
  }
  async addFiles(sessionId, files) {
    if (!Array.isArray(files) || files.length === 0) return;
    const input = this.inputFor(sessionId);
    if (input === void 0) return;
    const maxBatch = Math.max(1, Number(this.limits.maxBatchFiles) || DEFAULT_LIMITS.maxBatchFiles);
    const allowed = files.slice(0, maxBatch);
    const dropped = files.length - allowed.length;
    const failures = [];
    if (dropped > 0) {
      failures.push("本次一次最多添加 " + maxBatch + " 个文件，已自动截断：后 " + dropped + " 个（共 " + files.length + " 个）未添加");
    }
    const refs = [];
    for (const file of allowed) {
      try {
        const ref = await this.addNonImage(sessionId, input, file);
        if (ref === null) failures.push("「" + file.name + "」未添加");
        else refs.push(ref);
      } catch (error) {
        failures.push("「" + file.name + "」添加失败：" + messageOf(error));
      }
    }
    if (failures.length > 0) {
      try {
        input.notify("error", failures.join("；"));
      } catch {
      }
    }
    for (const ref of refs) {
      const rec = this.records.get(ref);
      if (rec !== void 0 && rec.kind === "image") {
        rec.status = "done";
        continue;
      }
      this.startProcess(ref).catch(() => {
      });
    }
    if (refs.length > 0) this.focusComposer();
  }
  /** 轮询宿主端处理进度，把实时阶段写入 chip 详情。 */
  pollProgress(token, signal, record) {
    let stopped = false;
    const poll = () => {
      if (stopped) return;
      fetch("/api/omnifile/status?token=" + encodeURIComponent(token), { signal: signal || void 0 }).then((res) => res.json()).catch(() => ({})).then((json) => {
        if (stopped) return;
        const p = json && json.progress;
        if (p && typeof p.detail === "string" && p.detail !== "") record.progressDetail = p.detail;
        else if (p && typeof p.stage === "string" && p.stage !== "") record.progressDetail = p.stage;
        this.changed();
      });
    };
    const timer = setInterval(poll, this.limits.progressPollMs || DEFAULT_LIMITS.progressPollMs);
    poll();
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }
  /** 后台/发送共用：同一 ref 只发起一次 /process；可携带 question（用户当前草稿上下文）。 */
  startProcess(ref, signal, question) {
    const record = this.records.get(ref);
    if (record === void 0) return Promise.reject(new Error("文件已从草稿移除"));
    if (record.path === void 0 || record.path === "") return Promise.reject(new Error("文件尚未保存完成"));
    if (record.status === "done" && record._result !== void 0) return Promise.resolve(record._result);
    if (record.status === "error" && record._processPromise !== void 0) {
      record._processPromise = void 0;
      record.error = void 0;
    }
    if (record._processPromise !== void 0) return record._processPromise;
    record.status = "processing";
    record._result = void 0;
    record.error = void 0;
    record.progressDetail = "";
    this.changed();
    const token = id();
    record._token = token;
    const stopPoll = this.pollProgress(token, signal, record);
    const self = this;
    const promise = (async () => {
      try {
        const json = await self._processGate(async () => {
          const response = await fetch("/api/omnifile/process", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              sessionId: record.sessionId,
              path: record.path,
              name: record.name,
              kind: record.kind,
              token,
              ...typeof question === "string" && question !== "" ? { question } : {}
            }),
            signal: signal || void 0
          });
          return await response.json().catch(() => ({}));
        });
        if (!json || json.ok !== true) {
          const msg = json && json.error || "处理失败（HTTP " + (json && json.status) + "）";
          throw new Error(msg);
        }
        record.status = "done";
        record._result = json;
        if (typeof json.parsedPath === "string" && json.parsedPath !== "") record.parsedPath = json.parsedPath;
        this.report("info", "process-done", { ref: record.ref, sessionId: record.sessionId, name: String(record.name || "").slice(0, 24), parsedPath: json.parsedPath || "" });
        this.changed();
        return json;
      } catch (error) {
        record.status = "error";
        record.error = messageOf(error);
        this.report("warn", "process-error", { ref: record.ref, sessionId: record.sessionId, error: messageOf(error).slice(0, 200) });
        this.changed();
        throw error;
      } finally {
        stopPoll();
      }
    })();
    record._processPromise = promise;
    promise.catch(() => {
    });
    return promise;
  }
  /** 客户端 /process 并发闸：满员时排队等待（先到先出），绝不拒绝。 */
  _processGate(task) {
    const PROCESS_CONCURRENCY = 3;
    const run = () => {
      this._processRunning += 1;
      return task().finally(() => {
        this._processRunning -= 1;
        const next = this._processWaiters.shift();
        if (next !== void 0) next();
      });
    };
    if (this._processRunning >= PROCESS_CONCURRENCY) {
      return new Promise((resolve) => {
        this._processWaiters.push(() => {
          run().then(resolve, resolve);
        });
      });
    }
    return run();
  }
  /** 发送期序列化 codec：官方提交期并行 await 本文件及同会话其余文件全部解析完成。
   *  交互语义（与用户要求一致）：
   *   - 首次进入（无进行中意图）：挂起等待该会话全部文件解析完成 → 完成后返回 marker → 官方自动发送。
   *   - 等待期间再次触发（新提交 signal）：取消上一个意图（不发送、草稿由官方还原），本次拒绝并提示。 */
  async serialize(ref, signal) {
    const record = this.records.get(ref);
    if (record === void 0) {
      logger.warn("serialize: 未知引用（records 无此文件）", { ref });
      return "";
    }
    const sid = record.sessionId;
    const refsAtSend = [...this.records.values()].filter((r) => r.sessionId === sid && r.path !== void 0 && r.path !== "").map((r) => r.ref);
    this.report("info", "send-start", { ref, sessionId: sid, signalAborted: !!signal?.aborted, refsAtSend: refsAtSend.length, rec: record.status });
    const existingSig = this._sendSignal.get(sid);
    if (existingSig !== void 0 && existingSig !== signal) {
      logger.info("serialize cancel previous send intent", { sessionId: sid, ref });
      this.cancelSendIntent(sid);
      return Promise.reject(new Error("已取消等待中的自动发送（文件解析期间再次按下回车/发送）"));
    }
    if (existingSig === void 0) {
      this._sendSignal.set(sid, signal);
      this._sendControllers.set(sid, new AbortController());
      this.report("info", "send-intent", { sessionId: sid, refsAtSend: refsAtSend.length });
      const self = this;
      if (typeof signal?.addEventListener === "function") {
        signal.addEventListener("abort", () => {
          if (self._sendSignal.get(sid) !== signal) return;
          const ctl = self._sendControllers.get(sid);
          if (ctl !== void 0) {
            try {
              ctl.abort();
            } catch {
            }
          }
          self._sendSignal.delete(sid);
          self._sendControllers.delete(sid);
        });
      }
    }
    if (record.status !== "done" && !record._waitNotified) {
      record._waitNotified = true;
      record.awaitingSend = true;
      this.changed();
    }
    let question = "";
    try {
      const input = this.inputFor(sid);
      const draft = input?.state?.getSnapshot()?.draft;
      if (typeof draft === "string") question = draft.replace(/￼\s*/g, "").trim();
    } catch {
    }
    if (record.kind === "image") {
      this.report("info", "send-image-ref", { ref, sessionId: sid });
      return "图片源文件：" + (record.path || record.name) + "\n";
    }
    this.startProcess(ref, signal, question).catch(() => {
    });
    const waitCtl = this._sendControllers.get(sid) ?? new AbortController();
    try {
      await this.waitSessionParsed(sid, waitCtl, refsAtSend);
    } catch (waitError) {
      this.report("warn", "send-wait-fail", { sessionId: sid, error: messageOf(waitError).slice(0, 200) });
      this._sendSignal.delete(sid);
      this._sendControllers.delete(sid);
      for (const r of this.records.values()) {
        if (r.sessionId === sid) {
          r.awaitingSend = false;
          r._waitNotified = false;
        }
      }
      this.changed();
      throw waitError;
    }
    const fresh = this.records.get(ref);
    const json = fresh === void 0 ? null : fresh._result ?? null;
    this.report("info", "send-wait-done", { sessionId: sid, ref, status: fresh ? fresh.status : "gone", refsAtSend: refsAtSend.length });
    if (fresh === void 0) {
      if (record.awaitingSend) {
        record.awaitingSend = false;
        this.changed();
      }
      this.releaseSendIntent(sid, signal, waitCtl);
      return "";
    }
    if (record.awaitingSend) {
      record.awaitingSend = false;
      this.changed();
    }
    this.releaseSendIntent(sid, signal, waitCtl);
    if (json !== null && json.ok === true) {
      const p = typeof json.parsedPath === "string" && json.parsedPath !== "" ? json.parsedPath : record.path;
      if (json.kind === "other") {
        const marker = markerText(p, { ok: MARKER_STATUS_UNREADABLE, note: json.note || "" }) + "\n";
        this.report("info", "send-marker", { ref, ok: "unreadable", path: record.path });
        return marker;
      }
      this.report("info", "send-marker", { ref, ok: "ok", path: record.path });
      return markerText(p, { ok: MARKER_STATUS_OK, source: record.path }) + "\n";
    }
    this.report("info", "send-marker", { ref, ok: "failed", error: (record.error || "").slice(0, 120) });
    return markerText(record.path, { ok: MARKER_STATUS_FAILED, note: record.error || "" }) + "\n";
  }
  /** 释放本次发送意图（仅当仍归本提交所有；多 chip 并行提交共享同一 intent，先到先清）。 */
  releaseSendIntent(sid, signal, waitCtl) {
    if (this._sendSignal.get(sid) === signal) this._sendSignal.delete(sid);
    if (this._sendControllers.get(sid) === waitCtl) this._sendControllers.delete(sid);
  }
  /** 取消进行中的「等待自动发送」意图（等待结束/失败即取消；由 dock「取消发送」、新提交等触发）。 */
  cancelSendIntent(sid) {
    const ctl = this._sendControllers.get(sid);
    if (ctl !== void 0) {
      try {
        ctl.abort();
      } catch {
      }
    }
    this._sendSignal.delete(sid);
    this._sendControllers.delete(sid);
    for (const r of this.records.values()) {
      if (r.sessionId === sid) {
        r.awaitingSend = false;
        r._waitNotified = false;
      }
    }
    this.report("info", "send-cancelled", { sessionId: sid });
    this.changed();
  }
  /** 等待本会话在提交时刻存在的文件全部解析完成（done 或 error 均视为完成）。 */
  waitSessionParsed(sid, controller, refsAtSend) {
    return new Promise((resolveNext, rejectNext) => {
      let settled = false;
      const fail = (message) => {
        if (settled) return;
        settled = true;
        rejectNext(new Error(message));
      };
      const finish = () => {
        if (settled) return;
        settled = true;
        resolveNext();
      };
      const check = () => {
        if (controller.signal.aborted) {
          fail("已取消等待中的自动发送（文件解析期间再次按下回车/发送）");
          return;
        }
        const pending = refsAtSend.filter((ref) => {
          const rec = this.records.get(ref);
          return rec !== void 0 && rec.sessionId === sid && rec.status !== "done" && rec.status !== "error";
        });
        if (pending.length === 0) {
          finish();
          return;
        }
        for (const ref of pending) {
          const rec = this.records.get(ref);
          if (rec !== void 0 && rec._processPromise === void 0) {
            this.startProcess(ref).catch(() => {
            });
          }
        }
      };
      check();
      if (settled) {
        this.report("info", "send-wait-settled", { sessionId: sid, refsAtSend: refsAtSend.length, note: "initial" });
        return;
      }
      this.report("info", "send-wait-start", { sessionId: sid, refsAtSend: refsAtSend.length, pending: refsAtSend.filter((r) => {
        const rec = this.records.get(r);
        return rec !== void 0 && rec.sessionId === sid && rec.status !== "done" && rec.status !== "error";
      }).length });
      const off = this.subscribe(() => {
        check();
        if (settled) {
          off();
          this.report("info", "send-wait-settled", { sessionId: sid, refsAtSend: refsAtSend.length, note: "changed" });
        }
      });
      controller.signal.addEventListener("abort", () => {
        off();
        fail("已取消等待中的自动发送（文件解析期间再次按下回车/发送）");
      }, { once: true });
    });
  }
  /** 移除 chip：删草稿 DETECT 区间 + 清除记录 + 取消解析。 */
  remove(sessionId, occurrence) {
    const input = this.inputFor(sessionId);
    if (input === void 0) return;
    const snapshot = input.state.getSnapshot();
    if (snapshot.phase !== "plain") return;
    const list = detectSpanOfOccurrences(snapshot.occurrences);
    const target = list.find((item) => item.occ && item.occ.occurrenceId === occurrence.occurrenceId && item.occ.ref === occurrence.ref);
    if (target === void 0) return;
    const accepted = input.insertText("", { start: target.start, end: target.end, draftRev: snapshot.draftRev });
    if (!accepted) return;
    const record = this.records.get(occurrence.ref);
    if (record) {
      try {
        record._controller.abort();
      } catch {
      }
      if (typeof record._token === "string" && record._token !== "") {
        fetch("/api/omnifile/cancel", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ token: record._token })
        }).catch(() => {
        });
      }
    }
    this.records.delete(occurrence.ref);
    this.changed();
  }
  async openPath(sessionId, path) {
    try {
      await fetch("/api/omnifile/open", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sessionId, path })
      });
    } catch {
    }
  }
  /** 懒加载解析结果（<uploads>/<源文件名>.md）：按 会话|路径 缓存。 */
  loadParsed(sessionId, file) {
    const path = file && file.path;
    if (typeof path !== "string" || path === "") return Promise.reject(new Error("没有可加载的解析文件"));
    const key = String(sessionId || "") + "|" + path;
    if (this._parsedCache.has(key)) return Promise.resolve(this._parsedCache.get(key));
    const promise = fetch("/api/omnifile/parsed?sessionId=" + encodeURIComponent(String(sessionId || "")) + "&path=" + encodeURIComponent(path)).then((response) => {
      if (!response.ok) throw new Error("加载解析内容失败（HTTP " + response.status + "）");
      return response.text();
    }).then((text) => {
      if (text === "") throw new Error("解析内容为空");
      return text;
    });
    this._parsedCache.set(key, promise);
    promise.catch(() => this._parsedCache.delete(key));
    return promise;
  }
}
function apply(ctx) {
  logger.debug("client apply: install omnifile features");
  const controller = new OmnifileController(ctx);
  ctx.effect(() => installStyles(), "dsh-omnifile: styles");
  installIntake(ctx, controller);
  installChatCard(ctx, controller);
  installSettings(ctx);
}
const inject = ["slots", "sessions", "conversation", "uiConversation", "inputTriggers", "remote"];
exports.OmnifileController = OmnifileController;
exports.SOURCE = SOURCE;
exports.apply = apply;
exports.common = index;
exports.inject = inject;

        return module.exports;
    }
});
