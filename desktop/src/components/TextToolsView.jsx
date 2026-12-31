import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import { errorMessage } from '../helpers.js'

const ACTIONS = {
  translate: {
    label: 'English ⇄ German',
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

async function copyTextToClipboard(value) {
  if (
    typeof navigator !== 'undefined' &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === 'function'
  ) {
    try {
      await navigator.clipboard.writeText(value)
      return
    } catch {
      // Fall through to the legacy path when the Clipboard API is unavailable or denied.
    }
  }
  if (typeof document === 'undefined' || !document.body) {
    throw new Error('Clipboard unavailable')
  }
  const helper = document.createElement('textarea')
  helper.value = value
  helper.setAttribute('readonly', '')
  helper.style.position = 'fixed'
  helper.style.top = '0'
  helper.style.left = '-9999px'
  helper.style.opacity = '0'
  helper.style.pointerEvents = 'none'
  document.body.appendChild(helper)
  helper.select()
  helper.setSelectionRange(0, value.length)
  let copied = false
  try {
    copied = document.execCommand('copy')
  } finally {
    helper.remove()
  }
  if (!copied) throw new Error('Clipboard unavailable')
}

function CopyIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
      <path d="M10.5 5.5V4A1.5 1.5 0 0 0 9 2.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5" />
    </svg>
  )
}

function CheckIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M3 8.5l3.2 3.2L13 4.8" />
    </svg>
  )
}

export function TextToolsView({ ctx, api, onStatusChange }) {
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [copied, setCopied] = useState(false)
  const [selectionOverlay, setSelectionOverlay] = useState(null)
  const [job, setJob] = useState(null)
  const [startingAction, setStartingAction] = useState('')
  const [cancelling, setCancelling] = useState(false)
  const pollBusyRef = useRef(false)
  const copyTimerRef = useRef(null)
  const textareaRef = useRef(null)
  const mirrorRef = useRef(null)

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
    setCopied(false)
    setSelectionOverlay(null)
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current)
        copyTimerRef.current = null
      }
    }
  }, [text])

  useEffect(() => {
    if (!selectionOverlay) return undefined
    const clear = () => setSelectionOverlay(null)
    const onKeyDown = event => {
      if (['Escape', 'Enter', ' ', 'Tab'].includes(event.key)) clear()
    }
    document.addEventListener('pointerdown', clear, true)
    document.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('blur', clear)
    return () => {
      document.removeEventListener('pointerdown', clear, true)
      document.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('blur', clear)
    }
  }, [selectionOverlay])

  useLayoutEffect(() => {
    if (!selectionOverlay) return
    const textarea = textareaRef.current
    const mirror = mirrorRef.current
    if (!textarea || !mirror) return
    mirror.style.left = `${textarea.clientLeft}px`
    mirror.style.top = `${textarea.clientTop}px`
    mirror.style.width = `${textarea.clientWidth}px`
    mirror.style.height = `${textarea.clientHeight}px`
    mirror.scrollTop = textarea.scrollTop
    mirror.scrollLeft = textarea.scrollLeft
  }, [selectionOverlay, text])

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

  async function copyAllText() {
    if (!text) return
    setError('')
    try {
      await copyTextToClipboard(text)
      setCopied(true)
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
      copyTimerRef.current = setTimeout(() => {
        copyTimerRef.current = null
        setCopied(false)
      }, 2000)
    } catch {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current)
        copyTimerRef.current = null
      }
      setCopied(false)
      setError('Could not copy the text to the clipboard.')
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
        <div className="ck-field-head">
          <label htmlFor="ck-text-tools-input" className="ck-label">Text</label>
          <div className="ck-copy-control">
            <span className="ck-copy-status" role="status" aria-live="polite">
              {copied ? 'Copied' : ''}
            </span>
            <button
              type="button"
              className="ck-icon-btn"
              onClick={() => void copyAllText()}
              disabled={!text}
              aria-label={copied ? 'Copied' : 'Copy all text'}
              title={copied ? 'Copied' : 'Copy all text'}
            >
              {copied ? <CheckIcon /> : <CopyIcon />}
            </button>
          </div>
        </div>
        <div className="ck-textarea-wrap">
          <textarea
            ref={textareaRef}
            id="ck-text-tools-input"
            className="ck-input ck-textarea-code"
            value={text}
            onChange={event => setText(event.target.value)}
            onPointerDown={event => {
              if (event.button !== 2) return
              // The host context menu takes focus, which hides a textarea's native
              // selection highlight; mirror the selected range while the menu is open.
              const target = event.currentTarget
              const start = target.selectionStart ?? 0
              const end = target.selectionEnd ?? 0
              setSelectionOverlay(end > start ? { start, end } : null)
            }}
            disabled={busy}
            aria-describedby="ck-text-tools-hint"
            spellCheck
          />
          {selectionOverlay ? (
            <div
              ref={mirrorRef}
              className="ck-textarea-code ck-selection-mirror"
              aria-hidden="true"
            >{text.slice(0, selectionOverlay.start)}<span className="ck-selection-mirror-mark">{text.slice(selectionOverlay.start, selectionOverlay.end)}</span>{text.slice(selectionOverlay.end)}</div>
          ) : null}
        </div>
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
