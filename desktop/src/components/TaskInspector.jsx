import { useEffect, useMemo, useState } from 'react'

import {
  OPERATIONS,
  allowedOperationsFor,
  buildBulkOperationPatches,
  bulkOperationOptions,
  buildEntryPatch,
  destinationLabel,
  draftFromEntry,
  errorMessage,
  operationLabel,
  resolvedDestinationLabel,
  sourceKey,
  sourceLabel
} from '../helpers.js'
import { OperationFields } from './OperationFields.jsx'

export function TaskInspector({
  selectedEntries,
  entry,
  onApply,
  onRemove,
  onRemoveSelected,
  onBulkOperation,
  onBulkDestination,
  onPickFolder
}) {
  const selectionCount = selectedEntries.length
  const [draft, setDraft] = useState(() => (entry ? draftFromEntry(entry) : null))
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [saving, setSaving] = useState(false)
  const [bulkError, setBulkError] = useState('')
  const [bulkOperation, setBulkOperation] = useState('')
  const [bulkBusy, setBulkBusy] = useState(false)

  useEffect(() => {
    setDraft(entry ? draftFromEntry(entry) : null)
    setError('')
    setStatus('')
  }, [entry?.id])

  const validBulkOps = useMemo(() => bulkOperationOptions(selectedEntries), [selectedEntries])

  useEffect(() => {
    if (validBulkOps.length && !validBulkOps.includes(bulkOperation)) {
      setBulkOperation(validBulkOps[0])
    } else if (!validBulkOps.length && bulkOperation) {
      setBulkOperation('')
    }
  }, [validBulkOps, bulkOperation])

  const validationError = useMemo(() => {
    if (!draft) return ''
    try {
      buildEntryPatch(draft)
      return ''
    } catch (err) {
      return errorMessage(err)
    }
  }, [draft])

  if (selectionCount === 0) {
    return (
      <aside className="ck-section ck-inspector" aria-labelledby="ck-inspector-title">
        <h2 id="ck-inspector-title" className="ck-section-title">Task settings</h2>
        <div className="ck-empty">Select a task to edit its settings, or use an Add button to create one.</div>
      </aside>
    )
  }

  if (selectionCount > 1) {
    async function applyBulkOperation() {
      if (!bulkOperation || bulkBusy) return
      setBulkError('')
      setBulkBusy(true)
      try {
        await onBulkOperation(buildBulkOperationPatches(selectedEntries, bulkOperation))
      } catch (err) {
        setBulkError(errorMessage(err))
      } finally {
        setBulkBusy(false)
      }
    }

    async function chooseBulkDestination() {
      if (bulkBusy) return
      setBulkError('')
      setBulkBusy(true)
      try {
        const folder = await onPickFolder()
        if (!folder) {
          setBulkError('Could not choose folder.')
          return
        }
        await onBulkDestination(folder.path)
      } catch (err) {
        setBulkError(errorMessage(err))
      } finally {
        setBulkBusy(false)
      }
    }

    return (
      <aside className="ck-section ck-inspector" aria-labelledby="ck-inspector-title">
        <div className="ck-section-head">
          <h2 id="ck-inspector-title" className="ck-section-title">Task settings</h2>
          <span className="ck-chip">{selectionCount} selected</span>
        </div>
        {bulkError ? <div className="ck-alert" role="alert" data-kind="error">{bulkError}</div> : null}
        <div className="ck-field">
          <label htmlFor="ck-bulk-operation">Apply operation</label>
          <select
            id="ck-bulk-operation"
            className="ck-input"
            value={bulkOperation}
            onChange={event => setBulkOperation(event.target.value)}
            disabled={!validBulkOps.length || bulkBusy}
          >
            {!validBulkOps.length ? <option value="">No shared operation</option> : null}
            {OPERATIONS.filter(op => validBulkOps.includes(op.id)).map(op => (
              <option key={op.id} value={op.id}>{op.label}</option>
            ))}
          </select>
          <span className="ck-field-hint">
            {validBulkOps.length
              ? 'Operation apply is available only when valid for every selected task.'
              : 'No operation is valid for every selected task with their current sources and folders.'}
          </span>
        </div>
        <div className="ck-row ck-row-wrap">
          <button
            type="button"
            className="ck-btn"
            data-variant="primary"
            onClick={() => void applyBulkOperation()}
            disabled={!bulkOperation || bulkBusy}
          >
            {bulkBusy ? 'Applying…' : `Apply ${bulkOperation ? operationLabel(bulkOperation) : 'operation'}`}
          </button>
          <button
            type="button"
            className="ck-btn"
            onClick={() => void chooseBulkDestination()}
            disabled={bulkBusy}
          >
            Set output folder…
          </button>
          <button
            type="button"
            className="ck-btn"
            data-variant="danger"
            onClick={() => void onRemoveSelected()}
            disabled={bulkBusy}
          >
            Remove tasks
          </button>
        </div>
      </aside>
    )
  }

  if (!entry || !draft) {
    return (
      <aside className="ck-section ck-inspector" aria-labelledby="ck-inspector-title">
        <h2 id="ck-inspector-title" className="ck-section-title">Task settings</h2>
        <div className="ck-empty">This task is no longer in the list.</div>
      </aside>
    )
  }

  const hasWorkdoc = draft.sources.some(source => source.kind === 'workdoc')
  const allowedOps = allowedOperationsFor(hasWorkdoc)
  const localOnly = draft.sources.length > 0 && draft.sources.every(source => source.kind === 'file' || source.kind === 'folder')
  const destinationEntry = { ...entry, ...draft }
  const destinationText = destinationLabel(destinationEntry)
  const resolvedDestination = resolvedDestinationLabel(destinationEntry)

  function update(patch) {
    setDraft(prev => ({ ...prev, ...patch }))
  }

  function changeOperation(nextOperation) {
    setDraft(prev => {
      const next = { ...prev, operation: nextOperation }
      if (
        nextOperation === 'summarize' &&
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
      update({ destination: folder.path })
    } catch (err) {
      setError(errorMessage(err) || 'Could not choose folder.')
    }
  }

  async function apply() {
    if (saving) return
    setError('')
    setStatus('')
    if (validationError) {
      setError(validationError)
      return
    }
    setSaving(true)
    try {
      const patch = buildEntryPatch(draft)
      const saved = await onApply(entry.id, patch)
      if (saved) setDraft(draftFromEntry(saved))
      setStatus('Changes saved.')
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <aside className="ck-section ck-inspector" aria-labelledby="ck-inspector-title">
      <div className="ck-section-head">
        <h2 id="ck-inspector-title" className="ck-section-title">Task settings</h2>
        <span className="ck-chip">{selectedEntries.length} selected</span>
      </div>
      {error ? <div className="ck-alert" role="alert" data-kind="error">{error}</div> : null}
      {status ? <div className="ck-alert" role="status" data-kind="ok">{status}</div> : null}

      <div className="ck-field">
        <span className="ck-label">Sources ({draft.sources.length})</span>
        <div className="ck-source-list">
          {draft.sources.map(source => (
            <div key={sourceKey(source)} className="ck-source-row">
              <span className="ck-source-text" title={source.path || source.url || source.ref || source.doc_id}>
                {sourceLabel(source)}
              </span>
              <button
                type="button"
                className="ck-x"
                aria-label={`Remove source ${sourceLabel(source)}`}
                disabled={draft.sources.length <= 1}
                onClick={() => update({ sources: draft.sources.filter(item => sourceKey(item) !== sourceKey(source)) })}
              >
                ×
              </button>
            </div>
          ))}
        </div>
      </div>

      <div className="ck-field">
        <label htmlFor="ck-inspector-operation">Operation</label>
        <select
          id="ck-inspector-operation"
          className="ck-input"
          value={draft.operation}
          onChange={event => changeOperation(event.target.value)}
        >
          {allowedOps.map(id => (
            <option key={id} value={id}>{operationLabel(id)}</option>
          ))}
        </select>
        {hasWorkdoc ? (
          <span className="ck-field-hint">Working text supports Summarize, Analyze, Research and Suggest topics in tasks.</span>
        ) : null}
      </div>

      <OperationFields draft={draft} onChange={update} idPrefix="ck-inspector" />

      <div className="ck-field">
        <span className="ck-label">Save results in</span>
        <div className="ck-row ck-row-wrap">
          <button type="button" className="ck-btn" onClick={() => void chooseDestination()}>
            {draft.destination ? 'Change folder…' : 'Choose folder…'}
          </button>
          {draft.destination && localOnly ? (
            <button type="button" className="ck-btn" data-size="small" onClick={() => update({ destination: '' })}>
              Use source folder
            </button>
          ) : null}
        </div>
        <span className="ck-mono ck-muted" aria-live="polite">
          {destinationText}
        </span>
        {resolvedDestination && resolvedDestination !== destinationText ? (
          <span className="ck-mono ck-muted">{resolvedDestination}</span>
        ) : null}
        <span className="ck-field-hint">
          Required for web/YouTube captures, research, and working text files. Local files without a folder write beside the source.
        </span>
      </div>

      {validationError ? (
        <div className="ck-field-hint" data-tone="error" role="status">{validationError}</div>
      ) : null}

      <div className="ck-row ck-row-wrap">
        <button
          type="button"
          className="ck-btn"
          data-variant="primary"
          onClick={() => void apply()}
          disabled={saving}
        >
          {saving ? 'Saving…' : 'Apply changes'}
        </button>
        <button
          type="button"
          className="ck-btn"
          data-variant="danger"
          onClick={() => void onRemove(entry.id)}
          disabled={saving}
        >
          Remove task
        </button>
      </div>
    </aside>
  )
}
