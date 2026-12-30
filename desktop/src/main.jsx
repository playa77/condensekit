import { KEYBINDS_AREA, PALETTE_AREA, ROUTES_AREA, SIDEBAR_NAV_AREA, host, useValue } from '@hermes/plugin-sdk'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import {
  LANGUAGES,
  PROVIDER_IDS,
  TARGET_RATIOS,
  ValidationError,
  allowedOperationsFor,
  buildBatchEntry,
  buildSettingsPayload,
  draftFromSettings,
  errorMessage,
  formatEntryTargets,
  isEligibleSourceFile,
  isRevealablePath,
  joinFolderPath,
  languageLabel,
  mergeLogEntries,
  normalizeExtensions,
  operationLabel,
  outputLabel,
  parseApiError,
  parseUrlList,
  parseWordTarget,
  parseYouTubeList,
  sourceKey,
  sourceLabel,
  statusLabel,
  stepLabel,
  summarizeSources
} from './helpers.js'
import { CSS } from './styles.js'

class ApiError extends Error {
  constructor(info) {
    super(info.message || 'Request failed')
    this.name = 'ApiError'
    this.status = info.status
    this.code = info.code
    this.headRev = info.headRev
  }
}

function createApi(ctx) {
  const request = async (path, options) => {
    try {
      return await ctx.rest(path, options)
    } catch (error) {
      throw new ApiError(parseApiError(error))
    }
  }
  return {
    bootstrap: () => request('/bootstrap'),
    getSettings: () => request('/settings'),
    saveSettings: body => request('/settings', { method: 'PUT', body }),
    resetSettings: () => request('/settings/reset', { method: 'POST', body: {} }),
    revealKey: target => request('/settings/reveal', { method: 'POST', body: { target } }),
    addEntry: entry => request('/batch/entries', { method: 'POST', body: { entry } }),
    deleteEntry: id => request(`/batch/entries/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    reorderBatch: ids => request('/batch/reorder', { method: 'POST', body: { ids } }),
    clearBatch: () => request('/batch/clear', { method: 'POST' }),
    runBatch: () => request('/batch/run', { method: 'POST' }),
    cancelRun: id => request(`/runs/${encodeURIComponent(id)}/cancel`, { method: 'POST' }),
    retryFailed: id => request(`/runs/${encodeURIComponent(id)}/retry-failed`, { method: 'POST' }),
    getLogs: (after, limit = 300) => request(`/logs?after=${encodeURIComponent(after)}&limit=${encodeURIComponent(limit)}`),
    listWorkdocs: () => request('/workdocs'),
    createWorkdoc: body => request('/workdocs', { method: 'POST', body }),
    deleteWorkdoc: id => request(`/workdocs/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    getWorkdoc: (id, revision) =>
      request(`/workdocs/${encodeURIComponent(id)}${revision ? `?revision=${encodeURIComponent(revision)}` : ''}`),
    saveWorkdoc: (id, body) => request(`/workdocs/${encodeURIComponent(id)}`, { method: 'PUT', body }),
    transformWorkdoc: (id, body) => request(`/workdocs/${encodeURIComponent(id)}/transform`, { method: 'POST', body }),
    applyWorkdoc: (id, body) => request(`/workdocs/${encodeURIComponent(id)}/apply`, { method: 'POST', body }),
    getQuickJob: id => request(`/quick/${encodeURIComponent(id)}`),
    cancelQuickJob: id => request(`/quick/${encodeURIComponent(id)}/cancel`, { method: 'POST' })
  }
}

function installStyles(ctx) {
  const existing = document.getElementById('condensekit-desktop-style')
  if (existing) existing.remove()
  const style = document.createElement('style')
  style.id = 'condensekit-desktop-style'
  style.textContent = CSS
  document.head.append(style)
  ctx.onDispose(() => style.remove())
}

function summaryFromDoc(doc) {
  const revisions = Array.isArray(doc?.revisions) ? doc.revisions : []
  const last = revisions.length ? revisions[revisions.length - 1] : null
  return {
    id: doc.id,
    title: doc.title,
    source_kind: doc.source_kind || 'paste',
    source_path: doc.source_path || null,
    head_rev: doc.head_rev,
    created_at: doc.created_at,
    updated_at: doc.updated_at,
    revision_count: revisions.length || 1,
    last_operation: last?.operation || doc.revision?.operation || 'initial'
  }
}

function NewPasteForm({ api, idPrefix, onCreated, onCancel }) {
  const [title, setTitle] = useState('')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function create() {
    if (busy) return
    setError('')
    if (!title.trim()) {
      setError('Enter a title for the paste.')
      return
    }
    if (!text.trim()) {
      setError('Paste or type some text.')
      return
    }
    setBusy(true)
    try {
      const created = await api.createWorkdoc({ title: title.trim(), text })
      setTitle('')
      setText('')
      onCreated(created)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="ck-subcard" role="group" aria-label="New paste">
      {error ? (
        <div className="ck-alert" role="alert" data-kind="error">
          {error}
        </div>
      ) : null}
      <div className="ck-field">
        <label htmlFor={`${idPrefix}-title`}>Paste title</label>
        <input
          id={`${idPrefix}-title`}
          className="ck-input"
          type="text"
          value={title}
          onChange={event => setTitle(event.target.value)}
          placeholder="Untitled"
        />
      </div>
      <div className="ck-field">
        <label htmlFor={`${idPrefix}-text`}>Paste text</label>
        <textarea
          id={`${idPrefix}-text`}
          className="ck-input ck-textarea"
          value={text}
          onChange={event => setText(event.target.value)}
          rows={4}
        />
      </div>
      <div className="ck-row ck-row-wrap">
        <button type="button" className="ck-btn" data-variant="primary" onClick={() => void create()} disabled={busy}>
          {busy ? 'Creating…' : 'Create paste'}
        </button>
        <button type="button" className="ck-btn" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
      </div>
    </div>
  )
}

function SettingsPanel({ api, initialSettings, onSaved, onClose, idPrefix, headingId }) {
  const [draft, setDraft] = useState(() => draftFromSettings(initialSettings))
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [saving, setSaving] = useState(false)
  const [revealed, setRevealed] = useState({})
  const generated = useRef(false)

  useEffect(() => {
    if (!initialSettings) return
    if (!generated.current) {
      generated.current = true
      setDraft(draftFromSettings(initialSettings))
    }
  }, [initialSettings])

  const updateProvider = (id, patch) => {
    setDraft(prev => ({
      ...prev,
      providers: {
        ...prev.providers,
        [id]: { ...prev.providers[id], ...patch }
      }
    }))
  }

  async function reveal(target) {
    setError('')
    try {
      const result = await api.revealKey(target)
      const value = result && typeof result.value === 'string' ? result.value : ''
      setRevealed(prev => ({ ...prev, [target]: value }))
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  async function save() {
    if (saving) return
    setError('')
    setStatus('')
    setSaving(true)
    try {
      const payload = buildSettingsPayload(draft)
      const saved = await api.saveSettings(payload)
      setDraft(draftFromSettings(saved))
      setRevealed({})
      setStatus('Settings saved.')
      if (onSaved) onSaved(saved)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <div className="ck-section-head">
        <h2 id={headingId} className="ck-section-title">
          Settings
        </h2>
        {onClose ? (
          <button type="button" className="ck-btn" data-size="small" onClick={onClose}>
            Close
          </button>
        ) : null}
      </div>
      {error ? (
        <div className="ck-alert" role="alert" data-kind="error">
          {error}
        </div>
      ) : null}
      {status ? (
        <div className="ck-alert" role="status" data-kind="ok">
          {status}
        </div>
      ) : null}
      <div className="ck-settings-grid">
        <div className="ck-field ck-settings-wide">
          <label htmlFor={`${idPrefix}-active-provider`}>Active provider</label>
          <select
            id={`${idPrefix}-active-provider`}
            className="ck-input"
            value={draft.active_provider}
            onChange={event => setDraft(prev => ({ ...prev, active_provider: event.target.value }))}
          >
            {PROVIDER_IDS.map(id => (
              <option key={id} value={id}>
                {draft.providers[id]?.label || id} ({id})
              </option>
            ))}
          </select>
        </div>

        {PROVIDER_IDS.map(id => {
          const profile = draft.providers[id]
          const active = draft.active_provider === id
          const keyStatusId = `${idPrefix}-${id}-key-status`
          return (
            <fieldset key={id} className="ck-provider-card">
              <legend>
                {profile.label || id} {active ? '· active' : '· inactive'}
              </legend>
              <div className="ck-field">
                <label htmlFor={`${idPrefix}-${id}-label`}>Label</label>
                <input
                  id={`${idPrefix}-${id}-label`}
                  className="ck-input"
                  type="text"
                  value={profile.label}
                  onChange={event => updateProvider(id, { label: event.target.value })}
                />
              </div>
              <div className="ck-field">
                <label htmlFor={`${idPrefix}-${id}-base-url`}>Base URL</label>
                <input
                  id={`${idPrefix}-${id}-base-url`}
                  className="ck-input ck-mono"
                  type="text"
                  value={profile.base_url}
                  onChange={event => updateProvider(id, { base_url: event.target.value })}
                  spellCheck={false}
                />
              </div>
              <div className="ck-field">
                <label htmlFor={`${idPrefix}-${id}-model`}>Model ID</label>
                <input
                  id={`${idPrefix}-${id}-model`}
                  className="ck-input ck-mono"
                  type="text"
                  value={profile.model_id}
                  onChange={event => updateProvider(id, { model_id: event.target.value })}
                  spellCheck={false}
                />
                <span className="ck-field-hint">
                  {id === 'openrouter' ? 'Vendor-prefixed with a slash, e.g. vendor/model.' : 'Bare model identifier without a slash.'}
                </span>
              </div>
              <div className="ck-field">
                <label htmlFor={`${idPrefix}-${id}-key`}>API key (write-only)</label>
                <input
                  id={`${idPrefix}-${id}-key`}
                  className="ck-input ck-mono"
                  type="password"
                  autoComplete="new-password"
                  spellCheck={false}
                  value={profile.api_key}
                  placeholder={profile.api_key_present ? profile.api_key_masked || 'Stored key' : 'No key stored'}
                  onChange={event =>
                    updateProvider(id, {
                      api_key: event.target.value,
                      clear_api_key: event.target.value ? false : profile.clear_api_key
                    })
                  }
                  aria-describedby={keyStatusId}
                />
                <span id={keyStatusId} className="ck-field-hint">
                  {profile.clear_api_key
                    ? 'Stored key will be cleared on save.'
                    : profile.api_key_present
                      ? `Stored: ${profile.api_key_masked || 'present'}`
                      : 'No key stored for this provider.'}
                </span>
              </div>
              <div className="ck-row ck-row-wrap">
                <label className="ck-check-row">
                  <input
                    type="checkbox"
                    checked={profile.clear_api_key}
                    disabled={!profile.api_key_present}
                    onChange={event =>
                      updateProvider(id, {
                        clear_api_key: event.target.checked,
                        api_key: event.target.checked ? '' : profile.api_key
                      })
                    }
                  />
                  Clear stored key
                </label>
                <button
                  type="button"
                  className="ck-btn"
                  data-size="small"
                  disabled={!profile.api_key_present}
                  onClick={() => void reveal(id)}
                >
                  Reveal key
                </button>
              </div>
              {Object.prototype.hasOwnProperty.call(revealed, id) ? (
                <div className="ck-reveal" aria-live="polite">
                  <span>Revealed:</span>
                  <span className="ck-secret-value">{revealed[id] || '(empty)'}</span>
                </div>
              ) : null}
            </fieldset>
          )
        })}

        <div className="ck-field">
          <label htmlFor={`${idPrefix}-context`}>Context window (tokens)</label>
          <input
            id={`${idPrefix}-context`}
            className="ck-input"
            type="number"
            min="4096"
            max="1000000"
            step="1"
            value={draft.context_window_tokens}
            onChange={event => setDraft(prev => ({ ...prev, context_window_tokens: event.target.value }))}
          />
        </div>
        <div className="ck-field">
          <label htmlFor={`${idPrefix}-tolerance`}>Ratio tolerance (%)</label>
          <input
            id={`${idPrefix}-tolerance`}
            className="ck-input"
            type="number"
            min="5"
            max="50"
            step="1"
            value={draft.ratio_tolerance_pct}
            onChange={event => setDraft(prev => ({ ...prev, ratio_tolerance_pct: event.target.value }))}
          />
        </div>
        <div className="ck-field">
          <label htmlFor={`${idPrefix}-retries`}>Max ratio retries</label>
          <input
            id={`${idPrefix}-retries`}
            className="ck-input"
            type="number"
            min="0"
            max="5"
            step="1"
            value={draft.max_ratio_retries}
            onChange={event => setDraft(prev => ({ ...prev, max_ratio_retries: event.target.value }))}
          />
        </div>
        <div className="ck-field">
          <label htmlFor={`${idPrefix}-timeout`}>Request timeout (seconds)</label>
          <input
            id={`${idPrefix}-timeout`}
            className="ck-input"
            type="number"
            min="10"
            max="600"
            step="1"
            value={draft.request_timeout_sec}
            onChange={event => setDraft(prev => ({ ...prev, request_timeout_sec: event.target.value }))}
          />
        </div>
        <div className="ck-field ck-settings-wide">
          <label htmlFor={`${idPrefix}-hermes`}>Hermes command</label>
          <input
            id={`${idPrefix}-hermes`}
            className="ck-input ck-mono"
            type="text"
            value={draft.hermes_command}
            onChange={event => setDraft(prev => ({ ...prev, hermes_command: event.target.value }))}
            spellCheck={false}
          />
        </div>
        <div className="ck-subcard ck-settings-wide">
          <div className="ck-field">
            <label htmlFor={`${idPrefix}-exa-key`}>Exa API key (write-only, optional)</label>
            <input
              id={`${idPrefix}-exa-key`}
              className="ck-input ck-mono"
              type="password"
              autoComplete="new-password"
              spellCheck={false}
              value={draft.exa_api_key}
              placeholder={draft.exa_api_key_present ? draft.exa_api_key_masked || 'Stored key' : 'No Exa key stored'}
              onChange={event =>
                setDraft(prev => ({
                  ...prev,
                  exa_api_key: event.target.value,
                  clear_exa_api_key: event.target.value ? false : prev.clear_exa_api_key
                }))
              }
              aria-describedby={`${idPrefix}-exa-key-status`}
            />
            <span id={`${idPrefix}-exa-key-status`} className="ck-field-hint">
              {draft.clear_exa_api_key
                ? 'Stored Exa key will be cleared on save.'
                : draft.exa_api_key_present
                  ? `Stored: ${draft.exa_api_key_masked || 'present'}`
                  : 'No Exa key stored. Direct fetching is used instead.'}
            </span>
          </div>
          <div className="ck-row ck-row-wrap">
            <label className="ck-check-row">
              <input
                type="checkbox"
                checked={draft.clear_exa_api_key}
                disabled={!draft.exa_api_key_present}
                onChange={event =>
                  setDraft(prev => ({
                    ...prev,
                    clear_exa_api_key: event.target.checked,
                    exa_api_key: event.target.checked ? '' : prev.exa_api_key
                  }))
                }
              />
              Clear stored Exa key
            </label>
            <button
              type="button"
              className="ck-btn"
              data-size="small"
              disabled={!draft.exa_api_key_present}
              onClick={() => void reveal('exa')}
            >
              Reveal key
            </button>
          </div>
          {Object.prototype.hasOwnProperty.call(revealed, 'exa') ? (
            <div className="ck-reveal" aria-live="polite">
              <span>Revealed:</span>
              <span className="ck-secret-value">{revealed.exa || '(empty)'}</span>
            </div>
          ) : null}
        </div>
      </div>
      <div className="ck-row ck-row-wrap">
        <button type="button" className="ck-btn" data-variant="primary" onClick={() => void save()} disabled={saving}>
          {saving ? 'Saving…' : 'Save settings'}
        </button>
        {onClose ? (
          <button type="button" className="ck-btn" onClick={onClose} disabled={saving}>
            Cancel
          </button>
        ) : null}
      </div>
    </>
  )
}

function SettingsPage({ ctx }) {
  const api = useMemo(() => createApi(ctx), [ctx])
  const [settings, setSettings] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      setLoading(true)
      setError('')
      try {
        const data = await api.getSettings()
        if (!cancelled) setSettings(data)
      } catch (err) {
        if (!cancelled) setError(errorMessage(err))
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [api])

  return (
    <div className="ck-root ck-settings-page">
      {loading ? (
        <div className="ck-status-line" role="status" aria-live="polite">
          Loading settings…
        </div>
      ) : null}
      {error ? (
        <div className="ck-alert" role="alert" data-kind="error">
          {error}
        </div>
      ) : null}
      {settings ? (
        <section className="ck-section" aria-labelledby="ck-settings-page-title">
          <SettingsPanel
            api={api}
            initialSettings={settings}
            onSaved={saved => setSettings(saved)}
            idPrefix="ck-settings-page"
            headingId="ck-settings-page-title"
          />
        </section>
      ) : null}
    </div>
  )
}

function BatchComposer({ ctx, api, boot, workdocs, setWorkdocs, refreshWorkdocs, editingLocked, onBatch }) {
  const [sources, setSources] = useState([])
  const [urlText, setUrlText] = useState('')
  const [youtubeText, setYoutubeText] = useState('')
  const [workdocId, setWorkdocId] = useState('')
  const [operation, setOperation] = useState('summarize')
  const [ratios, setRatios] = useState(['10x'])
  const [wordTarget, setWordTarget] = useState('')
  const [analyze, setAnalyze] = useState(false)
  const [language, setLanguage] = useState('auto')
  const [instructions, setInstructions] = useState('')
  const [destinationFolder, setDestinationFolder] = useState(null)
  const [grantedFolders, setGrantedFolders] = useState([])
  const [browseFolderId, setBrowseFolderId] = useState('')
  const [listings, setListings] = useState({})
  const [checkedPaths, setCheckedPaths] = useState([])
  const [filesError, setFilesError] = useState('')
  const [composerError, setComposerError] = useState('')
  const [composerStatus, setComposerStatus] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [showNewPaste, setShowNewPaste] = useState(false)
  const hydrated = useRef(false)
  const destinationRestored = useRef(false)

  const extensions = useMemo(() => normalizeExtensions(boot?.extensions), [boot?.extensions])
  const activeFolder = grantedFolders.find(folder => folder.id === browseFolderId) || null
  const activeListing = activeFolder ? listings[activeFolder.id] : null
  const eligibleFiles = useMemo(() => {
    const entries = activeListing?.entries || []
    return entries.filter(entry => !entry.isDirectory && isEligibleSourceFile(entry.name, extensions))
  }, [activeListing, extensions])
  const parsedUrls = useMemo(() => parseUrlList(urlText), [urlText])
  const parsedYouTube = useMemo(() => parseYouTubeList(youtubeText), [youtubeText])
  const parsedWord = useMemo(() => parseWordTarget(wordTarget), [wordTarget])
  const selectedWorkdoc = workdocs.find(doc => doc.id === workdocId) || null
  const hasWorkdoc = Boolean(workdocId)
  const allowedOps = allowedOperationsFor(hasWorkdoc)
  const activeListingLoading = Boolean(activeListing?.loading)

  // Restore the PRD's last-used selections once. Later polls must never overwrite
  // what the user is currently typing.
  useEffect(() => {
    if (hydrated.current || !boot?.settings) return
    hydrated.current = true
    const settings = boot.settings
    if (Array.isArray(settings.last_ratios)) {
      const allowed = new Set(TARGET_RATIOS.map(option => option.value))
      const restored = settings.last_ratios.map(value => `${value}x`).filter(value => allowed.has(value))
      if (restored.length) setRatios(restored)
    }
    if (Number.isInteger(settings.last_words_target) && settings.last_words_target >= 20) {
      setWordTarget(String(settings.last_words_target))
    } else {
      setWordTarget('')
    }
    if (typeof settings.last_web_url === 'string') setUrlText(settings.last_web_url)
    if (typeof settings.last_youtube_url === 'string') setYoutubeText(settings.last_youtube_url)
  }, [boot])

  useEffect(() => {
    if (destinationRestored.current || !boot?.settings?.last_folder || !grantedFolders.length) return
    const match = grantedFolders.find(folder => folder.path === boot.settings.last_folder)
    if (match) {
      destinationRestored.current = true
      setDestinationFolder(match)
    }
  }, [boot, grantedFolders])

  function persistSetting(patch) {
    void api.saveSettings(patch).catch(() => {
      // Selection persistence is best-effort; a later Settings save will not reset it.
    })
  }

  useEffect(() => {
    if (hasWorkdoc && (operation === 'translate' || operation === 'proofread')) {
      setOperation('summarize')
    }
  }, [hasWorkdoc, operation])

  const loadFolder = useCallback(
    async folder => {
      if (!folder) return
      setListings(prev => ({
        ...prev,
        [folder.id]: { loading: true, error: '', entries: [], truncated: false }
      }))
      try {
        const result = await ctx.files.list(folder.id, '')
        if (!result || !result.ok) {
          throw new Error(result?.message || result?.error || 'Could not list folder')
        }
        setListings(prev => ({
          ...prev,
          [folder.id]: {
            loading: false,
            error: '',
            entries: Array.isArray(result.entries) ? result.entries : [],
            truncated: Boolean(result.truncated)
          }
        }))
      } catch (err) {
        setListings(prev => ({
          ...prev,
          [folder.id]: {
            loading: false,
            error: errorMessage(err) || 'Could not list folder',
            entries: [],
            truncated: false
          }
        }))
      }
    },
    [ctx]
  )

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const folders = await ctx.files.folders()
        if (cancelled) return
        const list = Array.isArray(folders) ? folders : []
        setGrantedFolders(list)
        if (list.length) {
          setBrowseFolderId(list[0].id)
          void loadFolder(list[0])
        }
      } catch (err) {
        if (!cancelled) setFilesError(errorMessage(err))
      }
    })()
    return () => {
      cancelled = true
    }
  }, [ctx, loadFolder])

  function rememberFolder(folder) {
    if (!folder || !folder.id) return
    setGrantedFolders(prev => {
      const exists = prev.some(item => item.id === folder.id)
      if (exists) return prev.map(item => (item.id === folder.id ? folder : item))
      return [...prev, folder]
    })
  }

  async function grantFolder() {
    setFilesError('')
    try {
      const result = await ctx.files.requestFolder()
      if (!result || !result.ok) {
        setFilesError(result?.message || result?.error || 'Could not grant folder')
        return
      }
      if (!result.folder) return
      rememberFolder(result.folder)
      persistSetting({ last_folder: result.folder.path })
      setBrowseFolderId(result.folder.id)
      setCheckedPaths([])
      void loadFolder(result.folder)
    } catch (err) {
      setFilesError(errorMessage(err))
    }
  }

  async function refreshFolders() {
    setFilesError('')
    try {
      const folders = await ctx.files.folders()
      const list = Array.isArray(folders) ? folders : []
      setGrantedFolders(list)
      const current = list.find(folder => folder.id === browseFolderId) || list[0] || null
      if (current) {
        setBrowseFolderId(current.id)
        void loadFolder(current)
      } else {
        setBrowseFolderId('')
        setCheckedPaths([])
      }
    } catch (err) {
      setFilesError(errorMessage(err))
    }
  }

  async function chooseDestination() {
    setFilesError('')
    try {
      const result = await ctx.files.requestFolder()
      if (!result || !result.ok) {
        setFilesError(result?.message || result?.error || 'Could not grant destination folder')
        return
      }
      if (!result.folder) return
      rememberFolder(result.folder)
      persistSetting({ last_folder: result.folder.path })
      setDestinationFolder(result.folder)
    } catch (err) {
      setFilesError(errorMessage(err))
    }
  }

  function useFolderAsDestination(folder) {
    rememberFolder(folder)
    persistSetting({ last_folder: folder.path })
    setDestinationFolder(folder)
  }

  function addSources(nextSources) {
    if (!nextSources || !nextSources.length) return
    setSources(prev => {
      const known = new Set(prev.map(sourceKey))
      const result = [...prev]
      for (const source of nextSources) {
        const key = sourceKey(source)
        if (!known.has(key)) {
          known.add(key)
          result.push(source)
        }
      }
      return result
    })
  }

  function addSelectedFiles() {
    if (!activeFolder || !checkedPaths.length) return
    addSources(checkedPaths.map(rel => ({ kind: 'file', path: joinFolderPath(activeFolder.path, rel) })))
    setCheckedPaths([])
  }

  function addWholeFolder() {
    if (!activeFolder) return
    addSources([{ kind: 'folder', path: activeFolder.path }])
  }

  function toggleRatio(value) {
    const next = ratios.includes(value) ? ratios.filter(item => item !== value) : [...ratios, value]
    setRatios(next)
    persistSetting({ last_ratios: next.map(tag => Number.parseInt(tag, 10)).sort((a, b) => a - b) })
  }

  function changeWordTarget(value) {
    setWordTarget(value)
    const parsed = parseWordTarget(value)
    if (!parsed.error && parsed.value !== null) persistSetting({ last_words_target: parsed.value })
  }

  async function handlePasteCreated(created) {
    const summary = summaryFromDoc(created)
    setWorkdocs(prev => [summary, ...prev.filter(doc => doc.id !== summary.id)])
    setWorkdocId(created.id)
    setShowNewPaste(false)
    setComposerStatus(`Created paste "${created.title}".`)
    void refreshWorkdocs()
  }

  async function addToBatch() {
    if (submitting) return
    setComposerError('')
    setComposerStatus('')
    let entry
    try {
      if (editingLocked) {
        throw new ValidationError('A batch is running; finish or cancel it before editing the batch.')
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
        destination: destinationFolder?.path || ''
      })
    } catch (err) {
      setComposerError(errorMessage(err))
      return
    }
    setSubmitting(true)
    try {
      const result = await api.addEntry(entry)
      if (result?.batch) onBatch(result.batch)
      setSources([])
      setUrlText('')
      setYoutubeText('')
      setWorkdocId('')
      setCheckedPaths([])
      setComposerStatus(
        `Added ${operationLabel(entry.operation)} entry with ${entry.sources.length} source${
          entry.sources.length === 1 ? '' : 's'
        } to the batch.`
      )
    } catch (err) {
      setComposerError(errorMessage(err))
    } finally {
      setSubmitting(false)
    }
  }

  const workdocNeedsDestination =
    hasWorkdoc && ['summarize', 'analyze', 'research'].includes(operation)
  const webNeedsDestination = Boolean(urlText.trim() || youtubeText.trim())
  const destinationRequired = operation === 'research' || workdocNeedsDestination || webNeedsDestination

  return (
    <section className="ck-section" aria-labelledby="ck-composer-title">
      <div className="ck-section-head">
        <h2 id="ck-composer-title" className="ck-section-title">
          Batch composer
        </h2>
        <span className="ck-muted">
          Entries run sequentially; files, URLs, YouTube and pastes can share one entry.
        </span>
      </div>
      {editingLocked ? (
        <div className="ck-alert" data-kind="warn">
          A batch is running. Queue editing and adding entries are locked until it finishes or is cancelled.
        </div>
      ) : null}
      {composerError ? (
        <div className="ck-alert" role="alert" data-kind="error">
          {composerError}
        </div>
      ) : null}
      <div className="ck-status-line" role="status" aria-live="polite">
        {composerStatus}
      </div>

      <div className="ck-composer-grid">
        <div className="ck-stack">
          <h3 className="ck-subhead">Local files and folders</h3>
          {filesError ? (
            <div className="ck-alert" role="alert" data-kind="error">
              {filesError}
            </div>
          ) : null}
          <div className="ck-row ck-row-wrap">
            <button type="button" className="ck-btn" onClick={() => void grantFolder()}>
              Grant folder…
            </button>
            <button type="button" className="ck-btn" onClick={() => void refreshFolders()}>
              Refresh folders
            </button>
          </div>
          {grantedFolders.length === 0 ? (
            <p className="ck-muted">No folders granted yet. Grant a folder to browse its immediate source files.</p>
          ) : (
            <div className="ck-folder-list">
              {grantedFolders.map(folder => (
                <div
                  key={folder.id}
                  className="ck-folder-row"
                  data-active={folder.id === browseFolderId ? 'true' : 'false'}
                >
                  <div className="ck-folder-info">
                    <strong>{folder.name}</strong>
                    <span className="ck-mono ck-muted">{folder.path}</span>
                  </div>
                  <div className="ck-row ck-row-wrap">
                    <button
                      type="button"
                      className="ck-btn"
                      data-size="small"
                      onClick={() => {
                        setBrowseFolderId(folder.id)
                        setCheckedPaths([])
                        void loadFolder(folder)
                      }}
                    >
                      Browse
                    </button>
                    <button
                      type="button"
                      className="ck-btn"
                      data-size="small"
                      onClick={() => addSources([{ kind: 'folder', path: folder.path }])}
                    >
                      Add recipe
                    </button>
                    <button type="button" className="ck-btn" data-size="small" onClick={() => useFolderAsDestination(folder)}>
                      Use as destination
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {activeFolder ? (
            <div className="ck-subcard">
              <div className="ck-row ck-row-between ck-row-wrap">
                <span className="ck-subhead">Immediate files in {activeFolder.name}</span>
                <div className="ck-row ck-row-wrap">
                  <button
                    type="button"
                    className="ck-btn"
                    data-size="small"
                    onClick={() => void loadFolder(activeFolder)}
                    disabled={activeListingLoading}
                  >
                    {activeListingLoading ? 'Loading…' : 'Refresh listing'}
                  </button>
                  <button
                    type="button"
                    className="ck-btn"
                    data-size="small"
                    onClick={addWholeFolder}
                    title={`Add folder recipe: ${activeFolder.path}`}
                  >
                    Add whole folder
                  </button>
                </div>
              </div>
              {activeListing?.error ? (
                <div className="ck-alert" role="alert" data-kind="error">
                  {activeListing.error}
                </div>
              ) : null}
              {activeListingLoading ? (
                <p className="ck-muted">Listing folder…</p>
              ) : eligibleFiles.length === 0 ? (
                <p className="ck-muted">No eligible immediate source files found.</p>
              ) : (
                <div className="ck-file-list" role="group" aria-label={`Files in ${activeFolder.name}`}>
                  {eligibleFiles.map(file => {
                    const checked = checkedPaths.includes(file.path)
                    const checkboxId = `ck-file-${activeFolder.id}-${file.path.replace(/[^A-Za-z0-9_-]/g, '_')}`
                    return (
                      <label key={file.path} className="ck-check-row" htmlFor={checkboxId}>
                        <input
                          id={checkboxId}
                          type="checkbox"
                          checked={checked}
                          onChange={event =>
                            setCheckedPaths(prev =>
                              event.target.checked ? [...prev, file.path] : prev.filter(item => item !== file.path)
                            )
                          }
                        />
                        <span>{file.name}</span>
                      </label>
                    )
                  })}
                </div>
              )}
              {activeListing?.truncated ? (
                <p className="ck-field-hint">Listing was truncated by the host; only the shown files are selectable.</p>
              ) : null}
              <div className="ck-row ck-row-wrap">
                <button
                  type="button"
                  className="ck-btn"
                  data-size="small"
                  onClick={addSelectedFiles}
                  disabled={!checkedPaths.length}
                >
                  Add selected files ({checkedPaths.length})
                </button>
                <button
                  type="button"
                  className="ck-btn"
                  data-size="small"
                  onClick={() => setCheckedPaths(eligibleFiles.map(file => file.path))}
                  disabled={!eligibleFiles.length}
                >
                  Select all
                </button>
                <button
                  type="button"
                  className="ck-btn"
                  data-size="small"
                  onClick={() => setCheckedPaths([])}
                  disabled={!checkedPaths.length}
                >
                  Clear selection
                </button>
              </div>
            </div>
          ) : null}
        </div>

        <div className="ck-stack">
          <h3 className="ck-subhead">Web, YouTube and destination</h3>
          <div className="ck-field">
            <label htmlFor="ck-urls">Web URLs</label>
            <textarea
              id="ck-urls"
              className="ck-input ck-textarea"
              value={urlText}
              onChange={event => setUrlText(event.target.value)}
              onBlur={() => persistSetting({ last_web_url: urlText })}
              placeholder="https://example.com/article"
              rows={2}
              aria-describedby="ck-urls-hint"
            />
            <span id="ck-urls-hint" className="ck-field-hint">
              {parsedUrls.urls.length} URL{parsedUrls.urls.length === 1 ? '' : 's'} ready
              {parsedUrls.invalid.length ? ` · invalid: ${parsedUrls.invalid.join(', ')}` : ''}
            </span>
          </div>
          <div className="ck-field">
            <label htmlFor="ck-youtube">YouTube URLs or video IDs</label>
            <textarea
              id="ck-youtube"
              className="ck-input ck-textarea"
              value={youtubeText}
              onChange={event => setYoutubeText(event.target.value)}
              onBlur={() => persistSetting({ last_youtube_url: youtubeText })}
              placeholder="https://www.youtube.com/watch?v=… or 11-character ID"
              rows={2}
              aria-describedby="ck-youtube-hint"
            />
            <span id="ck-youtube-hint" className="ck-field-hint">
              {parsedYouTube.refs.length} YouTube input{parsedYouTube.refs.length === 1 ? '' : 's'} ready
              {parsedYouTube.invalid.length ? ` · invalid: ${parsedYouTube.invalid.join(', ')}` : ''}
            </span>
          </div>
          <div className="ck-field">
            <span className="ck-label">
              Destination folder{destinationRequired ? ' *' : ' (optional)'}
            </span>
            <div className="ck-row ck-row-wrap">
              <button type="button" className="ck-btn" onClick={() => void chooseDestination()}>
                {destinationFolder ? 'Change destination…' : 'Choose destination…'}
              </button>
              {destinationFolder ? (
                <button
                  type="button"
                  className="ck-btn"
                  data-size="small"
                  onClick={() => setDestinationFolder(null)}
                >
                  Clear
                </button>
              ) : null}
            </div>
            <span className="ck-mono ck-muted" aria-live="polite">
              {destinationFolder ? destinationFolder.path : 'No destination folder selected.'}
            </span>
            <span className="ck-field-hint">
              Required for web/YouTube captures, research, and paste files. Local files without a destination write beside the source.
            </span>
          </div>
        </div>
      </div>

      <div className="ck-subcard">
        <div className="ck-row ck-row-between ck-row-wrap">
          <div className="ck-field ck-stack-grow">
            <label htmlFor="ck-composer-workdoc">Paste working document</label>
            <select
              id="ck-composer-workdoc"
              className="ck-input"
              value={workdocId}
              onChange={event => setWorkdocId(event.target.value)}
            >
              <option value="">No paste selected</option>
              {workdocs.map(doc => (
                <option key={doc.id} value={doc.id}>
                  {doc.title} · {doc.head_rev}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            className="ck-btn"
            onClick={() => setShowNewPaste(prev => !prev)}
            disabled={submitting}
          >
            {showNewPaste ? 'Close new paste' : 'New paste'}
          </button>
        </div>
        {showNewPaste ? (
          <NewPasteForm
            api={api}
            idPrefix="ck-composer-newpaste"
            onCreated={created => void handlePasteCreated(created)}
            onCancel={() => setShowNewPaste(false)}
          />
        ) : null}
        {workdocs.length === 0 && !showNewPaste ? (
          <p className="ck-muted">No paste documents yet. Use New paste to create one.</p>
        ) : null}
      </div>

      <div className="ck-subcard">
        <div className="ck-row ck-row-between ck-row-wrap">
          <h3 className="ck-subhead">Sources in this entry</h3>
          {sources.length ? (
            <button type="button" className="ck-btn" data-size="small" onClick={() => setSources([])}>
              Clear local sources
            </button>
          ) : null}
        </div>
        {sources.length === 0 && !workdocId && !urlText.trim() && !youtubeText.trim() ? (
          <p className="ck-muted">
            No sources selected yet. Add files or a whole folder, enter URLs/YouTube inputs, or choose a paste document.
          </p>
        ) : (
          <div className="ck-source-chips">
            {sources.map(source => (
              <span key={sourceKey(source)} className="ck-source-chip">
                <span title={source.path || source.url || source.ref}>{sourceLabel(source)}</span>
                <button
                  type="button"
                  className="ck-x"
                  aria-label={`Remove ${sourceLabel(source)}`}
                  onClick={() => setSources(prev => prev.filter(item => sourceKey(item) !== sourceKey(source)))}
                >
                  ×
                </button>
              </span>
            ))}
            {parsedUrls.urls.map(url => (
              <span key={`url:${url}`} className="ck-source-chip">
                <span title={url}>{url}</span>
              </span>
            ))}
            {parsedYouTube.refs.map(ref => (
              <span key={`youtube:${ref}`} className="ck-source-chip">
                <span title={ref}>{sourceLabel({ kind: 'youtube', ref })}</span>
              </span>
            ))}
            {selectedWorkdoc ? (
              <span className="ck-source-chip">
                <span>Paste: {selectedWorkdoc.title}</span>
                <button
                  type="button"
                  className="ck-x"
                  aria-label={`Remove paste ${selectedWorkdoc.title}`}
                  onClick={() => setWorkdocId('')}
                >
                  ×
                </button>
              </span>
            ) : null}
          </div>
        )}
      </div>

      <div className="ck-composer-grid">
        <div className="ck-stack">
          <div className="ck-field">
            <label htmlFor="ck-operation">Operation</label>
            <select
              id="ck-operation"
              className="ck-input"
              value={operation}
              onChange={event => setOperation(event.target.value)}
            >
              {allowedOps.map(id => (
                <option key={id} value={id}>
                  {operationLabel(id)}
                </option>
              ))}
            </select>
            {hasWorkdoc ? (
              <span className="ck-field-hint">
                Paste sources support Summarize, Analyze, Research and Suggest topics here. Quick Translate/Proofread live in the paste editor.
              </span>
            ) : null}
          </div>

          {operation === 'summarize' ? (
            <div className="ck-subcard">
              <span className="ck-label">Length targets</span>
              <div className="ck-target-row">
                {TARGET_RATIOS.map(item => (
                  <label key={item.value} className="ck-check-row">
                    <input
                      type="checkbox"
                      checked={ratios.includes(item.value)}
                      onChange={() => toggleRatio(item.value)}
                    />
                    {item.label}
                  </label>
                ))}
              </div>
              <div className="ck-field">
                <label htmlFor="ck-word-target">Word target (0 = off, or 20–10000)</label>
                <input
                  id="ck-word-target"
                  className="ck-input"
                  type="number"
                  min="0"
                  max="10000"
                  step="1"
                  value={wordTarget}
                  onChange={event => changeWordTarget(event.target.value)}
                  placeholder="0"
                />
                {parsedWord.error ? <span className="ck-field-hint">{parsedWord.error}</span> : null}
              </div>
              <label className="ck-check-row">
                <input type="checkbox" checked={analyze} onChange={event => setAnalyze(event.target.checked)} />
                Intelligence analysis
              </label>
            </div>
          ) : null}

          {operation === 'translate' ? (
            <div className="ck-field">
              <label htmlFor="ck-translate-language">Translate to</label>
              <select
                id="ck-translate-language"
                className="ck-input"
                value={language}
                onChange={event => setLanguage(event.target.value)}
              >
                {LANGUAGES.map(item => (
                  <option key={item.value} value={item.value}>
                    {item.value === 'auto' ? 'Auto-detect' : item.label}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          {operation === 'research' ? (
            <div className="ck-field">
              <label htmlFor="ck-research-instructions">Research instructions *</label>
              <textarea
                id="ck-research-instructions"
                className="ck-input ck-textarea"
                value={instructions}
                onChange={event => setInstructions(event.target.value)}
                placeholder="What should the deep research investigate?"
                rows={3}
              />
              <span className="ck-field-hint">Deep research requires instructions and a destination folder.</span>
            </div>
          ) : null}

          {operation === 'proofread' ? (
            <p className="ck-muted">Corrects spelling, grammar and punctuation in the text's own language(s).</p>
          ) : null}
          {operation === 'analyze' ? (
            <p className="ck-muted">Runs the intelligence-analysis skill via Hermes on each source.</p>
          ) : null}
          {operation === 'suggest' ? (
            <p className="ck-muted">Suggests 3–5 numbered research questions without starting research.</p>
          ) : null}
        </div>

        <div className="ck-stack">
          <div className="ck-field">
            <span className="ck-label">Entry summary</span>
            <div className="ck-kv">
              <span>Operation: {operationLabel(operation)}</span>
              <span>
                Targets:{' '}
                {formatEntryTargets({
                  operation,
                  targets: parsedWord.tag ? [...ratios, parsedWord.tag] : ratios,
                  analyze,
                  language
                })}
              </span>
              <span>Destination: {destinationFolder ? destinationFolder.path : 'source folder / none'}</span>
            </div>
          </div>
          <div className="ck-row ck-row-wrap">
            <button
              type="button"
              className="ck-btn"
              data-variant="primary"
              onClick={() => void addToBatch()}
              disabled={submitting || editingLocked}
            >
              {submitting ? 'Adding…' : 'Add to batch'}
            </button>
          </div>
          <p className="ck-field-hint">
            Valid combinations are checked here and again by the backend. Server validation errors stay visible above.
          </p>
        </div>
      </div>
    </section>
  )
}

function QueuePanel({ api, entries, editingLocked, onBatch }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function reorder(entryId, direction) {
    if (busy) return
    const index = entries.findIndex(entry => entry.id === entryId)
    const target = direction === 'up' ? index - 1 : index + 1
    if (index < 0 || target < 0 || target >= entries.length) return
    const ids = entries.map(entry => entry.id)
    const [moving] = ids.splice(index, 1)
    ids.splice(target, 0, moving)
    setBusy(true)
    setError('')
    try {
      const result = await api.reorderBatch(ids)
      if (result?.batch) onBatch(result.batch)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  async function remove(entryId) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const result = await api.deleteEntry(entryId)
      if (result?.batch) onBatch(result.batch)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  async function clear() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const result = await api.clearBatch()
      if (result?.batch) onBatch(result.batch)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const locked = editingLocked || busy

  return (
    <section className="ck-section" aria-labelledby="ck-queue-title">
      <div className="ck-section-head">
        <h2 id="ck-queue-title" className="ck-section-title">
          Batch queue
        </h2>
        <div className="ck-row ck-row-wrap">
          <span className="ck-chip">{entries.length} entr{entries.length === 1 ? 'y' : 'ies'}</span>
          <button
            type="button"
            className="ck-btn"
            data-size="small"
            data-variant="danger"
            onClick={() => void clear()}
            disabled={!entries.length || locked}
          >
            Clear queue
          </button>
        </div>
      </div>
      {error ? (
        <div className="ck-alert" role="alert" data-kind="error">
          {error}
        </div>
      ) : null}
      {entries.length === 0 ? (
        <div className="ck-empty">The batch queue is empty. Build an entry above.</div>
      ) : (
        <div className="ck-queue-list">
          {entries.map((entry, index) => {
            const summary = summarizeSources(entry.sources)
            return (
              <article key={entry.id} className="ck-entry">
                <div className="ck-entry-head">
                  <div className="ck-stack-grow">
                    <div className="ck-entry-title">
                      {index + 1}. {operationLabel(entry.operation)}
                    </div>
                    <div className="ck-entry-meta">
                      <span>{summary.text}</span>
                      <span>Targets: {formatEntryTargets(entry)}</span>
                      {entry.destination ? <span className="ck-mono">Dest: {entry.destination}</span> : null}
                    </div>
                  </div>
                  <div className="ck-row">
                    <button
                      type="button"
                      className="ck-btn"
                      data-size="small"
                      aria-label={`Move ${operationLabel(entry.operation)} entry up`}
                      disabled={locked || index === 0}
                      onClick={() => void reorder(entry.id, 'up')}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="ck-btn"
                      data-size="small"
                      aria-label={`Move ${operationLabel(entry.operation)} entry down`}
                      disabled={locked || index === entries.length - 1}
                      onClick={() => void reorder(entry.id, 'down')}
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      className="ck-btn"
                      data-size="small"
                      data-variant="danger"
                      onClick={() => void remove(entry.id)}
                      disabled={locked}
                    >
                      Remove
                    </button>
                  </div>
                </div>
                {summary.labels.length ? (
                  <div className="ck-source-list" aria-label="Sources">
                    {summary.labels.map((label, labelIndex) => (
                      <span key={`${entry.id}-${labelIndex}`} className="ck-source-pill" title={label}>
                        {label}
                      </span>
                    ))}
                  </div>
                ) : null}
                {entry.operation === 'research' && entry.instructions ? (
                  <div className="ck-message">Instructions: {entry.instructions}</div>
                ) : null}
                {entry.operation === 'translate' ? (
                  <div className="ck-message">Language: {languageLabel(entry.language)}</div>
                ) : null}
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
}

function RunPanel({ run, activeRun, runBusy, onRetry, onReveal }) {
  const failed = run && Array.isArray(run.items) ? run.items.filter(item => item.status === 'error').length : run?.counts?.failed || 0
  const counts = run?.counts || {}
  const hasActive = Boolean(activeRun)

  return (
    <section className="ck-section" aria-labelledby="ck-run-title">
      <div className="ck-section-head">
        <h2 id="ck-run-title" className="ck-section-title">
          Run results
        </h2>
        <div className="ck-row ck-row-wrap">
          {run ? (
            <span className="ck-chip" data-tone={run.status === 'failed' ? 'error' : run.status === 'running' ? 'accent' : run.status === 'completed' ? 'ok' : undefined}>
              {statusLabel(run.status)}
            </span>
          ) : null}
          <button
            type="button"
            className="ck-btn"
            data-size="small"
            onClick={() => run && onRetry(run.id)}
            disabled={!run || hasActive || runBusy || failed === 0}
            title={failed === 0 ? 'No failed items in this run' : 'Re-queue failed items and start a new run'}
          >
            Retry failed{failed ? ` (${failed})` : ''}
          </button>
        </div>
      </div>
      {!run ? (
        <div className="ck-empty">No batch run yet. Add entries to the queue and press Run batch.</div>
      ) : (
        <>
          <div className="ck-kv">
            <span className="ck-mono">Run {run.id}</span>
            {run.started_at ? <span>Started: {run.started_at}</span> : null}
            {run.finished_at ? <span>Finished: {run.finished_at}</span> : null}
            <span>Total: {counts.total ?? run.items?.length ?? 0}</span>
            <span>OK: {counts.ok ?? 0}</span>
            <span>Skipped: {counts.skipped ?? 0}</span>
            <span>Failed: {counts.failed ?? 0}</span>
            <span>Cancelled: {counts.cancelled ?? 0}</span>
          </div>
          {run.fatal ? (
            <div className="ck-alert" role="alert" data-kind="error">
              {run.fatal}
            </div>
          ) : null}
          {run.items?.length ? (
            <div className="ck-run-items">
              {run.items.map(item => (
                <article key={item.id} className="ck-run-item">
                  <div className="ck-run-item-head">
                    <div className="ck-stack-grow">
                      <div className="ck-run-item-title">{item.source_display || item.source?.path || item.source?.url || item.source?.doc_id || 'Source'}</div>
                      <div className="ck-run-meta">
                        <span>{operationLabel(item.operation)}</span>
                        <span>@{stepLabel(item.step)}</span>
                        {item.destination ? <span className="ck-mono">Dest: {item.destination}</span> : null}
                      </div>
                    </div>
                    <span className="ck-badge" data-status={item.status}>
                      {item.status === 'ok' ? 'OK' : statusLabel(item.status)}
                    </span>
                  </div>
                  {item.message ? (
                    <div className="ck-message" data-tone={item.status === 'error' ? 'error' : undefined}>
                      {item.message}
                    </div>
                  ) : null}
                  {item.words != null || item.target_words != null ? (
                    <div className="ck-kv">
                      {item.words != null ? <span>Words: {item.words}</span> : null}
                      {item.target_words != null ? <span>Target: {item.target_words}</span> : null}
                      {item.within_tolerance === false ? <span>Off target tolerance</span> : null}
                      {item.attempts != null ? <span>Attempts: {item.attempts}</span> : null}
                      {item.chunks != null ? <span>Chunks: {item.chunks}</span> : null}
                    </div>
                  ) : null}
                  {item.outputs?.length ? (
                    <div className="ck-outputs" aria-label="Outputs">
                      {item.outputs.map(output => (
                        <div key={output} className="ck-output-row">
                          <span className="ck-output-path">{outputLabel(output)}</span>
                          {isRevealablePath(output) ? (
                            <button
                              type="button"
                              className="ck-btn"
                              data-size="small"
                              aria-label={`Reveal ${outputLabel(output)}`}
                              onClick={() => void onReveal(output)}
                            >
                              Reveal
                            </button>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  ) : null}
                  {item.report_path ? (
                    <div className="ck-output-row">
                      <span className="ck-output-path">{item.report_path}</span>
                      {isRevealablePath(item.report_path) ? (
                        <button
                          type="button"
                          className="ck-btn"
                          data-size="small"
                          aria-label={`Reveal report ${item.report_path}`}
                          onClick={() => void onReveal(item.report_path)}
                        >
                          Reveal report
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                  {item.summary_excerpt ? (
                    <details className="ck-details">
                      <summary>Report excerpt</summary>
                      <div className="ck-message">{item.summary_excerpt}</div>
                    </details>
                  ) : null}
                  {item.suggestions?.length ? (
                    <details className="ck-details">
                      <summary>Suggested research topics ({item.suggestions.length})</summary>
                      <ol>
                        {item.suggestions.map((suggestion, idx) => (
                          <li key={idx}>{suggestion}</li>
                        ))}
                      </ol>
                    </details>
                  ) : null}
                </article>
              ))}
            </div>
          ) : (
            <div className="ck-empty">This run has no expanded items yet.</div>
          )}
        </>
      )}
    </section>
  )
}

function LogPanel({ logs, onClear }) {
  return (
    <section className="ck-section" aria-labelledby="ck-log-title">
      <div className="ck-section-head">
        <h2 id="ck-log-title" className="ck-section-title">
          Activity log
        </h2>
        <div className="ck-row ck-row-wrap">
          <span className="ck-chip">{logs.length} / 500 lines</span>
          <button type="button" className="ck-btn" data-size="small" onClick={onClear} disabled={!logs.length}>
            Clear local
          </button>
        </div>
      </div>
      <div className="ck-log" role="log" aria-label="Activity log">
        {logs.length === 0 ? (
          <div className="ck-muted">No log lines yet.</div>
        ) : (
          logs.map(line => (
            <div key={line.seq} className="ck-log-line" data-status={line.status || ''}>
              <span className="ck-log-time">{line.time || ''}</span>
              <span className="ck-log-status">{line.status || line.level || 'INFO'}</span>
              <span className="ck-log-text">{line.text || ''}</span>
            </div>
          ))
        )}
      </div>
    </section>
  )
}

function WorkdocEditor({ ctx, api, workdocs, setWorkdocs, refreshWorkdocs, onQuickActiveChange }) {
  const [selectedDocId, setSelectedDocId] = useState('')
  const [doc, setDoc] = useState(null)
  const [editorText, setEditorText] = useState('')
  const [savedText, setSavedText] = useState('')
  const [docLoading, setDocLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [editorError, setEditorError] = useState('')
  const [editorStatus, setEditorStatus] = useState('')
  const [conflict, setConflict] = useState(null)
  const [quickJob, setQuickJob] = useState(null)
  const [proposed, setProposed] = useState(null)
  const [translateTarget, setTranslateTarget] = useState('auto')
  const [historyDoc, setHistoryDoc] = useState(null)
  const [historyRevId, setHistoryRevId] = useState('')
  const [showNewPaste, setShowNewPaste] = useState(false)
  const hydrated = useRef(false)
  const destinationRestored = useRef(false)
  const [applying, setApplying] = useState(false)
  const [restoring, setRestoring] = useState(false)
  const [copying, setCopying] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const quickPollBusy = useRef(false)
  const savingRef = useRef(false)
  const selectedDocIdRef = useRef('')
  useEffect(() => {
    selectedDocIdRef.current = selectedDocId
  }, [selectedDocId])

  const dirty = Boolean(doc) && editorText !== savedText
  const quickBusy = Boolean(quickJob && (quickJob.status === 'queued' || quickJob.status === 'running'))

  useEffect(() => {
    if (onQuickActiveChange) onQuickActiveChange(quickBusy)
  }, [quickBusy, onQuickActiveChange])

  useEffect(() => {
    return () => {
      if (onQuickActiveChange) onQuickActiveChange(false)
    }
  }, [onQuickActiveChange])

  async function openWorkdoc(docId, options = {}) {
    if (!docId) {
      setSelectedDocId('')
      setDoc(null)
      setEditorText('')
      setSavedText('')
      setConflict(null)
      setProposed(null)
      setQuickJob(null)
      setHistoryDoc(null)
      setHistoryRevId('')
      return
    }
    if (quickBusy && doc && doc.id !== docId)
      return setEditorError('Wait for or cancel the active quick operation before switching documents.')
    if (!options.force && doc && doc.id !== docId && dirty) {
      setEditorError('Save or discard your unsaved changes before opening another document.')
      return
    }
    if (!options.force && doc && doc.id === docId) return
    setDocLoading(true)
    setEditorError('')
    try {
      const data = await api.getWorkdoc(docId)
      setSelectedDocId(docId)
      setDoc(data)
      setEditorText(data.text ?? '')
      setSavedText(data.text ?? '')
      setConflict(null)
      setProposed(null)
      setQuickJob(null)
      setHistoryDoc(null)
      setHistoryRevId('')
      setEditorStatus('')
    } catch (err) {
      setEditorError(errorMessage(err))
    } finally {
      setDocLoading(false)
    }
  }

  function handlePasteCreated(created) {
    const summary = summaryFromDoc(created)
    setWorkdocs(prev => [summary, ...prev.filter(item => item.id !== summary.id)])
    setSelectedDocId(created.id)
    setDoc(created)
    setEditorText(created.text ?? '')
    setSavedText(created.text ?? '')
    setConflict(null)
    setProposed(null)
    setQuickJob(null)
    setHistoryDoc(null)
    setHistoryRevId('')
    setEditorError('')
    setEditorStatus(`Created paste "${created.title}".`)
    setShowNewPaste(false)
    void refreshWorkdocs()
  }

  function discardEdits() {
    if (!doc) return
    setEditorText(savedText)
    setEditorError('')
    setEditorStatus('Reverted unsaved edits.')
  }

  async function saveDoc({ automatic = false } = {}) {
    if (!doc || savingRef.current) return null
    savingRef.current = true
    const snapshot = editorText
    setSaving(true)
    if (!automatic) {
      setEditorError('')
      setEditorStatus('')
    }
    try {
      const saved = await api.saveWorkdoc(doc.id, { text: snapshot, parent: doc.head_rev })
      setDoc(saved)
      // Keep typing free: a save never overwrites characters entered while the
      // request was in flight. Those remain dirty and are autosaved next.
      setEditorText(current => (current === snapshot ? (saved.text ?? snapshot) : current))
      setSavedText(saved.text ?? snapshot)
      setConflict(null)
      setHistoryDoc(null)
      setHistoryRevId('')
      setEditorStatus(automatic ? 'Autosaved on disk.' : 'Saved.')
      void refreshWorkdocs()
      return saved
    } catch (err) {
      const info = parseApiError(err)
      if (info.status === 409) {
        setConflict({ message: info.message || 'The document changed in another window.', headRev: info.headRev || null })
      } else {
        setEditorError(info.message)
      }
      return null
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  // Debounced autosave makes the editor a view over disk, not an in-memory
  // buffer. Manual Save and transforms remain available and share the same path.
  useEffect(() => {
    if (!doc || !dirty || saving || conflict) return undefined
    const dispose = ctx.setTimeout(() => {
      void saveDoc({ automatic: true })
    }, 750)
    return typeof dispose === 'function' ? dispose : undefined
  }, [ctx, doc, dirty, editorText, savedText, saving, conflict])

  async function reloadAfterConflict() {
    if (!doc) return
    setDocLoading(true)
    setEditorError('')
    try {
      const latest = await api.getWorkdoc(doc.id)
      setDoc(latest)
      setEditorText(latest.text ?? '')
      setSavedText(latest.text ?? '')
      setConflict(null)
      setHistoryDoc(null)
      setHistoryRevId('')
      setEditorStatus('Loaded the latest revision.')
      void refreshWorkdocs()
    } catch (err) {
      setEditorError(errorMessage(err))
    } finally {
      setDocLoading(false)
    }
  }

  async function deleteCurrentDoc() {
    if (!doc || quickBusy) return
    setEditorError('')
    try {
      await api.deleteWorkdoc(doc.id)
      setConfirmDelete(false)
      setSelectedDocId('')
      setDoc(null)
      setEditorText('')
      setSavedText('')
      setConflict(null)
      setProposed(null)
      setQuickJob(null)
      setHistoryDoc(null)
      setHistoryRevId('')
      setEditorStatus('Deleted the working document and its revision history.')
      void refreshWorkdocs()
    } catch (err) {
      setEditorError(errorMessage(err))
    }
  }

  async function copyEditorText() {
    if (copying) return
    setCopying(true)
    try {
      const ok = await ctx.os.writeClipboard(editorText)
      if (ok) setEditorStatus('Copied unsaved text to the clipboard.')
      else setEditorError('Clipboard is unavailable.')
    } catch (err) {
      setEditorError(errorMessage(err))
    } finally {
      setCopying(false)
    }
  }

  async function startTransform(operation) {
    if (!doc) return setEditorError('Select a working document first.')
    if (quickBusy) return
    if (conflict) {
      setEditorError('Resolve the revision conflict before translating or proofreading.')
      return
    }
    setEditorError('')
    setEditorStatus('')
    try {
      let activeDoc = doc
      if (dirty) {
        // The transform reads a saved revision; persist current text first.
        if (savingRef.current) {
          setEditorError('An autosave is in progress. Try the action again in a moment.')
          return
        }
        activeDoc = await saveDoc({ automatic: true })
        if (!activeDoc) return
      }
      const target = operation === 'translate' ? translateTarget : 'auto'
      const job = await api.transformWorkdoc(doc.id, {
        parent: activeDoc.head_rev,
        operation,
        target
      })
      setQuickJob(job)
      setProposed(null)
      setEditorStatus(`${operationLabel(operation)} queued…`)
    } catch (err) {
      setEditorError(errorMessage(err))
    }
  }

  async function cancelQuick() {
    if (!quickJob) return
    try {
      const job = await api.cancelQuickJob(quickJob.id)
      setQuickJob(job)
      if (job?.status === 'cancelled') {
        setQuickJob(null)
        setEditorStatus('Quick operation cancelled.')
      }
    } catch (err) {
      setEditorError(errorMessage(err))
    }
  }

  async function handleCompletedQuick(job) {
    if (job.stale) {
      if (!job.result_rev) {
        setEditorError('Translation/proofreading finished without a result revision.')
        setQuickJob(null)
        return
      }
      try {
        const proposal = await api.getWorkdoc(job.doc_id, job.result_rev)
        setProposed({
          result_rev: job.result_rev,
          text: proposal.text ?? '',
          head_rev: proposal.head_rev || proposal.revision?.parent || '',
          doc_id: job.doc_id,
          job
        })
        setEditorStatus(`Document changed while ${job.operation} was running — review the proposed result.`)
      } catch (err) {
        setEditorError(errorMessage(err))
        setQuickJob(null)
      }
      return
    }
    try {
      const latest = await api.getWorkdoc(job.doc_id)
      if (selectedDocIdRef.current === job.doc_id || !selectedDocIdRef.current) {
        setSelectedDocId(job.doc_id)
        setDoc(latest)
        setEditorText(latest.text ?? '')
        setSavedText(latest.text ?? '')
        setConflict(null)
        setHistoryDoc(null)
        setHistoryRevId('')
      }
      setEditorStatus(
        `${operationLabel(job.operation)} completed${job.direction ? ` (${job.direction})` : ''}.`
      )
      setQuickJob(null)
      setProposed(null)
      void refreshWorkdocs()
    } catch (err) {
      setEditorError(errorMessage(err))
      setQuickJob(null)
    }
  }

  useEffect(() => {
    if (!quickJob || !['queued', 'running'].includes(quickJob.status)) return
    const jobId = quickJob.id
    let stopped = false
    const tick = async () => {
      if (stopped || quickPollBusy.current) return
      quickPollBusy.current = true
      try {
        const job = await api.getQuickJob(jobId)
        if (stopped) return
        setQuickJob(job)
        if (job.status === 'completed') {
          await handleCompletedQuick(job)
        } else if (job.status === 'cancelled') {
          setEditorError('')
          setQuickJob(null)
          setEditorStatus('Quick operation cancelled.')
        } else if (job.status === 'error') {
          setEditorError(job.error || `Quick ${job.operation} failed.`)
          setQuickJob(null)
          setEditorStatus('Quick operation failed.')
        }
      } catch (err) {
        if (!stopped) setEditorError(errorMessage(err))
      } finally {
        quickPollBusy.current = false
      }
    }
    const dispose = ctx.setInterval(() => {
      void tick()
    }, 1000)
    return () => {
      stopped = true
      if (typeof dispose === 'function') dispose()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx, api, quickJob?.id, quickJob?.status])

  async function applyProposed() {
    if (!proposed || applying) return
    setApplying(true)
    setEditorError('')
    try {
      const saved = await api.applyWorkdoc(proposed.doc_id, {
        result_rev: proposed.result_rev,
        parent: proposed.head_rev
      })
      setSelectedDocId(saved.id || proposed.doc_id)
      setDoc(saved)
      setEditorText(saved.text ?? '')
      setSavedText(saved.text ?? '')
      setConflict(null)
      setProposed(null)
      setQuickJob(null)
      setHistoryDoc(null)
      setHistoryRevId('')
      setEditorStatus('Applied the proposed result as a new revision.')
      void refreshWorkdocs()
    } catch (err) {
      const info = parseApiError(err)
      if (info.status === 409) {
        setConflict({ message: info.message || 'The document changed again.', headRev: info.headRev || null })
      }
      setEditorError(info.message)
    } finally {
      setApplying(false)
    }
  }

  function discardProposed() {
    setProposed(null)
    setQuickJob(null)
    setEditorError('')
    setEditorStatus('Discarded the proposed result.')
  }

  async function openRevision(revId) {
    if (!doc) return
    setEditorError('')
    try {
      const data = await api.getWorkdoc(doc.id, revId)
      setHistoryDoc(data)
      setHistoryRevId(revId)
    } catch (err) {
      setEditorError(errorMessage(err))
    }
  }

  async function restoreHistory() {
    if (!doc || !historyDoc || restoring) return
    if (dirty) {
      setEditorError('Save or discard your unsaved changes before restoring a revision.')
      return
    }
    setRestoring(true)
    setEditorError('')
    try {
      const saved = await api.saveWorkdoc(doc.id, { text: historyDoc.text ?? '', parent: doc.head_rev })
      setDoc(saved)
      setEditorText(saved.text ?? '')
      setSavedText(saved.text ?? '')
      setConflict(null)
      setHistoryDoc(null)
      setHistoryRevId('')
      setEditorStatus('Restored revision as a new revision.')
      void refreshWorkdocs()
    } catch (err) {
      const info = parseApiError(err)
      if (info.status === 409) {
        setConflict({ message: info.message || 'The document changed in another window.', headRev: info.headRev || null })
      } else {
        setEditorError(info.message)
      }
    } finally {
      setRestoring(false)
    }
  }

  return (
    <section className="ck-section" aria-labelledby="ck-editor-title">
      <div className="ck-section-head">
        <h2 id="ck-editor-title" className="ck-section-title">
          Paste working document
        </h2>
        <div className="ck-row ck-row-wrap">
          <button
            type="button"
            className="ck-btn"
            data-size="small"
            onClick={() => setShowNewPaste(prev => !prev)}
            disabled={quickBusy}
          >
            {showNewPaste ? 'Close new paste' : 'New paste'}
          </button>
          <button type="button" className="ck-btn" data-size="small" onClick={() => void refreshWorkdocs()}>
            Refresh list
          </button>
          {doc && !quickBusy ? (
            !confirmDelete ? (
              <button type="button" className="ck-btn" data-size="small" data-variant="danger" onClick={() => setConfirmDelete(true)}>
                Delete document…
              </button>
            ) : (
              <>
                <button type="button" className="ck-btn" data-size="small" data-variant="danger" onClick={() => void deleteCurrentDoc()}>
                  Confirm delete + history
                </button>
                <button type="button" className="ck-btn" data-size="small" onClick={() => setConfirmDelete(false)}>
                  Keep
                </button>
              </>
            )
          ) : null}
        </div>
      </div>
      {showNewPaste ? (
        <NewPasteForm
          api={api}
          idPrefix="ck-editor-newpaste"
          onCreated={handlePasteCreated}
          onCancel={() => setShowNewPaste(false)}
        />
      ) : null}
      <div className="ck-editor-layout">
        <div className="ck-field">
          <span className="ck-label">Working documents ({workdocs.length})</span>
          {workdocs.length === 0 ? (
            <div className="ck-empty">No working documents yet. Use New paste to create one.</div>
          ) : (
            <div className="ck-doc-list" role="group" aria-label="Working documents">
              {workdocs.map(item => (
                <button
                  key={item.id}
                  type="button"
                  className="ck-doc-btn"
                  data-active={item.id === selectedDocId ? 'true' : 'false'}
                  onClick={() => void openWorkdoc(item.id)}
                  disabled={docLoading || quickBusy}
                >
                  <span>{item.title}</span>
                  <span className="ck-muted">
                    {item.revision_count} rev · {item.last_operation || '—'} · {item.head_rev}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="ck-editor-layout">
          <div className="ck-status-line" role="status" aria-live="polite">
            {editorStatus}
          </div>
          {editorError ? (
            <div className="ck-alert" role="alert" data-kind="error">
              {editorError}
            </div>
          ) : null}
          {conflict ? (
            <div className="ck-alert" role="alert" data-kind="error">
              <p>
                Revision conflict: {conflict.message}
                {conflict.headRev ? ` Latest head: ${conflict.headRev}.` : ''}
              </p>
              <div className="ck-row ck-row-wrap">
                <button type="button" className="ck-btn" onClick={() => void reloadAfterConflict()} disabled={docLoading}>
                  Reload latest
                </button>
                <button type="button" className="ck-btn" onClick={() => void copyEditorText()} disabled={copying}>
                  {copying ? 'Copying…' : 'Copy my text'}
                </button>
              </div>
            </div>
          ) : null}
          {docLoading ? (
            <p className="ck-muted">Loading document…</p>
          ) : !doc ? (
            <div className="ck-empty">Select a working document or create a new paste.</div>
          ) : (
            <>
              <div className="ck-row ck-row-wrap">
                <strong>{doc.title}</strong>
                <span className="ck-badge">Head: {doc.head_rev}</span>
                <span className="ck-muted">{doc.revision?.words ?? 0} words</span>
                {dirty ? (
                  <span className="ck-badge" data-status="running">
                    Unsaved changes
                  </span>
                ) : null}
              </div>
              <div className="ck-field">
                <label htmlFor="ck-editor-text">Document text</label>
                <textarea
                  id="ck-editor-text"
                  className="ck-input ck-textarea-code"
                  value={editorText}
                  onChange={event => setEditorText(event.target.value)}
                  onBlur={() => {
                    if (dirty && !conflict) void saveDoc({ automatic: true })
                  }}
                  spellCheck
                  disabled={quickBusy}
                  aria-describedby="ck-editor-dirty-hint"
                />
                <span id="ck-editor-dirty-hint" className="ck-field-hint">
                  {dirty
                    ? 'Unsaved changes. Save or discard before translating or proofreading.'
                    : 'Current text is saved at the head revision.'}
                </span>
              </div>
              <div className="ck-row ck-row-wrap">
                <button
                  type="button"
                  className="ck-btn"
                  data-variant="primary"
                  onClick={() => void saveDoc()}
                  disabled={!dirty || saving || quickBusy}
                >
                  {saving ? 'Saving…' : 'Save'}
                </button>
                <button
                  type="button"
                  className="ck-btn"
                  onClick={discardEdits}
                  disabled={!dirty || saving || quickBusy}
                >
                  Discard
                </button>
                <div className="ck-field">
                  <label htmlFor="ck-editor-translate-target" className="ck-sr-only">
                    Translate target language
                  </label>
                  <select
                    id="ck-editor-translate-target"
                    className="ck-input"
                    value={translateTarget}
                    onChange={event => setTranslateTarget(event.target.value)}
                    disabled={quickBusy}
                    aria-label="Translate target language"
                  >
                    <option value="auto">Translate: Auto</option>
                    <option value="en">Translate: English</option>
                    <option value="de">Translate: Deutsch</option>
                  </select>
                </div>
                <button
                  type="button"
                  className="ck-btn"
                  onClick={() => void startTransform('translate')}
                  disabled={quickBusy || saving}
                  title={dirty ? 'Saves current edits, then translates them' : 'Translate the saved document'}
                >
                  Translate
                </button>
                <button
                  type="button"
                  className="ck-btn"
                  onClick={() => void startTransform('proofread')}
                  disabled={quickBusy || saving}
                  title={dirty ? 'Saves current edits, then proofreads them' : 'Proofread the saved document'}
                >
                  Proofread
                </button>
                {quickBusy ? (
                  <button type="button" className="ck-btn" data-variant="danger" onClick={() => void cancelQuick()}>
                    Cancel {quickJob?.operation || 'quick op'}
                  </button>
                ) : null}
              </div>
              {quickJob ? (
                <div className="ck-status-line" role="status" aria-live="polite">
                  Quick {quickJob.operation}: {quickJob.status}
                  {quickJob.direction ? ` · ${quickJob.direction}` : ''}
                  {quickJob.words_in || quickJob.words_out
                    ? ` · ${quickJob.words_in}→${quickJob.words_out} words`
                    : ''}
                </div>
              ) : null}
              {proposed ? (
                <div className="ck-proposed" role="region" aria-label="Proposed transform result">
                  <strong>
                    Proposed result from {proposed.job?.operation || 'transform'} — the document changed while it ran.
                  </strong>
                  <textarea
                    className="ck-input ck-textarea-code"
                    readOnly
                    value={proposed.text}
                    aria-label="Proposed result text"
                  />
                  <div className="ck-row ck-row-wrap">
                    <button
                      type="button"
                      className="ck-btn"
                      data-variant="primary"
                      onClick={() => void applyProposed()}
                      disabled={applying}
                    >
                      {applying ? 'Applying…' : 'Apply'}
                    </button>
                    <button type="button" className="ck-btn" onClick={discardProposed} disabled={applying}>
                      Discard
                    </button>
                  </div>
                </div>
              ) : null}
              <details className="ck-details" open={Boolean(historyDoc)}>
                <summary>Revision history ({doc.revisions?.length || 0})</summary>
                <div className="ck-rev-list">
                  {[...(doc.revisions || [])].reverse().map(rev => (
                    <button
                      key={rev.id}
                      type="button"
                      className="ck-rev-btn"
                      data-active={rev.id === historyRevId ? 'true' : 'false'}
                      onClick={() => void openRevision(rev.id)}
                    >
                      {rev.id} · {rev.operation} · {rev.created_at} · {rev.words} words
                      {rev.id === doc.head_rev ? ' · head' : ''}
                    </button>
                  ))}
                </div>
                {historyDoc ? (
                  <div className="ck-subcard ck-history">
                    <div className="ck-row ck-row-between ck-row-wrap">
                      <strong>
                        Viewing {historyDoc.revision?.id} ({historyDoc.revision?.operation})
                      </strong>
                      <div className="ck-row ck-row-wrap">
                        {historyDoc.revision?.id !== doc.head_rev ? (
                          <button
                            type="button"
                            className="ck-btn"
                            data-size="small"
                            onClick={() => void restoreHistory()}
                            disabled={restoring || quickBusy}
                            title={dirty ? 'Save or discard changes first' : 'Create a new head from this revision'}
                          >
                            {restoring ? 'Restoring…' : 'Restore as new revision'}
                          </button>
                        ) : (
                          <span className="ck-badge">Current head</span>
                        )}
                        <button
                          type="button"
                          className="ck-btn"
                          data-size="small"
                          onClick={() => {
                            setHistoryDoc(null)
                            setHistoryRevId('')
                          }}
                        >
                          Close
                        </button>
                      </div>
                    </div>
                    <textarea
                      className="ck-input ck-textarea-code"
                      readOnly
                      value={historyDoc.text ?? ''}
                      aria-label="Historical revision text"
                    />
                  </div>
                ) : null}
              </details>
            </>
          )}
        </div>
      </div>
    </section>
  )
}

const WORKBENCH_ROUTE = '/condensekit'

function openWorkbench() {
  host.navigate(WORKBENCH_ROUTE)
}

function App({ ctx }) {
  const viewport = useValue(host.state.viewport)
  const api = useMemo(() => createApi(ctx), [ctx])
  const [boot, setBoot] = useState(null)
  const [workdocs, setWorkdocs] = useState([])
  const [logs, setLogs] = useState([])
  const [connError, setConnError] = useState('')
  const [actionError, setActionError] = useState('')
  const [actionStatus, setActionStatus] = useState('')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [runBusy, setRunBusy] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [quickActive, setQuickActive] = useState(false)
  const [resetArmed, setResetArmed] = useState(false)

  const aliveRef = useRef(false)
  const pollBusyRef = useRef(false)
  const logsBusyRef = useRef(false)
  const logCursorRef = useRef(0)
  const logLinesRef = useRef([])
  const lastLogSeqRef = useRef(-1)

  const fetchLogs = useCallback(async () => {
    if (logsBusyRef.current) return
    logsBusyRef.current = true
    try {
      const result = await api.getLogs(logCursorRef.current, 300)
      if (!aliveRef.current) return
      const lines = Array.isArray(result?.lines) ? result.lines : []
      const merged = mergeLogEntries(logLinesRef.current, lines, logCursorRef.current, 500)
      const cursorBefore = logCursorRef.current
      logLinesRef.current = merged.lines
      logCursorRef.current = merged.cursor
      if (merged.added === 0 && typeof result?.next === 'number' && result.next > logCursorRef.current) {
        logCursorRef.current = result.next
      }
      if (merged.added > 0 || merged.cursor !== cursorBefore) {
        setLogs(merged.lines)
      }
    } catch {
      // The log endpoint is supplementary; the next poll retries.
    } finally {
      logsBusyRef.current = false
    }
  }, [api])

  const refreshBootstrap = useCallback(
    async (options = {}) => {
      if (pollBusyRef.current) return
      pollBusyRef.current = true
      try {
        const data = await api.bootstrap()
        if (!aliveRef.current) return
        setBoot(data)
        setConnError('')
        if (Array.isArray(data.workdocs)) setWorkdocs(data.workdocs)
        let needLogs = false
        if (typeof data.log_seq === 'number') {
          if (data.log_seq < logCursorRef.current) {
            logCursorRef.current = 0
            logLinesRef.current = []
            setLogs([])
            needLogs = true
          }
          if (data.log_seq !== lastLogSeqRef.current) needLogs = true
          lastLogSeqRef.current = data.log_seq
          if (logCursorRef.current < data.log_seq) needLogs = true
        }
        if (needLogs) await fetchLogs()
      } catch (err) {
        if (aliveRef.current) setConnError(errorMessage(err))
      } finally {
        pollBusyRef.current = false
      }
    },
    [api, fetchLogs]
  )

  const refreshWorkdocs = useCallback(async () => {
    try {
      const result = await api.listWorkdocs()
      if (aliveRef.current && Array.isArray(result?.documents)) setWorkdocs(result.documents)
    } catch {
      // Bootstrap polling will refresh the list when available.
    }
  }, [api])

  useEffect(() => {
    aliveRef.current = true
    void refreshBootstrap()
    return () => {
      aliveRef.current = false
    }
  }, [refreshBootstrap])

  const activeRun = boot?.active_run || null
  const lastRun = boot?.last_run || null
  const run = activeRun || lastRun
  const runRunning = Boolean(activeRun && activeRun.status === 'running')
  const bootQuickActive = Boolean(
    (boot?.quick_jobs || []).some(job => job.status === 'queued' || job.status === 'running')
  )
  const fastPolling = runRunning || quickActive || bootQuickActive
  const pollMs = fastPolling ? 1500 : 4000

  useEffect(() => {
    const dispose = ctx.setInterval(() => {
      void refreshBootstrap({ silent: true })
    }, pollMs)
    return () => {
      if (typeof dispose === 'function') dispose()
    }
  }, [ctx, pollMs, refreshBootstrap])

  async function manualRefresh() {
    if (refreshing) return
    setRefreshing(true)
    setActionError('')
    try {
      await refreshBootstrap()
      setActionStatus('Refreshed.')
    } finally {
      setRefreshing(false)
    }
  }

  async function runBatch() {
    if (runBusy) return
    setRunBusy(true)
    setActionError('')
    setActionStatus('')
    try {
      const result = await api.runBatch()
      if (result?.run) setBoot(prev => (prev ? { ...prev, active_run: result.run } : prev))
      setActionStatus('Batch started.')
      void refreshBootstrap({ silent: true })
    } catch (err) {
      setActionError(errorMessage(err))
    } finally {
      setRunBusy(false)
    }
  }

  async function cancelRun() {
    const runId = boot?.active_run?.id
    if (!runId || runBusy) return
    setRunBusy(true)
    setActionError('')
    try {
      const result = await api.cancelRun(runId)
      if (result?.run) setBoot(prev => (prev ? { ...prev, active_run: result.run } : prev))
      setActionStatus('Cancellation requested.')
      void refreshBootstrap({ silent: true })
    } catch (err) {
      setActionError(errorMessage(err))
    } finally {
      setRunBusy(false)
    }
  }

  async function retryFailed(runId) {
    if (!runId || runBusy) return
    setRunBusy(true)
    setActionError('')
    try {
      const retried = await api.retryFailed(runId)
      if (retried?.batch) setBoot(prev => (prev ? { ...prev, batch: retried.batch } : prev))
      const result = await api.runBatch()
      if (result?.run) setBoot(prev => (prev ? { ...prev, active_run: result.run } : prev))
      setActionStatus('Failed items re-queued and batch started.')
      void refreshBootstrap({ silent: true })
    } catch (err) {
      setActionError(errorMessage(err))
      void refreshBootstrap({ silent: true })
    } finally {
      setRunBusy(false)
    }
  }

  async function revealPath(path) {
    try {
      const ok = await ctx.os.revealPath(path)
      if (!ok) setActionError(`Could not reveal ${path}.`)
    } catch (err) {
      setActionError(errorMessage(err))
    }
  }

  function updateBatch(batch) {
    if (!batch) return
    setBoot(prev => (prev ? { ...prev, batch } : prev))
  }

  function clearLogs() {
    logLinesRef.current = []
    setLogs([])
  }

  async function resetCorruptConfiguration() {
    setResetArmed(false)
    setActionError('')
    try {
      const saved = await api.resetSettings()
      setBoot(prev => (prev ? { ...prev, settings: saved, config_error: '' } : prev))
      setActionStatus('Configuration reset to defaults. Enter provider keys in Settings.')
      void refreshBootstrap({ silent: true })
    } catch (err) {
      setActionError(errorMessage(err))
    }
  }

  const settings = boot?.settings || null
  const providers = settings?.providers || {}
  const activeProviderId = settings?.active_provider || 'openrouter'
  const activeProfile = providers[activeProviderId] || {}
  const activeLabel = activeProfile.label || activeProviderId
  const keyReady = Boolean(activeProfile.api_key_present)
  const stateText = connError ? 'Disconnected' : boot ? (runRunning ? 'Running' : 'Ready') : 'Connecting…'
  const entries = boot?.batch?.entries || []
  const editingLocked = Boolean(activeRun)
  const narrow = Boolean(viewport && (viewport.narrow || (typeof viewport.width === 'number' && viewport.width < 760)))

  return (
    <div className="ck-root" data-narrow={narrow ? 'true' : 'false'}>
      <header className="ck-header">
        <div className="ck-title-wrap">
          <h1 className="ck-title">Condense</h1>
          <p className="ck-subtitle">Local document summary, translation, analysis and research workbench.</p>
          <div className="ck-chips">
            <span className="ck-chip" data-tone={connError ? 'error' : boot ? (runRunning ? 'accent' : 'ok') : 'warn'}>
              State: {stateText}
            </span>
            <span className="ck-chip" data-tone={boot ? (keyReady ? 'ok' : 'warn') : 'warn'}>
              Provider: {activeLabel}
              {boot ? ` · ${keyReady ? 'key ready' : 'key missing'}` : ''}
            </span>
            {settings ? <span className="ck-chip">Model: {activeProfile.model_id || '—'}</span> : null}
            {settings ? <span className="ck-chip">Hermes: {settings.hermes_command || 'hermes'}</span> : null}
            {activeRun ? <span className="ck-chip" data-tone="accent">Batch running</span> : null}
            {quickActive ? <span className="ck-chip" data-tone="accent">Quick op running</span> : null}
          </div>
        </div>
        <div className="ck-toolbar">
          <button type="button" className="ck-btn" onClick={() => void manualRefresh()} disabled={refreshing}>
            {refreshing ? 'Refreshing…' : 'Refresh'}
          </button>
          <button type="button" className="ck-btn" onClick={() => setSettingsOpen(true)} disabled={!settings}>
            Settings
          </button>
          <button
            type="button"
            className="ck-btn"
            data-variant="primary"
            onClick={() => void runBatch()}
            disabled={!boot || runBusy || Boolean(activeRun) || entries.length === 0}
          >
            Run batch
          </button>
          <button
            type="button"
            className="ck-btn"
            data-variant="danger"
            onClick={() => void cancelRun()}
            disabled={!activeRun || runBusy}
          >
            Cancel
          </button>
        </div>
      </header>

      <div className="ck-status-line" role="status" aria-live="polite">
        {actionStatus}
      </div>
      {connError ? (
        <div className="ck-alert" role="alert" data-kind="error">
          Connection error: {connError}
        </div>
      ) : null}
      {actionError ? (
        <div className="ck-alert" role="alert" data-kind="error">
          {actionError}
        </div>
      ) : null}
      {boot?.config_error || settings?.config_error ? (
        <div className="ck-alert" role="alert" data-kind="error">
          <strong>Configuration could not be read.</strong>{' '}
          {boot.config_error || settings.config_error} The file has not been overwritten; it may contain provider keys.
          {!resetArmed ? (
            <button type="button" className="ck-btn" data-size="small" onClick={() => setResetArmed(true)}>
              Reset to defaults…
            </button>
          ) : (
            <>
              {' '}Reset discards the unreadable file and all stored keys.{' '}
              <button type="button" className="ck-btn" data-variant="danger" data-size="small" onClick={() => void resetCorruptConfiguration()}>
                Confirm reset
              </button>
              <button type="button" className="ck-btn" data-size="small" onClick={() => setResetArmed(false)}>
                Cancel
              </button>
            </>
          )}
        </div>
      ) : null}

      {!boot ? (
        <div className="ck-empty">{connError ? 'Could not load the CondenseKit backend.' : 'Loading CondenseKit…'}</div>
      ) : (
        <>
          <BatchComposer
            ctx={ctx}
            api={api}
            boot={boot}
            workdocs={workdocs}
            setWorkdocs={setWorkdocs}
            refreshWorkdocs={refreshWorkdocs}
            editingLocked={editingLocked}
            onBatch={updateBatch}
          />
          <div className="ck-columns">
            <WorkdocEditor
              ctx={ctx}
              api={api}
              workdocs={workdocs}
              setWorkdocs={setWorkdocs}
              refreshWorkdocs={refreshWorkdocs}
              onQuickActiveChange={setQuickActive}
            />
            <QueuePanel api={api} entries={entries} editingLocked={editingLocked} onBatch={updateBatch} />
          </div>
          <div className="ck-columns">
            <RunPanel
              run={run}
              activeRun={activeRun}
              runBusy={runBusy}
              onRetry={id => void retryFailed(id)}
              onReveal={path => revealPath(path)}
            />
            <LogPanel logs={logs} onClear={clearLogs} />
          </div>
        </>
      )}

      {settingsOpen && settings ? (
        <div
          className="ck-modal-backdrop"
          role="presentation"
          onMouseDown={event => {
            if (event.target === event.currentTarget) setSettingsOpen(false)
          }}
        >
          <div className="ck-modal" role="dialog" aria-modal="true" aria-labelledby="ck-settings-dialog-title">
            <SettingsPanel
              api={api}
              initialSettings={settings}
              idPrefix="ck-settings-dialog"
              headingId="ck-settings-dialog-title"
              onClose={() => setSettingsOpen(false)}
              onSaved={saved => {
                setBoot(prev => (prev ? { ...prev, settings: saved } : prev))
                setSettingsOpen(false)
                setActionError('')
                setActionStatus('Settings saved.')
              }}
            />
          </div>
        </div>
      ) : null}
    </div>
  )
}

export default {
  id: 'condensekit',
  name: 'Condense',
  description: 'Document condensation, translation, analysis and research workbench with a persistent mixed batch queue.',
  defaultEnabled: false,
  register(ctx) {
    installStyles(ctx)
    // A route plus a sidebar/rail row is the discoverable native plugin pattern.
    // The palette and keybind use the same route, so every entry point shows the
    // identical workbench page instead of a separate unlinked surface.
    ctx.register({
      id: 'page',
      area: ROUTES_AREA,
      data: { path: WORKBENCH_ROUTE },
      render: () => <App ctx={ctx} />
    })
    ctx.register({
      id: 'nav',
      area: SIDEBAR_NAV_AREA,
      order: 45,
      data: { path: WORKBENCH_ROUTE, label: 'Condense', codicon: 'list-filter' }
    })
    ctx.register({
      id: 'palette',
      area: PALETTE_AREA,
      data: {
        id: 'condensekit.open',
        label: 'Condense: Open workbench',
        keywords: ['condense', 'condensekit', 'summarize', 'translate', 'documents'],
        run: () => openWorkbench()
      }
    })
    ctx.register({
      id: 'keybind',
      area: KEYBINDS_AREA,
      data: {
        id: 'condensekit.openWorkbench',
        label: 'Condense: Open workbench',
        category: 'Condense',
        defaults: ['mod+alt+shift+c'],
        run: () => openWorkbench()
      }
    })
    if (typeof ctx.registerSettingsPage === 'function') {
      ctx.registerSettingsPage({
        id: 'settings',
        title: 'CondenseKit',
        icon: 'list-filter',
        render: () => <SettingsPage ctx={ctx} />
      })
    }
  }
}
