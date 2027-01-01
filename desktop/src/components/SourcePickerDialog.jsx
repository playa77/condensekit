import { useCallback, useEffect, useMemo, useState } from 'react'

import { useFocusTrap } from '../focus.js'
import { SelectableTextarea } from '../selection.jsx'
import {
  buildBatchEntry,
  errorMessage,
  isEligibleSourceFile,
  joinFolderPath,
  normalizeExtensions,
  parseUrlList,
  parseYouTubeList
} from '../helpers.js'
import { TaskOptionsFields, newTaskDraft } from './TaskOptionsFields.jsx'

export function SourcePickerDialog({
  mode,
  ctx,
  extensions,
  lastFolder,
  onClose,
  onAddTask,
  onRememberFolder
}) {
  const isFiles = mode === 'files'
  const trapRef = useFocusTrap(true, onClose)
  const [folders, setFolders] = useState([])
  const [browseFolderId, setBrowseFolderId] = useState('')
  const [listings, setListings] = useState({})
  const [checkedPaths, setCheckedPaths] = useState([])
  const [draft, setDraft] = useState(() => newTaskDraft())
  const [destination, setDestination] = useState('')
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

  async function chooseDestination() {
    setError('')
    try {
      const result = await ctx.files.requestFolder()
      if (!result || !result.ok) {
        setError(result?.message || result?.error || 'Could not choose folder')
        return
      }
      if (!result.folder) return
      setDestination(result.folder.path)
      if (onRememberFolder) onRememberFolder(result.folder)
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

  async function submit() {
    if (busy) return
    setError('')
    let sources
    if (isFiles) {
      if (!activeFolder) {
        setError('Choose a folder first.')
        return
      }
      if (!checkedPaths.length) {
        setError('Select at least one file.')
        return
      }
      sources = checkedPaths.map(rel => ({ kind: 'file', path: joinFolderPath(activeFolder.path, rel) }))
    } else {
      if (!activeFolder) {
        setError('Choose a folder first.')
        return
      }
      sources = [{ kind: 'folder', path: activeFolder.path }]
    }
    let entry
    try {
      entry = buildBatchEntry({ ...draft, sources, destination })
    } catch (err) {
      setError(errorMessage(err))
      return
    }
    setBusy(true)
    try {
      await onAddTask(entry)
      onClose()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const title = isFiles ? 'Add files' : 'Add folder'
  const destinationRequired = draft.operation === 'research'
  const destinationHint = destinationRequired
    ? 'Deep research requires an output folder. Blank saves beside the source for other operations.'
    : 'Leave blank to save beside the source. Required for deep research.'
  const submitLabel = isFiles
    ? `Add ${checkedPaths.length} file${checkedPaths.length === 1 ? '' : 's'}`
    : 'Add folder'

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
        aria-busy={busy ? 'true' : undefined}
        tabIndex={-1}
      >
        <div className="ck-modal-head">
          <h2 id="ck-source-dialog-title">{title}</h2>
          <button type="button" className="ck-btn" data-size="small" onClick={onClose}>Close</button>
        </div>
        {error ? <div className="ck-alert" role="alert" data-kind="error">{error}</div> : null}
        <p className="ck-muted">
          {isFiles
            ? 'Choose a folder, then select eligible top-level files. Only top-level files are listed.'
            : 'Choose a folder to process its matching top-level files when the run starts.'}
        </p>
        <div className="ck-row ck-row-wrap">
          <button type="button" className="ck-btn" onClick={() => void chooseFolder()}>Choose source folder…</button>
          <button type="button" className="ck-btn" onClick={() => void loadFolders()} disabled={loadingFolders}>
            {loadingFolders ? 'Loading…' : 'Refresh folders'}
          </button>
        </div>
        {folders.length === 0 ? (
          <p className="ck-muted">No folders yet. Choose a folder first.</p>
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
              <p className="ck-muted" role="status">Listing folder…</p>
            ) : eligibleFiles.length === 0 ? (
              <p className="ck-muted">No eligible top-level source files found.</p>
            ) : isFiles ? (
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
            ) : (
              <div className="ck-file-list" aria-label={`Top-level files in ${activeFolder.name}`}>
                {eligibleFiles.map(file => (
                  <div key={file.path} className="ck-source-text" title={file.path}>{file.name}</div>
                ))}
              </div>
            )}
            {activeListing?.truncated ? (
              <p className="ck-field-hint">Listing was truncated by the host; only the shown files are selectable.</p>
            ) : null}
            {isFiles ? (
              <div className="ck-row ck-row-wrap">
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
            ) : (
              <p className="ck-field-hint">
                Processes matching files when the run starts; subfolders are not scanned.
              </p>
            )}
          </div>
        ) : null}

        <TaskOptionsFields
          idPrefix="ck-local-dialog"
          draft={draft}
          onChange={patch => setDraft(prev => ({ ...prev, ...patch }))}
          destination={destination}
          onChooseDestination={chooseDestination}
          onClearDestination={() => setDestination('')}
          destinationRequired={destinationRequired}
          destinationHint={destinationHint}
          destinationEmptyText="Save beside the source"
        />

        {busy ? (
          <div className="ck-status-line" role="status" aria-live="polite">Adding task…</div>
        ) : null}
        <div className="ck-row ck-row-wrap">
          <button
            type="button"
            className="ck-btn"
            data-variant="primary"
            onClick={() => void submit()}
            disabled={busy}
          >
            {busy ? 'Adding…' : submitLabel}
          </button>
          <button type="button" className="ck-btn" onClick={onClose} disabled={busy}>Cancel</button>
        </div>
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
  const [draft, setDraft] = useState(() => newTaskDraft())
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const parsedUrls = useMemo(() => parseUrlList(isYouTube ? '' : urlText), [isYouTube, urlText])
  const parsedYouTube = useMemo(() => parseYouTubeList(isYouTube ? urlText : ''), [isYouTube, urlText])
  const count = isYouTube ? parsedYouTube.refs.length : parsedUrls.urls.length
  const invalid = isYouTube ? parsedYouTube.invalid : parsedUrls.invalid

  async function chooseDestination() {
    setError('')
    try {
      const folder = await onPickFolder()
      if (!folder) return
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
        aria-busy={busy ? 'true' : undefined}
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
          <SelectableTextarea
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
        <TaskOptionsFields
          idPrefix="ck-web-dialog"
          draft={draft}
          onChange={patch => setDraft(prev => ({ ...prev, ...patch }))}
          destination={destination}
          onChooseDestination={chooseDestination}
          destinationRequired
          destinationHint="Web and YouTube jobs need a folder for captures and results."
          destinationEmptyText="No folder chosen yet."
        />
        {busy ? (
          <div className="ck-status-line" role="status" aria-live="polite">Adding task…</div>
        ) : null}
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
