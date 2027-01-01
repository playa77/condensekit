// ../desktop/src/main.jsx
import { KEYBINDS_AREA, PALETTE_AREA, ROUTES_AREA, SIDEBAR_NAV_AREA, host as host2 } from "@hermes/plugin-sdk";

// ../desktop/src/components/SettingsPanel.jsx
import { useEffect as useEffect4, useMemo, useRef as useRef4, useState as useState3 } from "react";

// ../desktop/src/helpers.js
var FOCUSABLE_SELECTOR = [
  "button:not([disabled])",
  "[href]",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "summary",
  '[tabindex]:not([tabindex="-1"])'
].join(",");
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
    not_started: "Not started",
    queued: "Waiting",
    waiting: "Waiting",
    running: "Running",
    ok: "Done",
    done: "Done",
    skipped: "Skipped",
    error: "Failed",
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
      const host3 = parsed.hostname.toLowerCase();
      const isYouTube = host3 === "youtu.be" || host3 === "youtube.com" || host3.endsWith(".youtube.com") || host3 === "youtube-nocookie.com" || host3.endsWith(".youtube-nocookie.com");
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
  return String(source.kind || "source");
}
function basename(path) {
  const parts = String(path || "").replace(/\\/g, "/").split("/").filter(Boolean);
  return parts.length ? parts[parts.length - 1] : String(path || "");
}
function summarizeSources(sources) {
  const counts = { file: 0, folder: 0, url: 0, youtube: 0 };
  const labels = [];
  const sourceList = Array.isArray(sources) ? sources : [];
  for (const source of sourceList) {
    if (source && source.kind in counts) counts[source.kind] += 1;
    const label = sourceLabel(source);
    if (label) labels.push(label);
  }
  const parts = [];
  if (counts.file) parts.push(`${counts.file} file${counts.file === 1 ? "" : "s"}`);
  if (counts.folder) parts.push(`${counts.folder} folder${counts.folder === 1 ? "" : "s"}`);
  if (counts.url) parts.push(`${counts.url} URL${counts.url === 1 ? "" : "s"}`);
  if (counts.youtube) parts.push(`${counts.youtube} YouTube`);
  return { counts, labels, text: parts.join(" · ") || "No sources" };
}
function taskSourceTitle(sources) {
  const list = Array.isArray(sources) ? sources : [];
  const summary = summarizeSources(list);
  const { counts } = summary;
  if (list.length === 1) return summary.labels[0] || "Source";
  if (counts.file > 1 && counts.file === list.length) return `${counts.file} files`;
  if (counts.file && counts.file === list.length) return summary.labels[0];
  if (counts.folder === 1 && counts.folder === list.length) return summary.labels[0];
  return summary.text;
}
function taskSourceDetail(sources) {
  const summary = summarizeSources(sources);
  return summary.labels.join(" · ");
}
function destinationLabel(entry) {
  if (!entry) return "";
  if (typeof entry.destination === "string" && entry.destination.trim()) return entry.destination.trim();
  const sources = Array.isArray(entry.sources) ? entry.sources : [];
  if (sources.length && sources.every((source) => source.kind === "file" || source.kind === "folder")) {
    return "Same folder as the source";
  }
  return "Not set";
}
function dirname(path) {
  const text = String(path || "").replace(/\\/g, "/").replace(/\/+$/, "");
  const index = text.lastIndexOf("/");
  if (index < 0) return "";
  if (index === 0) return "/";
  return text.slice(0, index);
}
function cleanFolderPath(path) {
  const text = String(path || "").trim().replace(/\\/g, "/");
  if (!text) return "";
  return text === "/" ? "/" : text.replace(/\/+$/, "");
}
function resolvedDestinationLabel(entry) {
  if (!entry) return "";
  if (typeof entry.destination === "string" && entry.destination.trim()) return entry.destination.trim();
  const sources = Array.isArray(entry.sources) ? entry.sources : [];
  if (!sources.length || !sources.every((source) => source.kind === "file" || source.kind === "folder")) {
    return "";
  }
  const folders = [];
  for (const source of sources) {
    const folder = source.kind === "folder" ? cleanFolderPath(source.path) : dirname(source.path);
    if (folder && !folders.includes(folder)) folders.push(folder);
  }
  return folders.join(" · ");
}
function nextTabId(currentId, ids, key) {
  const list = Array.isArray(ids) ? ids : [];
  if (!list.length) return currentId;
  const index = Math.max(0, list.indexOf(currentId));
  if (key === "ArrowRight") return list[(index + 1) % list.length];
  if (key === "ArrowLeft") return list[(index - 1 + list.length) % list.length];
  if (key === "Home") return list[0];
  if (key === "End") return list[list.length - 1];
  return currentId;
}
function tabTrapTarget(index, count, shiftKey) {
  if (!count) return -1;
  if (shiftKey) return index <= 0 ? count - 1 : -1;
  return index < 0 || index >= count - 1 ? 0 : -1;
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
  const sources = cleanSources(operationSources);
  if (!sources.length) throw new ValidationError("Add at least one source to the task");
  const hasWeb = sources.some((source) => source.kind === "url" || source.kind === "youtube");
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
    if (hasWeb && !destination) {
      throw new ValidationError("Web and YouTube jobs need a destination folder for captures");
    }
  } else if (operation === "analyze") {
    if (hasWeb && !destination) {
      throw new ValidationError("Web and YouTube analysis jobs need a destination folder");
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
    inherit_provider: Boolean(source.using_host_model),
    providers,
    exa_api_key: "",
    clear_exa_api_key: false,
    exa_api_key_present: Boolean(source.exa_api_key_present),
    exa_api_key_masked: typeof source.exa_api_key_masked === "string" ? source.exa_api_key_masked : "",
    context_window_tokens: source.context_window_tokens == null ? "32000" : String(source.context_window_tokens),
    ratio_tolerance_pct: source.ratio_tolerance_pct == null ? "15" : String(source.ratio_tolerance_pct),
    max_ratio_retries: source.max_ratio_retries == null ? "2" : String(source.max_ratio_retries),
    request_timeout_sec: source.request_timeout_sec == null ? "300" : String(source.request_timeout_sec),
    parallel_llm: Boolean(source.parallel_llm),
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
    parallel_llm: Boolean(value.parallel_llm),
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
function formatLogEntriesForCopy(lines) {
  return (Array.isArray(lines) ? lines : []).map((line) => {
    const time = String(line?.time || "");
    const status = String(line?.status || line?.level || "INFO");
    const text = String(line?.text || "");
    return `${time}${time ? " " : ""}${status}${text ? ` ${text}` : ""}`;
  }).join("\n");
}
function selectionSlices(value, start, end) {
  const text = String(value ?? "");
  const length = text.length;
  const clamp = (number) => {
    if (!Number.isFinite(number)) return 0;
    return Math.max(0, Math.min(length, Math.trunc(number)));
  };
  const first = clamp(start);
  const second = clamp(end);
  const from = Math.min(first, second);
  const to = Math.max(first, second);
  return {
    before: text.slice(0, from),
    selected: text.slice(from, to),
    after: text.slice(to),
    start: from,
    end: to
  };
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
function entryRatios(entry) {
  const targets = Array.isArray(entry?.targets) ? entry.targets : [];
  return targets.filter((tag) => ["5x", "10x", "20x"].includes(tag));
}
function entryWordTarget(entry) {
  const targets = Array.isArray(entry?.targets) ? entry.targets : [];
  const match = targets.find((tag) => /^\d+w$/.test(tag));
  return match ? match.slice(0, -1) : "";
}
function draftFromEntry(entry) {
  const value = entry || {};
  return {
    operation: value.operation || "summarize",
    sources: Array.isArray(value.sources) ? value.sources.map((source) => ({ ...source })) : [],
    ratios: entryRatios(value),
    wordTarget: entryWordTarget(value),
    analyze: Boolean(value.analyze),
    language: value.language || "auto",
    instructions: value.instructions || "",
    destination: value.destination || ""
  };
}
function buildEntryPatch(draft) {
  return buildBatchEntry(draft || {});
}
function defaultDraftForOperation(entry, operation) {
  const draft = draftFromEntry(entry);
  draft.operation = operation;
  if (operation === "summarize" && !draft.ratios.length && !String(draft.wordTarget ?? "").trim() && !draft.analyze) {
    draft.ratios = ["10x"];
  }
  if (operation === "translate" && !["auto", "en", "de"].includes(draft.language)) {
    draft.language = "auto";
  }
  if (operation === "proofread" || operation === "analyze" || operation === "suggest") {
    draft.language = "auto";
    draft.analyze = false;
    draft.instructions = "";
  }
  if (operation === "translate") {
    draft.analyze = false;
    draft.instructions = "";
  }
  if (operation === "research") {
    draft.analyze = false;
  }
  return draft;
}
function buildOperationPatch(entry, operation) {
  return buildEntryPatch(defaultDraftForOperation(entry, operation));
}
function bulkOperationOptions(entries) {
  const list = Array.isArray(entries) ? entries : [];
  if (!list.length) return [];
  const valid = [];
  for (const op of OPERATIONS) {
    try {
      for (const entry of list) buildOperationPatch(entry, op.id);
      valid.push(op.id);
    } catch {
    }
  }
  return valid;
}
function buildBulkOperationPatches(entries, operation) {
  const list = Array.isArray(entries) ? entries : [];
  if (!list.length) throw new ValidationError("Select at least one task");
  return list.map((entry) => ({ id: entry.id, patch: buildOperationPatch(entry, operation) }));
}
function buildBulkDestinationPatches(entries, destination) {
  const list = Array.isArray(entries) ? entries : [];
  if (!list.length) throw new ValidationError("Select at least one task");
  const path = typeof destination === "string" ? destination.trim() : "";
  if (!path) throw new ValidationError("Choose an output folder");
  if (!path.startsWith("/")) throw new ValidationError("Destination must be an absolute folder path");
  return list.map((entry) => {
    const draft = draftFromEntry(entry);
    draft.destination = path;
    return { id: entry.id, patch: buildEntryPatch(draft) };
  });
}
function taskStatusFromRun(entry, run) {
  const items = (run?.items || []).filter((item) => item && item.entry_id === entry?.id);
  const counts = { total: items.length, ok: 0, skipped: 0, failed: 0, cancelled: 0, running: 0, queued: 0 };
  for (const item of items) {
    if (item.status === "ok") counts.ok += 1;
    else if (item.status === "skipped") counts.skipped += 1;
    else if (item.status === "error") counts.failed += 1;
    else if (item.status === "cancelled") counts.cancelled += 1;
    else if (item.status === "running") counts.running += 1;
    else counts.queued += 1;
  }
  const done = counts.ok + counts.skipped;
  const processed = done + counts.failed + counts.cancelled;
  const outputs = [];
  const seenOutputs = /* @__PURE__ */ new Set();
  for (const item of items) {
    for (const output of [...item.outputs || [], ...item.report_path ? [item.report_path] : []]) {
      if (typeof output === "string" && output && !seenOutputs.has(output)) {
        seenOutputs.add(output);
        outputs.push(output);
      }
    }
  }
  let folder = null;
  if ((entry?.sources || []).some((source) => source.kind === "folder")) {
    const children = /* @__PURE__ */ new Map();
    for (const item of items) {
      const key = item.source?.path || item.source?.url || item.source?.ref || item.source?.doc_id || item.source_display || item.id;
      if (!children.has(key)) children.set(key, []);
      children.get(key).push(item);
    }
    folder = { total: children.size, done: 0, failed: 0, running: 0, waiting: 0, cancelled: 0 };
    for (const childItems of children.values()) {
      if (childItems.some((item) => item.status === "error")) folder.failed += 1;
      else if (childItems.some((item) => item.status === "running")) folder.running += 1;
      else if (childItems.some((item) => item.status === "queued")) folder.waiting += 1;
      else if (childItems.some((item) => item.status === "cancelled")) folder.cancelled += 1;
      else folder.done += 1;
    }
  }
  let status = "not_started";
  let label = "Not started";
  let detail = "";
  if (items.length) {
    const runningItems = items.filter((item) => item.status === "running");
    const runningIndex = items.findIndex((item) => item.status === "running");
    if (runningIndex >= 0) {
      status = "running";
      label = runningItems.length > 1 ? `Running (${runningItems.length} active)` : `Running (step ${runningIndex + 1}/${items.length})`;
      detail = runningItems.length > 1 ? `${runningItems.length} active` : runningItems[0]?.source_display || "";
    } else if (counts.failed > 0) {
      status = "failed";
      label = "Failed";
      detail = `${counts.failed} failed`;
    } else if (counts.queued > 0) {
      status = "waiting";
      label = "Waiting";
    } else if (counts.cancelled > 0) {
      status = "cancelled";
      label = "Cancelled";
    } else if (counts.total > 0 && counts.skipped === counts.total) {
      status = "skipped";
      label = "Skipped";
    } else if (counts.total > 0) {
      status = "done";
      label = "Done";
    }
    if (folder) {
      const parts = [`${folder.done} of ${folder.total} file${folder.total === 1 ? "" : "s"}`];
      if (folder.running) parts.push(`${folder.running} running`);
      if (folder.failed) parts.push(`${folder.failed} failed`);
      detail = parts.join(" · ");
    } else if (status === "done" && items.length > 1) {
      detail = `${items.length} steps done`;
    }
  }
  return {
    status,
    label,
    detail,
    counts,
    folder,
    items,
    outputs,
    failedCount: counts.failed,
    done,
    processed,
    progress: { done, processed, total: counts.total, percent: counts.total ? Math.round(processed / counts.total * 100) : 0 }
  };
}
function queueClearConfirmation(entries, run) {
  let failedJobs = 0;
  let failedTasks = 0;
  for (const entry of Array.isArray(entries) ? entries : []) {
    const failed = taskStatusFromRun(entry, run).failedCount;
    if (failed > 0) {
      failedTasks += 1;
      failedJobs += failed;
    }
  }
  return { needsConfirmation: failedJobs > 0, failedJobs, failedTasks };
}
function runProgress(run) {
  const items = Array.isArray(run?.items) ? run.items : [];
  const counts = run?.counts || {};
  const ok = counts.ok ?? items.filter((item) => item.status === "ok").length;
  const skipped = counts.skipped ?? items.filter((item) => item.status === "skipped").length;
  const failed = counts.failed ?? items.filter((item) => item.status === "error").length;
  const cancelled = counts.cancelled ?? items.filter((item) => item.status === "cancelled").length;
  const total = counts.total ?? items.length;
  const done = ok + skipped;
  const processed = done + failed + cancelled;
  const runningItems = items.filter((item) => item.status === "running");
  const current = runningItems[0] || null;
  return {
    total,
    ok,
    skipped,
    failed,
    cancelled,
    running: runningItems.length,
    done,
    processed,
    percent: total ? Math.round(processed / total * 100) : 0,
    current,
    summary: `${done} of ${total} done${failed ? ` · ${failed} failed` : ""}`
  };
}
function groupRunItemsByTask(run, entries = []) {
  const byId = new Map((entries || []).map((entry) => [entry.id, entry]));
  const groups = [];
  const seen = /* @__PURE__ */ new Map();
  for (const item of run?.items || []) {
    const key = item.entry_id || item.id;
    if (!seen.has(key)) {
      const entry = byId.get(item.entry_id) || null;
      const group = { entryId: item.entry_id || "", entry, operation: item.operation, title: entry ? taskSourceTitle(entry.sources) : item.source_display || "Source", items: [] };
      seen.set(key, group);
      groups.push(group);
    }
    seen.get(key).items.push(item);
  }
  return groups;
}
function activityBadgeLabel(activeRun, lastRun, quickJobs = []) {
  if (activeRun && activeRun.status === "running") {
    const progress = runProgress(activeRun);
    return `${progress.processed}/${progress.total}`;
  }
  if ((quickJobs || []).some((job) => job.status === "queued" || job.status === "running")) return "Working";
  if (lastRun) {
    const progress = runProgress(lastRun);
    if (progress.failed) return String(progress.failed);
    if (progress.total) return String(progress.total);
  }
  return "";
}
function outputLabel(output) {
  return String(output || "");
}
function isRevealablePath(value) {
  return typeof value === "string" && value.startsWith("/");
}

// ../desktop/src/api.js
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
    updateEntry: (id, body) => request(`/batch/entries/${encodeURIComponent(id)}`, { method: "PATCH", body }),
    addEntry: (entry) => request("/batch/entries", { method: "POST", body: { entry } }),
    deleteEntry: (id) => request(`/batch/entries/${encodeURIComponent(id)}`, { method: "DELETE" }),
    reorderBatch: (ids) => request("/batch/reorder", { method: "POST", body: { ids } }),
    clearBatch: () => request("/batch/clear", { method: "POST" }),
    runBatch: (body) => request("/batch/run", { method: "POST", body: body || {} }),
    getRun: (id) => request(`/runs/${encodeURIComponent(id)}`),
    cancelRun: (id) => request(`/runs/${encodeURIComponent(id)}/cancel`, { method: "POST" }),
    retryFailed: (id) => request(`/runs/${encodeURIComponent(id)}/retry-failed`, { method: "POST" }),
    getLogs: (after, limit = 300) => request(`/logs?after=${encodeURIComponent(after)}&limit=${encodeURIComponent(limit)}`),
    startTextTransform: (text, action) => request("/text/transform", { method: "POST", body: { text, action } }),
    getTextTransform: (id) => request(`/text/transform/${encodeURIComponent(id)}`),
    cancelTextTransform: (id) => request(`/text/transform/${encodeURIComponent(id)}/cancel`, { method: "POST" })
  };
}

// ../desktop/src/selection.jsx
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { jsx, jsxs } from "react/jsx-runtime";
var TEXT_INPUT_TYPES = /* @__PURE__ */ new Set(["text", "search", "url", "tel"]);
function isTextInput(element) {
  if (!element) return false;
  if (element instanceof HTMLTextAreaElement) return true;
  return element instanceof HTMLInputElement && TEXT_INPUT_TYPES.has(element.type);
}
function editableFieldFromTarget(target, root) {
  if (!root || !(target instanceof Element) || !root.contains(target)) return null;
  const candidate = target.closest("textarea, input");
  if (!candidate || !root.contains(candidate) || !isTextInput(candidate)) return null;
  return candidate;
}
function editableFieldFromActive(root) {
  if (!root) return null;
  const active = document.activeElement;
  if (!active || !root.contains(active) || !isTextInput(active)) return null;
  return active;
}
function captureField(field) {
  if (!field) return null;
  const start = field.selectionStart;
  const end = field.selectionEnd;
  if (typeof start !== "number" || typeof end !== "number") return null;
  const slices = selectionSlices(field.value, start, end);
  if (!slices.selected) return null;
  return { kind: "field", element: field, start: slices.start, end: slices.end };
}
function captureRange(root) {
  if (!root || typeof window === "undefined" || typeof window.getSelection !== "function") return null;
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount) return null;
  const range = selection.getRangeAt(0);
  if (!range || range.collapsed) return null;
  const node = range.commonAncestorContainer.nodeType === 1 ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement;
  if (!node || !root.contains(node)) return null;
  if (!String(selection.toString())) return null;
  const rects = Array.from(range.getClientRects()).filter((rect) => rect.width > 0 && rect.height > 0).map((rect) => ({ left: rect.left, top: rect.top, width: rect.width, height: rect.height }));
  if (!rects.length) return null;
  return { kind: "range", rects };
}
function captureSelection(root, target) {
  const field = editableFieldFromTarget(target, root);
  if (field) return captureField(field);
  const range = captureRange(root);
  if (range) return range;
  if (!target) return captureField(editableFieldFromActive(root));
  return null;
}
function copyComputedTextStyle(target, mirror) {
  const style = window.getComputedStyle(target);
  const properties = [
    "fontFamily",
    "fontSize",
    "fontWeight",
    "fontStyle",
    "lineHeight",
    "letterSpacing",
    "textTransform",
    "textIndent",
    "textAlign",
    "paddingTop",
    "paddingRight",
    "paddingBottom",
    "paddingLeft",
    "overflowWrap",
    "wordBreak",
    "tabSize",
    "direction"
  ];
  for (const property of properties) {
    mirror.style[property] = style[property];
  }
}
function SelectionHighlight({ rootRef }) {
  const [snapshot, setSnapshot] = useState(null);
  const mirrorRef = useRef(null);
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return void 0;
    const clear = () => setSnapshot((prev) => prev ? null : prev);
    const capture = (target) => {
      const next = captureSelection(root, target);
      if (next) setSnapshot(next);
      else clear();
    };
    const insideRoot = (target) => target instanceof Node && root.contains(target);
    const onPointerDown = (event) => {
      if (event.button === 2 && insideRoot(event.target)) {
        capture(event.target);
        return;
      }
      clear();
    };
    const onContextMenu = (event) => {
      if (!insideRoot(event.target)) return;
      setSnapshot((prev) => prev || captureSelection(root, event.target));
    };
    const onKeyDown = (event) => {
      if (event.key === "ContextMenu" || event.shiftKey && event.key === "F10") {
        capture(document.activeElement);
        return;
      }
      if (["Escape", "Enter", " ", "Tab"].includes(event.key)) clear();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("contextmenu", onContextMenu, true);
    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("copy", clear, true);
    root.addEventListener("input", clear, true);
    window.addEventListener("blur", clear);
    window.addEventListener("resize", clear);
    window.addEventListener("scroll", clear, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("contextmenu", onContextMenu, true);
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("copy", clear, true);
      root.removeEventListener("input", clear, true);
      window.removeEventListener("blur", clear);
      window.removeEventListener("resize", clear);
      window.removeEventListener("scroll", clear, true);
    };
  }, [rootRef]);
  useLayoutEffect(() => {
    if (!snapshot || snapshot.kind !== "field") return;
    const target = snapshot.element;
    const mirror = mirrorRef.current;
    if (!target || !target.isConnected || !mirror) {
      setSnapshot(null);
      return;
    }
    const rect = target.getBoundingClientRect();
    mirror.style.left = `${rect.left + target.clientLeft}px`;
    mirror.style.top = `${rect.top + target.clientTop}px`;
    mirror.style.width = `${target.clientWidth}px`;
    mirror.style.height = `${target.clientHeight}px`;
    copyComputedTextStyle(target, mirror);
    mirror.style.whiteSpace = target instanceof HTMLTextAreaElement ? "pre-wrap" : "pre";
    mirror.scrollTop = target.scrollTop;
    mirror.scrollLeft = target.scrollLeft;
  }, [snapshot]);
  if (!snapshot) return null;
  if (snapshot.kind === "range") {
    return /* @__PURE__ */ jsx("div", { className: "ck-selection-overlay", "aria-hidden": "true", children: snapshot.rects.map((rect, index) => /* @__PURE__ */ jsx(
      "div",
      {
        className: "ck-selection-overlay-rect",
        style: {
          left: `${rect.left}px`,
          top: `${rect.top}px`,
          width: `${rect.width}px`,
          height: `${rect.height}px`
        }
      },
      index
    )) });
  }
  const slices = selectionSlices(snapshot.element.value, snapshot.start, snapshot.end);
  return /* @__PURE__ */ jsxs("div", { ref: mirrorRef, className: "ck-selection-mirror", "aria-hidden": "true", children: [
    slices.before,
    /* @__PURE__ */ jsx("span", { className: "ck-selection-mirror-mark", children: slices.selected }),
    slices.after
  ] });
}

