// desktop/src/main.jsx
import { KEYBINDS_AREA, PALETTE_AREA, ROUTES_AREA, SIDEBAR_NAV_AREA, host, useValue } from "@hermes/plugin-sdk";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

// desktop/src/helpers.js
var DEFAULT_EXTENSIONS = [
  ".txt",
  ".md",
  ".rst",
  ".html",
  ".htm",
  ".tex",
  ".org",
  ".adoc",
  ".pdf",
  ".docx",
  ".odt",
  ".rtf",
  ".epub",
  ".fb2"
];
var PROVIDER_IDS = ["openrouter", "opencode_go"];
var PROVIDER_DEFAULTS = {
  openrouter: {
    label: "OpenRouter",
    base_url: "https://openrouter.ai/api/v1",
    model_id: "z-ai/glm-5.3-flash"
  },
  opencode_go: {
    label: "OpenCode Go",
    base_url: "https://opencode.ai/inference/go/openai/v1",
    model_id: "glm-5.3-flash"
  }
};
var OPERATIONS = [
  { id: "summarize", label: "Summarize" },
  { id: "translate", label: "Translate" },
  { id: "proofread", label: "Proofread" },
  { id: "analyze", label: "Analyze" },
  { id: "research", label: "Research" },
  { id: "suggest", label: "Suggest topics" }
];
var OPERATION_LABELS = Object.fromEntries(OPERATIONS.map((op) => [op.id, op.label]));
var TARGET_RATIOS = [
  { value: "5x", label: "5×" },
  { value: "10x", label: "10×" },
  { value: "20x", label: "20×" }
];
var LANGUAGES = [
  { value: "auto", label: "Auto" },
  { value: "en", label: "English" },
  { value: "de", label: "Deutsch" }
];
var PASTE_OPERATIONS = ["summarize", "analyze", "research", "suggest"];
var ValidationError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "ValidationError";
  }
};
function operationLabel(operation) {
  return OPERATION_LABELS[operation] || String(operation || "");
}
function languageLabel(language) {
  const item = LANGUAGES.find((lang) => lang.value === language);
  return item ? item.label : String(language || "auto");
}
function stepLabel(step) {
  if (!step) return "";
  if (step === "analysis") return "Analysis";
  if (step === "research") return "Research";
  if (step === "translate") return "Translate";
  if (step === "proofread") return "Proofread";
  if (step === "suggest") return "Suggest topics";
  return String(step);
}
function statusLabel(status) {
  const labels = {
    queued: "Queued",
    running: "Running",
    ok: "OK",
    skipped: "Skipped",
    error: "Error",
    cancelled: "Cancelled",
    completed: "Completed",
    failed: "Failed",
    interrupted: "Interrupted"
  };
  return labels[status] || String(status || "");
}
function entryTargets(entry) {
  if (!entry) return [];
  if (entry.operation === "summarize") {
    const targets = Array.isArray(entry.targets) ? entry.targets : [];
    return entry.analyze ? [...targets, "Analysis"] : targets;
  }
  if (entry.operation === "translate") return [languageLabel(entry.language)];
  if (entry.operation === "research") return ["Deep research"];
  if (entry.operation === "analyze") return ["Analysis"];
  if (entry.operation === "suggest") return ["Topics"];
  if (entry.operation === "proofread") return ["Proofread"];
  return [];
}
function formatEntryTargets(entry) {
  const targets = entryTargets(entry);
  return targets.length ? targets.join(" · ") : "—";
}
var GENERATED_PATTERNS = [
  /\.(?:5|10|20)x\.md$/i,
  /\.\d+w\.md$/i,
  /\.analysis\.md$/i,
  /\.research\.md$/i,
  /\.(?:en|de)\.md$/i,
  /\.proofread\.md$/i,
  /\.draft\.md$/i,
  /^\d{4}-\d{2}-\d{2}-\d{3,}\.(?:md|txt)$/i
];
function isGeneratedOutput(name) {
  const text = String(name || "");
  return GENERATED_PATTERNS.some((pattern) => pattern.test(text));
}
function extensionOf(name) {
  const text = String(name || "");
  const index = text.lastIndexOf(".");
  return index > 0 ? text.slice(index).toLowerCase() : "";
}
function normalizeExtensions(extensions) {
  const list = Array.isArray(extensions) && extensions.length ? extensions : DEFAULT_EXTENSIONS;
  return new Set(list.map((ext) => String(ext || "").toLowerCase().startsWith(".") ? String(ext).toLowerCase() : `.${String(ext || "").toLowerCase()}`));
}
function isEligibleSourceFile(name, extensions) {
  if (isGeneratedOutput(name)) return false;
  return normalizeExtensions(extensions).has(extensionOf(name));
}
function joinFolderPath(folderPath, relativePath) {
  const base = String(folderPath || "").replace(/\/+$/, "");
  const rel = String(relativePath || "").replace(/^\/+/, "");
  if (!base) return rel;
  return rel ? `${base}/${rel}` : base;
}
function parseUrlList(text) {
  const tokens = String(text || "").trim().split(/\s+/).filter(Boolean);
  const urls = [];
  const invalid = [];
  for (const token of tokens) {
    try {
      const parsed = new URL(token);
      if ((parsed.protocol === "http:" || parsed.protocol === "https:") && parsed.hostname) {
        urls.push(token);
      } else {
        invalid.push(token);
      }
    } catch {
      invalid.push(token);
    }
  }
  return { urls, invalid };
}
function parseYouTubeList(text) {
  const tokens = String(text || "").trim().split(/\s+/).filter(Boolean);
  const refs = [];
  const invalid = [];
  for (const token of tokens) {
    if (/^[A-Za-z0-9_-]{11}$/.test(token)) {
      refs.push(token);
      continue;
    }
    try {
      const parsed = new URL(token);
      const host2 = parsed.hostname.toLowerCase();
      const isYouTube = host2 === "youtu.be" || host2 === "youtube.com" || host2.endsWith(".youtube.com") || host2 === "youtube-nocookie.com" || host2.endsWith(".youtube-nocookie.com");
      if ((parsed.protocol === "http:" || parsed.protocol === "https:") && isYouTube) {
        refs.push(token);
      } else {
        invalid.push(token);
      }
    } catch {
      invalid.push(token);
    }
  }
  return { refs, invalid };
}
function parseWordTarget(value) {
  const raw = String(value ?? "").trim();
  if (!raw || raw === "0") {
    return { tag: null, value: 0, error: "" };
  }
  if (!/^\d+$/.test(raw)) {
    return { tag: null, value: null, error: "Word target must be 0 (off) or an integer from 20 to 10000." };
  }
  const number = Number(raw);
  if (!Number.isInteger(number) || number < 20 || number > 1e4) {
    return { tag: null, value: number, error: "Word target must be 0 (off) or an integer from 20 to 10000." };
  }
  return { tag: `${number}w`, value: number, error: "" };
}
function sourceKey(source) {
  if (!source || typeof source !== "object") return "";
  if (source.kind === "file" || source.kind === "folder") return `${source.kind}:${source.path || ""}`;
  if (source.kind === "url") return `url:${source.url || ""}`;
  if (source.kind === "youtube") return `youtube:${source.ref || ""}`;
  if (source.kind === "workdoc") return `workdoc:${source.doc_id || ""}`;
  return `${source.kind || "unknown"}:${JSON.stringify(source)}`;
}
function cleanSource(source) {
  if (!source || typeof source !== "object") throw new ValidationError("Invalid source");
  if (source.kind === "file" || source.kind === "folder") {
    if (typeof source.path !== "string" || !source.path) throw new ValidationError("Local sources need a path");
    return { kind: source.kind, path: source.path };
  }
  if (source.kind === "url") {
    if (typeof source.url !== "string" || !source.url) throw new ValidationError("Web sources need a URL");
    return { kind: "url", url: source.url };
  }
  if (source.kind === "youtube") {
    if (typeof source.ref !== "string" || !source.ref) throw new ValidationError("YouTube sources need a URL or video id");
    return { kind: "youtube", ref: source.ref };
  }
  if (source.kind === "workdoc") {
    if (typeof source.doc_id !== "string" || !source.doc_id) throw new ValidationError("Working document source needs a doc_id");
    const clean = { kind: "workdoc", doc_id: source.doc_id };
    if (typeof source.revision === "string" && source.revision) clean.revision = source.revision;
    return clean;
  }
  throw new ValidationError(`Unknown source kind: ${source.kind}`);
}
function cleanSources(sources) {
  const seen = /* @__PURE__ */ new Set();
  const result = [];
  for (const source of sources || []) {
    const clean = cleanSource(source);
    const key = sourceKey(clean);
    if (!seen.has(key)) {
      seen.add(key);
      result.push(clean);
    }
  }
  return result;
}
function sourceLabel(source) {
  if (!source) return "";
  if (source.kind === "file") return basename(source.path);
  if (source.kind === "folder") return `Folder: ${basename(source.path)}`;
  if (source.kind === "url") return source.url;
  if (source.kind === "youtube") return `YouTube: ${source.ref}`;
  if (source.kind === "workdoc") return `Paste: ${source.title || source.doc_id}`;
  return String(source.kind || "source");
}
function basename(path) {
  const parts = String(path || "").replace(/\\/g, "/").split("/").filter(Boolean);
  return parts.length ? parts[parts.length - 1] : String(path || "");
}
function summarizeSources(sources) {
  const counts = { file: 0, folder: 0, url: 0, youtube: 0, workdoc: 0 };
  const labels = [];
  for (const source of sources || []) {
    if (source && source.kind in counts) counts[source.kind] += 1;
    const label = sourceLabel(source);
    if (label) labels.push(label);
  }
  const parts = [];
  if (counts.file) parts.push(`${counts.file} file${counts.file === 1 ? "" : "s"}`);
  if (counts.folder) parts.push(`${counts.folder} folder${counts.folder === 1 ? "" : "s"}`);
  if (counts.url) parts.push(`${counts.url} URL${counts.url === 1 ? "" : "s"}`);
  if (counts.youtube) parts.push(`${counts.youtube} YouTube`);
  if (counts.workdoc) parts.push(`${counts.workdoc} paste${counts.workdoc === 1 ? "" : "s"}`);
  return { counts, labels, text: parts.join(" · ") || "No sources" };
}
function allowedOperationsFor(hasWorkdoc) {
  return hasWorkdoc ? [...PASTE_OPERATIONS] : OPERATIONS.map((op) => op.id);
}
function buildBatchEntry(input) {
  const value = input || {};
  const operation = value.operation;
  if (!OPERATIONS.some((op) => op.id === operation)) {
    throw new ValidationError(`Unknown operation: ${operation}`);
  }
  const operationSources = Array.isArray(value.sources) ? value.sources.slice() : [];
  const urlParsed = parseUrlList(value.urlText || "");
  if (urlParsed.invalid.length) {
    throw new ValidationError(`Invalid web URL${urlParsed.invalid.length === 1 ? "" : "s"}: ${urlParsed.invalid.join(", ")}`);
  }
  for (const url of urlParsed.urls) operationSources.push({ kind: "url", url });
  const youtubeParsed = parseYouTubeList(value.youtubeText || "");
  if (youtubeParsed.invalid.length) {
    throw new ValidationError(`Invalid YouTube input: ${youtubeParsed.invalid.join(", ")}`);
  }
  for (const ref of youtubeParsed.refs) operationSources.push({ kind: "youtube", ref });
  const workdocId = typeof value.workdocId === "string" ? value.workdocId.trim() : "";
  if (workdocId) {
    const doc = value.workdoc || {};
    operationSources.push({
      kind: "workdoc",
      doc_id: workdocId,
      revision: typeof doc.head_rev === "string" && doc.head_rev ? doc.head_rev : void 0
    });
  }
  const sources = cleanSources(operationSources);
  if (!sources.length) throw new ValidationError("Add at least one source to the entry");
  const hasWorkdoc = sources.some((source) => source.kind === "workdoc");
  const hasWeb = sources.some((source) => source.kind === "url" || source.kind === "youtube");
  if (hasWorkdoc && (operation === "translate" || operation === "proofread")) {
    throw new ValidationError("Paste sources only support Summarize, Analyze, Research, or Suggest topics in the batch. Use the paste editor for quick Translate or Proofread.");
  }
  let destination = null;
  if (typeof value.destination === "string" && value.destination.trim()) {
    destination = value.destination.trim();
    if (!destination.startsWith("/")) {
      throw new ValidationError("Destination must be an absolute folder path");
    }
  }
  let targets = [];
  let analyze = false;
  let language = "auto";
  let instructions = "";
  if (operation === "summarize") {
    const ratios = Array.isArray(value.ratios) ? value.ratios : [];
    for (const ratio of ratios) {
      if (["5x", "10x", "20x"].includes(ratio) && !targets.includes(ratio)) targets.push(ratio);
    }
    const word = parseWordTarget(value.wordTarget);
    if (word.error) throw new ValidationError(word.error);
    if (word.tag && !targets.includes(word.tag)) targets.push(word.tag);
    analyze = Boolean(value.analyze);
    if (!targets.length && !analyze) {
      throw new ValidationError("Summarize needs at least one length target or Intelligence analysis");
    }
    if (hasWorkdoc && !destination) {
      throw new ValidationError("Paste summary and analysis jobs need a destination folder");
    }
    if (hasWeb && !destination) {
      throw new ValidationError("Web and YouTube jobs need a destination folder for captures");
    }
  } else if (operation === "analyze") {
    if ((hasWorkdoc || hasWeb) && !destination) {
      throw new ValidationError("Web, YouTube, and paste analysis jobs need a destination folder");
    }
  } else if (operation === "research") {
    instructions = String(value.instructions || "").trim();
    if (!instructions) throw new ValidationError("Deep research needs non-empty instructions");
    if (!destination) throw new ValidationError("Deep research needs a destination folder");
  } else if (operation === "suggest") {
    if (hasWeb && !destination) {
      throw new ValidationError("Web and YouTube jobs need a destination folder");
    }
  } else if (operation === "translate") {
    if (!["auto", "en", "de"].includes(value.language)) {
      throw new ValidationError("Translation language must be auto, en or de");
    }
    language = value.language;
    if (hasWeb && !destination) {
      throw new ValidationError("Web and YouTube jobs need a destination folder for captures");
    }
  } else if (operation === "proofread") {
    if (hasWeb && !destination) {
      throw new ValidationError("Web and YouTube jobs need a destination folder for captures");
    }
  }
  return {
    operation,
    sources,
    targets,
    analyze: operation === "summarize" ? analyze : false,
    language: operation === "translate" ? language : "auto",
    instructions: operation === "research" ? instructions : "",
    destination
  };
}
function draftFromSettings(settings) {
  const source = settings || {};
  const providers = {};
  for (const id of PROVIDER_IDS) {
    const profile = source.providers && source.providers[id] || {};
    const defaults = PROVIDER_DEFAULTS[id];
    providers[id] = {
      label: typeof profile.label === "string" ? profile.label : defaults.label,
      base_url: typeof profile.base_url === "string" ? profile.base_url : defaults.base_url,
      model_id: typeof profile.model_id === "string" ? profile.model_id : defaults.model_id,
      api_key: "",
      clear_api_key: false,
      api_key_present: Boolean(profile.api_key_present),
      api_key_masked: typeof profile.api_key_masked === "string" ? profile.api_key_masked : ""
    };
  }
  return {
    active_provider: source.active_provider === "opencode_go" ? "opencode_go" : "openrouter",
    providers,
    exa_api_key: "",
    clear_exa_api_key: false,
    exa_api_key_present: Boolean(source.exa_api_key_present),
    exa_api_key_masked: typeof source.exa_api_key_masked === "string" ? source.exa_api_key_masked : "",
    context_window_tokens: source.context_window_tokens == null ? "32000" : String(source.context_window_tokens),
    ratio_tolerance_pct: source.ratio_tolerance_pct == null ? "15" : String(source.ratio_tolerance_pct),
    max_ratio_retries: source.max_ratio_retries == null ? "2" : String(source.max_ratio_retries),
    request_timeout_sec: source.request_timeout_sec == null ? "300" : String(source.request_timeout_sec),
    hermes_command: typeof source.hermes_command === "string" ? source.hermes_command : "hermes"
  };
}
function integerOrRaw(value) {
  const text = String(value ?? "").trim();
  if (/^-?\d+$/.test(text)) return Number(text);
  return text;
}
function buildSettingsPayload(draft) {
  const value = draft || {};
  const providers = {};
  for (const id of PROVIDER_IDS) {
    const profile = value.providers && value.providers[id] || {};
    const clean = {
      label: String(profile.label ?? ""),
      base_url: String(profile.base_url ?? ""),
      model_id: String(profile.model_id ?? "")
    };
    const newKey = typeof profile.api_key === "string" ? profile.api_key : "";
    if (newKey !== "") clean.api_key = newKey;
    if (profile.clear_api_key) clean.clear_api_key = true;
    providers[id] = clean;
  }
  const payload = {
    active_provider: value.active_provider === "opencode_go" ? "opencode_go" : "openrouter",
    context_window_tokens: integerOrRaw(value.context_window_tokens),
    ratio_tolerance_pct: integerOrRaw(value.ratio_tolerance_pct),
    max_ratio_retries: integerOrRaw(value.max_ratio_retries),
    request_timeout_sec: integerOrRaw(value.request_timeout_sec),
    hermes_command: String(value.hermes_command ?? ""),
    providers
  };
  const exaKey = typeof value.exa_api_key === "string" ? value.exa_api_key : "";
  if (exaKey !== "") payload.exa_api_key = exaKey;
  if (value.clear_exa_api_key) payload.clear_exa_api_key = true;
  return payload;
}
function tryParseJsonObject(text) {
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}
function parseEmbeddedJson(text) {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  return tryParseJsonObject(text.slice(start, end + 1));
}
function parseApiError(error) {
  const info = { status: null, code: null, headRev: null, message: "" };
  const seen = /* @__PURE__ */ new Set();
  const setStatus = (value) => {
    if (info.status != null) return;
    if (typeof value === "number" && Number.isFinite(value)) info.status = value;
    else if (typeof value === "string" && /^\d{3}$/.test(value.trim())) info.status = Number(value.trim());
  };
  const setCode = (value) => {
    if (!info.code && typeof value === "string" && value.trim()) info.code = value.trim();
  };
  const setHead = (value) => {
    if (!info.headRev && typeof value === "string" && value.trim()) info.headRev = value.trim();
  };
  const setMessage = (value) => {
    if (!info.message && typeof value === "string" && value.trim()) info.message = value.trim();
  };
  const visit = (value, depth) => {
    if (value == null || depth > 5) return;
    if (typeof value === "string") {
      const text = value.trim();
      if (!text) return;
      const statusMatch = text.match(/^(?:HTTP\s+)?(\d{3})\s*:/i) || text.match(/^HTTP\s+(\d{3})\b/i);
      if (statusMatch) setStatus(statusMatch[1]);
      const parsed = tryParseJsonObject(text) || parseEmbeddedJson(text);
      if (parsed) {
        visit(parsed, depth + 1);
        if (!info.message) setMessage(text);
      } else {
        setMessage(text);
      }
      return;
    }
    if (typeof value !== "object") return;
    if (seen.has(value)) return;
    seen.add(value);
    setStatus(value.status);
    setStatus(value.statusCode);
    if (typeof value.code === "string") setCode(value.code);
    setHead(value.head_rev);
    setHead(value.headRev);
    if (value.detail !== void 0) visit(value.detail, depth + 1);
    if (value.error !== void 0) visit(value.error, depth + 1);
    if (value.body !== void 0) visit(value.body, depth + 1);
    if (value.data !== void 0) visit(value.data, depth + 1);
    if (value.payload !== void 0) visit(value.payload, depth + 1);
    if (value.response !== void 0) {
      if (value.response && typeof value.response === "object") setStatus(value.response.status);
      visit(value.response, depth + 1);
    }
    if (value.cause !== void 0) visit(value.cause, depth + 1);
    if (value.message !== void 0) visit(value.message, depth + 1);
  };
  visit(error, 0);
  if (!info.message) {
    if (typeof error === "string" && error.trim()) info.message = error.trim();
    else info.message = "Request failed";
  }
  return info;
}
function errorMessage(error) {
  return parseApiError(error).message;
}
function mergeLogEntries(existing, incoming, cursor = 0, cap = 500) {
  const base = Array.isArray(existing) ? existing : [];
  const known = new Set(base.map((line) => line && line.seq));
  const fresh = [];
  for (const line of Array.isArray(incoming) ? incoming : []) {
    if (!line || typeof line.seq !== "number") continue;
    if (line.seq <= cursor || known.has(line.seq)) continue;
    known.add(line.seq);
    fresh.push(line);
  }
  fresh.sort((a, b) => a.seq - b.seq);
  const merged = base.concat(fresh);
  const lines = merged.length > cap ? merged.slice(merged.length - cap) : merged;
  const nextCursor = fresh.length ? fresh[fresh.length - 1].seq : cursor;
  return { lines, cursor: nextCursor, added: fresh.length };
}
function outputLabel(output) {
  const text = String(output || "");
  if (text.startsWith("workdoc:")) {
    const [, docId = "", rev = ""] = text.split(":");
    return `Working document ${docId}${rev ? ` @ ${rev}` : ""}`;
  }
  return text;
}
function isRevealablePath(value) {
  return typeof value === "string" && value.startsWith("/");
}

