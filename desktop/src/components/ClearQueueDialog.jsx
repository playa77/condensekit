import { useFocusTrap } from '../focus.js'

export function ClearQueueDialog({ summary, taskCount, busy, onConfirm, onClose }) {
  function close() {
    if (!busy) onClose()
  }

  const trapRef = useFocusTrap(true, close)
  const failedJobs = summary?.failedJobs || 0
  const failedTasks = summary?.failedTasks || 0

  return (
    <div
      className="ck-modal-backdrop ck-clear-dialog-backdrop"
      role="presentation"
      onMouseDown={event => {
        if (event.target === event.currentTarget) close()
      }}
    >
      <div
        ref={trapRef}
        className="ck-modal ck-clear-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ck-clear-dialog-title"
        aria-describedby="ck-clear-dialog-detail"
        aria-busy={busy ? 'true' : undefined}
        tabIndex={-1}
      >
        <div className="ck-modal-head">
          <h2 id="ck-clear-dialog-title">Clear queue?</h2>
        </div>
        <p id="ck-clear-dialog-detail" className="ck-muted">
          The queue has {failedJobs} failed item{failedJobs === 1 ? '' : 's'} in {failedTasks} task
          {failedTasks === 1 ? '' : 's'}. Clearing removes all {taskCount} task{taskCount === 1 ? '' : 's'}.
          Run history stays in Activity and saved outputs stay on disk.
        </p>
        <div className="ck-clear-dialog-actions">
          <button type="button" className="ck-btn" onClick={close} disabled={busy}>
            Cancel
          </button>
          <button
            type="button"
            className="ck-btn"
            data-variant="danger"
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? 'Clearing…' : 'Clear queue'}
          </button>
        </div>
      </div>
    </div>
  )
}
