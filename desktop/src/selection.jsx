// Plugin-wide selection preservation; see docs/adr/0008-ui-consistency-and-selection-preservation.md.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import { selectionSlices } from './helpers.js'

const TEXT_INPUT_TYPES = new Set(['text', 'search', 'url', 'tel'])

function isTextInput(element) {
  if (!element) return false
  if (element instanceof HTMLTextAreaElement) return true
  return element instanceof HTMLInputElement && TEXT_INPUT_TYPES.has(element.type)
}

function editableFieldFromTarget(target, root) {
  if (!root || !(target instanceof Element) || !root.contains(target)) return null
  const candidate = target.closest('textarea, input')
  if (!candidate || !root.contains(candidate) || !isTextInput(candidate)) return null
  return candidate
}

function editableFieldFromActive(root) {
  if (!root) return null
  const active = document.activeElement
  if (!active || !root.contains(active) || !isTextInput(active)) return null
  return active
}

function captureField(field) {
  if (!field) return null
  const start = field.selectionStart
  const end = field.selectionEnd
  if (typeof start !== 'number' || typeof end !== 'number') return null
  const slices = selectionSlices(field.value, start, end)
  if (!slices.selected) return null
  return { kind: 'field', element: field, start: slices.start, end: slices.end }
}

function captureRange(root) {
  if (!root || typeof window === 'undefined' || typeof window.getSelection !== 'function') return null
  const selection = window.getSelection()
  if (!selection || selection.isCollapsed || !selection.rangeCount) return null
  const range = selection.getRangeAt(0)
  if (!range || range.collapsed) return null
  const node = range.commonAncestorContainer.nodeType === 1
    ? range.commonAncestorContainer
    : range.commonAncestorContainer.parentElement
  if (!node || !root.contains(node)) return null
  if (!String(selection.toString())) return null
  const rects = Array.from(range.getClientRects())
    .filter(rect => rect.width > 0 && rect.height > 0)
    .map(rect => ({ left: rect.left, top: rect.top, width: rect.width, height: rect.height }))
  if (!rects.length) return null
  return { kind: 'range', rects }
}

function captureSelection(root, target) {
  const field = editableFieldFromTarget(target, root)
  if (field) return captureField(field)
  const range = captureRange(root)
  if (range) return range
  if (!target) return captureField(editableFieldFromActive(root))
  return null
}

function copyComputedTextStyle(target, mirror) {
  const style = window.getComputedStyle(target)
  const properties = [
    'fontFamily',
    'fontSize',
    'fontWeight',
    'fontStyle',
    'lineHeight',
    'letterSpacing',
    'textTransform',
    'textIndent',
    'textAlign',
    'paddingTop',
    'paddingRight',
    'paddingBottom',
    'paddingLeft',
    'overflowWrap',
    'wordBreak',
    'tabSize',
    'direction'
  ]
  for (const property of properties) {
    mirror.style[property] = style[property]
  }
}

/**
 * Preserve the visual selection highlight while the host context menu holds
 * focus. Textareas and single-line inputs use an aligned mirror; ordinary DOM
 * text uses fixed rectangles copied from the selected range.
 */
export function SelectionHighlight({ rootRef }) {
  const [snapshot, setSnapshot] = useState(null)
  const mirrorRef = useRef(null)

  useEffect(() => {
    const root = rootRef.current
    if (!root) return undefined
    const clear = () => setSnapshot(prev => (prev ? null : prev))
    const capture = target => {
      const next = captureSelection(root, target)
      if (next) setSnapshot(next)
      else clear()
    }
    const insideRoot = target => target instanceof Node && root.contains(target)
    const onPointerDown = event => {
      if (event.button === 2 && insideRoot(event.target)) {
        capture(event.target)
        return
      }
      clear()
    }
    const onContextMenu = event => {
      if (!insideRoot(event.target)) return
      setSnapshot(prev => prev || captureSelection(root, event.target))
    }
    const onKeyDown = event => {
      if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
        capture(document.activeElement)
        return
      }
      if (['Escape', 'Enter', ' ', 'Tab'].includes(event.key)) clear()
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('contextmenu', onContextMenu, true)
    document.addEventListener('keydown', onKeyDown, true)
    document.addEventListener('copy', clear, true)
    root.addEventListener('input', clear, true)
    window.addEventListener('blur', clear)
    window.addEventListener('resize', clear)
    window.addEventListener('scroll', clear, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('contextmenu', onContextMenu, true)
      document.removeEventListener('keydown', onKeyDown, true)
      document.removeEventListener('copy', clear, true)
      root.removeEventListener('input', clear, true)
      window.removeEventListener('blur', clear)
      window.removeEventListener('resize', clear)
      window.removeEventListener('scroll', clear, true)
    }
  }, [rootRef])

  useLayoutEffect(() => {
    if (!snapshot || snapshot.kind !== 'field') return
    const target = snapshot.element
    const mirror = mirrorRef.current
    if (!target || !target.isConnected || !mirror) {
      setSnapshot(null)
      return
    }
    const rect = target.getBoundingClientRect()
    mirror.style.left = `${rect.left + target.clientLeft}px`
    mirror.style.top = `${rect.top + target.clientTop}px`
    mirror.style.width = `${target.clientWidth}px`
    mirror.style.height = `${target.clientHeight}px`
    copyComputedTextStyle(target, mirror)
    mirror.style.whiteSpace = target instanceof HTMLTextAreaElement ? 'pre-wrap' : 'pre'
    mirror.scrollTop = target.scrollTop
    mirror.scrollLeft = target.scrollLeft
  }, [snapshot])

  if (!snapshot) return null
  if (snapshot.kind === 'range') {
    return (
      <div className="ck-selection-overlay" aria-hidden="true">
        {snapshot.rects.map((rect, index) => (
          <div
            key={index}
            className="ck-selection-overlay-rect"
            style={{
              left: `${rect.left}px`,
              top: `${rect.top}px`,
              width: `${rect.width}px`,
              height: `${rect.height}px`
            }}
          />
        ))}
      </div>
    )
  }
  const slices = selectionSlices(snapshot.element.value, snapshot.start, snapshot.end)
  return (
    <div ref={mirrorRef} className="ck-selection-mirror" aria-hidden="true">
      {slices.before}
      <span className="ck-selection-mirror-mark">{slices.selected}</span>
      {slices.after}
    </div>
  )
}
