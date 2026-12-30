import { useEffect, useState } from 'react'

import { useFocusTrap } from '../focus.js'
import {
  errorMessage,
  groupRunItemsByTask,
  isRevealablePath,
  nextTabId,
  operationLabel,
  outputLabel,
  quickStatusLabel,
  runProgress,
  statusLabel,
  stepLabel,
  taskStatusFromRun,
  workdocTitle
} from '../helpers.js'

const ACTIVITY_TABS = ['current', 'history', 'log']

function RunItem({ item, titles, onRevealPath }) {
  return (
    <article className="ck-run-item">
      <div className="ck-run-item-head">
        <div className="ck-stack-grow">
          <div className="ck-run-item-title">
            {item.source_display || item.source?.path || item.source?.url || (item.source?.doc_id ? workdocTitle(titles, item.source.doc_id) : 'Source')}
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

function RunDetails({ run, entries, titles, onRevealPath, defaultOpen = true }) {
  const groups = groupRunItemsByTask(run, entries, titles)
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
                <RunItem key={item.id} item={item} titles={titles} onRevealPath={onRevealPath} />
              ))}
            </div>
          </details>
        )
      })}
    </div>
  )
}

export function ActivityDrawer({
  open,
  onClose,
  api,
  activeRun,
  lastRun,
  recentRuns,
  entries,
  titles,
  quickJobs,
  logs,
  onClearLogs,
  onCancelRun,
  onRetryFailed,
  onRevealPath,
  runBusy
}) {
  const trapRef = useFocusTrap(open, onClose)
  const [tab, setTab] = useState('current')
  const [historyRun, setHistoryRun] = useState(null)
  const [historyId, setHistoryId] = useState('')
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyError, setHistoryError] = useState('')

  useEffect(() => {
    if (!open) return
    setHistoryError('')
  }, [open])

  if (!open) return null

  const currentRun = activeRun || lastRun
  const currentProgress = runProgress(currentRun)
  const runRunning = Boolean(activeRun && activeRun.status === 'running')
  const canRetry = Boolean(currentRun && currentProgress.failed > 0 && !runRunning)
  const quickActive = (quickJobs || []).filter(job => ['queued', 'running'].includes(job.status))

  function handleTabKey(event, current) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const next = nextTabId(current, ACTIVITY_TABS, event.key)
    setTab(next)
    const el = document.getElementById(`ck-activity-tab-${next}`)
    if (el) el.focus()
  }

  const current = currentProgress.current
  const currentStep = current && current.step ? ` · @${stepLabel(current.step)}` : ''

  async function openHistoryRun(runId) {
    setHistoryId(runId)
    setHistoryLoading(true)
    setHistoryError('')
    try {
      const run = await api.getRun(runId)
      setHistoryRun(run)
    } catch (err) {
      setHistoryRun(null)
      setHistoryError(errorMessage(err))
    } finally {
      setHistoryLoading(false)
    }
  }

  return (
    <div
      className="ck-drawer-backdrop"
      role="presentation"
      onMouseDown={event => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <aside
        ref={trapRef}
        className="ck-drawer"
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
            ['current', 'Current'],
            ['history', 'History'],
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
          id="ck-activity-panel-current"
          className={`ck-drawer-body${tab === 'current' ? '' : ' ck-hidden'}`}
          role="tabpanel"
          aria-labelledby="ck-activity-tab-current"
          hidden={tab !== 'current'}
        >
            {quickActive.length ? (
              <div className="ck-subcard">
                <span className="ck-subhead">Quick editor work</span>
                {quickActive.map(job => (
                  <div key={job.id} className="ck-status-line" role="status" aria-live="polite">
                    {quickStatusLabel(job)} · {operationLabel(job.operation)} · {job.title || workdocTitle(titles, job.doc_id)}
                  </div>
                ))}
              </div>
            ) : null}
            {!currentRun ? (
              <div className="ck-empty">No run yet. Create tasks and press Run tasks.</div>
            ) : (
              <>
                <div className="ck-run-header">
                  <div className="ck-row ck-row-between ck-row-wrap">
                    <strong>
                      {runRunning ? 'Current run' : 'Latest run'} · {statusLabel(currentRun.status)}
                    </strong>
                    <div className="ck-row ck-row-wrap">
                      {runRunning ? (
                        <button
                          type="button"
                          className="ck-btn"
                          data-size="small"
                          data-variant="danger"
                          onClick={() => onCancelRun(currentRun.id)}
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
                          onClick={() => onRetryFailed(currentRun.id)}
                          disabled={runBusy}
                        >
                          Retry failed ({currentProgress.failed})
                        </button>
                      ) : null}
                    </div>
                  </div>
                  <div className="ck-status-line" aria-live="polite">
                    {currentProgress.summary}
                    {current
                      ? ` · Running ${operationLabel(current.operation)}${currentStep}${current.source_display ? ` ${current.source_display}` : ''}`
                      : ''}
                  </div>
                  <progress
                    className="ck-progress"
                    max={Math.max(1, currentProgress.total)}
                    value={currentProgress.processed}
                    aria-label={`Run progress ${currentProgress.processed} of ${currentProgress.total}`}
                  />
                  <div className="ck-kv">
                    <span className="ck-mono">Run {currentRun.id}</span>
                    {currentRun.started_at ? <span>Started: {currentRun.started_at}</span> : null}
                    {currentRun.finished_at ? <span>Finished: {currentRun.finished_at}</span> : null}
                    <span>Failed: {currentProgress.failed}</span>
                    <span>Cancelled: {currentProgress.cancelled}</span>
                  </div>
                  {currentRun.fatal ? (
                    <div className="ck-alert" role="alert" data-kind="error">{currentRun.fatal}</div>
                  ) : null}
                </div>
                <RunDetails
                  run={currentRun}
                  entries={entries}
                  titles={titles}
                  onRevealPath={onRevealPath}
                  defaultOpen
                />
              </>
            )}
        </div>

        <div
          id="ck-activity-panel-history"
          className={`ck-drawer-body${tab === 'history' ? '' : ' ck-hidden'}`}
          role="tabpanel"
          aria-labelledby="ck-activity-tab-history"
          hidden={tab !== 'history'}
        >
            {!recentRuns?.length ? (
              <div className="ck-empty">No run history yet.</div>
            ) : (
              <div className="ck-run-history">
                {recentRuns.map(item => (
                  <div key={item.id} className="ck-history-row" data-active={item.id === historyId ? 'true' : 'false'}>
                    <div className="ck-stack-grow">
                      <strong>{statusLabel(item.status)}</strong>
                      <span className="ck-muted">
                        {item.started_at || '—'}
                        {item.finished_at ? ` → ${item.finished_at}` : ''}
                      </span>
                      <span className="ck-kv">
                        Total {item.counts?.total ?? 0} · Done {(item.counts?.ok ?? 0) + (item.counts?.skipped ?? 0)} · Failed {item.counts?.failed ?? 0}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="ck-btn"
                      data-size="small"
                      onClick={() => void openHistoryRun(item.id)}
                    >
                      Open details
                    </button>
                  </div>
                ))}
              </div>
            )}
            {historyLoading ? <p className="ck-muted">Loading run…</p> : null}
            {historyError ? <div className="ck-alert" role="alert" data-kind="error">{historyError}</div> : null}
            {historyRun ? (
              <div className="ck-subcard">
                <div className="ck-section-head">
                  <span className="ck-subhead">Run {historyRun.id}</span>
                  <button
                    type="button"
                    className="ck-btn"
                    data-size="small"
                    onClick={() => onRetryFailed(historyRun.id)}
                    disabled={runBusy || runRunning || !(historyRun.counts?.failed > 0)}
                  >
                    Retry failed ({historyRun.counts?.failed ?? 0})
                  </button>
                </div>
                {historyRun.fatal ? (
                  <div className="ck-alert" role="alert" data-kind="error">{historyRun.fatal}</div>
                ) : null}
                <RunDetails run={historyRun} entries={entries} titles={titles} onRevealPath={onRevealPath} />
              </div>
            ) : null}
        </div>

        <div
          id="ck-activity-panel-log"
          className={`ck-drawer-body${tab === 'log' ? '' : ' ck-hidden'}`}
          role="tabpanel"
          aria-labelledby="ck-activity-tab-log"
          hidden={tab !== 'log'}
        >
            <div className="ck-row ck-row-between ck-row-wrap">
              <span className="ck-chip">{logs.length} / 500 lines</span>
              <button type="button" className="ck-btn" data-size="small" onClick={onClearLogs} disabled={!logs.length}>
                Clear local
              </button>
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
        </div>
      </aside>
    </div>
  )
}
