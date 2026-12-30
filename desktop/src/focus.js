import { useEffect, useRef } from 'react'

import { FOCUSABLE_SELECTOR, tabTrapTarget } from './helpers.js'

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
      node ? Array.from(node.querySelectorAll(FOCUSABLE_SELECTOR)).filter(el => el.getClientRects().length > 0) : []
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
      const index = list.indexOf(document.activeElement)
      const target = tabTrapTarget(index, list.length, event.shiftKey)
      if (target >= 0) {
        event.preventDefault()
        list[target].focus()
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
