/** Copy text with the Clipboard API, falling back to a temporary selection. */
export async function copyTextToClipboard(value) {
  const text = String(value ?? '')
  if (
    typeof navigator !== 'undefined' &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === 'function'
  ) {
    try {
      await navigator.clipboard.writeText(text)
      return
    } catch {
      // Fall through to the legacy path when the Clipboard API is unavailable or denied.
    }
  }
  if (typeof document === 'undefined' || !document.body) {
    throw new Error('Clipboard unavailable')
  }
  const helper = document.createElement('textarea')
  helper.value = text
  helper.setAttribute('readonly', '')
  helper.style.position = 'fixed'
  helper.style.top = '0'
  helper.style.left = '-9999px'
  helper.style.opacity = '0'
  helper.style.pointerEvents = 'none'
  document.body.appendChild(helper)
  helper.select()
  helper.setSelectionRange(0, text.length)
  let copied = false
  try {
    copied = document.execCommand('copy')
  } finally {
    helper.remove()
  }
  if (!copied) throw new Error('Clipboard unavailable')
}
