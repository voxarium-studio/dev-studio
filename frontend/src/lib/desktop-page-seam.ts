/**
 * Desktop layout only (§5.3.4): the shell and the native project view share an
 * origin but not a DOM. Exchange only the measured page start for a live tab.
 * This is transient paint data, never authority for tab ownership or a drop.
 */
export const DESKTOP_PAGE_SEAM_CHANNEL = 'voxarium.desktop-page-seam'

export function desktopZoomFactor(): number {
  const zoom = window.voxariumWindow?.getZoomFactor?.()
  return typeof zoom === 'number' && Number.isFinite(zoom) && zoom > 0 ? zoom : 1
}

export function watchDesktopViewport(update: () => void): () => void {
  // Chromium fires resize on page zoom; the resolution query also covers moving
  // a window between displays without changing its layout viewport dimensions.
  let resolution: MediaQueryList | undefined
  function changed() {
    resolution?.removeEventListener?.('change', changed)
    resolution = window.matchMedia?.(`(resolution: ${window.devicePixelRatio}dppx)`)
    resolution?.addEventListener?.('change', changed)
    update()
  }
  changed()
  window.addEventListener('resize', changed)
  window.visualViewport?.addEventListener('resize', changed)
  return () => {
    resolution?.removeEventListener?.('change', changed)
    window.removeEventListener('resize', changed)
    window.visualViewport?.removeEventListener('resize', changed)
  }
}

function openChannel(): BroadcastChannel | undefined {
  if (typeof window.BroadcastChannel !== 'function') return
  try { return new window.BroadcastChannel(DESKTOP_PAGE_SEAM_CHANNEL) } catch { /* Old or restricted renderer. */ }
}

export function connectDesktopPageSeam(receive: (tabId: string, insetDip: number) => void) {
  const channel = openChannel()
  channel?.addEventListener('message', ({ data }) => {
    if (data?.type === 'measure' && typeof data.tabId === 'string'
      && Number.isFinite(data.insetDip) && data.insetDip >= 0) receive(data.tabId, data.insetDip)
  })
  return {
    request(tabId: string) { channel?.postMessage({ type: 'request', tabId }) },
    close() { channel?.close() },
  }
}

export function publishDesktopPageSeam(tabId: string, workspace: HTMLElement, page: HTMLElement): () => void {
  const channel = openChannel()
  let last: number | undefined
  const property = '--desktop-project-zoom'
  const body = workspace.ownerDocument.body
  const previousZoom = body.style.getPropertyValue(property)
  let appliedZoom: number | undefined
  function measure(force = false) {
    const zoom = desktopZoomFactor()
    if (zoom !== appliedZoom) {
      body.style.setProperty(property, String(zoom))
      appliedZoom = zoom
    }
    const bounds = workspace.getBoundingClientRect()
    // Opening the shell's project picker can give the existing view zero area.
    // That is not a compact-layout measurement.
    if (!channel) return
    if (bounds.width <= 0 || bounds.height <= 0) { last = undefined; return }
    const insetDip = Math.max(0, page.getBoundingClientRect().left - bounds.left) * zoom
    if (force || insetDip !== last) {
      last = insetDip
      channel.postMessage({ type: 'measure', tabId, insetDip })
    }
  }
  channel?.addEventListener('message', ({ data }) => {
    if (data?.type === 'request' && data.tabId === tabId) measure(true)
  })
  const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(() => measure())
  observer?.observe(workspace)
  observer?.observe(page)
  // Read the committed layout on a rail mode/compact change as well. A native
  // view can defer ResizeObserver delivery until it has another compositor frame.
  const rail = workspace.querySelector('[data-page-seam-rail]')
  const changes = new MutationObserver(() => measure())
  if (rail) changes.observe(rail, { attributes: true, attributeFilter: ['class'] })
  changes.observe(workspace.ownerDocument.documentElement, { attributes: true, attributeFilter: ['data-sidebar', 'style'] })
  const stop = watchDesktopViewport(measure)
  return () => {
    stop(); observer?.disconnect(); changes.disconnect(); channel?.close()
    if (previousZoom) body.style.setProperty(property, previousZoom)
    else body.style.removeProperty(property)
  }
}
