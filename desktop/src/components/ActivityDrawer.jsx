import { useEffect, useState } from 'react'

import { useFocusTrap } from '../focus.js'
import { SelectableInput } from '../selection.jsx'
import {
  errorMessage,
  groupRunItemsByTask,
  isRevealablePath,
  nextTabId,
  operationLabel,
  outputLabel,
  runProgress,
  statusLabel,
  stepLabel,
  taskStatusFromRun
} from '../helpers.js'

const ACTIVITY_TABS = ['runs', 'log']
const RUN_FILTERS = [
  ['all', 'All'],
  ['active', 'Active'],
  ['failed', 'Failed']
]

function RunItem({ item, onRevealPath }) {
  return (
    <article className="ck-run-item">
      <div className="ck-run-item-head">
        <div className="ck-stack-grow">
          <div className="ck-run-item-title">
            {item.source_display || item.source?.path || item.source?.url || item.source?.ref || 'Source'}
          </div>
          <div className="ck-run-meta">
            <span>{operationLabel(item.operation)}</span>
            <span>@{stepLabel(item.step)}</span>
          </div>
        </div>
        <span className="ck-badge" data-status={item.status}>{statusLabel(item.status)}</span>
      </div>
      {item.message ? (
        <div className="ck-message" data-tone={item.status === 'error' ? 'error' : undefined}>{item.message}</div>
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
                  aria-label={`Show ${outputLabel(output)} in folder`}
                  onClick={() => onRevealPath(output)}
                >
                  Show in folder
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
              aria-label={`Show report ${item.report_path} in folder`}
              onClick={() => onRevealPath(item.report_path)}
            >
              Show report in folder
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
            {item.suggestions.map((suggestion, index) => (
              <li key={index}>{suggestion}</li>
            ))}
          </ol>
        </details>
      ) : null}
    </article>
  )
}

function RunDetails({ run, entries, onRevealPath, defaultOpen = true }) {
  const groups = groupRunItemsByTask(run, entries)
  if (!run?.items?.length) {
    return <div className="ck-empty">This run has no expanded items yet.</div>
  }
  return (
    <div className="ck-run-groups">
      {groups.map(group => {
        const status = group.entry ? taskStatusFromRun(group.entry, run) : null
        return (
          <details key={group.entryId || group.title} className="ck-run-group" open={defaultOpen}>
            <summary className="ck-run-group-head">
              <span className="ck-run-group-title">{group.title}</span>
              <span className="ck-run-meta">
                <span>{operationLabel(group.operation)}</span>
                {status?.detail ? <span>{status.detail}</span> : null}
                <span>{group.items.length} step{group.items.length === 1 ? '' : 's'}</span>
              </span>
            </summary>
            <div className="ck-run-items">
              {group.items.map(item => (
                <RunItem key={item.id} item={item} onRevealPath={onRevealPath} />
              ))}
            </div>
          </details>
        )
      })}
    </div>
  )
}

function runCounts(run) {
  const items = Array.isArray(run?.items) ? run.items : []
  const counts = run?.counts || {}
  const total = counts.total ?? items.length
  const ok = counts.ok ?? 0
  const skipped = counts.skipped ?? 0
  const failed = counts.failed ?? 0
  const cancelled = counts.cancelled ?? 0
  return { total, ok, skipped, failed, cancelled, done: ok + skipped }
}

function countsLabel(counts) {
  return `Total ${counts.total} · Done ${counts.done} · Failed ${counts.failed}${counts.cancelled ? ` · Cancelled ${counts.cancelled}` : ''}`
}

