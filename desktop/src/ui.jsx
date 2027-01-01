// Shared plugin UI contracts; see docs/adr/0008-ui-consistency-and-selection-preservation.md.
import { useCallback, useEffect, useRef, useState } from 'react'

import { copyTextToClipboard } from './clipboard.js'
import { useFocusTrap } from './focus.js'
import { CheckIcon, CopyIcon } from './icons.jsx'

export function Button({ variant, size, className = '', type = 'button', ...props }) {
  const classes = className ? `ck-btn ${className}` : 'ck-btn'
  return (
    <button
      type={type}
      className={classes}
      data-variant={variant}
      data-size={size}
      {...props}
    />
  )
}

export function IconButton({ label, title, className = 'ck-icon-btn', type = 'button', ...props }) {
  return (
    <button
      type={type}
      className={className}
      aria-label={label}
      title={title ?? label}
      {...props}
    />
  )
}

export function Alert({ kind, role, className = '', children }) {
  const classes = className ? `ck-alert ${className}` : 'ck-alert'
  return (
    <div
      className={classes}
      role={role || (kind === 'error' ? 'alert' : 'status')}
      data-kind={kind}
    >
      {children}
    </div>
  )
}

export function StatusLine({ children, live = true, className = '' }) {
  const classes = className ? `ck-status-line ${className}` : 'ck-status-line'
  return (
    <div
      className={classes}
      role={live ? 'status' : undefined}
      aria-live={live ? 'polite' : undefined}
    >
      {children}
    </div>
  )
}

export function EmptyState({ title, className = '', children }) {
  const classes = className ? `ck-empty ${className}` : 'ck-empty'
  return (
    <div className={classes}>
      {title ? <h3 className="ck-subhead">{title}</h3> : null}
      {children}
    </div>
  )
}

export function Field({
  label,
  htmlFor,
  required = false,
  action,
  hint,
  hintId,
  error,
  errorId,
  className = '',
  children
}) {
  const classes = className ? `ck-field ${className}` : 'ck-field'
  const labelNode = label ? (
    htmlFor ? (
      <label htmlFor={htmlFor} className="ck-label">
        {label}
        {required ? <span className="ck-required" aria-hidden="true"> *</span> : null}
      </label>
    ) : (
      <span className="ck-label">
        {label}
        {required ? <span className="ck-required" aria-hidden="true"> *</span> : null}
      </span>
    )
  ) : null
  return (
    <div className={classes}>
      {labelNode || action ? (
        <div className="ck-field-head">
          {labelNode}
          {action || null}
        </div>
      ) : null}
      {children}
      {error ? (
        <span id={errorId} className="ck-field-hint" data-tone="error" role="status">
          {error}
        </span>
      ) : null}
      {hint ? (
        <span id={hintId} className="ck-field-hint">
          {hint}
        </span>
      ) : null}
    </div>
  )
}

export function Dialog({
  title,
  titleId,
  describedBy,
  className = '',
  backdropClassName = '',
  busy = false,
  onClose,
  children
}) {
  const close = useCallback(() => {
    if (!busy) onClose?.()
  }, [busy, onClose])
  const trapRef = useFocusTrap(true, close)
  const modalClasses = className ? `ck-modal ${className}` : 'ck-modal'
  const backdropClasses = backdropClassName
    ? `ck-modal-backdrop ${backdropClassName}`
    : 'ck-modal-backdrop'
  return (
    <div
      className={backdropClasses}
      role="presentation"
      onMouseDown={event => {
        if (event.target === event.currentTarget) close()
      }}
    >
      <div
        ref={trapRef}
        className={modalClasses}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={describedBy}
        aria-busy={busy ? 'true' : undefined}
        tabIndex={-1}
      >
        <div className="ck-modal-head">
          <h2 id={titleId}>{title}</h2>
          {onClose ? (
            <Button size="small" onClick={close} disabled={busy}>
              Close
            </Button>
          ) : null}
        </div>
        {children}
      </div>
    </div>
  )
}

export function CopyButton({
  value,
  label = 'Copy',
  copiedLabel = 'Copied',
  onError,
  disabled = false,
  className = '',
  statusClassName = ''
}) {
  const text = String(value ?? '')
  const [copied, setCopied] = useState(false)
  const [failed, setFailed] = useState(false)
  const timerRef = useRef(null)

  useEffect(() => {
    setCopied(false)
    setFailed(false)
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current)
        timerRef.current = null
      }
    }
  }, [text])

  async function copy() {
    if (!text) return
    setFailed(false)
    try {
      await copyTextToClipboard(text)
      setCopied(true)
      if (timerRef.current) clearTimeout(timerRef.current)
      timerRef.current = setTimeout(() => {
        timerRef.current = null
        setCopied(false)
      }, 2000)
    } catch {
      if (timerRef.current) {
        clearTimeout(timerRef.current)
        timerRef.current = null
      }
      setCopied(false)
      setFailed(true)
      onError?.('Could not copy the text to the clipboard.')
    }
  }

  const controlClasses = className ? `ck-copy-control ${className}` : 'ck-copy-control'
  const statusClasses = statusClassName ? `ck-copy-status ${statusClassName}` : 'ck-copy-status'
  return (
    <span className={controlClasses}>
      <span
        className={statusClasses}
        data-tone={failed ? 'error' : undefined}
        role="status"
        aria-live="polite"
      >
        {copied ? copiedLabel : failed ? 'Copy failed' : ''}
      </span>
      <IconButton
        label={copied ? copiedLabel : label}
        title={copied ? copiedLabel : label}
        onClick={() => void copy()}
        disabled={disabled || !text}
      >
        {copied ? <CheckIcon /> : <CopyIcon />}
      </IconButton>
    </span>
  )
}