// desktop/src/styles.js
var CSS = `
.ck-root{
  --ck-bg:var(--ui-bg-editor,var(--ui-bg-chrome,var(--ui-bg-secondary)));
  --ck-panel:var(--ui-bg-secondary,var(--ui-bg-tertiary));
  --ck-panel-2:var(--ui-bg-tertiary,var(--ui-bg-secondary));
  --ck-border:var(--ui-stroke-secondary,var(--dt-border,var(--ui-border)));
  --ck-border-strong:var(--ui-stroke-primary,var(--ck-border));
  --ck-text:var(--ui-text-primary);
  --ck-text-2:var(--ui-text-secondary);
  --ck-text-3:var(--ui-text-tertiary);
  --ck-accent:var(--ui-accent,var(--ui-text-primary));
  --ck-danger:var(--ui-red,var(--dt-destructive,var(--ui-text-primary)));
  --ck-success:var(--ui-green,var(--ui-accent));
  --ck-warning:var(--ui-status-warning,var(--ui-orange,var(--ui-accent)));
  --ck-hover:var(--ui-control-hover-background,var(--ui-bg-tertiary));
  --ck-mono:var(--font-mono,ui-monospace,SFMono-Regular,Menlo,Consolas,monospace);
  display:flex;flex-direction:column;gap:12px;box-sizing:border-box;
  width:100%;height:100%;min-height:0;flex:1 1 auto;overflow:auto;
  padding:14px;color:var(--ck-text);background:var(--ck-bg);
  font-family:var(--ui-font-sans,system-ui,-apple-system,"Segoe UI",sans-serif);
  font-size:13px;line-height:1.45;
}
.ck-root *,.ck-modal-backdrop *{box-sizing:border-box}
.ck-root.ck-settings-page{height:auto;min-height:0;overflow:visible;padding:0;background:none}
.ck-root[data-narrow="true"] .ck-columns,.ck-root[data-narrow="true"] .ck-composer-grid,.ck-root[data-narrow="true"] .ck-settings-grid{grid-template-columns:1fr}
.ck-root :focus-visible,.ck-modal-backdrop :focus-visible{outline:2px solid var(--ck-accent);outline-offset:2px}
.ck-header{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;flex-wrap:wrap}
.ck-title-wrap{display:flex;flex-direction:column;gap:4px;min-width:0}
.ck-title{margin:0;font-size:19px;line-height:1.2;font-weight:650;letter-spacing:-0.01em}
.ck-subtitle{margin:0;color:var(--ck-text-3);font-size:12px}
.ck-toolbar{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.ck-chips{display:flex;align-items:center;gap:5px;flex-wrap:wrap}
.ck-chip{display:inline-flex;align-items:center;gap:4px;max-width:100%;
  border:1px solid var(--ck-border);background:var(--ck-panel);color:var(--ck-text-2);
  border-radius:999px;padding:2px 8px;font-size:11px;line-height:1.5;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ck-chip[data-tone="ok"]{color:var(--ck-success);border-color:var(--ck-success)}
.ck-chip[data-tone="warn"]{color:var(--ck-warning);border-color:var(--ck-warning)}
.ck-chip[data-tone="error"]{color:var(--ck-danger);border-color:var(--ck-danger)}
.ck-chip[data-tone="accent"]{color:var(--ck-accent);border-color:var(--ck-accent)}
.ck-btn{display:inline-flex;align-items:center;justify-content:center;gap:5px;
  min-height:29px;padding:5px 10px;border-radius:6px;border:1px solid var(--ck-border);
  background:var(--ck-panel-2);color:var(--ck-text);font:inherit;font-size:12px;font-weight:500;
  cursor:pointer;white-space:nowrap}
.ck-btn:hover:not(:disabled){background:var(--ck-hover)}
.ck-btn:disabled{opacity:.48;cursor:not-allowed}
.ck-btn[data-variant="primary"]{background:var(--ui-bg-primary,var(--ck-accent));border-color:var(--ck-accent);color:var(--ui-text-primary)}
.ck-btn[data-variant="danger"]{color:var(--ck-danger);border-color:var(--ck-danger)}
.ck-btn[data-variant="ghost"]{background:none;border-color:var(--ck-border);color:var(--ck-text-2)}
.ck-btn[data-variant="ghost"]:hover:not(:disabled){background:var(--ck-hover);color:var(--ck-text)}
.ck-btn[data-size="small"]{min-height:24px;padding:2px 7px;font-size:11px}
.ck-section{display:flex;flex-direction:column;gap:10px;min-width:0;
  border:1px solid var(--ck-border);background:var(--ck-panel);border-radius:10px;padding:12px}
.ck-section-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.ck-section-title{margin:0;font-size:14px;line-height:1.25;font-weight:600}
.ck-subhead{margin:0;font-size:12px;font-weight:600;color:var(--ck-text-2)}
.ck-muted{color:var(--ck-text-3);font-size:12px;margin:0}
.ck-small{font-size:11px}
.ck-mono{font-family:var(--ck-mono);font-size:11px;overflow-wrap:anywhere}
.ck-alert{display:flex;flex-direction:column;gap:6px;padding:8px 10px;border-radius:8px;
  border:1px solid var(--ck-border);background:var(--ck-panel-2);color:var(--ck-text);font-size:12px}
.ck-alert[data-kind="error"]{border-color:var(--ck-danger);color:var(--ck-danger)}
.ck-alert[data-kind="warn"]{border-color:var(--ck-warning);color:var(--ck-warning)}
.ck-alert[data-kind="ok"]{border-color:var(--ck-success);color:var(--ck-success)}
.ck-alert p{margin:0}
.ck-status-line{font-size:12px;color:var(--ck-text-2)}
.ck-columns{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,.85fr);gap:12px;align-items:start}
.ck-composer-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px;align-items:start}
.ck-stack{display:flex;flex-direction:column;gap:9px;min-width:0}
.ck-subcard{display:flex;flex-direction:column;gap:8px;border:1px solid var(--ck-border);
  background:var(--ck-panel-2);border-radius:8px;padding:9px}
.ck-row{display:flex;align-items:center;gap:7px;min-width:0}
.ck-row-wrap{flex-wrap:wrap}
.ck-row-between{justify-content:space-between}
.ck-spacer{flex:1 1 auto;min-width:0}
.ck-field{display:flex;flex-direction:column;gap:4px;min-width:0}
.ck-field > label,.ck-label{font-size:11px;font-weight:600;color:var(--ck-text-2)}
.ck-field-hint{font-size:11px;color:var(--ck-text-3)}
.ck-input{width:100%;min-width:0;min-height:30px;padding:5px 8px;border-radius:6px;
  border:1px solid var(--ck-border);background:var(--ck-panel-2);color:var(--ck-text);
  font:inherit;font-size:12px}
.ck-input::placeholder{color:var(--ck-text-3)}
.ck-input:disabled{opacity:.55}
select.ck-input{appearance:auto}
textarea.ck-input{resize:vertical}
.ck-textarea{min-height:64px;line-height:1.45}
.ck-textarea-code{min-height:190px;font-family:var(--ck-mono);font-size:12px;line-height:1.5;white-space:pre-wrap}
.ck-textarea-log{min-height:110px;max-height:240px}
.ck-check-row{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--ck-text);cursor:pointer}
.ck-check-row input{accent-color:var(--ck-accent)}
.ck-target-row{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.ck-folder-list,.ck-file-list,.ck-doc-list,.ck-queue-list,.ck-run-items,.ck-rev-list{
  display:flex;flex-direction:column;gap:5px;min-width:0}
.ck-file-list{max-height:170px;overflow:auto;padding:6px;border:1px solid var(--ck-border);
  border-radius:7px;background:var(--ck-panel-2)}
.ck-doc-list{max-height:180px;overflow:auto;padding-right:2px}
.ck-folder-row{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;
  border:1px solid var(--ck-border);border-radius:7px;padding:6px 8px;background:var(--ck-panel-2)}
.ck-folder-row[data-active="true"]{border-color:var(--ck-accent)}
.ck-folder-info{display:flex;flex-direction:column;gap:1px;min-width:0}
.ck-source-chips{display:flex;gap:5px;flex-wrap:wrap}
.ck-source-chip{display:inline-flex;align-items:center;gap:5px;max-width:100%;
  border:1px solid var(--ck-border);background:var(--ck-panel-2);border-radius:6px;padding:2px 4px 2px 7px;font-size:11px}
.ck-source-chip span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:230px}
.ck-x{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;padding:0;
  border:0;border-radius:4px;background:none;color:var(--ck-text-3);cursor:pointer;font:inherit;line-height:1}
.ck-x:hover{background:var(--ck-hover);color:var(--ck-text)}
.ck-entry,.ck-run-item{border:1px solid var(--ck-border);border-radius:8px;background:var(--ck-panel-2);padding:8px 9px;display:flex;flex-direction:column;gap:5px;min-width:0}
.ck-entry-head,.ck-run-item-head{display:flex;align-items:flex-start;justify-content:space-between;gap:8px;min-width:0}
.ck-entry-title,.ck-run-item-title{font-weight:600;font-size:12px;overflow-wrap:anywhere}
.ck-entry-meta,.ck-run-meta{display:flex;gap:6px 10px;flex-wrap:wrap;font-size:11px;color:var(--ck-text-2)}
.ck-source-list{display:flex;gap:4px;flex-wrap:wrap;font-size:11px;color:var(--ck-text-2)}
.ck-source-pill{border:1px solid var(--ck-border);border-radius:5px;padding:1px 5px;max-width:100%;
  overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ck-badge{display:inline-flex;align-items:center;border:1px solid var(--ck-border);border-radius:5px;
  padding:1px 6px;font-size:10px;line-height:1.5;color:var(--ck-text-2);white-space:nowrap}
.ck-badge[data-status="ok"],.ck-badge[data-status="completed"]{color:var(--ck-success);border-color:var(--ck-success)}
.ck-badge[data-status="error"],.ck-badge[data-status="failed"]{color:var(--ck-danger);border-color:var(--ck-danger)}
.ck-badge[data-status="running"],.ck-badge[data-status="queued"]{color:var(--ck-accent);border-color:var(--ck-accent)}
.ck-badge[data-status="skipped"],.ck-badge[data-status="cancelled"],.ck-badge[data-status="interrupted"]{color:var(--ck-text-3)}
.ck-message{font-size:11px;color:var(--ck-text-2);overflow-wrap:anywhere}
.ck-message[data-tone="error"]{color:var(--ck-danger)}
.ck-outputs{display:flex;flex-direction:column;gap:3px}
.ck-output-row{display:flex;align-items:center;gap:6px;min-width:0;flex-wrap:wrap}
.ck-output-path{font-family:var(--ck-mono);font-size:11px;color:var(--ck-text-2);overflow-wrap:anywhere;min-width:0}
.ck-details{border-top:1px solid var(--ck-border);padding-top:5px}
.ck-details summary{cursor:pointer;font-size:11px;color:var(--ck-text-2)}
.ck-details ol,.ck-details ul{margin:5px 0 0 18px;padding:0;font-size:11px;color:var(--ck-text)}
.ck-details li{margin:2px 0}
.ck-log{height:260px;overflow:auto;border:1px solid var(--ck-border);border-radius:7px;
  background:var(--ck-panel-2);padding:7px 8px;font-family:var(--ck-mono);font-size:11px;line-height:1.55}
.ck-log-line{display:flex;gap:6px;white-space:pre-wrap;overflow-wrap:anywhere}
.ck-log-time{color:var(--ck-text-3);flex:0 0 auto}
.ck-log-status{flex:0 0 auto;color:var(--ck-text-2)}
.ck-log-line[data-status="OK"] .ck-log-status{color:var(--ck-success)}
.ck-log-line[data-status="ERROR"] .ck-log-status,.ck-log-line[data-status="FATAL"] .ck-log-status{color:var(--ck-danger)}
.ck-log-line[data-status="SKIPPED"] .ck-log-status,.ck-log-line[data-status="CANCELLED"] .ck-log-status{color:var(--ck-text-3)}
.ck-log-text{color:var(--ck-text);min-width:0}
.ck-editor-layout{display:flex;flex-direction:column;gap:9px;min-width:0}
.ck-doc-btn{display:flex;flex-direction:column;align-items:flex-start;gap:1px;width:100%;text-align:left;
  border:1px solid var(--ck-border);border-radius:6px;background:none;color:var(--ck-text);
  padding:5px 7px;font:inherit;font-size:12px;cursor:pointer}
.ck-doc-btn:hover{background:var(--ck-hover)}
.ck-doc-btn[data-active="true"]{border-color:var(--ck-accent);background:var(--ck-hover)}
.ck-doc-btn span{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ck-rev-btn{width:100%;text-align:left;border:1px solid var(--ck-border);border-radius:5px;
  background:none;color:var(--ck-text-2);padding:3px 6px;font:inherit;font-size:11px;cursor:pointer}
.ck-rev-btn:hover{background:var(--ck-hover)}
.ck-rev-btn[data-active="true"]{border-color:var(--ck-accent);color:var(--ck-text)}
.ck-proposed{border:1px solid var(--ck-warning);border-radius:8px;padding:8px;display:flex;flex-direction:column;gap:6px}
.ck-proposed .ck-textarea-code{min-height:130px}
.ck-history .ck-textarea-code{min-height:120px}
.ck-stack-grow{flex:1 1 auto;min-width:0}
.ck-hidden{display:none}
.ck-modal-backdrop{position:fixed;inset:0;z-index:var(--z-modal,130);display:flex;align-items:flex-start;
  justify-content:center;padding:24px 14px;overflow:auto;
  background:var(--ui-bg-chrome,var(--ui-bg-editor))}
.ck-modal{width:min(760px,100%);display:flex;flex-direction:column;gap:10px;border:1px solid var(--ck-border-strong);
  background:var(--ui-bg-elevated,var(--ck-panel));color:var(--ck-text);border-radius:12px;padding:14px;
  box-shadow:0 12px 40px var(--ck-border-strong)}
.ck-modal-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.ck-modal-head h2{margin:0;font-size:16px}
.ck-settings-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px}
.ck-settings-wide{grid-column:1/-1}
.ck-provider-card{border:1px solid var(--ck-border);border-radius:8px;padding:9px;display:flex;flex-direction:column;gap:7px;background:var(--ck-panel)}
.ck-provider-card legend{padding:0 4px;font-size:12px;font-weight:600;color:var(--ck-text-2)}
.ck-reveal{display:flex;align-items:center;gap:6px;flex-wrap:wrap;border:1px solid var(--ck-warning);
  border-radius:6px;padding:4px 7px;font-family:var(--ck-mono);font-size:11px;overflow-wrap:anywhere;color:var(--ck-text)}
.ck-secret-value{word-break:break-all;user-select:all}
.ck-kv{display:flex;gap:6px;flex-wrap:wrap;font-size:11px;color:var(--ck-text-3)}
.ck-empty{border:1px dashed var(--ck-border);border-radius:7px;padding:10px;text-align:center;color:var(--ck-text-3);font-size:12px}
.ck-sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
@media (max-width:900px){
  .ck-columns,.ck-composer-grid,.ck-settings-grid{grid-template-columns:1fr}
  .ck-header{align-items:stretch}
  .ck-toolbar{width:100%}
  .ck-log{height:220px}
}
`;

