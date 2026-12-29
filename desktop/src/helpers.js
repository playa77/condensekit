// Pure helpers shared by the CondenseKit desktop UI and its node tests.
// Keep this module free of React and SDK imports.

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
    queued: 'Queued',
    running: 'Running',
    ok: 'OK',
    skipped: 'Skipped',
    error: 'Error',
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
    if (typeof source.doc_id !== 'string' || !source.doc_id) throw new ValidationError('Working document source needs a doc_id')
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

export function sourceLabel(source) {
  if (!source) return ''
  if (source.kind === 'file') return basename(source.path)
  if (source.kind === 'folder') return `Folder: ${basename(source.path)}`
  if (source.kind === 'url') return source.url
  if (source.kind === 'youtube') return `YouTube: ${source.ref}`
  if (source.kind === 'workdoc') return `Paste: ${source.title || source.doc_id}`
  return String(source.kind || 'source')
}

export function basename(path) {
  const parts = String(path || '').replace(/\\/g, '/').split('/').filter(Boolean)
  return parts.length ? parts[parts.length - 1] : String(path || '')
}

export function summarizeSources(sources) {
  const counts = { file: 0, folder: 0, url: 0, youtube: 0, workdoc: 0 }
  const labels = []
  for (const source of sources || []) {
    if (source && source.kind in counts) counts[source.kind] += 1
    const label = sourceLabel(source)
    if (label) labels.push(label)
  }
  const parts = []
  if (counts.file) parts.push(`${counts.file} file${counts.file === 1 ? '' : 's'}`)
  if (counts.folder) parts.push(`${counts.folder} folder${counts.folder === 1 ? '' : 's'}`)
  if (counts.url) parts.push(`${counts.url} URL${counts.url === 1 ? '' : 's'}`)
  if (counts.youtube) parts.push(`${counts.youtube} YouTube`)
  if (counts.workdoc) parts.push(`${counts.workdoc} paste${counts.workdoc === 1 ? '' : 's'}`)
  return { counts, labels, text: parts.join(' · ') || 'No sources' }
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
  if (!sources.length) throw new ValidationError('Add at least one source to the entry')

  const hasWorkdoc = sources.some(source => source.kind === 'workdoc')
  const hasWeb = sources.some(source => source.kind === 'url' || source.kind === 'youtube')

  if (hasWorkdoc && (operation === 'translate' || operation === 'proofread')) {
    throw new ValidationError('Paste sources only support Summarize, Analyze, Research, or Suggest topics in the batch. Use the paste editor for quick Translate or Proofread.')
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
      throw new ValidationError('Paste summary and analysis jobs need a destination folder')
    }
    if (hasWeb && !destination) {
      throw new ValidationError('Web and YouTube jobs need a destination folder for captures')
    }
  } else if (operation === 'analyze') {
    if ((hasWorkdoc || hasWeb) && !destination) {
      throw new ValidationError('Web, YouTube, and paste analysis jobs need a destination folder')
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

export function outputLabel(output) {
  const text = String(output || '')
  if (text.startsWith('workdoc:')) {
    const [, docId = '', rev = ''] = text.split(':')
    return `Working document ${docId}${rev ? ` @ ${rev}` : ''}`
  }
  return text
}

export function isRevealablePath(value) {
  return typeof value === 'string' && value.startsWith('/')
}
