import { Button, Dialog } from '../ui.jsx'

export function ClearQueueDialog({ summary, taskCount, busy, onConfirm, onClose }) {
  const failedJobs = summary?.failedJobs || 0
  const failedTasks = summary?.failedTasks || 0

  return (
    <Dialog
      title="Clear queue?"
      titleId="ck-clear-dialog-title"
      describedBy="ck-clear-dialog-detail"
      className="ck-clear-dialog"
      busy={busy}
      onClose={onClose}
    >
      <p id="ck-clear-dialog-detail" className="ck-muted">
        The queue has {failedJobs} failed item{failedJobs === 1 ? '' : 's'} in {failedTasks} task
        {failedTasks === 1 ? '' : 's'}. Clearing removes all {taskCount} task{taskCount === 1 ? '' : 's'}.
        Run history stays in Activity and saved outputs stay on disk.
      </p>
      <div className="ck-row ck-row-wrap ck-row-end">
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button variant="danger" onClick={onConfirm} disabled={busy}>
          {busy ? 'Clearing…' : 'Clear queue'}
        </Button>
      </div>
    </Dialog>
  )
}
