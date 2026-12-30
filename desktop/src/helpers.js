// Pure helpers shared by the CondenseKit desktop UI and its node tests.
// Keep this module free of React and SDK imports.

export const FOCUSABLE_SELECTOR = [
  'button:not([disabled])',
  '[href]',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'summary',
  '[tabindex]:not([tabindex="-1"])'
].join(',')

export const DEFAULT_EXTENSIONS = [
  '.txt',
  '.md',
  '.rst',
  '.html',
  '.htm',
  '.tex',
  '.org',
  '.adoc',
  '.pdf',
  '.docx',
  '.odt',
  '.rtf',
  '.epub',
  '.fb2'
]

export const PROVIDER_IDS = ['openrouter', 'opencode_go']

export const PROVIDER_DEFAULTS = {
  openrouter: {
    label: 'OpenRouter',
    base_url: 'https://openrouter.ai/api/v1',
    model_id: 'z-ai/glm-5.3-flash'
  },
  opencode_go: {
    label: 'OpenCode Go',
    base_url: 'https://opencode.ai/inference/go/openai/v1',
    model_id: 'glm-5.3-flash'
  }
}

export const OPERATIONS = [
  { id: 'summarize', label: 'Summarize' },
  { id: 'translate', label: 'Translate' },
  { id: 'proofread', label: 'Proofread' },
  { id: 'analyze', label: 'Analyze' },
  { id: 'research', label: 'Research' },
  { id: 'suggest', label: 'Suggest topics' }
]

const OPERATION_LABELS = Object.fromEntries(OPERATIONS.map(op => [op.id, op.label]))

export const TARGET_RATIOS = [
  { value: '5x', label: '5×' },
  { value: '10x', label: '10×' },
  { value: '20x', label: '20×' }
]

export const LANGUAGES = [
  { value: 'auto', label: 'Auto' },
  { value: 'en', label: 'English' },
  { value: 'de', label: 'Deutsch' }
]

export const PASTE_OPERATIONS = ['summarize', 'analyze', 'research', 'suggest']

export class ValidationError extends Error {
  constructor(message) {
    super(message)
    this.name = 'ValidationError'
  }
}

export function operationLabel(operation) {
  return OPERATION_LABELS[operation] || String(operation || '')
}

export function languageLabel(language) {
  const item = LANGUAGES.find(lang => lang.value === language)
  return item ? item.label : String(language || 'auto')
}

export function stepLabel(step) {
  if (!step) return ''
  if (step === 'analysis') return 'Analysis'
  if (step === 'research') return 'Research'
  if (step === 'translate') return 'Translate'
  if (step === 'proofread') return 'Proofread'
  if (step === 'suggest') return 'Suggest topics'
  return String(step)
}

export function statusLabel(status) {
  const labels = {
    not_started: 'Not started',
    queued: 'Waiting',
    waiting: 'Waiting',
    running: 'Running',
    ok: 'Done',
    done: 'Done',
    skipped: 'Skipped',
    error: 'Failed',
    cancelled: 'Cancelled',
    completed: 'Completed',
    failed: 'Failed',
    interrupted: 'Interrupted'
  }
  return labels[status] || String(status || '')
}

export function entryTargets(entry) {
  if (!entry) return []
  if (entry.operation === 'summarize') {
    const targets = Array.isArray(entry.targets) ? entry.targets : []
    return entry.analyze ? [...targets, 'Analysis'] : targets
  }
  if (entry.operation === 'translate') return [languageLabel(entry.language)]
  if (entry.operation === 'research') return ['Deep research']
  if (entry.operation === 'analyze') return ['Analysis']
  if (entry.operation === 'suggest') return ['Topics']
  if (entry.operation === 'proofread') return ['Proofread']
  return []
}

export function formatEntryTargets(entry) {
  const targets = entryTargets(entry)
  return targets.length ? targets.join(' · ') : '—'
}

const GENERATED_PATTERNS = [
  /\.(?:5|10|20)x\.md$/i,
  /\.\d+w\.md$/i,
  /\.analysis\.md$/i,
  /\.research\.md$/i,
  /\.(?:en|de)\.md$/i,
  /\.proofread\.md$/i,
  /\.draft\.md$/i,
  /^\d{4}-\d{2}-\d{2}-\d{3,}\.(?:md|txt)$/i
]

export function isGeneratedOutput(name) {
  const text = String(name || '')
  return GENERATED_PATTERNS.some(pattern => pattern.test(text))
}

