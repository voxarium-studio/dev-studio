// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Teleport, createApp, h, nextTick, ref } from 'vue'
import { installPlainTooltips } from './plain-tooltip'

const tooltip = () => document.body.querySelector<HTMLElement>('.vxs-tooltip')

function trigger(hint = 'Open', name = 'Open') {
  const button = document.createElement('button')
  button.dataset.vxsTooltip = hint
  button.setAttribute('aria-label', name)
  document.body.append(button)
  return button
}

function pointer(target: Element, type: string, init?: PointerEventInit) {
  target.dispatchEvent(new PointerEvent(type, {
    bubbles: true, pointerType: 'mouse', clientX: 130, clientY: 62, ...init,
  }))
}

function escape(target: EventTarget) {
  const event = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true, bubbles: true })
  target.dispatchEvent(event)
  return event.defaultPrevented
}

describe('plain Material 3 tooltips', () => {
  let dispose: () => void
  beforeEach(() => {
    vi.useFakeTimers()
    vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(360)
    vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(300)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains('vxs-tooltip')) return new DOMRect(0, 0, 112, 24)
      return this.classList.contains('desktop-titlebar') ? new DOMRect(0, 0, 360, 44) : new DOMRect(114, 46, 32, 32)
    })
    dispose = installPlainTooltips(document)
  })

  afterEach(() => {
    dispose()
    document.body.replaceChildren()
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('delegates hover from an icon, keeps the bubble over its gap, and does not intercept clicks', () => {
    const button = trigger()
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    button.append(icon)
    pointer(icon, 'pointerover')
    expect(tooltip()).toBeNull()
    vi.runAllTimers()
    expect(tooltip()?.textContent).toBe('Open')
    expect(tooltip()?.getAttribute('aria-hidden')).toBe('true')
    expect(tooltip()?.hasAttribute('tabindex')).toBe(false)
    expect(button.getAttribute('aria-label')).toBe('Open')
    expect(button.hasAttribute('title')).toBe(false)

    // The mouse is on the underlying element, not the pointer-transparent hint.
    const underneath = document.createElement('button')
    document.body.append(underneath)
    pointer(icon, 'pointerout', { relatedTarget: underneath, clientY: 80 })
    pointer(underneath, 'pointermove', { clientY: 90 })
    expect(tooltip()?.textContent).toBe('Open')
    const click = vi.fn()
    underneath.addEventListener('click', click)
    pointer(underneath, 'pointerdown', { clientY: 90 })
    underneath.click()
    expect(click).toHaveBeenCalledOnce()
    expect(tooltip()).toBeNull()
  })

  it('uses keyboard focus, dismisses Escape once without blurring or closing the containing dialog, then closes on blur', () => {
    const control = trigger('Delete document', 'Delete')
    const outer = document.createElement('section')
    outer.append(control)
    document.body.append(outer)
    const onEscape = vi.fn()
    outer.addEventListener('keydown', onEscape)
    control.focus()
    expect(tooltip()?.textContent).toBe('Delete document')
    expect(document.activeElement).toBe(control)
    expect(escape(control)).toBe(true)
    expect(tooltip()).toBeNull()
    expect(document.activeElement).toBe(control)
    expect(onEscape).not.toHaveBeenCalled()
    expect(escape(control)).toBe(false)
    expect(onEscape).toHaveBeenCalledOnce()
    control.blur()
    control.focus()
    expect(tooltip()).not.toBeNull()
    control.blur()
    expect(tooltip()).toBeNull()
  })

  it('picks up a dynamic Teleport, updates plain text, and clears on unmount or attribute removal', async () => {
    const shown = ref(false)
    const hint = ref('Upload file')
    const host = document.createElement('main')
    document.body.append(host)
    const app = createApp({
      render: () => h(Teleport, { to: 'body' }, shown.value ? [
        h('button', { 'data-vxs-tooltip': hint.value, 'aria-label': 'Upload' }),
      ] : []),
    })
    app.mount(host)
    try {
      shown.value = true
      await nextTick()
      const button = document.body.querySelector<HTMLButtonElement>('[aria-label="Upload"]')!
      expect(host.contains(button)).toBe(false)
      button.focus()
      expect(tooltip()?.textContent).toBe('Upload file')
      hint.value = '<i>Updated</i>'
      await nextTick()
      await Promise.resolve()
      expect(tooltip()?.textContent).toBe('<i>Updated</i>')
      expect(tooltip()?.childElementCount).toBe(0)
      button.removeAttribute('data-vxs-tooltip')
      await Promise.resolve()
      expect(tooltip()).toBeNull()
      button.dataset.vxsTooltip = 'New'
      button.blur()
      button.focus()
      expect(tooltip()?.textContent).toBe('New')
      shown.value = false
      await nextTick()
      await Promise.resolve()
      expect(tooltip()).toBeNull()
    } finally { app.unmount() }
  })

  it('stays inside the native titlebar rather than below the sibling project view', () => {
    const bar = document.createElement('header')
    bar.className = 'desktop-titlebar'
    document.body.append(bar)
    const button = trigger()
    bar.append(button)
    button.getBoundingClientRect = () => new DOMRect(314, 0, 46, 44)
    button.focus()
    expect(tooltip()?.style.left).toBe('196px')
    expect(tooltip()?.style.top).toBe('10px')
  })

  it('ignores touch, unmarked native titles and pending tips dismissed with Escape', () => {
    const control = trigger()
    pointer(control, 'pointerover', { pointerType: 'touch' })
    vi.runAllTimers()
    expect(tooltip()).toBeNull()
    pointer(control, 'pointerover')
    expect(escape(control)).toBe(false)
    vi.runAllTimers()
    expect(tooltip()).toBeNull()
    delete control.dataset.vxsTooltip
    control.title = 'Plugin title'
    control.focus()
    expect(tooltip()).toBeNull()
    expect(control.title).toBe('Plugin title')
  })

  it('cancels pending work when a trigger or the app is removed', async () => {
    const first = trigger()
    pointer(first, 'pointerover')
    first.remove()
    await Promise.resolve()
    vi.runAllTimers()
    expect(tooltip()).toBeNull()
    const second = trigger()
    second.focus()
    expect(tooltip()).not.toBeNull()
    dispose()
    expect(tooltip()).toBeNull()
    second.blur()
    second.focus()
    expect(tooltip()).toBeNull()
  })
})
