// @vitest-environment jsdom
import { createPinia, disposePinia, type Pinia } from 'pinia'
import { createApp, h, nextTick, type App } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { FileEntry, PreviewResult } from '@/api/types'
import { t } from '@/i18n'
import { useExplorerStore } from '@/stores/explorer'
import ExplorerView from './ExplorerView.vue'

const service = vi.hoisted(() => ({ tree: vi.fn(), preview: vi.fn() }))
vi.mock('@/api/client', async (original) => ({
  ...await original<typeof import('@/api/client')>(), api: service,
}))
vi.mock('@/ws/connection', () => ({ onEvent: vi.fn(() => () => {}) }))
vi.mock('@/stores/session', () => ({ useSessionStore: () => ({ project: null }) }))
vi.mock('@/stores/vcs', async (original) => ({
  ...await original<typeof import('@/stores/vcs')>(),
  useVcsStore: () => ({ subscribe: vi.fn(), refresh: vi.fn(), kindFor: () => null, dirtyUnder: () => false }),
}))
vi.mock('@/plugin-runtime/loader', async () => {
  const { h } = await import('vue')
  const preview = { render: () => h('div', { 'data-preview-fixture': '' }, 'Preview fixture') }
  return { pluginComponent: () => preview }
})

function entry(path: string, directory = false): FileEntry {
  return { name: path, path, is_dir: directory, size: 1, modified: null, kind: directory ? 'directory' : 'model', has_children: false }
}

let app: App
let pinia: Pinia
let host: HTMLElement
let resize: ResizeObserverCallback

async function flush() {
  for (let step = 0; step < 6; step++) { await Promise.resolve(); await nextTick() }
}

async function atWidth(width: number) {
  const target = host.querySelector('aside.vxs-pane')!.parentElement!
  const box = [{ inlineSize: width, blockSize: 480 }]
  resize([{ target, contentRect: new DOMRect(0, 0, width, 480), borderBoxSize: box, contentBoxSize: box, devicePixelContentBoxSize: box }], {} as ResizeObserver)
  await flush()
}

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('voxarium_studio.explorer.pane-width', '420')
  vi.clearAllMocks()
  vi.stubGlobal('ResizeObserver', class {
    constructor(private readonly callback: ResizeObserverCallback) {}
    observe(target: Element) { if (target.querySelector(':scope > aside.vxs-pane')) resize = this.callback }
    disconnect() {}
  })
  service.tree.mockImplementation(async (path: string) => ({ path, entries: path ? [] : [entry('first.vox'), entry('second.vox'), entry('folder', true)] }))
  service.preview.mockImplementation(async (path: string): Promise<PreviewResult> => ({
    ...entry(path), mime: null, text: null, data_url: null, truncated: false, message: null, encoding: null, hex: null,
    previewer: { id: 'fixture', plugin_id: 'fixture', label: null, extensions: ['.vox'], component_url: '/fixture.js' },
  }))
  pinia = createPinia()
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/explorer', component: ExplorerView }] })
  await router.push('/explorer')
  host = document.body.appendChild(document.createElement('div'))
  app = createApp({ render: () => h(RouterView) }).use(pinia).use(router)
  app.mount(host)
  await flush()
})

afterEach(() => {
  app?.unmount()
  if (pinia) disposePinia(pinia)
  host?.remove()
  vi.unstubAllGlobals()
})

describe('Explorer list-detail', () => {
  it('preserves multi-selection and folder navigation, shows preview on Enter, and keeps it mounted on back/resize', async () => {
    await atWidth(599)
    const list = host.querySelector<HTMLElement>('aside.vxs-pane')!
    const tree = host.querySelector<HTMLElement>('[aria-keyshortcuts]')!
    const detail = host.querySelector<HTMLElement>('section[id]')!
    expect(list.style.width).toBe('100%')
    expect(detail.style.display).toBe('none')
    host.querySelector<HTMLElement>('[data-explorer-path="folder"]')!.click()
    await flush()
    expect(useExplorerStore(pinia).expanded.has('folder')).toBe(true)
    expect(detail.style.display).toBe('none')

    tree.focus()
    for (const key of ['Home', 'ArrowDown']) {
      tree.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key, shiftKey: key === 'ArrowDown' }))
      await flush()
    }
    expect(useExplorerStore(pinia).selectedPaths).toEqual(['first.vox', 'second.vox'])
    expect(detail.style.display).toBe('none')
    tree.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Enter' }))
    await flush()
    const preview = detail.querySelector('[data-preview-fixture]')!
    expect(preview).toBeTruthy()
    expect(detail.style.display).not.toBe('none')
    expect(list.style.display).toBe('none')
    const back = detail.querySelector<HTMLButtonElement>('button')!
    expect(back.textContent?.trim()).toBe(t('explorer.view.title'))
    expect(document.activeElement).toBe(back)
    back.click()
    await flush()
    expect(document.activeElement).toBe(tree)
    expect(detail.style.display).toBe('none')
    expect(detail.querySelector('[data-preview-fixture]')).toBe(preview)

    await atWidth(600)
    expect(list.style.display).not.toBe('none')
    expect(list.style.width).toBe('275px') // 600px less the 5px seam and 320px preview reserve.
    expect(detail.style.display).not.toBe('none')
    expect(host.querySelector('[role="separator"]')?.getAttribute('aria-label')).toBe(t('ui.resize.drag'))
    expect(detail.querySelector('[data-preview-fixture]')).toBe(preview)
    await atWidth(900)
    expect(list.style.width).toBe('420px')
    await atWidth(320)
    const open = list.querySelector<HTMLButtonElement>('button[aria-controls]')!
    expect(open.textContent?.trim()).toBe(`${t('common.open')} second.vox`)
    expect(open.getAttribute('aria-controls')).toBe(detail.id)
    open.click()
    await flush()
    expect(detail.querySelector('[data-preview-fixture]')).toBe(preview)
  })

  it('opens a file with a plain click, including clicking the already selected row after returning', async () => {
    await atWidth(320)
    const list = host.querySelector<HTMLElement>('aside.vxs-pane')!
    const detail = host.querySelector<HTMLElement>('section[id]')!
    const row = host.querySelector<HTMLElement>('[data-explorer-path="first.vox"]')!
    row.click()
    await flush()
    expect(list.style.display).toBe('none')
    detail.querySelector<HTMLButtonElement>('button')!.click()
    await flush()
    row.click()
    await flush()
    expect(list.style.display).toBe('none')
    expect(detail.querySelector('[data-preview-fixture]')).not.toBeNull()
  })
})