export function extensionOf(name) {
  const text = String(name || '')
  const index = text.lastIndexOf('.')
  return index > 0 ? text.slice(index).toLowerCase() : ''
}

export function normalizeExtensions(extensions) {
  const list = Array.isArray(extensions) && extensions.length ? extensions : DEFAULT_EXTENSIONS
  return new Set(list.map(ext => String(ext || '').toLowerCase().startsWith('.') ? String(ext).toLowerCase() : `.${String(ext || '').toLowerCase()}`))
}

export function isEligibleSourceFile(name, extensions) {
  if (isGeneratedOutput(name)) return false
  return normalizeExtensions(extensions).has(extensionOf(name))
}

export function joinFolderPath(folderPath, relativePath) {
  const base = String(folderPath || '').replace(/\/+$/, '')
  const rel = String(relativePath || '').replace(/^\/+/, '')
  if (!base) return rel
  return rel ? `${base}/${rel}` : base
}

export function parseUrlList(text) {
  const tokens = String(text || '').trim().split(/\s+/).filter(Boolean)
  const urls = []
  const invalid = []
  for (const token of tokens) {
    try {
      const parsed = new URL(token)
      if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.hostname) {
        urls.push(token)
      } else {
        invalid.push(token)
      }
    } catch {
      invalid.push(token)
    }
  }
  return { urls, invalid }
}

export function parseYouTubeList(text) {
  const tokens = String(text || '').trim().split(/\s+/).filter(Boolean)
  const refs = []
  const invalid = []
  for (const token of tokens) {
    if (/^[A-Za-z0-9_-]{11}$/.test(token)) {
      refs.push(token)
      continue
    }
    try {
      const parsed = new URL(token)
      const host = parsed.hostname.toLowerCase()
      const isYouTube = host === 'youtu.be' || host === 'youtube.com' || host.endsWith('.youtube.com') || host === 'youtube-nocookie.com' || host.endsWith('.youtube-nocookie.com')
      if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && isYouTube) {
        refs.push(token)
      } else {
        invalid.push(token)
      }
    } catch {
      invalid.push(token)
    }
  }
  return { refs, invalid }
}

export function parseWordTarget(value) {
  const raw = String(value ?? '').trim()
  if (!raw || raw === '0') {
    return { tag: null, value: 0, error: '' }
  }
  if (!/^\d+$/.test(raw)) {
    return { tag: null, value: null, error: 'Word target must be 0 (off) or an integer from 20 to 10000.' }
  }
  const number = Number(raw)
  if (!Number.isInteger(number) || number < 20 || number > 10000) {
    return { tag: null, value: number, error: 'Word target must be 0 (off) or an integer from 20 to 10000.' }
  }
  return { tag: `${number}w`, value: number, error: '' }
}

export function sourceKey(source) {
  if (!source || typeof source !== 'object') return ''
  if (source.kind === 'file' || source.kind === 'folder') return `${source.kind}:${source.path || ''}`
  if (source.kind === 'url') return `url:${source.url || ''}`
  if (source.kind === 'youtube') return `youtube:${source.ref || ''}`
  if (source.kind === 'workdoc') return `workdoc:${source.doc_id || ''}`
  return `${source.kind || 'unknown'}:${JSON.stringify(source)}`
}

export function cleanSource(source) {
  if (!source || typeof source !== 'object') throw new ValidationError('Invalid source')
  if (source.kind === 'file' || source.kind === 'folder') {
    if (typeof source.path !== 'string' || !source.path) throw new ValidationError('Local sources need a path')
    return { kind: source.kind, path: source.path }
  }
  if (source.kind === 'url') {
    if (typeof source.url !== 'string' || !source.url) throw new ValidationError('Web sources need a URL')
    return { kind: 'url', url: source.url }
  }
  if (source.kind === 'youtube') {
    if (typeof source.ref !== 'string' || !source.ref) throw new ValidationError('YouTube sources need a URL or video id')
    return { kind: 'youtube', ref: source.ref }
  }
  if (source.kind === 'workdoc') {
    if (typeof source.doc_id !== 'string' || !source.doc_id) throw new ValidationError('Working text source needs a doc_id')
    const clean = { kind: 'workdoc', doc_id: source.doc_id }
    if (typeof source.revision === 'string' && source.revision) clean.revision = source.revision
    return clean
  }
  throw new ValidationError(`Unknown source kind: ${source.kind}`)
}

