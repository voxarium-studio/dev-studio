// @vitest-environment jsdom
import { createApp, h, nextTick, ref, shallowRef } from 'vue'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DesktopShellController, DesktopShellState } from '@/desktop/tabs'
import DesktopShell from './DesktopShell.vue'
import DesktopTitleBar from '@/components/layout/DesktopTitleBar.vue'
import StartupSettings from '@/components/settings/StartupSettings.vue'
import { cacheShellAppearance, SHELL_COLOR_MODE_KEY } from '@/lib/shell-color-mode'
import { DESKTOP_PAGE_SEAM_CHANNEL } from '@/lib/desktop-page-seam'

const { setLocale } = vi.hoisted(() => ({ setLocale: vi.fn(async (_locale: string, _remember: boolean) => {}) }))
vi.mock('@/i18n', () => ({ t: (key: string, params?: Record<string, unknown>) => `${key}${params ? JSON.stringify(params) : ''}`,
  locale: ref('en'), LOCALE_STORAGE_KEY: 'voxarium_studio.locale', setLocale }))

const apps: Array<() => void> = []
afterEach(() => {
  apps.splice(0).forEach(dispose => dispose())
  delete window.voxariumWindow
  delete window.voxariumStartup
  vi.unstubAllGlobals()
})
async function flush() { for (let i = 0; i < 8; i++) { await Promise.resolve(); await nextTick() } }
function fixture() {
  const controller: DesktopShellController = {
    state: shallowRef<DesktopShellState | null>({ role: 'shell', window: { windowId: 'w', revision: 1, tabIds: [], activeTabId: null, insets: { top: 44, left: 0, right: 0, bottom: 0 } }, tabs: [] }),
    pending: ref([]), error: ref(null), menuOpen: ref(false), recent: ref([{ root: 'D:/Old', name: 'Old', exists: false, initialised: true, opened_at: '', task_counts: null }]),
    listing: ref(null), selected: ref(null), picker: ref({ available: true, reason: '', home: '', default_start: '' }), busy: ref(false),
    start: vi.fn(async () => {}), dispose: vi.fn(), activate: vi.fn(async () => {}),
    setMenuOpen: vi.fn(async (open: boolean) => { controller.menuOpen.value = open }),
    openProject: vi.fn(async () => {}), refreshRecent: vi.fn(async () => {}),
    inspect: vi.fn(async (path: string) => { controller.selected.value = { path, name: 'Old', exists: true, is_dir: true, is_project: false } }),
    browse: vi.fn(async () => {}), pick: vi.fn(async () => {}), forgetRecent: vi.fn(async () => {}),
  }
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(DesktopShell, { controller })
  app.mount(host)
  apps.push(() => { app.unmount(); host.remove() })
  return { controller, host, open: host.querySelector<HTMLButtonElement>('[aria-haspopup="dialog"]')! }
}

