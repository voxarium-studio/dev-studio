const pilot = '.vxs-btn--filled.vxs-btn--shape-press, .vxs-switch, .vxs-switch-row'
const unavailable = ':disabled, [aria-disabled="true"], [aria-busy="true"]'
const pressed = 'data-vxs-touch-pressed'

/** §7: touch/pen don't reliably expose :active before their synthesized click. This
 * supplies only visual feedback; native scrolling, focus and activation stay native. */
export function installTouchPress(doc: Document): () => void {
  let press: { element: HTMLElement; pointerId: number } | undefined
  function clear() {
    press?.element.removeAttribute(pressed)
    press = undefined
  }
  function start(event: PointerEvent) {
    if (!event.isPrimary || event.button !== 0 || !['touch', 'pen'].includes(event.pointerType)) return
    clear()
    const element = event.target instanceof Element ? event.target.closest<HTMLElement>(pilot) : null
    if (!element || element.matches(unavailable)) return
    press = { element, pointerId: event.pointerId }
    element.setAttribute(pressed, '')
  }
  function end(event: PointerEvent) {
    if (press?.pointerId === event.pointerId) clear()
  }
  function blur(event: FocusEvent) {
    if (press?.element === event.target) clear()
  }
  const options = { capture: true, passive: true }
  const endEvents = ['pointerup', 'pointercancel', 'lostpointercapture'] as const
  doc.addEventListener('pointerdown', start, options)
  for (const event of endEvents) doc.addEventListener(event, end, options)
  doc.addEventListener('focusout', blur, options)
  doc.defaultView?.addEventListener('blur', clear)
  return () => {
    clear()
    doc.removeEventListener('pointerdown', start, options)
    for (const event of endEvents) doc.removeEventListener(event, end, options)
    doc.removeEventListener('focusout', blur, options)
    doc.defaultView?.removeEventListener('blur', clear)
  }
}