export function cleanSources(sources) {
  const seen = new Set()
  const result = []
  for (const source of sources || []) {
    const clean = cleanSource(source)
    const key = sourceKey(clean)
    if (!seen.has(key)) {
      seen.add(key)
      result.push(clean)
    }
  }
  return result
}

export function workdocTitles(workdocs) {
  const titles = {}
  if (!workdocs) return titles
  const entries = workdocs instanceof Map
    ? workdocs.entries()
    : Array.isArray(workdocs)
      ? workdocs.filter(doc => doc && doc.id).map(doc => [doc.id, doc.title])
      : Object.entries(workdocs)
  for (const [id, value] of entries) {
    if (!id) continue
    titles[id] = typeof value === 'string' ? value : String(value?.title || '')
  }
  return titles
}

export function workdocTitle(titles, docId, fallback = 'Working text') {
  if (!titles || !docId) return fallback
  if (titles instanceof Map) {
    const value = titles.get(docId)
    const title = typeof value === 'string' ? value : value?.title
    return title || fallback
  }
  if (typeof titles === 'object') {
    const value = titles[docId]
    const title = typeof value === 'string' ? value : value?.title
    return title || fallback
  }
  return fallback
}

export function sourceLabel(source, titles) {
  if (!source) return ''
  if (source.kind === 'file') return basename(source.path)
  if (source.kind === 'folder') return `Folder: ${basename(source.path)}`
  if (source.kind === 'url') return source.url
  if (source.kind === 'youtube') return `YouTube: ${source.ref}`
  if (source.kind === 'workdoc') return `Text: ${source.title || workdocTitle(titles, source.doc_id)}`
  return String(source.kind || 'source')
}

export function basename(path) {
  const parts = String(path || '').replace(/\\/g, '/').split('/').filter(Boolean)
  return parts.length ? parts[parts.length - 1] : String(path || '')
}

export function summarizeSources(sources, titles) {
  const counts = { file: 0, folder: 0, url: 0, youtube: 0, workdoc: 0 }
  const labels = []
  const sourceList = Array.isArray(sources) ? sources : []
  for (const source of sourceList) {
    if (source && source.kind in counts) counts[source.kind] += 1
    const label = sourceLabel(source, titles)
    if (label) labels.push(label)
  }
  const parts = []
  if (counts.file) parts.push(`${counts.file} file${counts.file === 1 ? '' : 's'}`)
  if (counts.folder) parts.push(`${counts.folder} folder${counts.folder === 1 ? '' : 's'}`)
  if (counts.url) parts.push(`${counts.url} URL${counts.url === 1 ? '' : 's'}`)
  if (counts.youtube) parts.push(`${counts.youtube} YouTube`)
  if (counts.workdoc) parts.push(`${counts.workdoc} text${counts.workdoc === 1 ? '' : 's'}`)
  return { counts, labels, text: parts.join(' · ') || 'No sources' }
}

export function taskSourceTitle(sources, titles) {
  const list = Array.isArray(sources) ? sources : []
  const summary = summarizeSources(list, titles)
  const { counts } = summary
  if (list.length === 1) return summary.labels[0] || 'Source'
  if (counts.file > 1 && counts.file === list.length) return `${counts.file} files`
  if (counts.file && counts.file === list.length) return summary.labels[0]
  if (counts.folder === 1 && counts.folder === list.length) return summary.labels[0]
  return summary.text
}

export function taskSourceDetail(sources, titles) {
  const summary = summarizeSources(sources, titles)
  return summary.labels.join(' · ')
}

export function destinationLabel(entry) {
  if (!entry) return ''
  if (typeof entry.destination === 'string' && entry.destination.trim()) return entry.destination.trim()
  const sources = Array.isArray(entry.sources) ? entry.sources : []
  if (sources.length && sources.every(source => source.kind === 'file' || source.kind === 'folder')) {
    return 'Same folder as the source'
  }
  return 'Not set'
}

function dirname(path) {
  const text = String(path || '').replace(/\\/g, '/').replace(/\/+$/, '')
  const index = text.lastIndexOf('/')
  if (index < 0) return ''
  if (index === 0) return '/'
  return text.slice(0, index)
}

function cleanFolderPath(path) {
  const text = String(path || '').trim().replace(/\\/g, '/')
  if (!text) return ''
  return text === '/' ? '/' : text.replace(/\/+$/, '')
}