// desktop/src/main.jsx
import { Fragment, jsx, jsxs } from "react/jsx-runtime";
var ApiError = class extends Error {
  constructor(info) {
    super(info.message || "Request failed");
    this.name = "ApiError";
    this.status = info.status;
    this.code = info.code;
    this.headRev = info.headRev;
  }
};
function createApi(ctx) {
  const request = async (path, options) => {
    try {
      return await ctx.rest(path, options);
    } catch (error) {
      throw new ApiError(parseApiError(error));
    }
  };
  return {
    bootstrap: () => request("/bootstrap"),
    getSettings: () => request("/settings"),
    saveSettings: (body) => request("/settings", { method: "PUT", body }),
    resetSettings: () => request("/settings/reset", { method: "POST", body: {} }),
    revealKey: (target) => request("/settings/reveal", { method: "POST", body: { target } }),
    addEntry: (entry) => request("/batch/entries", { method: "POST", body: { entry } }),
    deleteEntry: (id) => request(`/batch/entries/${encodeURIComponent(id)}`, { method: "DELETE" }),
    reorderBatch: (ids) => request("/batch/reorder", { method: "POST", body: { ids } }),
    clearBatch: () => request("/batch/clear", { method: "POST" }),
    runBatch: () => request("/batch/run", { method: "POST" }),
    cancelRun: (id) => request(`/runs/${encodeURIComponent(id)}/cancel`, { method: "POST" }),
    retryFailed: (id) => request(`/runs/${encodeURIComponent(id)}/retry-failed`, { method: "POST" }),
    getLogs: (after, limit = 300) => request(`/logs?after=${encodeURIComponent(after)}&limit=${encodeURIComponent(limit)}`),
    listWorkdocs: () => request("/workdocs"),
    createWorkdoc: (body) => request("/workdocs", { method: "POST", body }),
    deleteWorkdoc: (id) => request(`/workdocs/${encodeURIComponent(id)}`, { method: "DELETE" }),
    getWorkdoc: (id, revision) => request(`/workdocs/${encodeURIComponent(id)}${revision ? `?revision=${encodeURIComponent(revision)}` : ""}`),
    saveWorkdoc: (id, body) => request(`/workdocs/${encodeURIComponent(id)}`, { method: "PUT", body }),
    transformWorkdoc: (id, body) => request(`/workdocs/${encodeURIComponent(id)}/transform`, { method: "POST", body }),
    applyWorkdoc: (id, body) => request(`/workdocs/${encodeURIComponent(id)}/apply`, { method: "POST", body }),
    getQuickJob: (id) => request(`/quick/${encodeURIComponent(id)}`),
    cancelQuickJob: (id) => request(`/quick/${encodeURIComponent(id)}/cancel`, { method: "POST" })
  };
}
function installStyles(ctx) {
  const existing = document.getElementById("condensekit-desktop-style");
  if (existing) existing.remove();
  const style = document.createElement("style");
  style.id = "condensekit-desktop-style";
  style.textContent = CSS;
  document.head.append(style);
  ctx.onDispose(() => style.remove());
}
function summaryFromDoc(doc) {
  const revisions = Array.isArray(doc?.revisions) ? doc.revisions : [];
  const last = revisions.length ? revisions[revisions.length - 1] : null;
  return {
    id: doc.id,
    title: doc.title,
    source_kind: doc.source_kind || "paste",
    source_path: doc.source_path || null,
    head_rev: doc.head_rev,
    created_at: doc.created_at,
    updated_at: doc.updated_at,
    revision_count: revisions.length || 1,
    last_operation: last?.operation || doc.revision?.operation || "initial"
  };
}
function NewPasteForm({ api, idPrefix, onCreated, onCancel }) {
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function create() {
    if (busy) return;
    setError("");
    if (!title.trim()) {
      setError("Enter a title for the paste.");
      return;
    }
    if (!text.trim()) {
      setError("Paste or type some text.");
      return;
    }
    setBusy(true);
    try {
      const created = await api.createWorkdoc({ title: title.trim(), text });
      setTitle("");
      setText("");
      onCreated(created);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return /* @__PURE__ */ jsxs("div", { className: "ck-subcard", role: "group", "aria-label": "New paste", children: [
    error ? /* @__PURE__ */ jsx("div", { className: "ck-alert", role: "alert", "data-kind": "error", children: error }) : null,
    /* @__PURE__ */ jsxs("div", { className: "ck-field", children: [
      /* @__PURE__ */ jsx("label", { htmlFor: `${idPrefix}-title`, children: "Paste title" }),
      /* @__PURE__ */ jsx(
        "input",
        {
          id: `${idPrefix}-title`,
          className: "ck-input",
          type: "text",
          value: title,
          onChange: (event) => setTitle(event.target.value),
          placeholder: "Untitled"
        }
      )
    ] }),
    /* @__PURE__ */ jsxs("div", { className: "ck-field", children: [
      /* @__PURE__ */ jsx("label", { htmlFor: `${idPrefix}-text`, children: "Paste text" }),
      /* @__PURE__ */ jsx(
        "textarea",
        {
          id: `${idPrefix}-text`,
          className: "ck-input ck-textarea",
          value: text,
          onChange: (event) => setText(event.target.value),
          rows: 4
        }
      )
    ] }),
    /* @__PURE__ */ jsxs("div", { className: "ck-row ck-row-wrap", children: [
      /* @__PURE__ */ jsx("button", { type: "button", className: "ck-btn", "data-variant": "primary", onClick: () => void create(), disabled: busy, children: busy ? "Creating…" : "Create paste" }),
      /* @__PURE__ */ jsx("button", { type: "button", className: "ck-btn", onClick: onCancel, disabled: busy, children: "Cancel" })
    ] })
  ] });
}
function SettingsPanel({ api, initialSettings, onSaved, onClose, idPrefix, headingId }) {
  const [draft, setDraft] = useState(() => draftFromSettings(initialSettings));
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [saving, setSaving] = useState(false);
  const [revealed, setRevealed] = useState({});
  const generated = useRef(false);
  useEffect(() => {
    if (!initialSettings) return;
    if (!generated.current) {
      generated.current = true;
      setDraft(draftFromSettings(initialSettings));
    }
  }, [initialSettings]);
  const updateProvider = (id, patch) => {
    setDraft((prev) => ({
      ...prev,
      providers: {
        ...prev.providers,
        [id]: { ...prev.providers[id], ...patch }
      }
    }));
  };
  async function reveal(target) {
    setError("");
    try {
      const result = await api.revealKey(target);
      const value = result && typeof result.value === "string" ? result.value : "";
      setRevealed((prev) => ({ ...prev, [target]: value }));
    } catch (err) {
      setError(errorMessage(err));
    }
  }
  async function save() {
    if (saving) return;
    setError("");
    setStatus("");
    setSaving(true);
    try {
      const payload = buildSettingsPayload(draft);
      const saved = await api.saveSettings(payload);
      setDraft(draftFromSettings(saved));
      setRevealed({});
      setStatus("Settings saved.");
      if (onSaved) onSaved(saved);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }
  return /* @__PURE__ */ jsxs(Fragment, { children: [
    /* @__PURE__ */ jsxs("div", { className: "ck-section-head", children: [
      /* @__PURE__ */ jsx("h2", { id: headingId, className: "ck-section-title", children: "Settings" }),
      onClose ? /* @__PURE__ */ jsx("button", { type: "button", className: "ck-btn", "data-size": "small", onClick: onClose, children: "Close" }) : null
    ] }),
    error ? /* @__PURE__ */ jsx("div", { className: "ck-alert", role: "alert", "data-kind": "error", children: error }) : null,
    status ? /* @__PURE__ */ jsx("div", { className: "ck-alert", role: "status", "data-kind": "ok", children: status }) : null,
    /* @__PURE__ */ jsxs("div", { className: "ck-settings-grid", children: [
      /* @__PURE__ */ jsxs("div", { className: "ck-field ck-settings-wide", children: [
        /* @__PURE__ */ jsx("label", { htmlFor: `${idPrefix}-active-provider`, children: "Active provider" }),
        /* @__PURE__ */ jsx(
          "select",
          {
            id: `${idPrefix}-active-provider`,
            className: "ck-input",
            value: draft.active_provider,
            onChange: (event) => setDraft((prev) => ({ ...prev, active_provider: event.target.value })),
            children: PROVIDER_IDS.map((id) => /* @__PURE__ */ jsxs("option", { value: id, children: [
              draft.providers[id]?.label || id,
              " (",
              id,
              ")"
            ] }, id))
          }
        )
      ] }),
      PROVIDER_IDS.map((id) => {
        const profile = draft.providers[id];
        const active = draft.active_provider === id;
        const keyStatusId = `${idPrefix}-${id}-key-status`;
        return /* @__PURE__ */ jsxs("fieldset", { className: "ck-provider-card", children: [
          /* @__PURE__ */ jsxs("legend", { children: [
            profile.label || id,
            " ",
            active ? "· active" : "· inactive"
          ] }),
          /* @__PURE__ */ jsxs("div", { className: "ck-field", children: [
            /* @__PURE__ */ jsx("label", { htmlFor: `${idPrefix}-${id}-label`, children: "Label" }),
            /* @__PURE__ */ jsx(
              "input",
              {
                id: `${idPrefix}-${id}-label`,
                className: "ck-input",
                type: "text",
                value: profile.label,
                onChange: (event) => updateProvider(id, { label: event.target.value })
              }
            )
          ] }),
          /* @__PURE__ */ jsxs("div", { className: "ck-field", children: [
            /* @__PURE__ */ jsx("label", { htmlFor: `${idPrefix}-${id}-base-url`, children: "Base URL" }),
            /* @__PURE__ */ jsx(
              "input",
              {
                id: `${idPrefix}-${id}-base-url`,
                className: "ck-input ck-mono",
                type: "text",
                value: profile.base_url,
                onChange: (event) => updateProvider(id, { base_url: event.target.value }),
                spellCheck: false
              }
            )
          ] }),
          /* @__PURE__ */ jsxs("div", { className: "ck-field", children: [
            /* @__PURE__ */ jsx("label", { htmlFor: `${idPrefix}-${id}-model`, children: "Model ID" }),
            /* @__PURE__ */ jsx(
              "input",
              {
                id: `${idPrefix}-${id}-model`,
                className: "ck-input ck-mono",
                type: "text",
                value: profile.model_id,
                onChange: (event) => updateProvider(id, { model_id: event.target.value }),
                spellCheck: false
              }
            ),
            /* @__PURE__ */ jsx("span", { className: "ck-field-hint", children: id === "openrouter" ? "Vendor-prefixed with a slash, e.g. vendor/model." : "Bare model identifier without a slash." })
          ] }),
          /* @__PURE__ */ jsxs("div", { className: "ck-field", children: [
            /* @__PURE__ */ jsx("label", { htmlFor: `${idPrefix}-${id}-key`, children: "API key (write-only)" }),
            /* @__PURE__ */ jsx(
              "input",
              {
                id: `${idPrefix}-${id}-key`,
                className: "ck-input ck-mono",
                type: "password",
                autoComplete: "new-password",
                spellCheck: false,
                value: profile.api_key,
                placeholder: profile.api_key_present ? profile.api_key_masked || "Stored key" : "No key stored",
                onChange: (event) => updateProvider(id, {
                  api_key: event.target.value,
                  clear_api_key: event.target.value ? false : profile.clear_api_key
                }),
                "aria-describedby": keyStatusId
              }
            ),
            /* @__PURE__ */ jsx("span", { id: keyStatusId, className: "ck-field-hint", children: profile.clear_api_key ? "Stored key will be cleared on save." : profile.api_key_present ? `Stored: ${profile.api_key_masked || "present"}` : "No key stored for this provider." })
          ] }),
          /* @__PURE__ */ jsxs("div", { className: "ck-row ck-row-wrap", children: [
            /* @__PURE__ */ jsxs("label", { className: "ck-check-row", children: [
              /* @__PURE__ */ jsx(
                "input",
                {
                  type: "checkbox",
                  checked: profile.clear_api_key,
                  disabled: !profile.api_key_present,
                  onChange: (event) => updateProvider(id, {
                    clear_api_key: event.target.checked,
                    api_key: event.target.checked ? "" : profile.api_key
                  })
                }
              ),
              "Clear stored key"
            ] }),
            /* @__PURE__ */ jsx(
              "button",
              {
                type: "button",
                className: "ck-btn",
                "data-size": "small",
                disabled: !profile.api_key_present,
                onClick: () => void reveal(id),
                children: "Reveal key"
              }
            )
          ] }),
          Object.prototype.hasOwnProperty.call(revealed, id) ? /* @__PURE__ */ jsxs("div", { className: "ck-reveal", "aria-live": "polite", children: [
            /* @__PURE__ */ jsx("span", { children: "Revealed:" }),
            /* @__PURE__ */ jsx("span", { className: "ck-secret-value", children: revealed[id] || "(empty)" })
          ] }) : null
        ] }, id);
      }),
      /* @__PURE__ */ jsxs("div", { className: "ck-field", children: [
        /* @__PURE__ */ jsx("label", { htmlFor: `${idPrefix}-context`, children: "Context window (tokens)" }),
        /* @__PURE__ */ jsx(
          "input",
          {
            id: `${idPrefix}-context`,
            className: "ck-input",
            type: "number",
            min: "4096",
            max: "1000000",
            step: "1",
            value: draft.context_window_tokens,
            onChange: (event) => setDraft((prev) => ({ ...prev, context_window_tokens: event.target.value }))
          }
        )
      ] }),
      /* @__PURE__ */ jsxs("div", { className: "ck-field", children: [
        /* @__PURE__ */ jsx("label", { htmlFor: `${idPrefix}-tolerance`, children: "Ratio tolerance (%)" }),
        /* @__PURE__ */ jsx(
          "input",
          {
            id: `${idPrefix}-tolerance`,
            className: "ck-input",
            type: "number",
            min: "5",
            max: "50",
            step: "1",
            value: draft.ratio_tolerance_pct,
            onChange: (event) => setDraft((prev) => ({ ...prev, ratio_tolerance_pct: event.target.value }))
          }
        )
      ] }),
      /* @__PURE__ */ jsxs("div", { className: "ck-field", children: [
        /* @__PURE__ */ jsx("label", { htmlFor: `${idPrefix}-retries`, children: "Max ratio retries" }),
        /* @__PURE__ */ jsx(
          "input",
          {
            id: `${idPrefix}-retries`,
            className: "ck-input",
            type: "number",
            min: "0",
            max: "5",
            step: "1",
            value: draft.max_ratio_retries,
            onChange: (event) => setDraft((prev) => ({ ...prev, max_ratio_retries: event.target.value }))
          }
        )
      ] }),
      /* @__PURE__ */ jsxs("div", { className: "ck-field", children: [
        /* @__PURE__ */ jsx("label", { htmlFor: `${idPrefix}-timeout`, children: "Request timeout (seconds)" }),
        /* @__PURE__ */ jsx(
          "input",
          {
            id: `${idPrefix}-timeout`,
            className: "ck-input",
            type: "number",
            min: "10",
            max: "600",
            step: "1",
            value: draft.request_timeout_sec,
            onChange: (event) => setDraft((prev) => ({ ...prev, request_timeout_sec: event.target.value }))
          }
        )
      ] }),
      /* @__PURE__ */ jsxs("div", { className: "ck-field ck-settings-wide", children: [
        /* @__PURE__ */ jsx("label", { htmlFor: `${idPrefix}-hermes`, children: "Hermes command" }),
        /* @__PURE__ */ jsx(
          "input",
          {
            id: `${idPrefix}-hermes`,
            className: "ck-input ck-mono",
            type: "text",
            value: draft.hermes_command,
            onChange: (event) => setDraft((prev) => ({ ...prev, hermes_command: event.target.value })),
            spellCheck: false
          }
        )
      ] }),
      /* @__PURE__ */ jsxs("div", { className: "ck-subcard ck-settings-wide", children: [
        /* @__PURE__ */ jsxs("div", { className: "ck-field", children: [
          /* @__PURE__ */ jsx("label", { htmlFor: `${idPrefix}-exa-key`, children: "Exa API key (write-only, optional)" }),
          /* @__PURE__ */ jsx(
            "input",
            {
              id: `${idPrefix}-exa-key`,
              className: "ck-input ck-mono",
              type: "password",
              autoComplete: "new-password",
              spellCheck: false,
              value: draft.exa_api_key,
              placeholder: draft.exa_api_key_present ? draft.exa_api_key_masked || "Stored key" : "No Exa key stored",
              onChange: (event) => setDraft((prev) => ({
                ...prev,
                exa_api_key: event.target.value,
                clear_exa_api_key: event.target.value ? false : prev.clear_exa_api_key
              })),
              "aria-describedby": `${idPrefix}-exa-key-status`
            }
          ),
          /* @__PURE__ */ jsx("span", { id: `${idPrefix}-exa-key-status`, className: "ck-field-hint", children: draft.clear_exa_api_key ? "Stored Exa key will be cleared on save." : draft.exa_api_key_present ? `Stored: ${draft.exa_api_key_masked || "present"}` : "No Exa key stored. Direct fetching is used instead." })
        ] }),
        /* @__PURE__ */ jsxs("div", { className: "ck-row ck-row-wrap", children: [
          /* @__PURE__ */ jsxs("label", { className: "ck-check-row", children: [
            /* @__PURE__ */ jsx(
              "input",
              {
                type: "checkbox",
                checked: draft.clear_exa_api_key,
                disabled: !draft.exa_api_key_present,
                onChange: (event) => setDraft((prev) => ({
                  ...prev,
                  clear_exa_api_key: event.target.checked,
                  exa_api_key: event.target.checked ? "" : prev.exa_api_key
                }))
              }
            ),
            "Clear stored Exa key"
          ] }),
          /* @__PURE__ */ jsx(
            "button",
            {
              type: "button",
              className: "ck-btn",
              "data-size": "small",
              disabled: !draft.exa_api_key_present,
              onClick: () => void reveal("exa"),
              children: "Reveal key"
            }
          )
        ] }),
        Object.prototype.hasOwnProperty.call(revealed, "exa") ? /* @__PURE__ */ jsxs("div", { className: "ck-reveal", "aria-live": "polite", children: [
          /* @__PURE__ */ jsx("span", { children: "Revealed:" }),
          /* @__PURE__ */ jsx("span", { className: "ck-secret-value", children: revealed.exa || "(empty)" })
        ] }) : null
      ] })
    ] }),
    /* @__PURE__ */ jsxs("div", { className: "ck-row ck-row-wrap", children: [
      /* @__PURE__ */ jsx("button", { type: "button", className: "ck-btn", "data-variant": "primary", onClick: () => void save(), disabled: saving, children: saving ? "Saving…" : "Save settings" }),
      onClose ? /* @__PURE__ */ jsx("button", { type: "button", className: "ck-btn", onClick: onClose, disabled: saving, children: "Cancel" }) : null
    ] })
  ] });
}
function SettingsPage({ ctx }) {
  const api = useMemo(() => createApi(ctx), [ctx]);
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError("");
      try {
        const data = await api.getSettings();
        if (!cancelled) setSettings(data);
      } catch (err) {
        if (!cancelled) setError(errorMessage(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [api]);
  return /* @__PURE__ */ jsxs("div", { className: "ck-root ck-settings-page", children: [
    loading ? /* @__PURE__ */ jsx("div", { className: "ck-status-line", role: "status", "aria-live": "polite", children: "Loading settings…" }) : null,
    error ? /* @__PURE__ */ jsx("div", { className: "ck-alert", role: "alert", "data-kind": "error", children: error }) : null,
    settings ? /* @__PURE__ */ jsx("section", { className: "ck-section", "aria-labelledby": "ck-settings-page-title", children: /* @__PURE__ */ jsx(
      SettingsPanel,
      {
        api,
        initialSettings: settings,
        onSaved: (saved) => setSettings(saved),
        idPrefix: "ck-settings-page",
        headingId: "ck-settings-page-title"
      }
    ) }) : null
  ] });
}
function BatchComposer({ ctx, api, boot, workdocs, setWorkdocs, refreshWorkdocs, editingLocked, onBatch }) {
  const [sources, setSources] = useState([]);
  const [urlText, setUrlText] = useState("");
  const [youtubeText, setYoutubeText] = useState("");
  const [workdocId, setWorkdocId] = useState("");
  const [operation, setOperation] = useState("summarize");
  const [ratios, setRatios] = useState(["10x"]);
  const [wordTarget, setWordTarget] = useState("");
  const [analyze, setAnalyze] = useState(false);
  const [language, setLanguage] = useState("auto");
  const [instructions, setInstructions] = useState("");
  const [destinationFolder, setDestinationFolder] = useState(null);
  const [grantedFolders, setGrantedFolders] = useState([]);
  const [browseFolderId, setBrowseFolderId] = useState("");
  const [listings, setListings] = useState({});
  const [checkedPaths, setCheckedPaths] = useState([]);
  const [filesError, setFilesError] = useState("");
  const [composerError, setComposerError] = useState("");
  const [composerStatus, setComposerStatus] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [showNewPaste, setShowNewPaste] = useState(false);
  const hydrated = useRef(false);
  const destinationRestored = useRef(false);
  const extensions = useMemo(() => normalizeExtensions(boot?.extensions), [boot?.extensions]);
  const activeFolder = grantedFolders.find((folder) => folder.id === browseFolderId) || null;
  const activeListing = activeFolder ? listings[activeFolder.id] : null;
  const eligibleFiles = useMemo(() => {
    const entries = activeListing?.entries || [];
    return entries.filter((entry) => !entry.isDirectory && isEligibleSourceFile(entry.name, extensions));
  }, [activeListing, extensions]);
  const parsedUrls = useMemo(() => parseUrlList(urlText), [urlText]);
  const parsedYouTube = useMemo(() => parseYouTubeList(youtubeText), [youtubeText]);
  const parsedWord = useMemo(() => parseWordTarget(wordTarget), [wordTarget]);
  const selectedWorkdoc = workdocs.find((doc) => doc.id === workdocId) || null;
  const hasWorkdoc = Boolean(workdocId);
  const allowedOps = allowedOperationsFor(hasWorkdoc);
  const activeListingLoading = Boolean(activeListing?.loading);
  useEffect(() => {
    if (hydrated.current || !boot?.settings) return;
    hydrated.current = true;
    const settings = boot.settings;
    if (Array.isArray(settings.last_ratios)) {
      const allowed = new Set(TARGET_RATIOS.map((option) => option.value));
      const restored = settings.last_ratios.map((value) => `${value}x`).filter((value) => allowed.has(value));
      if (restored.length) setRatios(restored);
    }
    if (Number.isInteger(settings.last_words_target) && settings.last_words_target >= 20) {
      setWordTarget(String(settings.last_words_target));
    } else {
      setWordTarget("");
    }
    if (typeof settings.last_web_url === "string") setUrlText(settings.last_web_url);
    if (typeof settings.last_youtube_url === "string") setYoutubeText(settings.last_youtube_url);
  }, [boot]);
  useEffect(() => {
    if (destinationRestored.current || !boot?.settings?.last_folder || !grantedFolders.length) return;
    const match = grantedFolders.find((folder) => folder.path === boot.settings.last_folder);
    if (match) {
      destinationRestored.current = true;
      setDestinationFolder(match);
    }
  }, [boot, grantedFolders]);
  function persistSetting(patch) {
    void api.saveSettings(patch).catch(() => {
    });
  }
  useEffect(() => {
    if (hasWorkdoc && (operation === "translate" || operation === "proofread")) {
      setOperation("summarize");
    }
  }, [hasWorkdoc, operation]);
  const loadFolder = useCallback(
    async (folder) => {
      if (!folder) return;
      setListings((prev) => ({
        ...prev,
        [folder.id]: { loading: true, error: "", entries: [], truncated: false }
      }));
      try {
        const result = await ctx.files.list(folder.id, "");
        if (!result || !result.ok) {
          throw new Error(result?.message || result?.error || "Could not list folder");
        }
        setListings((prev) => ({
          ...prev,
          [folder.id]: {
            loading: false,
            error: "",
            entries: Array.isArray(result.entries) ? result.entries : [],
            truncated: Boolean(result.truncated)
          }
        }));
      } catch (err) {
        setListings((prev) => ({
          ...prev,
          [folder.id]: {
            loading: false,
            error: errorMessage(err) || "Could not list folder",
            entries: [],
            truncated: false
          }
        }));
      }
    },
    [ctx]
  );
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const folders = await ctx.files.folders();
        if (cancelled) return;
        const list = Array.isArray(folders) ? folders : [];
        setGrantedFolders(list);
        if (list.length) {
          setBrowseFolderId(list[0].id);
          void loadFolder(list[0]);
        }
      } catch (err) {
        if (!cancelled) setFilesError(errorMessage(err));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ctx, loadFolder]);
  function rememberFolder(folder) {
    if (!folder || !folder.id) return;
    setGrantedFolders((prev) => {
      const exists = prev.some((item) => item.id === folder.id);
      if (exists) return prev.map((item) => item.id === folder.id ? folder : item);
      return [...prev, folder];
    });
  }
  async function grantFolder() {
    setFilesError("");
    try {
      const result = await ctx.files.requestFolder();
      if (!result || !result.ok) {
        setFilesError(result?.message || result?.error || "Could not grant folder");
        return;
      }
      if (!result.folder) return;
      rememberFolder(result.folder);
      persistSetting({ last_folder: result.folder.path });
      setBrowseFolderId(result.folder.id);
      setCheckedPaths([]);
      void loadFolder(result.folder);
    } catch (err) {
      setFilesError(errorMessage(err));
    }
  }
  async function refreshFolders() {
    setFilesError("");
    try {
      const folders = await ctx.files.folders();
      const list = Array.isArray(folders) ? folders : [];
      setGrantedFolders(list);
      const current = list.find((folder) => folder.id === browseFolderId) || list[0] || null;
      if (current) {
        setBrowseFolderId(current.id);
        void loadFolder(current);
      } else {
        setBrowseFolderId("");
        setCheckedPaths([]);
      }
    } catch (err) {
      setFilesError(errorMessage(err));
    }
  }
  async function chooseDestination() {
    setFilesError("");
    try {
      const result = await ctx.files.requestFolder();
      if (!result || !result.ok) {
        setFilesError(result?.message || result?.error || "Could not grant destination folder");
        return;
      }
      if (!result.folder) return;
      rememberFolder(result.folder);
      persistSetting({ last_folder: result.folder.path });
      setDestinationFolder(result.folder);
    } catch (err) {
      setFilesError(errorMessage(err));
    }
  }
  function useFolderAsDestination(folder) {
    rememberFolder(folder);
    persistSetting({ last_folder: folder.path });
    setDestinationFolder(folder);
  }
  function addSources(nextSources) {
    if (!nextSources || !nextSources.length) return;
    setSources((prev) => {
      const known = new Set(prev.map(sourceKey));
      const result = [...prev];
      for (const source of nextSources) {
        const key = sourceKey(source);
        if (!known.has(key)) {
          known.add(key);
          result.push(source);
        }
      }
      return result;
    });
  }
  function addSelectedFiles() {
    if (!activeFolder || !checkedPaths.length) return;
    addSources(checkedPaths.map((rel) => ({ kind: "file", path: joinFolderPath(activeFolder.path, rel) })));
    setCheckedPaths([]);
  }
  function addWholeFolder() {
    if (!activeFolder) return;
    addSources([{ kind: "folder", path: activeFolder.path }]);
  }
  function toggleRatio(value) {
    const next = ratios.includes(value) ? ratios.filter((item) => item !== value) : [...ratios, value];
    setRatios(next);
    persistSetting({ last_ratios: next.map((tag) => Number.parseInt(tag, 10)).sort((a, b) => a - b) });
  }
  function changeWordTarget(value) {
    setWordTarget(value);
    const parsed = parseWordTarget(value);
    if (!parsed.error && parsed.value !== null) persistSetting({ last_words_target: parsed.value });
  }
  async function handlePasteCreated(created) {
    const summary = summaryFromDoc(created);
    setWorkdocs((prev) => [summary, ...prev.filter((doc) => doc.id !== summary.id)]);
    setWorkdocId(created.id);
    setShowNewPaste(false);
    setComposerStatus(`Created paste "${created.title}".`);
    void refreshWorkdocs();
  }
  async function addToBatch() {
    if (submitting) return;
    setComposerError("");
    setComposerStatus("");
    let entry;
    try {
      if (editingLocked) {
        throw new ValidationError("A batch is running; finish or cancel it before editing the batch.");
      }
      entry = buildBatchEntry({
        sources,
        urlText,
        youtubeText,
        workdocId,
        workdoc: selectedWorkdoc,
        operation,
        ratios,
        wordTarget,
        analyze,
        language,
        instructions,
        destination: destinationFolder?.path || ""
      });
    } catch (err) {
      setComposerError(errorMessage(err));
      return;
    }
    setSubmitting(true);
    try {
      const result = await api.addEntry(entry);
      if (result?.batch) onBatch(result.batch);
      setSources([]);
      setUrlText("");
      setYoutubeText("");
      setWorkdocId("");
      setCheckedPaths([]);
      setComposerStatus(
        `Added ${operationLabel(entry.operation)} entry with ${entry.sources.length} source${entry.sources.length === 1 ? "" : "s"} to the batch.`
      );
    } catch (err) {
      setComposerError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }
  const workdocNeedsDestination = hasWorkdoc && ["summarize", "analyze", "research"].includes(operation);
  const webNeedsDestination = Boolean(urlText.trim() || youtubeText.trim());
  const destinationRequired = operation === "research" || workdocNeedsDestination || webNeedsDestination;
  return /* @__PURE__ */ jsxs("section", { className: "ck-section", "aria-labelledby": "ck-composer-title", children: [
    /* @__PURE__ */ jsxs("div", { className: "ck-section-head", children: [
      /* @__PURE__ */ jsx("h2", { id: "ck-composer-title", className: "ck-section-title", children: "Batch composer" }),
      /* @__PURE__ */ jsx("span", { className: "ck-muted", children: "Entries run sequentially; files, URLs, YouTube and pastes can share one entry." })
    ] }),
    editingLocked ? /* @__PURE__ */ jsx("div", { className: "ck-alert", "data-kind": "warn", children: "A batch is running. Queue editing and adding entries are locked until it finishes or is cancelled." }) : null,
    composerError ? /* @__PURE__ */ jsx("div", { className: "ck-alert", role: "alert", "data-kind": "error", children: composerError }) : null,
    /* @__PURE__ */ jsx("div", { className: "ck-status-line", role: "status", "aria-live": "polite", children: composerStatus }),
    /* @__PURE__ */ jsxs("div", { className: "ck-composer-grid", children: [
      /* @__PURE__ */ jsxs("div", { className: "ck-stack", children: [
        /* @__PURE__ */ jsx("h3", { className: "ck-subhead", children: "Local files and folders" }),
        filesError ? /* @__PURE__ */ jsx("div", { className: "ck-alert", role: "alert", "data-kind": "error", children: filesError }) : null,
        /* @__PURE__ */ jsxs("div", { className: "ck-row ck-row-wrap", children: [
          /* @__PURE__ */ jsx("button", { type: "button", className: "ck-btn", onClick: () => void grantFolder(), children: "Grant folder…" }),
          /* @__PURE__ */ jsx("button", { type: "button", className: "ck-btn", onClick: () => void refreshFolders(), children: "Refresh folders" })
        ] }),
        grantedFolders.length === 0 ? /* @__PURE__ */ jsx("p", { className: "ck-muted", children: "No folders granted yet. Grant a folder to browse its immediate source files." }) : /* @__PURE__ */ jsx("div", { className: "ck-folder-list", children: grantedFolders.map((folder) => /* @__PURE__ */ jsxs(
          "div",
          {
            className: "ck-folder-row",
            "data-active": folder.id === browseFolderId ? "true" : "false",
            children: [
              /* @__PURE__ */ jsxs("div", { className: "ck-folder-info", children: [
                /* @__PURE__ */ jsx("strong", { children: folder.name }),
                /* @__PURE__ */ jsx("span", { className: "ck-mono ck-muted", children: folder.path })
              ] }),
              /* @__PURE__ */ jsxs("div", { className: "ck-row ck-row-wrap", children: [
                /* @__PURE__ */ jsx(
                  "button",
                  {
                    type: "button",
                    className: "ck-btn",
                    "data-size": "small",
                    onClick: () => {
                      setBrowseFolderId(folder.id);
                      setCheckedPaths([]);
                      void loadFolder(folder);
                    },
                    children: "Browse"
                  }
                ),
                /* @__PURE__ */ jsx(
                  "button",
                  {
                    type: "button",
                    className: "ck-btn",
                    "data-size": "small",
                    onClick: () => addSources([{ kind: "folder", path: folder.path }]),
                    children: "Add recipe"
                  }
                ),
                /* @__PURE__ */ jsx("button", { type: "button", className: "ck-btn", "data-size": "small", onClick: () => useFolderAsDestination(folder), children: "Use as destination" })
              ] })
            ]
          },
          folder.id
        )) }),
        activeFolder ? /* @__PURE__ */ jsxs("div", { className: "ck-subcard", children: [
          /* @__PURE__ */ jsxs("div", { className: "ck-row ck-row-between ck-row-wrap", children: [
            /* @__PURE__ */ jsxs("span", { className: "ck-subhead", children: [
              "Immediate files in ",
              activeFolder.name
            ] }),
            /* @__PURE__ */ jsxs("div", { className: "ck-row ck-row-wrap", children: [
              /* @__PURE__ */ jsx(
                "button",
                {
                  type: "button",
                  className: "ck-btn",
                  "data-size": "small",
                  onClick: () => void loadFolder(activeFolder),
                  disabled: activeListingLoading,
                  children: activeListingLoading ? "Loading…" : "Refresh listing"
                }
              ),
              /* @__PURE__ */ jsx(
                "button",
                {
                  type: "button",
                  className: "ck-btn",
                  "data-size": "small",
                  onClick: addWholeFolder,
                  title: `Add folder recipe: ${activeFolder.path}`,
                  children: "Add whole folder"
                }
              )
            ] })
          ] }),
          activeListing?.error ? /* @__PURE__ */ jsx("div", { className: "ck-alert", role: "alert", "data-kind": "error", children: activeListing.error }) : null,
          activeListingLoading ? /* @__PURE__ */ jsx("p", { className: "ck-muted", children: "Listing folder…" }) : eligibleFiles.length === 0 ? /* @__PURE__ */ jsx("p", { className: "ck-muted", children: "No eligible immediate source files found." }) : /* @__PURE__ */ jsx("div", { className: "ck-file-list", role: "group", "aria-label": `Files in ${activeFolder.name}`, children: eligibleFiles.map((file) => {
            const checked = checkedPaths.includes(file.path);
            const checkboxId = `ck-file-${activeFolder.id}-${file.path.replace(/[^A-Za-z0-9_-]/g, "_")}`;
            return /* @__PURE__ */ jsxs("label", { className: "ck-check-row", htmlFor: checkboxId, children: [
              /* @__PURE__ */ jsx(
                "input",
                {
                  id: checkboxId,
                  type: "checkbox",
                  checked,
                  onChange: (event) => setCheckedPaths(
                    (prev) => event.target.checked ? [...prev, file.path] : prev.filter((item) => item !== file.path)
                  )
                }
              ),
              /* @__PURE__ */ jsx("span", { children: file.name })
            ] }, file.path);
          }) }),
          activeListing?.truncated ? /* @__PURE__ */ jsx("p", { className: "ck-field-hint", children: "Listing was truncated by the host; only the shown files are selectable." }) : null,
          /* @__PURE__ */ jsxs("div", { className: "ck-row ck-row-wrap", children: [
            /* @__PURE__ */ jsxs(
              "button",
              {
                type: "button",
                className: "ck-btn",
                "data-size": "small",
                onClick: addSelectedFiles,
                disabled: !checkedPaths.length,
                children: [
                  "Add selected files (",
                  checkedPaths.length,
                  ")"
                ]
              }
            ),
            /* @__PURE__ */ jsx(
              "button",
              {
                type: "button",
                className: "ck-btn",
                "data-size": "small",
                onClick: () => setCheckedPaths(eligibleFiles.map((file) => file.path)),
                disabled: !eligibleFiles.length,
                children: "Select all"
              }
            ),
            /* @__PURE__ */ jsx(
              "button",
              {
                type: "button",
                className: "ck-btn",
                "data-size": "small",
                onClick: () => setCheckedPaths([]),
                disabled: !checkedPaths.length,
                children: "Clear selection"
              }
            )
          ] })
        ] }) : null
      ] }),
      /* @__PURE__ */ jsxs("div", { className: "ck-stack", children: [
        /* @__PURE__ */ jsx("h3", { className: "ck-subhead", children: "Web, YouTube and destination" }),
        /* @__PURE__ */ jsxs("div", { className: "ck-field", children: [
          /* @__PURE__ */ jsx("label", { htmlFor: "ck-urls", children: "Web URLs" }),
          /* @__PURE__ */ jsx(
            "textarea",
            {
              id: "ck-urls",
              className: "ck-input ck-textarea",
              value: urlText,
              onChange: (event) => setUrlText(event.target.value),
              onBlur: () => persistSetting({ last_web_url: urlText }),
              placeholder: "https://example.com/article",
              rows: 2,
              "aria-describedby": "ck-urls-hint"
            }
          ),
          /* @__PURE__ */ jsxs("span", { id: "ck-urls-hint", className: "ck-field-hint", children: [
            parsedUrls.urls.length,
            " URL",
            parsedUrls.urls.length === 1 ? "" : "s",
            " ready",
            parsedUrls.invalid.length ? ` · invalid: ${parsedUrls.invalid.join(", ")}` : ""
          ] })
        ] }),
        /* @__PURE__ */ jsxs("div", { className: "ck-field", children: [
          /* @__PURE__ */ jsx("label", { htmlFor: "ck-youtube", children: "YouTube URLs or video IDs" }),
          /* @__PURE__ */ jsx(
            "textarea",
            {
              id: "ck-youtube",
              className: "ck-input ck-textarea",
              value: youtubeText,
              onChange: (event) => setYoutubeText(event.target.value),
              onBlur: () => persistSetting({ last_youtube_url: youtubeText }),
              placeholder: "https://www.youtube.com/watch?v=… or 11-character ID",
              rows: 2,
              "aria-describedby": "ck-youtube-hint"
            }
          ),
          /* @__PURE__ */ jsxs("span", { id: "ck-youtube-hint", className: "ck-field-hint", children: [
            parsedYouTube.refs.length,
            " YouTube input",
            parsedYouTube.refs.length === 1 ? "" : "s",
            " ready",
            parsedYouTube.invalid.length ? ` · invalid: ${parsedYouTube.invalid.join(", ")}` : ""
          ] })
        ] }),
        /* @__PURE__ */ jsxs("div", { className: "ck-field", children: [
          /* @__PURE__ */ jsxs("span", { className: "ck-label", children: [
            "Destination folder",
            destinationRequired ? " *" : " (optional)"
          ] }),
          /* @__PURE__ */ jsxs("div", { className: "ck-row ck-row-wrap", children: [
            /* @__PURE__ */ jsx("button", { type: "button", className: "ck-btn", onClick: () => void chooseDestination(), children: destinationFolder ? "Change destination…" : "Choose destination…" }),
            destinationFolder ? /* @__PURE__ */ jsx(
              "button",
              {
                type: "button",
                className: "ck-btn",
                "data-size": "small",
                onClick: () => setDestinationFolder(null),
                children: "Clear"
              }
            ) : null
          ] }),
          /* @__PURE__ */ jsx("span", { className: "ck-mono ck-muted", "aria-live": "polite", children: destinationFolder ? destinationFolder.path : "No destination folder selected." }),
          /* @__PURE__ */ jsx("span", { className: "ck-field-hint", children: "Required for web/YouTube captures, research, and paste files. Local files without a destination write beside the source." })
        ] })
      ] })
    ] }),
    /* @__PURE__ */ jsxs("div", { className: "ck-subcard", children: [
      /* @__PURE__ */ jsxs("div", { className: "ck-row ck-row-between ck-row-wrap", children: [
        /* @__PURE__ */ jsxs("div", { className: "ck-field ck-stack-grow", children: [
          /* @__PURE__ */ jsx("label", { htmlFor: "ck-composer-workdoc", children: "Paste working document" }),
          /* @__PURE__ */ jsxs(
            "select",
            {
              id: "ck-composer-workdoc",
              className: "ck-input",
              value: workdocId,
              onChange: (event) => setWorkdocId(event.target.value),
              children: [
                /* @__PURE__ */ jsx("option", { value: "", children: "No paste selected" }),
                workdocs.map((doc) => /* @__PURE__ */ jsxs("option", { value: doc.id, children: [
                  doc.title,
                  " · ",
                  doc.head_rev
                ] }, doc.id))
              ]
            }
          )
        ] }),
        /* @__PURE__ */ jsx(
          "button",
          {
            type: "button",
            className: "ck-btn",
            onClick: () => setShowNewPaste((prev) => !prev),
            disabled: submitting,
            children: showNewPaste ? "Close new paste" : "New paste"
          }
        )
      ] }),
      showNewPaste ? /* @__PURE__ */ jsx(
        NewPasteForm,
        {
          api,
          idPrefix: "ck-composer-newpaste",
          onCreated: (created) => void handlePasteCreated(created),
          onCancel: () => setShowNewPaste(false)
        }
      ) : null,
      workdocs.length === 0 && !showNewPaste ? /* @__PURE__ */ jsx("p", { className: "ck-muted", children: "No paste documents yet. Use New paste to create one." }) : null
    ] }),
    /* @__PURE__ */ jsxs("div", { className: "ck-subcard", children: [
      /* @__PURE__ */ jsxs("div", { className: "ck-row ck-row-between ck-row-wrap", children: [
        /* @__PURE__ */ jsx("h3", { className: "ck-subhead", children: "Sources in this entry" }),
        sources.length ? /* @__PURE__ */ jsx("button", { type: "button", className: "ck-btn", "data-size": "small", onClick: () => setSources([]), children: "Clear local sources" }) : null
      ] }),
      sources.length === 0 && !workdocId && !urlText.trim() && !youtubeText.trim() ? /* @__PURE__ */ jsx("p", { className: "ck-muted", children: "No sources selected yet. Add files or a whole folder, enter URLs/YouTube inputs, or choose a paste document." }) : /* @__PURE__ */ jsxs("div", { className: "ck-source-chips", children: [
        sources.map((source) => /* @__PURE__ */ jsxs("span", { className: "ck-source-chip", children: [
          /* @__PURE__ */ jsx("span", { title: source.path || source.url || source.ref, children: sourceLabel(source) }),
          /* @__PURE__ */ jsx(
            "button",
            {
              type: "button",
              className: "ck-x",
              "aria-label": `Remove ${sourceLabel(source)}`,
              onClick: () => setSources((prev) => prev.filter((item) => sourceKey(item) !== sourceKey(source))),
              children: "×"
            }
          )
        ] }, sourceKey(source))),
        parsedUrls.urls.map((url) => /* @__PURE__ */ jsx("span", { className: "ck-source-chip", children: /* @__PURE__ */ jsx("span", { title: url, children: url }) }, `url:${url}`)),
        parsedYouTube.refs.map((ref) => /* @__PURE__ */ jsx("span", { className: "ck-source-chip", children: /* @__PURE__ */ jsx("span", { title: ref, children: sourceLabel({ kind: "youtube", ref }) }) }, `youtube:${ref}`)),
        selectedWorkdoc ? /* @__PURE__ */ jsxs("span", { className: "ck-source-chip", children: [
          /* @__PURE__ */ jsxs("span", { children: [
            "Paste: ",
            selectedWorkdoc.title
          ] }),
          /* @__PURE__ */ jsx(
            "button",
            {
              type: "button",
              className: "ck-x",
              "aria-label": `Remove paste ${selectedWorkdoc.title}`,
              onClick: () => setWorkdocId(""),
              children: "×"
            }
          )
        ] }) : null
      ] })
    ] }),
    /* @__PURE__ */ jsxs("div", { className: "ck-composer-grid", children: [
      /* @__PURE__ */ jsxs("div", { className: "ck-stack", children: [
        /* @__PURE__ */ jsxs("div", { className: "ck-field", children: [
          /* @__PURE__ */ jsx("label", { htmlFor: "ck-operation", children: "Operation" }),
          /* @__PURE__ */ jsx(
            "select",
            {
              id: "ck-operation",
              className: "ck-input",
              value: operation,
              onChange: (event) => setOperation(event.target.value),
              children: allowedOps.map((id) => /* @__PURE__ */ jsx("option", { value: id, children: operationLabel(id) }, id))
            }
          ),
          hasWorkdoc ? /* @__PURE__ */ jsx("span", { className: "ck-field-hint", children: "Paste sources support Summarize, Analyze, Research and Suggest topics here. Quick Translate/Proofread live in the paste editor." }) : null
        ] }),
        operation === "summarize" ? /* @__PURE__ */ jsxs("div", { className: "ck-subcard", children: [
          /* @__PURE__ */ jsx("span", { className: "ck-label", children: "Length targets" }),
          /* @__PURE__ */ jsx("div", { className: "ck-target-row", children: TARGET_RATIOS.map((item) => /* @__PURE__ */ jsxs("label", { className: "ck-check-row", children: [
            /* @__PURE__ */ jsx(
              "input",
              {
                type: "checkbox",
                checked: ratios.includes(item.value),
                onChange: () => toggleRatio(item.value)
              }
            ),
            item.label
          ] }, item.value)) }),
          /* @__PURE__ */ jsxs("div", { className: "ck-field", children: [
            /* @__PURE__ */ jsx("label", { htmlFor: "ck-word-target", children: "Word target (0 = off, or 20–10000)" }),
            /* @__PURE__ */ jsx(
              "input",
              {
                id: "ck-word-target",
                className: "ck-input",
                type: "number",
                min: "0",
                max: "10000",
                step: "1",
                value: wordTarget,
                onChange: (event) => changeWordTarget(event.target.value),
                placeholder: "0"
              }
            ),
            parsedWord.error ? /* @__PURE__ */ jsx("span", { className: "ck-field-hint", children: parsedWord.error }) : null
          ] }),
          /* @__PURE__ */ jsxs("label", { className: "ck-check-row", children: [
            /* @__PURE__ */ jsx("input", { type: "checkbox", checked: analyze, onChange: (event) => setAnalyze(event.target.checked) }),
            "Intelligence analysis"
          ] })
        ] }) : null,
        operation === "translate" ? /* @__PURE__ */ jsxs("div", { className: "ck-field", children: [
          /* @__PURE__ */ jsx("label", { htmlFor: "ck-translate-language", children: "Translate to" }),
          /* @__PURE__ */ jsx(
            "select",
            {
              id: "ck-translate-language",
              className: "ck-input",
              value: language,
              onChange: (event) => setLanguage(event.target.value),
              children: LANGUAGES.map((item) => /* @__PURE__ */ jsx("option", { value: item.value, children: item.value === "auto" ? "Auto-detect" : item.label }, item.value))
            }
          )
        ] }) : null,
        operation === "research" ? /* @__PURE__ */ jsxs("div", { className: "ck-field", children: [
          /* @__PURE__ */ jsx("label", { htmlFor: "ck-research-instructions", children: "Research instructions *" }),
          /* @__PURE__ */ jsx(
            "textarea",
            {
              id: "ck-research-instructions",
              className: "ck-input ck-textarea",
              value: instructions,
              onChange: (event) => setInstructions(event.target.value),
              placeholder: "What should the deep research investigate?",
              rows: 3
            }
          ),
          /* @__PURE__ */ jsx("span", { className: "ck-field-hint", children: "Deep research requires instructions and a destination folder." })
        ] }) : null,
        operation === "proofread" ? /* @__PURE__ */ jsx("p", { className: "ck-muted", children: "Corrects spelling, grammar and punctuation in the text's own language(s)." }) : null,
        operation === "analyze" ? /* @__PURE__ */ jsx("p", { className: "ck-muted", children: "Runs the intelligence-analysis skill via Hermes on each source." }) : null,
        operation === "suggest" ? /* @__PURE__ */ jsx("p", { className: "ck-muted", children: "Suggests 3–5 numbered research questions without starting research." }) : null
      ] }),
      /* @__PURE__ */ jsxs("div", { className: "ck-stack", children: [
        /* @__PURE__ */ jsxs("div", { className: "ck-field", children: [
          /* @__PURE__ */ jsx("span", { className: "ck-label", children: "Entry summary" }),
          /* @__PURE__ */ jsxs("div", { className: "ck-kv", children: [
            /* @__PURE__ */ jsxs("span", { children: [
              "Operation: ",
              operationLabel(operation)
            ] }),
            /* @__PURE__ */ jsxs("span", { children: [
              "Targets:",
              " ",
              formatEntryTargets({
                operation,
                targets: parsedWord.tag ? [...ratios, parsedWord.tag] : ratios,
                analyze,
                language
              })
            ] }),
            /* @__PURE__ */ jsxs("span", { children: [
              "Destination: ",
              destinationFolder ? destinationFolder.path : "source folder / none"
            ] })
          ] })
        ] }),
        /* @__PURE__ */ jsx("div", { className: "ck-row ck-row-wrap", children: /* @__PURE__ */ jsx(
          "button",
          {
            type: "button",
            className: "ck-btn",
            "data-variant": "primary",
            onClick: () => void addToBatch(),
            disabled: submitting || editingLocked,
            children: submitting ? "Adding…" : "Add to batch"
          }
        ) }),
        /* @__PURE__ */ jsx("p", { className: "ck-field-hint", children: "Valid combinations are checked here and again by the backend. Server validation errors stay visible above." })
      ] })
    ] })
  ] });
}
function QueuePanel({ api, entries, editingLocked, onBatch }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function reorder(entryId, direction) {
    if (busy) return;
    const index = entries.findIndex((entry) => entry.id === entryId);
    const target = direction === "up" ? index - 1 : index + 1;
    if (index < 0 || target < 0 || target >= entries.length) return;
    const ids = entries.map((entry) => entry.id);
    const [moving] = ids.splice(index, 1);
    ids.splice(target, 0, moving);
    setBusy(true);
    setError("");
    try {
      const result = await api.reorderBatch(ids);
      if (result?.batch) onBatch(result.batch);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  async function remove(entryId) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await api.deleteEntry(entryId);
      if (result?.batch) onBatch(result.batch);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  async function clear() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await api.clearBatch();
      if (result?.batch) onBatch(result.batch);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  const locked = editingLocked || busy;
  return /* @__PURE__ */ jsxs("section", { className: "ck-section", "aria-labelledby": "ck-queue-title", children: [
    /* @__PURE__ */ jsxs("div", { className: "ck-section-head", children: [
      /* @__PURE__ */ jsx("h2", { id: "ck-queue-title", className: "ck-section-title", children: "Batch queue" }),
      /* @__PURE__ */ jsxs("div", { className: "ck-row ck-row-wrap", children: [
        /* @__PURE__ */ jsxs("span", { className: "ck-chip", children: [
          entries.length,
          " entr",
          entries.length === 1 ? "y" : "ies"
        ] }),
        /* @__PURE__ */ jsx(
          "button",
          {
            type: "button",
            className: "ck-btn",
            "data-size": "small",
            "data-variant": "danger",
            onClick: () => void clear(),
            disabled: !entries.length || locked,
            children: "Clear queue"
          }
        )
      ] })
    ] }),
    error ? /* @__PURE__ */ jsx("div", { className: "ck-alert", role: "alert", "data-kind": "error", children: error }) : null,
    entries.length === 0 ? /* @__PURE__ */ jsx("div", { className: "ck-empty", children: "The batch queue is empty. Build an entry above." }) : /* @__PURE__ */ jsx("div", { className: "ck-queue-list", children: entries.map((entry, index) => {
      const summary = summarizeSources(entry.sources);
      return /* @__PURE__ */ jsxs("article", { className: "ck-entry", children: [
        /* @__PURE__ */ jsxs("div", { className: "ck-entry-head", children: [
          /* @__PURE__ */ jsxs("div", { className: "ck-stack-grow", children: [
            /* @__PURE__ */ jsxs("div", { className: "ck-entry-title", children: [
              index + 1,
              ". ",
              operationLabel(entry.operation)
            ] }),
            /* @__PURE__ */ jsxs("div", { className: "ck-entry-meta", children: [
              /* @__PURE__ */ jsx("span", { children: summary.text }),
              /* @__PURE__ */ jsxs("span", { children: [
                "Targets: ",
                formatEntryTargets(entry)
              ] }),
              entry.destination ? /* @__PURE__ */ jsxs("span", { className: "ck-mono", children: [
                "Dest: ",
                entry.destination
              ] }) : null
            ] })
          ] }),
          /* @__PURE__ */ jsxs("div", { className: "ck-row", children: [
            /* @__PURE__ */ jsx(
              "button",
              {
                type: "button",
                className: "ck-btn",
                "data-size": "small",
                "aria-label": `Move ${operationLabel(entry.operation)} entry up`,
                disabled: locked || index === 0,
                onClick: () => void reorder(entry.id, "up"),
                children: "↑"
              }
            ),
            /* @__PURE__ */ jsx(
              "button",
              {
                type: "button",
                className: "ck-btn",
                "data-size": "small",
                "aria-label": `Move ${operationLabel(entry.operation)} entry down`,
                disabled: locked || index === entries.length - 1,
                onClick: () => void reorder(entry.id, "down"),
                children: "↓"
              }
            ),
            /* @__PURE__ */ jsx(
              "button",
              {
                type: "button",
                className: "ck-btn",
                "data-size": "small",
                "data-variant": "danger",
                onClick: () => void remove(entry.id),
                disabled: locked,
                children: "Remove"
              }
            )
          ] })
        ] }),
        summary.labels.length ? /* @__PURE__ */ jsx("div", { className: "ck-source-list", "aria-label": "Sources", children: summary.labels.map((label, labelIndex) => /* @__PURE__ */ jsx("span", { className: "ck-source-pill", title: label, children: label }, `${entry.id}-${labelIndex}`)) }) : null,
        entry.operation === "research" && entry.instructions ? /* @__PURE__ */ jsxs("div", { className: "ck-message", children: [
          "Instructions: ",
          entry.instructions
        ] }) : null,
        entry.operation === "translate" ? /* @__PURE__ */ jsxs("div", { className: "ck-message", children: [
          "Language: ",
          languageLabel(entry.language)
        ] }) : null
      ] }, entry.id);
    }) })
  ] });
}
function RunPanel({ run, activeRun, runBusy, onRetry, onReveal }) {
  const failed = run && Array.isArray(run.items) ? run.items.filter((item) => item.status === "error").length : run?.counts?.failed || 0;
  const counts = run?.counts || {};
  const hasActive = Boolean(activeRun);
  return /* @__PURE__ */ jsxs("section", { className: "ck-section", "aria-labelledby": "ck-run-title", children: [
    /* @__PURE__ */ jsxs("div", { className: "ck-section-head", children: [
      /* @__PURE__ */ jsx("h2", { id: "ck-run-title", className: "ck-section-title", children: "Run results" }),
      /* @__PURE__ */ jsxs("div", { className: "ck-row ck-row-wrap", children: [
        run ? /* @__PURE__ */ jsx("span", { className: "ck-chip", "data-tone": run.status === "failed" ? "error" : run.status === "running" ? "accent" : run.status === "completed" ? "ok" : void 0, children: statusLabel(run.status) }) : null,
        /* @__PURE__ */ jsxs(
          "button",
          {
            type: "button",
            className: "ck-btn",
            "data-size": "small",
            onClick: () => run && onRetry(run.id),
            disabled: !run || hasActive || runBusy || failed === 0,
            title: failed === 0 ? "No failed items in this run" : "Re-queue failed items and start a new run",
            children: [
              "Retry failed",
              failed ? ` (${failed})` : ""
            ]
          }
        )
      ] })
    ] }),
    !run ? /* @__PURE__ */ jsx("div", { className: "ck-empty", children: "No batch run yet. Add entries to the queue and press Run batch." }) : /* @__PURE__ */ jsxs(Fragment, { children: [
      /* @__PURE__ */ jsxs("div", { className: "ck-kv", children: [
        /* @__PURE__ */ jsxs("span", { className: "ck-mono", children: [
          "Run ",
          run.id
        ] }),
        run.started_at ? /* @__PURE__ */ jsxs("span", { children: [
          "Started: ",
          run.started_at
        ] }) : null,
        run.finished_at ? /* @__PURE__ */ jsxs("span", { children: [
          "Finished: ",
          run.finished_at
        ] }) : null,
        /* @__PURE__ */ jsxs("span", { children: [
          "Total: ",
          counts.total ?? run.items?.length ?? 0
        ] }),
        /* @__PURE__ */ jsxs("span", { children: [
          "OK: ",
          counts.ok ?? 0
        ] }),
        /* @__PURE__ */ jsxs("span", { children: [
          "Skipped: ",
          counts.skipped ?? 0
        ] }),
        /* @__PURE__ */ jsxs("span", { children: [
          "Failed: ",
          counts.failed ?? 0
        ] }),
        /* @__PURE__ */ jsxs("span", { children: [
          "Cancelled: ",
          counts.cancelled ?? 0
        ] })
      ] }),
      run.fatal ? /* @__PURE__ */ jsx("div", { className: "ck-alert", role: "alert", "data-kind": "error", children: run.fatal }) : null,
      run.items?.length ? /* @__PURE__ */ jsx("div", { className: "ck-run-items", children: run.items.map((item) => /* @__PURE__ */ jsxs("article", { className: "ck-run-item", children: [
        /* @__PURE__ */ jsxs("div", { className: "ck-run-item-head", children: [
          /* @__PURE__ */ jsxs("div", { className: "ck-stack-grow", children: [
            /* @__PURE__ */ jsx("div", { className: "ck-run-item-title", children: item.source_display || item.source?.path || item.source?.url || item.source?.doc_id || "Source" }),
            /* @__PURE__ */ jsxs("div", { className: "ck-run-meta", children: [
              /* @__PURE__ */ jsx("span", { children: operationLabel(item.operation) }),
              /* @__PURE__ */ jsxs("span", { children: [
                "@",
                stepLabel(item.step)
              ] }),
              item.destination ? /* @__PURE__ */ jsxs("span", { className: "ck-mono", children: [
                "Dest: ",
                item.destination
              ] }) : null
            ] })
          ] }),
          /* @__PURE__ */ jsx("span", { className: "ck-badge", "data-status": item.status, children: item.status === "ok" ? "OK" : statusLabel(item.status) })
        ] }),
        item.message ? /* @__PURE__ */ jsx("div", { className: "ck-message", "data-tone": item.status === "error" ? "error" : void 0, children: item.message }) : null,
        item.words != null || item.target_words != null ? /* @__PURE__ */ jsxs("div", { className: "ck-kv", children: [
          item.words != null ? /* @__PURE__ */ jsxs("span", { children: [
            "Words: ",
            item.words
          ] }) : null,
          item.target_words != null ? /* @__PURE__ */ jsxs("span", { children: [
            "Target: ",
            item.target_words
          ] }) : null,
          item.within_tolerance === false ? /* @__PURE__ */ jsx("span", { children: "Off target tolerance" }) : null,
          item.attempts != null ? /* @__PURE__ */ jsxs("span", { children: [
            "Attempts: ",
            item.attempts
          ] }) : null,
          item.chunks != null ? /* @__PURE__ */ jsxs("span", { children: [
            "Chunks: ",
            item.chunks
          ] }) : null
        ] }) : null,
        item.outputs?.length ? /* @__PURE__ */ jsx("div", { className: "ck-outputs", "aria-label": "Outputs", children: item.outputs.map((output) => /* @__PURE__ */ jsxs("div", { className: "ck-output-row", children: [
          /* @__PURE__ */ jsx("span", { className: "ck-output-path", children: outputLabel(output) }),
          isRevealablePath(output) ? /* @__PURE__ */ jsx(
            "button",
            {
              type: "button",
              className: "ck-btn",
              "data-size": "small",
              "aria-label": `Reveal ${outputLabel(output)}`,
              onClick: () => void onReveal(output),
              children: "Reveal"
            }
          ) : null
        ] }, output)) }) : null,
        item.report_path ? /* @__PURE__ */ jsxs("div", { className: "ck-output-row", children: [
          /* @__PURE__ */ jsx("span", { className: "ck-output-path", children: item.report_path }),
          isRevealablePath(item.report_path) ? /* @__PURE__ */ jsx(
            "button",
            {
              type: "button",
              className: "ck-btn",
              "data-size": "small",
              "aria-label": `Reveal report ${item.report_path}`,
              onClick: () => void onReveal(item.report_path),
              children: "Reveal report"
            }
          ) : null
        ] }) : null,
        item.summary_excerpt ? /* @__PURE__ */ jsxs("details", { className: "ck-details", children: [
          /* @__PURE__ */ jsx("summary", { children: "Report excerpt" }),
          /* @__PURE__ */ jsx("div", { className: "ck-message", children: item.summary_excerpt })
        ] }) : null,
        item.suggestions?.length ? /* @__PURE__ */ jsxs("details", { className: "ck-details", children: [
          /* @__PURE__ */ jsxs("summary", { children: [
            "Suggested research topics (",
            item.suggestions.length,
            ")"
          ] }),
          /* @__PURE__ */ jsx("ol", { children: item.suggestions.map((suggestion, idx) => /* @__PURE__ */ jsx("li", { children: suggestion }, idx)) })
        ] }) : null
      ] }, item.id)) }) : /* @__PURE__ */ jsx("div", { className: "ck-empty", children: "This run has no expanded items yet." })
    ] })
  ] });
}
function LogPanel({ logs, onClear }) {
  return /* @__PURE__ */ jsxs("section", { className: "ck-section", "aria-labelledby": "ck-log-title", children: [
    /* @__PURE__ */ jsxs("div", { className: "ck-section-head", children: [
      /* @__PURE__ */ jsx("h2", { id: "ck-log-title", className: "ck-section-title", children: "Activity log" }),
      /* @__PURE__ */ jsxs("div", { className: "ck-row ck-row-wrap", children: [
        /* @__PURE__ */ jsxs("span", { className: "ck-chip", children: [
          logs.length,
          " / 500 lines"
        ] }),
        /* @__PURE__ */ jsx("button", { type: "button", className: "ck-btn", "data-size": "small", onClick: onClear, disabled: !logs.length, children: "Clear local" })
      ] })
    ] }),
    /* @__PURE__ */ jsx("div", { className: "ck-log", role: "log", "aria-label": "Activity log", children: logs.length === 0 ? /* @__PURE__ */ jsx("div", { className: "ck-muted", children: "No log lines yet." }) : logs.map((line) => /* @__PURE__ */ jsxs("div", { className: "ck-log-line", "data-status": line.status || "", children: [
      /* @__PURE__ */ jsx("span", { className: "ck-log-time", children: line.time || "" }),
      /* @__PURE__ */ jsx("span", { className: "ck-log-status", children: line.status || line.level || "INFO" }),
      /* @__PURE__ */ jsx("span", { className: "ck-log-text", children: line.text || "" })
    ] }, line.seq)) })
  ] });
}
function WorkdocEditor({ ctx, api, workdocs, setWorkdocs, refreshWorkdocs, onQuickActiveChange }) {
  const [selectedDocId, setSelectedDocId] = useState("");
  const [doc, setDoc] = useState(null);
  const [editorText, setEditorText] = useState("");
  const [savedText, setSavedText] = useState("");
  const [docLoading, setDocLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editorError, setEditorError] = useState("");
  const [editorStatus, setEditorStatus] = useState("");
  const [conflict, setConflict] = useState(null);
  const [quickJob, setQuickJob] = useState(null);
  const [proposed, setProposed] = useState(null);
  const [translateTarget, setTranslateTarget] = useState("auto");
  const [historyDoc, setHistoryDoc] = useState(null);
  const [historyRevId, setHistoryRevId] = useState("");
  const [showNewPaste, setShowNewPaste] = useState(false);
  const hydrated = useRef(false);
  const destinationRestored = useRef(false);
  const [applying, setApplying] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [copying, setCopying] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const quickPollBusy = useRef(false);
  const savingRef = useRef(false);
  const selectedDocIdRef = useRef("");
  useEffect(() => {
    selectedDocIdRef.current = selectedDocId;
  }, [selectedDocId]);
  const dirty = Boolean(doc) && editorText !== savedText;
  const quickBusy = Boolean(quickJob && (quickJob.status === "queued" || quickJob.status === "running"));
  useEffect(() => {
    if (onQuickActiveChange) onQuickActiveChange(quickBusy);
  }, [quickBusy, onQuickActiveChange]);
  useEffect(() => {
    return () => {
      if (onQuickActiveChange) onQuickActiveChange(false);
    };
  }, [onQuickActiveChange]);
  async function openWorkdoc(docId, options = {}) {
    if (!docId) {
      setSelectedDocId("");
      setDoc(null);
      setEditorText("");
      setSavedText("");
      setConflict(null);
      setProposed(null);
      setQuickJob(null);
      setHistoryDoc(null);
      setHistoryRevId("");
      return;
    }
    if (quickBusy && doc && doc.id !== docId)
      return setEditorError("Wait for or cancel the active quick operation before switching documents.");
    if (!options.force && doc && doc.id !== docId && dirty) {
      setEditorError("Save or discard your unsaved changes before opening another document.");
      return;
    }
    if (!options.force && doc && doc.id === docId) return;
    setDocLoading(true);
    setEditorError("");
    try {
      const data = await api.getWorkdoc(docId);
      setSelectedDocId(docId);
      setDoc(data);
      setEditorText(data.text ?? "");
      setSavedText(data.text ?? "");
      setConflict(null);
      setProposed(null);
      setQuickJob(null);
      setHistoryDoc(null);
      setHistoryRevId("");
      setEditorStatus("");
    } catch (err) {
      setEditorError(errorMessage(err));
    } finally {
      setDocLoading(false);
    }
  }
  function handlePasteCreated(created) {
    const summary = summaryFromDoc(created);
    setWorkdocs((prev) => [summary, ...prev.filter((item) => item.id !== summary.id)]);
    setSelectedDocId(created.id);
    setDoc(created);
    setEditorText(created.text ?? "");
    setSavedText(created.text ?? "");
    setConflict(null);
    setProposed(null);
    setQuickJob(null);
    setHistoryDoc(null);
    setHistoryRevId("");
    setEditorError("");
    setEditorStatus(`Created paste "${created.title}".`);
    setShowNewPaste(false);
    void refreshWorkdocs();
  }
  function discardEdits() {
    if (!doc) return;
    setEditorText(savedText);
    setEditorError("");
    setEditorStatus("Reverted unsaved edits.");
  }
  async function saveDoc({ automatic = false } = {}) {
    if (!doc || savingRef.current) return null;
    savingRef.current = true;
    const snapshot = editorText;
    setSaving(true);
    if (!automatic) {
      setEditorError("");
      setEditorStatus("");
    }
    try {
      const saved = await api.saveWorkdoc(doc.id, { text: snapshot, parent: doc.head_rev });
      setDoc(saved);
      setEditorText((current) => current === snapshot ? saved.text ?? snapshot : current);
      setSavedText(saved.text ?? snapshot);
      setConflict(null);
      setHistoryDoc(null);
      setHistoryRevId("");
      setEditorStatus(automatic ? "Autosaved on disk." : "Saved.");
      void refreshWorkdocs();
      return saved;
    } catch (err) {
      const info = parseApiError(err);
      if (info.status === 409) {
        setConflict({ message: info.message || "The document changed in another window.", headRev: info.headRev || null });
      } else {
        setEditorError(info.message);
      }
      return null;
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }
  useEffect(() => {
    if (!doc || !dirty || saving || conflict) return void 0;
    const dispose = ctx.setTimeout(() => {
      void saveDoc({ automatic: true });
    }, 750);
    return typeof dispose === "function" ? dispose : void 0;
  }, [ctx, doc, dirty, editorText, savedText, saving, conflict]);
  async function reloadAfterConflict() {
    if (!doc) return;
    setDocLoading(true);
    setEditorError("");
    try {
      const latest = await api.getWorkdoc(doc.id);
      setDoc(latest);
      setEditorText(latest.text ?? "");
      setSavedText(latest.text ?? "");
      setConflict(null);
      setHistoryDoc(null);
      setHistoryRevId("");
      setEditorStatus("Loaded the latest revision.");
      void refreshWorkdocs();
    } catch (err) {
      setEditorError(errorMessage(err));
    } finally {
      setDocLoading(false);
    }
  }
  async function deleteCurrentDoc() {
    if (!doc || quickBusy) return;
    setEditorError("");
    try {
      await api.deleteWorkdoc(doc.id);
      setConfirmDelete(false);
      setSelectedDocId("");
      setDoc(null);
      setEditorText("");
      setSavedText("");
      setConflict(null);
      setProposed(null);
      setQuickJob(null);
      setHistoryDoc(null);
      setHistoryRevId("");
      setEditorStatus("Deleted the working document and its revision history.");
      void refreshWorkdocs();
    } catch (err) {
      setEditorError(errorMessage(err));
    }
  }
  async function copyEditorText() {
    if (copying) return;
    setCopying(true);
    try {
      const ok = await ctx.os.writeClipboard(editorText);
      if (ok) setEditorStatus("Copied unsaved text to the clipboard.");
      else setEditorError("Clipboard is unavailable.");
    } catch (err) {
      setEditorError(errorMessage(err));
    } finally {
      setCopying(false);
    }
  }
  async function startTransform(operation) {
    if (!doc) return setEditorError("Select a working document first.");
    if (quickBusy) return;
    if (conflict) {
      setEditorError("Resolve the revision conflict before translating or proofreading.");
      return;
    }
    setEditorError("");
    setEditorStatus("");
    try {
      let activeDoc = doc;
      if (dirty) {
        if (savingRef.current) {
          setEditorError("An autosave is in progress. Try the action again in a moment.");
          return;
        }
        activeDoc = await saveDoc({ automatic: true });
        if (!activeDoc) return;
      }
      const target = operation === "translate" ? translateTarget : "auto";
      const job = await api.transformWorkdoc(doc.id, {
        parent: activeDoc.head_rev,
        operation,
        target
      });
      setQuickJob(job);
      setProposed(null);
      setEditorStatus(`${operationLabel(operation)} queued…`);
    } catch (err) {
      setEditorError(errorMessage(err));
    }
  }
  async function cancelQuick() {
    if (!quickJob) return;
    try {
      const job = await api.cancelQuickJob(quickJob.id);
      setQuickJob(job);
      if (job?.status === "cancelled") {
        setQuickJob(null);
        setEditorStatus("Quick operation cancelled.");
      }
    } catch (err) {
      setEditorError(errorMessage(err));
    }
  }
  async function handleCompletedQuick(job) {
    if (job.stale) {
      if (!job.result_rev) {
        setEditorError("Translation/proofreading finished without a result revision.");
        setQuickJob(null);
        return;
      }
      try {
        const proposal = await api.getWorkdoc(job.doc_id, job.result_rev);
        setProposed({
          result_rev: job.result_rev,
          text: proposal.text ?? "",
          head_rev: proposal.head_rev || proposal.revision?.parent || "",
          doc_id: job.doc_id,
          job
        });
        setEditorStatus(`Document changed while ${job.operation} was running — review the proposed result.`);
      } catch (err) {
        setEditorError(errorMessage(err));
        setQuickJob(null);
      }
      return;
    }
    try {
      const latest = await api.getWorkdoc(job.doc_id);
      if (selectedDocIdRef.current === job.doc_id || !selectedDocIdRef.current) {
        setSelectedDocId(job.doc_id);
        setDoc(latest);
        setEditorText(latest.text ?? "");
        setSavedText(latest.text ?? "");
        setConflict(null);
        setHistoryDoc(null);
        setHistoryRevId("");
      }
      setEditorStatus(
        `${operationLabel(job.operation)} completed${job.direction ? ` (${job.direction})` : ""}.`
      );
      setQuickJob(null);
      setProposed(null);
      void refreshWorkdocs();
    } catch (err) {
      setEditorError(errorMessage(err));
      setQuickJob(null);
    }
  }
  useEffect(() => {
    if (!quickJob || !["queued", "running"].includes(quickJob.status)) return;
    const jobId = quickJob.id;
    let stopped = false;
    const tick = async () => {
      if (stopped || quickPollBusy.current) return;
      quickPollBusy.current = true;
      try {
        const job = await api.getQuickJob(jobId);
        if (stopped) return;
        setQuickJob(job);
        if (job.status === "completed") {
          await handleCompletedQuick(job);
        } else if (job.status === "cancelled") {
          setEditorError("");
          setQuickJob(null);
          setEditorStatus("Quick operation cancelled.");
        } else if (job.status === "error") {
          setEditorError(job.error || `Quick ${job.operation} failed.`);
          setQuickJob(null);
          setEditorStatus("Quick operation failed.");
        }
      } catch (err) {
        if (!stopped) setEditorError(errorMessage(err));
      } finally {
        quickPollBusy.current = false;
      }
    };
    const dispose = ctx.setInterval(() => {
      void tick();
    }, 1e3);
    return () => {
      stopped = true;
      if (typeof dispose === "function") dispose();
    };
  }, [ctx, api, quickJob?.id, quickJob?.status]);
  async function applyProposed() {
    if (!proposed || applying) return;
    setApplying(true);
    setEditorError("");
    try {
      const saved = await api.applyWorkdoc(proposed.doc_id, {
        result_rev: proposed.result_rev,
        parent: proposed.head_rev
      });
      setSelectedDocId(saved.id || proposed.doc_id);
      setDoc(saved);
      setEditorText(saved.text ?? "");
      setSavedText(saved.text ?? "");
      setConflict(null);
      setProposed(null);
      setQuickJob(null);
      setHistoryDoc(null);
      setHistoryRevId("");
      setEditorStatus("Applied the proposed result as a new revision.");
      void refreshWorkdocs();
    } catch (err) {
      const info = parseApiError(err);
      if (info.status === 409) {
        setConflict({ message: info.message || "The document changed again.", headRev: info.headRev || null });
      }
      setEditorError(info.message);
    } finally {
      setApplying(false);
    }
  }
  function discardProposed() {
    setProposed(null);
    setQuickJob(null);
    setEditorError("");
    setEditorStatus("Discarded the proposed result.");
  }
  async function openRevision(revId) {
    if (!doc) return;
    setEditorError("");
    try {
      const data = await api.getWorkdoc(doc.id, revId);
      setHistoryDoc(data);
      setHistoryRevId(revId);
    } catch (err) {
      setEditorError(errorMessage(err));
    }
  }
  async function restoreHistory() {
    if (!doc || !historyDoc || restoring) return;
    if (dirty) {
      setEditorError("Save or discard your unsaved changes before restoring a revision.");
      return;
    }
    setRestoring(true);
    setEditorError("");
    try {
      const saved = await api.saveWorkdoc(doc.id, { text: historyDoc.text ?? "", parent: doc.head_rev });
      setDoc(saved);
      setEditorText(saved.text ?? "");
      setSavedText(saved.text ?? "");
      setConflict(null);
      setHistoryDoc(null);
      setHistoryRevId("");
      setEditorStatus("Restored revision as a new revision.");
      void refreshWorkdocs();
    } catch (err) {
      const info = parseApiError(err);
      if (info.status === 409) {
        setConflict({ message: info.message || "The document changed in another window.", headRev: info.headRev || null });
      } else {
        setEditorError(info.message);
      }
    } finally {
      setRestoring(false);
    }
  }
  return /* @__PURE__ */ jsxs("section", { className: "ck-section", "aria-labelledby": "ck-editor-title", children: [
    /* @__PURE__ */ jsxs("div", { className: "ck-section-head", children: [
      /* @__PURE__ */ jsx("h2", { id: "ck-editor-title", className: "ck-section-title", children: "Paste working document" }),
      /* @__PURE__ */ jsxs("div", { className: "ck-row ck-row-wrap", children: [
        /* @__PURE__ */ jsx(
          "button",
          {
            type: "button",
            className: "ck-btn",
            "data-size": "small",
            onClick: () => setShowNewPaste((prev) => !prev),
            disabled: quickBusy,
            children: showNewPaste ? "Close new paste" : "New paste"
          }
        ),
        /* @__PURE__ */ jsx("button", { type: "button", className: "ck-btn", "data-size": "small", onClick: () => void refreshWorkdocs(), children: "Refresh list" }),
        doc && !quickBusy ? !confirmDelete ? /* @__PURE__ */ jsx("button", { type: "button", className: "ck-btn", "data-size": "small", "data-variant": "danger", onClick: () => setConfirmDelete(true), children: "Delete document…" }) : /* @__PURE__ */ jsxs(Fragment, { children: [
          /* @__PURE__ */ jsx("button", { type: "button", className: "ck-btn", "data-size": "small", "data-variant": "danger", onClick: () => void deleteCurrentDoc(), children: "Confirm delete + history" }),
          /* @__PURE__ */ jsx("button", { type: "button", className: "ck-btn", "data-size": "small", onClick: () => setConfirmDelete(false), children: "Keep" })
        ] }) : null
      ] })
    ] }),
    showNewPaste ? /* @__PURE__ */ jsx(
      NewPasteForm,
      {
        api,
        idPrefix: "ck-editor-newpaste",
        onCreated: handlePasteCreated,
        onCancel: () => setShowNewPaste(false)
      }
    ) : null,
    /* @__PURE__ */ jsxs("div", { className: "ck-editor-layout", children: [
      /* @__PURE__ */ jsxs("div", { className: "ck-field", children: [
        /* @__PURE__ */ jsxs("span", { className: "ck-label", children: [
          "Working documents (",
          workdocs.length,
          ")"
        ] }),
        workdocs.length === 0 ? /* @__PURE__ */ jsx("div", { className: "ck-empty", children: "No working documents yet. Use New paste to create one." }) : /* @__PURE__ */ jsx("div", { className: "ck-doc-list", role: "group", "aria-label": "Working documents", children: workdocs.map((item) => /* @__PURE__ */ jsxs(
          "button",
          {
            type: "button",
            className: "ck-doc-btn",
            "data-active": item.id === selectedDocId ? "true" : "false",
            onClick: () => void openWorkdoc(item.id),
            disabled: docLoading || quickBusy,
            children: [
              /* @__PURE__ */ jsx("span", { children: item.title }),
              /* @__PURE__ */ jsxs("span", { className: "ck-muted", children: [
                item.revision_count,
                " rev · ",
                item.last_operation || "—",
                " · ",
                item.head_rev
              ] })
            ]
          },
          item.id
        )) })
      ] }),
      /* @__PURE__ */ jsxs("div", { className: "ck-editor-layout", children: [
        /* @__PURE__ */ jsx("div", { className: "ck-status-line", role: "status", "aria-live": "polite", children: editorStatus }),
        editorError ? /* @__PURE__ */ jsx("div", { className: "ck-alert", role: "alert", "data-kind": "error", children: editorError }) : null,
        conflict ? /* @__PURE__ */ jsxs("div", { className: "ck-alert", role: "alert", "data-kind": "error", children: [
          /* @__PURE__ */ jsxs("p", { children: [
            "Revision conflict: ",
            conflict.message,
            conflict.headRev ? ` Latest head: ${conflict.headRev}.` : ""
          ] }),
          /* @__PURE__ */ jsxs("div", { className: "ck-row ck-row-wrap", children: [
            /* @__PURE__ */ jsx("button", { type: "button", className: "ck-btn", onClick: () => void reloadAfterConflict(), disabled: docLoading, children: "Reload latest" }),
            /* @__PURE__ */ jsx("button", { type: "button", className: "ck-btn", onClick: () => void copyEditorText(), disabled: copying, children: copying ? "Copying…" : "Copy my text" })
          ] })
        ] }) : null,
        docLoading ? /* @__PURE__ */ jsx("p", { className: "ck-muted", children: "Loading document…" }) : !doc ? /* @__PURE__ */ jsx("div", { className: "ck-empty", children: "Select a working document or create a new paste." }) : /* @__PURE__ */ jsxs(Fragment, { children: [
          /* @__PURE__ */ jsxs("div", { className: "ck-row ck-row-wrap", children: [
            /* @__PURE__ */ jsx("strong", { children: doc.title }),
            /* @__PURE__ */ jsxs("span", { className: "ck-badge", children: [
              "Head: ",
              doc.head_rev
            ] }),
            /* @__PURE__ */ jsxs("span", { className: "ck-muted", children: [
              doc.revision?.words ?? 0,
              " words"
            ] }),
            dirty ? /* @__PURE__ */ jsx("span", { className: "ck-badge", "data-status": "running", children: "Unsaved changes" }) : null
          ] }),
          /* @__PURE__ */ jsxs("div", { className: "ck-field", children: [
            /* @__PURE__ */ jsx("label", { htmlFor: "ck-editor-text", children: "Document text" }),
            /* @__PURE__ */ jsx(
              "textarea",
              {
                id: "ck-editor-text",
                className: "ck-input ck-textarea-code",
                value: editorText,
                onChange: (event) => setEditorText(event.target.value),
                onBlur: () => {
                  if (dirty && !conflict) void saveDoc({ automatic: true });
                },
                spellCheck: true,
                disabled: quickBusy,
                "aria-describedby": "ck-editor-dirty-hint"
              }
            ),
            /* @__PURE__ */ jsx("span", { id: "ck-editor-dirty-hint", className: "ck-field-hint", children: dirty ? "Unsaved changes. Save or discard before translating or proofreading." : "Current text is saved at the head revision." })
          ] }),
          /* @__PURE__ */ jsxs("div", { className: "ck-row ck-row-wrap", children: [
            /* @__PURE__ */ jsx(
              "button",
              {
                type: "button",
                className: "ck-btn",
                "data-variant": "primary",
                onClick: () => void saveDoc(),
                disabled: !dirty || saving || quickBusy,
                children: saving ? "Saving…" : "Save"
              }
            ),
            /* @__PURE__ */ jsx(
              "button",
              {
                type: "button",
                className: "ck-btn",
                onClick: discardEdits,
                disabled: !dirty || saving || quickBusy,
                children: "Discard"
              }
            ),
            /* @__PURE__ */ jsxs("div", { className: "ck-field", children: [
              /* @__PURE__ */ jsx("label", { htmlFor: "ck-editor-translate-target", className: "ck-sr-only", children: "Translate target language" }),
              /* @__PURE__ */ jsxs(
                "select",
                {
                  id: "ck-editor-translate-target",
                  className: "ck-input",
                  value: translateTarget,
                  onChange: (event) => setTranslateTarget(event.target.value),
                  disabled: quickBusy,
                  "aria-label": "Translate target language",
                  children: [
                    /* @__PURE__ */ jsx("option", { value: "auto", children: "Translate: Auto" }),
                    /* @__PURE__ */ jsx("option", { value: "en", children: "Translate: English" }),
                    /* @__PURE__ */ jsx("option", { value: "de", children: "Translate: Deutsch" })
                  ]
                }
              )
            ] }),
            /* @__PURE__ */ jsx(
              "button",
              {
                type: "button",
                className: "ck-btn",
                onClick: () => void startTransform("translate"),
                disabled: quickBusy || saving,
                title: dirty ? "Saves current edits, then translates them" : "Translate the saved document",
                children: "Translate"
              }
            ),
            /* @__PURE__ */ jsx(
              "button",
              {
                type: "button",
                className: "ck-btn",
                onClick: () => void startTransform("proofread"),
                disabled: quickBusy || saving,
                title: dirty ? "Saves current edits, then proofreads them" : "Proofread the saved document",
                children: "Proofread"
              }
            ),
            quickBusy ? /* @__PURE__ */ jsxs("button", { type: "button", className: "ck-btn", "data-variant": "danger", onClick: () => void cancelQuick(), children: [
              "Cancel ",
              quickJob?.operation || "quick op"
            ] }) : null
          ] }),
          quickJob ? /* @__PURE__ */ jsxs("div", { className: "ck-status-line", role: "status", "aria-live": "polite", children: [
            "Quick ",
            quickJob.operation,
            ": ",
            quickJob.status,
            quickJob.direction ? ` · ${quickJob.direction}` : "",
            quickJob.words_in || quickJob.words_out ? ` · ${quickJob.words_in}→${quickJob.words_out} words` : ""
          ] }) : null,
          proposed ? /* @__PURE__ */ jsxs("div", { className: "ck-proposed", role: "region", "aria-label": "Proposed transform result", children: [
            /* @__PURE__ */ jsxs("strong", { children: [
              "Proposed result from ",
              proposed.job?.operation || "transform",
              " — the document changed while it ran."
            ] }),
            /* @__PURE__ */ jsx(
              "textarea",
              {
                className: "ck-input ck-textarea-code",
                readOnly: true,
                value: proposed.text,
                "aria-label": "Proposed result text"
              }
            ),
            /* @__PURE__ */ jsxs("div", { className: "ck-row ck-row-wrap", children: [
              /* @__PURE__ */ jsx(
                "button",
                {
                  type: "button",
                  className: "ck-btn",
                  "data-variant": "primary",
                  onClick: () => void applyProposed(),
                  disabled: applying,
                  children: applying ? "Applying…" : "Apply"
                }
              ),
              /* @__PURE__ */ jsx("button", { type: "button", className: "ck-btn", onClick: discardProposed, disabled: applying, children: "Discard" })
            ] })
          ] }) : null,
          /* @__PURE__ */ jsxs("details", { className: "ck-details", open: Boolean(historyDoc), children: [
            /* @__PURE__ */ jsxs("summary", { children: [
              "Revision history (",
              doc.revisions?.length || 0,
              ")"
            ] }),
            /* @__PURE__ */ jsx("div", { className: "ck-rev-list", children: [...doc.revisions || []].reverse().map((rev) => /* @__PURE__ */ jsxs(
              "button",
              {
                type: "button",
                className: "ck-rev-btn",
                "data-active": rev.id === historyRevId ? "true" : "false",
                onClick: () => void openRevision(rev.id),
                children: [
                  rev.id,
                  " · ",
                  rev.operation,
                  " · ",
                  rev.created_at,
                  " · ",
                  rev.words,
                  " words",
                  rev.id === doc.head_rev ? " · head" : ""
                ]
              },
              rev.id
            )) }),
            historyDoc ? /* @__PURE__ */ jsxs("div", { className: "ck-subcard ck-history", children: [
              /* @__PURE__ */ jsxs("div", { className: "ck-row ck-row-between ck-row-wrap", children: [
                /* @__PURE__ */ jsxs("strong", { children: [
                  "Viewing ",
                  historyDoc.revision?.id,
                  " (",
                  historyDoc.revision?.operation,
                  ")"
                ] }),
                /* @__PURE__ */ jsxs("div", { className: "ck-row ck-row-wrap", children: [
                  historyDoc.revision?.id !== doc.head_rev ? /* @__PURE__ */ jsx(
                    "button",
                    {
                      type: "button",
                      className: "ck-btn",
                      "data-size": "small",
                      onClick: () => void restoreHistory(),
                      disabled: restoring || quickBusy,
                      title: dirty ? "Save or discard changes first" : "Create a new head from this revision",
                      children: restoring ? "Restoring…" : "Restore as new revision"
                    }
                  ) : /* @__PURE__ */ jsx("span", { className: "ck-badge", children: "Current head" }),
                  /* @__PURE__ */ jsx(
                    "button",
                    {
                      type: "button",
                      className: "ck-btn",
                      "data-size": "small",
                      onClick: () => {
                        setHistoryDoc(null);
                        setHistoryRevId("");
                      },
                      children: "Close"
                    }
                  )
                ] })
              ] }),
              /* @__PURE__ */ jsx(
                "textarea",
                {
                  className: "ck-input ck-textarea-code",
                  readOnly: true,
                  value: historyDoc.text ?? "",
                  "aria-label": "Historical revision text"
                }
              )
            ] }) : null
          ] })
        ] })
      ] })
    ] })
  ] });
}
var WORKBENCH_ROUTE = "/condensekit";
function openWorkbench() {
  host.navigate(WORKBENCH_ROUTE);
}
function App({ ctx }) {
  const viewport = useValue(host.state.viewport);
  const api = useMemo(() => createApi(ctx), [ctx]);
  const [boot, setBoot] = useState(null);
  const [workdocs, setWorkdocs] = useState([]);
  const [logs, setLogs] = useState([]);
  const [connError, setConnError] = useState("");
  const [actionError, setActionError] = useState("");
  const [actionStatus, setActionStatus] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [runBusy, setRunBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [quickActive, setQuickActive] = useState(false);
  const [resetArmed, setResetArmed] = useState(false);
  const aliveRef = useRef(false);
  const pollBusyRef = useRef(false);
  const logsBusyRef = useRef(false);
  const logCursorRef = useRef(0);
  const logLinesRef = useRef([]);
  const lastLogSeqRef = useRef(-1);
  const fetchLogs = useCallback(async () => {
    if (logsBusyRef.current) return;
    logsBusyRef.current = true;
    try {
      const result = await api.getLogs(logCursorRef.current, 300);
      if (!aliveRef.current) return;
      const lines = Array.isArray(result?.lines) ? result.lines : [];
      const merged = mergeLogEntries(logLinesRef.current, lines, logCursorRef.current, 500);
      const cursorBefore = logCursorRef.current;
      logLinesRef.current = merged.lines;
      logCursorRef.current = merged.cursor;
      if (merged.added === 0 && typeof result?.next === "number" && result.next > logCursorRef.current) {
        logCursorRef.current = result.next;
      }
      if (merged.added > 0 || merged.cursor !== cursorBefore) {
        setLogs(merged.lines);
      }
    } catch {
    } finally {
      logsBusyRef.current = false;
    }
  }, [api]);
  const refreshBootstrap = useCallback(
    async (options = {}) => {
      if (pollBusyRef.current) return;
      pollBusyRef.current = true;
      try {
        const data = await api.bootstrap();
        if (!aliveRef.current) return;
        setBoot(data);
        setConnError("");
        if (Array.isArray(data.workdocs)) setWorkdocs(data.workdocs);
        let needLogs = false;
        if (typeof data.log_seq === "number") {
          if (data.log_seq < logCursorRef.current) {
            logCursorRef.current = 0;
            logLinesRef.current = [];
            setLogs([]);
            needLogs = true;
          }
          if (data.log_seq !== lastLogSeqRef.current) needLogs = true;
          lastLogSeqRef.current = data.log_seq;
          if (logCursorRef.current < data.log_seq) needLogs = true;
        }
        if (needLogs) await fetchLogs();
      } catch (err) {
        if (aliveRef.current) setConnError(errorMessage(err));
      } finally {
        pollBusyRef.current = false;
      }
    },
    [api, fetchLogs]
  );
  const refreshWorkdocs = useCallback(async () => {
    try {
      const result = await api.listWorkdocs();
      if (aliveRef.current && Array.isArray(result?.documents)) setWorkdocs(result.documents);
    } catch {
    }
  }, [api]);
  useEffect(() => {
    aliveRef.current = true;
    void refreshBootstrap();
    return () => {
      aliveRef.current = false;
    };
  }, [refreshBootstrap]);
  const activeRun = boot?.active_run || null;
  const lastRun = boot?.last_run || null;
  const run = activeRun || lastRun;
  const runRunning = Boolean(activeRun && activeRun.status === "running");
  const bootQuickActive = Boolean(
    (boot?.quick_jobs || []).some((job) => job.status === "queued" || job.status === "running")
  );
  const fastPolling = runRunning || quickActive || bootQuickActive;
  const pollMs = fastPolling ? 1500 : 4e3;
  useEffect(() => {
    const dispose = ctx.setInterval(() => {
      void refreshBootstrap({ silent: true });
    }, pollMs);
    return () => {
      if (typeof dispose === "function") dispose();
    };
  }, [ctx, pollMs, refreshBootstrap]);
  async function manualRefresh() {
    if (refreshing) return;
    setRefreshing(true);
    setActionError("");
    try {
      await refreshBootstrap();
      setActionStatus("Refreshed.");
    } finally {
      setRefreshing(false);
    }
  }
  async function runBatch() {
    if (runBusy) return;
    setRunBusy(true);
    setActionError("");
    setActionStatus("");
    try {
      const result = await api.runBatch();
      if (result?.run) setBoot((prev) => prev ? { ...prev, active_run: result.run } : prev);
      setActionStatus("Batch started.");
      void refreshBootstrap({ silent: true });
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setRunBusy(false);
    }
  }
  async function cancelRun() {
    const runId = boot?.active_run?.id;
    if (!runId || runBusy) return;
    setRunBusy(true);
    setActionError("");
    try {
      const result = await api.cancelRun(runId);
      if (result?.run) setBoot((prev) => prev ? { ...prev, active_run: result.run } : prev);
      setActionStatus("Cancellation requested.");
      void refreshBootstrap({ silent: true });
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setRunBusy(false);
    }
  }
  async function retryFailed(runId) {
    if (!runId || runBusy) return;
    setRunBusy(true);
    setActionError("");
    try {
      const retried = await api.retryFailed(runId);
      if (retried?.batch) setBoot((prev) => prev ? { ...prev, batch: retried.batch } : prev);
      const result = await api.runBatch();
      if (result?.run) setBoot((prev) => prev ? { ...prev, active_run: result.run } : prev);
      setActionStatus("Failed items re-queued and batch started.");
      void refreshBootstrap({ silent: true });
    } catch (err) {
      setActionError(errorMessage(err));
      void refreshBootstrap({ silent: true });
    } finally {
      setRunBusy(false);
    }
  }
  async function revealPath(path) {
    try {
      const ok = await ctx.os.revealPath(path);
      if (!ok) setActionError(`Could not reveal ${path}.`);
    } catch (err) {
      setActionError(errorMessage(err));
    }
  }
  function updateBatch(batch) {
    if (!batch) return;
    setBoot((prev) => prev ? { ...prev, batch } : prev);
  }
  function clearLogs() {
    logLinesRef.current = [];
    setLogs([]);
  }
  async function resetCorruptConfiguration() {
    setResetArmed(false);
    setActionError("");
    try {
      const saved = await api.resetSettings();
      setBoot((prev) => prev ? { ...prev, settings: saved, config_error: "" } : prev);
      setActionStatus("Configuration reset to defaults. Enter provider keys in Settings.");
      void refreshBootstrap({ silent: true });
    } catch (err) {
      setActionError(errorMessage(err));
    }
  }
  const settings = boot?.settings || null;
  const providers = settings?.providers || {};
  const activeProviderId = settings?.active_provider || "openrouter";
  const activeProfile = providers[activeProviderId] || {};
  const activeLabel = activeProfile.label || activeProviderId;
  const keyReady = Boolean(activeProfile.api_key_present);
  const stateText = connError ? "Disconnected" : boot ? runRunning ? "Running" : "Ready" : "Connecting…";
  const entries = boot?.batch?.entries || [];
  const editingLocked = Boolean(activeRun);
  const narrow = Boolean(viewport && (viewport.narrow || typeof viewport.width === "number" && viewport.width < 760));
  return /* @__PURE__ */ jsxs("div", { className: "ck-root", "data-narrow": narrow ? "true" : "false", children: [
    /* @__PURE__ */ jsxs("header", { className: "ck-header", children: [
      /* @__PURE__ */ jsxs("div", { className: "ck-title-wrap", children: [
        /* @__PURE__ */ jsx("h1", { className: "ck-title", children: "Condense" }),
        /* @__PURE__ */ jsx("p", { className: "ck-subtitle", children: "Local document summary, translation, analysis and research workbench." }),
        /* @__PURE__ */ jsxs("div", { className: "ck-chips", children: [
          /* @__PURE__ */ jsxs("span", { className: "ck-chip", "data-tone": connError ? "error" : boot ? runRunning ? "accent" : "ok" : "warn", children: [
            "State: ",
            stateText
          ] }),
          /* @__PURE__ */ jsxs("span", { className: "ck-chip", "data-tone": boot ? keyReady ? "ok" : "warn" : "warn", children: [
            "Provider: ",
            activeLabel,
            boot ? ` · ${keyReady ? "key ready" : "key missing"}` : ""
          ] }),
          settings ? /* @__PURE__ */ jsxs("span", { className: "ck-chip", children: [
            "Model: ",
            activeProfile.model_id || "—"
          ] }) : null,
          settings ? /* @__PURE__ */ jsxs("span", { className: "ck-chip", children: [
            "Hermes: ",
            settings.hermes_command || "hermes"
          ] }) : null,
          activeRun ? /* @__PURE__ */ jsx("span", { className: "ck-chip", "data-tone": "accent", children: "Batch running" }) : null,
          quickActive ? /* @__PURE__ */ jsx("span", { className: "ck-chip", "data-tone": "accent", children: "Quick op running" }) : null
        ] })
      ] }),
      /* @__PURE__ */ jsxs("div", { className: "ck-toolbar", children: [
        /* @__PURE__ */ jsx("button", { type: "button", className: "ck-btn", onClick: () => void manualRefresh(), disabled: refreshing, children: refreshing ? "Refreshing…" : "Refresh" }),
        /* @__PURE__ */ jsx("button", { type: "button", className: "ck-btn", onClick: () => setSettingsOpen(true), disabled: !settings, children: "Settings" }),
        /* @__PURE__ */ jsx(
          "button",
          {
            type: "button",
            className: "ck-btn",
            "data-variant": "primary",
            onClick: () => void runBatch(),
            disabled: !boot || runBusy || Boolean(activeRun) || entries.length === 0,
            children: "Run batch"
          }
        ),
        /* @__PURE__ */ jsx(
          "button",
          {
            type: "button",
            className: "ck-btn",
            "data-variant": "danger",
            onClick: () => void cancelRun(),
            disabled: !activeRun || runBusy,
            children: "Cancel"
          }
        )
      ] })
    ] }),
    /* @__PURE__ */ jsx("div", { className: "ck-status-line", role: "status", "aria-live": "polite", children: actionStatus }),
    connError ? /* @__PURE__ */ jsxs("div", { className: "ck-alert", role: "alert", "data-kind": "error", children: [
      "Connection error: ",
      connError
    ] }) : null,
    actionError ? /* @__PURE__ */ jsx("div", { className: "ck-alert", role: "alert", "data-kind": "error", children: actionError }) : null,
    boot?.config_error || settings?.config_error ? /* @__PURE__ */ jsxs("div", { className: "ck-alert", role: "alert", "data-kind": "error", children: [
      /* @__PURE__ */ jsx("strong", { children: "Configuration could not be read." }),
      " ",
      boot.config_error || settings.config_error,
      " The file has not been overwritten; it may contain provider keys.",
      !resetArmed ? /* @__PURE__ */ jsx("button", { type: "button", className: "ck-btn", "data-size": "small", onClick: () => setResetArmed(true), children: "Reset to defaults…" }) : /* @__PURE__ */ jsxs(Fragment, { children: [
        " ",
        "Reset discards the unreadable file and all stored keys.",
        " ",
        /* @__PURE__ */ jsx("button", { type: "button", className: "ck-btn", "data-variant": "danger", "data-size": "small", onClick: () => void resetCorruptConfiguration(), children: "Confirm reset" }),
        /* @__PURE__ */ jsx("button", { type: "button", className: "ck-btn", "data-size": "small", onClick: () => setResetArmed(false), children: "Cancel" })
      ] })
    ] }) : null,
    !boot ? /* @__PURE__ */ jsx("div", { className: "ck-empty", children: connError ? "Could not load the CondenseKit backend." : "Loading CondenseKit…" }) : /* @__PURE__ */ jsxs(Fragment, { children: [
      /* @__PURE__ */ jsx(
        BatchComposer,
        {
          ctx,
          api,
          boot,
          workdocs,
          setWorkdocs,
          refreshWorkdocs,
          editingLocked,
          onBatch: updateBatch
        }
      ),
      /* @__PURE__ */ jsxs("div", { className: "ck-columns", children: [
        /* @__PURE__ */ jsx(
          WorkdocEditor,
          {
            ctx,
            api,
            workdocs,
            setWorkdocs,
            refreshWorkdocs,
            onQuickActiveChange: setQuickActive
          }
        ),
        /* @__PURE__ */ jsx(QueuePanel, { api, entries, editingLocked, onBatch: updateBatch })
      ] }),
      /* @__PURE__ */ jsxs("div", { className: "ck-columns", children: [
        /* @__PURE__ */ jsx(
          RunPanel,
          {
            run,
            activeRun,
            runBusy,
            onRetry: (id) => void retryFailed(id),
            onReveal: (path) => revealPath(path)
          }
        ),
        /* @__PURE__ */ jsx(LogPanel, { logs, onClear: clearLogs })
      ] })
    ] }),
    settingsOpen && settings ? /* @__PURE__ */ jsx(
      "div",
      {
        className: "ck-modal-backdrop",
        role: "presentation",
        onMouseDown: (event) => {
          if (event.target === event.currentTarget) setSettingsOpen(false);
        },
        children: /* @__PURE__ */ jsx("div", { className: "ck-modal", role: "dialog", "aria-modal": "true", "aria-labelledby": "ck-settings-dialog-title", children: /* @__PURE__ */ jsx(
          SettingsPanel,
          {
            api,
            initialSettings: settings,
            idPrefix: "ck-settings-dialog",
            headingId: "ck-settings-dialog-title",
            onClose: () => setSettingsOpen(false),
            onSaved: (saved) => {
              setBoot((prev) => prev ? { ...prev, settings: saved } : prev);
              setSettingsOpen(false);
              setActionError("");
              setActionStatus("Settings saved.");
            }
          }
        ) })
      }
    ) : null
  ] });
}
var main_default = {
  id: "condensekit",
  name: "Condense",
  description: "Document condensation, translation, analysis and research workbench with a persistent mixed batch queue.",
  defaultEnabled: false,
  register(ctx) {
    installStyles(ctx);
    ctx.register({
      id: "page",
      area: ROUTES_AREA,
      data: { path: WORKBENCH_ROUTE },
      render: () => /* @__PURE__ */ jsx(App, { ctx })
    });
    ctx.register({
      id: "nav",
      area: SIDEBAR_NAV_AREA,
      order: 45,
      data: { path: WORKBENCH_ROUTE, label: "Condense", codicon: "list-filter" }
    });
    ctx.register({
      id: "palette",
      area: PALETTE_AREA,
      data: {
        id: "condensekit.open",
        label: "Condense: Open workbench",
        keywords: ["condense", "condensekit", "summarize", "translate", "documents"],
        run: () => openWorkbench()
      }
    });
    ctx.register({
      id: "keybind",
      area: KEYBINDS_AREA,
      data: {
        id: "condensekit.openWorkbench",
        label: "Condense: Open workbench",
        category: "Condense",
        defaults: ["mod+alt+shift+c"],
        run: () => openWorkbench()
      }
    });
    if (typeof ctx.registerSettingsPage === "function") {
      ctx.registerSettingsPage({
        id: "settings",
        title: "CondenseKit",
        icon: "list-filter",
        render: () => /* @__PURE__ */ jsx(SettingsPage, { ctx })
      });
    }
  }
};
export {
  main_default as default
};
