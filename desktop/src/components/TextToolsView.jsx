import { useEffect, useRef, useState } from 'react'

import { errorMessage } from '../helpers.js'

const ACTIONS = {
  translate: {
    label: 'English<-->German',
    busy: 'Translating…',
    done: 'Translation finished in place. Nothing was saved.'
  },
  properly: {
    label: 'Properly',
    busy: 'Proofreading…',
    done: 'Proofreading finished in place. Nothing was saved.'
  }
}

function textOperationError(err, fallback) {
  if (err && err.status === 404) {
    return 'The Text tools backend is not loaded. Restart Hermes and try again.'
  }
  return errorMessage(err) || fallback
}

function unchangedError(reason) {
  const text = String(reason || 'The operation failed.')
  return text.endsWith('.') ? `${text} Your text was not changed.` : `${text}. Your text was not changed.`
}

export function TextToolsView({ ctx, api, onStatusChange }) {
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [job, setJob] = useState(null)
  const [startingAction, setStartingAction] = useState('')
  const [cancelling, setCancelling] = useState(false)
  const pollBusyRef = useRef(false)

  const activeJob = job && ['queued', 'running'].includes(job.status) ? job : null
  const busy = Boolean(startingAction || activeJob)
  const activeAction = startingAction || activeJob?.action || ''
  const busyLabel = ACTIONS[activeAction]?.busy || 'Working…'

  useEffect(() => {
    if (!onStatusChange) return undefined
    onStatusChange({ active: busy, label: busy ? busyLabel : '' })
    return undefined
  }, [busy, busyLabel, onStatusChange])

  useEffect(() => {
    if (!onStatusChange) return undefined
    return () => onStatusChange({ active: false, label: '' })
  }, [onStatusChange])

  useEffect(() => {
    if (!activeJob) return undefined
    const jobId = activeJob.id
    let stopped = false
    const tick = async () => {
      if (stopped || pollBusyRef.current) return
      pollBusyRef.current = true
      try {
        const next = await api.getTextTransform(jobId)
        if (stopped || !next) return
        if (next.status === 'completed') {
          const result = typeof next.result === 'string' ? next.result : ''
          setText(result)
          setError('')
          setStatus(ACTIONS[next.action]?.done || 'Finished in place. Nothing was saved.')
          setJob(null)
        } else if (next.status === 'cancelled') {
          setError('')
          setStatus('Cancelled. Your text was not changed.')
          setJob(null)
        } else if (next.status === 'error') {
          setError(unchangedError(next.error || 'The operation failed.'))
          setStatus('')
          setJob(null)
        } else {
          setJob(next)
        }
      } catch (err) {
        if (!stopped) {
          setError(unchangedError(textOperationError(err, 'Could not check the text operation.')))
          if (err && err.status === 404) setJob(null)
        }
      } finally {
        pollBusyRef.current = false
      }
    }
    const dispose = ctx.setInterval(() => {
      void tick()
    }, 600)
    return () => {
      stopped = true
      if (typeof dispose === 'function') dispose()
    }
  }, [ctx, api, activeJob?.id, activeJob?.status])

  async function startOperation(action) {
    if (busy) return
    setError('')
    setStatus('')
    if (!text.trim()) {
      setError('Enter some text before using Text tools.')
      return
    }
    setStartingAction(action)
    try {
      const created = await api.startTextTransform(text, action)
      setJob(created)
    } catch (err) {
      setError(unchangedError(textOperationError(err, 'Could not start the text operation.')))
    } finally {
      setStartingAction('')
    }
  }

  async function cancelOperation() {
    if (!activeJob || cancelling) return
    setCancelling(true)
    setError('')
    try {
      const next = await api.cancelTextTransform(activeJob.id)
      if (next?.status === 'cancelled') {
        setStatus('Cancelled. Your text was not changed.')
        setJob(null)
      } else {
        setStatus('Cancelling…')
        if (next) setJob(next)
      }
    } catch (err) {
      setError(textOperationError(err, 'Could not cancel the text operation.'))
    } finally {
      setCancelling(false)
    }
  }

  return (
    <section className="ck-section ck-text-tools" aria-labelledby="ck-text-tools-title">
      <div className="ck-stack">
        <h2 id="ck-text-tools-title" className="ck-section-title">Text tools</h2>
        <p className="ck-muted">
          Paste or type text, transform it, and replace it in place. Nothing is saved, no task is created,
          and no file is written.
        </p>
      </div>
      {error ? (
        <div className="ck-alert" role="alert" data-kind="error">
          <strong>Text tools error</strong>
          <span>{error}</span>
        </div>
      ) : null}
      <div className="ck-field">
        <label htmlFor="ck-text-tools-input">Text</label>
        <textarea
          id="ck-text-tools-input"
          className="ck-input ck-textarea-code"
          value={text}
          onChange={event => setText(event.target.value)}
          disabled={busy}
          aria-describedby="ck-text-tools-hint"
          spellCheck
        />
        <span id="ck-text-tools-hint" className="ck-field-hint">
          The current box content stays in memory while this tab is open; reloading or restarting clears it.
        </span>
      </div>
      <div className="ck-row ck-row-wrap">
        {Object.entries(ACTIONS).map(([id, item]) => (
          <button
            key={id}
            type="button"
            className="ck-btn"
            data-variant={id === 'translate' ? 'primary' : undefined}
            onClick={() => void startOperation(id)}
            disabled={busy}
          >
            {item.label}
          </button>
        ))}
      </div>
      {busy ? (
        <div className="ck-row ck-row-wrap" role="status" aria-live="polite">
          <span className="ck-badge" data-status="running">{busyLabel}</span>
          <span className="ck-status-line">{status || 'Working in memory. Nothing is saved.'}</span>
          <button
            type="button"
            className="ck-btn"
            data-variant="danger"
            onClick={() => void cancelOperation()}
            disabled={!activeJob || cancelling}
          >
            {cancelling ? 'Cancelling…' : 'Cancel'}
          </button>
        </div>
      ) : (
        <div className="ck-status-line" role="status" aria-live="polite">
          {status}
        </div>
      )}
    </section>
  )
}