/** Resolve the default local destination path shown as secondary text. */
export function resolvedDestinationLabel(entry) {
  if (!entry) return ''
  if (typeof entry.destination === 'string' && entry.destination.trim()) return entry.destination.trim()
  const sources = Array.isArray(entry.sources) ? entry.sources : []
  if (!sources.length || !sources.every(source => source.kind === 'file' || source.kind === 'folder')) {
    return ''
  }
  const folders = []
  for (const source of sources) {
    const folder = source.kind === 'folder' ? cleanFolderPath(source.path) : dirname(source.path)
    if (folder && !folders.includes(folder)) folders.push(folder)
  }
  return folders.join(' · ')
}

export function nextTabId(currentId, ids, key) {
  const list = Array.isArray(ids) ? ids : []
  if (!list.length) return currentId
  const index = Math.max(0, list.indexOf(currentId))
  if (key === 'ArrowRight') return list[(index + 1) % list.length]
  if (key === 'ArrowLeft') return list[(index - 1 + list.length) % list.length]
  if (key === 'Home') return list[0]
  if (key === 'End') return list[list.length - 1]
  return currentId
}

/**
 * Return the wrapped focus index for a Tab key press, or -1 to let the browser
 * advance focus normally between two focusable elements.
 */
export function tabTrapTarget(index, count, shiftKey) {
  if (!count) return -1
  if (shiftKey) return index <= 0 ? count - 1 : -1
  return index < 0 || index >= count - 1 ? 0 : -1
}

export function allowedOperationsFor(hasWorkdoc) {
  return hasWorkdoc ? [...PASTE_OPERATIONS] : OPERATIONS.map(op => op.id)
}

/**
 * Validate and assemble the exact POST /batch/entries payload entry from the
 * composer state. Mirrors the server rules so users get immediate feedback.
 */
export function buildBatchEntry(input) {
  const value = input || {}
  const operation = value.operation
  if (!OPERATIONS.some(op => op.id === operation)) {
    throw new ValidationError(`Unknown operation: ${operation}`)
  }

  const operationSources = Array.isArray(value.sources) ? value.sources.slice() : []

  const urlParsed = parseUrlList(value.urlText || '')
  if (urlParsed.invalid.length) {
    throw new ValidationError(`Invalid web URL${urlParsed.invalid.length === 1 ? '' : 's'}: ${urlParsed.invalid.join(', ')}`)
  }
  for (const url of urlParsed.urls) operationSources.push({ kind: 'url', url })

  const youtubeParsed = parseYouTubeList(value.youtubeText || '')
  if (youtubeParsed.invalid.length) {
    throw new ValidationError(`Invalid YouTube input: ${youtubeParsed.invalid.join(', ')}`)
  }
  for (const ref of youtubeParsed.refs) operationSources.push({ kind: 'youtube', ref })

  const workdocId = typeof value.workdocId === 'string' ? value.workdocId.trim() : ''
  if (workdocId) {
    const doc = value.workdoc || {}
    operationSources.push({
      kind: 'workdoc',
      doc_id: workdocId,
      revision: typeof doc.head_rev === 'string' && doc.head_rev ? doc.head_rev : undefined
    })
  }

  const sources = cleanSources(operationSources)
  if (!sources.length) throw new ValidationError('Add at least one source to the task')

  const hasWorkdoc = sources.some(source => source.kind === 'workdoc')
  const hasWeb = sources.some(source => source.kind === 'url' || source.kind === 'youtube')

  if (hasWorkdoc && (operation === 'translate' || operation === 'proofread')) {
    throw new ValidationError('Working text sources only support Summarize, Analyze, Research, or Suggest topics in tasks. Use the editor for quick Translate or Proofread.')
  }

  let destination = null
  if (typeof value.destination === 'string' && value.destination.trim()) {
    destination = value.destination.trim()
    if (!destination.startsWith('/')) {
      throw new ValidationError('Destination must be an absolute folder path')
    }
  }

  let targets = []
  let analyze = false
  let language = 'auto'
  let instructions = ''

  if (operation === 'summarize') {
    const ratios = Array.isArray(value.ratios) ? value.ratios : []
    for (const ratio of ratios) {
      if (['5x', '10x', '20x'].includes(ratio) && !targets.includes(ratio)) targets.push(ratio)
    }
    const word = parseWordTarget(value.wordTarget)
    if (word.error) throw new ValidationError(word.error)
    if (word.tag && !targets.includes(word.tag)) targets.push(word.tag)
    analyze = Boolean(value.analyze)
    if (!targets.length && !analyze) {
      throw new ValidationError('Summarize needs at least one length target or Intelligence analysis')
    }
    if (hasWorkdoc && !destination) {
      throw new ValidationError('Working text summary and analysis tasks need a destination folder')
    }
    if (hasWeb && !destination) {
      throw new ValidationError('Web and YouTube jobs need a destination folder for captures')
    }
  } else if (operation === 'analyze') {
    if ((hasWorkdoc || hasWeb) && !destination) {
      throw new ValidationError('Web, YouTube, and working text analysis jobs need a destination folder')
    }
  } else if (operation === 'research') {
    instructions = String(value.instructions || '').trim()
    if (!instructions) throw new ValidationError('Deep research needs non-empty instructions')
    if (!destination) throw new ValidationError('Deep research needs a destination folder')
  } else if (operation === 'suggest') {
    if (hasWeb && !destination) {
      throw new ValidationError('Web and YouTube jobs need a destination folder')
    }
  } else if (operation === 'translate') {
    if (!['auto', 'en', 'de'].includes(value.language)) {
      throw new ValidationError('Translation language must be auto, en or de')
    }
    language = value.language
    if (hasWeb && !destination) {
      throw new ValidationError('Web and YouTube jobs need a destination folder for captures')
    }
  } else if (operation === 'proofread') {
    if (hasWeb && !destination) {
      throw new ValidationError('Web and YouTube jobs need a destination folder for captures')
    }
  }

  return {
    operation,
    sources,
    targets,
    analyze: operation === 'summarize' ? analyze : false,
    language: operation === 'translate' ? language : 'auto',
    instructions: operation === 'research' ? instructions : '',
    destination
  }
}

