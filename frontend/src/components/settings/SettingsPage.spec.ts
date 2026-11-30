// @vitest-environment jsdom
import { createApp, h, nextTick, ref } from 'vue'
import { expect, it, vi } from 'vitest'

import { t } from '@/i18n'
import SettingsPage from './SettingsPage.vue'

it('keeps a single contents nav wired to late-loaded sections and moves focus to the destination', async () => {
  const sections = [
    { id: 'start-test-settings', titleKey: 'settings.language.title' },
    { id: 'end-test-settings', titleKey: 'settings.appearance.title' },
  ] as const
  const ready = ref(false)
  const root = document.body.appendChild(document.createElement('div'))
  const observers: MockObserver[] = []
  class MockObserver implements IntersectionObserver {
    readonly root: Element | Document | null
    readonly rootMargin: string
    readonly thresholds = [0]
    observe = vi.fn()
    unobserve = vi.fn()
    disconnect = vi.fn()
    takeRecords = (): IntersectionObserverEntry[] => []
    constructor(readonly notify: IntersectionObserverCallback, options: IntersectionObserverInit) {
      this.root = options.root ?? null
      this.rootMargin = options.rootMargin ?? '0px'
      observers.push(this)
    }
  }
  const sizeObservers: MockResizeObserver[] = []
  class MockResizeObserver implements ResizeObserver {
    observe = vi.fn()
    unobserve = vi.fn()
    disconnect = vi.fn()
    constructor(readonly notify: ResizeObserverCallback) {
      sizeObservers.push(this)
    }
  }
  vi.stubGlobal('IntersectionObserver', MockObserver)
  vi.stubGlobal('ResizeObserver', MockResizeObserver)
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })))
  const app = createApp({
    render: () => h(SettingsPage, {
      titleKey: 'settings.appearance.title', subtitle: '', sections, available: ready.value,
    }, () => sections.map(({ id, titleKey }) => h('section', { id }, [h('h2', t(titleKey))]))),
  })
  try {
    app.mount(root)
    expect(root.querySelector('nav')).toBeNull()
    const scroller = root.firstElementChild!
    let height = 400
    Object.defineProperty(scroller, 'clientHeight', { get: () => height })
    ready.value = true
    await nextTick()
    const navigation = root.querySelectorAll('nav')
    expect(navigation).toHaveLength(1)
    const links = navigation[0]!.querySelectorAll('button')
    expect(links).toHaveLength(2)
    expect(links[0]!.getAttribute('aria-current')).toBe('location')

    const first = root.querySelector('section')!
    const second = root.querySelector<HTMLElement>('#end-test-settings')!
    expect(navigation[0]!.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const sectionSpy = observers[0]!
    expect(sectionSpy.rootMargin).toBe('-32px 0px -248px 0px')
    expect(sectionSpy.observe).toHaveBeenCalledWith(second)

    second.scrollIntoView = vi.fn()
    links[1]!.click()
    expect(document.activeElement).toBe(second.querySelector('h2'))
    expect(second.scrollIntoView).toHaveBeenCalledWith({ behavior: 'auto', block: 'start' })
    const rect = second.getBoundingClientRect()
    sectionSpy.notify([{
      target: second,
      isIntersecting: true,
      intersectionRatio: 1,
      boundingClientRect: rect,
      intersectionRect: rect,
      rootBounds: scroller.getBoundingClientRect(),
      time: 0,
    }], sectionSpy)
    await nextTick()
    expect(links[1]!.getAttribute('aria-current')).toBe('location')
    expect(links[0]!.hasAttribute('aria-current')).toBe(false)

    height = 600
    const sizeSpy = sizeObservers[0]!
    const size = { blockSize: height, inlineSize: 800 }
    expect(sizeSpy.observe).toHaveBeenCalledWith(scroller)
    sizeSpy.notify([{
      target: scroller,
      contentRect: new DOMRectReadOnly(0, 0, size.inlineSize, size.blockSize),
      borderBoxSize: [size],
      contentBoxSize: [size],
      devicePixelContentBoxSize: [size],
    }], sizeSpy)
    expect(sectionSpy.disconnect).toHaveBeenCalledOnce()
    expect(observers[2]!.rootMargin).toBe('-48px 0px -372px 0px')
  } finally {
    app.unmount()
    root.remove()
    vi.unstubAllGlobals()
  }
})
