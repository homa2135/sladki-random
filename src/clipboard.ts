/** Clipboard API with a local fallback for non-secure previews and older browsers. */
export async function copyText(value: string) {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(value)
      return
    } catch {
      // Fall through to the selection-based copy path.
    }
  }
  const field = document.createElement('textarea')
  const focus = document.activeElement as HTMLElement | null
  field.value = value
  field.setAttribute('readonly', '')
  field.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0'
  document.body.appendChild(field)
  try {
    field.select()
    field.setSelectionRange(0, value.length)
    if (!document.execCommand('copy')) throw Error('Браузер заблокировал доступ к буферу обмена')
  } finally {
    field.remove()
    focus?.focus({ preventScroll: true })
  }
}