export function draftFromSettings(settings) {
  const source = settings || {}
  const providers = {}
  for (const id of PROVIDER_IDS) {
    const profile = (source.providers && source.providers[id]) || {}
    const defaults = PROVIDER_DEFAULTS[id]
    providers[id] = {
      label: typeof profile.label === 'string' ? profile.label : defaults.label,
      base_url: typeof profile.base_url === 'string' ? profile.base_url : defaults.base_url,
      model_id: typeof profile.model_id === 'string' ? profile.model_id : defaults.model_id,
      api_key: '',
      clear_api_key: false,
      api_key_present: Boolean(profile.api_key_present),
      api_key_masked: typeof profile.api_key_masked === 'string' ? profile.api_key_masked : ''
    }
  }
  return {
    active_provider: source.active_provider === 'opencode_go' ? 'opencode_go' : 'openrouter',
    providers,
    exa_api_key: '',
    clear_exa_api_key: false,
    exa_api_key_present: Boolean(source.exa_api_key_present),
    exa_api_key_masked: typeof source.exa_api_key_masked === 'string' ? source.exa_api_key_masked : '',
    context_window_tokens: source.context_window_tokens == null ? '32000' : String(source.context_window_tokens),
    ratio_tolerance_pct: source.ratio_tolerance_pct == null ? '15' : String(source.ratio_tolerance_pct),
    max_ratio_retries: source.max_ratio_retries == null ? '2' : String(source.max_ratio_retries),
    request_timeout_sec: source.request_timeout_sec == null ? '300' : String(source.request_timeout_sec),
    hermes_command: typeof source.hermes_command === 'string' ? source.hermes_command : 'hermes'
  }
}

function integerOrRaw(value) {
  const text = String(value ?? '').trim()
  if (/^-?\d+$/.test(text)) return Number(text)
  return text
}

/**
 * Build the PUT /settings payload. Deliberately omits last_folder/last_* and
 * never sends masked values or empty keys. The server merges omitted fields.
 */
export function buildSettingsPayload(draft) {
  const value = draft || {}
  const providers = {}
  for (const id of PROVIDER_IDS) {
    const profile = (value.providers && value.providers[id]) || {}
    const clean = {
      label: String(profile.label ?? ''),
      base_url: String(profile.base_url ?? ''),
      model_id: String(profile.model_id ?? '')
    }
    const newKey = typeof profile.api_key === 'string' ? profile.api_key : ''
    if (newKey !== '') clean.api_key = newKey
    if (profile.clear_api_key) clean.clear_api_key = true
    providers[id] = clean
  }
  const payload = {
    active_provider: value.active_provider === 'opencode_go' ? 'opencode_go' : 'openrouter',
    context_window_tokens: integerOrRaw(value.context_window_tokens),
    ratio_tolerance_pct: integerOrRaw(value.ratio_tolerance_pct),
    max_ratio_retries: integerOrRaw(value.max_ratio_retries),
    request_timeout_sec: integerOrRaw(value.request_timeout_sec),
    hermes_command: String(value.hermes_command ?? ''),
    providers
  }
  const exaKey = typeof value.exa_api_key === 'string' ? value.exa_api_key : ''
  if (exaKey !== '') payload.exa_api_key = exaKey
  if (value.clear_exa_api_key) payload.clear_exa_api_key = true
  return payload
}

