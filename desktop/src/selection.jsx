// Shared selection mirror based on the approved Text tools implementation.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

const HIGHLIGHT_NAME = 'ck-selection'

function useSelectionMirror(value, className, onPointerDown) {
  const [selectionOverlay, setSelectionOverlay] = useState(null)
  const inputRef = useRef(null)
  const mirrorRef = useRef(null)

  useEffect(() => {
    setSelectionOverlay(null)
  }, [value])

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
    const input = inputRef.current
    const mirror = mirrorRef.current
    if (!input || !mirror) return
    mirror.style.left = `${input.clientLeft}px`
    mirror.style.top = `${input.clientTop}px`
    mirror.style.width = `${input.clientWidth}px`
    mirror.style.height = `${input.clientHeight}px`
    mirror.scrollTop = input.scrollTop
    mirror.scrollLeft = input.scrollLeft
  }, [selectionOverlay, value])

  const handlePointerDown = event => {
    if (onPointerDown) onPointerDown(event)
    if (event.button !== 2) return
    const target = event.currentTarget
    const start = target.selectionStart ?? 0
    const end = target.selectionEnd ?? 0
    setSelectionOverlay(end > start ? { start, end } : null)
  }

  const text = String(value ?? '')
  const mirror = selectionOverlay ? (
    <div
      ref={mirrorRef}
      className={`${className} ck-selection-mirror`}
      aria-hidden="true"
    >{text.slice(0, selectionOverlay.start)}<span className="ck-selection-mirror-mark">{text.slice(selectionOverlay.start, selectionOverlay.end)}</span>{text.slice(selectionOverlay.end)}</div>
  ) : null

  return { inputRef, handlePointerDown, mirror }
}

export function SelectableInput({
  className = '',
  wrapperClassName = 'ck-input-wrap',
  type = 'text',
  value,
  onChange,
  onPointerDown,
  ...props
}) {
  const { inputRef, handlePointerDown, mirror } = useSelectionMirror(
    value,
    className,
    onPointerDown
  )
  return (
    <div className={wrapperClassName}>
      <input
        ref={inputRef}
        type={type}
        className={className}
        value={value}
        onChange={onChange}
        onPointerDown={handlePointerDown}
        {...props}
      />
      {mirror}
    </div>
  )
}

export function SelectableTextarea({
  className = '',
  wrapperClassName = 'ck-textarea-wrap',
  value,
  onChange,
  onPointerDown,
  ...props
}) {
  const { inputRef, handlePointerDown, mirror } = useSelectionMirror(
    value,
    className,
    onPointerDown
  )
  return (
    <div className={wrapperClassName}>
      <textarea
        ref={inputRef}
        className={className}
        value={value}
        onChange={onChange}
        onPointerDown={handlePointerDown}
        {...props}
      />
      {mirror}
    </div>
  )
}

function selectedRange(root) {
  if (!root || typeof window === 'undefined' || typeof window.getSelection !== 'function') {
    return null
  }
  const selection = window.getSelection()
  if (!selection || selection.isCollapsed || !selection.rangeCount) return null
  const range = selection.getRangeAt(0)
  if (!range || range.collapsed) return null
  const node = range.commonAncestorContainer.nodeType === 1
    ? range.commonAncestorContainer
    : range.commonAncestorContainer.parentElement
  if (!node || !root.contains(node)) return null
  if (!String(selection.toString())) return null
  return range.cloneRange()
}

/**
 * Keep selected read-only text visible while the host context menu takes focus.
 * Uses the same accent background and contrasting text colors as the mirror.
 */
export function ReadOnlySelectionHighlight({ rootRef }) {
  useEffect(() => {
    const root = rootRef.current
    if (!root) return undefined
    let active = false
    const clear = () => {
      if (!active) return
      active = false
      if (typeof CSS !== 'undefined' && CSS.highlights) {
        CSS.highlights.delete(HIGHLIGHT_NAME)
      }
    }
    const onPointerDown = event => {
      clear()
      if (event.button !== 2) return
      const target = event.target
      if (!(target instanceof Element) || !root.contains(target)) return
      if (target.closest('input, textarea, select')) return
      if (typeof CSS === 'undefined' || !CSS.highlights || typeof Highlight === 'undefined') {
        return
      }
      const range = selectedRange(root)
      if (!range) return
      CSS.highlights.set(HIGHLIGHT_NAME, new Highlight(range))
      active = true
    }
    const onKeyDown = event => {
      if (['Escape', 'Enter', ' ', 'Tab'].includes(event.key)) clear()
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('blur', clear)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('blur', clear)
      clear()
    }
  }, [rootRef])
  return null
}
