/** Plain Material 3 hints (dev spec §7). One overlay per renderer, outside Vue and Teleport roots. */
const marker = 'data-vxs-tooltip'
const gap = 6
const margin = 4
const hoverDelay = 500
const clips = /^(auto|scroll|hidden|clip|overlay)$/

type Box = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>
type Point = Pick<PointerEvent, 'clientX' | 'clientY'>
type Hint = { anchor: Element; focus?: Element }

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function inBox({ clientX: x, clientY: y }: Point, box: Box): boolean {
  return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom
}

function anchorFor(node: EventTarget | null): Element | undefined {
  const anchor = (node as Element | null)?.closest?.(`[${marker}]`)
  return anchor?.getAttribute(marker)?.trim() && !anchor.closest('[inert]') ? anchor : undefined
}

/** Install before mounting, so even an autofocus target in a Teleport is picked up. */
export function installPlainTooltips(doc: Document): () => void {
  const view = doc.defaultView
  if (!view) return () => {}
  const win = view
  const listeners = new AbortController()
  const capture = { signal: listeners.signal, capture: true }
  const tip = doc.createElement('div')
  tip.className = 'vxs-tooltip'
  // The hint is a visual mirror only. The owner supplies its name and any distinct
  // accessible description; repeating an icon button's label here would announce it twice.
  tip.setAttribute('aria-hidden', 'true')
  const topLayer = typeof tip.showPopover === 'function'
  if (topLayer) tip.setAttribute('popover', 'manual')

  let current: Hint | undefined
  let timer: number | undefined
  let frame: number | undefined
  let tipBox: Box | undefined
  let bridge: Box | undefined
  let text = ''

  function close() {
    if (timer !== undefined) win.clearTimeout(timer)
    if (frame !== undefined) win.cancelAnimationFrame(frame)
    timer = frame = undefined
    current = tipBox = bridge = undefined
    observer.disconnect()
    resize?.disconnect()
    tip.remove()
  }

  function position(): boolean {
    if (!current) return false
    const { anchor, focus } = current
    if (!anchor.isConnected || anchor.closest('[inert]') ||
        (focus && (doc.activeElement !== focus || !focus.matches(':focus-visible')))) return false

    const viewport = win.visualViewport
    const left = viewport?.offsetLeft ?? 0
    const top = viewport?.offsetTop ?? 0
    // The native project is a sibling WebContentsView directly below this strip
    // (§5.3.4). No CSS z-index in the shell can paint a bubble over that view.
    const header = anchor.closest('.desktop-titlebar')?.getBoundingClientRect()
    const rail = anchor.closest('.vxs-rail')?.getBoundingClientRect()
    const bounds = {
      left: Math.max(left + margin, header ? header.left + margin : 0),
      right: Math.min(left + (viewport?.width ?? doc.documentElement.clientWidth) - margin,
        header ? header.right - margin : Infinity),
      top: Math.max(top + margin, header ? header.top + margin : 0),
      bottom: Math.min(top + (viewport?.height ?? doc.documentElement.clientHeight) - margin,
        header ? header.bottom - margin : Infinity),
    }
    const range = anchor.getBoundingClientRect()
    const a = {
      left: Math.max(range.left, bounds.left), right: Math.min(range.right, bounds.right),
      top: Math.max(range.top, bounds.top), bottom: Math.min(range.bottom, bounds.bottom),
    }
    // Use the visible part of anchors in scrolled panels, including horizontal project tabs.
    for (let parent = anchor.parentElement; parent && parent !== doc.body; parent = parent.parentElement) {
      const css = win.getComputedStyle(parent)
      const clipX = clips.test(css.overflowX), clipY = clips.test(css.overflowY)
      if (!clipX && !clipY) continue
      const clip = parent.getBoundingClientRect()
      if (clipX) {
        a.left = Math.max(a.left, clip.left)
        a.right = Math.min(a.right, clip.right)
      }
      if (clipY) {
        a.top = Math.max(a.top, clip.top)
        a.bottom = Math.min(a.bottom, clip.bottom)
      }
    }
    if (a.left >= a.right || a.top >= a.bottom) return false

    tip.style.setProperty('--vxs-tooltip-max-width', `${bounds.right - bounds.left}px`)
    tip.style.setProperty('--vxs-tooltip-max-height', `${bounds.bottom - bounds.top}px`)
    tip.classList.toggle('vxs-tooltip--titlebar', !!header)
    let { width, height } = tip.getBoundingClientRect()
    const below = bounds.bottom - a.bottom - gap
    const above = a.top - bounds.top - gap
    // Rail hints face the work area, not the next link in the narrow vertical stack.
    const sideRight = rail && bounds.right - rail.right >= 32 + gap ? Math.max(a.right, rail.right) : a.right
    const after = bounds.right - sideRight - gap
    const before = a.left - bounds.left - gap
    let x: number, y: number
    if (!header && ((!rail && (height <= below || height <= above)) || Math.max(before, after) < 32)) {
      const down = height <= below || (height > above && below >= above)
      const room = down ? below : above
      if (room < 24) return false
      tip.style.setProperty('--vxs-tooltip-max-height', `${room}px`)
      height = tip.getBoundingClientRect().height
      x = clamp((a.left + a.right - width) / 2, bounds.left, bounds.right - width)
      y = down ? a.bottom + gap : a.top - gap - height
      bridge = {
        left: Math.max(a.left, x), right: Math.min(a.right, x + width),
        top: down ? a.bottom : y + height, bottom: down ? y : a.top,
      }
    } else {
      const right = width <= after || (width > before && after >= before)
      const room = right ? after : before
      if (room < 32) return false
      tip.style.setProperty('--vxs-tooltip-max-width', `${room}px`)
      const size = tip.getBoundingClientRect()
      width = size.width
      height = size.height
      x = right ? sideRight + gap : a.left - gap - width
      y = clamp((a.top + a.bottom - height) / 2, bounds.top, bounds.bottom - height)
      bridge = {
        left: right ? a.right : x + width, right: right ? x : a.left,
        top: Math.max(a.top, y), bottom: Math.min(a.bottom, y + height),
      }
    }
    tip.style.left = `${x}px`
    tip.style.top = `${y}px`
    tipBox = { left: x, top: y, right: x + width, bottom: y + height }
    return true
  }

  function layout() {
    if (frame !== undefined || !tip.isConnected) return
    frame = win.requestAnimationFrame(() => {
      frame = undefined
      if (!position()) close()
    })
  }

  const observer = new MutationObserver(() => {
    if (!current) return
    const next = current.anchor.getAttribute(marker)?.trim()
    if (!current.anchor.isConnected || !next || current.anchor.closest('[inert]') ||
        (current.focus && doc.activeElement !== current.focus)) {
      close()
    } else if (next !== text && tip.isConnected) {
      tip.textContent = text = next
      if (!position()) close()
    }
  })
  const resize = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(layout) : undefined

  function show() {
    timer = undefined
    if (!current) return
    text = current.anchor.getAttribute(marker)?.trim() ?? ''
    if (!text || !current.anchor.isConnected) return close()
    tip.textContent = text
    doc.body.append(tip)
    if (topLayer) tip.showPopover()
    if (!position()) return close()
    resize?.observe(current.anchor)
  }

  function open(anchor: Element, focus?: Element) {
    if (current?.anchor === anchor && current.focus === focus) return
    close()
    current = { anchor, focus }
    observer.observe(doc.body, { subtree: true, childList: true, attributes: true, attributeFilter: [marker, 'inert'] })
    if (focus) show()
    else timer = win.setTimeout(show, hoverDelay)
  }

  function overTip(event: Point): boolean {
    return !!((tipBox && inBox(event, tipBox)) || (bridge && inBox(event, bridge)))
  }

  doc.addEventListener('focusin', event => {
    close()
    const focus = event.target as Element
    const anchor = anchorFor(focus)
    if (anchor && focus.matches(':focus-visible')) open(anchor, focus)
  }, capture)
  doc.addEventListener('focusout', event => {
    if (current?.focus === event.target) close()
  }, capture)
  doc.addEventListener('pointerover', event => {
    if (event.pointerType === 'touch' || event.buttons || (!current?.focus && overTip(event))) return
    const anchor = anchorFor(event.target)
    if (anchor && anchor !== anchorFor(event.relatedTarget) && anchor !== current?.anchor) open(anchor)
  }, capture)
  doc.addEventListener('pointerout', event => {
    if (event.pointerType === 'touch' || !current || current.focus) return
    if (!event.relatedTarget || (anchorFor(event.relatedTarget) !== current.anchor && !overTip(event))) close()
  }, capture)
  doc.addEventListener('pointermove', event => {
    if (event.pointerType === 'touch' || event.buttons || !current || current.focus ||
        anchorFor(event.target) === current.anchor || overTip(event)) return
    // Underneath the pointer-transparent bubble there may be another control.
    // Once the pointer leaves the bubble/bridge, it becomes the next normal target.
    const next = anchorFor(event.target)
    if (next) open(next)
    else close()
  }, capture)
  doc.addEventListener('pointerdown', close, capture)
  doc.addEventListener('pointercancel', close, capture)
  doc.addEventListener('scroll', layout, capture)
  win.addEventListener('blur', close, capture)
  win.addEventListener('resize', layout, capture)
  win.visualViewport?.addEventListener('resize', layout, capture)
  win.visualViewport?.addEventListener('scroll', layout, capture)
  doc.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || !current) return
    if (tip.isConnected) {
      // First Escape dismisses the visible layer, without moving focus or closing its dialog.
      event.preventDefault()
      event.stopPropagation()
    }
    close()
  }, capture)
  return () => { listeners.abort(); close() }
}
