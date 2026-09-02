import z from "@deepseek-ai/schemastery";
import fs from "node:fs/promises";
import { spawn } from "node:child_process";
import path, { extname, join, resolve, sep, basename } from "node:path";
import { formatFromPath } from "@firecrawl/anydoc";
import { defineTool } from "@deepseek-ai/dsh-tools";
import { createHash } from "node:crypto";
import { loadImage, createCanvas } from "@napi-rs/canvas";
import { createUserMessage, BlockAssembler } from "@deepseek-ai/dsh-llm";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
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
const DEFAULT_DESCRIBE_PROMPT = "请按要求描述这张图片。";
const DESCRIBE_SYSTEM = [
  "你是图像识别助手。用户消息包含一张图片，请客观、详尽地描述它的全部内容，供一个无法查看图片的 AI 助手使用。要求：",
  "1. 完整转写图片中出现的所有文字（代码、报错、日志、界面文案等按原样转写，保留换行与缩进）。",
  "2. 描述界面布局、图表结构、颜色和其他显著视觉元素。",
  "3. 只陈述图片中可见的信息，不要推测或评价。",
  "使用与图片中文字相同的语言作答；图片没有文字时使用中文。"
].join("\n");
const MAX_REQUEST_BODY_BYTES = 8 * 1024 * 1024;
const BASE64_INFLATE = 4 / 3;
const MAX_SAVE_FALLBACK_BYTES = 50 * 1024 * 1024;
const NAME_CHAR_LIMIT = 120;
const DESCRIBE_CACHE_LIMIT = 300;
const Config = z.object({
  providerRef: z.string().default("").description("「设置-模型」中选择的多模态模型引用（<设置命名空间>/<提供商>/<模型id>）"),
  describePrompt: z.string().default(DEFAULT_DESCRIBE_PROMPT).description("发送给多模态模型识图时的固定提问"),
  timeoutMs: z.number().default(6e4).description("单次多模态调用的超时（毫秒）"),
  maxFileBytes: z.number().default(50).description("单个上传文件大小上限（MB，默认 50MB，代码按字节转换）"),
  concurrency: z.number().default(10).description("调用多模态模型的并发数（默认 10）"),
  maxTokens: z.number().default(16384).description("多模态模型单次输出最大 token 数（默认 16384）"),
  maxBatchFiles: z.number().default(20).description("单次上传文件总数上限（图片也是文件；默认 20）"),
  logLevel: z.string().default("warn").description("日志级别：debug/info/warn/error（debug 最详细，便于排障）"),
  pdfScan: z.string().default("auto").description("PDF 处理策略：auto=默认智能模式，anydoc 提取不到文本或检测到页面含位图（图文混排/扫描件）时自动逐页渲染识别，纯文字 PDF 保持轻量直取；force=无论是否可提取文字都逐页渲染识别（最完整但成本最高）")
});
const LOG_PREFIX = "[dsh-omnifile]";
const LOG_LEVELS = ["debug", "info", "warn", "error"];
const LEVEL_RANK = { debug: 0, info: 1, warn: 2, error: 3 };
let currentLevel = "warn";
let sink;
function bindLogger(next) {
  sink = next;
}
function unbindLogger() {
  sink = void 0;
}
function normalizeLevel(level) {
  const s = String(level ?? "").toLowerCase().trim();
  return LOG_LEVELS.indexOf(s) >= 0 ? s : "warn";
}
function setLogLevel(level) {
  currentLevel = normalizeLevel(level);
}
function getLogLevel() {
  return currentLevel;
}
function isLevelEnabled(level) {
  return LEVEL_RANK[level] >= LEVEL_RANK[currentLevel];
}
function write(level, args) {
  if (sink !== void 0) {
    try {
      sink[level](...args);
    } catch {
    }
  }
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
function bindHostLogger(ctx) {
  bindLogger(ctx?.logger);
}
function unbindHostLogger() {
  unbindLogger();
}
function syncLogLevel(cfg) {
  const env = process.env.DSH_OMNIFILE_LOG_LEVEL;
  if (typeof env === "string" && env.trim() !== "") {
    setLogLevel(env);
    return;
  }
  if (process.env.DSH_OMNIFILE_DEBUG === "1") {
    setLogLevel("debug");
    return;
  }
  setLogLevel(cfg?.logLevel);
}
const IMAGE_EXTENSIONS = /* @__PURE__ */ new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp", ".svg", ".avif"]);
const TEXT_EXTENSIONS = /* @__PURE__ */ new Set([".json", ".txt", ".md", ".html", ".shtml"]);
const MEDIA_EXTENSIONS = /* @__PURE__ */ new Set([".mp3", ".wav", ".ogg", ".flac", ".m4a", ".aac", ".wma", ".mp4", ".mkv", ".webm", ".mov", ".avi", ".flv", ".wmv", ".m4v", ".mpg", ".mpeg", ".3gp", ".ts"]);
const MIME_BY_EXT = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".bmp": "image/bmp",
  ".svg": "image/svg+xml",
  ".avif": "image/avif"
};
const DOC_EXTENSIONS_FALLBACK = /* @__PURE__ */ new Set([".doc", ".docx", ".docm", ".ppt", ".pps", ".pot", ".pptx", ".pptm", ".ppsx", ".ppsm", ".xls", ".xlsx", ".xlsm", ".xlsb", ".odt", ".ods", ".odp", ".rtf", ".epub", ".csv", ".pdf"]);
function fileKind(name2) {
  const ext = extname(name2).toLowerCase();
  if (IMAGE_EXTENSIONS.has(ext)) return KIND_IMAGE;
  if (typeof formatFromPath === "function") {
    try {
      if (formatFromPath(name2) !== null) return KIND_DOC;
    } catch {
    }
  }
  if (DOC_EXTENSIONS_FALLBACK.has(ext)) return KIND_DOC;
  if (TEXT_EXTENSIONS.has(ext)) return KIND_TEXT;
  if (MEDIA_EXTENSIONS.has(ext)) return KIND_MEDIA;
  return KIND_OTHER;
}
function mimeFor(path2) {
  const ext = extname(path2).toLowerCase();
  return MIME_BY_EXT[ext] ?? "application/octet-stream";
}
function readBody(req, maxBytes) {
  return new Promise((resolveBody, reject) => {
    const chunks = [];
    let total = 0;
    let aborted = false;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        aborted = true;
        req.destroy();
        reject(new Error("request body too large"));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (aborted) return;
      try {
        resolveBody(Buffer.concat(chunks));
      } catch (error) {
        reject(error);
      }
    });
    req.on("error", reject);
  });
}
function writeJson(res, status, body) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}
async function readJsonBody(req, maxBytes = MAX_REQUEST_BODY_BYTES) {
  const buf = await readBody(req, maxBytes);
  try {
    return buf.length === 0 ? {} : JSON.parse(buf.toString("utf8"));
  } catch {
    throw new Error("请求体不是有效 JSON");
  }
}
const ERR_NO_CWD = "当前会话没有工作目录";
function uploadsDir(cwd) {
  return join(resolve(cwd), "uploads");
}
function uploadsImagesDir(cwd) {
  return join(resolve(cwd), "uploads", "images");
}
async function sessionCwd(ctx, sessionId) {
  const session = typeof sessionId === "string" && sessionId !== "" ? ctx.sessions.get(sessionId) : void 0;
  const cwd = session?.header?.cwd;
  if (typeof cwd !== "string" || cwd === "") throw new Error(ERR_NO_CWD);
  return cwd;
}
function assertWorkspacePath(cwd, rawPath) {
  if (typeof rawPath !== "string" || rawPath === "") throw new Error("缺少文件路径");
  const target = resolve(rawPath);
  const root = resolve(cwd) + sep;
  if (target !== resolve(cwd) && !target.startsWith(root)) throw new Error("路径不在会话工作区内");
  return target;
}
function workspaceResolve(cwd, rawPath) {
  if (typeof rawPath !== "string" || rawPath === "") throw new Error("缺少文件路径");
  return assertWorkspacePath(cwd, resolve(cwd, rawPath));
}
function sanitizeName(name2) {
  const base = String(name2 || "").split(/[\\/]/).pop() || "";
  const cleaned = base.replace(/[^\w\u4e00-\u9fa5.\- ]/gu, "_").replace(/\s+/g, " ").trim().replace(/[. ]+$/, "");
  if (cleaned === "" || cleaned === "." || cleaned === "..") return "file";
  return cleaned.slice(0, NAME_CHAR_LIMIT);
}
function resolveToolPath(cwd, rawPath) {
  let raw = String(rawPath ?? "").trim();
  if (raw === "") throw new Error("缺少文件路径 path");
  if (raw.startsWith(SOURCE_REF)) raw = raw.slice(SOURCE_REF.length).trim();
  if (raw.startsWith("@")) {
    raw = raw.slice(1).trim();
    if (raw.length >= 2 && raw.startsWith('"') && raw.endsWith('"')) raw = raw.slice(1, -1);
  }
  raw = raw.replace(/[\\/]+$/, "");
  return workspaceResolve(cwd, raw);
}
const VISION_HINT_RE = /(^|[-_.\s])(vision|vl|visual|omni|image|img|vlm|multimodal)([-_.\s]|$)/i;
function catalogByNs(ctx) {
  const llm = ctx.get("llm");
  const map = /* @__PURE__ */ new Map();
  if (llm === void 0 || typeof llm.listConfigurableProviders !== "function") return map;
  let directory;
  try {
    directory = llm.listConfigurableProviders();
  } catch {
    return map;
  }
  for (const entry of Array.isArray(directory) ? directory : []) {
    if (entry === null || typeof entry !== "object") continue;
    const ns = String(entry.settingsNs ?? "");
    const provider = String(entry.provider ?? "");
    const settingsPath = Array.isArray(entry.settingsPath) ? entry.settingsPath.map(String) : [];
    if (ns === "" || provider === "") continue;
    map.set(ns, { provider, settingsNs: ns, settingsPath, route: settingsPath[1] ?? provider });
  }
  return map;
}
function looksVision(modelId, modelName) {
  return VISION_HINT_RE.test(String(modelName ?? "") + " " + String(modelId ?? ""));
}
async function enumerateModels(ctx) {
  const llm = ctx.get("llm");
  const providers = [];
  const seen = /* @__PURE__ */ new Set();
  if (llm === void 0) return providers;
  if (typeof llm.listProviders !== "function" || typeof llm.listModels !== "function") return providers;
  const nsCatalog = catalogByNs(ctx);
  let liveProviders = [];
  try {
    liveProviders = await llm.listProviders();
  } catch {
    liveProviders = [];
  }
  for (const providerInfo of liveProviders) {
    const providerId = String(providerInfo?.id ?? "");
    if (providerId === "") continue;
    if (providerId.startsWith("omnifile-")) continue;
    let models = [];
    try {
      models = await llm.listModels(providerId);
    } catch {
      continue;
    }
    for (const model of Array.isArray(models) ? models : []) {
      if (model === null || typeof model !== "object") continue;
      const modelId = String(model.id ?? "");
      if (modelId === "") continue;
      const modalities = Array.isArray(model.inputModalities) ? model.inputModalities.map(String) : [];
      const image = modalities.includes("image") || looksVision(modelId, String(model.name ?? ""));
      let entry;
      for (const e of nsCatalog.values()) {
        if (e.provider === providerId || e.route === providerId) {
          entry = e;
          break;
        }
      }
      const settingsNs = entry?.settingsNs ?? "";
      const route = entry?.route ?? providerId;
      const ref = settingsNs !== "" ? settingsNs + "/" + route + "/" + modelId : providerId + "/" + modelId;
      const dedupe = ref;
      if (seen.has(dedupe)) continue;
      seen.add(dedupe);
      providers.push({
        ref,
        provider: route,
        providerDisplay: String(providerInfo?.name ?? providerId),
        settingsNs,
        modelId,
        modelName: typeof model.name === "string" && model.name !== "" ? model.name : modelId,
        image,
        modalities: image ? ["text", "image"] : modalities,
        source: "adapter"
      });
    }
  }
  providers.sort((a, b) => String(a.providerDisplay ?? "").localeCompare(String(b.providerDisplay ?? "")) || String(a.modelId ?? "").localeCompare(String(b.modelId ?? "")));
  if (providers.length === 0) logger.debug("enumerateModels empty");
  return providers;
}
function openLocally(path2) {
  let child;
  try {
    if (process.platform === "win32") {
      child = spawn("cmd", ["/c", "start", "", path2], { detached: true, stdio: "ignore" });
    } else if (process.platform === "darwin") {
      child = spawn("open", [path2], { detached: true, stdio: "ignore" });
    } else {
      child = spawn("xdg-open", [path2], { detached: true, stdio: "ignore" });
    }
  } catch (error) {
    return Promise.resolve({ ok: false, error: messageOf(error) });
  }
  child?.unref?.();
  return Promise.resolve({ ok: true });
}
function maxFileBytesOf(cfg) {
  const bytes = Math.max(1, Number(cfg.maxFileBytes) || Math.round(MAX_SAVE_FALLBACK_BYTES / (1024 * 1024)));
  return Math.round(bytes * 1024 * 1024);
}
function registerRoutes(ctx, getConfig) {
  const webServer = ctx.get("webServer");
  if (webServer === void 0) return;
  ctx.effect(() => webServer.register({
    kind: "exact",
    path: "/api/omnifile/save",
    handler: async (req, res) => {
      try {
        const cfg = getConfig();
        const maxFileBytes = maxFileBytesOf(cfg);
        const maxBodyBytes = Math.ceil(maxFileBytes * BASE64_INFLATE) + 1024 * 1024;
        const body = await readJsonBody(req, maxBodyBytes);
        const sessionId = typeof body.sessionId === "string" ? body.sessionId : "";
        const name2 = typeof body.name === "string" ? body.name : "";
        const base64 = typeof body.base64 === "string" ? body.base64 : "";
        if (sessionId === "" || name2 === "" || base64 === "") {
          return writeJson(res, 400, { ok: false, error: "参数不完整（sessionId/name/base64）" });
        }
        let bytes;
        try {
          bytes = Buffer.from(base64, "base64");
        } catch {
          return writeJson(res, 400, { ok: false, error: "文件内容无效" });
        }
        if (bytes.length > maxFileBytes) {
          return writeJson(res, 400, { ok: false, error: "文件超过大小上限 " + Math.round(maxFileBytes / 1024 / 1024) + "MB" });
        }
        const cwd = await sessionCwd(ctx, sessionId);
        const fileName = Date.now() + "-" + sanitizeName(name2);
        const dir = uploadsDir(cwd);
        await fs.mkdir(dir, { recursive: true });
        const path2 = join(dir, fileName);
        await fs.writeFile(path2, bytes);
        logger.info("save ok", { name: name2, kind: fileKind(name2), path: path2, size: bytes.length });
        return writeJson(res, 200, { ok: true, path: path2, name: fileName, mime: mimeFor(name2), size: bytes.length, kind: fileKind(name2) });
      } catch (error) {
        logger.error("save failed", { error: messageOf(error) });
        return writeJson(res, 500, { ok: false, error: "保存失败：" + messageOf(error) });
      }
    }
  }), "dsh-omnifile.save");
  ctx.effect(() => webServer.register({
    kind: "exact",
    path: "/api/omnifile/media",
    handler: async (req, res) => {
      try {
        const url = new URL(String(req?.url ?? "/"), "http://localhost");
        const sessionId = url.searchParams.get("sessionId") || "";
        const cwd = await sessionCwd(ctx, sessionId);
        const target = workspaceResolve(cwd, url.searchParams.get("path"));
        const mime = mimeFor(target);
        const bytes = await fs.readFile(target);
        res.statusCode = 200;
        res.setHeader("content-type", mime);
        res.setHeader("cache-control", "private, max-age=3600");
        return res.end(bytes);
      } catch (error) {
        return writeJson(res, 404, { ok: false, error: "图片读取失败：" + messageOf(error) });
      }
    }
  }), "dsh-omnifile.media");
  ctx.effect(() => webServer.register({
    kind: "exact",
    path: "/api/omnifile/open",
    handler: async (req, res) => {
      try {
        const body = await readJsonBody(req);
        const sessionId = typeof body.sessionId === "string" ? body.sessionId : "";
        const cwd = await sessionCwd(ctx, sessionId);
        const target = workspaceResolve(cwd, body.path);
        const result = await openLocally(target);
        return writeJson(res, result.ok ? 200 : 500, { ok: result.ok, error: result.error });
      } catch (error) {
        return writeJson(res, 500, { ok: false, error: messageOf(error) });
      }
    }
  }), "dsh-omnifile.open");
  ctx.effect(() => webServer.register({
    kind: "exact",
    path: "/api/omnifile/config",
    handler: async (_req, res) => {
      try {
        const cfg = getConfig();
        return writeJson(res, 200, {
          ok: true,
          config: cfg,
          limits: {
            maxFileBytes: maxFileBytesOf(cfg),
            maxBatchFiles: Math.max(1, Number(cfg.maxBatchFiles) || 20)
          }
        });
      } catch (error) {
        logger.error("config query failed: " + messageOf(error));
        return writeJson(res, 500, { ok: false, error: messageOf(error) });
      }
    }
  }), "dsh-omnifile.config");
  ctx.effect(() => webServer.register({
    kind: "exact",
    path: "/api/omnifile/models",
    handler: async (_req, res) => {
      try {
        const providers = (await enumerateModels(ctx)).filter((p) => p.image === true);
        return writeJson(res, 200, { ok: true, providers });
      } catch (error) {
        return writeJson(res, 500, { ok: false, error: messageOf(error) });
      }
    }
  }), "dsh-omnifile.models");
}
function createLimiter(limit) {
  const max = Math.max(1, Math.floor(Number(limit) || 1));
  let active = 0;
  const waiting = [];
  const acquire = () => new Promise((resolveAcquire) => {
    if (active < max) {
      active += 1;
      resolveAcquire();
      return;
    }
    waiting.push(resolveAcquire);
  });
  const release = () => {
    const next = waiting.shift();
    if (next !== void 0) {
      next();
      return;
    }
    active -= 1;
  };
  return async (task) => {
    await acquire();
    try {
      return await task();
    } finally {
      release();
    }
  };
}
const imageHashCache = /* @__PURE__ */ new Map();
const describeCache = /* @__PURE__ */ new Map();
async function imageHash(imagePath) {
  const stat = await fs.stat(imagePath).catch(() => void 0);
  if (stat === void 0) return null;
  const cached = imageHashCache.get(imagePath);
  if (cached !== void 0 && cached.size === stat.size && cached.mtimeMs === stat.mtimeMs) return cached.hash;
  const data = await fs.readFile(imagePath);
  const hash = createHash("sha256").update(data).digest("hex");
  imageHashCache.set(imagePath, { size: stat.size, mtimeMs: stat.mtimeMs, hash });
  if (imageHashCache.size > DESCRIBE_CACHE_LIMIT * 2) {
    for (const key of imageHashCache.keys()) {
      imageHashCache.delete(key);
      if (imageHashCache.size <= DESCRIBE_CACHE_LIMIT) break;
    }
  }
  return hash;
}
function describeCacheGet(key) {
  const entry = describeCache.get(key);
  if (entry === void 0) return void 0;
  describeCache.delete(key);
  describeCache.set(key, entry);
  return entry.value;
}
function describeCacheSet(key, value) {
  describeCache.delete(key);
  describeCache.set(key, { value });
  if (describeCache.size > DESCRIBE_CACHE_LIMIT) {
    const oldest = describeCache.keys().next().value;
    if (oldest !== void 0) describeCache.delete(oldest);
  }
}
let gate;
let gateLimit = 0;
function describeGate(cfg, task) {
  const limit = Math.max(1, Math.floor(Number(cfg.concurrency) || 10));
  if (gate === void 0 || gateLimit !== limit) {
    gate = createLimiter(limit);
    gateLimit = limit;
  }
  return gate(task);
}
function parseProviderRef(providerRef) {
  if (typeof providerRef !== "string" || providerRef === "") return null;
  const parts = providerRef.split("/");
  if (parts.length < 3) return null;
  return { provider: parts[1], model: parts.slice(2).join("/") };
}
function resolveProviderName(_ctx, providerRef) {
  const parsed = parseProviderRef(providerRef);
  return parsed === null ? null : parsed.provider;
}
function currentModelOf(ctx, agent) {
  if (agent === void 0) return void 0;
  try {
    const agents = ctx.get("agents");
    const current = agents && typeof agents.selectionFor === "function" ? agents.selectionFor(agent).current : void 0;
    if (current && typeof current.provider === "string" && current.provider !== "" && typeof current.model === "string" && current.model !== "") {
      return { provider: current.provider, model: current.model };
    }
  } catch {
  }
  return void 0;
}
async function resolveProvider(ctx, cfg, agent) {
  const ref = String(cfg.providerRef || "");
  if (ref !== "") {
    const parsed = parseProviderRef(ref);
    if (parsed === null) {
      throw new Error('多模态模型配置无效：providerRef="' + ref + '" 格式应为 <设置命名空间>/<提供商>/<模型id>');
    }
    return { provider: resolveProviderName(ctx, ref) ?? parsed.provider, model: parsed.model };
  }
  const current = currentModelOf(ctx, agent);
  if (current !== void 0) return current;
  throw new Error("未配置多模态模型：请在 设置 → DshOmniFile → 多模态模型 中选择一个多模态模型（未配置时默认使用当前会话模型）");
}
async function modelSupportsImage(ctx, provider, model) {
  const llm = ctx.get("llm");
  if (llm === void 0 || typeof llm.resolveModelInfo !== "function") return void 0;
  try {
    const info = await llm.resolveModelInfo(provider, model);
    return Array.isArray(info?.inputModalities) && info.inputModalities.length > 0 ? info.inputModalities.includes("image") : void 0;
  } catch {
    return void 0;
  }
}
async function assertModelSupportsImage(ctx, provider, model) {
  const image = await modelSupportsImage(ctx, provider, model);
  if (image === false) {
    throw new Error("当前配置的模型不支持图片输入（" + provider + "/" + model + "），dshomnifile 将不对图片进行识别。请在 设置 → DshOmniFile → 多模态模型 中改选一个支持图片的多模态模型，或切换当前会话模型后重试。");
  }
}
function effectivePrompt(cfg, prompt) {
  return typeof prompt === "string" && prompt !== "" ? prompt : cfg.describePrompt || DEFAULT_DESCRIBE_PROMPT;
}
const ADMITTED_IMAGE_TYPES = /* @__PURE__ */ new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
async function prepareImageBytes(imagePath) {
  const originalMime = mimeFor(imagePath);
  const raw = await fs.readFile(imagePath);
  if (ADMITTED_IMAGE_TYPES.has(originalMime)) return { data: raw, mediaType: originalMime, originalMime };
  try {
    const img = await loadImage(raw);
    if (!(img.width > 0) || !(img.height > 0)) throw new Error("解码尺寸无效");
    const canvas = createCanvas(img.width, img.height);
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0);
    return { data: canvas.toBuffer("image/png"), mediaType: "image/png", originalMime };
  } catch (error) {
    throw new Error("该图片格式（" + (originalMime || "未知") + "）无法转码为可识别格式" + (error instanceof Error ? "：" + error.message.slice(0, 200) : ""));
  }
}
async function describeViaDirectHttp(ctx, cfg, imagePath, prompt, signal) {
  const ref = String(cfg.providerRef || "");
  const parsed = parseProviderRef(ref);
  if (parsed === null) throw new Error("providerRef 无效，无法直连兜底（当前使用会话默认模型时直连不可用）：" + ref);
  const ns = String(ref.split("/")[0] || "");
  const providerRoute = resolveProviderName(ctx, ref) ?? parsed.provider;
  let profile = void 0;
  try {
    const settingsValue = ctx.settings && typeof ctx.settings.get === "function" ? ctx.settings.get(ns) : void 0;
    profile = settingsValue && settingsValue.providers ? settingsValue.providers[providerRoute] : void 0;
  } catch {
    profile = void 0;
  }
  if (profile === void 0 || typeof profile.baseURL !== "string" || profile.baseURL === "") {
    throw new Error('直连配置缺失：settings 命名空间 "' + ns + '" 的 providers.' + providerRoute + " 没有 baseURL");
  }
  const apiKeyEnv = typeof profile.apiKeyEnv === "string" ? profile.apiKeyEnv : "";
  let apiKey = "";
  if (apiKeyEnv !== "") {
    try {
      const credentials = ctx.get && typeof ctx.get === "function" ? ctx.get("credentials") : void 0;
      const resolved = credentials && typeof credentials.resolve === "function" ? await credentials.resolve(apiKeyEnv) : void 0;
      apiKey = String(resolved && resolved.value || "");
    } catch {
      apiKey = "";
    }
    if (apiKey === "") {
      try {
        apiKey = String(process.env[apiKeyEnv] || "");
      } catch {
        apiKey = "";
      }
    }
  }
  const baseUrl = String(profile.baseURL).replace(/\/+$/, "");
  const endpoint = baseUrl + "/chat/completions";
  const prepared = await prepareImageBytes(imagePath);
  const finalPrompt = effectivePrompt(cfg, prompt);
  const body = {
    model: parsed.model,
    messages: [
      { role: "system", content: DESCRIBE_SYSTEM },
      {
        role: "user",
        content: [
          { type: "image_url", image_url: { url: "data:" + prepared.mediaType + ";base64," + prepared.data.toString("base64") } },
          { type: "text", text: finalPrompt }
        ]
      }
    ],
    stream: false,
    max_tokens: cfg.maxTokens >= 1 ? cfg.maxTokens : 16384
  };
  const thinkingFormat = String(profile?.compat?.thinkingFormat ?? "");
  if (/chat-template|deepseek|qwen|string-thinking|openrouter|together|baseten|zai/.test(thinkingFormat) && thinkingFormat !== "openai") {
    body.chat_template_kwargs = { thinking: false };
  }
  if (signal !== void 0 && signal.aborted) throw new Error("解析已取消");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), cfg.timeoutMs || 6e4);
  if (signal !== void 0 && typeof signal.addEventListener === "function") {
    signal.addEventListener("abort", () => controller.abort(), { once: true });
  }
  try {
    logger.debug("describeImage direct", { endpoint, model: parsed.model, hasKey: apiKey !== "", promptLen: finalPrompt.length });
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...apiKey !== "" ? { authorization: "Bearer " + apiKey } : {}
      },
      body: JSON.stringify(body),
      signal: controller.signal
    });
    if (!response.ok) {
      const detail = (await response.text().catch(() => "")).slice(0, 400);
      throw new Error("直连请求失败 HTTP " + response.status + "（endpoint=" + endpoint + "，model=" + parsed.model + "）" + (detail !== "" ? "：" + detail : ""));
    }
    const json = await response.json().catch(() => null);
    const contentValue = json && json.choices && json.choices[0] && json.choices[0].message ? json.choices[0].message.content : void 0;
    const text = Array.isArray(contentValue) ? contentValue.map((part) => part?.text ?? "").join("") : contentValue;
    const trimmed = String(text ?? "").trim();
    if (trimmed === "") throw new Error("直连请求返回空内容");
    return trimmed;
  } finally {
    clearTimeout(timer);
  }
}
async function describeImage(ctx, cfg, imagePath, prompt, signal, agent) {
  const { provider, model } = await resolveProvider(ctx, cfg, agent);
  await assertModelSupportsImage(ctx, provider, model);
  const attachments = ctx.get("attachments");
  const llm = ctx.get("llm");
  if (attachments === void 0 || typeof attachments.saveImages !== "function") {
    throw new Error("附件服务不可用：无法为多模态模型持久化图片（请确认宿主已挂载 dsh-attachment）");
  }
  if (llm === void 0 || typeof llm.stream !== "function") {
    throw new Error("LLM 服务不可用：无法调用多模态模型");
  }
  signal?.throwIfAborted();
  const prepared = await prepareImageBytes(imagePath);
  const [ref] = await attachments.saveImages([{ data: prepared.data, mediaType: prepared.mediaType }]);
  const finalPrompt = effectivePrompt(cfg, prompt);
  const userMessage = createUserMessage({
    source: { kind: "plugin", plugin: "dsh-omnifile" },
    content: [
      { type: "text", text: DESCRIBE_SYSTEM + "\n\n" + finalPrompt },
      { type: "image", attachment: ref }
    ]
  });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), cfg.timeoutMs || 6e4);
  if (signal !== void 0 && typeof signal.addEventListener === "function") {
    signal.addEventListener("abort", () => controller.abort(), { once: true });
  }
  const runStream = async (effort) => {
    const opts = {
      provider,
      model,
      messages: [userMessage],
      maxTokens: cfg.maxTokens >= 1 ? cfg.maxTokens : 16384,
      signal: controller.signal
    };
    if (effort !== void 0) opts.reasoningEffort = effort;
    const box = new BlockAssembler();
    for await (const chunk of llm.stream(opts)) box.push(chunk);
    return box;
  };
  const assembler = await (async () => {
    try {
      const box = await runStream("off");
      return box;
    } catch (error) {
      const msg = messageOf(error);
      if (/reasoning effort|UNSUPPORTED_REASONING_EFFORT|does not support/i.test(msg)) {
        logger.warn(
          "vision 模型不支持 reasoningEffort=off，已回退到默认（可能带思考）",
          { provider, model, error: msg.slice(0, 200) }
        );
        return await runStream(void 0);
      }
      throw error;
    }
  })();
  try {
    logger.debug("describeImage stream", { image: imagePath, provider, model, promptLen: finalPrompt.length, thinking: false });
    const blocks = assembler.blocks();
    const text = blocks.filter((b) => b.type === "text").map((b) => String(b.text ?? "")).join("\n").trim();
    if (text !== "") {
      logger.debug("describeImage ok", { image: imagePath, len: text.length });
      return text;
    }
    const finish = assembler.finish;
    const failureText = finish?.failure instanceof Error ? finish.failure.message : JSON.stringify(finish?.failure ?? null).slice(0, 500);
    const usage = assembler.usage;
    const detail = { provider, model, finishKind: finish?.kind };
    if (usage !== void 0) detail.usage = usage;
    if (typeof failureText === "string" && failureText !== "") detail.failure = failureText;
    logger.warn("describeImage empty, trying direct fallback", { image: imagePath, ...detail });
    const reasoning = blocks.filter((b) => b.type === "reasoning").map((b) => String(b.text ?? "")).join("\n").trim();
    if (reasoning !== "") {
      logger.warn("describeImage reasoning-only fallback", { image: imagePath, len: reasoning.length });
      return reasoning;
    }
    let primaryError;
    if (finish?.kind === "error") primaryError = "官方链路失败：" + (failureText || "未知 adapter 错误");
    else if (finish?.kind === "aborted") primaryError = "官方链路中止" + (signal?.aborted ? "（请求被取消）" : "（等待超时）");
    else if (finish?.kind === "max-tokens") primaryError = "官方链路输出超过 maxTokens（仅思考、无描述文本）";
    else primaryError = "官方链路返回空（finish=" + String(finish?.kind ?? "stop") + "，provider=" + provider + "/" + model + "）";
    try {
      const direct = await describeViaDirectHttp(ctx, cfg, imagePath, prompt, signal);
      logger.warn("describeImage direct fallback ok", { image: imagePath, len: direct.length });
      return direct;
    } catch (directError) {
      throw new Error("多模态识别失败：" + primaryError + "；直连兜底也失败：" + messageOf(directError).slice(0, 400));
    }
  } finally {
    clearTimeout(timer);
  }
}
async function describeImageCached(ctx, cfg, imagePath, prompt, signal, agent) {
  const finalPrompt = effectivePrompt(cfg, prompt);
  const { provider, model } = await resolveProvider(ctx, cfg, agent);
  const hash = await imageHash(imagePath);
  const key = hash === null ? imagePath : hash + "|" + finalPrompt + "|" + provider + "|" + model;
  const cached = describeCacheGet(key);
  if (cached !== void 0) {
    logger.debug("describe cache HIT", { image: imagePath, hash: hash ? hash.slice(0, 8) : null });
    return cached;
  }
  logger.debug("describe cache MISS -> describe", { image: imagePath, hash: hash ? hash.slice(0, 8) : null, provider, model });
  const text = await describeGate(cfg, () => {
    if (signal !== void 0 && signal.aborted === true) throw new Error("识别已取消");
    return describeImage(ctx, cfg, imagePath, finalPrompt, signal, agent);
  });
  describeCacheSet(key, text);
  logger.debug("describe cached", { image: imagePath, len: text.length });
  return text;
}
function countReplacement(text) {
  return (text.match(/\uFFFD/g) || []).length;
}
function decodeWith(label, bytes) {
  try {
    return new TextDecoder(label).decode(bytes);
  } catch {
    return null;
  }
}
function utf32Decode(bytes, be) {
  let out = "";
  for (let i = 0; i + 3 < bytes.length; i += 4) {
    const cp = be ? (bytes[i] << 24 | bytes[i + 1] << 16 | bytes[i + 2] << 8 | bytes[i + 3]) >>> 0 : (bytes[i + 3] << 24 | bytes[i + 2] << 16 | bytes[i + 1] << 8 | bytes[i]) >>> 0;
    if (cp > 1114111 || cp >= 55296 && cp <= 57343) {
      out += "�";
    } else if (cp <= 65535) {
      out += String.fromCharCode(cp);
    } else {
      const v = cp - 65536;
      out += String.fromCharCode(55296 + (v >> 10), 56320 + (v & 1023));
    }
  }
  return out;
}
function tryUtf16NoBom(bytes) {
  const len = bytes.length;
  if (len < 4 || len % 2 !== 0) return null;
  const sample = Math.min(len, 16384);
  let asciiPairs = 0;
  let evenNull = 0;
  let oddNull = 0;
  const isAsciiChar = (b) => b >= 32 && b <= 126 || b === 9 || b === 10 || b === 13;
  for (let i = 0; i + 1 < sample; i += 2) {
    const a = bytes[i];
    const b = bytes[i + 1];
    const aAscii = isAsciiChar(a);
    const bAscii = isAsciiChar(b);
    if (!aAscii && !bAscii) continue;
    asciiPairs += 1;
    if (b === 0 && aAscii) evenNull += 1;
    if (a === 0 && bAscii) oddNull += 1;
  }
  if (asciiPairs < 8) return null;
  if (evenNull / asciiPairs >= 0.8) {
    const le = decodeWith("utf-16le", bytes);
    if (le !== null) return le;
  }
  if (oddNull / asciiPairs >= 0.8) {
    const be = decodeWith("utf-16be", bytes);
    if (be !== null) return be;
  }
  return null;
}
function decodeText(bytes) {
  if (bytes.length === 0) return "";
  if (bytes.length >= 3 && bytes[0] === 239 && bytes[1] === 187 && bytes[2] === 191) {
    return Buffer.from(bytes.subarray(3)).toString("utf8");
  }
  if (bytes.length >= 4 && bytes[0] === 255 && bytes[1] === 254 && bytes[2] === 0 && bytes[3] === 0) {
    return utf32Decode(bytes.subarray(4), false);
  }
  if (bytes.length >= 4 && bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 254 && bytes[3] === 255) {
    return utf32Decode(bytes.subarray(4), true);
  }
  if (bytes.length >= 2 && bytes[0] === 255 && bytes[1] === 254) {
    const s = decodeWith("utf-16le", bytes.subarray(2));
    if (s !== null) return s;
  }
  if (bytes.length >= 2 && bytes[0] === 254 && bytes[1] === 255) {
    const s = decodeWith("utf-16be", bytes.subarray(2));
    if (s !== null) return s;
  }
  const noBom16 = tryUtf16NoBom(bytes);
  if (noBom16 !== null) return noBom16;
  const utf8 = Buffer.from(bytes).toString("utf8");
  const badCount = countReplacement(utf8);
  if (badCount === 0) return utf8;
  try {
    const gbk = new TextDecoder("gb18030").decode(bytes);
    if (countReplacement(gbk) < badCount) return gbk;
  } catch {
  }
  return utf8;
}
function htmlToText(raw) {
  return String(raw || "").replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<!--[\s\S]*?-->/g, " ").replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|h[1-6]|li|tr|table|section|article)>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/gi, " ").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&amp;/gi, "&").replace(/&quot;/gi, '"').replace(/&#39;/gi, "'").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
function isBinaryish(bytes, decoded) {
  if (bytes.length === 0) return false;
  if (typeof decoded === "string" && decoded !== "") {
    const sample = decoded.slice(0, 8192);
    let control = 0;
    for (const ch of sample) {
      const code = ch.codePointAt(0) ?? 0;
      if (code === 0) control += 1;
      else if (code < 9) control += 1;
      else if (code > 13 && code < 32) control += 1;
      else if (code >= 127 && code < 160) control += 1;
    }
    if (sample.length > 0 && control / sample.length > 0.3) return true;
    const bad = (decoded.match(/\uFFFD/g) || []).length;
    if (decoded.length > 0 && bad / decoded.length > 0.1) return true;
    return false;
  }
  const sampleBytes = bytes.subarray(0, Math.min(bytes.length, 8192));
  let nuls = 0;
  for (const byte of sampleBytes) if (byte === 0) nuls += 1;
  return sampleBytes.length > 0 && nuls / sampleBytes.length > 0.3;
}
async function processText(filePath, fileName) {
  const bytes = await fs.readFile(filePath);
  const ext = extname(fileName || filePath).toLowerCase();
  let raw = decodeText(bytes);
  if (isBinaryish(bytes, raw)) {
    throw new Error("该文件不是文本文件（检测到二进制内容）");
  }
  if (ext === ".json") {
    try {
      const parsed = JSON.parse(raw);
      raw = JSON.stringify(parsed, null, 2);
    } catch {
    }
  } else if (ext === ".html" || ext === ".shtml") {
    raw = htmlToText(raw) || raw;
  }
  return { markdown: raw, images: [], truncated: false };
}
const ANYDOC_CLI = "@firecrawl/anydoc@0.1.9";
const EXTRACT_ZIP_CLI = "extract-zip@2.0.1";
function npxArgs(rest) {
  return ["-y", ...rest];
}
function runCli(command, args, opts = {}) {
  const isWin = process.platform === "win32";
  const bin = isWin ? command + ".cmd" : command;
  return new Promise((resolvePromise, rejectPromise) => {
    let child;
    try {
      child = spawn(bin, args, {
        shell: isWin,
        windowsHide: true,
        cwd: opts.cwd,
        stdio: ["ignore", "pipe", "pipe"]
      });
    } catch (error) {
      rejectPromise(error instanceof Error ? error : new Error(String(error)));
      return;
    }
    let stdout = "";
    let stderr = "";
    let codeOf = -1;
    let settled = false;
    let killTimer;
    let onAbort = () => {
    };
    const finish = (error) => {
      if (settled) return;
      settled = true;
      if (killTimer !== void 0) clearTimeout(killTimer);
      if (opts.signal !== void 0) {
        try {
          opts.signal.removeEventListener("abort", onAbort);
        } catch {
        }
      }
      if (error !== void 0) rejectPromise(error);
      else resolvePromise({ code: codeOf, stdout, stderr });
    };
    child.stdout?.on("data", (d) => {
      stdout += String(d);
    });
    child.stderr?.on("data", (d) => {
      stderr += String(d);
    });
    child.on("error", (error) => finish(error));
    child.on("close", (code) => {
      codeOf = code ?? -1;
      finish();
    });
    if (opts.timeoutMs !== void 0 && opts.timeoutMs > 0) {
      killTimer = setTimeout(() => {
        try {
          child.kill();
        } catch {
        }
      }, opts.timeoutMs);
    }
    onAbort = () => {
      try {
        child.kill();
      } catch {
      }
    };
    if (opts.signal !== void 0 && typeof opts.signal.addEventListener === "function") {
      opts.signal.addEventListener("abort", onAbort, { once: true });
    }
  });
}
async function npxRun(rest, opts = {}) {
  const isWin = process.platform === "win32";
  const result = await runCli(isWin ? "npx" : "npx", npxArgs(rest), opts);
  if (result.code !== 0) {
    const detail = (result.stderr || result.stdout || "").trim().slice(0, 400);
    throw new Error((opts.label ?? "npx 命令") + "失败（exit=" + result.code + "）" + (detail !== "" ? "：" + detail : ""));
  }
  return result.stdout;
}
async function anydocToMarkdown(filePath, opts = {}) {
  return npxRun([ANYDOC_CLI, filePath], {
    timeoutMs: opts.timeoutMs,
    signal: opts.signal,
    label: "anydoc 文档解析"
  });
}
async function extractZip(filePath, outDir, opts = {}) {
  await npxRun([EXTRACT_ZIP_CLI, filePath, outDir], {
    timeoutMs: opts.timeoutMs,
    signal: opts.signal,
    label: "解压文档提取图片"
  });
}
const require$1 = createRequire(import.meta.url);
const PDF_RENDER_DEFAULT_SCALE = 2;
const MAX_CANVAS_PIXELS = 64e6;
function pdfjsPackageRoot() {
  const entry = require$1.resolve("pdfjs-dist/legacy/build/pdf.mjs");
  return path.resolve(entry, "../..", "..");
}
function dirUrl(dir) {
  const withSep = dir.endsWith(path.sep) || dir.endsWith("/") ? dir : dir + path.sep;
  return pathToFileURL(withSep).href;
}
let pdfjsPromise;
function loadPdfjs() {
  if (pdfjsPromise === void 0) {
    pdfjsPromise = import(pathToFileURL(require$1.resolve("pdfjs-dist/legacy/build/pdf.mjs")).href);
  }
  return pdfjsPromise;
}
function abortError() {
  const e = new Error("PDF 渲染已取消");
  e.name = "AbortError";
  return e;
}
async function failIfAborted(signal) {
  if (signal !== void 0 && signal.aborted) {
    throw abortError();
  }
}
function withTimeout(promise, timeoutMs) {
  if (timeoutMs <= 0) return promise;
  let timer;
  return new Promise((resolve2, reject) => {
    timer = setTimeout(() => reject(new Error("PDF 渲染超时（" + timeoutMs + "ms）")), timeoutMs);
    promise.then(
      (value) => {
        if (timer !== void 0) clearTimeout(timer);
        resolve2(value);
      },
      (error) => {
        if (timer !== void 0) clearTimeout(timer);
        reject(error);
      }
    );
  });
}
async function renderOnePage(pdfjs, doc, pageNumber, scale, outPath, timeoutMs) {
  const page = await doc.getPage(pageNumber);
  try {
    const viewport = page.getViewport({ scale });
    const width = Math.floor(viewport.width);
    const height = Math.floor(viewport.height);
    if (width <= 0 || height <= 0) {
      throw new Error("页面 " + pageNumber + " 尺寸无效：" + width + "x" + height);
    }
    if (width * height > MAX_CANVAS_PIXELS) {
      throw new Error("页面 " + pageNumber + " 超出像素上限（" + width + "x" + height + "）");
    }
    const canvas = createCanvas(width, height);
    try {
      const context = canvas.getContext("2d");
      await withTimeout(page.render({ canvasContext: context, viewport, canvas }).promise, timeoutMs);
      const png = canvas.toBuffer("image/png");
      await fs.writeFile(outPath, png);
    } finally {
      try {
        canvas.dispose?.();
      } catch {
      }
    }
  } finally {
    page.cleanup();
  }
}
async function openPdf(filePath, opts) {
  const pdfjs = await loadPdfjs();
  const data = await fs.readFile(filePath);
  const root = pdfjsPackageRoot();
  const task = pdfjs.getDocument({
    data: new Uint8Array(data),
    wasmUrl: dirUrl(path.join(root, "wasm")),
    cMapUrl: dirUrl(path.join(root, "cmaps")),
    cMapPacked: true,
    standardFontDataUrl: dirUrl(path.join(root, "standard_fonts")),
    verbosity: 0
  });
  await failIfAborted(opts.signal);
  const doc = await withTimeout(task.promise, Math.max(0, Number(opts.timeoutMs) || 0));
  return { pdfjs, doc, task };
}
async function renderPdfPages(filePath, outDir, opts = {}) {
  const scale = Math.max(1, Number(opts.scale) || PDF_RENDER_DEFAULT_SCALE);
  const timeoutMs = Math.max(0, Number(opts.timeoutMs) || 0);
  const { pdfjs, doc, task } = await openPdf(filePath, opts);
  try {
    await fs.mkdir(outDir, { recursive: true });
    const base = path.basename(filePath, path.extname(filePath));
    const outPaths = [];
    let lastError = void 0;
    for (let n = 1; n <= doc.numPages; n++) {
      await failIfAborted(opts.signal);
      const png = path.join(outDir, base + "_page_" + n + ".png");
      try {
        await renderOnePage(pdfjs, doc, n, scale, png, timeoutMs);
        outPaths.push(png);
      } catch (error) {
        lastError = error;
      }
    }
    if (outPaths.length === 0) {
      throw new Error("PDF 渲染失败：所有页面均无法渲染" + (lastError !== void 0 ? "（" + String(lastError) + "）" : ""));
    }
    return outPaths;
  } finally {
    try {
      await task.destroy();
    } catch {
    }
  }
}
async function pdfHasRasterImages(filePath, opts = {}) {
  const { pdfjs, doc, task } = await openPdf(filePath, opts);
  const { OPS } = pdfjs;
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      await failIfAborted(opts.signal);
      const page = await doc.getPage(n);
      try {
        const opList = await withTimeout(page.getOperatorList(), Math.max(0, Number(opts.timeoutMs) || 0));
        for (let i = 0; i < opList.fnArray.length; i++) {
          const fn = opList.fnArray[i];
          if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject || fn === OPS.paintJpegXObject) {
            return true;
          }
        }
      } finally {
        page.cleanup();
      }
    }
    return false;
  } finally {
    try {
      await task.destroy();
    } catch {
    }
  }
}
function shouldScanPdfFallback(cfg, isPdf, mdLooksUnsupported, hasRasterImages = false) {
  const mode = String(cfg.pdfScan || "auto").toLowerCase();
  if (mode === "force") return isPdf;
  return isPdf && (mdLooksUnsupported || hasRasterImages === true);
}
const ZIP_DOC_EXTENSIONS = /* @__PURE__ */ new Set(["docx", "docm", "pptx", "pptm", "xlsx", "xlsm", "odt", "ods", "odp", "epub"]);
const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|bmp|svg|avif|tiff?)$/i;
function naturalCompare(a, b) {
  return String(a).localeCompare(String(b), void 0, { numeric: true, sensitivity: "base" });
}
async function collectImageFiles(root) {
  const hits = [];
  const walk = async (dir) => {
    let entries = [];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const full = join(dir, e.name);
      if (e.isDirectory()) await walk(full);
      else if (e.isFile() && IMAGE_EXT_RE.test(e.name)) hits.push(full);
    }
  };
  await walk(root);
  return hits.sort(naturalCompare);
}
function docxEmbeddedImageOrder(documentXml, relsXml) {
  const relMap = /* @__PURE__ */ new Map();
  const relRe = /<Relationship\b[^>]*\bId="([^"]+)"[^>]*\bTarget="([^"]+)"/g;
  let m;
  while ((m = relRe.exec(relsXml)) !== null) relMap.set(m[1], m[2]);
  const ordered = [];
  const seen = /* @__PURE__ */ new Set();
  const embedRe = /<a:blip\b[^>]*\br:embed="([^"]+)"/g;
  while ((m = embedRe.exec(documentXml)) !== null) {
    const target = relMap.get(m[1]);
    if (target !== void 0 && !seen.has(target)) {
      seen.add(target);
      ordered.push(target);
    }
  }
  return ordered;
}
async function extractDocImages(filePath, extractDir, timeoutMs, signal) {
  await extractZip(filePath, extractDir, { timeoutMs, signal });
  let files = await collectImageFiles(extractDir);
  if (files.length === 0) return files;
  const ext = filePath.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "docx" || ext === "docm") {
    const base = join(extractDir, "word");
    const [docXml, relsXml] = await Promise.all([
      fs.readFile(join(base, "document.xml"), "utf8").catch(() => ""),
      fs.readFile(join(base, "_rels", "document.xml.rels"), "utf8").catch(() => "")
    ]);
    if (docXml !== "" && relsXml !== "") {
      const ordered = docxEmbeddedImageOrder(docXml, relsXml).map((rel) => join(base, rel)).filter((abs) => IMAGE_EXT_RE.test(abs) && files.includes(abs));
      const fileSet = new Set(ordered);
      const rest = files.filter((f) => !fileSet.has(f));
      files = [...ordered, ...rest];
    }
  }
  return files;
}
async function processFile(ctx, cfg, cwd, filePath, kind, srcName, onProgress, signal) {
  if (kind === "image") {
    const text = await describeImageCached(ctx, cfg, filePath, void 0, signal);
    return { markdown: text, images: [] };
  }
  if (kind === "text") {
    const result = await processText(filePath, basename(filePath));
    return { markdown: result.markdown, images: [] };
  }
  if (kind === "doc") {
    return processDocument(ctx, cfg, cwd, filePath, srcName, onProgress, signal);
  }
  try {
    const result = await processText(filePath, basename(filePath));
    onProgress?.({ stage: "text", detail: "解析完成", done: 1, total: 1 });
    return { markdown: result.markdown, images: [], textError: "未知格式，已按文本读取。" };
  } catch (error) {
    throw new Error(messageOf(error) || "无法按文本读取该文件");
  }
}
async function processDocument(ctx, cfg, cwd, filePath, fileName, onProgress, signal) {
  const imagesDir = uploadsImagesDir(cwd);
  const timeoutMs = Math.max(1e4, Number(cfg.timeoutMs) || 12e4);
  const isPdf = /\.pdf$/i.test(filePath);
  const savedImages = [];
  let body = "";
  let mdError = void 0;
  try {
    body = await anydocToMarkdown(filePath, { timeoutMs, signal });
  } catch (error) {
    mdError = error;
    logger.warn("anydoc 解析失败（" + fileName + "）：" + messageOf(error).slice(0, 240));
  }
  body = String(body ?? "");
  const mdLooksUnsupported = body === "" || mdError !== void 0 || /unsupported|no extractable text|scanned|needsOcr|OCR/i.test(body);
  let hasRasterImages = false;
  if (isPdf && !shouldScanPdfFallback(cfg, isPdf, mdLooksUnsupported, false)) {
    logger.info("pdf raster gate", { file: fileName, scanMode: cfg.pdfScan });
    try {
      hasRasterImages = await pdfHasRasterImages(filePath, { timeoutMs, signal });
    } catch (error) {
      logger.warn("pdf raster gate 检测失败（" + fileName + "）：" + messageOf(error).slice(0, 200));
    }
  }
  if (isPdf && shouldScanPdfFallback(cfg, isPdf, mdLooksUnsupported, hasRasterImages)) {
    logger.info("scan fallback decision", { file: fileName, mdLooksUnsupported, hasRasterImages, scanMode: cfg.pdfScan });
    try {
      await fs.mkdir(imagesDir, { recursive: true });
      onProgress?.({ stage: "image", detail: "正在渲染 PDF 各页为图片...", done: 0, total: 1 });
      const pages = await renderPdfPages(filePath, imagesDir, { timeoutMs, signal, scale: 2 });
      if (pages.length > 0) {
        onProgress?.({ stage: "image", detail: "正在识别扫描页 0/" + pages.length + "...", done: 0, total: pages.length });
        const results = new Array(pages.length);
        await Promise.all(pages.map(async (png, index) => {
          try {
            onProgress?.({ stage: "image", detail: "识别扫描页 " + (index + 1) + "/" + pages.length, done: index + 1, total: pages.length });
            const description = await describeImageCached(ctx, cfg, png, cfg.describePrompt || DEFAULT_DESCRIBE_PROMPT, signal);
            results[index] = { path: png, name: basename(png), mediaType: "image/png", description, pdfPage: index };
          } catch (error) {
            logger.warn("scan page OCR failed", { file: fileName, page: index + 1, error: messageOf(error) });
            results[index] = { path: void 0, name: "pdf-page-" + (index + 1), mediaType: "image/png", error: messageOf(error) };
          }
        }));
        for (const entry of results) savedImages.push(entry);
        onProgress?.({ stage: "image", detail: "扫描页识别完成", done: pages.length, total: pages.length });
      }
    } catch (error) {
      logger.warn("PDF 分页渲染失败（" + fileName + "）：" + messageOf(error));
    }
  }
  const docImages = [];
  const fileExt = filePath.split(".").pop()?.toLowerCase() ?? "";
  if (!isPdf && ZIP_DOC_EXTENSIONS.has(fileExt)) {
    const mediaDir = join(imagesDir, "doc-media-" + String(Date.now()) + "-" + Math.random().toString(36).slice(2, 10));
    try {
      onProgress?.({ stage: "image", detail: "正在提取文档内嵌图片（npx）...", done: 0, total: 1 });
      await fs.mkdir(mediaDir, { recursive: true });
      const media = await extractDocImages(filePath, mediaDir, timeoutMs, signal);
      if (media.length > 0) {
        onProgress?.({ stage: "image", detail: "正在识别文档内嵌图片 0/" + media.length + "...", done: 0, total: media.length });
        const tmp = new Array(media.length);
        await Promise.all(media.map(async (imgPath, index) => {
          try {
            onProgress?.({ stage: "image", detail: "识别文档内嵌图片 " + (index + 1) + "/" + media.length, done: index + 1, total: media.length });
            const description = await describeImageCached(ctx, cfg, imgPath, cfg.describePrompt || DEFAULT_DESCRIBE_PROMPT, signal);
            tmp[index] = { path: imgPath, name: basename(imgPath), mediaType: mimeFor(imgPath), description };
          } catch (error) {
            tmp[index] = { path: void 0, name: basename(imgPath), mediaType: mimeFor(imgPath), error: messageOf(error) };
          }
        }));
        for (const entry of tmp) docImages.push(entry);
        onProgress?.({ stage: "image", detail: "文档内嵌图片识别完成", done: media.length, total: media.length });
      }
    } catch (error) {
      logger.warn("文档内嵌图片提取失败（" + fileName + "）：" + messageOf(error));
    } finally {
      try {
        await fs.rm(mediaDir, { recursive: true, force: true });
      } catch {
      }
    }
  }
  if (savedImages.length > 0) {
    const section = [];
    if (body === "") section.push("（该文档文本内容无法提取，已逐页渲染并识别如下；文件绝对路径：" + filePath + "）");
    for (let index = 0; index < savedImages.length; index++) {
      const entry = savedImages[index];
      const pageNo = entry.pdfPage !== void 0 ? Number(entry.pdfPage) + 1 : index + 1;
      section.push("");
      if (typeof entry.description === "string" && entry.description !== "") {
        section.push("### PDF 第 " + pageNo + " 页");
        section.push(String(entry.description));
      } else if (entry.error !== void 0 && entry.error !== "") {
        section.push("### PDF 第 " + pageNo + " 页（识别失败：" + String(entry.error).slice(0, 200) + "）");
      }
    }
    body = body === "" ? section.join("\n") : body + section.join("\n");
  }
  if (docImages.length > 0) {
    const section = [];
    section.push("");
    section.push("### 文档内嵌图片");
    for (let index = 0; index < docImages.length; index++) {
      const entry = docImages[index];
      const num = "图片 " + (index + 1);
      const name2 = entry.name !== void 0 && entry.name !== "" ? "（" + entry.name + "）" : "";
      if (typeof entry.description === "string" && entry.description !== "") {
        section.push("**" + num + name2 + "**：" + String(entry.description));
      } else if (entry.error !== void 0 && entry.error !== "") {
        section.push("**" + num + name2 + "**：识别失败（" + String(entry.error).slice(0, 160) + "）");
      }
    }
    body = body === "" ? section.join("\n") : body + section.join("\n");
  }
  if (body === "" && savedImages.length === 0) {
    body = "（该文档无法解析出文本内容，文件已保存，绝对路径：" + filePath + "）";
  }
  return {
    markdown: body,
    images: savedImages,
    textError: mdError !== void 0 ? messageOf(mdError).slice(0, 300) : void 0
  };
}
const TOOL_NAME = "dshomnifile";
const OUTPUT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    text: { type: "string", required: true }
  }
};
function describePromptFor(cfg, question) {
  const base = typeof cfg.describePrompt === "string" && cfg.describePrompt !== "" ? cfg.describePrompt : DEFAULT_DESCRIBE_PROMPT;
  if (typeof question !== "string" || question === "") return base;
  return base + "\n\n用户的问题是：「" + question.slice(0, 600) + "」。请围绕该问题重点描述图片中相关的关键细节（文字、数据、界面元素等），供一个无法看到图片的 AI 助手参考。";
}
async function parseForTool(ctx, cfg, cwd, raw, question, agent, signal) {
  if (signal !== void 0 && signal.aborted === true) throw new Error("解析已取消");
  const stat = await fs.stat(raw).catch(() => null);
  if (stat === null) return "\n引用的路径不存在（" + raw + "）：请确认是会话工作区内的单个文件";
  if (stat.isDirectory()) return "\n引用的路径是文件夹（" + raw + "）：不支持解析，请引用具体的单个文件";
  const kind = fileKind(raw);
  if (kind === "image") {
    const text = await describeImageCached(ctx, cfg, raw, describePromptFor(cfg, question), signal, agent);
    return "\n图片解析结果（" + raw + "）：\n" + text;
  }
  if (kind === "text" || kind === "doc") {
    const result = await processFile(ctx, cfg, cwd, raw, kind, basename(raw), void 0, signal);
    const head = kind === "text" ? "文本内容" : "文档解析结果";
    return "\n" + head + "（" + raw + "）：\n" + result.markdown;
  }
  return "\n该文件类型暂不支持解析（已忽略，可用本地软件打开查看）：" + raw;
}
function registerOmnifileTool(ctx, getConfig) {
  let tools;
  try {
    tools = ctx && typeof ctx.get === "function" ? ctx.get("tools") : void 0;
  } catch {
    tools = void 0;
  }
  if (tools === void 0 || typeof tools.register !== "function") return;
  tools.register(defineTool({
    name: TOOL_NAME,
    description: "按需解析用户上传或引用的文件并返回内容。用户会话中上传文件的引用形如「文件：<绝对路径>」，DSH 的 @ 文件引用形如 「@<路径>」 等等；当你需要读取其中的内容时，调用本工具并把 path 设为该引用或路径：  - 图片：交给配置的多模态大模型识别（自动携带识图模板与你对图片的问题/要求）；    如果基座模型本身支持图片输入，请优先使用内置 read_image 工具，不要用本工具看图；  - 文档（Word/Excel/PDF/PPT 等）：用 anydoc 提取文本，文档内嵌图片自动提取后交给多模态识别    并按原位置组装为最终文本；若 anydoc 无法提取（如扫描 PDF），会把每一页转为图片识别后按页序组装；  - 纯文本：直接返回内容；  - 其他类型（二进制等）：返回不支持提示，可建议用户用本地软件打开。若需要一次查看/识别多个文件（如多张截图），把它们的路径放入 paths 数组，会并发解析并逐文件返回。只解析文件类型数，文件夹、会话、引用等非文件类型请勿传入本工具。",
    parameters: {
      path: {
        type: "string",
        description: "单个文件的绝对路径或引用（「文件：<路径>」或「@<路径>」），取自用户消息。"
      },
      paths: {
        type: "array",
        items: { type: "string" },
        description: "可选：多个文件的路径数组；一次调用并发识别/解析多个文件（多图片时请用本参数提高效率），每项格式同 path。"
      },
      question: {
        type: "string",
        description: "可选：针对该文件的具体问题或要求（例如图片转写所有文字、总结要点、数据提取）。"
      }
    },
    output: {
      schema: OUTPUT_SCHEMA,
      render: (_args, value) => [{ type: "text", text: String((value && value.text) ?? "") }]
    },
    execute: async (args, exec) => {
      const cwd = exec?.agent?.session?.header?.cwd;
      if (typeof cwd !== "string" || cwd === "") throw new Error("当前会话没有工作目录");
      const question = typeof args?.question === "string" && args.question.trim() !== "" ? args.question.trim() : void 0;
      const raws = Array.isArray(args?.paths) && args.paths.length > 0 ? args.paths.map((it) => resolveToolPath(cwd, it)) : [resolveToolPath(cwd, args?.path)];
      const signal = exec?.signal;
      try {
        const cfg = getConfig();
        const results = await Promise.all(raws.map(async (raw, index) => {
          try {
            return await parseForTool(ctx, cfg, cwd, raw, question, exec?.agent, signal);
          } catch (error) {
            if (signal !== void 0 && signal.aborted) throw error;
            return "\n文件" + String(index + 1) + "（" + raw + "）解析失败：" + messageOf(error);
          }
        }));
        const text = results.length === 1 ? results[0] : results.map((chunk, index) => {
          const head = "文件" + String(index + 1) + "（" + raws[index] + "）";
          return "\n" + head + " 解析结果：\n" + chunk;
        }).join("\n\n");
        return { text };
      } catch (error) {
        const label = raws.length === 1 ? raws[0] : "多个文件";
        throw new Error("解析文件失败（" + label + "）：" + messageOf(error));
      }
    },
    presentCall: (args) => ({
      card: "generic",
      title: "dshomnifile 解析文件",
      kind: "vision",
      rawInput: String(args?.path ?? "")
    })
  }));
}
const name = "dsh-omnifile";
const inject = ["webServer", "settings", "credentials", "llm", "sessions", "agents", "tools"];
function loadConfig(ctx) {
  let stored;
  try {
    stored = ctx.settings ? ctx.settings.get(NAMESPACE) : void 0;
  } catch {
    stored = void 0;
  }
  return stored !== void 0 && stored !== null && typeof stored === "object" ? stored : {};
}
function apply(ctx, config = {}) {
  const forced = { ...config };
  if (typeof ctx.settings?.register === "function") {
    ctx.settings.register(NAMESPACE, Config, { base: forced, applies: "live" });
  }
  const getConfig = () => {
    const stored = loadConfig(ctx);
    const effective = Object.keys(stored).length > 0 ? { ...forced, ...stored } : forced;
    try {
      syncLogLevel(effective);
    } catch {
    }
    return effective;
  };
  bindHostLogger(ctx);
  logger.info("host loaded: namespace=" + NAMESPACE + " logLevel=" + (getLogLevel() || "warn"));
  registerRoutes(ctx, getConfig);
  registerOmnifileTool(ctx, getConfig);
  logger.debug("host apply complete");
  return () => {
    unbindHostLogger();
    logger.debug("host disposed");
  };
}
export {
  Config,
  LOG_PREFIX,
  apply,
  inject,
  name,
  pdfHasRasterImages,
  prepareImageBytes,
  renderPdfPages
};
