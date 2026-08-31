import z from "@deepseek-ai/schemastery";
import fs from "node:fs/promises";
import { spawn } from "node:child_process";
import { extname, join, resolve, sep, basename } from "node:path";
import { formatFromPath, toDocument, toMarkdownBytes, toMarkdown } from "@firecrawl/anydoc";
import { createHash, randomUUID } from "node:crypto";
import { createUserMessage, BlockAssembler } from "@deepseek-ai/dsh-llm";
import { defineTool } from "@deepseek-ai/dsh-tools";
const NAMESPACE = "omnifile";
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
let maxNameChars = 120;
let describeCacheMax = 300;
function nameCharLimit() {
  return maxNameChars;
}
function describeCacheLimit() {
  return describeCacheMax;
}
function syncRunLimits(cfg) {
  maxNameChars = Math.max(8, Number(cfg.maxNameChars) || 120);
  describeCacheMax = Math.max(16, Number(cfg.describeCacheMax) || 300);
}
const Config = z.object({
  providerRef: z.string().default("").description("「设置-模型」中选择的多模态模型引用（<设置命名空间>/<提供商>/<模型id>）"),
  describePrompt: z.string().default(DEFAULT_DESCRIBE_PROMPT).description("发送给多模态模型识图时的固定提问"),
  timeoutMs: z.number().default(6e4).description("单次多模态调用的超时（毫秒）"),
  maxFileBytes: z.number().default(50 * 1024 * 1024).description("单个上传文件大小上限"),
  concurrency: z.number().default(10).description("调用多模态模型的并发数（默认 10）"),
  temperature: z.number().default(0.7).description("多模态模型采样温度（0-2，默认 0.7）"),
  maxTokens: z.number().default(8192).description("多模态模型单次输出最大 token 数（默认 8192）"),
  maxBatchFiles: z.number().default(20).description("单次上传文件总数上限（图片也是文件；默认 20）"),
  logLevel: z.string().default("warn").description("日志级别：debug/info/warn/error（debug 最详细，便于排障）"),
  pdfScan: z.string().default("auto").description("PDF 扫描页兜底：auto=仅当提取不到文本时逐页渲染识别；force=无论是否有文本都逐页渲染识别（适合扫描件与图文混排文档，成本较高）"),
  pdfPython: z.string().default("").description("PDF 扫描页渲染所用 Python 解释器（已装好 pymupdf/fitz 模块）的路径；留空自动探测 python3/python。可用环境变量 DSH_OMNIFILE_PYTHON 覆盖")
});
const LOG_PREFIX = "[dsh-omnifile]";
const LOG_LEVELS = ["debug", "info", "warn", "error"];
const LEVEL_RANK = { debug: 0, info: 1, warn: 2, error: 3 };
let currentLevel = "warn";
let hostSink = void 0;
function bindHostLogger(ctx) {
  hostSink = ctx?.logger ?? void 0;
}
function unbindHostLogger() {
  hostSink = void 0;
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
  if (hostSink !== void 0) {
    try {
      const fn = hostSink[level];
      if (typeof fn === "function") fn(...args);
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
function mimeFor(path) {
  const ext = extname(path).toLowerCase();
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
function sanitizeName(name2) {
  const base = String(name2 || "").split(/[\\/]/).pop() || "";
  const cleaned = base.replace(/[^\w\u4e00-\u9fa5.\- ]/gu, "_").replace(/\s+/g, " ").trim().replace(/[. ]+$/, "");
  if (cleaned === "" || cleaned === "." || cleaned === "..") return "file";
  return cleaned.slice(0, nameCharLimit());
}
function parsedMarkdownPath(cwd, sourcePath, sourceName) {
  const name2 = sanitizeName(sourceName || basename(sourcePath)) || "file";
  return join(resolve(cwd), "uploads", name2 + ".md");
}
async function writeParsedMarkdown(cwd, sourcePath, markdown, sourceName) {
  try {
    const parsedPath = parsedMarkdownPath(cwd, sourcePath, sourceName);
    await fs.mkdir(uploadsDir(cwd), { recursive: true });
    await fs.writeFile(parsedPath, String(markdown ?? ""), "utf8");
    return parsedPath;
  } catch (error) {
    logger.warn("写解析结果失败（" + sourcePath + "）：" + messageOf(error));
    return void 0;
  }
}
const progressStore = /* @__PURE__ */ new Map();
function setProgress(token, patch) {
  if (typeof token !== "string" || token === "") return;
  const prev = progressStore.get(token);
  progressStore.set(token, { ...prev ?? {}, ...patch, updatedAt: Date.now() });
}
function clearProgress(token) {
  if (typeof token !== "string" || token === "") return;
  progressStore.delete(token);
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
  const limit = describeCacheLimit();
  if (imageHashCache.size > limit * 2) {
    for (const key of imageHashCache.keys()) {
      imageHashCache.delete(key);
      if (imageHashCache.size <= limit) break;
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
  if (describeCache.size > describeCacheLimit()) {
    const oldest = describeCache.keys().next().value;
    if (oldest !== void 0) describeCache.delete(oldest);
  }
}
let describeActive = 0;
const describeWaiters = [];
async function withDescribeConcurrency(cfg, task) {
  const limit = Math.max(1, Math.floor(Number(cfg.concurrency) || 10));
  while (describeActive >= limit) {
    await new Promise((resolveWaiter) => {
      describeWaiters.push(resolveWaiter);
    });
  }
  describeActive += 1;
  try {
    return await task();
  } finally {
    describeActive -= 1;
    const next = describeWaiters.shift();
    if (next !== void 0) next();
  }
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
async function resolveProvider(ctx, cfg) {
  const ref = String(cfg.providerRef || "");
  if (ref === "") {
    throw new Error("未配置多模态模型：请在设置 → DshOmniFile → 从「设置-模型」中选择一个多模态模型");
  }
  const parsed = parseProviderRef(ref);
  if (parsed === null) {
    throw new Error('多模态模型配置无效：providerRef="' + ref + '" 格式应为 <设置命名空间>/<提供商>/<模型id>');
  }
  const provider = resolveProviderName(ctx, ref) ?? parsed.provider;
  return { provider, model: parsed.model };
}
function effectivePrompt(cfg, prompt) {
  return typeof prompt === "string" && prompt !== "" ? prompt : cfg.describePrompt || DEFAULT_DESCRIBE_PROMPT;
}
function extnameOfMedia(mediaType) {
  switch (String(mediaType).toLowerCase()) {
    case "image/png":
      return ".png";
    case "image/jpeg":
      return ".jpg";
    case "image/webp":
      return ".webp";
    case "image/gif":
      return ".gif";
    case "image/bmp":
      return ".bmp";
    case "image/avif":
      return ".avif";
    case "image/svg+xml":
      return ".svg";
    default:
      return ".img";
  }
}
const ADMITTED_IMAGE_TYPES = /* @__PURE__ */ new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
async function describeViaDirectHttp(ctx, cfg, imagePath, prompt, signal) {
  const ref = String(cfg.providerRef || "");
  const parsed = parseProviderRef(ref);
  if (parsed === null) throw new Error("providerRef 无效，无法直连兜底：" + ref);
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
  const data = await fs.readFile(imagePath);
  const mime = mimeForMedia(imagePath);
  const finalPrompt = effectivePrompt(cfg, prompt);
  const body = {
    model: parsed.model,
    messages: [
      { role: "system", content: DESCRIBE_SYSTEM },
      {
        role: "user",
        content: [
          { type: "image_url", image_url: { url: "data:" + mime + ";base64," + data.toString("base64") } },
          { type: "text", text: finalPrompt }
        ]
      }
    ],
    stream: false,
    max_tokens: cfg.maxTokens >= 1 ? cfg.maxTokens : 8192
  };
  if (typeof cfg.temperature === "number" && Number.isFinite(cfg.temperature)) body.temperature = cfg.temperature;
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
async function describeImage(ctx, cfg, imagePath, prompt, signal) {
  const { provider, model } = await resolveProvider(ctx, cfg);
  const attachments = ctx.get("attachments");
  const llm = ctx.get("llm");
  if (attachments === void 0 || typeof attachments.saveImages !== "function") {
    throw new Error("附件服务不可用：无法为多模态模型持久化图片（请确认宿主已挂载 dsh-attachment）");
  }
  if (llm === void 0 || typeof llm.stream !== "function") {
    throw new Error("LLM 服务不可用：无法调用多模态模型");
  }
  const data = await fs.readFile(imagePath);
  const mime = mimeForMedia(imagePath);
  if (!ADMITTED_IMAGE_TYPES.has(mime)) {
    throw new Error("该图片格式（" + (mime || "未知") + "）不受附件库支持，识别失败（仅支持 PNG/JPEG/WebP/GIF）");
  }
  signal?.throwIfAborted();
  const [ref] = await attachments.saveImages([{ data, mediaType: mime }]);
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
  const outerSignal = signal;
  if (outerSignal !== void 0 && typeof outerSignal.addEventListener === "function") {
    outerSignal.addEventListener("abort", () => controller.abort(), { once: true });
  }
  const assembler = new BlockAssembler();
  try {
    logger.debug("describeImage stream", { image: imagePath, provider, model, promptLen: finalPrompt.length });
    for await (const chunk of llm.stream({
      provider,
      model,
      messages: [userMessage],
      maxTokens: cfg.maxTokens >= 1 ? cfg.maxTokens : 8192,
      signal: controller.signal
    })) {
      assembler.push(chunk);
    }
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
async function describeImageCached(ctx, cfg, imagePath, prompt, signal) {
  const finalPrompt = effectivePrompt(cfg, prompt);
  const { provider, model } = await resolveProvider(ctx, cfg);
  const hash = await imageHash(imagePath);
  const key = hash === null ? imagePath : hash + "|" + finalPrompt + "|" + provider + "|" + model;
  const cached = describeCacheGet(key);
  if (cached !== void 0) {
    logger.debug("describe cache HIT", { image: imagePath, hash: hash ? hash.slice(0, 8) : null });
    return cached;
  }
  logger.debug("describe cache MISS -> describe", { image: imagePath, hash: hash ? hash.slice(0, 8) : null, provider, model });
  const text = await withDescribeConcurrency(cfg, () => describeImage(ctx, cfg, imagePath, finalPrompt, signal));
  describeCacheSet(key, text);
  logger.debug("describe cached", { image: imagePath, len: text.length });
  return text;
}
function mimeForMedia(path) {
  const ext = String(path).split(".").pop()?.toLowerCase() ?? "";
  switch (ext) {
    case "png":
      return "image/png";
    case "jpg":
    case "jpeg":
      return "image/jpeg";
    case "webp":
      return "image/webp";
    case "gif":
      return "image/gif";
    case "bmp":
      return "image/bmp";
    case "avif":
      return "image/avif";
    case "svg":
      return "image/svg+xml";
    default:
      return "application/octet-stream";
  }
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
async function processText(ctx, cfg, cwd, filePath, fileName) {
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
    raw = htmlToText(raw);
    if (raw === "") raw = decodeText(bytes);
  }
  return { markdown: raw, images: [], truncated: false };
}
function resolvePythonCandidates(cfg) {
  const list = [];
  const push = (bin) => {
    if (typeof bin !== "string" || bin.trim() === "") return;
    const b = bin.trim();
    if (list.indexOf(b) < 0) list.push(b);
  };
  push(cfg?.pdfPython);
  push(process.env.DSH_OMNIFILE_PYTHON);
  if (process.platform === "win32") {
    push("python");
    push("python3");
  } else {
    push("python3");
    push("python");
  }
  if (list.length === 0) list.push(process.platform === "win32" ? "python" : "python3");
  return list;
}
async function renderPdfPagesWithPymupdf(filePath, candidates) {
  const script = [
    "import sys, base64",
    "try:",
    "    import pymupdf as fitz",
    "except Exception:",
    "    try:",
    "        import fitz",
    "    except Exception:",
    '        print("__PYMUPDF_MISSING__", file=sys.stderr)',
    "        sys.exit(3)",
    "doc = fitz.open(sys.argv[1])",
    "for i, page in enumerate(doc):",
    "    pix = page.get_pixmap(matrix=fitz.Matrix(2, 2))",
    '    data = base64.b64encode(pix.tobytes("png")).decode("ascii")',
    '    sys.stdout.write("PDFIMG:%d:%d\\n" % (i, len(data)))',
    '    sys.stdout.write(data + "\\n")',
    "    sys.stdout.flush()"
  ].join("\n");
  const bins = candidates !== void 0 && candidates.length > 0 ? candidates : resolvePythonCandidates({});
  let moduleMissingAt = void 0;
  const spawnFailures = [];
  const otherCauses = [];
  for (const bin of bins) {
    const output = [];
    let meta = "";
    let spawnFailed = void 0;
    try {
      await new Promise((resolveRun, rejectRun) => {
        const child = spawn(bin, ["-c", script, filePath], { stdio: ["ignore", "pipe", "pipe"] });
        child.stdout.on("data", (chunk) => {
          output.push(chunk);
        });
        child.stderr.on("data", (chunk) => {
          meta += chunk.toString("utf8");
        });
        child.on("error", (err) => {
          spawnFailed = err;
          rejectRun(err);
        });
        child.on("close", (code) => {
          if (code !== 0 && spawnFailed === void 0 && !meta.includes("__PYMUPDF_MISSING__")) {
            rejectRun(new Error(bin + " 退出码 " + code + "（stderr 尾部：" + meta.slice(-300).trim() + "）"));
            return;
          }
          resolveRun();
        });
      });
    } catch (error) {
      spawnFailures.push(bin + ": " + messageOf(error));
      logger.warn("pymupdf spawn failed with " + bin + ": " + messageOf(error) + "（尝试下一个解释器）");
      continue;
    }
    if (meta.includes("__PYMUPDF_MISSING__")) {
      moduleMissingAt = moduleMissingAt ?? bin;
      logger.warn("pymupdf not installed under " + bin + "（尝试下一个解释器）");
      continue;
    }
    const text = Buffer.concat(output).toString("utf8");
    const pages = [];
    const lines = text.split("\n");
    for (let k = 0; k < lines.length; k++) {
      const m = /^PDFIMG:(\d+):(\d+)$/.exec(lines[k].trim());
      if (m === null) continue;
      const pageIdx = Number(m[1]);
      const expectedLen = Number(m[2]);
      const b64 = String(lines[k + 1] ?? "").trim();
      if (b64.length !== expectedLen) {
        logger.warn("pymupdf page frame length mismatch", { bin, page: pageIdx, expected: expectedLen, got: b64.length });
        continue;
      }
      const png = Buffer.from(b64, "base64");
      if (png.length > 0) pages.push({ data: png, mediaType: "image/png", page: pageIdx });
      k += 1;
    }
    logger.info("pymupdf render OK: python=" + bin + " pages=" + pages.length + " file=" + basename(filePath));
    if (pages.length === 0) {
      otherCauses.push(bin + " 未渲染出页面（stderr 尾部：" + meta.slice(-300).trim() + "）");
      continue;
    }
    return pages;
  }
  if (moduleMissingAt !== void 0) {
    throw new Error("PDF 扫描页渲染所需的 PyMuPDF 未安装（解释器 " + moduleMissingAt + " 可用但缺少 pymupdf/fitz 模块）。请安装：" + moduleMissingAt + " -m pip install pymupdf；或在设置 → DshOmniFile → PDF 扫描页中把 pdfPython 填成已装好 pymupdf 的解释器路径（或用环境变量 DSH_OMNIFILE_PYTHON=<解释器路径> 启动 DSH）。" + (spawnFailures.length > 0 ? " 其余候选：" + spawnFailures.join("；") : ""));
  }
  if (otherCauses.length > 0) throw new Error("pymupdf 渲染失败：" + otherCauses.join("；"));
  throw new Error("pymupdf 渲染失败（找不到可用 Python 解释器）：" + (spawnFailures.length > 0 ? spawnFailures.join("；") : "无候选可用"));
}
function shouldScanPdfFallback(cfg, isPdf, mdLooksUnsupported) {
  const mode = String(cfg.pdfScan || "auto").toLowerCase();
  if (mode === "force") return true;
  return mdLooksUnsupported;
}
const LIST_MARKER = {
  bullet: "-",
  decimal: "1.",
  lowerAlpha: "1.",
  upperAlpha: "1.",
  lowerRoman: "1.",
  upperRoman: "1."
};
function inlineText(inline) {
  if (inline === null || typeof inline !== "object") return "";
  switch (inline.kind) {
    case "text": {
      const s = String(inline.text ?? "");
      const st = inline.style;
      if (!st) return s;
      let out = s;
      if (st.code) out = "`" + out + "`";
      if (st.bold) out = "**" + out + "**";
      if (st.italic) out = "*" + out + "*";
      if (st.strike) out = "~~" + out + "~~";
      return out;
    }
    case "link": {
      const target = inline.target?.value ?? "";
      const body = (Array.isArray(inline.content) ? inline.content : []).map(inlineText).join("");
      return "[" + body + "](" + target + ")";
    }
    case "lineBreak":
      return "\n";
    default:
      return "";
  }
}
async function serializeDocument(document, onImage) {
  if (document === null || document === void 0) return "";
  const out = [];
  const write2 = (text) => {
    out.push(text);
  };
  const describe = async (inline) => {
    const alt = String(inline?.alt ?? "");
    const source = inline?.source;
    if (source?.kind === "asset") {
      const desc = await onImage(source.assetId, alt);
      return desc !== "" ? desc : alt !== "" ? "（图片：" + alt + "）" : "（图片）";
    }
    if (source?.kind === "external") return "![" + alt + "](" + (source.url ?? "") + ")";
    return alt !== "" ? "（图片：" + alt + "）" : "（图片）";
  };
  const render = async (blocks, depth) => {
    for (const block of Array.isArray(blocks) ? blocks : []) {
      if (block === null || typeof block !== "object") continue;
      switch (block.kind) {
        case "heading": {
          const level = Math.min(6, Math.max(1, Number(block.level) || 1));
          const parts = [];
          for (const inline of Array.isArray(block.content) ? block.content : []) {
            parts.push(inline?.kind === "image" ? await describe(inline) : inlineText(inline));
          }
          write2("\n" + "#".repeat(level) + " " + parts.join("") + "\n");
          break;
        }
        case "paragraph": {
          const parts = [];
          for (const inline of Array.isArray(block.content) ? block.content : []) {
            parts.push(inline?.kind === "image" ? await describe(inline) : inlineText(inline));
          }
          write2(parts.join("") + "\n");
          break;
        }
        case "list": {
          const marker = LIST_MARKER[block.list?.marker] ?? "-";
          for (const item of Array.isArray(block.list?.items) ? block.list.items : []) {
            const inner = [];
            const mark = depth + 1;
            const before = out.length;
            await render(Array.isArray(item.blocks) ? item.blocks : [], mark);
            inner.push(out.splice(before).join("").trim());
            write2("  ".repeat(depth) + marker + " " + inner[0] + "\n");
          }
          break;
        }
        case "table": {
          write2(await tableToMd(block, describe));
          break;
        }
        case "blockQuote": {
          const before = out.length;
          await render(Array.isArray(block.blocks) ? block.blocks : [], depth + 1);
          const inner = out.splice(before).join("").trim();
          write2("> " + inner.replace(/\n/g, "\n> ") + "\n");
          break;
        }
        case "codeBlock":
          write2("\n```" + String(block.lang ?? "") + "\n" + String(block.text ?? "") + "\n```\n");
          break;
        case "rule":
          write2("\n---\n");
          break;
      }
    }
  };
  await render(document.blocks, 0);
  return out.join("").replace(/\n{3,}/g, "\n\n").trim();
}
async function tableToMd(block, describe) {
  const grid = Array.isArray(block.table?.grid) ? block.table.grid : [];
  if (grid.length === 0) return "\n";
  const rows = [];
  for (const row of grid) {
    const cells = [];
    for (const slot of Array.isArray(row) ? row : []) {
      const cell = slot?.cell;
      if (!cell) {
        cells.push("");
        continue;
      }
      const parts = [];
      for (const b of Array.isArray(cell.blocks) ? cell.blocks : []) {
        if (b?.kind === "paragraph") {
          for (const inline of Array.isArray(b.content) ? b.content : []) {
            parts.push(inline?.kind === "image" ? await describe(inline) : inlineText(inline));
          }
        } else {
          parts.push(String(b.text ?? ""));
        }
      }
      cells.push(parts.join("").replace(/\n+/g, " "));
    }
    rows.push(cells);
  }
  if (rows.length === 0) return "\n";
  const width = Math.max(...rows.map((r) => r.length), 1);
  const pad = (r) => r.concat(Array(Math.max(0, width - r.length)).fill("")).slice(0, width);
  const headerRows = Math.max(0, Number(block.table?.headerRows) || 0);
  const lines = [];
  for (let i = 0; i < rows.length; i++) {
    lines.push("| " + pad(rows[i]).join(" | ") + " |");
    if (i === Math.min(headerRows, rows.length) - 1) lines.push("|" + pad(Array(width).fill("---")).join("|") + "|");
  }
  return "\n" + lines.join("\n") + "\n";
}
async function processFile(ctx, cfg, cwd, filePath, kind, srcName, onProgress) {
  if (kind === "image") {
    onProgress?.({ stage: "image", detail: "正在调用多模态模型识别图片...", done: 0, total: 1 });
    const text = await describeImageCached(ctx, cfg, filePath);
    onProgress?.({ stage: "image", detail: "识别完成", done: 1, total: 1 });
    return { markdown: text, images: [] };
  }
  if (kind === "text") {
    onProgress?.({ stage: "text", detail: "正在读取文本文件...", done: 0, total: 1 });
    const result = await processText(ctx, cfg, cwd, filePath, basename(filePath));
    onProgress?.({ stage: "text", detail: "读取完成", done: 1, total: 1 });
    return { markdown: result.markdown, images: [] };
  }
  if (kind === "doc") {
    return processDocument(ctx, cfg, cwd, filePath, srcName, onProgress);
  }
  onProgress?.({ stage: "text", detail: "正在解析文件...", done: 0, total: 1 });
  try {
    const result = await processText(ctx, cfg, cwd, filePath, basename(filePath));
    onProgress?.({ stage: "text", detail: "解析完成", done: 1, total: 1 });
    return { markdown: result.markdown, images: [], textError: "未知格式，已按文本读取。" };
  } catch (error) {
    throw new Error(messageOf(error) || "无法按文本读取该文件");
  }
}
async function processDocument(ctx, cfg, cwd, filePath, fileName, onProgress) {
  const imagesDir = uploadsImagesDir(cwd);
  const bytes = await fs.readFile(filePath);
  const fmt = typeof formatFromPath === "function" ? formatFromPath(filePath) : void 0;
  const isPdf = fmt === "pdf";
  onProgress?.({ stage: "doc", detail: "正在解析文档...", done: 0, total: 1 });
  logger.info("processDocument start", { file: fileName, fmt: fmt ?? "unknown", isPdf, bytes: bytes.length });
  const savedImages = [];
  let document = null;
  let assets = [];
  if (!isPdf) {
    try {
      const doc = await toDocument(bytes, fmt ?? void 0);
      document = doc;
      assets = (Array.isArray(doc?.assets) ? doc.assets : []).filter((asset) => asset && String(asset.mediaType || "").startsWith("image/") && Buffer.isBuffer(asset.data) && asset.data.length > 0);
      logger.debug("toDocument assets", { file: fileName, images: assets.length });
    } catch (error) {
      logger.warn("toDocument failed（" + fileName + "）：" + messageOf(error));
    }
  }
  let markdownRaw = "";
  let mdError = void 0;
  if (isPdf) {
    try {
      markdownRaw = await toMarkdownBytes(bytes, fmt ?? void 0);
    } catch (error) {
      mdError = error;
    }
    if (typeof markdownRaw !== "string" || markdownRaw === "") {
      try {
        markdownRaw = await toMarkdown(filePath);
      } catch (error) {
        mdError = mdError ?? error;
      }
    }
    markdownRaw = String(markdownRaw || "");
    const mdLooksUnsupported = markdownRaw === "" || mdError !== void 0 || /unsupported|OCR|no extractable text|scanned/i.test(markdownRaw);
    if (shouldScanPdfFallback(cfg, true, mdLooksUnsupported)) {
      logger.info("scan fallback decision", { file: fileName, mdLooksUnsupported, scanMode: cfg.pdfScan });
      try {
        const pages = await renderPdfPagesWithPymupdf(filePath, resolvePythonCandidates(cfg));
        if (pages.length > 0) {
          onProgress?.({ stage: "image", detail: "正在识别扫描页 0/" + pages.length + "...", done: 0, total: pages.length });
          const limit = createLimiter(cfg.concurrency || 10);
          const results = new Array(pages.length);
          await Promise.all(pages.map(async (img, index) => {
            try {
              const ext = extnameOfMedia(img.mediaType);
              const stamp = randomUUID().slice(0, 8);
              const base = sanitizeName(fileName).replace(/\.[^.]+$/, "");
              const assetPath = join(imagesDir, base + "-pdf-" + stamp + "-" + (index + 1) + ext);
              await fs.mkdir(imagesDir, { recursive: true });
              await fs.writeFile(assetPath, img.data);
              onProgress?.({ stage: "image", detail: "识别扫描页 " + (index + 1) + "/" + pages.length, done: index + 1, total: pages.length });
              const description = await limit(() => describeImageCached(ctx, cfg, assetPath, cfg.describePrompt || DEFAULT_DESCRIBE_PROMPT));
              results[index] = { path: assetPath, name: basename(assetPath), mediaType: img.mediaType, description, pdfPage: img.page };
            } catch (error) {
              logger.warn("scan page OCR failed", { file: fileName, page: index + 1, error: messageOf(error) });
              results[index] = { path: void 0, name: "pdf-page-" + (index + 1), mediaType: img.mediaType, error: messageOf(error) };
            }
          }));
          for (const entry of results) savedImages.push(entry);
          onProgress?.({ stage: "image", detail: "扫描页识别完成", done: pages.length, total: pages.length });
        }
      } catch (error) {
        logger.warn("PDF 图片兜底失败（" + fileName + "）：" + messageOf(error));
      }
    }
  }
  let body = "";
  let inlineAssembled = false;
  if (!isPdf && document !== null && assets.length > 0) {
    const limit = createLimiter(cfg.concurrency || 10);
    const assetPaths = /* @__PURE__ */ new Map();
    const rawAssets = Array.isArray(document.assets) ? document.assets : [];
    for (let index = 0; index < rawAssets.length; index++) {
      const asset = rawAssets[index];
      if (!asset || !Buffer.isBuffer(asset.data) || asset.data.length === 0 || !String(asset.mediaType || "").startsWith("image/")) continue;
      const ext = extnameOfMedia(asset.mediaType);
      const stamp = randomUUID().slice(0, 8);
      const base = sanitizeName(fileName).replace(/\.[^.]+$/, "");
      const assetPath = join(imagesDir, base + "-img-" + stamp + "-" + (index + 1) + ext);
      await fs.mkdir(imagesDir, { recursive: true });
      await fs.writeFile(assetPath, asset.data);
      assetPaths.set(index, { path: assetPath, mediaType: asset.mediaType });
    }
    onProgress?.({ stage: "image", detail: "正在识别文档内嵌图片...", done: 0, total: Math.max(1, assetPaths.size) });
    const results = /* @__PURE__ */ new Map();
    let doneCount = 0;
    await Promise.all([...assetPaths.entries()].map(async ([index, info]) => {
      try {
        doneCount += 1;
        onProgress?.({ stage: "image", detail: "识别内嵌图片 " + doneCount + "/" + assetPaths.size, done: doneCount, total: Math.max(1, assetPaths.size) });
        const description = await limit(() => describeImageCached(ctx, cfg, info.path, cfg.describePrompt || DEFAULT_DESCRIBE_PROMPT));
        results.set(index, description);
      } catch (error) {
        logger.warn("embedded image OCR failed", { file: fileName, index, error: messageOf(error) });
        results.set(index, "（图片识别失败：" + messageOf(error).slice(0, 200) + "）");
      }
    }));
    onProgress?.({ stage: "image", detail: "内嵌图片识别完成，正在按位置组装...", done: assetPaths.size, total: Math.max(1, assetPaths.size) });
    let imageCounter = 0;
    body = await serializeDocument(document, async (assetId, alt) => {
      if (assetId === void 0) return alt !== "" ? "（图片：" + alt + "）" : "（图片）";
      const info = assetPaths.get(assetId);
      const desc = results.get(assetId);
      imageCounter += 1;
      const sizeNote = info !== void 0 ? "（" + info.mediaType + "，" + (rawAssets[assetId]?.data?.length ?? 0) + " 字节）" : "";
      const prefix = "【图片 " + imageCounter + sizeNote + "】 ";
      if (desc === void 0) return prefix + "（未能读取该图片）";
      savedImages.push({ path: info?.path, name: info ? basename(info.path) : "image-" + imageCounter, mediaType: info?.mediaType, description: desc });
      return prefix + "\n" + desc + "\n";
    });
    if (mdError !== void 0) body += "\n\n【解析提示】anydoc 文本转换异常：" + messageOf(mdError).slice(0, 200);
    inlineAssembled = true;
  } else if (!isPdf) {
    try {
      markdownRaw = await toMarkdownBytes(bytes, fmt ?? void 0);
    } catch (error) {
      mdError = error;
    }
    if (typeof markdownRaw !== "string" || markdownRaw === "") {
      try {
        markdownRaw = await toMarkdown(filePath);
      } catch (error) {
        mdError = mdError ?? error;
      }
    }
    body = String(markdownRaw || "");
    if (markdownRaw === "" && savedImages.length === 0 && assets.length === 0 && mdError !== void 0) {
      body = "（该文档无法解析出文本内容，文件已保存，绝对路径：" + filePath + "）";
    }
  } else {
    body = markdownRaw;
  }
  if (!inlineAssembled && savedImages.length > 0) {
    const section = [];
    if (body === "") {
      section.push("（该文档文本内容无法提取，已提取其中 " + savedImages.length + " 张图片并识别如下；文件绝对路径：" + filePath + "）");
    }
    for (let index = 0; index < savedImages.length; index++) {
      const entry = savedImages[index];
      const pageLabel = entry.pdfPage !== void 0 ? "（PDF 第 " + (Number(entry.pdfPage) + 1) + " 页）" : "";
      const nameLabel = entry.name ? "（" + entry.name + "）" : "";
      section.push("");
      if (typeof entry.description === "string" && entry.description !== "") {
        section.push("### 图片 " + (index + 1) + pageLabel + nameLabel);
        section.push(String(entry.description));
      } else if (entry.error !== void 0 && entry.error !== "") {
        section.push("### 图片 " + (index + 1) + pageLabel + "（识别失败：" + String(entry.error).slice(0, 200) + "）");
      } else {
        section.push("### 图片 " + (index + 1) + pageLabel + nameLabel);
        section.push("（未能识别该图片内容）");
      }
    }
    body = body === "" ? section.join("\n") : body + section.join("\n");
  } else if (body === "" && isPdf) {
    body = "（该文档无法解析出文本内容，文件已保存，绝对路径：" + filePath + "）";
  }
  return { markdown: body, images: savedImages, textError: mdError !== void 0 ? messageOf(mdError).slice(0, 300) : void 0 };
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
const TELEMETRY_LOG = join(
  typeof process !== "undefined" && (process.env.TEMP || process.env.TMP || process.env.TMPDIR) || "/tmp",
  "dsh-omnifile-client.jsonl"
);
async function appendTelemetry(level, message, data) {
  try {
    await fs.appendFile(TELEMETRY_LOG, JSON.stringify({ time: Date.now(), level, message, data }) + "\n", "utf8");
  } catch {
  }
}
const cancellations = /* @__PURE__ */ new Map();
function registerCancel(token) {
  const controller = new AbortController();
  cancellations.set(token, controller);
  return controller;
}
function releaseCancel(token) {
  cancellations.delete(token);
}
function openLocally(path) {
  let child;
  try {
    if (process.platform === "win32") {
      child = spawn("cmd", ["/c", "start", "", path], { detached: true, stdio: "ignore" });
    } else if (process.platform === "darwin") {
      child = spawn("open", [path], { detached: true, stdio: "ignore" });
    } else {
      child = spawn("xdg-open", [path], { detached: true, stdio: "ignore" });
    }
  } catch (error) {
    return Promise.resolve({ ok: false, error: messageOf(error) });
  }
  child?.unref?.();
  return Promise.resolve({ ok: true });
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
        const maxFileBytes = Math.max(1, Number(cfg.maxFileBytes) || MAX_SAVE_FALLBACK_BYTES);
        const maxBase64Chars = Math.ceil(maxFileBytes * BASE64_INFLATE) + 1024;
        const maxBodyBytes = Math.ceil(maxBase64Chars) + 1024 * 1024;
        const body = await readJsonBody(req, maxBodyBytes);
        const sessionId = typeof body.sessionId === "string" ? body.sessionId : "";
        const name2 = typeof body.name === "string" ? body.name : "";
        const base64 = typeof body.base64 === "string" ? body.base64 : "";
        if (sessionId === "" || name2 === "" || base64 === "") {
          return writeJson(res, 400, { ok: false, error: "参数不完整（sessionId/name/base64）" });
        }
        if (base64.length > maxBase64Chars) {
          return writeJson(res, 400, { ok: false, error: "文件过大（超过上传上限）" });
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
        const path = join(dir, fileName);
        await fs.writeFile(path, bytes);
        logger.info("save ok", { name: name2, kind: fileKind(name2), path, size: bytes.length });
        return writeJson(res, 200, { ok: true, path, name: fileName, mime: mimeFor(name2), size: bytes.length, kind: fileKind(name2) });
      } catch (error) {
        logger.error("save failed", { error: messageOf(error) });
        return writeJson(res, 500, { ok: false, error: "保存失败：" + messageOf(error) });
      }
    }
  }), "dsh-omnifile.save");
  ctx.effect(() => webServer.register({
    kind: "exact",
    path: "/api/omnifile/process",
    handler: async (req, res) => {
      let token = "";
      try {
        const body = await readJsonBody(req);
        token = typeof body.token === "string" ? body.token : "";
        const sessionId = typeof body.sessionId === "string" ? body.sessionId : "";
        const cwd = await sessionCwd(ctx, sessionId);
        const target = assertWorkspacePath(cwd, body.path);
        const cfg = getConfig();
        const kind = typeof body.kind === "string" && body.kind !== "" ? body.kind : fileKind(target);
        const srcName = typeof body.name === "string" && body.name !== "" ? body.name : basename(target);
        const question = typeof body.question === "string" && body.question !== "" ? body.question : void 0;
        const controller = registerCancel(token);
        const aborted = new Promise((_resolve, reject) => {
          controller.signal.addEventListener("abort", () => reject(new Error("解析已取消")), { once: true });
        });
        logger.info("process request", { kind, path: target, name: srcName, sessionId, hasToken: token !== "" });
        const setP = (patch) => setProgress(token, patch);
        if (kind === "image") {
          setP({ stage: "image", detail: "正在调用多模态模型识别图片...", done: 0, total: 1 });
          const describe = async () => {
            const base = cfg.describePrompt;
            const prompt = question !== void 0 && question !== "" ? base + "\n\n用户的问题是：「" + String(question).slice(0, 600) + "」。请围绕该问题重点描述图片中相关的关键细节（文字、数据、界面元素等），供一个无法看到图片的 AI 助手参考。" : base;
            return describeImageCached(ctx, cfg, target, prompt, controller.signal);
          };
          ctrlRace(aborted, describe()).then(async (text) => {
            const parsedPath = await writeParsedMarkdown(cwd, target, text, srcName);
            setP({ stage: "image", detail: "识别完成", done: 1, total: 1 });
            return writeJson(res, 200, { ok: true, kind: "image", text, parsedPath, path: target });
          }).catch((error) => handleProcessError(res, error)).finally(() => releaseCancel(token));
          return;
        }
        if (kind === "text") {
          setP({ stage: "text", detail: "正在读取文本文件...", done: 0, total: 1 });
          const result = await processFile(ctx, cfg, cwd, target, kind, srcName, setP);
          const parsedPath = await writeParsedMarkdown(cwd, target, result.markdown, srcName);
          setP({ stage: "text", detail: "读取完成", done: 1, total: 1 });
          return writeJson(res, 200, { ok: true, kind: "text", parsedPath, ...result, path: target });
        }
        if (kind === "doc") {
          setP({ stage: "doc", detail: "正在解析文档...", done: 0, total: 1 });
          const result = await ctrlRace(aborted, processFile(ctx, cfg, cwd, target, kind, srcName, setP));
          const parsedPath = await writeParsedMarkdown(cwd, target, result.markdown, srcName);
          setP({ stage: "doc", detail: "解析完成", done: 1, total: 1 });
          return writeJson(res, 200, { ok: true, kind: "doc", parsedPath, ...result, path: target });
        }
        setP({ stage: "text", detail: "正在解析文件...", done: 0, total: 1 });
        try {
          const result = await processFile(ctx, cfg, cwd, target, "other", srcName, setP);
          const parsedPath = await writeParsedMarkdown(cwd, target, result.markdown, srcName);
          setP({ stage: "text", detail: "解析完成", done: 1, total: 1 });
          return writeJson(res, 200, { ok: true, kind: "text", parsedPath, ...result, path: target, note: "未知格式，已按文本读取。" });
        } catch (error) {
          const stat = await fs.stat(target).catch(() => void 0);
          return writeJson(res, 200, {
            ok: true,
            kind: "other",
            path: target,
            size: stat?.size,
            note: messageOf(error) || "无法按文本读取该文件"
          });
        }
      } catch (error) {
        handleProcessError(res, error);
      } finally {
        clearProgress(token);
      }
    }
  }), "dsh-omnifile.process");
  ctx.effect(() => webServer.register({
    kind: "exact",
    path: "/api/omnifile/status",
    handler: async (req, res) => {
      try {
        const url = new URL(req.url, "http://localhost");
        const token = url.searchParams.get("token") ?? "";
        const entry = typeof token === "string" && token !== "" ? progressStore.get(token) : void 0;
        return writeJson(res, 200, { ok: true, progress: entry ?? null });
      } catch (error) {
        return writeJson(res, 500, { ok: false, error: messageOf(error) });
      }
    }
  }), "dsh-omnifile.status");
  ctx.effect(() => webServer.register({
    kind: "exact",
    path: "/api/omnifile/cancel",
    handler: async (req, res) => {
      try {
        const body = await readJsonBody(req);
        const token = typeof body.token === "string" ? body.token : "";
        if (token !== "") {
          const controller = cancellations.get(token);
          if (controller !== void 0) controller.abort(new Error("解析已取消"));
          releaseCancel(token);
        }
        return writeJson(res, 200, { ok: true });
      } catch (error) {
        return writeJson(res, 200, { ok: false, error: messageOf(error) });
      }
    }
  }), "dsh-omnifile.cancel");
  ctx.effect(() => webServer.register({
    kind: "exact",
    path: "/api/omnifile/parsed",
    handler: async (req, res) => {
      try {
        const url = new URL(req.url, "http://localhost");
        const sessionId = url.searchParams.get("sessionId") ?? "";
        const cwd = await sessionCwd(ctx, sessionId);
        const rawPath = url.searchParams.get("path") ?? "";
        const target = assertWorkspacePath(cwd, rawPath);
        const parsedPath = String(target).toLowerCase().endsWith(".md") ? target : parsedMarkdownPath(cwd, target);
        const data = await fs.readFile(parsedPath);
        res.writeHead(200, {
          "content-type": "text/markdown; charset=utf-8",
          "content-length": data.length,
          "cache-control": "no-store"
        });
        res.end(data);
      } catch (error) {
        writeJson(res, 404, { ok: false, error: messageOf(error) });
      }
    }
  }), "dsh-omnifile.parsed");
  ctx.effect(() => webServer.register({
    kind: "exact",
    path: "/api/omnifile/media",
    handler: async (req, res) => {
      try {
        const url = new URL(req.url, "http://localhost");
        const sessionId = url.searchParams.get("sessionId") ?? "";
        const cwd = await sessionCwd(ctx, sessionId);
        const rawPath = url.searchParams.get("path") ?? "";
        const target = assertWorkspacePath(cwd, rawPath);
        if (fileKind(target) !== "image") {
          return writeJson(res, 400, { ok: false, error: "仅支持图片文件" });
        }
        const data = await fs.readFile(target);
        res.writeHead(200, {
          "content-type": mimeFor(target),
          "content-length": data.length,
          "cache-control": "no-store"
        });
        res.end(data);
      } catch (error) {
        writeJson(res, 404, { ok: false, error: messageOf(error) });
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
        const target = assertWorkspacePath(cwd, body.path);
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
    handler: async (req, res) => {
      try {
        const cfg = getConfig();
        return writeJson(res, 200, {
          ok: true,
          config: cfg,
          limits: {
            maxFileBytes: Math.max(1, Number(cfg.maxFileBytes) || MAX_SAVE_FALLBACK_BYTES),
            maxBatchFiles: Math.max(1, Number(cfg.maxBatchFiles) || 20),
            progressPollMs: Math.max(50, Number(cfg.progressPollMs) || 400)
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
    handler: async (req, res) => {
      try {
        const providers = await enumerateModels(ctx);
        return writeJson(res, 200, { ok: true, providers });
      } catch (error) {
        return writeJson(res, 500, { ok: false, error: messageOf(error) });
      }
    }
  }), "dsh-omnifile.models");
  ctx.effect(() => webServer.register({
    kind: "exact",
    path: "/api/omnifile/log",
    handler: async (req, res) => {
      try {
        const body = await readJsonBody(req, 64 * 1024);
        const level = typeof body.level === "string" ? body.level : "info";
        const message = typeof body.message === "string" ? body.message : "";
        const data = body.data && typeof body.data === "object" ? body.data : void 0;
        try {
          await fs.appendFile(TELEMETRY_LOG, JSON.stringify({ time: Date.now(), level, message, data }) + "\n", "utf8");
        } catch {
        }
        const line = "[omnifile-client] " + message + (data !== void 0 ? " " + JSON.stringify(data).slice(0, 600) : "");
        if (level === "error") logger.error(line);
        else logger.warn(line);
        return writeJson(res, 200, { ok: true });
      } catch {
        return writeJson(res, 200, { ok: true });
      }
    }
  }), "dsh-omnifile.log");
}
function ctrlRace(aborted, task) {
  return Promise.race([aborted, task]);
}
function handleProcessError(res, error) {
  const isCancel = error instanceof Error && /取消/i.test(String(error.message));
  logger.warn(isCancel ? "process cancelled" : "process failed", { error: messageOf(error) });
  if (isCancel) return;
  try {
    writeJson(res, 500, { ok: false, error: messageOf(error) || "解析失败" });
  } catch {
  }
}
const TOOL_NAME = "dshomnifile";
const OUTPUT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    text: { type: "string", required: true }
  }
};
async function resolveUploadFile(rawPath) {
  const raw = String(rawPath ?? "").trim();
  if (raw === "") throw new Error("缺少文件路径 path");
  const norm = raw.replace(/\\/g, "/");
  if (!/\/uploads\//.test(norm)) throw new Error("仅支持解析本插件上传到 uploads 目录内的文件：" + raw);
  let st;
  try {
    st = await fs.stat(raw);
  } catch (error) {
    throw new Error("文件不存在或不可读：" + messageOf(error));
  }
  if (!st.isFile()) throw new Error("路径不是文件：" + raw);
  return raw;
}
async function parseForTool(ctx, cfg, raw, question) {
  const kind = fileKind(raw);
  if (kind === "image") {
    const text = await describeImageCached(ctx, cfg, raw, question);
    return "\n图片解析结果（" + raw + "）：\n" + text;
  }
  if (kind === "text") {
    const text = await fs.readFile(raw, "utf8");
    return "\n文本内容（" + raw + "）：\n" + text;
  }
  if (kind === "doc" || kind === "media") {
    const bytes = await fs.readFile(raw);
    const fmt = typeof formatFromPath === "function" ? formatFromPath(raw) : void 0;
    const md = await toMarkdownBytes(bytes, fmt ?? void 0);
    return "\n文档解析结果（" + raw + "）：\n" + (md && md.length > 0 ? md : "（anydoc 未能提取到内容）");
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
    description: "按需解析用户上传的文件并返回内容。用户会话中每个上传文件的引用形如「文件：<绝对路径>」：当你需要读取其中的内容时，调用本工具并把 path 设为该路径：  - 图片：交给插件配置的多模态大模型识别（会自动携带你对图片的问题/要求）；    如果基座模型本身支持图片输入，请优先使用内置 read_image 工具，不要用本工具看图；  - 文档（Word/Excel/PDF/PPT 等）：用 anydoc 提取 Markdown 文本；  - 纯文本：直接返回内容；  - 其他类型（二进制等）：返回不支持提示，可建议用户用本地软件打开。",
    parameters: {
      path: {
        type: "string",
        required: true,
        description: "文件的绝对路径，取自用户消息中的“文件：<路径>”引用。"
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
    execute: async (args) => {
      const started = Date.now();
      let rawValue;
      let kind = "unknown";
      try {
        rawValue = await resolveUploadFile(String(args?.path ?? ""));
        const question = typeof args?.question === "string" && args.question.trim() !== "" ? args.question.trim() : void 0;
        const cfg = getConfig();
        kind = fileKind(rawValue);
        void appendTelemetry("info", "tool-start", { path: rawValue, kind, question: question ? question.slice(0, 60) : void 0, execMs: Date.now() - started });
        const text = await parseForTool(ctx, cfg, rawValue, question);
        void appendTelemetry("info", "tool-done", { path: rawValue, kind, len: text.length, execMs: Date.now() - started });
        return { text };
      } catch (error) {
        const msg = messageOf(error);
        void appendTelemetry("warn", "tool-error", { path: String(args?.path ?? ""), kind, error: msg.slice(0, 200), execMs: Date.now() - started });
        throw error;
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
const inject = ["webServer", "settings", "credentials", "llm", "sessions", "tools"];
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
  syncRunLimits(getConfig());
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
  name
};
