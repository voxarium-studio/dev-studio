// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { connectDesktopPageSeam, publishDesktopPageSeam } from './desktop-page-seam'

afterEach(() => {
  document.body.replaceChildren()
  delete window.voxariumWindow
  vi.unstubAllGlobals()
})

it('reports the space actually occupied by the page layout, not the overlay or a parked view', async () => {
  const channels: MockChannel[] = []
  class MockChannel extends EventTarget {
    constructor() { super(); channels.push(this) }
    close = vi.fn()
    postMessage(data: unknown) {
      for (const other of channels.filter(channel => channel !== this)) {
        other.dispatchEvent(new MessageEvent('message', { data }))
      }
    }
  }
  let resize!: () => void
  const disconnect = vi.fn()
  vi.stubGlobal('BroadcastChannel', MockChannel)
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { resize = callback }
    observe() {}
    disconnect = disconnect
  })
  let zoom = 1.25, height = 200, pageStart = 48
  const native = { focused: true, maximized: false }
  window.voxariumWindow = {
    getZoomFactor: () => zoom, getState: async () => native, minimize: async () => native,
    toggleMaximize: async () => native, close: async () => null, onStateChange: () => () => {},
  }
  const workspace = document.createElement('div'), page = document.createElement('main')
  const rail = document.createElement('div')
  rail.setAttribute('data-page-seam-rail', '')
  workspace.append(rail, page)
  document.body.append(workspace)
  workspace.getBoundingClientRect = () => new DOMRect(0, 0, 800, height)
  page.getBoundingClientRect = () => new DOMRect(pageStart, 0, 800 - pageStart, height)
  const receive = vi.fn()
  const shell = connectDesktopPageSeam(receive)
  const stop = publishDesktopPageSeam('a', workspace, page)
  try {
    expect(receive.mock.calls).toEqual([['a', 60]])
    receive.mockClear()
    resize() // ex. an overlay expands without moving main
    shell.request('b')
    channels[1]!.postMessage({ type: 'measure', tabId: 'a', insetDip: -80 })
    expect(receive).not.toHaveBeenCalled()
    shell.request('a')
    expect(receive.mock.calls).toEqual([['a', 60]])

    receive.mockClear()
    height = 0; pageStart = 0
    resize()
    shell.request('a')
    expect(receive).not.toHaveBeenCalled()
    height = 200
    resize() // real compact layout, no persistent rail
    expect(receive.mock.calls).toEqual([['a', 0]])
    pageStart = 192
    resize() // labels mode / workspace reflow
    expect(receive).toHaveBeenLastCalledWith('a', 240)
    pageStart = 48
    rail.className = 'nav-rail-slot'
    await Promise.resolve() // committed rail change, no compositor frame required
    expect(receive).toHaveBeenLastCalledWith('a', 60)
    zoom = 1
    window.dispatchEvent(new Event('resize'))
    expect(receive).toHaveBeenLastCalledWith('a', 48)
    expect(document.body.style.getPropertyValue('--desktop-project-zoom')).toBe('1')
  } finally { stop(); shell.close() }
  expect(document.body.style.getPropertyValue('--desktop-project-zoom')).toBe('')
  expect(disconnect).toHaveBeenCalledOnce()
  expect(channels.every(channel => channel.close.mock.calls.length === 1)).toBe(true)
})