function tryParseJsonObject(text) {
  try {
    const parsed = JSON.parse(text)
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

function parseEmbeddedJson(text) {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  return tryParseJsonObject(text.slice(start, end + 1))
}

/**
 * Normalize API errors coming from ctx.rest / the Hermes bridge. FastAPI detail
 * may be a string or an object {message, code, head_rev}; the desktop bridge
 * may hand us an Error whose message is `422: {"detail": ...}`.
 */
export function parseApiError(error) {
  const info = { status: null, code: null, headRev: null, message: '' }
  const seen = new Set()

  const setStatus = value => {
    if (info.status != null) return
    if (typeof value === 'number' && Number.isFinite(value)) info.status = value
    else if (typeof value === 'string' && /^\d{3}$/.test(value.trim())) info.status = Number(value.trim())
  }
  const setCode = value => {
    if (!info.code && typeof value === 'string' && value.trim()) info.code = value.trim()
  }
  const setHead = value => {
    if (!info.headRev && typeof value === 'string' && value.trim()) info.headRev = value.trim()
  }
  const setMessage = value => {
    if (!info.message && typeof value === 'string' && value.trim()) info.message = value.trim()
  }

  const visit = (value, depth) => {
    if (value == null || depth > 5) return
    if (typeof value === 'string') {
      const text = value.trim()
      if (!text) return
      const statusMatch = text.match(/^(?:HTTP\s+)?(\d{3})\s*:/i) || text.match(/^HTTP\s+(\d{3})\b/i)
      if (statusMatch) setStatus(statusMatch[1])
      const parsed = tryParseJsonObject(text) || parseEmbeddedJson(text)
      if (parsed) {
        visit(parsed, depth + 1)
        if (!info.message) setMessage(text)
      } else {
        setMessage(text)
      }
      return
    }
    if (typeof value !== 'object') return
    if (seen.has(value)) return
    seen.add(value)

    setStatus(value.status)
    setStatus(value.statusCode)
    if (typeof value.code === 'string') setCode(value.code)
    setHead(value.head_rev)
    setHead(value.headRev)

    if (value.detail !== undefined) visit(value.detail, depth + 1)
    if (value.error !== undefined) visit(value.error, depth + 1)
    if (value.body !== undefined) visit(value.body, depth + 1)
    if (value.data !== undefined) visit(value.data, depth + 1)
    if (value.payload !== undefined) visit(value.payload, depth + 1)
    if (value.response !== undefined) {
      if (value.response && typeof value.response === 'object') setStatus(value.response.status)
      visit(value.response, depth + 1)
    }
    if (value.cause !== undefined) visit(value.cause, depth + 1)
    if (value.message !== undefined) visit(value.message, depth + 1)
  }

  visit(error, 0)
  if (!info.message) {
    if (typeof error === 'string' && error.trim()) info.message = error.trim()
    else info.message = 'Request failed'
  }
  return info
}

export function errorMessage(error) {
  return parseApiError(error).message
}

export function mergeLogEntries(existing, incoming, cursor = 0, cap = 500) {
  const base = Array.isArray(existing) ? existing : []
  const known = new Set(base.map(line => line && line.seq))
  const fresh = []
  for (const line of Array.isArray(incoming) ? incoming : []) {
    if (!line || typeof line.seq !== 'number') continue
    if (line.seq <= cursor || known.has(line.seq)) continue
    known.add(line.seq)
    fresh.push(line)
  }
  fresh.sort((a, b) => a.seq - b.seq)
  const merged = base.concat(fresh)
  const lines = merged.length > cap ? merged.slice(merged.length - cap) : merged
  const nextCursor = fresh.length ? fresh[fresh.length - 1].seq : cursor
  return { lines, cursor: nextCursor, added: fresh.length }
}


export function entryRatios(entry) {
  const targets = Array.isArray(entry?.targets) ? entry.targets : []
  return targets.filter(tag => ['5x', '10x', '20x'].includes(tag))
}

export function entryWordTarget(entry) {
  const targets = Array.isArray(entry?.targets) ? entry.targets : []
  const match = targets.find(tag => /^\d+w$/.test(tag))
  return match ? match.slice(0, -1) : ''
}

export function draftFromEntry(entry) {
  const value = entry || {}
  return {
    operation: value.operation || 'summarize',
    sources: Array.isArray(value.sources) ? value.sources.map(source => ({ ...source })) : [],
    ratios: entryRatios(value),
    wordTarget: entryWordTarget(value),
    analyze: Boolean(value.analyze),
    language: value.language || 'auto',
    instructions: value.instructions || '',
    destination: value.destination || ''
  }
}

export function buildEntryPatch(draft) {
  return buildBatchEntry(draft || {})
}

function defaultDraftForOperation(entry, operation) {
  const draft = draftFromEntry(entry)
  draft.operation = operation
  if (operation === 'summarize' && !draft.ratios.length && !String(draft.wordTarget ?? '').trim() && !draft.analyze) {
    draft.ratios = ['10x']
  }
  if (operation === 'translate' && !['auto', 'en', 'de'].includes(draft.language)) {
    draft.language = 'auto'
  }
  if (operation === 'proofread' || operation === 'analyze' || operation === 'suggest') {
    draft.language = 'auto'
    draft.analyze = false
    draft.instructions = ''
  }
  if (operation === 'translate') {
    draft.analyze = false
    draft.instructions = ''
  }
  if (operation === 'research') {
    draft.analyze = false
  }
  return draft
}

export function buildOperationPatch(entry, operation) {
  return buildEntryPatch(defaultDraftForOperation(entry, operation))
}

export function bulkOperationOptions(entries) {
  const list = Array.isArray(entries) ? entries : []
  if (!list.length) return []
  const valid = []
  for (const op of OPERATIONS) {
    try {
      for (const entry of list) buildOperationPatch(entry, op.id)
      valid.push(op.id)
    } catch {
      // Operation cannot be applied to this selection.
    }
  }
  return valid
}

export function buildBulkOperationPatches(entries, operation) {
  const list = Array.isArray(entries) ? entries : []
  if (!list.length) throw new ValidationError('Select at least one task')
  return list.map(entry => ({ id: entry.id, patch: buildOperationPatch(entry, operation) }))
}

export function buildBulkDestinationPatches(entries, destination) {
  const list = Array.isArray(entries) ? entries : []
  if (!list.length) throw new ValidationError('Select at least one task')
  const path = typeof destination === 'string' ? destination.trim() : ''
  if (!path) throw new ValidationError('Choose an output folder')
  if (!path.startsWith('/')) throw new ValidationError('Destination must be an absolute folder path')
  return list.map(entry => {
    const draft = draftFromEntry(entry)
    draft.destination = path
    return { id: entry.id, patch: buildEntryPatch(draft) }
  })
}

export function taskStatusFromRun(entry, run) {
  const items = (run?.items || []).filter(item => item && item.entry_id === entry?.id)
  const counts = { total: items.length, ok: 0, skipped: 0, failed: 0, cancelled: 0, running: 0, queued: 0 }
  for (const item of items) {
    if (item.status === 'ok') counts.ok += 1
    else if (item.status === 'skipped') counts.skipped += 1
    else if (item.status === 'error') counts.failed += 1
    else if (item.status === 'cancelled') counts.cancelled += 1
    else if (item.status === 'running') counts.running += 1
    else counts.queued += 1
  }
  const done = counts.ok + counts.skipped
  const processed = done + counts.failed + counts.cancelled
  const outputs = []
  const seenOutputs = new Set()
  for (const item of items) {
    for (const output of [...(item.outputs || []), ...(item.report_path ? [item.report_path] : [])]) {
      if (typeof output === 'string' && output && !seenOutputs.has(output)) {
        seenOutputs.add(output)
        outputs.push(output)
      }
    }
  }
  let folder = null
  if ((entry?.sources || []).some(source => source.kind === 'folder')) {
    const children = new Map()
    for (const item of items) {
      const key = item.source?.path || item.source?.url || item.source?.ref || item.source?.doc_id || item.source_display || item.id
      if (!children.has(key)) children.set(key, [])
      children.get(key).push(item)
    }
    folder = { total: children.size, done: 0, failed: 0, running: 0, waiting: 0, cancelled: 0 }
    for (const childItems of children.values()) {
      if (childItems.some(item => item.status === 'error')) folder.failed += 1
      else if (childItems.some(item => item.status === 'running')) folder.running += 1
      else if (childItems.some(item => item.status === 'queued')) folder.waiting += 1
      else if (childItems.some(item => item.status === 'cancelled')) folder.cancelled += 1
      else folder.done += 1
    }
  }
  let status = 'not_started'
  let label = 'Not started'
  let detail = ''
  if (items.length) {
    const runningIndex = items.findIndex(item => item.status === 'running')
    if (runningIndex >= 0) {
      status = 'running'
      label = `Running (step ${runningIndex + 1}/${items.length})`
      detail = items[runningIndex]?.source_display || ''
    } else if (counts.failed > 0) {
      status = 'failed'
      label = 'Failed'
      detail = `${counts.failed} failed`
    } else if (counts.queued > 0) {
      status = 'waiting'
      label = 'Waiting'
    } else if (counts.cancelled > 0) {
      status = 'cancelled'
      label = 'Cancelled'
    } else if (counts.total > 0 && counts.skipped === counts.total) {
      status = 'skipped'
      label = 'Skipped'
    } else if (counts.total > 0) {
      status = 'done'
      label = 'Done'
    }
    if (folder) {
      const parts = [`${folder.done} of ${folder.total} file${folder.total === 1 ? '' : 's'}`]
      if (folder.running) parts.push(`${folder.running} running`)
      if (folder.failed) parts.push(`${folder.failed} failed`)
      detail = parts.join(' · ')
    } else if (status === 'done' && items.length > 1) {
      detail = `${items.length} steps done`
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
    progress: { done, processed, total: counts.total, percent: counts.total ? Math.round((processed / counts.total) * 100) : 0 }
  }
}

export function runProgress(run) {
  const items = Array.isArray(run?.items) ? run.items : []
  const counts = run?.counts || {}
  const ok = counts.ok ?? items.filter(item => item.status === 'ok').length
  const skipped = counts.skipped ?? items.filter(item => item.status === 'skipped').length
  const failed = counts.failed ?? items.filter(item => item.status === 'error').length
  const cancelled = counts.cancelled ?? items.filter(item => item.status === 'cancelled').length
  const total = counts.total ?? items.length
  const done = ok + skipped
  const processed = done + failed + cancelled
  const current = items.find(item => item.status === 'running') || null
  return {
    total,
    ok,
    skipped,
    failed,
    cancelled,
    done,
    processed,
    percent: total ? Math.round((processed / total) * 100) : 0,
    current,
    summary: `${done} of ${total} done${failed ? ` · ${failed} failed` : ''}`
  }
}

export function groupRunItemsByTask(run, entries = [], titles) {
  const byId = new Map((entries || []).map(entry => [entry.id, entry]))
  const groups = []
  const seen = new Map()
  for (const item of run?.items || []) {
    const key = item.entry_id || item.id
    if (!seen.has(key)) {
      const entry = byId.get(item.entry_id) || null
      const group = { entryId: item.entry_id || '', entry, operation: item.operation, title: entry ? taskSourceTitle(entry.sources, titles) : (item.source_display || 'Source'), items: [] }
      seen.set(key, group)
      groups.push(group)
    }
    seen.get(key).items.push(item)
  }
  return groups
}

export function quickStatusLabel(job) {
  const verb = job?.operation === 'proofread' ? 'Proofreading' : 'Translating'
  if (!job) return ''
  if (job.status === 'queued' || job.status === 'running') return `${verb}…`
  if (job.status === 'completed') return `${job.operation === 'proofread' ? 'Proofread' : 'Translated'}`
  if (job.status === 'cancelled') return 'Cancelled'
  return 'Failed'
}

export function activityBadgeLabel(activeRun, lastRun, quickJobs = []) {
  if (activeRun && activeRun.status === 'running') {
    const progress = runProgress(activeRun)
    return `${progress.processed}/${progress.total}`
  }
  if ((quickJobs || []).some(job => job.status === 'queued' || job.status === 'running')) return 'Working'
  if (lastRun) {
    const progress = runProgress(lastRun)
    if (progress.failed) return String(progress.failed)
    if (progress.total) return String(progress.total)
  }
  return ''
}

export function outputLabel(output) {
  const text = String(output || '')
  if (text.startsWith('workdoc:')) return 'Working text revision'
  return text
}

export function isRevealablePath(value) {
  return typeof value === 'string' && value.startsWith('/')
}
