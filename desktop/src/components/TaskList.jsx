import { useMemo, useState } from 'react'

import { runProgress, taskStatusFromRun } from '../helpers.js'
import { TaskRow } from './TaskRow.jsx'

export function TaskList({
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
  const [dragId, setDragId] = useState('')
  const latestRun = activeRun || lastRun
  const allSelected = entries.length > 0 && entries.every(entry => selectedIds.has(entry.id))
  const selectedEntries = entries.filter(entry => selectedIds.has(entry.id))
  const selectedCount = selectedEntries.length
  const progress = runProgress(activeRun)
  const statusInfo = useMemo(() => {
    const map = new Map()
    for (const entry of entries) {
      map.set(entry.id, taskStatusFromRun(entry, latestRun))
    }
    return map
  }, [entries, latestRun])

  return (
    <section className="ck-section ck-task-section" aria-labelledby="ck-tasks-title">
      <div className="ck-section-head">
        <div className="ck-stack">
          <h2 id="ck-tasks-title" className="ck-section-title">
            Tasks ({entries.length})
          </h2>
          {runRunning ? (
            <p className="ck-note" role="note">A run is in progress. Changes apply to the next run.</p>
          ) : null}
        </div>
        <div className="ck-row ck-row-wrap">
          <label className="ck-check-row">
            <input
              type="checkbox"
              checked={allSelected}
              onChange={onSelectAll}
              disabled={!entries.length}
              aria-label="Select all tasks"
            />
            Select all
          </label>
          <label
            className="ck-check-row"
            title="Run up to 8 model, analysis and research items concurrently. YouTube requests and retrieval connections to the same domain stay globally paced."
          >
            <input
              type="checkbox"
              checked={Boolean(parallelLlm)}
              onChange={event => onParallelLlmChange(event.target.checked)}
              disabled={runBusy}
              aria-label="Parallel LLM processing for batch runs"
            />
            Parallel LLM processing
          </label>
          {runRunning ? (
            <button
              type="button"
              className="ck-btn"
              data-variant="danger"
              onClick={onCancelRun}
              disabled={runBusy}
            >
              Cancel current run
            </button>
          ) : null}
          <button
            type="button"
            className="ck-btn"
            onClick={onClearQueue}
            disabled={!entries.length || runBusy || clearBusy || clearOpen}
          >
            {clearBusy ? 'Clearing…' : 'Clear queue'}
          </button>
          {runRunning ? null : (
            <button
              type="button"
              className="ck-btn"
              data-variant="primary"
              onClick={onRun}
              disabled={!selectedCount || runBusy}
              title={selectedCount ? undefined : 'Select at least one task to run'}
            >
              {runBusy
                ? 'Starting…'
                : selectedCount
                  ? `Run ${selectedCount} task${selectedCount === 1 ? '' : 's'}`
                  : 'Run tasks'}
            </button>
          )}
        </div>
      </div>

      {runRunning ? (
        <div className="ck-run-strip" aria-live="polite">
          <div className="ck-row ck-row-between ck-row-wrap">
            <span>
              Working · {progress.summary}
              {progress.current
                ? ` · ${progress.current.source_display || progress.current.operation}${progress.running > 1 ? ` (+${progress.running - 1} active)` : ''}`
                : ''}
            </span>
            <div className="ck-row ck-row-wrap">
              <button type="button" className="ck-btn" data-size="small" onClick={onOpenActivity}>
                Open activity
              </button>
              <button
                type="button"
                className="ck-btn"
                data-size="small"
                data-variant="danger"
                onClick={onCancelRun}
                disabled={runBusy}
              >
                Cancel
              </button>
            </div>
          </div>
          <progress
            className="ck-progress"
            max={Math.max(1, progress.total)}
            value={progress.processed}
            aria-label={`Run progress ${progress.processed} of ${progress.total}`}
          />
        </div>
      ) : null}

      {entries.length === 0 ? (
        <div className="ck-empty ck-empty-state">
          <h3 className="ck-subhead">Nothing to process yet</h3>
          <p className="ck-muted">
            Use the Add to tasks toolbar above to add files, a folder, a web page, or YouTube.
          </p>
        </div>
      ) : (
        <div className="ck-task-list" role="list" aria-label="Tasks">
          {entries.map((entry, index) => (
            <TaskRow
              key={entry.id}
              entry={entry}
              index={index}
              total={entries.length}
              selected={selectedIds.has(entry.id)}
              status={statusInfo.get(entry.id) || taskStatusFromRun(entry, null)}
              runRunning={runRunning}
              runId={latestRun?.id || ''}
              onToggle={onToggleSelect}
              onSelect={onSelectTask}
              onMove={onMove}
              onDragStart={setDragId}
              onDragOver={event => event.preventDefault()}
              onDrop={targetId => {
                if (dragId && dragId !== targetId) onReorder(dragId, targetId)
                setDragId('')
              }}
              onDragEnd={() => setDragId('')}
              onRemove={onRemove}
              onRetryFailed={onRetryFailed}
              onRevealPath={onRevealPath}
            />
          ))}
        </div>
      )}

      {selectedEntries.length > 1 ? (
        <div className="ck-bulk-bar" role="region" aria-label="Selected task actions">
          <span>{selectedEntries.length} selected</span>
          <button type="button" className="ck-btn" data-size="small" onClick={onBulkDestination}>
            Set output folder…
          </button>
          <button
            type="button"
            className="ck-btn"
            data-size="small"
            data-variant="danger"
            onClick={onRemoveSelected}
          >
            Remove
          </button>
        </div>
      ) : null}
    </section>
  )
}
