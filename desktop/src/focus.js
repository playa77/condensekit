import { useEffect, useRef } from 'react'

const FOCUSABLE = [
  'button:not([disabled])',
  '[href]',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])'
].join(',')

/** Keep keyboard focus inside an open dialog/drawer and restore it on close. */
export function useFocusTrap(open, onClose) {
  const ref = useRef(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    if (!open) return undefined
    const node = ref.current
    const previous = document.activeElement
    const focusables = () =>
      node ? Array.from(node.querySelectorAll(FOCUSABLE)).filter(el => el.getClientRects().length > 0) : []
    const first = focusables()[0]
    if (first) first.focus()
    else if (node && typeof node.focus === 'function') node.focus()
    const handleKey = event => {
      if (event.key === 'Escape') {
        event.preventDefault()
        if (closeRef.current) closeRef.current()
        return
      }
      if (event.key !== 'Tab') return
      const list = focusables()
      if (!list.length) return
      const firstEl = list[0]
      const lastEl = list[list.length - 1]
      if (event.shiftKey && document.activeElement === firstEl) {
        event.preventDefault()
        lastEl.focus()
      } else if (!event.shiftKey && document.activeElement === lastEl) {
        event.preventDefault()
        firstEl.focus()
      }
    }
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('keydown', handleKey)
      if (previous && typeof previous.focus === 'function') {
        try { previous.focus() } catch { /* element may be gone */ }
      }
    }
  }, [open])
  return ref
}
