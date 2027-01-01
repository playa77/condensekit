import { useEffect, useMemo, useState } from 'react'

import {
  OPERATIONS,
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
import { CloseIcon } from '../icons.jsx'
import { Alert, Button, EmptyState, Field, IconButton } from '../ui.jsx'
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
        <EmptyState>Select a task to edit its settings, or use an Add button to create one.</EmptyState>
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
        if (!folder) return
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
        {bulkError ? <Alert kind="error">{bulkError}</Alert> : null}
        <Field
          htmlFor="ck-bulk-operation"
          label="Apply operation"
          hint={
            validBulkOps.length
              ? 'Operation apply is available only when valid for every selected task.'
              : 'No operation is valid for every selected task with their current sources and folders.'
          }
        >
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
        </Field>
        <div className="ck-row ck-row-wrap">
          <Button
            variant="primary"
            onClick={() => void applyBulkOperation()}
            disabled={!bulkOperation || bulkBusy}
          >
            {bulkBusy ? 'Applying…' : `Apply ${bulkOperation ? operationLabel(bulkOperation) : 'operation'}`}
          </Button>
          <Button
            onClick={() => void chooseBulkDestination()}
            disabled={bulkBusy}
          >
            Set output folder…
          </Button>
          <Button
            variant="danger"
            onClick={() => void onRemoveSelected()}
            disabled={bulkBusy}
          >
            Remove tasks
          </Button>
        </div>
      </aside>
    )
  }

  if (!entry || !draft) {
    return (
      <aside className="ck-section ck-inspector" aria-labelledby="ck-inspector-title">
        <h2 id="ck-inspector-title" className="ck-section-title">Task settings</h2>
        <EmptyState>This task is no longer in the list.</EmptyState>
      </aside>
    )
  }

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
      if (!folder) return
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
      {error ? <Alert kind="error">{error}</Alert> : null}
      {status ? <Alert kind="ok" role="status">{status}</Alert> : null}

      <Field label={`Sources (${draft.sources.length})`}>
        <div className="ck-source-list">
          {draft.sources.map(source => (
            <div key={sourceKey(source)} className="ck-source-row">
              <span className="ck-source-text" title={source.path || source.url || source.ref || sourceLabel(source)}>
                {sourceLabel(source)}
              </span>
              <IconButton
                className="ck-x"
                label={`Remove source ${sourceLabel(source)}`}
                disabled={draft.sources.length <= 1}
                onClick={() => update({ sources: draft.sources.filter(item => sourceKey(item) !== sourceKey(source)) })}
              >
                <CloseIcon />
              </IconButton>
            </div>
          ))}
        </div>
      </Field>

      <Field htmlFor="ck-inspector-operation" label="Operation">
        <select
          id="ck-inspector-operation"
          className="ck-input"
          value={draft.operation}
          onChange={event => changeOperation(event.target.value)}
        >
          {OPERATIONS.map(op => (
            <option key={op.id} value={op.id}>{op.label}</option>
          ))}
        </select>
      </Field>

      <OperationFields draft={draft} onChange={update} idPrefix="ck-inspector" />

      <Field label="Save results in">
        <div className="ck-row ck-row-wrap">
          <Button onClick={() => void chooseDestination()}>
            {draft.destination ? 'Change folder…' : 'Choose folder…'}
          </Button>
          {draft.destination && localOnly ? (
            <Button size="small" onClick={() => update({ destination: '' })}>
              Use source folder
            </Button>
          ) : null}
        </div>
        <span className="ck-mono ck-muted" aria-live="polite">
          {destinationText}
        </span>
        {resolvedDestination && resolvedDestination !== destinationText ? (
          <span className="ck-mono ck-muted">{resolvedDestination}</span>
        ) : null}
        <span className="ck-field-hint">
          Local files and folders without a folder write beside the source. Required for web/YouTube captures and deep research.
        </span>
      </Field>

      {validationError ? (
        <div className="ck-field-hint" data-tone="error" role="status">{validationError}</div>
      ) : null}

      <div className="ck-row ck-row-wrap">
        <Button
          variant="primary"
          onClick={() => void apply()}
          disabled={saving}
        >
          {saving ? 'Saving…' : 'Apply changes'}
        </Button>
        <Button
          variant="danger"
          onClick={() => void onRemove(entry.id)}
          disabled={saving}
        >
          Remove task
        </Button>
      </div>
    </aside>
  )
}