describe('application-only desktop shell', () => {
  it('uses only the active owned tab’s measured page start, in shell CSS pixels', async () => {
    let channel!: TestChannel
    class TestChannel extends EventTarget {
      postMessage = vi.fn()
      close = vi.fn()
      constructor(name: string) {
        super()
        expect(name).toBe(DESKTOP_PAGE_SEAM_CHANNEL)
        channel = this
      }
      measure(tabId: string, insetDip: number) {
        this.dispatchEvent(new MessageEvent('message', { data: { type: 'measure', tabId, insetDip } }))
      }
    }
    vi.stubGlobal('BroadcastChannel', TestChannel)
    let zoom = 1.25
    const nativeState = { maximized: false, focused: true }
    window.voxariumWindow = {
      getZoomFactor: () => zoom,
      getState: vi.fn(async () => nativeState), minimize: vi.fn(async () => nativeState),
      toggleMaximize: vi.fn(async () => nativeState), close: vi.fn(async () => null),
      onStateChange: vi.fn(() => () => {}),
    }
    const { controller, host } = fixture()
    const header = host.querySelector<HTMLElement>('.desktop-titlebar')!
    const inset = () => header.style.getPropertyValue('--desktop-rail-inset')
    const tab = (tabId: string) => ({
      tabId, project: { root: tabId, project_id: tabId, epoch: 'e' },
      ownerWindowId: 'w', state: 'ready' as const, revision: 1, transferGeneration: 0,
    })
    const state = controller.state.value!
    const tabs = [tab('a'), tab('b')]
    const activate = (tabId: string | null, owned = tabs) => {
      controller.state.value = { ...state, tabs: owned, window: { ...state.window, activeTabId: tabId, tabIds: owned.map(x => x.tabId) } }
    }
    expect(inset()).toBe('') // the empty shell still has its normal logo
    activate('a'); await flush()
    expect(channel.postMessage).toHaveBeenCalledWith({ type: 'request', tabId: 'a' })
    channel.measure('a', 240)
    channel.measure('b', 60)
    channel.measure('foreign', 999)
    await flush()
    expect(inset()).toBe('192px')
    activate('b'); await flush()
    expect(inset()).toBe('48px')
    channel.measure('a', 192)
    await flush()
    expect(inset()).toBe('48px')
    zoom = 1.5
    window.dispatchEvent(new Event('resize'))
    await flush()
    expect(inset()).toBe('40px')
    channel.measure('b', 0)
    await flush()
    expect(inset()).toBe('0px')
    expect(header.querySelector('.desktop-titlebar__logo')).toBeNull()
    expect(header.querySelector('.desktop-titlebar__controls')).not.toBeNull()
    activate('foreign', [tab('foreign')]); await flush()
    expect(inset()).toBe('0px') // a message for another window was not cached
    apps.pop()!()
    expect(channel.close).toHaveBeenCalledOnce()
  })

  it('keeps window buttons accessible and accepts the legacy project switcher only as a parent slot', async () => {
    const nativeState = { maximized: false, focused: true }
    const unsubscribe = vi.fn()
    window.voxariumWindow = {
      getState: vi.fn(async () => nativeState), minimize: vi.fn(async () => nativeState),
      toggleMaximize: vi.fn(async () => nativeState), close: vi.fn(async () => null),
      onStateChange: vi.fn(() => unsubscribe),
    }
    const host = document.createElement('div')
    const app = createApp({ render: () => h(DesktopTitleBar, {}, { project: () => h('button', { type: 'button' }, 'Legacy switcher') }) })
    app.mount(host)
    try {
      await flush()
      expect(host.querySelector('.desktop-titlebar__project')?.textContent).toBe('Legacy switcher')
      const minimize = host.querySelector<HTMLButtonElement>('button[aria-label="desktop.minimize"]')!
      expect(minimize.type).toBe('button')
      minimize.click()
      expect(window.voxariumWindow.minimize).toHaveBeenCalledOnce()
    } finally { app.unmount() }
    expect(unsubscribe).toHaveBeenCalledOnce()
  })
  it('keeps the application default dark and applies the confirmed global appearance from other windows', () => {
    localStorage.removeItem(SHELL_COLOR_MODE_KEY)
    fixture()
    const root = document.documentElement
    expect(root.dataset.theme).toBe('dark')
    expect(root.style.getPropertyValue('--vxs-accent-seed')).toBe('')
    try {
      cacheShellAppearance({ mode: 'light', mono_font: 'system', text_size: 16 })
      window.dispatchEvent(new StorageEvent('storage', { key: SHELL_COLOR_MODE_KEY }))
      expect(root.dataset.theme).toBe('light')
      expect(root.dataset.mono).toBe('system')
      expect(root.style.getPropertyValue('--vxs-text-size')).toBe('16px')
      localStorage.setItem('voxarium_studio.locale', 'ru')
      window.dispatchEvent(new StorageEvent('storage', { key: 'voxarium_studio.locale', newValue: 'ru' }))
      expect(setLocale).toHaveBeenLastCalledWith('ru', false)
      localStorage.setItem(SHELL_COLOR_MODE_KEY, 'unknown')
      window.dispatchEvent(new StorageEvent('storage', { key: SHELL_COLOR_MODE_KEY }))
      expect(root.dataset.theme).toBe('dark')
    } finally {
      localStorage.removeItem(SHELL_COLOR_MODE_KEY)
      localStorage.removeItem('voxarium_studio.appearance.type')
      localStorage.removeItem('voxarium_studio.locale')
    }
  })

  it('reads user chrome preferences for an empty restored window without a project API', async () => {
    const fetcher = vi.fn(async () => Response.json({
      theme: { mode: 'light', mono_font: 'system', text_size: 17, accent: '#ff0000' },
      language: 'ru',
    }))
    vi.stubGlobal('fetch', fetcher)
    fixture()
    await flush()
    expect(fetcher).toHaveBeenCalledExactlyOnceWith('/api/settings/application', { cache: 'no-store' })
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(document.documentElement.style.getPropertyValue('--vxs-text-size')).toBe('17px')
    expect(document.documentElement.style.getPropertyValue('--vxs-accent-seed')).toBe('')
    expect(setLocale).toHaveBeenLastCalledWith('ru', false)
  })

  it('has no transitive runtime dependency on project stores, sessions, APIs, sockets or plugins', () => {
    const root = dirname(fileURLToPath(import.meta.url))
    const visited = new Set<string>()
    function visit(file: string) {
      if (visited.has(file)) return
      visited.add(file)
      const source = readFileSync(file, 'utf8')
      const imports = source.matchAll(/\bimport\s+(?!type\b)(?:[\w*{},\s]+?\s+from\s+)?['"]([^'"]+)['"]/g)
      for (const [, specifier] of imports) {
        if (!specifier?.startsWith('@/') && !specifier?.startsWith('.')) continue
        const base = specifier.startsWith('@/') ? resolve(root, specifier.slice(2)) : resolve(dirname(file), specifier)
        expect(base.replaceAll('\\', '/')).not.toMatch(/\/(?:stores|session|ws|plugin-runtime)\/|\/api\/(?:client|project-scope|auth)(?:\.|$)/)
        const target = [base, `${base}.ts`, `${base}.vue`, resolve(base, 'index.ts')].find(path => existsSync(path) && /\.(?:ts|vue|json)$/.test(path))
        if (target && !target.endsWith('.d.ts') && !target.endsWith('.json')) visit(target)
      }
    }
    visit(resolve(root, 'DesktopShell.vue'))
    expect([...visited].some(file => file.endsWith('DesktopTitleBar.vue'))).toBe(true)
    expect([...visited].some(file => file.endsWith('tabs.ts'))).toBe(true)
  })
  it('starts and disposes the injected controller and renders empty/error/pending feedback', async () => {
    const { controller, host } = fixture()
    expect(controller.start).toHaveBeenCalledOnce()
    expect(host.textContent).toContain('desktop.tabs.empty')
    controller.error.value = 'Denied'
    controller.pending.value = ['D:/Project']
    await flush()
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Denied')
    expect(host.querySelector('[role="status"]')?.textContent).toContain('desktop.tabs.pending')
    apps.pop()!()
    expect(controller.dispose).toHaveBeenCalledOnce()
  })

  it('waits for native menu reservation, then handles Escape/outside close and focus restoration', async () => {
    const { controller, host, open } = fixture()
    let release!: () => void
    controller.setMenuOpen = vi.fn(async value => { await new Promise<void>(resolve => { release = resolve }); controller.menuOpen.value = value })
    open.focus(); open.click()
    await nextTick()
    expect(host.querySelector('[role="dialog"]')).toBeNull()
    release(); await flush()
    expect(host.querySelector('[role="dialog"]')).not.toBeNull()
    controller.setMenuOpen = vi.fn(async value => { controller.menuOpen.value = value })
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flush()
    expect(host.querySelector('[role="dialog"]')).toBeNull()
    expect(controller.setMenuOpen).toHaveBeenCalledWith(false)
    expect(document.activeElement).toBe(open)
    open.click(); await flush()
    host.querySelector('.desktop-shell__backdrop')?.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await flush()
    expect(host.querySelector('[role="dialog"]')).toBeNull()
  })

  it('sends one reservation for repeated activation while the empty-shell picker is opening', async () => {
    const { controller, host } = fixture()
    const emptyOpen = host.querySelector<HTMLButtonElement>('main button[aria-haspopup="dialog"]')!
    let release!: () => void
    controller.setMenuOpen = vi.fn(async value => {
      await new Promise<void>(resolve => { release = resolve })
      controller.menuOpen.value = value
    })

    emptyOpen.focus()
    emptyOpen.click() // jsdom does not synthesize the native click from Enter.
    emptyOpen.click()
    await flush()
    emptyOpen.click()
    expect(controller.setMenuOpen).toHaveBeenCalledExactlyOnceWith(true)
    expect(emptyOpen.getAttribute('aria-disabled')).toBe('true')
    expect(document.activeElement).toBe(emptyOpen)
    expect(host.querySelector('[role="dialog"]')).toBeNull()

    release(); await flush()
    const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!
    expect(document.activeElement).toBe(dialog.querySelector('header button'))
  })

  it('leaves the user’s new focus alone after a rejected opening and accepts a retry', async () => {
    const { controller, host, open } = fixture()
    const emptyOpen = host.querySelector<HTMLButtonElement>('main button[aria-haspopup="dialog"]')!
    let deny!: (reason: Error) => void
    controller.setMenuOpen = vi.fn(async () => new Promise<void>((_resolve, reject) => { deny = reject }))

    emptyOpen.focus(); emptyOpen.click()
    open.focus()
    deny(new Error('native reservation refused'))
    await flush()
    expect(host.querySelector('[role="dialog"]')).toBeNull()
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('native reservation refused')
    expect(emptyOpen.getAttribute('aria-disabled')).not.toBe('true')
    expect(document.activeElement).toBe(open)

    vi.mocked(controller.setMenuOpen).mockImplementation(async value => {
      controller.error.value = null
      controller.menuOpen.value = value
    })
    emptyOpen.focus(); emptyOpen.click()
    await flush()
    expect(controller.setMenuOpen).toHaveBeenCalledTimes(2)
    expect(host.querySelector('[role="dialog"]')).not.toBeNull()
  })

  it('wraps the focus ring around the enabled controls and keeps the background inert', async () => {
    const { controller, host, open } = fixture()
    open.focus(); open.click(); await flush()
    const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!
    const cancel = dialog.querySelector<HTMLButtonElement>('header button')!
    const folder = dialog.querySelector<HTMLInputElement>('form input')!
    expect(document.activeElement).toBe(cancel)
    expect(host.querySelector('main')?.hasAttribute('inert')).toBe(true)
    expect(host.querySelector('.desktop-titlebar')?.hasAttribute('inert')).toBe(true)

    // With the file browser collapsed and no valid draft, the input is the last Tab stop.
    const backward = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true })
    cancel.dispatchEvent(backward)
    expect(backward.defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(folder)
    const forward = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    folder.dispatchEvent(forward)
    expect(forward.defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(cancel)

    cancel.click(); await flush()
    expect(controller.menuOpen.value).toBe(false)
    expect(host.querySelector('main')?.hasAttribute('inert')).toBe(false)
    expect(document.activeElement).toBe(open)
  })

  it('inspects stale recent paths and requires an explicit Create and open click', async () => {
    const { controller, host, open } = fixture()
    open.click(); await flush()
    const recent = Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(button => button.getAttribute('data-vxs-tooltip') === 'D:/Old')!
    recent.click(); await flush()
    expect(controller.inspect).toHaveBeenCalledWith('D:/Old')
    expect(controller.openProject).not.toHaveBeenCalled()
    const create = Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(button => button.textContent === 'project.open.createAndOpen')!
    expect(create.disabled).toBe(false)
    create.click(); await flush()
    expect(controller.openProject).toHaveBeenCalledWith('D:/Old', true)
  })

  it('keeps the menu visible and retryable when native close is rejected', async () => {
    const { controller, host, open } = fixture()
    open.click(); await flush()
    controller.setMenuOpen = vi.fn(async () => { controller.error.value = 'stale revision' })
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flush()
    expect(host.querySelector('[role="dialog"]')).not.toBeNull()
    expect(host.textContent).toContain('stale revision')
    controller.setMenuOpen = vi.fn(async value => { controller.menuOpen.value = value })
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flush()
    expect(host.querySelector('[role="dialog"]')).toBeNull()
  })

  it('does not create missing paths and opens inspected existing projects without create', async () => {
    const { controller, host, open } = fixture()
    open.click(); await flush()
    controller.inspect = vi.fn(async path => { controller.selected.value = { path, name: 'Old', exists: false, is_dir: false, is_project: false } })
    const recent = host.querySelector<HTMLButtonElement>('button[data-vxs-tooltip="D:/Old"]')!
    recent.click(); await flush()
    expect(controller.openProject).not.toHaveBeenCalled()
    expect(host.querySelector<HTMLButtonElement>('footer button')?.disabled).toBe(true)
    controller.inspect = vi.fn(async path => { controller.selected.value = { path, name: 'Old', exists: true, is_dir: true, is_project: true } })
    recent.click(); await flush()
    expect(controller.openProject).toHaveBeenCalledWith('D:/Old', false)
  })

  it('routes manual inspection, browser navigation, picker and recent removal through the adapter', async () => {
    const { controller, host, open } = fixture()
    open.click(); await flush()
    const input = host.querySelector<HTMLInputElement>('input:not([type="checkbox"])')!
    input.value = 'D:/Typed'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await flush()
    expect(controller.inspect).toHaveBeenCalledWith('D:/Typed')
    controller.listing.value = { path: 'D:/', name: 'Drive', parent: '', is_project: false, entries: [{ path: 'D:/Folder', name: 'Folder', hidden: false, is_project: false }], truncated: false }
    await flush()
    const button = (label: string) => Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(node => node.textContent === label)!
    button('Folder ').click()
    expect(controller.browse).toHaveBeenCalledWith('D:/Folder')
    button('project.open.browseComputer').click()
    expect(controller.pick).toHaveBeenCalledOnce()
    button('project.open.forget').click()
    expect(controller.forgetRecent).toHaveBeenCalledWith('D:/Old')
  })
})

it('keeps the live Windows startup state when an older initial IPC read completes', async () => {
  type StartupState = Awaited<ReturnType<NonNullable<Window['voxariumStartup']>['getState']>>
  let finish!: (state: StartupState) => void
  let change!: (state: StartupState) => void
  const unsubscribe = vi.fn()
  window.voxariumStartup = {
    getState: () => new Promise(resolve => { finish = resolve }),
    setEnabled: async enabled => ({ supported: true, enabled }),
    onStateChange: callback => { change = callback; return unsubscribe },
  }
  const host = document.createElement('div')
  const app = createApp(StartupSettings)
  app.mount(host)
  apps.push(() => app.unmount())
  change({ supported: true, enabled: true })
  finish({ supported: true, enabled: false })
  await flush()
  const input = host.querySelector<HTMLInputElement>('input')!
  expect(input.checked).toBe(true)
  expect(input.disabled).toBe(false)
  apps.pop()!()
  expect(unsubscribe).toHaveBeenCalledOnce()
})
