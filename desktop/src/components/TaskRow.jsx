import {
  destinationLabel,
  formatEntryTargets,
  isRevealablePath,
  operationLabel,
  resolvedDestinationLabel,
  taskSourceDetail,
  taskSourceTitle
} from '../helpers.js'

export function TaskRow({
  entry,
  index,
  total,
  titles,
  selected,
  status,
  runRunning,
  runId,
  onToggle,
  onSelect,
  onMove,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
  onRemove,
  onRetryFailed,
  onRevealPath
}) {
  const title = taskSourceTitle(entry.sources, titles)
  const detail = taskSourceDetail(entry.sources, titles)
  const targetText = formatEntryTargets(entry)
  const destination = destinationLabel(entry)
  const resolvedDestination = resolvedDestinationLabel(entry)
  const destinationTitle = resolvedDestination || destination
  const firstOutput = (status.outputs || []).find(output => isRevealablePath(output))
  const canRetry = status.failedCount > 0 && runId && !runRunning

  return (
    <article
      className="ck-task-row"
      data-selected={selected ? 'true' : 'false'}
      data-status={status.status}
      draggable
      onDragStart={event => {
        event.dataTransfer.effectAllowed = 'move'
        onDragStart(entry.id)
      }}
      onDragOver={onDragOver}
      onDrop={event => {
        event.preventDefault()
        onDrop(entry.id)
      }}
      onDragEnd={onDragEnd}
    >
      <div className="ck-task-select">
        <input
          type="checkbox"
          checked={selected}
          onChange={() => onToggle(entry.id)}
          aria-label={`Select task ${title}`}
        />
      </div>
      <div className="ck-drag-handle" aria-hidden="true" title="Drag to reorder">
        ⠿
      </div>
      <button
        type="button"
        className="ck-task-main"
        onClick={() => onSelect(entry.id)}
        aria-label={`Edit task ${title}`}
      >
        <span className="ck-task-title">{title}</span>
        <span className="ck-task-meta">
          <span>{operationLabel(entry.operation)} · {targetText}</span>
          <span className="ck-mono" title={destinationTitle}>{destination}</span>
        </span>
        {detail && detail !== title ? <span className="ck-task-detail">{detail}</span> : null}
      </button>
      <div className="ck-task-status">
        <span className="ck-badge" data-status={status.status}>{status.label}</span>
        {status.detail ? (
          <span className="ck-message" data-tone={status.status === 'failed' ? 'error' : undefined}>{status.detail}</span>
        ) : null}
        {status.status === 'running' && status.counts.total ? (
          <progress
            className="ck-progress"
            max={status.counts.total}
            value={status.processed}
            aria-label={`Task progress ${status.processed} of ${status.counts.total}`}
          />
        ) : null}
      </div>
      <div className="ck-task-actions">
        <button
          type="button"
          className="ck-icon-btn"
          aria-label={`Move ${title} up`}
          onClick={() => onMove(entry.id, 'up')}
          disabled={index === 0}
        >
          ↑
        </button>
        <button
          type="button"
          className="ck-icon-btn"
          aria-label={`Move ${title} down`}
          onClick={() => onMove(entry.id, 'down')}
          disabled={index === total - 1}
        >
          ↓
        </button>
        {firstOutput ? (
          <button
            type="button"
            className="ck-btn"
            data-size="small"
            onClick={() => onRevealPath(firstOutput)}
          >
            Show in folder
          </button>
        ) : null}
        {canRetry ? (
          <button
            type="button"
            className="ck-btn"
            data-size="small"
            onClick={() => onRetryFailed(runId)}
          >
            Retry failed
          </button>
        ) : null}
        <button
          type="button"
          className="ck-btn"
          data-size="small"
          data-variant="danger"
          onClick={() => onRemove(entry.id)}
        >
          Remove
        </button>
      </div>
    </article>
  )
}
