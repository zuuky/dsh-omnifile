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
const SOURCE_REF = SOURCE + "：";
const KIND_IMAGE = "image";
const KIND_DOC = "doc";
const KIND_TEXT = "text";
const KIND_MEDIA = "media";
const KIND_OTHER = "other";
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
  NAMESPACE,
  SOURCE,
  SOURCE_REF,
  messageOf
}, Symbol.toStringTag, { value: "Module" }));
const css = [
  /* ── file-intake：输入区 dock / chip / 上传按钮 / 拖拽遮罩 ── */
  ".omnifile-dock{box-sizing:border-box;width:100%;max-width:var(--dsh-composer-card-max-width,960px);margin:0 auto;display:flex;flex-wrap:wrap;gap:6px;padding:2px 4px;}",
  ".omnifile-chip{box-sizing:border-box;display:inline-flex;align-items:center;gap:6px;max-width:260px;height:30px;padding:0 6px 0 8px;border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.12));border-radius:10px;background:var(--dsw-specific-tip,rgba(128,128,128,.08));font-size:12px;line-height:1;color:var(--dsw-alias-label-primary,#222);}",
  '.omnifile-chip[data-status="error"]{border-color:var(--dsw-alias-state-error-primary,#d03050);}',
  ".omnifile-chip-icon{flex:none;font-size:14px;line-height:1;}",
  ".omnifile-chip-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;flex:auto;}",
  ".omnifile-chip-detail{color:var(--dsw-alias-label-tertiary,#888);flex:none;font-size:11px;}",
  ".omnifile-chip-remove{border:none;background:transparent;color:var(--dsw-alias-label-tertiary,#888);cursor:pointer;font-size:14px;line-height:1;padding:2px;border-radius:4px;flex:none;}",
  ".omnifile-chip-remove:hover{color:var(--dsw-alias-label-primary,#222);background:rgba(0,0,0,.06);}",
  '.omnifile-chip[data-clickable="true"]{cursor:pointer;}',
  '.omnifile-chip[data-clickable="true"]:hover{background:rgba(0,0,0,.08);}',
  ".omnifile-upload-btn{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;flex:none;border:none;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary,#666);cursor:pointer;padding:0;}",
  ".omnifile-upload-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.06));}",
  ".omnifile-upload-btn:disabled{opacity:.5;cursor:default;}",
  ".omnifile-overlay{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;pointer-events:none;background:rgba(20,40,120,.08);backdrop-filter:blur(1px);font-size:15px;color:var(--dsw-alias-label-primary,#222);}",
  ".omnifile-overlay-box{background:var(--dsw-alias-bg-elevation,#fff);border:1px dashed var(--dsw-alias-brand-primary,#4b6bfb);border-radius:14px;padding:18px 28px;box-shadow:0 8px 30px rgba(0,0,0,.15);}",
  /* ── chat-card：聊天文件卡片（一行一个文件，点击本地打开）+ marker 隐藏 ── */
  ".omnifile-chat-group{box-sizing:border-box;display:flex;flex-wrap:wrap;justify-content:flex-end;gap:6px;width:100%;}",
  ".omnifile-chat-files{display:inline-flex;align-items:center;gap:6px;max-width:100%;}",
  ".omnifile-chat-card{box-sizing:border-box;display:inline-flex;align-items:center;gap:6px;max-width:220px;height:30px;padding:0 10px;border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.12));border-radius:10px;background:var(--dsw-specific-tip,rgba(128,128,128,.08));cursor:pointer;color:var(--dsw-alias-label-primary,#222);font-size:12px;text-align:left;}",
  ".omnifile-chat-card:hover{background:rgba(0,0,0,.08);}",
  ".omnifile-chat-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;flex:auto;}",
  ".omnifile-hidden-marker{display:none!important;}",
  ".omnifile-chip-image{padding-left:4px;}",
  ".omnifile-chip-thumb{width:22px;height:22px;object-fit:cover;border-radius:6px;flex:none;display:block;}",
  ".omnifile-chat-image{box-sizing:border-box;display:inline-flex;flex-direction:column;align-items:center;gap:2px;max-width:180px;padding:6px;border:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.12));border-radius:10px;background:var(--dsw-specific-tip,rgba(128,128,128,.08));cursor:pointer;color:var(--dsw-alias-label-primary,#222);font-size:12px;}",
  ".omnifile-chat-image:hover{background:rgba(0,0,0,.08);}",
  ".omnifile-chat-image-thumb{width:120px;height:120px;object-fit:cover;border-radius:8px;display:block;}",
  ".omnifile-chat-image-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:160px;}",
  ".omnifile-lightbox{position:fixed;inset:0;z-index:2147483001;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.55);padding:24px;}",
  ".omnifile-lightbox-inner{display:flex;flex-direction:column;gap:8px;max-width:92vw;max-height:92vh;background:var(--dsw-alias-bg-elevation,#fff);border-radius:12px;padding:12px;box-shadow:0 12px 40px rgba(0,0,0,.3);}",
  ".omnifile-lightbox-head{display:flex;align-items:center;justify-content:space-between;gap:12px;}",
  ".omnifile-lightbox-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;color:var(--dsw-alias-label-primary,#222);}",
  ".omnifile-lightbox-actions{display:flex;align-items:center;gap:8px;flex:none;}",
  ".omnifile-lightbox-openbtn{height:28px;padding:0 10px;border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.16));border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary,#222);font-size:12px;cursor:pointer;}",
  ".omnifile-lightbox-openbtn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.06));}",
  ".omnifile-lightbox-close{width:28px;height:28px;border:none;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary,#666);font-size:16px;line-height:1;cursor:pointer;}",
  ".omnifile-lightbox-close:hover{background:rgba(0,0,0,.06);}",
  ".omnifile-lightbox-body{display:flex;align-items:center;justify-content:center;min-height:0;overflow:auto;}",
  ".omnifile-lightbox-img{max-width:100%;max-height:min(80vh,900px);object-fit:contain;border-radius:8px;display:block;}",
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
  ".omnifile-cfg-empty p{margin:0;font-size:12px;line-height:1.7;color:var(--dsw-alias-label-tertiary,#888);}"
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
function mediaUrl(sessionId, path) {
  return "/api/omnifile/media?sessionId=" + encodeURIComponent(String(sessionId || "")) + "&path=" + encodeURIComponent(String(path));
}
function isImagePath(path) {
  return /\.(png|jpe?g|gif|webp|bmp|svg|avif|tiff?)$/i.test(String(path || ""));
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
  if (occurrences.length === 0) return null;
  const locked = !!(props.input && props.input.phase !== "plain");
  return React__namespace.createElement(
    "div",
    { className: "omnifile-dock", role: "status", "aria-label": "已附加文件" },
    occurrences.map((occurrence) => {
      const record = controller.records.get(occurrence.ref);
      if (record === void 0) return null;
      const preview = record.kind === "image" ? controller.mediaUrlOf(record, props.sessionId) : void 0;
      return React__namespace.createElement(
        "div",
        {
          key: occurrence.occurrenceId,
          className: record.kind === "image" ? "omnifile-chip omnifile-chip-image" : "omnifile-chip",
          "data-status": record.status,
          "data-clickable": locked ? "false" : "true",
          title: (record.error || record.path || "") + LBL_OPEN,
          onClick: (ev) => {
            if (locked) return;
            ev.stopPropagation();
            if (typeof props.openPath === "function" && record.path) props.openPath(record.path);
          }
        },
        preview !== void 0 ? React__namespace.createElement("img", { className: "omnifile-chip-thumb", src: preview, alt: record.name || "", loading: "lazy" }) : React__namespace.createElement("span", { className: "omnifile-chip-icon" }, iconFor(record.kind, record.name)),
        React__namespace.createElement("span", { className: "omnifile-chip-name" }, record.name),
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
    })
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
    const editable = target && (target.tagName === "TEXTAREA" || target.tagName === "INPUT" || target.isContentEditable === true);
    if (!editable) return;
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
function registerFileCodec(ctx, controller) {
  const triggers = ctx.get("inputTriggers");
  if (triggers === void 0 || typeof triggers.registerSource !== "function") {
    logger.debug("inputTriggers 服务不可用，上传文件 chip 无法序列化");
    return;
  }
  ctx.effect(() => {
    return triggers.registerSource({
      trigger: "@",
      name: SOURCE,
      order: -10,
      /* 排在最前：@ 选中文件默认走本插件同一套「chip + 文件引用」流程 */
      candidates: async (session, req) => {
        const fileRefs = ctx.remote && ctx.remote.fileReferences;
        if (fileRefs === void 0 || typeof fileRefs.list !== "function") return [];
        const result = await fileRefs.list(session.sessionId, req.query, req.signal).then((r) => r && r.ok === true && Array.isArray(r.value) ? r.value : [], () => []);
        if (req.signal !== void 0 && req.signal.aborted === true) return [];
        return result.filter((c) => c && c.kind === "file" && typeof c.path === "string").map((c) => {
          const name = basenameOf(c.path) || "文件";
          const slash = String(c.path).lastIndexOf("/");
          const parent = slash < 0 ? "" : String(c.path).slice(0, slash);
          return {
            name,
            ...parent !== "" ? { description: parent } : {},
            icon: isImagePath(c.path) ? "file-image" : "file",
            section: "文件",
            value: JSON.stringify({ kind: "file", path: c.path, name, size: Number(c.size) || 0 })
          };
        });
      },
      onPick: (req) => {
        let parsed;
        try {
          parsed = JSON.parse(String(req.candidate?.value || ""));
        } catch {
          parsed = void 0;
        }
        if (parsed === void 0 || parsed.kind !== "file" || typeof parsed.path !== "string") return void 0;
        const ref = controller.addWorkspaceFile(parsed.path, parsed.name || "文件", parsed.size);
        return { insert: { source: SOURCE, ref, label: (parsed.name || "文件").slice(0, 30), appearance: "file", clipboardText: "[" + SOURCE + ": " + (parsed.name || "") + "]" } };
      },
      codec: {
        clipboardText: (ref) => {
          const record = controller.records.get(ref);
          return record ? "[" + SOURCE + ": " + record.name + "]" : "[" + SOURCE + "]";
        },
        serialize: (ref, _signal) => controller.serialize(ref)
      }
    });
  }, "dsh-omnifile: @ file source");
}
function installIntake(ctx, controller) {
  registerFileCodec(ctx, controller);
  installPasteAndDrag(ctx, controller);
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
const IMG_SRC_RE = new RegExp(escapeRegExp(SOURCE_REF) + "\\s*([^\\r\\n]+)", "g");
const AT_IMG_RE = /@("[^"\n]+"|[^\s"@]+)/g;
function hasFileCard(content) {
  const text = textOf(content);
  if (text.indexOf(SOURCE_REF) >= 0) return true;
  AT_IMG_RE.lastIndex = 0;
  let m;
  while ((m = AT_IMG_RE.exec(text)) !== null) {
    const token = String(m[1] || "");
    const path = token.startsWith('"') && token.endsWith('"') ? token.slice(1, -1) : token;
    if (isImagePath(path)) return true;
  }
  return false;
}
function extractFilesAll(content) {
  const files = [];
  const text = textOf(content);
  const seen = /* @__PURE__ */ new Set();
  IMG_SRC_RE.lastIndex = 0;
  let m;
  while ((m = IMG_SRC_RE.exec(text)) !== null) {
    const path = String(m[1] || "").trim();
    if (path === "" || seen.has(path)) continue;
    seen.add(path);
    files.push({ name: basenameOf(path) || "文件", path, sourcePath: path, image: isImagePath(path) });
  }
  AT_IMG_RE.lastIndex = 0;
  while ((m = AT_IMG_RE.exec(text)) !== null) {
    const token = String(m[1] || "").trim();
    const path = token.startsWith('"') && token.endsWith('"') ? token.slice(1, -1) : token;
    if (path === "" || seen.has(path) || !isImagePath(path)) continue;
    seen.add(path);
    files.push({ name: basenameOf(path) || "文件", path, sourcePath: path, image: true });
  }
  return files;
}
function chatNode(context, anchorSeq, data) {
  return {
    key: context.key,
    kind: "omnifile-files",
    id: context.id,
    target: "chat",
    anchorSeq,
    location: { kind: "unresolved" },
    visibility: "visible",
    data
  };
}
const SURFACE_EVENT_TYPES = /* @__PURE__ */ new Set(["user/message", "assistant/message", "tool/result"]);
function isAppendSurfaceEvent(event) {
  return SURFACE_EVENT_TYPES.has(event.type) && event.surfaceOp === "append";
}
function omnifileChatDefinition() {
  return {
    kind: "omnifile-files",
    target: "chat",
    match: (event) => {
      if (event.type !== "user/message") return null;
      if (!isAppendSurfaceEvent(event)) return null;
      if (!hasFileCard(event.data.content)) return null;
      return { id: String(event.data.id), role: "start" };
    },
    start: (_context, match) => {
      const files = extractFilesAll(match.event.data.content);
      if (files.length === 0) return null;
      return {
        kind: "omnifile-files",
        files,
        messageId: match.event.data.id,
        seq: match.event.seq,
        time: match.event.time
      };
    },
    update: (context) => context.state,
    buildViewNode: (context) => {
      if (context.state === void 0 || context.state === null) return null;
      let anchorBase = context.state.seq;
      const location = context.start && context.start.location || context.matches && context.matches[0] && context.matches[0].location;
      if (location && (location.kind === "turn" || location.kind === "step") && location.turn && typeof location.turn.start?.seq === "number") {
        anchorBase = Math.min(anchorBase, location.turn.start.seq);
      }
      return chatNode(context, anchorBase - 0.5, context.state);
    }
  };
}
function OmnifileImageLightbox(props) {
  const file = props.file;
  const src = mediaUrl(props.sessionId, file.sourcePath || file.path);
  return React__namespace.createElement(
    "div",
    {
      className: "omnifile-lightbox",
      onClick: (e) => {
        if (e.target === e.currentTarget) props.onClose();
      }
    },
    React__namespace.createElement(
      "div",
      { className: "omnifile-lightbox-inner" },
      React__namespace.createElement(
        "div",
        { className: "omnifile-lightbox-head" },
        React__namespace.createElement("span", { className: "omnifile-lightbox-name" }, file.name || ""),
        React__namespace.createElement(
          "div",
          { className: "omnifile-lightbox-actions" },
          React__namespace.createElement("button", { type: "button", className: "omnifile-lightbox-openbtn", title: LBL_OPEN_SOURCE, onClick: () => {
            if (typeof props.openPath === "function") props.openPath(file.sourcePath || file.path);
          } }, "本地打开"),
          React__namespace.createElement("button", { type: "button", className: "omnifile-lightbox-close", "aria-label": "关闭预览", onClick: () => props.onClose() }, "×")
        )
      ),
      React__namespace.createElement(
        "div",
        { className: "omnifile-lightbox-body" },
        React__namespace.createElement("img", { className: "omnifile-lightbox-img", src, alt: file.name })
      )
    )
  );
}
function OmnifileFilesCard(props) {
  const node = props.node;
  const sessionId = props.sessionId;
  const files = (node && node.data && node.data.files || []).filter((f) => f && f.path !== void 0 && f.path !== null && f.path !== "");
  if (files.length === 0) return null;
  const [lightbox, setLightbox] = React__namespace.useState(-1);
  const openPath = (path) => {
    if (typeof props.openPath === "function") props.openPath(path);
  };
  const group = React__namespace.createElement(
    "div",
    { className: "omnifile-chat-group" },
    files.map(
      (file, index2) => React__namespace.createElement(
        "div",
        { key: file.path, className: "omnifile-chat-files" },
        file.image ? React__namespace.createElement(
          "button",
          {
            type: "button",
            className: "omnifile-chat-image",
            title: (file.sourcePath || file.path) + "（点击预览）",
            onClick: () => setLightbox(index2)
          },
          React__namespace.createElement("img", {
            className: "omnifile-chat-image-thumb",
            src: mediaUrl(sessionId, file.sourcePath || file.path),
            alt: file.name,
            loading: "lazy"
          }),
          React__namespace.createElement("span", { className: "omnifile-chat-image-name" }, file.name)
        ) : React__namespace.createElement(
          "button",
          {
            type: "button",
            className: "omnifile-chat-card",
            title: (file.sourcePath || file.path) + "（" + LBL_OPEN_SOURCE + "）",
            onClick: () => openPath(file.sourcePath || file.path)
          },
          React__namespace.createElement("span", { className: "omnifile-chip-icon" }, iconFor("other", file.name)),
          React__namespace.createElement("span", { className: "omnifile-chat-name" }, file.name)
        )
      )
    )
  );
  const preview = lightbox >= 0 && files[lightbox] !== void 0 ? React__namespace.createElement(OmnifileImageLightbox, { file: files[lightbox], sessionId, onClose: () => setLightbox(-1), openPath }) : null;
  return React__namespace.createElement(React__namespace.Fragment, null, group, preview);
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
  const collectRanges = (text) => {
    const ranges = [];
    const srcRe = new RegExp("(\\r?\\n)?" + escapeRegExp(SOURCE_REF) + "\\s*[^\\r\\n]+(\\r?\\n)?", "g");
    let m;
    while ((m = srcRe.exec(text)) !== null) ranges.push({ start: m.index, end: m.index + m[0].length });
    AT_IMG_RE.lastIndex = 0;
    while ((m = AT_IMG_RE.exec(text)) !== null) {
      const token = String(m[1] || "");
      const path = token.startsWith('"') && token.endsWith('"') ? token.slice(1, -1) : token;
      if (isImagePath(path)) ranges.push({ start: m.index, end: m.index + m[0].length });
    }
    return ranges;
  };
  const hideIn = (textNode) => {
    if (textNode.parentNode === null || insideHidden(textNode)) return;
    const text = String(textNode.nodeValue || "");
    if (text.indexOf(SOURCE_REF) < 0 && text.indexOf("@") < 0) return;
    const ranges = collectRanges(text);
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
    if (root === null || root === void 0 || root.nodeType !== 1 || insideHidden(root)) return;
    if (root.textContent === void 0 || root.textContent.indexOf(SOURCE_REF) < 0 && root.textContent.indexOf("@") < 0) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    const hits = [];
    for (let n = walker.nextNode(); n !== null; n = walker.nextNode()) {
      if (n.nodeValue && (n.nodeValue.indexOf(SOURCE_REF) >= 0 || n.nodeValue.indexOf("@") >= 0)) hits.push(n);
    }
    for (const node of hits) hideIn(node);
  };
  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      for (const added of mutation.addedNodes) {
        if (added.nodeType === 3) {
          if (added.nodeValue && (added.nodeValue.indexOf(SOURCE_REF) >= 0 || added.nodeValue.indexOf("@") >= 0)) hideIn(added);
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
        openPath: (path) => controller.openPath(String(sessionId), path)
      })
    }, OmnifileFilesCard);
  });
  const events = ctx && ctx.uiConversation && ctx.uiConversation.events;
  if (events && typeof events.register === "function") {
    try {
      events.register(omnifileChatDefinition());
    } catch (error) {
      logger.warn("uiConversation.events.register 失败：" + String(error?.message || error).slice(0, 200));
    }
  } else {
    logger.warn("uiConversation.events 不可用，文件卡片无法注册");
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
      "maxTokens",
      "maxBatchFiles",
      "maxFileBytes",
      "timeoutMs",
      "logLevel",
      "pdfScan"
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
      const raw = !Number.isFinite(n) ? fallback : n >= 1 ? Math.floor(n) : fallback;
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
      activeRef === "" ? React__namespace.createElement("span", { className: "omnifile-cfg-hint" }, "未选择时默认使用当前会话选中的模型（若其支持图片输入）。") : null,
      catalogError && React__namespace.createElement("div", { className: "omnifile-cfg-error" }, "⚠ " + catalogError),
      catalog !== null && catalog.length === 0 && !catalogError ? React__namespace.createElement(
        "div",
        { className: "omnifile-cfg-empty" },
        React__namespace.createElement("p", null, "暂无可选模型。请先到「设置-模型」配置至少一个支持图片输入的模型，然后点「刷新列表」。")
      ) : null
    ]),
    React__namespace.createElement("hr", { className: "omnifile-cfg-divider" }),
    React__namespace.createElement("div", { className: "omnifile-cfg-grid" }, [
      field("并发数", numberInput("concurrency", 10, 1, 1), "同时识别图片的任务数，超过的自动排队等待，不拒绝（默认 10）"),
      field("最大 token", numberInput("maxTokens", 16384, 1, 128), "单次识图输出最大 token 数（默认 16384）"),
      field("超时 ms", numberInput("timeoutMs", 6e4, 1e3, 1e3), "单次多模态调用超时毫秒数（默认 60000）"),
      field("单文件大小（MB）", React__namespace.createElement("input", {
        className: "omnifile-cfg-input",
        type: "number",
        min: 1,
        step: 1,
        value: value.maxFileBytes === void 0 || value.maxFileBytes === null ? 50 : Math.max(1, Math.floor(Number(value.maxFileBytes) || 50)),
        onChange: (e) => {
          const n = parseFloat(e.target.value);
          update(["maxFileBytes"], Number.isFinite(n) && n >= 1 ? Math.floor(n) : 50);
        }
      }), "单个上传文件大小上限，单位 MB（默认 50MB）"),
      field("单次上传文件数", numberInput("maxBatchFiles", 20, 1, 1), "一次拖拽/粘贴/多选加入的文件总数上限（图片也是文件）")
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
          const forms = ctx.get("configForms");
          if (forms && typeof forms.get === "function") scope = forms.get(NAMESPACE);
          if (scope === void 0 || scope === null) {
            const binder = ctx.get("settingsScope");
            if (binder && typeof binder.bind === "function") scope = binder.bind({ namespace: NAMESPACE });
          }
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
  maxBatchFiles: 20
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
  limits = Object.assign({}, DEFAULT_LIMITS);
  constructor(ctx) {
    this.ctx = ctx;
    this.loadLimits();
  }
  /** 启动时读取宿主生效配置（限额 / 日志级别）。 */
  loadLimits() {
    fetch("/api/omnifile/config").then((res) => res.json()).catch(() => ({})).then((json) => {
      if (json && json.ok === true) {
        const limits = json.limits || {};
        const maxFileBytes = Number(limits.maxFileBytes);
        const maxBatchFiles = Number(limits.maxBatchFiles);
        if (Number.isFinite(maxFileBytes) && maxFileBytes > 0) this.limits.maxFileBytes = maxFileBytes;
        if (Number.isFinite(maxBatchFiles) && maxBatchFiles > 0) this.limits.maxBatchFiles = maxBatchFiles;
      }
      const level = json && json.config && json.config.logLevel;
      if (typeof level === "string" && level !== "") {
        try {
          setLogLevel(level);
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
  getSnapshot() {
    return this.revision;
  }
  changed() {
    this.revision += 1;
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
  /** 聚焦输入框文本域（chip 之后输入从新行开始）。 */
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
      return { ok: true, path: json.path, kind: json.kind, size: json.size, dataUrl };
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
  /** 返回 { ref, message }：失败时 ref 为 null，message 为真实原因（不再吞成笼统提示）。 */
  async addNonImage(sessionId, input, file) {
    const saved = await this.saveOne(sessionId, file);
    if (!saved.ok) {
      const message = saved.error || "文件未添加";
      try {
        input.notify("error", message);
      } catch {
      }
      return { ref: null, message };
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
      dataUrl: saved.dataUrl
    };
    this.records.set(ref, record);
    const span = this.frontInsertSpan(input);
    const accepted = input.insertReference({
      source: SOURCE,
      ref,
      label: chipLabel(file.name),
      appearance: "file",
      clipboardText: "文件: " + file.name
    }, { start: span.start, end: span.start, draftRev: span.draftRev });
    if (!accepted) {
      this.records.delete(ref);
      return { ref: null, message: "「" + file.name + "」未能加入输入区（输入状态已变化，请重试）" };
    }
    this.changed();
    return { ref };
  }
  /** 记录一个已在会话工作区的文件（@ 菜单选择，无需再上传）；返回引用 ref。 */
  addWorkspaceFile(path, name, size) {
    const ref = id();
    const record = {
      ref,
      sessionId: "",
      name: name || (String(path || "").split(/[\\/]/).pop() || "文件"),
      path,
      kind: isImagePath(path) ? "image" : String(path || "").toLowerCase().split(".").pop() === "md" ? "text" : "doc",
      size: Number(size) || 0,
      status: "ready"
    };
    this.records.set(ref, record);
    this.changed();
    return ref;
  }
  /** 图片预览 URL（chip 缩略图）；@ 选择的工作区图片无 dataUrl，按宿主会话 cwd 读取。 */
  mediaUrlOf(record, sessionId) {
    if (record.kind !== "image") return void 0;
    if (record.dataUrl !== void 0 && record.dataUrl !== "") return record.dataUrl;
    if (typeof record.path === "string" && record.path !== "") {
      return mediaUrl(String(sessionId || record.sessionId || ""), record.path);
    }
    return void 0;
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
    const outcomes = await Promise.all(allowed.map(async (file) => {
      try {
        const result = await this.addNonImage(sessionId, input, file);
        return { ok: result.ref !== null, ref: result.ref, message: result.message };
      } catch (error) {
        return { ok: false, message: "「" + file.name + "」添加失败：" + messageOf(error) };
      }
    }));
    outcomes.forEach((outcome) => {
      if (outcome.ok) {
        if (typeof outcome.ref === "string") refs.push(outcome.ref);
      } else {
        failures.push(outcome.message || "文件未添加");
      }
    });
    if (failures.length > 0) {
      try {
        input.notify("error", failures.join("；"));
      } catch {
      }
    }
    if (refs.length > 0) this.focusComposer();
  }
  /** 发送期序列化 codec：返回「文件：<绝对路径>」引用（模型据此按需解析）。 */
  async serialize(ref) {
    const record = this.records.get(ref);
    if (record === void 0) {
      logger.warn("serialize: 未知引用（records 无此文件）", { ref });
      return "";
    }
    return SOURCE_REF + (record.path || record.name) + "\n";
  }
  /** 移除 chip：删草稿 DETECT 区间 + 清除记录。 */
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
}
function apply(ctx) {
  logger.debug("client apply: install omnifile features");
  const controller = new OmnifileController(ctx);
  ctx.effect(() => installStyles(), "dsh-omnifile: styles");
  installIntake(ctx, controller);
  installChatCard(ctx, controller);
  installSettings(ctx);
}
const inject = ["slots", "sessions", "conversation", "uiConversation", "inputTriggers", "remote", "remote.fileReferences", "configForms"];
exports.OmnifileController = OmnifileController;
exports.SOURCE = SOURCE;
exports.apply = apply;
exports.common = index;
exports.inject = inject;

        return module.exports;
    }
});
