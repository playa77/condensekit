import { useEffect, useRef, useState } from 'react'

import {
  buildBatchEntry,
  errorMessage,
  operationLabel,
  parseApiError,
  quickStatusLabel
} from '../helpers.js'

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

function NewTextForm({ api, idPrefix, onCreated, onCancel, autoFocus = false }) {
  const [title, setTitle] = useState('')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function create() {
    if (busy) return
    setError('')
    if (!title.trim()) {
      setError('Enter a title for the text.')
      return
    }
    if (!text.trim()) {
      setError('Enter some text.')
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
    <div className="ck-subcard" role="group" aria-label="New text">
      {error ? (
        <div className="ck-alert" role="alert" data-kind="error">
          {error}
        </div>
      ) : null}
      <div className="ck-field">
        <label htmlFor={`${idPrefix}-title`}>Text title</label>
        <input
          id={`${idPrefix}-title`}
          className="ck-input"
          type="text"
          value={title}
          onChange={event => setTitle(event.target.value)}
          placeholder="Untitled"
          autoFocus={autoFocus}
        />
      </div>
      <div className="ck-field">
        <label htmlFor={`${idPrefix}-text`}>Text</label>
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
          {busy ? 'Creating…' : 'Create text'}
        </button>
        <button type="button" className="ck-btn" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
      </div>
    </div>
  )
}

export function EditorView({
  ctx,
  api,
  workdocs,
  setWorkdocs,
  refreshWorkdocs,
  onQuickActiveChange,
  onTaskAdded,
  onPickFolder,
  lastFolder,
  openNewSignal,
  onNewTextConsumed
}) {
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
  const [showNewText, setShowNewText] = useState(false)
  const [autoFocusNewText, setAutoFocusNewText] = useState(false)
  const [applying, setApplying] = useState(false)
  const [restoring, setRestoring] = useState(false)
  const [copying, setCopying] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [destination, setDestination] = useState(() => String(lastFolder || ''))
  const [addingTask, setAddingTask] = useState(false)

  const quickPollBusy = useRef(false)
  const savingRef = useRef(false)
  const selectedDocIdRef = useRef('')
  const seenNewSignalRef = useRef(openNewSignal)

  useEffect(() => {
    selectedDocIdRef.current = selectedDocId
  }, [selectedDocId])

  useEffect(() => {
    if (!destination && lastFolder) setDestination(lastFolder)
  }, [lastFolder, destination])

  useEffect(() => {
    if (openNewSignal <= 0) {
      seenNewSignalRef.current = openNewSignal
      return
    }
    if (openNewSignal > seenNewSignalRef.current) {
      seenNewSignalRef.current = openNewSignal
      setShowNewText(true)
      setAutoFocusNewText(true)
      setEditorError('')
      if (onNewTextConsumed) onNewTextConsumed()
    }
  }, [openNewSignal, onNewTextConsumed])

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
      return setEditorError('Wait for or cancel the active quick operation before switching texts.')
    if (!options.force && doc && doc.id !== docId && dirty) {
      setEditorError('Save or discard your unsaved changes before opening another text.')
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

  function handleTextCreated(created) {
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
    setEditorStatus(`Created text "${created.title}".`)
    setShowNewText(false)
    setAutoFocusNewText(false)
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
        setConflict({ message: info.message || 'The text changed in another window.', headRev: info.headRev || null })
      } else {
        setEditorError(info.message)
      }
      return null
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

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
      setEditorStatus('Deleted the working text and its revision history.')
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
    if (!doc) return setEditorError('Select or create working text first.')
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
      setEditorStatus(quickStatusLabel(job))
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
        setEditorError('Translation or proofreading finished without a result revision.')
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
        setEditorStatus(`Text changed while ${job.operation} was running — review the proposed result.`)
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
        `${quickStatusLabel(job)} completed${job.direction ? ` (${job.direction})` : ''}.`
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
    if (!quickJob || !['queued', 'running'].includes(quickJob.status)) return undefined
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
        setConflict({ message: info.message || 'The text changed again.', headRev: info.headRev || null })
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
        setConflict({ message: info.message || 'The text changed in another window.', headRev: info.headRev || null })
      } else {
        setEditorError(info.message)
      }
    } finally {
      setRestoring(false)
    }
  }

  async function chooseDestination() {
    setEditorError('')
    try {
      const folder = await onPickFolder()
      if (!folder) return
      setDestination(folder.path)
    } catch (err) {
      setEditorError(errorMessage(err) || 'Could not choose folder.')
    }
  }

  async function addToTasks() {
    if (addingTask) return
    if (!doc) {
      setEditorError('Select or create working text first.')
      return
    }
    if (quickBusy || savingRef.current) {
      setEditorError('Wait for the active operation or autosave to finish before adding to tasks.')
      return
    }
    setEditorError('')
    setEditorStatus('')
    setAddingTask(true)
    try {
      let activeDoc = doc
      if (dirty) {
        activeDoc = await saveDoc({ automatic: true })
        if (!activeDoc) return
      }
      let target = destination
      if (!target) {
        const folder = await onPickFolder()
        if (!folder) {
          setEditorError('Choose a folder for task results before adding to tasks.')
          return
        }
        target = folder.path
        setDestination(target)
      }
      const entry = buildBatchEntry({
        sources: [],
        workdocId: doc.id,
        workdoc: activeDoc,
        operation: 'summarize',
        ratios: ['10x'],
        wordTarget: '',
        analyze: false,
        language: 'auto',
        instructions: '',
        destination: target
      })
      const result = await api.addEntry(entry)
      if (onTaskAdded) onTaskAdded(result)
      setEditorStatus(`Added "${activeDoc.title}" to tasks.`)
    } catch (err) {
      setEditorError(errorMessage(err))
    } finally {
      setAddingTask(false)
    }
  }

  return (
    <section className="ck-section ck-editor-view" aria-labelledby="ck-editor-title">
      <div className="ck-section-head">
        <h2 id="ck-editor-title" className="ck-section-title">Working text</h2>
        <div className="ck-row ck-row-wrap">
          <button
            type="button"
            className="ck-btn"
            data-size="small"
            onClick={() => {
              setAutoFocusNewText(false)
              setShowNewText(prev => !prev)
            }}
            disabled={quickBusy}
          >
            {showNewText ? 'Close new text' : 'New text'}
          </button>
          <button type="button" className="ck-btn" data-size="small" onClick={() => void refreshWorkdocs()}>
            Refresh list
          </button>
          {doc && !quickBusy ? (
            !confirmDelete ? (
              <button type="button" className="ck-btn" data-size="small" data-variant="danger" onClick={() => setConfirmDelete(true)}>
                Delete text…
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
      {showNewText ? (
        <NewTextForm
          api={api}
          idPrefix="ck-editor-newtext"
          onCreated={handleTextCreated}
          onCancel={() => {
            setShowNewText(false)
            setAutoFocusNewText(false)
          }}
          autoFocus={autoFocusNewText}
        />
      ) : null}
      <div className="ck-editor-layout ck-editor-columns">
        <div className="ck-field">
          <span className="ck-label">Working text ({workdocs.length})</span>
          {workdocs.length === 0 ? (
            <div className="ck-empty">No working text yet. Use New text to create one.</div>
          ) : (
            <div className="ck-doc-list" role="group" aria-label="Working text">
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
            <p className="ck-muted">Loading text…</p>
          ) : !doc ? (
            <div className="ck-empty">Select working text or create new text.</div>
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
                <label htmlFor="ck-editor-text">Text</label>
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
                  title={dirty ? 'Saves current edits, then translates them' : 'Translate the saved text'}
                >
                  Translate
                </button>
                <button
                  type="button"
                  className="ck-btn"
                  onClick={() => void startTransform('proofread')}
                  disabled={quickBusy || saving}
                  title={dirty ? 'Saves current edits, then proofreads them' : 'Proofread the saved text'}
                >
                  Proofread
                </button>
                {quickBusy ? (
                  <button type="button" className="ck-btn" data-variant="danger" onClick={() => void cancelQuick()}>
                    Cancel {operationLabel(quickJob?.operation || '')}
                  </button>
                ) : null}
              </div>
              {quickJob ? (
                <div className="ck-status-line" role="status" aria-live="polite">
                  {quickStatusLabel(quickJob)}
                  {quickJob.direction ? ` · ${quickJob.direction}` : ''}
                  {quickJob.words_in || quickJob.words_out
                    ? ` · ${quickJob.words_in}→${quickJob.words_out} words`
                    : ''}
                </div>
              ) : null}
              <div className="ck-subcard">
                <span className="ck-subhead">Add to tasks</span>
                <div className="ck-field">
                  <span className="ck-label">Save results in</span>
                  <div className="ck-row ck-row-wrap">
                    <button type="button" className="ck-btn" data-size="small" onClick={() => void chooseDestination()}>
                      {destination ? 'Change folder…' : 'Choose folder…'}
                    </button>
                    <span className="ck-mono ck-muted">{destination || 'No folder chosen yet.'}</span>
                  </div>
                  <span className="ck-field-hint">
                    Creates a Summarize task with a 10x target for the current revision; adjust it in Task settings.
                  </span>
                </div>
                <div className="ck-row ck-row-wrap">
                  <button
                    type="button"
                    className="ck-btn"
                    data-variant="primary"
                    onClick={() => void addToTasks()}
                    disabled={addingTask || quickBusy}
                  >
                    {addingTask ? 'Adding…' : 'Add to tasks'}
                  </button>
                </div>
              </div>
              {proposed ? (
                <div className="ck-proposed" role="region" aria-label="Proposed transform result">
                  <strong>
                    Proposed result from {proposed.job?.operation || 'transform'} — the text changed while it ran.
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