// ../desktop/src/ui.jsx
import { useCallback, useEffect as useEffect3, useRef as useRef3, useState as useState2 } from "react";

// ../desktop/src/clipboard.js
async function copyTextToClipboard(value) {
  const text = String(value ?? "");
  if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
    }
  }
  if (typeof document === "undefined" || !document.body) {
    throw new Error("Clipboard unavailable");
  }
  const helper = document.createElement("textarea");
  helper.value = text;
  helper.setAttribute("readonly", "");
  helper.style.position = "fixed";
  helper.style.top = "0";
  helper.style.left = "-9999px";
  helper.style.opacity = "0";
  helper.style.pointerEvents = "none";
  document.body.appendChild(helper);
  helper.select();
  helper.setSelectionRange(0, text.length);
  let copied = false;
  try {
    copied = document.execCommand("copy");
  } finally {
    helper.remove();
  }
  if (!copied) throw new Error("Clipboard unavailable");
}

// ../desktop/src/focus.js
import { useEffect as useEffect2, useRef as useRef2 } from "react";
function useFocusTrap(open, onClose) {
  const ref = useRef2(null);
  const closeRef = useRef2(onClose);
  closeRef.current = onClose;
  useEffect2(() => {
    if (!open) return void 0;
    const node = ref.current;
    const previous = document.activeElement;
    const focusables = () => node ? Array.from(node.querySelectorAll(FOCUSABLE_SELECTOR)).filter((el) => el.getClientRects().length > 0) : [];
    const first = focusables()[0];
    if (first) first.focus();
    else if (node && typeof node.focus === "function") node.focus();
    const handleKey = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (closeRef.current) closeRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const list = focusables();
      if (!list.length) return;
      const index = list.indexOf(document.activeElement);
      const target = tabTrapTarget(index, list.length, event.shiftKey);
      if (target >= 0) {
        event.preventDefault();
        list[target].focus();
      }
    };
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("keydown", handleKey);
      if (previous && typeof previous.focus === "function") {
        try {
          previous.focus();
        } catch {
        }
      }
    };
  }, [open]);
  return ref;
}

// ../desktop/src/icons.jsx
import { jsx as jsx2, jsxs as jsxs2 } from "react/jsx-runtime";
function Icon({ children, size = 14 }) {
  return /* @__PURE__ */ jsx2(
    "svg",
    {
      width: size,
      height: size,
      viewBox: "0 0 16 16",
      fill: "none",
      stroke: "currentColor",
      strokeWidth: "1.5",
      strokeLinecap: "round",
      strokeLinejoin: "round",
      "aria-hidden": "true",
      focusable: "false",
      children
    }
  );
}
function CopyIcon() {
  return /* @__PURE__ */ jsxs2(Icon, { children: [
    /* @__PURE__ */ jsx2("rect", { x: "5.5", y: "5.5", width: "8", height: "8", rx: "1.5" }),
    /* @__PURE__ */ jsx2("path", { d: "M10.5 5.5V4A1.5 1.5 0 0 0 9 2.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5" })
  ] });
}
function CheckIcon() {
  return /* @__PURE__ */ jsx2(Icon, { children: /* @__PURE__ */ jsx2("path", { d: "M3 8.5l3.2 3.2L13 4.8" }) });
}
function ArrowUpIcon() {
  return /* @__PURE__ */ jsxs2(Icon, { children: [
    /* @__PURE__ */ jsx2("path", { d: "M8 13V3" }),
    /* @__PURE__ */ jsx2("path", { d: "M4.5 6.5 8 3l3.5 3.5" })
  ] });
}
function ArrowDownIcon() {
  return /* @__PURE__ */ jsxs2(Icon, { children: [
    /* @__PURE__ */ jsx2("path", { d: "M8 3v10" }),
    /* @__PURE__ */ jsx2("path", { d: "M4.5 9.5 8 13l3.5-3.5" })
  ] });
}
function CloseIcon() {
  return /* @__PURE__ */ jsxs2(Icon, { size: 12, children: [
    /* @__PURE__ */ jsx2("path", { d: "M4 4l8 8" }),
    /* @__PURE__ */ jsx2("path", { d: "M12 4l-8 8" })
  ] });
}
function GripIcon() {
  return /* @__PURE__ */ jsxs2(Icon, { size: 14, children: [
    /* @__PURE__ */ jsx2("circle", { cx: "5.5", cy: "4", r: "0.75", fill: "currentColor", stroke: "none" }),
    /* @__PURE__ */ jsx2("circle", { cx: "10.5", cy: "4", r: "0.75", fill: "currentColor", stroke: "none" }),
    /* @__PURE__ */ jsx2("circle", { cx: "5.5", cy: "8", r: "0.75", fill: "currentColor", stroke: "none" }),
    /* @__PURE__ */ jsx2("circle", { cx: "10.5", cy: "8", r: "0.75", fill: "currentColor", stroke: "none" }),
    /* @__PURE__ */ jsx2("circle", { cx: "5.5", cy: "12", r: "0.75", fill: "currentColor", stroke: "none" }),
    /* @__PURE__ */ jsx2("circle", { cx: "10.5", cy: "12", r: "0.75", fill: "currentColor", stroke: "none" })
  ] });
}

// ../desktop/src/ui.jsx
import { jsx as jsx3, jsxs as jsxs3 } from "react/jsx-runtime";
function Button({ variant, size, className = "", type = "button", ...props }) {
  const classes = className ? `ck-btn ${className}` : "ck-btn";
  return /* @__PURE__ */ jsx3(
    "button",
    {
      type,
      className: classes,
      "data-variant": variant,
      "data-size": size,
      ...props
    }
  );
}
function IconButton({ label, title, className = "ck-icon-btn", type = "button", ...props }) {
  return /* @__PURE__ */ jsx3(
    "button",
    {
      type,
      className,
      "aria-label": label,
      title: title ?? label,
      ...props
    }
  );
}
function Alert({ kind, role, className = "", children }) {
  const classes = className ? `ck-alert ${className}` : "ck-alert";
  return /* @__PURE__ */ jsx3(
    "div",
    {
      className: classes,
      role: role || (kind === "error" ? "alert" : "status"),
      "data-kind": kind,
      children
    }
  );
}
function StatusLine({ children, live = true, className = "" }) {
  const classes = className ? `ck-status-line ${className}` : "ck-status-line";
  return /* @__PURE__ */ jsx3(
    "div",
    {
      className: classes,
      role: live ? "status" : void 0,
      "aria-live": live ? "polite" : void 0,
      children
    }
  );
}
function EmptyState({ title, className = "", children }) {
  const classes = className ? `ck-empty ${className}` : "ck-empty";
  return /* @__PURE__ */ jsxs3("div", { className: classes, children: [
    title ? /* @__PURE__ */ jsx3("h3", { className: "ck-subhead", children: title }) : null,
    children
  ] });
}
function Field({
  label,
  htmlFor,
  required = false,
  action,
  hint,
  hintId,
  error,
  errorId,
  className = "",
  children
}) {
  const classes = className ? `ck-field ${className}` : "ck-field";
  const labelNode = label ? htmlFor ? /* @__PURE__ */ jsxs3("label", { htmlFor, className: "ck-label", children: [
    label,
    required ? /* @__PURE__ */ jsx3("span", { className: "ck-required", "aria-hidden": "true", children: " *" }) : null
  ] }) : /* @__PURE__ */ jsxs3("span", { className: "ck-label", children: [
    label,
    required ? /* @__PURE__ */ jsx3("span", { className: "ck-required", "aria-hidden": "true", children: " *" }) : null
  ] }) : null;
  return /* @__PURE__ */ jsxs3("div", { className: classes, children: [
    labelNode || action ? /* @__PURE__ */ jsxs3("div", { className: "ck-field-head", children: [
      labelNode,
      action || null
    ] }) : null,
    children,
    error ? /* @__PURE__ */ jsx3("span", { id: errorId, className: "ck-field-hint", "data-tone": "error", role: "status", children: error }) : null,
    hint ? /* @__PURE__ */ jsx3("span", { id: hintId, className: "ck-field-hint", children: hint }) : null
  ] });
}
function Dialog({
  title,
  titleId,
  describedBy,
  className = "",
  backdropClassName = "",
  busy = false,
  onClose,
  children
}) {
  const close = useCallback(() => {
    if (!busy) onClose?.();
  }, [busy, onClose]);
  const trapRef = useFocusTrap(true, close);
  const modalClasses = className ? `ck-modal ${className}` : "ck-modal";
  const backdropClasses = backdropClassName ? `ck-modal-backdrop ${backdropClassName}` : "ck-modal-backdrop";
  return /* @__PURE__ */ jsx3(
    "div",
    {
      className: backdropClasses,
      role: "presentation",
      onMouseDown: (event) => {
        if (event.target === event.currentTarget) close();
      },
      children: /* @__PURE__ */ jsxs3(
        "div",
        {
          ref: trapRef,
          className: modalClasses,
          role: "dialog",
          "aria-modal": "true",
          "aria-labelledby": titleId,
          "aria-describedby": describedBy,
          "aria-busy": busy ? "true" : void 0,
          tabIndex: -1,
          children: [
            /* @__PURE__ */ jsxs3("div", { className: "ck-modal-head", children: [
              /* @__PURE__ */ jsx3("h2", { id: titleId, children: title }),
              onClose ? /* @__PURE__ */ jsx3(Button, { size: "small", onClick: close, disabled: busy, children: "Close" }) : null
            ] }),
            children
          ]
        }
      )
    }
  );
}
function CopyButton({
  value,
  label = "Copy",
  copiedLabel = "Copied",
  onError,
  disabled = false,
  className = "",
  statusClassName = ""
}) {
  const text = String(value ?? "");
  const [copied, setCopied] = useState2(false);
  const [failed, setFailed] = useState2(false);
  const timerRef = useRef3(null);
  useEffect3(() => {
    setCopied(false);
    setFailed(false);
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [text]);
  async function copy() {
    if (!text) return;
    setFailed(false);
    try {
      await copyTextToClipboard(text);
      setCopied(true);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        setCopied(false);
      }, 2e3);
    } catch {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      setCopied(false);
      setFailed(true);
      onError?.("Could not copy the text to the clipboard.");
    }
  }
  const controlClasses = className ? `ck-copy-control ${className}` : "ck-copy-control";
  const statusClasses = statusClassName ? `ck-copy-status ${statusClassName}` : "ck-copy-status";
  return /* @__PURE__ */ jsxs3("span", { className: controlClasses, children: [
    /* @__PURE__ */ jsx3(
      "span",
      {
        className: statusClasses,
        "data-tone": failed ? "error" : void 0,
        role: "status",
        "aria-live": "polite",
        children: copied ? copiedLabel : failed ? "Copy failed" : ""
      }
    ),
    /* @__PURE__ */ jsx3(
      IconButton,
      {
        label: copied ? copiedLabel : label,
        title: copied ? copiedLabel : label,
        onClick: () => void copy(),
        disabled: disabled || !text,
        children: copied ? /* @__PURE__ */ jsx3(CheckIcon, {}) : /* @__PURE__ */ jsx3(CopyIcon, {})
      }
    )
  ] });
}

