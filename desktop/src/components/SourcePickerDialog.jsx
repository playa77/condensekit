import { useCallback, useEffect, useMemo, useState } from 'react'

import { useFocusTrap } from '../focus.js'
import {
  OPERATIONS,
  buildBatchEntry,
  errorMessage,
  isEligibleSourceFile,
  joinFolderPath,
  normalizeExtensions,
  operationLabel,
  parseUrlList,
  parseYouTubeList
} from '../helpers.js'
import { OperationFields } from './OperationFields.jsx'

export function SourcePickerDialog({
  mode,
  ctx,
  extensions,
  lastFolder,
  onClose,
  onAddTask,
  onRememberFolder
}) {
  const trapRef = useFocusTrap(true, onClose)
  const [folders, setFolders] = useState([])
  const [browseFolderId, setBrowseFolderId] = useState('')
  const [listings, setListings] = useState({})
  const [checkedPaths, setCheckedPaths] = useState([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [loadingFolders, setLoadingFolders] = useState(true)
  const normalExtensions = useMemo(() => normalizeExtensions(extensions), [extensions])

  const activeFolder = folders.find(folder => folder.id === browseFolderId) || null
  const activeListing = activeFolder ? listings[activeFolder.id] : null
  const eligibleFiles = useMemo(() => {
    const entries = activeListing?.entries || []
    return entries.filter(entry => !entry.isDirectory && isEligibleSourceFile(entry.name, normalExtensions))
  }, [activeListing, normalExtensions])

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

  const loadFolders = useCallback(
    async () => {
      setError('')
      setLoadingFolders(true)
      try {
        const list = await ctx.files.folders()
        const next = Array.isArray(list) ? list : []
        setFolders(next)
        const preferred =
          next.find(folder => folder.path === lastFolder) ||
          next.find(folder => folder.id === browseFolderId) ||
          next[0] ||
          null
        if (preferred) {
          setBrowseFolderId(preferred.id)
          void loadFolder(preferred)
        } else {
          setBrowseFolderId('')
          setCheckedPaths([])
        }
      } catch (err) {
        setError(errorMessage(err) || 'Could not read folders')
      } finally {
        setLoadingFolders(false)
      }
    },
    [ctx, lastFolder, browseFolderId, loadFolder]
  )

  useEffect(() => {
    void loadFolders()
    // Load once when the dialog opens; refreshes are explicit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function chooseFolder() {
    setError('')
    try {
      const result = await ctx.files.requestFolder()
      if (!result || !result.ok) {
        setError(result?.message || result?.error || 'Could not choose folder')
        return
      }
      if (!result.folder) return
      setFolders(prev => {
        const exists = prev.some(item => item.id === result.folder.id)
        return exists ? prev.map(item => (item.id === result.folder.id ? result.folder : item)) : [...prev, result.folder]
      })
      if (onRememberFolder) onRememberFolder(result.folder)
      setBrowseFolderId(result.folder.id)
      setCheckedPaths([])
      void loadFolder(result.folder)
    } catch (err) {
      setError(errorMessage(err) || 'Could not choose folder')
    }
  }

  async function removeAccess(folder) {
    if (!ctx.files || typeof ctx.files.release !== 'function') return
    setError('')
    try {
      const released = await ctx.files.release(folder.id)
      if (!released) {
        setError('Could not remove access to that folder.')
        await loadFolders()
        return
      }
      if (folder.id === browseFolderId) {
        setBrowseFolderId('')
        setCheckedPaths([])
      }
      setFolders(prev => prev.filter(item => item.id !== folder.id))
      await loadFolders()
    } catch (err) {
      setError(errorMessage(err) || 'Could not remove access to that folder.')
      await loadFolders()
    }
  }

  async function submit(entry) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await onAddTask(entry)
      onClose()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  function addSelectedFiles() {
    if (!activeFolder || !checkedPaths.length) return
    const sources = checkedPaths.map(rel => ({ kind: 'file', path: joinFolderPath(activeFolder.path, rel) }))
    try {
      const entry = buildBatchEntry({
        sources,
        operation: 'summarize',
        ratios: ['10x'],
        wordTarget: '',
        analyze: false,
        destination: ''
      })
      void submit(entry)
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  function addFolderContents() {
    if (!activeFolder) return
    try {
      const entry = buildBatchEntry({
        sources: [{ kind: 'folder', path: activeFolder.path }],
        operation: 'summarize',
        ratios: ['10x'],
        wordTarget: '',
        analyze: false,
        destination: ''
      })
      void submit(entry)
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  return (
    <div
      className="ck-modal-backdrop"
      role="presentation"
      onMouseDown={event => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        ref={trapRef}
        className="ck-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ck-source-dialog-title"
        tabIndex={-1}
      >
        <div className="ck-modal-head">
          <h2 id="ck-source-dialog-title">Add from folder</h2>
          <button type="button" className="ck-btn" data-size="small" onClick={onClose}>Close</button>
        </div>
        {error ? <div className="ck-alert" role="alert" data-kind="error">{error}</div> : null}
        <p className="ck-muted">
          Choose a folder to pick documents. Only top-level files are listed.
        </p>
        <div className="ck-row ck-row-wrap">
          <button type="button" className="ck-btn" onClick={() => void chooseFolder()}>Choose folder…</button>
          <button type="button" className="ck-btn" onClick={() => void loadFolders()} disabled={loadingFolders}>
            {loadingFolders ? 'Loading…' : 'Refresh folders'}
          </button>
        </div>
        {folders.length === 0 ? (
          <p className="ck-muted">No folders yet. Choose a folder to pick documents.</p>
        ) : (
          <div className="ck-folder-list">
            {folders.map(folder => (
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
                  {ctx.files && typeof ctx.files.release === 'function' ? (
                    <button
                      type="button"
                      className="ck-btn"
                      data-size="small"
                      onClick={() => void removeAccess(folder)}
                    >
                      Remove access
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}

        {activeFolder ? (
          <div className="ck-subcard">
            <div className="ck-row ck-row-between ck-row-wrap">
              <span className="ck-subhead">Files in {activeFolder.name} (top level)</span>
              <button
                type="button"
                className="ck-btn"
                data-size="small"
                onClick={() => void loadFolder(activeFolder)}
                disabled={Boolean(activeListing?.loading)}
              >
                {activeListing?.loading ? 'Loading…' : 'Refresh listing'}
              </button>
            </div>
            {activeListing?.error ? (
              <div className="ck-alert" role="alert" data-kind="error">{activeListing.error}</div>
            ) : null}
            {activeListing?.loading ? (
              <p className="ck-muted">Listing folder…</p>
            ) : eligibleFiles.length === 0 ? (
              <p className="ck-muted">No eligible top-level source files found.</p>
            ) : (
              <div className="ck-file-list" role="group" aria-label={`Files in ${activeFolder.name} (top level)`}>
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
                data-variant="primary"
                onClick={addSelectedFiles}
                disabled={!checkedPaths.length || busy}
              >
                {busy ? 'Adding…' : `Add selected files (${checkedPaths.length})`}
              </button>
              <button
                type="button"
                className="ck-btn"
                onClick={() => setCheckedPaths(eligibleFiles.map(file => file.path))}
                disabled={!eligibleFiles.length}
              >
                Select all
              </button>
              <button
                type="button"
                className="ck-btn"
                onClick={() => setCheckedPaths([])}
                disabled={!checkedPaths.length}
              >
                Clear selection
              </button>
            </div>
            <div className="ck-row ck-row-wrap">
              <button
                type="button"
                className="ck-btn"
                onClick={addFolderContents}
                disabled={busy}
              >
                Add folder contents
              </button>
              <span className="ck-field-hint">
                Processes matching files when the run starts; subfolders are not scanned.
              </span>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}

export function WebSourceDialog({
  kind,
  settings,
  onClose,
  onAddTask,
  onPickFolder,
  onPersistSetting
}) {
  const isYouTube = kind === 'youtube'
  const trapRef = useFocusTrap(true, onClose)
  const [urlText, setUrlText] = useState(() =>
    isYouTube ? String(settings?.last_youtube_url || '') : String(settings?.last_web_url || '')
  )
  const [destination, setDestination] = useState(() => String(settings?.last_folder || ''))
  const [draft, setDraft] = useState({
    operation: 'summarize',
    ratios: ['10x'],
    wordTarget: '',
    analyze: false,
    language: 'auto',
    instructions: '',
    sources: []
  })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const parsedUrls = useMemo(() => parseUrlList(isYouTube ? '' : urlText), [isYouTube, urlText])
  const parsedYouTube = useMemo(() => parseYouTubeList(isYouTube ? urlText : ''), [isYouTube, urlText])
  const count = isYouTube ? parsedYouTube.refs.length : parsedUrls.urls.length
  const invalid = isYouTube ? parsedYouTube.invalid : parsedUrls.invalid

  function updateDraft(patch) {
    setDraft(prev => ({ ...prev, ...patch }))
  }

  function changeOperation(operation) {
    setDraft(prev => {
      const next = { ...prev, operation }
      if (
        operation === 'summarize' &&
        !(next.ratios || []).length &&
        !String(next.wordTarget ?? '').trim() &&
        !next.analyze
      ) {
        next.ratios = ['10x']
      }
      return next
    })
  }

  async function chooseDestination() {
    setError('')
    try {
      const folder = await onPickFolder()
      if (!folder) {
        setError('Could not choose folder.')
        return
      }
      setDestination(folder.path)
      if (onPersistSetting) onPersistSetting({ last_folder: folder.path })
    } catch (err) {
      setError(errorMessage(err) || 'Could not choose folder.')
    }
  }

  async function add() {
    if (busy) return
    setError('')
    let entry
    try {
      entry = buildBatchEntry({
        ...draft,
        urlText: isYouTube ? '' : urlText,
        youtubeText: isYouTube ? urlText : '',
        destination
      })
    } catch (err) {
      setError(errorMessage(err))
      return
    }
    setBusy(true)
    try {
      if (onPersistSetting) {
        onPersistSetting(isYouTube ? { last_youtube_url: urlText } : { last_web_url: urlText })
      }
      await onAddTask(entry)
      onClose()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="ck-modal-backdrop"
      role="presentation"
      onMouseDown={event => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        ref={trapRef}
        className="ck-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ck-web-dialog-title"
        tabIndex={-1}
      >
        <div className="ck-modal-head">
          <h2 id="ck-web-dialog-title">{isYouTube ? 'Add YouTube' : 'Add web page'}</h2>
          <button type="button" className="ck-btn" data-size="small" onClick={onClose}>Close</button>
        </div>
        {error ? <div className="ck-alert" role="alert" data-kind="error">{error}</div> : null}
        <div className="ck-field">
          <label htmlFor="ck-web-dialog-urls">
            {isYouTube ? 'YouTube URLs or video IDs' : 'Web URLs'}
          </label>
          <textarea
            id="ck-web-dialog-urls"
            className="ck-input ck-textarea"
            value={urlText}
            onChange={event => setUrlText(event.target.value)}
            onBlur={() => onPersistSetting?.(isYouTube ? { last_youtube_url: urlText } : { last_web_url: urlText })}
            placeholder={isYouTube ? 'https://www.youtube.com/watch?v=… or 11-character ID' : 'https://example.com/article'}
            rows={3}
          />
          <span className="ck-field-hint">
            {count} valid {isYouTube ? 'YouTube input' : 'URL'}{count === 1 ? '' : 's'}
            {invalid.length ? ` · invalid: ${invalid.join(', ')}` : ''}
          </span>
        </div>
        <div className="ck-field">
          <label htmlFor="ck-web-dialog-operation">Operation</label>
          <select
            id="ck-web-dialog-operation"
            className="ck-input"
            value={draft.operation}
            onChange={event => changeOperation(event.target.value)}
          >
            {OPERATIONS.map(op => (
              <option key={op.id} value={op.id}>{operationLabel(op.id)}</option>
            ))}
          </select>
        </div>
        <OperationFields draft={draft} onChange={updateDraft} idPrefix="ck-web-dialog" />
        <div className="ck-field">
          <span className="ck-label">Save results in *</span>
          <div className="ck-row ck-row-wrap">
            <button type="button" className="ck-btn" onClick={() => void chooseDestination()}>
              {destination ? 'Change folder…' : 'Choose folder…'}
            </button>
          </div>
          <span className="ck-mono ck-muted" aria-live="polite">
            {destination || 'No folder chosen yet.'}
          </span>
          <span className="ck-field-hint">Web and YouTube captures need a folder for captures and results.</span>
        </div>
        <div className="ck-row ck-row-wrap">
          <button type="button" className="ck-btn" data-variant="primary" onClick={() => void add()} disabled={busy}>
            {busy ? 'Adding…' : 'Add task'}
          </button>
          <button type="button" className="ck-btn" onClick={onClose} disabled={busy}>Cancel</button>
        </div>
      </div>
    </div>
  )
}