export function ActivityDrawer({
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
  const trapRef = useFocusTrap(open, onClose)
  const [tab, setTab] = useState('runs')
  const [runFilter, setRunFilter] = useState('all')
  const [selectedRunId, setSelectedRunId] = useState('')
  const [historyRun, setHistoryRun] = useState(null)
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyError, setHistoryError] = useState('')
  const [logQuery, setLogQuery] = useState('')

  useEffect(() => {
    if (!open) return
    setHistoryError('')
  }, [open])

  const runRows = []
  const seenRunIds = new Set()
  for (const run of [activeRun, lastRun, ...(recentRuns || [])]) {
    if (!run?.id || seenRunIds.has(run.id)) continue
    seenRunIds.add(run.id)
    const counts = runCounts(run)
    runRows.push({
      id: run.id,
      status: run.status || 'completed',
      started_at: run.started_at || '',
      finished_at: run.finished_at || '',
      counts,
      run
    })
  }

  const filteredRows = runRows.filter(row => {
    if (runFilter === 'active') return row.status === 'running'
    if (runFilter === 'failed') return row.status === 'failed' || row.counts.failed > 0
    return true
  })

  const defaultRunId = activeRun?.id || lastRun?.id || runRows[0]?.id || ''
  const selectedId = runRows.some(row => row.id === selectedRunId) ? selectedRunId : defaultRunId
  const selectedRun =
    selectedId === activeRun?.id
      ? activeRun
      : selectedId === lastRun?.id
        ? lastRun
        : historyRun?.id === selectedId
          ? historyRun
          : null
  const selectedProgress = selectedRun ? runProgress(selectedRun) : null
  const selectedRunning = Boolean(selectedRun && selectedRun.status === 'running')
  const canRetry = Boolean(selectedRun && selectedProgress?.failed > 0 && !selectedRunning)
  const filteredLogs = logQuery.trim()
    ? logs.filter(line =>
        `${line.time || ''} ${line.level || ''} ${line.status || ''} ${line.text || ''}`
          .toLowerCase()
          .includes(logQuery.trim().toLowerCase())
      )
    : logs

  useEffect(() => {
    if (!open || !selectedId) return
    if (selectedId === activeRun?.id || selectedId === lastRun?.id) {
      setHistoryRun(null)
      setHistoryError('')
      setHistoryLoading(false)
      return undefined
    }
    if (historyRun?.id === selectedId) return undefined
    let cancelled = false
    setHistoryLoading(true)
    setHistoryError('')
    api
      .getRun(selectedId)
      .then(run => {
        if (!cancelled) setHistoryRun(run)
      })
      .catch(err => {
        if (!cancelled) {
          setHistoryRun(null)
          setHistoryError(errorMessage(err))
        }
      })
      .finally(() => {
        if (!cancelled) setHistoryLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, selectedId, activeRun?.id, lastRun?.id, api, historyRun?.id])

  if (!open) return null

  function handleTabKey(event, current) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const next = nextTabId(current, ACTIVITY_TABS, event.key)
    setTab(next)
    const el = document.getElementById(`ck-activity-tab-${next}`)
    if (el) el.focus()
  }

  function changeRunFilter(next) {
    setRunFilter(next)
    const matches = runRows.filter(row => {
      if (next === 'active') return row.status === 'running'
      if (next === 'failed') return row.status === 'failed' || row.counts.failed > 0
      return true
    })
    if (matches.length && !matches.some(row => row.id === selectedId)) {
      setSelectedRunId(matches[0].id)
    }
  }

  const current = selectedProgress?.current
  const currentStep = current && current.step ? ` · @${stepLabel(current.step)}` : ''

  return (
    <div
      className="ck-modal-backdrop"
      role="presentation"
      onMouseDown={event => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <aside
        ref={trapRef}
        className="ck-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ck-activity-title"
        tabIndex={-1}
      >
        <div className="ck-section-head">
          <h2 id="ck-activity-title" className="ck-section-title">Activity</h2>
          <button type="button" className="ck-btn" data-size="small" onClick={onClose}>Close</button>
        </div>
        <div className="ck-tabs" role="tablist" aria-label="Activity views">
          {[
            ['runs', 'Runs'],
            ['log', 'Log']
          ].map(([id, label]) => (
            <button
              key={id}
              id={`ck-activity-tab-${id}`}
              type="button"
              role="tab"
              aria-selected={tab === id ? 'true' : 'false'}
              aria-controls={`ck-activity-panel-${id}`}
              tabIndex={tab === id ? 0 : -1}
              className="ck-tab"
              data-active={tab === id ? 'true' : 'false'}
              onClick={() => setTab(id)}
              onKeyDown={event => handleTabKey(event, id)}
            >
              {label}
            </button>
          ))}
        </div>

        <div
          id="ck-activity-panel-runs"
          className={`ck-activity-body${tab === 'runs' ? '' : ' ck-hidden'}`}
          role="tabpanel"
          aria-labelledby="ck-activity-tab-runs"
          hidden={tab !== 'runs'}
        >
          {!runRows.length ? (
            <div className="ck-empty">No runs yet. Create and select tasks, then press Run tasks.</div>
          ) : (
            <>
              <div className="ck-row ck-row-between ck-row-wrap">
                <div className="ck-tabs" role="group" aria-label="Filter runs">
                  {RUN_FILTERS.map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      className="ck-tab"
                      data-active={runFilter === id ? 'true' : 'false'}
                      aria-pressed={runFilter === id}
                      onClick={() => changeRunFilter(id)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <span className="ck-muted">{filteredRows.length} of {runRows.length} runs</span>
              </div>

              {!filteredRows.length ? (
                <div className="ck-empty">No runs match this filter.</div>
              ) : (
                <div className="ck-run-history" role="group" aria-label="Runs">
                  {filteredRows.map(row => (
                    <button
                      key={row.id}
                      type="button"
                      className="ck-history-row"
                      data-active={row.id === selectedId ? 'true' : 'false'}
                      aria-pressed={row.id === selectedId}
                      onClick={() => setSelectedRunId(row.id)}
                    >
                      <div className="ck-stack-grow">
                        <div className="ck-row ck-row-between ck-row-wrap">
                          <strong className="ck-mono">Run {row.id}</strong>
                          <span className="ck-badge" data-status={row.status}>{statusLabel(row.status)}</span>
                        </div>
                        <span className="ck-muted">
                          {row.started_at || '—'}
                          {row.finished_at ? ` → ${row.finished_at}` : ''}
                        </span>
                        <span className="ck-kv">{countsLabel(row.counts)}</span>
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {!filteredRows.length ? null : !selectedId ? (
                <div className="ck-empty">Select a run to inspect its steps.</div>
              ) : historyError ? (
                <div className="ck-alert" role="alert" data-kind="error">{historyError}</div>
              ) : historyLoading && !selectedRun ? (
                <p className="ck-muted">Loading run…</p>
              ) : selectedRun ? (
                <>
                  <div className="ck-run-header">
                    <div className="ck-row ck-row-between ck-row-wrap">
                      <div className="ck-status-line" aria-live="polite">
                        {selectedProgress.summary}
                        {current
                          ? ` · Running ${operationLabel(current.operation)}${currentStep}${current.source_display ? ` ${current.source_display}` : ''}${selectedProgress.running > 1 ? ` (+${selectedProgress.running - 1} active)` : ''}`
                          : ''}
                      </div>
                      <div className="ck-row ck-row-wrap">
                        {selectedRunning ? (
                          <button
                            type="button"
                            className="ck-btn"
                            data-size="small"
                            data-variant="danger"
                            onClick={() => onCancelRun(selectedRun.id)}
                            disabled={runBusy}
                          >
                            Cancel
                          </button>
                        ) : null}
                        {canRetry ? (
                          <button
                            type="button"
                            className="ck-btn"
                            data-size="small"
                            onClick={() => onRetryFailed(selectedRun.id)}
                            disabled={runBusy}
                          >
                            Retry failed ({selectedProgress.failed})
                          </button>
                        ) : null}
                      </div>
                    </div>
                    <progress
                      className="ck-progress"
                      max={Math.max(1, selectedProgress.total)}
                      value={selectedProgress.processed}
                      aria-label={`Run progress ${selectedProgress.processed} of ${selectedProgress.total}`}
                    />
                    <div className="ck-kv">
                      {selectedRun.started_at ? <span>Started: {selectedRun.started_at}</span> : null}
                      {selectedRun.finished_at ? <span>Finished: {selectedRun.finished_at}</span> : null}
                      <span>Failed: {selectedProgress.failed}</span>
                      <span>Cancelled: {selectedProgress.cancelled}</span>
                    </div>
                    {selectedRun.fatal ? (
                      <div className="ck-alert" role="alert" data-kind="error">{selectedRun.fatal}</div>
                    ) : null}
                  </div>
                  <RunDetails
                    run={selectedRun}
                    entries={entries}
                    onRevealPath={onRevealPath}
                    defaultOpen
                  />
                </>
              ) : (
                <div className="ck-empty">Could not load this run.</div>
              )}
            </>
          )}
        </div>

        <div
          id="ck-activity-panel-log"
          className={`ck-activity-body${tab === 'log' ? '' : ' ck-hidden'}`}
          role="tabpanel"
          aria-labelledby="ck-activity-tab-log"
          hidden={tab !== 'log'}
        >
          <div className="ck-row ck-row-wrap">
            <SelectableInput
              className="ck-input ck-log-filter"
              wrapperClassName="ck-input-wrap ck-log-filter-wrap"
              type="search"
              value={logQuery}
              onChange={event => setLogQuery(event.target.value)}
              placeholder="Filter log lines…"
              aria-label="Filter activity log"
            />
            <span className="ck-chip">
              {filteredLogs.length === logs.length
                ? `${logs.length} / 500 lines`
                : `${filteredLogs.length} of ${logs.length} lines`}
            </span>
            <button type="button" className="ck-btn" data-size="small" onClick={onClearLogs} disabled={!logs.length}>
              Clear local
            </button>
          </div>
          <div className="ck-log" role="log" aria-label="Activity log">
            {!logs.length ? (
              <div className="ck-muted">No log lines yet. Start a task or change a setting to generate activity.</div>
            ) : !filteredLogs.length ? (
              <div className="ck-muted">No log lines match this filter.</div>
            ) : (
              filteredLogs.map(line => (
                <div key={line.seq} className="ck-log-line" data-status={line.status || ''}>
                  <span className="ck-log-time">{line.time || ''}</span>
                  <span className="ck-log-status">{line.status || line.level || 'INFO'}</span>
                  <span className="ck-log-text">{line.text || ''}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </aside>
    </div>
  )
}