// ../desktop/src/components/SettingsPanel.jsx
import { Fragment, jsx as jsx4, jsxs as jsxs4 } from "react/jsx-runtime";
function SettingsPanel({ api, initialSettings, onSaved, onClose, idPrefix, headingId, dialog = false }) {
  const [draft, setDraft] = useState3(() => draftFromSettings(initialSettings));
  const [error, setError] = useState3("");
  const [status, setStatus] = useState3("");
  const [saving, setSaving] = useState3(false);
  const generated = useRef4(false);
  const hostModel = initialSettings?.host_model || null;
  const hostModelAvailable = Boolean(hostModel?.available);
  const effectiveProvider = initialSettings?.effective_provider || null;
  const hostProviderName = hostModel?.label || "Hermes model provider";
  const providerSelectValue = draft.inherit_provider && hostModelAvailable ? "inherit" : draft.active_provider;
  useEffect4(() => {
    if (!initialSettings) return;
    if (!generated.current) {
      generated.current = true;
      setDraft(draftFromSettings(initialSettings));
    }
  }, [initialSettings]);
  const updateProvider = (id, patch) => {
    setDraft((prev) => ({
      ...prev,
      ...patch.api_key ? { active_provider: id, inherit_provider: false } : {},
      providers: {
        ...prev.providers,
        [id]: { ...prev.providers[id], ...patch }
      }
    }));
  };
  function selectProvider(value) {
    if (value === "inherit") {
      setDraft((prev) => {
        const current = prev.active_provider;
        const profile = prev.providers[current] || {};
        const hasStoredKey = Boolean(profile.api_key_present);
        const hasDraftKey = Boolean(profile.api_key);
        return {
          ...prev,
          inherit_provider: true,
          providers: hasStoredKey || hasDraftKey ? {
            ...prev.providers,
            [current]: {
              ...profile,
              api_key: "",
              clear_api_key: Boolean(profile.clear_api_key || hasStoredKey)
            }
          } : prev.providers
        };
      });
      return;
    }
    setDraft((prev) => ({ ...prev, inherit_provider: false, active_provider: value }));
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
      setStatus("Settings saved.");
      if (onSaved) onSaved(saved);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }
  const body = /* @__PURE__ */ jsxs4(Fragment, { children: [
    error ? /* @__PURE__ */ jsx4(Alert, { kind: "error", children: error }) : null,
    status ? /* @__PURE__ */ jsx4(Alert, { kind: "ok", role: "status", children: status }) : null,
    /* @__PURE__ */ jsx4("p", { className: "ck-muted", children: "Settings are stored in Hermes plugin settings. Provider and Exa keys are write-only and stored in the active Hermes profile's secret storage." }),
    effectiveProvider ? /* @__PURE__ */ jsxs4(Alert, { kind: effectiveProvider.source === "hermes" ? "ok" : void 0, role: "status", children: [
      /* @__PURE__ */ jsxs4("strong", { children: [
        "Current inference provider: ",
        effectiveProvider.label
      ] }),
      /* @__PURE__ */ jsxs4("span", { children: [
        effectiveProvider.model ? `${effectiveProvider.model} · ` : "",
        effectiveProvider.source === "hermes" ? "Inherited from Hermes. No CondenseKit override key is active." : effectiveProvider.source === "condensekit" ? "CondenseKit provider override key is active." : "Configure a Hermes model provider or a CondenseKit override key."
      ] })
    ] }) : hostModelAvailable ? /* @__PURE__ */ jsxs4(Alert, { kind: initialSettings?.using_host_model ? "ok" : void 0, role: "status", children: [
      /* @__PURE__ */ jsx4("strong", { children: initialSettings?.using_host_model ? "Using Hermes model provider" : "Hermes model provider available" }),
      /* @__PURE__ */ jsxs4("span", { children: [
        hostModel.label,
        hostModel.model ? ` · ${hostModel.model}` : "",
        ". Model work uses this provider unless a CondenseKit provider override key is stored below."
      ] })
    ] }) : null,
    /* @__PURE__ */ jsxs4("div", { className: "ck-settings-grid", children: [
      /* @__PURE__ */ jsx4(
        Field,
        {
          htmlFor: `${idPrefix}-active-provider`,
          label: "Inference provider",
          className: "ck-settings-wide",
          hint: draft.inherit_provider && hostModelAvailable ? "Model work follows Hermes’ active provider. Storing an override key below switches to that CondenseKit provider." : hostModelAvailable ? "CondenseKit uses this provider only when its override key is stored; otherwise Hermes’ active provider is inherited." : "Select the provider whose stored key CondenseKit should use.",
          hintId: `${idPrefix}-active-provider-hint`,
          children: /* @__PURE__ */ jsxs4(
            "select",
            {
              id: `${idPrefix}-active-provider`,
              className: "ck-input",
              value: providerSelectValue,
              onChange: (event) => selectProvider(event.target.value),
              "aria-describedby": `${idPrefix}-active-provider-hint`,
              children: [
                hostModelAvailable ? /* @__PURE__ */ jsxs4("option", { value: "inherit", children: [
                  "Inherit from Hermes — ",
                  hostModel.label,
                  hostModel.model ? ` · ${hostModel.model}` : ""
                ] }) : null,
                PROVIDER_IDS.map((id) => /* @__PURE__ */ jsxs4("option", { value: id, children: [
                  draft.providers[id]?.label || id,
                  " (",
                  id,
                  ") — CondenseKit override"
                ] }, id))
              ]
            }
          )
        }
      ),
      PROVIDER_IDS.map((id) => {
        const profile = draft.providers[id];
        const active = !draft.inherit_provider && draft.active_provider === id;
        const hasKey = Boolean(profile.api_key_present || profile.api_key);
        const keyStatusId = `${idPrefix}-${id}-key-status`;
        const roleLabel = hostModelAvailable ? active && hasKey ? "· active override" : active ? "· selected override" : hasKey ? "· stored override (inactive)" : "· optional override" : active ? "· active" : "· inactive";
        const missingKeyHint = hostModelAvailable ? `No override key stored. ${hostProviderName} is inherited from Hermes instead.` : "No key stored for this provider.";
        return /* @__PURE__ */ jsxs4("fieldset", { className: "ck-provider-card", children: [
          /* @__PURE__ */ jsxs4("legend", { children: [
            profile.label || id,
            " ",
            roleLabel
          ] }),
          /* @__PURE__ */ jsx4(Field, { htmlFor: `${idPrefix}-${id}-label`, label: "Label", children: /* @__PURE__ */ jsx4(
            "input",
            {
              id: `${idPrefix}-${id}-label`,
              className: "ck-input",
              type: "text",
              value: profile.label,
              onChange: (event) => updateProvider(id, { label: event.target.value })
            }
          ) }),
          /* @__PURE__ */ jsx4(Field, { htmlFor: `${idPrefix}-${id}-base-url`, label: "Base URL", children: /* @__PURE__ */ jsx4(
            "input",
            {
              id: `${idPrefix}-${id}-base-url`,
              className: "ck-input ck-mono",
              type: "text",
              value: profile.base_url,
              onChange: (event) => updateProvider(id, { base_url: event.target.value }),
              spellCheck: false
            }
          ) }),
          /* @__PURE__ */ jsx4(
            Field,
            {
              htmlFor: `${idPrefix}-${id}-model`,
              label: "Model ID",
              hint: id === "openrouter" ? "Vendor-prefixed with a slash, e.g. vendor/model." : "Bare model identifier without a slash.",
              hintId: `${idPrefix}-${id}-model-hint`,
              children: /* @__PURE__ */ jsx4(
                "input",
                {
                  id: `${idPrefix}-${id}-model`,
                  className: "ck-input ck-mono",
                  type: "text",
                  value: profile.model_id,
                  onChange: (event) => updateProvider(id, { model_id: event.target.value }),
                  spellCheck: false,
                  "aria-describedby": `${idPrefix}-${id}-model-hint`
                }
              )
            }
          ),
          /* @__PURE__ */ jsx4(
            Field,
            {
              htmlFor: `${idPrefix}-${id}-key`,
              label: "API key (write-only)",
              hint: profile.clear_api_key ? "Stored key will be cleared on save." : profile.api_key_present ? `Stored: ${profile.api_key_masked || "present"}` : missingKeyHint,
              hintId: keyStatusId,
              children: /* @__PURE__ */ jsx4(
                "input",
                {
                  id: `${idPrefix}-${id}-key`,
                  className: "ck-input ck-mono",
                  type: "password",
                  autoComplete: "new-password",
                  spellCheck: false,
                  value: profile.api_key,
                  placeholder: profile.api_key_present ? profile.api_key_masked || "Stored key" : hostModelAvailable ? "Optional override key" : "No key stored",
                  onChange: (event) => updateProvider(id, {
                    api_key: event.target.value,
                    clear_api_key: event.target.value ? false : profile.clear_api_key
                  }),
                  "aria-describedby": keyStatusId
                }
              )
            }
          ),
          /* @__PURE__ */ jsx4("div", { className: "ck-row ck-row-wrap", children: /* @__PURE__ */ jsxs4("label", { className: "ck-check-row", children: [
            /* @__PURE__ */ jsx4(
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
          ] }) })
        ] }, id);
      }),
      /* @__PURE__ */ jsx4(Field, { htmlFor: `${idPrefix}-context`, label: "Context window (tokens)", children: /* @__PURE__ */ jsx4(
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
      ) }),
      /* @__PURE__ */ jsx4(Field, { htmlFor: `${idPrefix}-tolerance`, label: "Ratio tolerance (%)", children: /* @__PURE__ */ jsx4(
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
      ) }),
      /* @__PURE__ */ jsx4(Field, { htmlFor: `${idPrefix}-retries`, label: "Max ratio retries", children: /* @__PURE__ */ jsx4(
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
      ) }),
      /* @__PURE__ */ jsx4(Field, { htmlFor: `${idPrefix}-timeout`, label: "Request timeout (seconds)", children: /* @__PURE__ */ jsx4(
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
      ) }),
      /* @__PURE__ */ jsx4(
        Field,
        {
          htmlFor: `${idPrefix}-hermes`,
          label: "Hermes command",
          className: "ck-settings-wide",
          hint: "Used for analysis and research under your normal Hermes approval policy.",
          hintId: `${idPrefix}-hermes-hint`,
          children: /* @__PURE__ */ jsx4(
            "input",
            {
              id: `${idPrefix}-hermes`,
              className: "ck-input ck-mono",
              type: "text",
              value: draft.hermes_command,
              onChange: (event) => setDraft((prev) => ({ ...prev, hermes_command: event.target.value })),
              spellCheck: false,
              "aria-describedby": `${idPrefix}-hermes-hint`
            }
          )
        }
      ),
      /* @__PURE__ */ jsxs4("div", { className: "ck-subcard ck-settings-wide", children: [
        /* @__PURE__ */ jsx4(
          Field,
          {
            htmlFor: `${idPrefix}-exa-key`,
            label: "Exa API key (write-only, optional)",
            hint: draft.clear_exa_api_key ? "Stored Exa key will be cleared on save." : draft.exa_api_key_present ? `Stored: ${draft.exa_api_key_masked || "present"}` : "No Exa key stored. Direct fetching is used instead.",
            hintId: `${idPrefix}-exa-key-status`,
            children: /* @__PURE__ */ jsx4(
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
            )
          }
        ),
        /* @__PURE__ */ jsx4("div", { className: "ck-row ck-row-wrap", children: /* @__PURE__ */ jsxs4("label", { className: "ck-check-row", children: [
          /* @__PURE__ */ jsx4(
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
        ] }) })
      ] })
    ] }),
    /* @__PURE__ */ jsxs4("div", { className: "ck-row ck-row-wrap", children: [
      /* @__PURE__ */ jsx4(Button, { variant: "primary", onClick: () => void save(), disabled: saving, children: saving ? "Saving…" : "Save settings" }),
      onClose ? /* @__PURE__ */ jsx4(Button, { onClick: onClose, disabled: saving, children: "Cancel" }) : null
    ] })
  ] });
  if (!dialog) return body;
  return /* @__PURE__ */ jsx4(Dialog, { title: "Settings", titleId: headingId, busy: saving, onClose, children: body });
}
function SettingsPage({ ctx }) {
  const api = useMemo(() => createApi(ctx), [ctx]);
  const rootRef = useRef4(null);
  const [settings, setSettings] = useState3(null);
  const [loading, setLoading] = useState3(true);
  const [error, setError] = useState3("");
  useEffect4(() => {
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
  return /* @__PURE__ */ jsxs4("div", { ref: rootRef, className: "ck-root ck-settings-page", children: [
    loading ? /* @__PURE__ */ jsx4(StatusLine, { children: "Loading settings…" }) : null,
    error ? /* @__PURE__ */ jsx4(Alert, { kind: "error", children: error }) : null,
    settings ? /* @__PURE__ */ jsxs4("section", { className: "ck-section", "aria-labelledby": "ck-settings-page-title", children: [
      /* @__PURE__ */ jsx4("div", { className: "ck-section-head", children: /* @__PURE__ */ jsx4("h2", { id: "ck-settings-page-title", className: "ck-section-title", children: "Settings" }) }),
      /* @__PURE__ */ jsx4(
        SettingsPanel,
        {
          api,
          initialSettings: settings,
          onSaved: (saved) => setSettings(saved),
          idPrefix: "ck-settings-page",
          headingId: "ck-settings-page-title"
        }
      )
    ] }) : null,
    /* @__PURE__ */ jsx4(SelectionHighlight, { rootRef })
  ] });
}

// ../desktop/src/Workbench.jsx
import { host, useValue } from "@hermes/plugin-sdk";
import { useCallback as useCallback3, useEffect as useEffect9, useMemo as useMemo5, useRef as useRef6, useState as useState9 } from "react";

// ../desktop/src/components/ActivityDrawer.jsx
import { useEffect as useEffect5, useState as useState4 } from "react";
import { Fragment as Fragment2, jsx as jsx5, jsxs as jsxs5 } from "react/jsx-runtime";
var ACTIVITY_TABS = ["runs", "log"];
var RUN_FILTERS = [
  ["all", "All"],
  ["active", "Active"],
  ["failed", "Failed"]
];
function RunItem({ item, onRevealPath }) {
  return /* @__PURE__ */ jsxs5("article", { className: "ck-run-item", children: [
    /* @__PURE__ */ jsxs5("div", { className: "ck-run-item-head", children: [
      /* @__PURE__ */ jsxs5("div", { className: "ck-stack-grow", children: [
        /* @__PURE__ */ jsx5("div", { className: "ck-run-item-title", children: item.source_display || item.source?.path || item.source?.url || item.source?.ref || "Source" }),
        /* @__PURE__ */ jsxs5("div", { className: "ck-run-meta", children: [
          /* @__PURE__ */ jsx5("span", { children: operationLabel(item.operation) }),
          /* @__PURE__ */ jsxs5("span", { children: [
            "@",
            stepLabel(item.step)
          ] })
        ] })
      ] }),
      /* @__PURE__ */ jsx5("span", { className: "ck-badge", "data-status": item.status, children: statusLabel(item.status) })
    ] }),
    item.message ? /* @__PURE__ */ jsx5("div", { className: "ck-message", "data-tone": item.status === "error" ? "error" : void 0, children: item.message }) : null,
    item.words != null || item.target_words != null ? /* @__PURE__ */ jsxs5("div", { className: "ck-kv", children: [
      item.words != null ? /* @__PURE__ */ jsxs5("span", { children: [
        "Words: ",
        item.words
      ] }) : null,
      item.target_words != null ? /* @__PURE__ */ jsxs5("span", { children: [
        "Target: ",
        item.target_words
      ] }) : null,
      item.within_tolerance === false ? /* @__PURE__ */ jsx5("span", { children: "Off target tolerance" }) : null,
      item.attempts != null ? /* @__PURE__ */ jsxs5("span", { children: [
        "Attempts: ",
        item.attempts
      ] }) : null,
      item.chunks != null ? /* @__PURE__ */ jsxs5("span", { children: [
        "Chunks: ",
        item.chunks
      ] }) : null
    ] }) : null,
    item.outputs?.length ? /* @__PURE__ */ jsx5("div", { className: "ck-outputs", "aria-label": "Outputs", children: item.outputs.map((output) => /* @__PURE__ */ jsxs5("div", { className: "ck-output-row", children: [
      /* @__PURE__ */ jsx5("span", { className: "ck-output-path", children: outputLabel(output) }),
      /* @__PURE__ */ jsx5(
        CopyButton,
        {
          value: output,
          label: `Copy output path ${outputLabel(output)}`
        }
      ),
      isRevealablePath(output) ? /* @__PURE__ */ jsx5(
        Button,
        {
          size: "small",
          "aria-label": `Show ${outputLabel(output)} in folder`,
          onClick: () => onRevealPath(output),
          children: "Show in folder"
        }
      ) : null
    ] }, output)) }) : null,
    item.report_path ? /* @__PURE__ */ jsxs5("div", { className: "ck-output-row", children: [
      /* @__PURE__ */ jsx5("span", { className: "ck-output-path", children: item.report_path }),
      /* @__PURE__ */ jsx5(
        CopyButton,
        {
          value: item.report_path,
          label: `Copy report path ${item.report_path}`
        }
      ),
      isRevealablePath(item.report_path) ? /* @__PURE__ */ jsx5(
        Button,
        {
          size: "small",
          "aria-label": `Show report ${item.report_path} in folder`,
          onClick: () => onRevealPath(item.report_path),
          children: "Show report in folder"
        }
      ) : null
    ] }) : null,
    item.summary_excerpt ? /* @__PURE__ */ jsxs5("details", { className: "ck-details", children: [
      /* @__PURE__ */ jsx5("summary", { children: "Report excerpt" }),
      /* @__PURE__ */ jsxs5("div", { className: "ck-stack", children: [
        /* @__PURE__ */ jsx5("div", { className: "ck-message", children: item.summary_excerpt }),
        /* @__PURE__ */ jsx5(CopyButton, { value: item.summary_excerpt, label: "Copy report excerpt" })
      ] })
    ] }) : null,
    item.suggestions?.length ? /* @__PURE__ */ jsxs5("details", { className: "ck-details", children: [
      /* @__PURE__ */ jsxs5("summary", { children: [
        "Suggested research topics (",
        item.suggestions.length,
        ")"
      ] }),
      /* @__PURE__ */ jsx5("ol", { children: item.suggestions.map((suggestion, index) => /* @__PURE__ */ jsx5("li", { children: suggestion }, index)) })
    ] }) : null
  ] });
}
function RunDetails({ run, entries, onRevealPath, defaultOpen = true }) {
  const groups = groupRunItemsByTask(run, entries);
  if (!run?.items?.length) {
    return /* @__PURE__ */ jsx5(EmptyState, { children: "This run has no expanded items yet." });
  }
  return /* @__PURE__ */ jsx5("div", { className: "ck-run-groups", children: groups.map((group) => {
    const status = group.entry ? taskStatusFromRun(group.entry, run) : null;
    return /* @__PURE__ */ jsxs5("details", { className: "ck-run-group", open: defaultOpen, children: [
      /* @__PURE__ */ jsxs5("summary", { className: "ck-run-group-head", children: [
        /* @__PURE__ */ jsx5("span", { className: "ck-run-group-title", children: group.title }),
        /* @__PURE__ */ jsxs5("span", { className: "ck-run-meta", children: [
          /* @__PURE__ */ jsx5("span", { children: operationLabel(group.operation) }),
          status?.detail ? /* @__PURE__ */ jsx5("span", { children: status.detail }) : null,
          /* @__PURE__ */ jsxs5("span", { children: [
            group.items.length,
            " step",
            group.items.length === 1 ? "" : "s"
          ] })
        ] })
      ] }),
      /* @__PURE__ */ jsx5("div", { className: "ck-run-items", children: group.items.map((item) => /* @__PURE__ */ jsx5(RunItem, { item, onRevealPath }, item.id)) })
    ] }, group.entryId || group.title);
  }) });
}
function runCounts(run) {
  const items = Array.isArray(run?.items) ? run.items : [];
  const counts = run?.counts || {};
  const total = counts.total ?? items.length;
  const ok = counts.ok ?? 0;
  const skipped = counts.skipped ?? 0;
  const failed = counts.failed ?? 0;
  const cancelled = counts.cancelled ?? 0;
  return { total, ok, skipped, failed, cancelled, done: ok + skipped };
}
function countsLabel(counts) {
  return `Total ${counts.total} · Done ${counts.done} · Failed ${counts.failed}${counts.cancelled ? ` · Cancelled ${counts.cancelled}` : ""}`;
}
function ActivityDrawer({
  open,
  onClose,
  api,
  activeRun,
  lastRun,
  recentRuns,
  entries,
  logs,
  onClearLogs,
  onCancelRun,
  onRetryFailed,
  onRevealPath,
  runBusy
}) {
  const [tab, setTab] = useState4("runs");
  const [runFilter, setRunFilter] = useState4("all");
  const [selectedRunId, setSelectedRunId] = useState4("");
  const [historyRun, setHistoryRun] = useState4(null);
  const [historyLoading, setHistoryLoading] = useState4(false);
  const [historyError, setHistoryError] = useState4("");
  const [logQuery, setLogQuery] = useState4("");
  useEffect5(() => {
    if (!open) return;
    setHistoryError("");
  }, [open]);
  const runRows = [];
  const seenRunIds = /* @__PURE__ */ new Set();
  for (const run of [activeRun, lastRun, ...recentRuns || []]) {
    if (!run?.id || seenRunIds.has(run.id)) continue;
    seenRunIds.add(run.id);
    const counts = runCounts(run);
    runRows.push({
      id: run.id,
      status: run.status || "completed",
      started_at: run.started_at || "",
      finished_at: run.finished_at || "",
      counts,
      run
    });
  }
  const filteredRows = runRows.filter((row) => {
    if (runFilter === "active") return row.status === "running";
    if (runFilter === "failed") return row.status === "failed" || row.counts.failed > 0;
    return true;
  });
  const defaultRunId = activeRun?.id || lastRun?.id || runRows[0]?.id || "";
  const selectedId = runRows.some((row) => row.id === selectedRunId) ? selectedRunId : defaultRunId;
  const selectedRun = selectedId === activeRun?.id ? activeRun : selectedId === lastRun?.id ? lastRun : historyRun?.id === selectedId ? historyRun : null;
  const selectedProgress = selectedRun ? runProgress(selectedRun) : null;
  const selectedRunning = Boolean(selectedRun && selectedRun.status === "running");
  const canRetry = Boolean(selectedRun && selectedProgress?.failed > 0 && !selectedRunning);
  const filteredLogs = logQuery.trim() ? logs.filter(
    (line) => `${line.time || ""} ${line.level || ""} ${line.status || ""} ${line.text || ""}`.toLowerCase().includes(logQuery.trim().toLowerCase())
  ) : logs;
  useEffect5(() => {
    if (!open || !selectedId) return;
    if (selectedId === activeRun?.id || selectedId === lastRun?.id) {
      setHistoryRun(null);
      setHistoryError("");
      setHistoryLoading(false);
      return void 0;
    }
    if (historyRun?.id === selectedId) return void 0;
    let cancelled = false;
    setHistoryLoading(true);
    setHistoryError("");
    api.getRun(selectedId).then((run) => {
      if (!cancelled) setHistoryRun(run);
    }).catch((err) => {
      if (!cancelled) {
        setHistoryRun(null);
        setHistoryError(errorMessage(err));
      }
    }).finally(() => {
      if (!cancelled) setHistoryLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [open, selectedId, activeRun?.id, lastRun?.id, api, historyRun?.id]);
  if (!open) return null;
  function handleTabKey(event, current2) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const next = nextTabId(current2, ACTIVITY_TABS, event.key);
    setTab(next);
    const el = document.getElementById(`ck-activity-tab-${next}`);
    if (el) el.focus();
  }
  function changeRunFilter(next) {
    setRunFilter(next);
    const matches = runRows.filter((row) => {
      if (next === "active") return row.status === "running";
      if (next === "failed") return row.status === "failed" || row.counts.failed > 0;
      return true;
    });
    if (matches.length && !matches.some((row) => row.id === selectedId)) {
      setSelectedRunId(matches[0].id);
    }
  }
  const current = selectedProgress?.current;
  const currentStep = current && current.step ? ` · @${stepLabel(current.step)}` : "";
  return /* @__PURE__ */ jsxs5(Dialog, { title: "Activity", titleId: "ck-activity-title", onClose, children: [
    /* @__PURE__ */ jsx5("div", { className: "ck-tabs", role: "tablist", "aria-label": "Activity views", children: [
      ["runs", "Runs"],
      ["log", "Log"]
    ].map(([id, label]) => /* @__PURE__ */ jsx5(
      "button",
      {
        id: `ck-activity-tab-${id}`,
        type: "button",
        role: "tab",
        "aria-selected": tab === id ? "true" : "false",
        "aria-controls": `ck-activity-panel-${id}`,
        tabIndex: tab === id ? 0 : -1,
        className: "ck-tab",
        "data-active": tab === id ? "true" : "false",
        onClick: () => setTab(id),
        onKeyDown: (event) => handleTabKey(event, id),
        children: label
      },
      id
    )) }),
    /* @__PURE__ */ jsx5(
      "div",
      {
        id: "ck-activity-panel-runs",
        className: `ck-activity-body${tab === "runs" ? "" : " ck-hidden"}`,
        role: "tabpanel",
        "aria-labelledby": "ck-activity-tab-runs",
        hidden: tab !== "runs",
        children: !runRows.length ? /* @__PURE__ */ jsx5(EmptyState, { children: "No runs yet. Create and select tasks, then press Run tasks." }) : /* @__PURE__ */ jsxs5(Fragment2, { children: [
          /* @__PURE__ */ jsxs5("div", { className: "ck-row ck-row-between ck-row-wrap", children: [
            /* @__PURE__ */ jsx5("div", { className: "ck-tabs", role: "group", "aria-label": "Filter runs", children: RUN_FILTERS.map(([id, label]) => /* @__PURE__ */ jsx5(
              "button",
              {
                type: "button",
                className: "ck-tab",
                "data-active": runFilter === id ? "true" : "false",
                "aria-pressed": runFilter === id,
                onClick: () => changeRunFilter(id),
                children: label
              },
              id
            )) }),
            /* @__PURE__ */ jsxs5("span", { className: "ck-muted", children: [
              filteredRows.length,
              " of ",
              runRows.length,
              " runs"
            ] })
          ] }),
          !filteredRows.length ? /* @__PURE__ */ jsx5(EmptyState, { children: "No runs match this filter." }) : /* @__PURE__ */ jsx5("div", { className: "ck-run-history", role: "group", "aria-label": "Runs", children: filteredRows.map((row) => /* @__PURE__ */ jsx5(
            "button",
            {
              type: "button",
              className: "ck-history-row",
              "data-active": row.id === selectedId ? "true" : "false",
              "aria-pressed": row.id === selectedId,
              onClick: () => setSelectedRunId(row.id),
              children: /* @__PURE__ */ jsxs5("div", { className: "ck-stack-grow", children: [
                /* @__PURE__ */ jsxs5("div", { className: "ck-row ck-row-between ck-row-wrap", children: [
                  /* @__PURE__ */ jsxs5("strong", { className: "ck-mono", children: [
                    "Run ",
                    row.id
                  ] }),
                  /* @__PURE__ */ jsx5("span", { className: "ck-badge", "data-status": row.status, children: statusLabel(row.status) })
                ] }),
                /* @__PURE__ */ jsxs5("span", { className: "ck-muted", children: [
                  row.started_at || "—",
                  row.finished_at ? ` → ${row.finished_at}` : ""
                ] }),
                /* @__PURE__ */ jsx5("span", { className: "ck-kv", children: countsLabel(row.counts) })
              ] })
            },
            row.id
          )) }),
          !filteredRows.length ? null : !selectedId ? /* @__PURE__ */ jsx5(EmptyState, { children: "Select a run to inspect its steps." }) : historyError ? /* @__PURE__ */ jsx5(Alert, { kind: "error", children: historyError }) : historyLoading && !selectedRun ? /* @__PURE__ */ jsx5(StatusLine, { children: "Loading run…" }) : selectedRun ? /* @__PURE__ */ jsxs5(Fragment2, { children: [
            /* @__PURE__ */ jsxs5("div", { className: "ck-run-header", children: [
              /* @__PURE__ */ jsxs5("div", { className: "ck-row ck-row-between ck-row-wrap", children: [
                /* @__PURE__ */ jsxs5(StatusLine, { children: [
                  selectedProgress.summary,
                  current ? ` · Running ${operationLabel(current.operation)}${currentStep}${current.source_display ? ` ${current.source_display}` : ""}${selectedProgress.running > 1 ? ` (+${selectedProgress.running - 1} active)` : ""}` : ""
                ] }),
                /* @__PURE__ */ jsxs5("div", { className: "ck-row ck-row-wrap", children: [
                  selectedRunning ? /* @__PURE__ */ jsx5(
                    Button,
                    {
                      size: "small",
                      variant: "danger",
                      onClick: () => onCancelRun(selectedRun.id),
                      disabled: runBusy,
                      children: "Cancel"
                    }
                  ) : null,
                  canRetry ? /* @__PURE__ */ jsxs5(
                    Button,
                    {
                      size: "small",
                      onClick: () => onRetryFailed(selectedRun.id),
                      disabled: runBusy,
                      children: [
                        "Retry failed (",
                        selectedProgress.failed,
                        ")"
                      ]
                    }
                  ) : null
                ] })
              ] }),
              /* @__PURE__ */ jsx5(
                "progress",
                {
                  className: "ck-progress",
                  max: Math.max(1, selectedProgress.total),
                  value: selectedProgress.processed,
                  "aria-label": `Run progress ${selectedProgress.processed} of ${selectedProgress.total}`
                }
              ),
              /* @__PURE__ */ jsxs5("div", { className: "ck-kv", children: [
                selectedRun.started_at ? /* @__PURE__ */ jsxs5("span", { children: [
                  "Started: ",
                  selectedRun.started_at
                ] }) : null,
                selectedRun.finished_at ? /* @__PURE__ */ jsxs5("span", { children: [
                  "Finished: ",
                  selectedRun.finished_at
                ] }) : null,
                /* @__PURE__ */ jsxs5("span", { children: [
                  "Failed: ",
                  selectedProgress.failed
                ] }),
                /* @__PURE__ */ jsxs5("span", { children: [
                  "Cancelled: ",
                  selectedProgress.cancelled
                ] })
              ] }),
              selectedRun.fatal ? /* @__PURE__ */ jsx5(Alert, { kind: "error", children: selectedRun.fatal }) : null
            ] }),
            /* @__PURE__ */ jsx5(
              RunDetails,
              {
                run: selectedRun,
                entries,
                onRevealPath,
                defaultOpen: true
              }
            )
          ] }) : /* @__PURE__ */ jsx5(EmptyState, { children: "Could not load this run." })
        ] })
      }
    ),
    /* @__PURE__ */ jsxs5(
      "div",
      {
        id: "ck-activity-panel-log",
        className: `ck-activity-body${tab === "log" ? "" : " ck-hidden"}`,
        role: "tabpanel",
        "aria-labelledby": "ck-activity-tab-log",
        hidden: tab !== "log",
        children: [
          /* @__PURE__ */ jsxs5("div", { className: "ck-row ck-row-wrap", children: [
            /* @__PURE__ */ jsx5(
              "input",
              {
                className: "ck-input ck-log-filter",
                type: "search",
                value: logQuery,
                onChange: (event) => setLogQuery(event.target.value),
                placeholder: "Filter log lines…",
                "aria-label": "Filter activity log"
              }
            ),
            /* @__PURE__ */ jsx5("span", { className: "ck-chip", children: filteredLogs.length === logs.length ? `${logs.length} / 500 lines` : `${filteredLogs.length} of ${logs.length} lines` }),
            /* @__PURE__ */ jsx5(
              CopyButton,
              {
                value: formatLogEntriesForCopy(filteredLogs),
                label: logQuery.trim() ? "Copy filtered log" : "Copy log",
                copiedLabel: "Copied",
                disabled: !filteredLogs.length
              }
            ),
            /* @__PURE__ */ jsx5(Button, { size: "small", onClick: onClearLogs, disabled: !logs.length, children: "Clear local" })
          ] }),
          /* @__PURE__ */ jsx5("div", { className: "ck-log", role: "log", "aria-label": "Activity log", children: !logs.length ? /* @__PURE__ */ jsx5("div", { className: "ck-muted", children: "No log lines yet. Start a task or change a setting to generate activity." }) : !filteredLogs.length ? /* @__PURE__ */ jsx5("div", { className: "ck-muted", children: "No log lines match this filter." }) : filteredLogs.map((line) => /* @__PURE__ */ jsxs5("div", { className: "ck-log-line", "data-status": line.status || "", children: [
            /* @__PURE__ */ jsx5("span", { className: "ck-log-time", children: line.time || "" }),
            /* @__PURE__ */ jsx5("span", { className: "ck-log-status", children: line.status || line.level || "INFO" }),
            /* @__PURE__ */ jsx5("span", { className: "ck-log-text", children: line.text || "" })
          ] }, line.seq)) })
        ]
      }
    )
  ] });
}

// ../desktop/src/components/ClearQueueDialog.jsx
import { jsx as jsx6, jsxs as jsxs6 } from "react/jsx-runtime";
function ClearQueueDialog({ summary, taskCount, busy, onConfirm, onClose }) {
  const failedJobs = summary?.failedJobs || 0;
  const failedTasks = summary?.failedTasks || 0;
  return /* @__PURE__ */ jsxs6(
    Dialog,
    {
      title: "Clear queue?",
      titleId: "ck-clear-dialog-title",
      describedBy: "ck-clear-dialog-detail",
      className: "ck-clear-dialog",
      busy,
      onClose,
      children: [
        /* @__PURE__ */ jsxs6("p", { id: "ck-clear-dialog-detail", className: "ck-muted", children: [
          "The queue has ",
          failedJobs,
          " failed item",
          failedJobs === 1 ? "" : "s",
          " in ",
          failedTasks,
          " task",
          failedTasks === 1 ? "" : "s",
          ". Clearing removes all ",
          taskCount,
          " task",
          taskCount === 1 ? "" : "s",
          ". Run history stays in Activity and saved outputs stay on disk."
        ] }),
        /* @__PURE__ */ jsxs6("div", { className: "ck-row ck-row-wrap ck-row-end", children: [
          /* @__PURE__ */ jsx6(Button, { onClick: onClose, disabled: busy, children: "Cancel" }),
          /* @__PURE__ */ jsx6(Button, { variant: "danger", onClick: onConfirm, disabled: busy, children: busy ? "Clearing…" : "Clear queue" })
        ] })
      ]
    }
  );
}

// ../desktop/src/components/SourcePickerDialog.jsx
import { useCallback as useCallback2, useEffect as useEffect6, useMemo as useMemo2, useState as useState5 } from "react";

// ../desktop/src/components/OperationFields.jsx
import { jsx as jsx7, jsxs as jsxs7 } from "react/jsx-runtime";
function OperationFields({ draft, onChange, idPrefix }) {
  const operation = draft.operation;
  const parsedWord = parseWordTarget(draft.wordTarget);
  function toggleRatio(value) {
    const ratios = Array.isArray(draft.ratios) ? draft.ratios : [];
    const next = ratios.includes(value) ? ratios.filter((item) => item !== value) : [...ratios, value];
    onChange({ ratios: next });
  }
  return /* @__PURE__ */ jsxs7("div", { className: "ck-stack", children: [
    operation === "summarize" ? /* @__PURE__ */ jsxs7("div", { className: "ck-subcard", children: [
      /* @__PURE__ */ jsx7("span", { className: "ck-label", children: "Length targets" }),
      /* @__PURE__ */ jsx7("div", { className: "ck-target-row", children: TARGET_RATIOS.map((item) => /* @__PURE__ */ jsxs7("label", { className: "ck-check-row", children: [
        /* @__PURE__ */ jsx7(
          "input",
          {
            type: "checkbox",
            checked: (draft.ratios || []).includes(item.value),
            onChange: () => toggleRatio(item.value)
          }
        ),
        item.label
      ] }, item.value)) }),
      /* @__PURE__ */ jsx7(
        Field,
        {
          htmlFor: `${idPrefix}-word-target`,
          label: "Word target (0 = off, or 20–10000)",
          error: parsedWord.error,
          errorId: `${idPrefix}-word-target-error`,
          children: /* @__PURE__ */ jsx7(
            "input",
            {
              id: `${idPrefix}-word-target`,
              className: "ck-input",
              type: "number",
              min: "0",
              max: "10000",
              step: "1",
              value: draft.wordTarget ?? "",
              onChange: (event) => onChange({ wordTarget: event.target.value }),
              placeholder: "0",
              "aria-invalid": parsedWord.error ? "true" : void 0,
              "aria-describedby": parsedWord.error ? `${idPrefix}-word-target-error` : void 0
            }
          )
        }
      ),
      /* @__PURE__ */ jsxs7("label", { className: "ck-check-row", children: [
        /* @__PURE__ */ jsx7(
          "input",
          {
            type: "checkbox",
            checked: Boolean(draft.analyze),
            onChange: (event) => onChange({ analyze: event.target.checked })
          }
        ),
        "Intelligence analysis"
      ] })
    ] }) : null,
    operation === "translate" ? /* @__PURE__ */ jsx7(Field, { htmlFor: `${idPrefix}-translate-language`, label: "Translate to", children: /* @__PURE__ */ jsx7(
      "select",
      {
        id: `${idPrefix}-translate-language`,
        className: "ck-input",
        value: draft.language || "auto",
        onChange: (event) => onChange({ language: event.target.value }),
        children: LANGUAGES.map((item) => /* @__PURE__ */ jsx7("option", { value: item.value, children: item.value === "auto" ? "Auto-detect" : item.label }, item.value))
      }
    ) }) : null,
    operation === "research" ? /* @__PURE__ */ jsx7(
      Field,
      {
        htmlFor: `${idPrefix}-research-instructions`,
        label: "Research instructions",
        required: true,
        hint: "Deep research requires instructions and an output folder.",
        hintId: `${idPrefix}-research-instructions-hint`,
        children: /* @__PURE__ */ jsx7(
          "textarea",
          {
            id: `${idPrefix}-research-instructions`,
            className: "ck-input ck-textarea",
            value: draft.instructions || "",
            onChange: (event) => onChange({ instructions: event.target.value }),
            placeholder: "What should the deep research investigate?",
            rows: 3,
            required: true,
            "aria-required": "true",
            "aria-describedby": `${idPrefix}-research-instructions-hint`
          }
        )
      }
    ) : null,
    operation === "proofread" ? /* @__PURE__ */ jsx7("p", { className: "ck-muted", children: "Corrects spelling, grammar and punctuation in the text's own language(s)." }) : null,
    operation === "analyze" ? /* @__PURE__ */ jsx7("p", { className: "ck-muted", children: "Runs the intelligence-analysis skill via Hermes on each source." }) : null,
    operation === "suggest" ? /* @__PURE__ */ jsx7("p", { className: "ck-muted", children: "Suggests 3–5 numbered research questions without starting research." }) : null
  ] });
}

// ../desktop/src/components/TaskOptionsFields.jsx
import { jsx as jsx8, jsxs as jsxs8 } from "react/jsx-runtime";
function newTaskDraft() {
  return {
    operation: "summarize",
    ratios: ["10x"],
    wordTarget: "",
    analyze: false,
    language: "auto",
    instructions: ""
  };
}
function TaskOptionsFields({
  idPrefix,
  draft,
  onChange,
  destination,
  onChooseDestination,
  onClearDestination,
  destinationRequired = false,
  destinationHint = "",
  destinationEmptyText = "No folder chosen yet."
}) {
  function changeOperation(value) {
    const patch = { operation: value };
    if (value === "summarize" && !(draft.ratios || []).length && !String(draft.wordTarget ?? "").trim() && !draft.analyze) {
      patch.ratios = ["10x"];
    }
    onChange(patch);
  }
  return /* @__PURE__ */ jsxs8("div", { className: "ck-stack", children: [
    /* @__PURE__ */ jsx8(Field, { htmlFor: `${idPrefix}-operation`, label: "Operation", children: /* @__PURE__ */ jsx8(
      "select",
      {
        id: `${idPrefix}-operation`,
        className: "ck-input",
        value: draft.operation,
        onChange: (event) => changeOperation(event.target.value),
        children: OPERATIONS.map((op) => /* @__PURE__ */ jsx8("option", { value: op.id, children: operationLabel(op.id) }, op.id))
      }
    ) }),
    /* @__PURE__ */ jsx8(OperationFields, { draft, onChange, idPrefix }),
    /* @__PURE__ */ jsxs8(
      Field,
      {
        label: "Save results in",
        required: destinationRequired,
        hint: destinationHint,
        hintId: `${idPrefix}-destination-hint`,
        children: [
          /* @__PURE__ */ jsxs8("div", { className: "ck-row ck-row-wrap", children: [
            /* @__PURE__ */ jsx8(Button, { onClick: () => void onChooseDestination(), children: destination ? "Change folder…" : "Choose folder…" }),
            destination && onClearDestination ? /* @__PURE__ */ jsx8(Button, { size: "small", onClick: onClearDestination, children: "Clear folder" }) : null
          ] }),
          /* @__PURE__ */ jsx8("span", { className: "ck-mono ck-muted", "aria-live": "polite", children: destination || destinationEmptyText })
        ]
      }
    )
  ] });
}

// ../desktop/src/components/SourcePickerDialog.jsx
import { Fragment as Fragment3, jsx as jsx9, jsxs as jsxs9 } from "react/jsx-runtime";
function SourcePickerDialog({
  mode,
  ctx,
  extensions,
  lastFolder,
  onClose,
  onAddTask,
  onRememberFolder
}) {
  const isFiles = mode === "files";
  const [folders, setFolders] = useState5([]);
  const [browseFolderId, setBrowseFolderId] = useState5("");
  const [listings, setListings] = useState5({});
  const [checkedPaths, setCheckedPaths] = useState5([]);
  const [draft, setDraft] = useState5(() => newTaskDraft());
  const [destination, setDestination] = useState5("");
  const [error, setError] = useState5("");
  const [busy, setBusy] = useState5(false);
  const [loadingFolders, setLoadingFolders] = useState5(true);
  const normalExtensions = useMemo2(() => normalizeExtensions(extensions), [extensions]);
  const activeFolder = folders.find((folder) => folder.id === browseFolderId) || null;
  const activeListing = activeFolder ? listings[activeFolder.id] : null;
  const eligibleFiles = useMemo2(() => {
    const entries = activeListing?.entries || [];
    return entries.filter((entry) => !entry.isDirectory && isEligibleSourceFile(entry.name, normalExtensions));
  }, [activeListing, normalExtensions]);
  const loadFolder = useCallback2(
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
  const loadFolders = useCallback2(
    async () => {
      setError("");
      setLoadingFolders(true);
      try {
        const list = await ctx.files.folders();
        const next = Array.isArray(list) ? list : [];
        setFolders(next);
        const preferred = next.find((folder) => folder.path === lastFolder) || next.find((folder) => folder.id === browseFolderId) || next[0] || null;
        if (preferred) {
          setBrowseFolderId(preferred.id);
          void loadFolder(preferred);
        } else {
          setBrowseFolderId("");
          setCheckedPaths([]);
        }
      } catch (err) {
        setError(errorMessage(err) || "Could not read folders");
      } finally {
        setLoadingFolders(false);
      }
    },
    [ctx, lastFolder, browseFolderId, loadFolder]
  );
  useEffect6(() => {
    void loadFolders();
  }, []);
  async function chooseFolder() {
    setError("");
    try {
      const result = await ctx.files.requestFolder();
      if (!result || !result.ok) {
        setError(result?.message || result?.error || "Could not choose folder");
        return;
      }
      if (!result.folder) return;
      setFolders((prev) => {
        const exists = prev.some((item) => item.id === result.folder.id);
        return exists ? prev.map((item) => item.id === result.folder.id ? result.folder : item) : [...prev, result.folder];
      });
      if (onRememberFolder) onRememberFolder(result.folder);
      setBrowseFolderId(result.folder.id);
      setCheckedPaths([]);
      void loadFolder(result.folder);
    } catch (err) {
      setError(errorMessage(err) || "Could not choose folder");
    }
  }
  async function chooseDestination() {
    setError("");
    try {
      const result = await ctx.files.requestFolder();
      if (!result || !result.ok) {
        setError(result?.message || result?.error || "Could not choose folder");
        return;
      }
      if (!result.folder) return;
      setDestination(result.folder.path);
      if (onRememberFolder) onRememberFolder(result.folder);
    } catch (err) {
      setError(errorMessage(err) || "Could not choose folder");
    }
  }
  async function removeAccess(folder) {
    if (!ctx.files || typeof ctx.files.release !== "function") return;
    setError("");
    try {
      const released = await ctx.files.release(folder.id);
      if (!released) {
        setError("Could not remove access to that folder.");
        await loadFolders();
        return;
      }
      if (folder.id === browseFolderId) {
        setBrowseFolderId("");
        setCheckedPaths([]);
      }
      setFolders((prev) => prev.filter((item) => item.id !== folder.id));
      await loadFolders();
    } catch (err) {
      setError(errorMessage(err) || "Could not remove access to that folder.");
      await loadFolders();
    }
  }
  async function submit() {
    if (busy) return;
    setError("");
    let sources;
    if (isFiles) {
      if (!activeFolder) {
        setError("Choose a folder first.");
        return;
      }
      if (!checkedPaths.length) {
        setError("Select at least one file.");
        return;
      }
      sources = checkedPaths.map((rel) => ({ kind: "file", path: joinFolderPath(activeFolder.path, rel) }));
    } else {
      if (!activeFolder) {
        setError("Choose a folder first.");
        return;
      }
      sources = [{ kind: "folder", path: activeFolder.path }];
    }
    let entry;
    try {
      entry = buildBatchEntry({ ...draft, sources, destination });
    } catch (err) {
      setError(errorMessage(err));
      return;
    }
    setBusy(true);
    try {
      await onAddTask(entry);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  const title = isFiles ? "Add files" : "Add folder";
  const destinationRequired = draft.operation === "research";
  const destinationHint = destinationRequired ? "Deep research requires an output folder. Blank saves beside the source for other operations." : "Leave blank to save beside the source. Required for deep research.";
  const submitLabel = isFiles ? `Add ${checkedPaths.length} file${checkedPaths.length === 1 ? "" : "s"}` : "Add folder";
  return /* @__PURE__ */ jsxs9(Dialog, { title, titleId: "ck-source-dialog-title", busy, onClose, children: [
    error ? /* @__PURE__ */ jsx9(Alert, { kind: "error", children: error }) : null,
    /* @__PURE__ */ jsx9("p", { className: "ck-muted", children: isFiles ? "Choose a folder, then select eligible top-level files. Only top-level files are listed." : "Choose a folder to process its matching top-level files when the run starts." }),
    /* @__PURE__ */ jsxs9("div", { className: "ck-row ck-row-wrap", children: [
      /* @__PURE__ */ jsx9(Button, { onClick: () => void chooseFolder(), children: "Choose source folder…" }),
      /* @__PURE__ */ jsx9(Button, { onClick: () => void loadFolders(), disabled: loadingFolders, children: loadingFolders ? "Loading…" : "Refresh folders" })
    ] }),
    folders.length === 0 ? /* @__PURE__ */ jsx9("p", { className: "ck-muted", children: "No folders yet. Choose a folder first." }) : /* @__PURE__ */ jsx9("div", { className: "ck-folder-list", children: folders.map((folder) => /* @__PURE__ */ jsxs9(
      "div",
      {
        className: "ck-folder-row",
        "data-active": folder.id === browseFolderId ? "true" : "false",
        children: [
          /* @__PURE__ */ jsxs9("div", { className: "ck-folder-info", children: [
            /* @__PURE__ */ jsx9("strong", { children: folder.name }),
            /* @__PURE__ */ jsx9("span", { className: "ck-mono ck-muted", children: folder.path })
          ] }),
          /* @__PURE__ */ jsxs9("div", { className: "ck-row ck-row-wrap", children: [
            /* @__PURE__ */ jsx9(
              Button,
              {
                size: "small",
                onClick: () => {
                  setBrowseFolderId(folder.id);
                  setCheckedPaths([]);
                  void loadFolder(folder);
                },
                children: "Browse"
              }
            ),
            ctx.files && typeof ctx.files.release === "function" ? /* @__PURE__ */ jsx9(
              Button,
              {
                size: "small",
                onClick: () => void removeAccess(folder),
                children: "Remove access"
              }
            ) : null
          ] })
        ]
      },
      folder.id
    )) }),
    activeFolder ? /* @__PURE__ */ jsxs9("div", { className: "ck-subcard", children: [
      /* @__PURE__ */ jsxs9("div", { className: "ck-row ck-row-between ck-row-wrap", children: [
        /* @__PURE__ */ jsxs9("span", { className: "ck-subhead", children: [
          "Files in ",
          activeFolder.name,
          " (top level)"
        ] }),
        /* @__PURE__ */ jsx9(
          Button,
          {
            size: "small",
            onClick: () => void loadFolder(activeFolder),
            disabled: Boolean(activeListing?.loading),
            children: activeListing?.loading ? "Loading…" : "Refresh listing"
          }
        )
      ] }),
      activeListing?.error ? /* @__PURE__ */ jsx9(Alert, { kind: "error", children: activeListing.error }) : null,
      activeListing?.loading ? /* @__PURE__ */ jsx9(StatusLine, { children: "Listing folder…" }) : eligibleFiles.length === 0 ? /* @__PURE__ */ jsx9("p", { className: "ck-muted", children: "No eligible top-level source files found." }) : isFiles ? /* @__PURE__ */ jsx9("div", { className: "ck-file-list", role: "group", "aria-label": `Files in ${activeFolder.name} (top level)`, children: eligibleFiles.map((file) => {
        const checked = checkedPaths.includes(file.path);
        const checkboxId = `ck-file-${activeFolder.id}-${file.path.replace(/[^A-Za-z0-9_-]/g, "_")}`;
        return /* @__PURE__ */ jsxs9("label", { className: "ck-check-row", htmlFor: checkboxId, children: [
          /* @__PURE__ */ jsx9(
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
          /* @__PURE__ */ jsx9("span", { children: file.name })
        ] }, file.path);
      }) }) : /* @__PURE__ */ jsx9("div", { className: "ck-file-list", "aria-label": `Top-level files in ${activeFolder.name}`, children: eligibleFiles.map((file) => /* @__PURE__ */ jsx9("div", { className: "ck-source-text", title: file.path, children: file.name }, file.path)) }),
      activeListing?.truncated ? /* @__PURE__ */ jsx9("p", { className: "ck-field-hint", children: "Listing was truncated by the host; only the shown files are selectable." }) : null,
      isFiles ? /* @__PURE__ */ jsxs9("div", { className: "ck-row ck-row-wrap", children: [
        /* @__PURE__ */ jsx9(
          Button,
          {
            size: "small",
            onClick: () => setCheckedPaths(eligibleFiles.map((file) => file.path)),
            disabled: !eligibleFiles.length,
            children: "Select all"
          }
        ),
        /* @__PURE__ */ jsx9(
          Button,
          {
            size: "small",
            onClick: () => setCheckedPaths([]),
            disabled: !checkedPaths.length,
            children: "Clear selection"
          }
        )
      ] }) : /* @__PURE__ */ jsx9("p", { className: "ck-field-hint", children: "Processes matching files when the run starts; subfolders are not scanned." })
    ] }) : null,
    /* @__PURE__ */ jsx9(
      TaskOptionsFields,
      {
        idPrefix: "ck-local-dialog",
        draft,
        onChange: (patch) => setDraft((prev) => ({ ...prev, ...patch })),
        destination,
        onChooseDestination: chooseDestination,
        onClearDestination: () => setDestination(""),
        destinationRequired,
        destinationHint,
        destinationEmptyText: "Save beside the source"
      }
    ),
    busy ? /* @__PURE__ */ jsx9(StatusLine, { children: "Adding task…" }) : null,
    /* @__PURE__ */ jsxs9("div", { className: "ck-row ck-row-wrap", children: [
      /* @__PURE__ */ jsx9(
        Button,
        {
          variant: "primary",
          onClick: () => void submit(),
          disabled: busy,
          children: busy ? "Adding…" : submitLabel
        }
      ),
      /* @__PURE__ */ jsx9(Button, { onClick: onClose, disabled: busy, children: "Cancel" })
    ] })
  ] });
}
function WebSourceDialog({
  kind,
  settings,
  onClose,
  onAddTask,
  onPickFolder,
  onPersistSetting
}) {
  const isYouTube = kind === "youtube";
  const [urlText, setUrlText] = useState5(
    () => isYouTube ? String(settings?.last_youtube_url || "") : String(settings?.last_web_url || "")
  );
  const [destination, setDestination] = useState5(() => String(settings?.last_folder || ""));
  const [draft, setDraft] = useState5(() => newTaskDraft());
  const [error, setError] = useState5("");
  const [busy, setBusy] = useState5(false);
  const parsedUrls = useMemo2(() => parseUrlList(isYouTube ? "" : urlText), [isYouTube, urlText]);
  const parsedYouTube = useMemo2(() => parseYouTubeList(isYouTube ? urlText : ""), [isYouTube, urlText]);
  const count = isYouTube ? parsedYouTube.refs.length : parsedUrls.urls.length;
  const invalid = isYouTube ? parsedYouTube.invalid : parsedUrls.invalid;
  async function chooseDestination() {
    setError("");
    try {
      const folder = await onPickFolder();
      if (!folder) return;
      setDestination(folder.path);
      if (onPersistSetting) onPersistSetting({ last_folder: folder.path });
    } catch (err) {
      setError(errorMessage(err) || "Could not choose folder.");
    }
  }
  async function add() {
    if (busy) return;
    setError("");
    let entry;
    try {
      entry = buildBatchEntry({
        ...draft,
        urlText: isYouTube ? "" : urlText,
        youtubeText: isYouTube ? urlText : "",
        destination
      });
    } catch (err) {
      setError(errorMessage(err));
      return;
    }
    setBusy(true);
    try {
      if (onPersistSetting) {
        onPersistSetting(isYouTube ? { last_youtube_url: urlText } : { last_web_url: urlText });
      }
      await onAddTask(entry);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return /* @__PURE__ */ jsxs9(Dialog, { title: isYouTube ? "Add YouTube" : "Add web page", titleId: "ck-web-dialog-title", busy, onClose, children: [
    error ? /* @__PURE__ */ jsx9(Alert, { kind: "error", children: error }) : null,
    /* @__PURE__ */ jsx9(
      Field,
      {
        htmlFor: "ck-web-dialog-urls",
        label: isYouTube ? "YouTube URLs or video IDs" : "Web URLs",
        hint: /* @__PURE__ */ jsxs9(Fragment3, { children: [
          count,
          " valid ",
          isYouTube ? "YouTube input" : "URL",
          count === 1 ? "" : "s",
          invalid.length ? ` · invalid: ${invalid.join(", ")}` : ""
        ] }),
        hintId: "ck-web-dialog-urls-hint",
        children: /* @__PURE__ */ jsx9(
          "textarea",
          {
            id: "ck-web-dialog-urls",
            className: "ck-input ck-textarea",
            value: urlText,
            onChange: (event) => setUrlText(event.target.value),
            onBlur: () => onPersistSetting?.(isYouTube ? { last_youtube_url: urlText } : { last_web_url: urlText }),
            placeholder: isYouTube ? "https://www.youtube.com/watch?v=… or 11-character ID" : "https://example.com/article",
            rows: 3,
            "aria-describedby": "ck-web-dialog-urls-hint"
          }
        )
      }
    ),
    /* @__PURE__ */ jsx9(
      TaskOptionsFields,
      {
        idPrefix: "ck-web-dialog",
        draft,
        onChange: (patch) => setDraft((prev) => ({ ...prev, ...patch })),
        destination,
        onChooseDestination: chooseDestination,
        destinationRequired: true,
        destinationHint: "Web and YouTube jobs need a folder for captures and results.",
        destinationEmptyText: "No folder chosen yet."
      }
    ),
    busy ? /* @__PURE__ */ jsx9(StatusLine, { children: "Adding task…" }) : null,
    /* @__PURE__ */ jsxs9("div", { className: "ck-row ck-row-wrap", children: [
      /* @__PURE__ */ jsx9(Button, { variant: "primary", onClick: () => void add(), disabled: busy, children: busy ? "Adding…" : "Add task" }),
      /* @__PURE__ */ jsx9(Button, { onClick: onClose, disabled: busy, children: "Cancel" })
    ] })
  ] });
}

// ../desktop/src/components/TaskInspector.jsx
import { useEffect as useEffect7, useMemo as useMemo3, useState as useState6 } from "react";
import { jsx as jsx10, jsxs as jsxs10 } from "react/jsx-runtime";
function TaskInspector({
  selectedEntries,
  entry,
  onApply,
  onRemove,
  onRemoveSelected,
  onBulkOperation,
  onBulkDestination,
  onPickFolder
}) {
  const selectionCount = selectedEntries.length;
  const [draft, setDraft] = useState6(() => entry ? draftFromEntry(entry) : null);
  const [error, setError] = useState6("");
  const [status, setStatus] = useState6("");
  const [saving, setSaving] = useState6(false);
  const [bulkError, setBulkError] = useState6("");
  const [bulkOperation, setBulkOperation] = useState6("");
  const [bulkBusy, setBulkBusy] = useState6(false);
  useEffect7(() => {
    setDraft(entry ? draftFromEntry(entry) : null);
    setError("");
    setStatus("");
  }, [entry?.id]);
  const validBulkOps = useMemo3(() => bulkOperationOptions(selectedEntries), [selectedEntries]);
  useEffect7(() => {
    if (validBulkOps.length && !validBulkOps.includes(bulkOperation)) {
      setBulkOperation(validBulkOps[0]);
    } else if (!validBulkOps.length && bulkOperation) {
      setBulkOperation("");
    }
  }, [validBulkOps, bulkOperation]);
  const validationError = useMemo3(() => {
    if (!draft) return "";
    try {
      buildEntryPatch(draft);
      return "";
    } catch (err) {
      return errorMessage(err);
    }
  }, [draft]);
  if (selectionCount === 0) {
    return /* @__PURE__ */ jsxs10("aside", { className: "ck-section ck-inspector", "aria-labelledby": "ck-inspector-title", children: [
      /* @__PURE__ */ jsx10("h2", { id: "ck-inspector-title", className: "ck-section-title", children: "Task settings" }),
      /* @__PURE__ */ jsx10(EmptyState, { children: "Select a task to edit its settings, or use an Add button to create one." })
    ] });
  }
  if (selectionCount > 1) {
    async function applyBulkOperation() {
      if (!bulkOperation || bulkBusy) return;
      setBulkError("");
      setBulkBusy(true);
      try {
        await onBulkOperation(buildBulkOperationPatches(selectedEntries, bulkOperation));
      } catch (err) {
        setBulkError(errorMessage(err));
      } finally {
        setBulkBusy(false);
      }
    }
    async function chooseBulkDestination() {
      if (bulkBusy) return;
      setBulkError("");
      setBulkBusy(true);
      try {
        const folder = await onPickFolder();
        if (!folder) return;
        await onBulkDestination(folder.path);
      } catch (err) {
        setBulkError(errorMessage(err));
      } finally {
        setBulkBusy(false);
      }
    }
    return /* @__PURE__ */ jsxs10("aside", { className: "ck-section ck-inspector", "aria-labelledby": "ck-inspector-title", children: [
      /* @__PURE__ */ jsxs10("div", { className: "ck-section-head", children: [
        /* @__PURE__ */ jsx10("h2", { id: "ck-inspector-title", className: "ck-section-title", children: "Task settings" }),
        /* @__PURE__ */ jsxs10("span", { className: "ck-chip", children: [
          selectionCount,
          " selected"
        ] })
      ] }),
      bulkError ? /* @__PURE__ */ jsx10(Alert, { kind: "error", children: bulkError }) : null,
      /* @__PURE__ */ jsx10(
        Field,
        {
          htmlFor: "ck-bulk-operation",
          label: "Apply operation",
          hint: validBulkOps.length ? "Operation apply is available only when valid for every selected task." : "No operation is valid for every selected task with their current sources and folders.",
          children: /* @__PURE__ */ jsxs10(
            "select",
            {
              id: "ck-bulk-operation",
              className: "ck-input",
              value: bulkOperation,
              onChange: (event) => setBulkOperation(event.target.value),
              disabled: !validBulkOps.length || bulkBusy,
              children: [
                !validBulkOps.length ? /* @__PURE__ */ jsx10("option", { value: "", children: "No shared operation" }) : null,
                OPERATIONS.filter((op) => validBulkOps.includes(op.id)).map((op) => /* @__PURE__ */ jsx10("option", { value: op.id, children: op.label }, op.id))
              ]
            }
          )
        }
      ),
      /* @__PURE__ */ jsxs10("div", { className: "ck-row ck-row-wrap", children: [
        /* @__PURE__ */ jsx10(
          Button,
          {
            variant: "primary",
            onClick: () => void applyBulkOperation(),
            disabled: !bulkOperation || bulkBusy,
            children: bulkBusy ? "Applying…" : `Apply ${bulkOperation ? operationLabel(bulkOperation) : "operation"}`
          }
        ),
        /* @__PURE__ */ jsx10(
          Button,
          {
            onClick: () => void chooseBulkDestination(),
            disabled: bulkBusy,
            children: "Set output folder…"
          }
        ),
        /* @__PURE__ */ jsx10(
          Button,
          {
            variant: "danger",
            onClick: () => void onRemoveSelected(),
            disabled: bulkBusy,
            children: "Remove tasks"
          }
        )
      ] })
    ] });
  }
  if (!entry || !draft) {
    return /* @__PURE__ */ jsxs10("aside", { className: "ck-section ck-inspector", "aria-labelledby": "ck-inspector-title", children: [
      /* @__PURE__ */ jsx10("h2", { id: "ck-inspector-title", className: "ck-section-title", children: "Task settings" }),
      /* @__PURE__ */ jsx10(EmptyState, { children: "This task is no longer in the list." })
    ] });
  }
  const localOnly = draft.sources.length > 0 && draft.sources.every((source) => source.kind === "file" || source.kind === "folder");
  const destinationEntry = { ...entry, ...draft };
  const destinationText = destinationLabel(destinationEntry);
  const resolvedDestination = resolvedDestinationLabel(destinationEntry);
  function update(patch) {
    setDraft((prev) => ({ ...prev, ...patch }));
  }
  function changeOperation(nextOperation) {
    setDraft((prev) => {
      const next = { ...prev, operation: nextOperation };
      if (nextOperation === "summarize" && !(next.ratios || []).length && !String(next.wordTarget ?? "").trim() && !next.analyze) {
        next.ratios = ["10x"];
      }
      return next;
    });
  }
  async function chooseDestination() {
    setError("");
    try {
      const folder = await onPickFolder();
      if (!folder) return;
      update({ destination: folder.path });
    } catch (err) {
      setError(errorMessage(err) || "Could not choose folder.");
    }
  }
  async function apply() {
    if (saving) return;
    setError("");
    setStatus("");
    if (validationError) {
      setError(validationError);
      return;
    }
    setSaving(true);
    try {
      const patch = buildEntryPatch(draft);
      const saved = await onApply(entry.id, patch);
      if (saved) setDraft(draftFromEntry(saved));
      setStatus("Changes saved.");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }
  return /* @__PURE__ */ jsxs10("aside", { className: "ck-section ck-inspector", "aria-labelledby": "ck-inspector-title", children: [
    /* @__PURE__ */ jsxs10("div", { className: "ck-section-head", children: [
      /* @__PURE__ */ jsx10("h2", { id: "ck-inspector-title", className: "ck-section-title", children: "Task settings" }),
      /* @__PURE__ */ jsxs10("span", { className: "ck-chip", children: [
        selectedEntries.length,
        " selected"
      ] })
    ] }),
    error ? /* @__PURE__ */ jsx10(Alert, { kind: "error", children: error }) : null,
    status ? /* @__PURE__ */ jsx10(Alert, { kind: "ok", role: "status", children: status }) : null,
    /* @__PURE__ */ jsx10(Field, { label: `Sources (${draft.sources.length})`, children: /* @__PURE__ */ jsx10("div", { className: "ck-source-list", children: draft.sources.map((source) => /* @__PURE__ */ jsxs10("div", { className: "ck-source-row", children: [
      /* @__PURE__ */ jsx10("span", { className: "ck-source-text", title: source.path || source.url || source.ref || sourceLabel(source), children: sourceLabel(source) }),
      /* @__PURE__ */ jsx10(
        IconButton,
        {
          className: "ck-x",
          label: `Remove source ${sourceLabel(source)}`,
          disabled: draft.sources.length <= 1,
          onClick: () => update({ sources: draft.sources.filter((item) => sourceKey(item) !== sourceKey(source)) }),
          children: /* @__PURE__ */ jsx10(CloseIcon, {})
        }
      )
    ] }, sourceKey(source))) }) }),
    /* @__PURE__ */ jsx10(Field, { htmlFor: "ck-inspector-operation", label: "Operation", children: /* @__PURE__ */ jsx10(
      "select",
      {
        id: "ck-inspector-operation",
        className: "ck-input",
        value: draft.operation,
        onChange: (event) => changeOperation(event.target.value),
        children: OPERATIONS.map((op) => /* @__PURE__ */ jsx10("option", { value: op.id, children: op.label }, op.id))
      }
    ) }),
    /* @__PURE__ */ jsx10(OperationFields, { draft, onChange: update, idPrefix: "ck-inspector" }),
    /* @__PURE__ */ jsxs10(Field, { label: "Save results in", children: [
      /* @__PURE__ */ jsxs10("div", { className: "ck-row ck-row-wrap", children: [
        /* @__PURE__ */ jsx10(Button, { onClick: () => void chooseDestination(), children: draft.destination ? "Change folder…" : "Choose folder…" }),
        draft.destination && localOnly ? /* @__PURE__ */ jsx10(Button, { size: "small", onClick: () => update({ destination: "" }), children: "Use source folder" }) : null
      ] }),
      /* @__PURE__ */ jsx10("span", { className: "ck-mono ck-muted", "aria-live": "polite", children: destinationText }),
      resolvedDestination && resolvedDestination !== destinationText ? /* @__PURE__ */ jsx10("span", { className: "ck-mono ck-muted", children: resolvedDestination }) : null,
      /* @__PURE__ */ jsx10("span", { className: "ck-field-hint", children: "Local files and folders without a folder write beside the source. Required for web/YouTube captures and deep research." })
    ] }),
    validationError ? /* @__PURE__ */ jsx10("div", { className: "ck-field-hint", "data-tone": "error", role: "status", children: validationError }) : null,
    /* @__PURE__ */ jsxs10("div", { className: "ck-row ck-row-wrap", children: [
      /* @__PURE__ */ jsx10(
        Button,
        {
          variant: "primary",
          onClick: () => void apply(),
          disabled: saving,
          children: saving ? "Saving…" : "Apply changes"
        }
      ),
      /* @__PURE__ */ jsx10(
        Button,
        {
          variant: "danger",
          onClick: () => void onRemove(entry.id),
          disabled: saving,
          children: "Remove task"
        }
      )
    ] })
  ] });
}

// ../desktop/src/components/TaskList.jsx
import { useMemo as useMemo4, useState as useState7 } from "react";

// ../desktop/src/components/TaskRow.jsx
import { jsx as jsx11, jsxs as jsxs11 } from "react/jsx-runtime";
function TaskRow({
  entry,
  index,
  total,
  selected,
  status,
  runRunning,
  runId,
  onToggle,
  onSelect,
  onMove,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
  onRemove,
  onRetryFailed,
  onRevealPath
}) {
  const title = taskSourceTitle(entry.sources);
  const detail = taskSourceDetail(entry.sources);
  const targetText = formatEntryTargets(entry);
  const destination = destinationLabel(entry);
  const resolvedDestination = resolvedDestinationLabel(entry);
  const destinationTitle = resolvedDestination || destination;
  const firstOutput = (status.outputs || []).find((output) => isRevealablePath(output));
  const canRetry = status.failedCount > 0 && runId && !runRunning;
  return /* @__PURE__ */ jsxs11(
    "article",
    {
      className: "ck-task-row",
      "data-selected": selected ? "true" : "false",
      "data-status": status.status,
      draggable: true,
      onDragStart: (event) => {
        event.dataTransfer.effectAllowed = "move";
        onDragStart(entry.id);
      },
      onDragOver,
      onDrop: (event) => {
        event.preventDefault();
        onDrop(entry.id);
      },
      onDragEnd,
      children: [
        /* @__PURE__ */ jsx11("div", { className: "ck-task-select", children: /* @__PURE__ */ jsx11(
          "input",
          {
            type: "checkbox",
            checked: selected,
            onChange: () => onToggle(entry.id),
            "aria-label": `Select task ${title}`
          }
        ) }),
        /* @__PURE__ */ jsx11("div", { className: "ck-drag-handle", "aria-hidden": "true", title: "Drag to reorder", children: /* @__PURE__ */ jsx11(GripIcon, {}) }),
        /* @__PURE__ */ jsxs11(
          "button",
          {
            type: "button",
            className: "ck-task-main",
            onClick: () => onSelect(entry.id),
            "aria-label": `Edit task ${title}`,
            children: [
              /* @__PURE__ */ jsx11("span", { className: "ck-task-title", children: title }),
              /* @__PURE__ */ jsxs11("span", { className: "ck-task-meta", children: [
                /* @__PURE__ */ jsxs11("span", { children: [
                  operationLabel(entry.operation),
                  " · ",
                  targetText
                ] }),
                /* @__PURE__ */ jsx11("span", { className: "ck-mono", title: destinationTitle, children: destination })
              ] }),
              detail && detail !== title ? /* @__PURE__ */ jsx11("span", { className: "ck-task-detail", children: detail }) : null
            ]
          }
        ),
        /* @__PURE__ */ jsxs11("div", { className: "ck-task-status", children: [
          /* @__PURE__ */ jsx11("span", { className: "ck-badge", "data-status": status.status, children: status.label }),
          status.detail ? /* @__PURE__ */ jsx11("span", { className: "ck-message", "data-tone": status.status === "failed" ? "error" : void 0, children: status.detail }) : null,
          status.status === "running" && status.counts.total ? /* @__PURE__ */ jsx11(
            "progress",
            {
              className: "ck-progress",
              max: status.counts.total,
              value: status.processed,
              "aria-label": `Task progress ${status.processed} of ${status.counts.total}`
            }
          ) : null
        ] }),
        /* @__PURE__ */ jsxs11("div", { className: "ck-task-actions", children: [
          /* @__PURE__ */ jsx11(
            IconButton,
            {
              label: `Move ${title} up`,
              onClick: () => onMove(entry.id, "up"),
              disabled: index === 0,
              children: /* @__PURE__ */ jsx11(ArrowUpIcon, {})
            }
          ),
          /* @__PURE__ */ jsx11(
            IconButton,
            {
              label: `Move ${title} down`,
              onClick: () => onMove(entry.id, "down"),
              disabled: index === total - 1,
              children: /* @__PURE__ */ jsx11(ArrowDownIcon, {})
            }
          ),
          firstOutput ? /* @__PURE__ */ jsx11(
            Button,
            {
              size: "small",
              onClick: () => onRevealPath(firstOutput),
              children: "Show in folder"
            }
          ) : null,
          canRetry ? /* @__PURE__ */ jsx11(
            Button,
            {
              size: "small",
              onClick: () => onRetryFailed(runId),
              children: "Retry failed"
            }
          ) : null,
          /* @__PURE__ */ jsx11(
            Button,
            {
              size: "small",
              variant: "danger",
              onClick: () => onRemove(entry.id),
              children: "Remove"
            }
          )
        ] })
      ]
    }
  );
}

// ../desktop/src/components/TaskList.jsx
import { jsx as jsx12, jsxs as jsxs12 } from "react/jsx-runtime";
function TaskList({
  entries,
  selectedIds,
  activeRun,
  lastRun,
  runRunning,
  runBusy,
  clearOpen,
  clearBusy,
  parallelLlm,
  onParallelLlmChange,
  onToggleSelect,
  onSelectAll,
  onSelectTask,
  onMove,
  onReorder,
  onRemove,
  onRemoveSelected,
  onBulkDestination,
  onClearQueue,
  onRun,
  onCancelRun,
  onRetryFailed,
  onRevealPath,
  onOpenActivity
}) {
  const [dragId, setDragId] = useState7("");
  const latestRun = activeRun || lastRun;
  const allSelected = entries.length > 0 && entries.every((entry) => selectedIds.has(entry.id));
  const selectedEntries = entries.filter((entry) => selectedIds.has(entry.id));
  const selectedCount = selectedEntries.length;
  const progress = runProgress(activeRun);
  const statusInfo = useMemo4(() => {
    const map = /* @__PURE__ */ new Map();
    for (const entry of entries) {
      map.set(entry.id, taskStatusFromRun(entry, latestRun));
    }
    return map;
  }, [entries, latestRun]);
  return /* @__PURE__ */ jsxs12("section", { className: "ck-section ck-task-section", "aria-labelledby": "ck-tasks-title", children: [
    /* @__PURE__ */ jsxs12("div", { className: "ck-section-head", children: [
      /* @__PURE__ */ jsxs12("div", { className: "ck-stack", children: [
        /* @__PURE__ */ jsxs12("h2", { id: "ck-tasks-title", className: "ck-section-title", children: [
          "Tasks (",
          entries.length,
          ")"
        ] }),
        runRunning ? /* @__PURE__ */ jsx12("p", { className: "ck-note", role: "note", children: "A run is in progress. Changes apply to the next run." }) : null
      ] }),
      /* @__PURE__ */ jsxs12("div", { className: "ck-row ck-row-wrap", children: [
        /* @__PURE__ */ jsxs12("label", { className: "ck-check-row", children: [
          /* @__PURE__ */ jsx12(
            "input",
            {
              type: "checkbox",
              checked: allSelected,
              onChange: onSelectAll,
              disabled: !entries.length,
              "aria-label": "Select all tasks"
            }
          ),
          "Select all"
        ] }),
        /* @__PURE__ */ jsxs12(
          "label",
          {
            className: "ck-check-row",
            title: "Run up to 8 model, analysis and research items concurrently. YouTube requests and retrieval connections to the same domain stay globally paced.",
            children: [
              /* @__PURE__ */ jsx12(
                "input",
                {
                  type: "checkbox",
                  checked: Boolean(parallelLlm),
                  onChange: (event) => onParallelLlmChange(event.target.checked),
                  disabled: runBusy,
                  "aria-label": "Parallel LLM processing for batch runs"
                }
              ),
              "Parallel LLM processing"
            ]
          }
        ),
        runRunning ? /* @__PURE__ */ jsx12(
          Button,
          {
            variant: "danger",
            onClick: onCancelRun,
            disabled: runBusy,
            children: "Cancel current run"
          }
        ) : null,
        /* @__PURE__ */ jsx12(
          Button,
          {
            onClick: onClearQueue,
            disabled: !entries.length || runBusy || clearBusy || clearOpen,
            children: clearBusy ? "Clearing…" : "Clear queue"
          }
        ),
        runRunning ? null : /* @__PURE__ */ jsx12(
          Button,
          {
            variant: "primary",
            onClick: onRun,
            disabled: !selectedCount || runBusy,
            title: selectedCount ? void 0 : "Select at least one task to run",
            children: runBusy ? "Starting…" : selectedCount ? `Run ${selectedCount} task${selectedCount === 1 ? "" : "s"}` : "Run tasks"
          }
        )
      ] })
    ] }),
    runRunning ? /* @__PURE__ */ jsxs12("div", { className: "ck-run-strip", "aria-live": "polite", children: [
      /* @__PURE__ */ jsxs12("div", { className: "ck-row ck-row-between ck-row-wrap", children: [
        /* @__PURE__ */ jsxs12("span", { children: [
          "Working · ",
          progress.summary,
          progress.current ? ` · ${progress.current.source_display || progress.current.operation}${progress.running > 1 ? ` (+${progress.running - 1} active)` : ""}` : ""
        ] }),
        /* @__PURE__ */ jsxs12("div", { className: "ck-row ck-row-wrap", children: [
          /* @__PURE__ */ jsx12(Button, { size: "small", onClick: onOpenActivity, children: "Open activity" }),
          /* @__PURE__ */ jsx12(
            Button,
            {
              size: "small",
              variant: "danger",
              onClick: onCancelRun,
              disabled: runBusy,
              children: "Cancel"
            }
          )
        ] })
      ] }),
      /* @__PURE__ */ jsx12(
        "progress",
        {
          className: "ck-progress",
          max: Math.max(1, progress.total),
          value: progress.processed,
          "aria-label": `Run progress ${progress.processed} of ${progress.total}`
        }
      )
    ] }) : null,
    entries.length === 0 ? /* @__PURE__ */ jsx12(EmptyState, { className: "ck-empty-state", title: "Nothing to process yet", children: /* @__PURE__ */ jsx12("p", { className: "ck-muted", children: "Use the Add to tasks toolbar above to add files, a folder, a web page, or YouTube." }) }) : /* @__PURE__ */ jsx12("div", { className: "ck-task-list", role: "list", "aria-label": "Tasks", children: entries.map((entry, index) => /* @__PURE__ */ jsx12(
      TaskRow,
      {
        entry,
        index,
        total: entries.length,
        selected: selectedIds.has(entry.id),
        status: statusInfo.get(entry.id) || taskStatusFromRun(entry, null),
        runRunning,
        runId: latestRun?.id || "",
        onToggle: onToggleSelect,
        onSelect: onSelectTask,
        onMove,
        onDragStart: setDragId,
        onDragOver: (event) => event.preventDefault(),
        onDrop: (targetId) => {
          if (dragId && dragId !== targetId) onReorder(dragId, targetId);
          setDragId("");
        },
        onDragEnd: () => setDragId(""),
        onRemove,
        onRetryFailed,
        onRevealPath
      },
      entry.id
    )) }),
    selectedEntries.length > 1 ? /* @__PURE__ */ jsxs12("div", { className: "ck-bulk-bar", role: "region", "aria-label": "Selected task actions", children: [
      /* @__PURE__ */ jsxs12("span", { children: [
        selectedEntries.length,
        " selected"
      ] }),
      /* @__PURE__ */ jsx12(Button, { size: "small", onClick: onBulkDestination, children: "Set output folder…" }),
      /* @__PURE__ */ jsx12(
        Button,
        {
          size: "small",
          variant: "danger",
          onClick: onRemoveSelected,
          children: "Remove"
        }
      )
    ] }) : null
  ] });
}

// ../desktop/src/components/TextToolsView.jsx
import { useEffect as useEffect8, useRef as useRef5, useState as useState8 } from "react";
import { jsx as jsx13, jsxs as jsxs13 } from "react/jsx-runtime";
var ACTIONS = {
  translate: {
    label: "English ⇄ German",
    busy: "Translating…",
    done: "Translation finished in place. Nothing was saved."
  },
  properly: {
    label: "Properly",
    busy: "Proofreading…",
    done: "Proofreading finished in place. Nothing was saved."
  }
};
function textOperationError(err, fallback) {
  if (err && err.status === 404) {
    return "The Text tools backend is not loaded. Restart Hermes and try again.";
  }
  return errorMessage(err) || fallback;
}
function unchangedError(reason) {
  const text = String(reason || "The operation failed.");
  return text.endsWith(".") ? `${text} Your text was not changed.` : `${text}. Your text was not changed.`;
}
function TextToolsView({ ctx, api, onStatusChange }) {
  const [text, setText] = useState8("");
  const [error, setError] = useState8("");
  const [status, setStatus] = useState8("");
  const [job, setJob] = useState8(null);
  const [startingAction, setStartingAction] = useState8("");
  const [cancelling, setCancelling] = useState8(false);
  const pollBusyRef = useRef5(false);
  const activeJob = job && ["queued", "running"].includes(job.status) ? job : null;
  const busy = Boolean(startingAction || activeJob);
  const activeAction = startingAction || activeJob?.action || "";
  const busyLabel = ACTIONS[activeAction]?.busy || "Working…";
  useEffect8(() => {
    if (!onStatusChange) return void 0;
    onStatusChange({ active: busy, label: busy ? busyLabel : "" });
    return void 0;
  }, [busy, busyLabel, onStatusChange]);
  useEffect8(() => {
    if (!onStatusChange) return void 0;
    return () => onStatusChange({ active: false, label: "" });
  }, [onStatusChange]);
  useEffect8(() => {
    if (!activeJob) return void 0;
    const jobId = activeJob.id;
    let stopped = false;
    const tick = async () => {
      if (stopped || pollBusyRef.current) return;
      pollBusyRef.current = true;
      try {
        const next = await api.getTextTransform(jobId);
        if (stopped || !next) return;
        if (next.status === "completed") {
          const result = typeof next.result === "string" ? next.result : "";
          setText(result);
          setError("");
          setStatus(ACTIONS[next.action]?.done || "Finished in place. Nothing was saved.");
          setJob(null);
        } else if (next.status === "cancelled") {
          setError("");
          setStatus("Cancelled. Your text was not changed.");
          setJob(null);
        } else if (next.status === "error") {
          setError(unchangedError(next.error || "The operation failed."));
          setStatus("");
          setJob(null);
        } else {
          setJob(next);
        }
      } catch (err) {
        if (!stopped) {
          setError(unchangedError(textOperationError(err, "Could not check the text operation.")));
          if (err && err.status === 404) setJob(null);
        }
      } finally {
        pollBusyRef.current = false;
      }
    };
    const dispose = ctx.setInterval(() => {
      void tick();
    }, 600);
    return () => {
      stopped = true;
      if (typeof dispose === "function") dispose();
    };
  }, [ctx, api, activeJob?.id, activeJob?.status]);
  async function startOperation(action) {
    if (busy) return;
    setError("");
    setStatus("");
    if (!text.trim()) {
      setError("Enter some text before using Text tools.");
      return;
    }
    setStartingAction(action);
    try {
      const created = await api.startTextTransform(text, action);
      setJob(created);
    } catch (err) {
      setError(unchangedError(textOperationError(err, "Could not start the text operation.")));
    } finally {
      setStartingAction("");
    }
  }
  async function cancelOperation() {
    if (!activeJob || cancelling) return;
    setCancelling(true);
    setError("");
    try {
      const next = await api.cancelTextTransform(activeJob.id);
      if (next?.status === "cancelled") {
        setStatus("Cancelled. Your text was not changed.");
        setJob(null);
      } else {
        setStatus("Cancelling…");
        if (next) setJob(next);
      }
    } catch (err) {
      setError(textOperationError(err, "Could not cancel the text operation."));
    } finally {
      setCancelling(false);
    }
  }
  return /* @__PURE__ */ jsxs13("section", { className: "ck-section ck-text-tools", "aria-labelledby": "ck-text-tools-title", children: [
    /* @__PURE__ */ jsxs13("div", { className: "ck-stack", children: [
      /* @__PURE__ */ jsx13("h2", { id: "ck-text-tools-title", className: "ck-section-title", children: "Text tools" }),
      /* @__PURE__ */ jsx13("p", { className: "ck-muted", children: "Paste or type text, transform it, and replace it in place. Nothing is saved, no task is created, and no file is written." })
    ] }),
    error ? /* @__PURE__ */ jsxs13(Alert, { kind: "error", children: [
      /* @__PURE__ */ jsx13("strong", { children: "Text tools error" }),
      /* @__PURE__ */ jsx13("span", { children: error })
    ] }) : null,
    /* @__PURE__ */ jsx13(
      Field,
      {
        htmlFor: "ck-text-tools-input",
        label: "Text",
        hint: "The current box content stays in memory while this tab is open; reloading or restarting clears it.",
        hintId: "ck-text-tools-hint",
        action: /* @__PURE__ */ jsx13(
          CopyButton,
          {
            value: text,
            label: "Copy all text",
            copiedLabel: "Copied",
            onError: () => setError("Could not copy the text to the clipboard.")
          }
        ),
        children: /* @__PURE__ */ jsx13(
          "textarea",
          {
            id: "ck-text-tools-input",
            className: "ck-input ck-textarea-code",
            value: text,
            onChange: (event) => setText(event.target.value),
            disabled: busy,
            "aria-describedby": "ck-text-tools-hint",
            spellCheck: true
          }
        )
      }
    ),
    /* @__PURE__ */ jsx13("div", { className: "ck-row ck-row-wrap", children: Object.entries(ACTIONS).map(([id, item]) => /* @__PURE__ */ jsx13(
      Button,
      {
        onClick: () => void startOperation(id),
        disabled: busy,
        children: item.label
      },
      id
    )) }),
    busy ? /* @__PURE__ */ jsxs13("div", { className: "ck-row ck-row-wrap", children: [
      /* @__PURE__ */ jsx13("span", { className: "ck-badge", "data-status": "running", children: busyLabel }),
      /* @__PURE__ */ jsx13(StatusLine, { children: status || "Working in memory. Nothing is saved." }),
      /* @__PURE__ */ jsx13(
        Button,
        {
          variant: "danger",
          onClick: () => void cancelOperation(),
          disabled: !activeJob || cancelling,
          children: cancelling ? "Cancelling…" : "Cancel"
        }
      )
    ] }) : /* @__PURE__ */ jsx13(StatusLine, { children: status })
  ] });
}

// ../desktop/src/Workbench.jsx
import { Fragment as Fragment4, jsx as jsx14, jsxs as jsxs14 } from "react/jsx-runtime";
var VIEW_TABS = ["workbench", "text"];
function Workbench({ ctx }) {
  const viewport = useValue(host.state.viewport);
  const api = useMemo5(() => createApi(ctx), [ctx]);
  const [boot, setBoot] = useState9(null);
  const [logs, setLogs] = useState9([]);
  const [connError, setConnError] = useState9("");
  const [actionError, setActionError] = useState9("");
  const [actionStatus, setActionStatus] = useState9("");
  const [settingsOpen, setSettingsOpen] = useState9(false);
  const [runBusy, setRunBusy] = useState9(false);
  const [clearBusy, setClearBusy] = useState9(false);
  const [clearPrompt, setClearPrompt] = useState9(null);
  const [textWork, setTextWork] = useState9({ active: false, label: "" });
  const [resetArmed, setResetArmed] = useState9(false);
  const [selectedIds, setSelectedIds] = useState9(() => /* @__PURE__ */ new Set());
  const [activeDialog, setActiveDialog] = useState9("");
  const [activityOpen, setActivityOpen] = useState9(false);
  const [view, setView] = useState9("workbench");
  const rootRef = useRef6(null);
  const aliveRef = useRef6(false);
  const pollBusyRef = useRef6(false);
  const logsBusyRef = useRef6(false);
  const logCursorRef = useRef6(0);
  const logLinesRef = useRef6([]);
  const lastLogSeqRef = useRef6(-1);
  const handleTextWorkChange = useCallback3((next) => {
    const active = Boolean(next?.active);
    const label = active ? String(next?.label || "Text tools") : "";
    setTextWork((prev) => prev.active === active && prev.label === label ? prev : { active, label });
  }, []);
  const fetchLogs = useCallback3(async () => {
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
  const refreshBootstrap = useCallback3(async () => {
    if (pollBusyRef.current) return;
    pollBusyRef.current = true;
    try {
      const data = await api.bootstrap();
      if (!aliveRef.current) return;
      setBoot(data);
      setConnError("");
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
  }, [api, fetchLogs]);
  useEffect9(() => {
    aliveRef.current = true;
    void refreshBootstrap();
    return () => {
      aliveRef.current = false;
    };
  }, [refreshBootstrap]);
  useEffect9(() => {
    const handler = () => {
      void refreshBootstrap();
    };
    if (typeof ctx.onEvent === "function") {
      return ctx.onEvent("plugin.condensekit.batch.changed", handler);
    }
    if (host && typeof host.onEvent === "function") {
      return host.onEvent("plugin.condensekit.batch.changed", handler);
    }
    return void 0;
  }, [ctx, refreshBootstrap]);
  const activeRun = boot?.active_run || null;
  const lastRun = boot?.last_run || null;
  const latestRun = activeRun || lastRun;
  const runRunning = Boolean(activeRun && activeRun.status === "running");
  const fastPolling = runRunning || textWork.active;
  const pollMs = fastPolling ? 1500 : 4e3;
  useEffect9(() => {
    const dispose = ctx.setInterval(() => {
      void refreshBootstrap();
    }, pollMs);
    return () => {
      if (typeof dispose === "function") dispose();
    };
  }, [ctx, pollMs, refreshBootstrap]);
  const entries = useMemo5(() => boot?.batch?.entries || [], [boot?.batch?.entries]);
  useEffect9(() => {
    const ids = new Set(entries.map((entry) => entry.id));
    setSelectedIds((prev) => {
      const next = new Set([...prev].filter((id) => ids.has(id)));
      return next.size === prev.size ? prev : next;
    });
    if (!entries.length) setClearPrompt(null);
  }, [entries]);
  const persistSetting = useCallback3(
    (patch) => {
      void api.saveSettings(patch).then((saved) => {
        if (!saved || typeof saved !== "object") return;
        setBoot((prev) => prev ? { ...prev, settings: saved } : prev);
      }).catch(() => {
      });
    },
    [api]
  );
  async function requestFolder() {
    setActionError("");
    let result;
    try {
      result = await ctx.files.requestFolder();
    } catch (err) {
      const message = errorMessage(err) || "Could not choose folder";
      setActionError(message);
      throw new Error(message);
    }
    if (!result || !result.ok) {
      const message = result?.message || result?.error || "Could not choose folder";
      setActionError(message);
      throw new Error(message);
    }
    if (!result.folder) return null;
    persistSetting({ last_folder: result.folder.path });
    return result.folder;
  }
  function updateBatch(batch) {
    if (!batch) return;
    setBoot((prev) => prev ? { ...prev, batch } : prev);
  }
  function selectAll() {
    setSelectedIds((prev) => {
      const allSelected = entries.length > 0 && entries.every((entry) => prev.has(entry.id));
      return allSelected ? /* @__PURE__ */ new Set() : new Set(entries.map((entry) => entry.id));
    });
  }
  function toggleSelect(id) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  function selectTask(id) {
    setSelectedIds(/* @__PURE__ */ new Set([id]));
  }
  async function addTask(entry, { select = true } = {}) {
    setActionError("");
    setActionStatus("");
    const result = await api.addEntry(entry);
    if (result?.batch) updateBatch(result.batch);
    const added = result?.added?.[0];
    if (select && added) setSelectedIds(/* @__PURE__ */ new Set([added.id]));
    return added;
  }
  async function addTaskFromDialog(entry) {
    await addTask(entry);
    setView("workbench");
    setActionStatus(`Added task with ${entry.sources.length} source${entry.sources.length === 1 ? "" : "s"}.`);
  }
  async function applyEntryPatch(entryId, patch) {
    const result = await api.updateEntry(entryId, patch);
    if (result?.batch) updateBatch(result.batch);
    setActionStatus("Task changes saved.");
    return result?.entry || null;
  }
  async function removeEntry(entryId) {
    setActionError("");
    try {
      const result = await api.deleteEntry(entryId);
      if (result?.batch) updateBatch(result.batch);
      setSelectedIds((prev) => {
        if (!prev.has(entryId)) return prev;
        const next = new Set(prev);
        next.delete(entryId);
        return next;
      });
      setActionStatus("Task removed.");
    } catch (err) {
      setActionError(errorMessage(err));
    }
  }
  async function removeSelected() {
    const ids = [...selectedIds];
    if (!ids.length) return;
    setActionError("");
    try {
      let lastBatch = null;
      for (const id of ids) {
        const result = await api.deleteEntry(id);
        if (result?.batch) lastBatch = result.batch;
      }
      if (lastBatch) updateBatch(lastBatch);
      setSelectedIds(/* @__PURE__ */ new Set());
      setActionStatus(`${ids.length} task${ids.length === 1 ? "" : "s"} removed.`);
    } catch (err) {
      setActionError(errorMessage(err));
      void refreshBootstrap();
    }
  }
  async function moveEntry(entryId, direction) {
    const index = entries.findIndex((entry) => entry.id === entryId);
    const target = direction === "up" ? index - 1 : index + 1;
    if (index < 0 || target < 0 || target >= entries.length) return;
    const ids = entries.map((entry) => entry.id);
    const [moving] = ids.splice(index, 1);
    ids.splice(target, 0, moving);
    await reorderIds(ids);
  }
  async function reorderIds(ids) {
    setActionError("");
    try {
      const result = await api.reorderBatch(ids);
      if (result?.batch) updateBatch(result.batch);
    } catch (err) {
      setActionError(errorMessage(err));
    }
  }
  async function reorderByDrop(sourceId, targetId) {
    const ids = entries.map((entry) => entry.id);
    const sourceIndex = ids.indexOf(sourceId);
    const targetIndex = ids.indexOf(targetId);
    if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) return;
    const [moving] = ids.splice(sourceIndex, 1);
    ids.splice(targetIndex, 0, moving);
    await reorderIds(ids);
  }
  async function applyBulkOperation(patches) {
    setActionError("");
    try {
      let lastBatch = null;
      for (const item of patches) {
        const result = await api.updateEntry(item.id, item.patch);
        if (result?.batch) lastBatch = result.batch;
      }
      if (lastBatch) updateBatch(lastBatch);
      setActionStatus(`Updated ${patches.length} task${patches.length === 1 ? "" : "s"}.`);
    } catch (err) {
      setActionError(errorMessage(err));
      throw err;
    }
  }
  async function bulkSetDestination(destinationPath) {
    setActionError("");
    try {
      const selected = entries.filter((item) => selectedIds.has(item.id));
      const patches = buildBulkDestinationPatches(selected, destinationPath);
      let lastBatch = null;
      for (const item of patches) {
        const result = await api.updateEntry(item.id, item.patch);
        if (result?.batch) lastBatch = result.batch;
      }
      if (lastBatch) updateBatch(lastBatch);
      setActionStatus(`Output folder set for ${patches.length} task${patches.length === 1 ? "" : "s"}.`);
    } catch (err) {
      setActionError(errorMessage(err));
      throw err;
    }
  }
  async function bulkSetDestinationPrompt() {
    try {
      const folder = await requestFolder();
      if (!folder) return;
      await bulkSetDestination(folder.path);
    } catch {
    }
  }
  async function changeParallelLlm(checked) {
    const value = Boolean(checked);
    setActionError("");
    setBoot(
      (prev) => prev && prev.settings ? { ...prev, settings: { ...prev.settings, parallel_llm: value } } : prev
    );
    try {
      const saved = await api.saveSettings({ parallel_llm: value });
      if (saved && typeof saved === "object") {
        setBoot((prev) => prev ? { ...prev, settings: saved } : prev);
      }
    } catch (err) {
      setBoot(
        (prev) => prev && prev.settings ? { ...prev, settings: { ...prev.settings, parallel_llm: !value } } : prev
      );
      setActionError(errorMessage(err));
    }
  }
  async function performClearQueue() {
    if (clearBusy) return;
    setClearBusy(true);
    setActionError("");
    setActionStatus("");
    try {
      const result = await api.clearBatch();
      if (result?.batch) updateBatch(result.batch);
      setSelectedIds(/* @__PURE__ */ new Set());
      setActionStatus("Queue cleared.");
    } catch (err) {
      setActionError(errorMessage(err));
      void refreshBootstrap();
    } finally {
      setClearBusy(false);
      setClearPrompt(null);
    }
  }
  function requestClearQueue() {
    if (!entries.length || clearBusy) return;
    const summary = queueClearConfirmation(entries, latestRun);
    setActionError("");
    if (summary.needsConfirmation) {
      setClearPrompt(summary);
      return;
    }
    void performClearQueue();
  }
  async function runBatch() {
    const ids = [...selectedIds];
    if (runBusy || !ids.length) return;
    setRunBusy(true);
    setActionError("");
    setActionStatus("");
    try {
      const result = await api.runBatch({
        parallel_llm: Boolean(boot?.settings?.parallel_llm),
        entry_ids: ids
      });
      if (result?.run) setBoot((prev) => prev ? { ...prev, active_run: result.run } : prev);
      setActionStatus("Run started.");
      void refreshBootstrap();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setRunBusy(false);
    }
  }
  async function cancelRun(runId) {
    const id = runId || boot?.active_run?.id;
    if (!id || runBusy) return;
    setRunBusy(true);
    setActionError("");
    try {
      const result = await api.cancelRun(id);
      if (result?.run) setBoot((prev) => prev ? { ...prev, active_run: result.run } : prev);
      setActionStatus("Cancellation requested.");
      void refreshBootstrap();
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
      if (retried?.batch) updateBatch(retried.batch);
      const result = await api.runBatch({ parallel_llm: Boolean(boot?.settings?.parallel_llm) });
      if (result?.run) setBoot((prev) => prev ? { ...prev, active_run: result.run } : prev);
      setActionStatus("Failed items re-queued and run started.");
      void refreshBootstrap();
    } catch (err) {
      setActionError(errorMessage(err));
      void refreshBootstrap();
    } finally {
      setRunBusy(false);
    }
  }
  async function revealPath(path) {
    try {
      const ok = await ctx.os.revealPath(path);
      if (!ok) setActionError(`Could not show ${path} in folder.`);
    } catch (err) {
      setActionError(errorMessage(err));
    }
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
      void refreshBootstrap();
    } catch (err) {
      setActionError(errorMessage(err));
    }
  }
  function handleViewTabKey(event, current) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const next = nextTabId(current, VIEW_TABS, event.key);
    setView(next);
    const el = document.getElementById(`ck-view-tab-${next}`);
    if (el) el.focus();
  }
  const settings = boot?.settings || null;
  const providers = settings?.providers || {};
  const activeProviderId = settings?.active_provider || "openrouter";
  const activeProfile = providers[activeProviderId] || {};
  const activeLabel = activeProfile.label || activeProviderId;
  const hostModel = settings?.host_model || null;
  const hostModelAvailable = Boolean(hostModel?.available);
  const keyReady = Boolean(activeProfile.api_key_present || hostModelAvailable);
  const progress = runProgress(activeRun);
  const badge = activityBadgeLabel(activeRun, lastRun, textWork.active ? [{ status: "running" }] : []);
  let stateText = "Connecting…";
  let stateTone = "warn";
  if (connError) {
    stateText = "Connection error";
    stateTone = "error";
  } else if (!boot) {
    stateText = "Connecting…";
  } else if (boot.config_error || settings?.config_error) {
    stateText = "Configuration error";
    stateTone = "error";
  } else if (runRunning) {
    stateText = `Working · ${progress.processed} of ${progress.total}`;
    stateTone = "accent";
  } else if (textWork.active) {
    stateText = `Working · ${textWork.label || "Text tools"}`;
    stateTone = "accent";
  } else if (!keyReady) {
    stateText = "Provider key missing";
    stateTone = "warn";
  } else {
    stateText = "Ready";
    stateTone = "ok";
  }
  const selectedEntries = entries.filter((entry) => selectedIds.has(entry.id));
  const singleEntry = selectedEntries.length === 1 ? selectedEntries[0] : null;
  const inspectorKey = selectedEntries.map((entry) => entry.id).join("|") || "empty";
  const narrow = Boolean(viewport && (viewport.narrow || typeof viewport.width === "number" && viewport.width < 760));
  return /* @__PURE__ */ jsxs14("div", { ref: rootRef, className: "ck-root", "data-narrow": narrow ? "true" : "false", children: [
    /* @__PURE__ */ jsxs14("header", { className: "ck-header", children: [
      /* @__PURE__ */ jsxs14("div", { className: "ck-title-wrap", children: [
        /* @__PURE__ */ jsxs14("div", { className: "ck-title-row", children: [
          /* @__PURE__ */ jsx14("h1", { className: "ck-title", children: "Condense" }),
          /* @__PURE__ */ jsx14("span", { className: "ck-chip", "data-tone": stateTone, children: stateText })
        ] }),
        /* @__PURE__ */ jsxs14("div", { className: "ck-view-tabs", role: "tablist", "aria-label": "Condense views", children: [
          /* @__PURE__ */ jsx14(
            "button",
            {
              id: "ck-view-tab-workbench",
              type: "button",
              role: "tab",
              "aria-selected": view === "workbench" ? "true" : "false",
              "aria-controls": "ck-view-panel-workbench",
              tabIndex: view === "workbench" ? 0 : -1,
              className: "ck-tab",
              "data-active": view === "workbench" ? "true" : "false",
              onClick: () => setView("workbench"),
              onKeyDown: (event) => handleViewTabKey(event, "workbench"),
              children: "Workbench"
            }
          ),
          /* @__PURE__ */ jsx14(
            "button",
            {
              id: "ck-view-tab-text",
              type: "button",
              role: "tab",
              "aria-selected": view === "text" ? "true" : "false",
              "aria-controls": "ck-view-panel-text",
              tabIndex: view === "text" ? 0 : -1,
              className: "ck-tab",
              "data-active": view === "text" ? "true" : "false",
              onClick: () => setView("text"),
              onKeyDown: (event) => handleViewTabKey(event, "text"),
              children: "Text tools"
            }
          )
        ] })
      ] }),
      /* @__PURE__ */ jsxs14("div", { className: "ck-toolbar", children: [
        /* @__PURE__ */ jsxs14(
          Button,
          {
            onClick: () => setActivityOpen(true),
            "aria-label": badge ? `Open activity, ${badge}` : "Open activity",
            children: [
              "Activity",
              badge ? /* @__PURE__ */ jsx14("span", { className: "ck-badge", children: badge }) : null
            ]
          }
        ),
        /* @__PURE__ */ jsx14(Button, { onClick: () => setSettingsOpen(true), disabled: !settings, children: "Settings" })
      ] })
    ] }),
    /* @__PURE__ */ jsx14(StatusLine, { children: actionStatus }),
    connError ? /* @__PURE__ */ jsxs14(Alert, { kind: "error", children: [
      "Connection error: ",
      connError
    ] }) : null,
    actionError ? /* @__PURE__ */ jsx14(Alert, { kind: "error", children: actionError }) : null,
    boot?.config_error || settings?.config_error ? /* @__PURE__ */ jsxs14(Alert, { kind: "error", children: [
      /* @__PURE__ */ jsx14("strong", { children: "Configuration could not be read." }),
      " ",
      boot?.config_error || settings?.config_error,
      " The stored configuration has not been overwritten.",
      !resetArmed ? /* @__PURE__ */ jsx14(Button, { size: "small", onClick: () => setResetArmed(true), children: "Reset to defaults…" }) : /* @__PURE__ */ jsxs14(Fragment4, { children: [
        " ",
        "Reset discards the unreadable configuration and all stored keys.",
        " ",
        /* @__PURE__ */ jsxs14("div", { className: "ck-row ck-row-wrap", children: [
          /* @__PURE__ */ jsx14(Button, { variant: "danger", size: "small", onClick: () => void resetCorruptConfiguration(), children: "Confirm reset" }),
          /* @__PURE__ */ jsx14(Button, { size: "small", onClick: () => setResetArmed(false), children: "Cancel" })
        ] })
      ] })
    ] }) : boot && !keyReady ? /* @__PURE__ */ jsxs14(Alert, { kind: "warn", children: [
      "No API key is stored for ",
      activeLabel,
      " and no Hermes model provider is available.",
      " ",
      /* @__PURE__ */ jsx14(Button, { size: "small", onClick: () => setSettingsOpen(true), children: "Open settings" })
    ] }) : null,
    !boot ? /* @__PURE__ */ jsx14(EmptyState, { children: connError ? "Could not load the CondenseKit backend." : "Loading CondenseKit…" }) : /* @__PURE__ */ jsxs14(Fragment4, { children: [
      /* @__PURE__ */ jsxs14(
        "div",
        {
          id: "ck-view-panel-workbench",
          className: `ck-view-panel${view === "workbench" ? "" : " ck-hidden"}`,
          role: "tabpanel",
          "aria-labelledby": "ck-view-tab-workbench",
          hidden: view !== "workbench",
          children: [
            /* @__PURE__ */ jsxs14("div", { className: "ck-add-toolbar", role: "toolbar", "aria-label": "Add to tasks", children: [
              /* @__PURE__ */ jsx14(Button, { onClick: () => setActiveDialog("files"), children: "Add files…" }),
              /* @__PURE__ */ jsx14(Button, { onClick: () => setActiveDialog("folder"), children: "Add folder…" }),
              /* @__PURE__ */ jsx14(Button, { onClick: () => setActiveDialog("web"), children: "Add web page…" }),
              /* @__PURE__ */ jsx14(Button, { onClick: () => setActiveDialog("youtube"), children: "Add YouTube…" })
            ] }),
            /* @__PURE__ */ jsxs14("div", { className: "ck-workbench-grid", children: [
              /* @__PURE__ */ jsx14(
                TaskList,
                {
                  entries,
                  selectedIds,
                  activeRun,
                  lastRun,
                  runRunning,
                  runBusy,
                  clearOpen: Boolean(clearPrompt),
                  clearBusy,
                  parallelLlm: Boolean(settings?.parallel_llm),
                  onParallelLlmChange: (checked) => void changeParallelLlm(checked),
                  onToggleSelect: toggleSelect,
                  onSelectAll: selectAll,
                  onSelectTask: selectTask,
                  onMove: (id, direction) => void moveEntry(id, direction),
                  onReorder: (sourceId, targetId) => void reorderByDrop(sourceId, targetId),
                  onRemove: (id) => void removeEntry(id),
                  onRemoveSelected: () => void removeSelected(),
                  onBulkDestination: () => void bulkSetDestinationPrompt(),
                  onClearQueue: requestClearQueue,
                  onRun: () => void runBatch(),
                  onCancelRun: () => void cancelRun(),
                  onRetryFailed: (id) => void retryFailed(id),
                  onRevealPath: (path) => void revealPath(path),
                  onOpenActivity: () => setActivityOpen(true)
                }
              ),
              /* @__PURE__ */ jsx14(
                TaskInspector,
                {
                  selectedEntries,
                  entry: singleEntry,
                  onApply: applyEntryPatch,
                  onRemove: (id) => void removeEntry(id),
                  onRemoveSelected: () => void removeSelected(),
                  onBulkOperation: applyBulkOperation,
                  onBulkDestination: bulkSetDestination,
                  onPickFolder: requestFolder
                },
                inspectorKey
              )
            ] })
          ]
        }
      ),
      /* @__PURE__ */ jsx14(
        "div",
        {
          id: "ck-view-panel-text",
          className: `ck-view-panel${view === "text" ? "" : " ck-hidden"}`,
          role: "tabpanel",
          "aria-labelledby": "ck-view-tab-text",
          hidden: view !== "text",
          children: /* @__PURE__ */ jsx14(TextToolsView, { ctx, api, onStatusChange: handleTextWorkChange })
        }
      )
    ] }),
    activeDialog === "files" || activeDialog === "folder" ? /* @__PURE__ */ jsx14(
      SourcePickerDialog,
      {
        mode: activeDialog,
        ctx,
        extensions: boot?.extensions,
        lastFolder: settings?.last_folder || "",
        onClose: () => setActiveDialog(""),
        onAddTask: addTaskFromDialog,
        onRememberFolder: (folder) => persistSetting({ last_folder: folder.path })
      },
      `picker-${activeDialog}`
    ) : null,
    activeDialog === "web" || activeDialog === "youtube" ? /* @__PURE__ */ jsx14(
      WebSourceDialog,
      {
        kind: activeDialog,
        settings,
        onClose: () => setActiveDialog(""),
        onAddTask: addTaskFromDialog,
        onPickFolder: requestFolder,
        onPersistSetting: persistSetting
      },
      `web-${activeDialog}`
    ) : null,
    settingsOpen && settings ? /* @__PURE__ */ jsx14(
      SettingsPanel,
      {
        dialog: true,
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
    ) : null,
    clearPrompt ? /* @__PURE__ */ jsx14(
      ClearQueueDialog,
      {
        summary: clearPrompt,
        taskCount: entries.length,
        busy: clearBusy,
        onConfirm: () => void performClearQueue(),
        onClose: () => {
          if (!clearBusy) setClearPrompt(null);
        }
      }
    ) : null,
    /* @__PURE__ */ jsx14(
      ActivityDrawer,
      {
        open: activityOpen,
        onClose: () => setActivityOpen(false),
        api,
        activeRun,
        lastRun,
        recentRuns: boot?.recent_runs || [],
        entries,
        logs,
        onClearLogs: clearLogs,
        onCancelRun: (id) => void cancelRun(id),
        onRetryFailed: (id) => void retryFailed(id),
        onRevealPath: (path) => void revealPath(path),
        runBusy
      }
    ),
    /* @__PURE__ */ jsx14(SelectionHighlight, { rootRef })
  ] });
}

// ../desktop/src/styles.js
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
.ck-root :focus-visible,.ck-modal-backdrop :focus-visible{outline:2px solid var(--ck-accent);outline-offset:2px}
.ck-root ::selection{background:var(--ck-accent) !important;color:var(--ck-bg) !important}
.ck-header{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;flex-wrap:wrap}
.ck-title-wrap{display:flex;flex-direction:column;gap:7px;min-width:0}
.ck-title-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.ck-title{margin:0;font-size:19px;line-height:1.2;font-weight:650;letter-spacing:-0.01em}
.ck-toolbar{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.ck-view-tabs,.ck-tabs{display:inline-flex;align-items:center;gap:2px;padding:2px;border:1px solid var(--ck-border);
  border-radius:7px;background:var(--ck-panel);align-self:flex-start}
.ck-tab{border:1px solid transparent;border-radius:5px;background:none;color:var(--ck-text-2);padding:4px 10px;font:inherit;
  font-size:12px;font-weight:500;cursor:pointer}
.ck-tab:hover{background:var(--ck-hover);color:var(--ck-text)}
.ck-tab[data-active="true"]{background:var(--ck-panel-2);color:var(--ck-text);border-color:var(--ck-border)}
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
.ck-btn[data-size="small"]{min-height:24px;padding:2px 7px;font-size:11px}
.ck-icon-btn{display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;padding:0;
  border:1px solid var(--ck-border);border-radius:5px;background:var(--ck-panel-2);color:var(--ck-text);cursor:pointer;font:inherit}
.ck-icon-btn:hover:not(:disabled){background:var(--ck-hover)}
.ck-icon-btn:disabled{opacity:.48;cursor:not-allowed}
.ck-add-toolbar{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:8px;border:1px solid var(--ck-border);
  border-radius:9px;background:var(--ck-panel)}
.ck-section{display:flex;flex-direction:column;gap:10px;min-width:0;
  border:1px solid var(--ck-border);background:var(--ck-panel);border-radius:10px;padding:12px}
.ck-section-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.ck-section-title{margin:0;font-size:14px;line-height:1.25;font-weight:600}
.ck-subhead{margin:0;font-size:12px;font-weight:600;color:var(--ck-text-2)}
.ck-muted{color:var(--ck-text-3);font-size:12px;margin:0}
.ck-note{margin:0;font-size:12px;color:var(--ck-warning)}
.ck-small{font-size:11px}
.ck-mono{font-family:var(--ck-mono);font-size:11px;overflow-wrap:anywhere}
.ck-alert{display:flex;flex-direction:column;gap:6px;padding:8px 10px;border-radius:8px;
  border:1px solid var(--ck-border);background:var(--ck-panel-2);color:var(--ck-text);font-size:12px}
.ck-alert[data-kind="error"]{border-color:var(--ck-danger);color:var(--ck-danger)}
.ck-alert[data-kind="warn"]{border-color:var(--ck-warning);color:var(--ck-warning)}
.ck-alert[data-kind="ok"]{border-color:var(--ck-success);color:var(--ck-success)}
.ck-alert p{margin:0}
.ck-row-end{justify-content:flex-end}
.ck-status-line{font-size:12px;color:var(--ck-text-2)}
.ck-view-panel{display:flex;flex-direction:column;gap:12px;min-width:0}
.ck-workbench-grid{display:grid;grid-template-columns:minmax(0,1.55fr) minmax(300px,.9fr);gap:12px;align-items:start}
.ck-stack{display:flex;flex-direction:column;gap:9px;min-width:0}
.ck-subcard{display:flex;flex-direction:column;gap:8px;border:1px solid var(--ck-border);
  background:var(--ck-panel-2);border-radius:8px;padding:9px}
.ck-row{display:flex;align-items:center;gap:7px;min-width:0}
.ck-row-wrap{flex-wrap:wrap}
.ck-row-between{justify-content:space-between}
.ck-spacer{flex:1 1 auto;min-width:0}
.ck-field{display:flex;flex-direction:column;gap:4px;min-width:0}
.ck-field-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.ck-copy-control{display:inline-flex;align-items:center;gap:6px}
.ck-copy-status{font-size:11px;color:var(--ck-success)}
.ck-copy-status:empty{display:none}
.ck-copy-status[data-tone="error"]{color:var(--ck-danger)}
.ck-field > label,.ck-label{font-size:11px;font-weight:600;color:var(--ck-text-2)}
.ck-required{color:var(--ck-danger)}
.ck-field-hint{font-size:11px;color:var(--ck-text-3)}
.ck-field-hint[data-tone="error"]{color:var(--ck-danger)}
.ck-input{width:100%;min-width:0;min-height:30px;padding:5px 8px;border-radius:6px;
  border:1px solid var(--ck-border);background:var(--ck-panel-2);color:var(--ck-text);
  font:inherit;font-size:12px}
.ck-input::placeholder{color:var(--ck-text-3)}
.ck-input:disabled{opacity:.55}
select.ck-input{appearance:auto}
textarea.ck-input{resize:vertical}
.ck-textarea{min-height:64px;line-height:1.45}
.ck-textarea-code{min-height:190px;font-family:var(--ck-mono);font-size:12px;line-height:1.5;white-space:pre-wrap}
.ck-check-row{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--ck-text);cursor:pointer}
.ck-check-row input{accent-color:var(--ck-accent)}
.ck-target-row{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.ck-folder-list,.ck-file-list,.ck-task-list,.ck-run-items,.ck-run-groups,.ck-run-history{
  display:flex;flex-direction:column;gap:6px;min-width:0}
.ck-file-list{max-height:170px;overflow:auto;padding:6px;border:1px solid var(--ck-border);
  border-radius:7px;background:var(--ck-panel-2)}
.ck-folder-row,.ck-history-row{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;
  border:1px solid var(--ck-border);border-radius:7px;padding:6px 8px;background:var(--ck-panel-2)}
button.ck-history-row{width:100%;font:inherit;color:var(--ck-text);text-align:left;cursor:pointer}
button.ck-history-row:hover{border-color:var(--ck-border-strong);background:var(--ck-panel)}
.ck-folder-row[data-active="true"],.ck-history-row[data-active="true"]{border-color:var(--ck-accent)}
.ck-folder-info{display:flex;flex-direction:column;gap:1px;min-width:0}
.ck-task-section{gap:9px}
.ck-task-row{display:grid;grid-template-columns:auto auto minmax(0,1fr) minmax(120px,auto) auto;gap:7px;align-items:start;
  border:1px solid var(--ck-border);border-radius:8px;background:var(--ck-panel-2);padding:8px 9px;min-width:0}
.ck-task-row[data-selected="true"]{border-color:var(--ck-accent)}
.ck-task-row[data-status="failed"]{border-left:3px solid var(--ck-danger)}
.ck-task-row[data-status="running"]{border-left:3px solid var(--ck-accent)}
.ck-task-row[data-status="done"]{border-left:3px solid var(--ck-success)}
.ck-task-select,.ck-drag-handle{display:flex;align-items:center;padding-top:1px}
.ck-drag-handle{color:var(--ck-text-3);cursor:grab;user-select:none}
.ck-task-main{display:flex;flex-direction:column;align-items:flex-start;gap:2px;min-width:0;border:0;background:none;
  color:var(--ck-text);padding:0;text-align:left;font:inherit;cursor:pointer}
.ck-task-title{font-weight:600;font-size:12px;overflow-wrap:anywhere}
.ck-task-meta{display:flex;gap:4px 9px;flex-wrap:wrap;font-size:11px;color:var(--ck-text-2)}
.ck-task-detail{font-size:11px;color:var(--ck-text-3);overflow-wrap:anywhere}
.ck-task-status{display:flex;flex-direction:column;align-items:flex-end;gap:3px;text-align:right;min-width:0}
.ck-task-actions{display:flex;align-items:center;justify-content:flex-end;gap:4px;flex-wrap:wrap;max-width:170px}
.ck-bulk-bar{display:flex;align-items:center;gap:7px;flex-wrap:wrap;border-top:1px solid var(--ck-border);padding-top:8px;
  font-size:12px;color:var(--ck-text-2)}
.ck-inspector{position:sticky;top:0}
.ck-source-list{display:flex;flex-direction:column;gap:4px;font-size:11px;color:var(--ck-text-2)}
.ck-source-row{display:flex;align-items:center;justify-content:space-between;gap:6px;border:1px solid var(--ck-border);
  border-radius:5px;padding:2px 4px 2px 7px;background:var(--ck-panel-2)}
.ck-source-text{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.ck-x{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;padding:0;
  border:0;border-radius:4px;background:none;color:var(--ck-text-3);cursor:pointer;font:inherit;line-height:1}
.ck-x:hover:not(:disabled){background:var(--ck-hover);color:var(--ck-text)}
.ck-x:disabled{opacity:.48;cursor:not-allowed}
.ck-badge{display:inline-flex;align-items:center;border:1px solid var(--ck-border);border-radius:5px;
  padding:1px 6px;font-size:10px;line-height:1.5;color:var(--ck-text-2);white-space:nowrap}
.ck-badge[data-status="ok"],.ck-badge[data-status="done"],.ck-badge[data-status="completed"]{color:var(--ck-success);border-color:var(--ck-success)}
.ck-badge[data-status="error"],.ck-badge[data-status="failed"]{color:var(--ck-danger);border-color:var(--ck-danger)}
.ck-badge[data-status="running"],.ck-badge[data-status="queued"],.ck-badge[data-status="waiting"]{color:var(--ck-accent);border-color:var(--ck-accent)}
.ck-badge[data-status="skipped"],.ck-badge[data-status="cancelled"],.ck-badge[data-status="interrupted"],.ck-badge[data-status="not_started"]{color:var(--ck-text-3)}
.ck-progress{width:100%;height:6px;accent-color:var(--ck-accent)}
.ck-message{font-size:11px;color:var(--ck-text-2);overflow-wrap:anywhere}
.ck-message[data-tone="error"]{color:var(--ck-danger)}
.ck-outputs{display:flex;flex-direction:column;gap:3px}
.ck-output-row{display:flex;align-items:center;gap:6px;min-width:0;flex-wrap:wrap}
.ck-output-path{font-family:var(--ck-mono);font-size:11px;color:var(--ck-text-2);overflow-wrap:anywhere;min-width:0}
.ck-details{border-top:1px solid var(--ck-border);padding-top:5px}
.ck-details summary{cursor:pointer;font-size:11px;color:var(--ck-text-2)}
.ck-details ol,.ck-details ul{margin:5px 0 0 18px;padding:0;font-size:11px;color:var(--ck-text)}
.ck-details li{margin:2px 0}
.ck-log{height:280px;overflow:auto;border:1px solid var(--ck-border);border-radius:7px;
  background:var(--ck-panel-2);padding:7px 8px;font-family:var(--ck-mono);font-size:11px;line-height:1.55}
.ck-log-filter{flex:1 1 180px;min-height:26px;padding:2px 7px;font-size:11px}
.ck-log-line{display:flex;gap:6px;white-space:pre-wrap;overflow-wrap:anywhere}
.ck-log-time{color:var(--ck-text-3);flex:0 0 auto}
.ck-log-status{flex:0 0 auto;color:var(--ck-text-2)}
.ck-log-line[data-status="OK"] .ck-log-status{color:var(--ck-success)}
.ck-log-line[data-status="ERROR"] .ck-log-status,.ck-log-line[data-status="FATAL"] .ck-log-status{color:var(--ck-danger)}
.ck-log-line[data-status="SKIPPED"] .ck-log-status,.ck-log-line[data-status="CANCELLED"] .ck-log-status{color:var(--ck-text-3)}
.ck-log-text{color:var(--ck-text);min-width:0}
.ck-text-tools .ck-textarea-code{min-height:300px}
.ck-selection-mirror{position:fixed;margin:0;border:0;overflow:hidden;background:transparent;color:transparent;
  pointer-events:none;user-select:none;box-sizing:border-box;z-index:calc(var(--z-modal,130) + 2)}
.ck-selection-mirror-mark{background:var(--ck-accent);color:var(--ck-bg);border-radius:2px;
  -webkit-box-decoration-break:clone;box-decoration-break:clone}
.ck-selection-overlay{position:fixed;inset:0;pointer-events:none;z-index:calc(var(--z-modal,130) + 2)}
.ck-selection-overlay-rect{position:fixed;background:var(--ck-accent);opacity:.45;border-radius:2px}
.ck-stack-grow{flex:1 1 auto;min-width:0}
.ck-hidden{display:none !important}
.ck-modal-backdrop{position:fixed;inset:0;top:var(--titlebar-band-height,0px);z-index:var(--z-modal,130);
  display:flex;align-items:flex-start;justify-content:center;padding:24px 14px;overflow:auto;background:transparent}
.ck-modal-backdrop::before{content:"";position:fixed;inset:0;background:var(--ui-bg-chrome,var(--ui-bg-editor));opacity:.45;pointer-events:none}
:root[data-shell='portal'] .ck-modal-backdrop{top:calc(var(--portal-workspace-inset-top,0px) + 1px + var(--portal-chat-bar-height,0px))}
.ck-modal{position:relative;z-index:1;width:min(760px,100%);display:flex;flex-direction:column;gap:10px;border:1px solid var(--ck-border-strong);
  background:var(--ui-bg-elevated,var(--ck-panel));color:var(--ck-text);border-radius:12px;padding:14px;
  box-shadow:0 12px 40px var(--ck-border-strong)}
.ck-modal.ck-clear-dialog{width:min(420px,100%)}
.ck-modal-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.ck-modal-head h2{margin:0;font-size:16px}
.ck-settings-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px}
.ck-settings-wide{grid-column:1/-1}
.ck-provider-card{border:1px solid var(--ck-border);border-radius:8px;padding:9px;display:flex;flex-direction:column;gap:7px;background:var(--ck-panel)}
.ck-provider-card legend{padding:0 4px;font-size:12px;font-weight:600;color:var(--ck-text-2)}
.ck-kv{display:flex;gap:6px;flex-wrap:wrap;font-size:11px;color:var(--ck-text-3)}
.ck-empty{border:1px dashed var(--ck-border);border-radius:7px;padding:10px;text-align:center;color:var(--ck-text-3);font-size:12px}
.ck-empty-state{display:flex;flex-direction:column;align-items:center;gap:8px;padding:20px 14px}
.ck-empty-hints{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:2px;font-size:11px;color:var(--ck-text-3)}
.ck-sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
.ck-run-strip{display:flex;flex-direction:column;gap:6px;border:1px solid var(--ck-accent);border-radius:8px;
  background:var(--ck-panel);padding:8px 10px;font-size:12px}
.ck-run-header{display:flex;flex-direction:column;gap:6px;border:1px solid var(--ck-border);border-radius:8px;
  background:var(--ck-panel-2);padding:9px}
.ck-run-history{flex:0 0 auto;max-height:240px;overflow:auto;padding-right:2px}
.ck-run-group{border:1px solid var(--ck-border);border-radius:8px;background:var(--ck-panel-2);padding:7px 9px}
.ck-run-group-head{display:flex;flex-direction:column;gap:2px;cursor:pointer}
.ck-run-group-title{font-size:12px;font-weight:600;overflow-wrap:anywhere}
.ck-run-group .ck-run-items{margin-top:7px}
.ck-run-item{border:1px solid var(--ck-border);border-radius:7px;background:var(--ck-panel);padding:7px 8px;display:flex;flex-direction:column;gap:5px;min-width:0}
.ck-run-item-head{display:flex;align-items:flex-start;justify-content:space-between;gap:8px;min-width:0}
.ck-run-item-title{font-weight:600;font-size:12px;overflow-wrap:anywhere}
.ck-run-meta{display:flex;gap:6px 10px;flex-wrap:wrap;font-size:11px;color:var(--ck-text-2)}
.ck-activity-body{display:flex;flex-direction:column;gap:10px;overflow:auto;min-height:0;padding-right:2px}
.ck-root[data-narrow="true"] .ck-workbench-grid,
.ck-root[data-narrow="true"] .ck-settings-grid{grid-template-columns:1fr}
.ck-root[data-narrow="true"] .ck-task-row{grid-template-columns:auto auto minmax(0,1fr);gap:5px}
.ck-root[data-narrow="true"] .ck-task-status{grid-column:3;align-items:flex-start;text-align:left}
.ck-root[data-narrow="true"] .ck-task-actions{grid-column:1/-1;max-width:none;justify-content:flex-start}
.ck-root[data-narrow="true"] .ck-inspector{position:static}
@media (max-width:900px){
  .ck-workbench-grid,.ck-settings-grid{grid-template-columns:1fr}
  .ck-header{align-items:stretch}
  .ck-toolbar{width:100%}
  .ck-inspector{position:static}
  .ck-log{height:220px}
}
`;

// ../desktop/src/main.jsx
import { jsx as jsx15 } from "react/jsx-runtime";
function installStyles(ctx) {
  const existing = document.getElementById("condensekit-desktop-style");
  if (existing) existing.remove();
  const style = document.createElement("style");
  style.id = "condensekit-desktop-style";
  style.textContent = CSS;
  document.head.append(style);
  ctx.onDispose(() => style.remove());
}
var WORKBENCH_ROUTE = "/condensekit";
function openWorkbench() {
  host2.navigate(WORKBENCH_ROUTE);
}
var main_default = {
  id: "condensekit",
  name: "Condense",
  description: "Document condensation, translation, analysis and research workbench with a persistent mixed task list.",
  defaultEnabled: false,
  register(ctx) {
    installStyles(ctx);
    ctx.register({
      id: "page",
      area: ROUTES_AREA,
      data: { path: WORKBENCH_ROUTE },
      render: () => /* @__PURE__ */ jsx15(Workbench, { ctx })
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
        render: () => /* @__PURE__ */ jsx15(SettingsPage, { ctx })
      });
    }
  }
};
export {
  main_default as default
};
