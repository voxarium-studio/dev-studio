// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, reactive } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

import { setLocale } from '@/i18n'
import en from '@/locales/en.json'
import ru from '@/locales/ru.json'
import AppShell from './AppShell.vue'

const state = vi.hoisted(() => ({
  theme: { navMode: 'icons' as 'icons' | 'labels', setNavMode: vi.fn() },
  search: { available: true, open: false, load: vi.fn(), show: vi.fn(), hide: vi.fn() },
  updates: { desktop: true, available: false, running: false, busy: false, dialogOpen: false, load: vi.fn(), startFromButton: vi.fn() },
  taskComposer: { isOpen: false },
  pluginPages: [{ route: '/plugin/test', title: 'Test plugin' }],
}))

vi.mock('@/stores/theme', () => ({ useThemeStore: () => reactive(state.theme) }))
vi.mock('@/stores/search', () => ({ useSearchStore: () => reactive(state.search) }))
vi.mock('@/stores/updates', () => ({ useUpdatesStore: () => reactive(state.updates) }))
vi.mock('@/stores/task-composer', () => ({ useTaskComposerStore: () => reactive(state.taskComposer) }))
vi.mock('@/plugin-runtime/loader', () => ({ pluginNavItems: state.pluginPages }))
vi.mock('@/components/chat/ChatWidget.vue', () => ({ default: { template: '<button type="button">Chat</button>' } }))
vi.mock('./StudioStatusBar.vue', () => ({ default: { template: '<footer>Status</footer>' } }))
vi.mock('./NotificationToasts.vue', () => ({ default: {} }))

// Keep ModalDialog's real Teleport and focus restoration, without loading project data.
async function modal(label: string) {
  const { default: ModalDialog } = await import('@/components/ui/ModalDialog.vue')
  const { defineComponent, h } = await import('vue')
  return {
    default: defineComponent({
      emits: ['close'],
      setup: (_, { emit }) => () => h(ModalDialog, { label, instant: true, onClose: () => emit('close') },
        () => h('button', { onClick: () => emit('close') }, 'Dismiss')),
    }),
  }
}

vi.mock('./SearchPalette.vue', () => modal('Search'))
vi.mock('@/components/project/AboutDialog.vue', () => modal('About'))
vi.mock('@/components/project/ChangelogDialog.vue', () => modal('Changelog'))
vi.mock('@/components/project/UpdateDialog.vue', () => modal('Update'))
vi.mock('@/components/teams/TaskComposerDialog.vue', () => modal('Task composer'))

let host: HTMLElement
let unmount: (() => void) | undefined
let viewport: EventTarget & { matches: boolean }
const page = { render: () => h('button', { id: 'page-action' }, 'Page action') }
const router = () => createRouter({
  history: createMemoryHistory(),
  routes: [
    { path: '/documents', component: page, children: [{ path: 'graph', component: page }] },
    ...['/explorer', '/producer', '/settings', '/plugin/test', '/:pathMatch(.*)*']
      .map(path => ({ path, component: page })),
  ],
})

beforeEach(() => {
  state.theme.navMode = 'icons'
  state.theme.setNavMode.mockImplementation(async (mode: 'icons' | 'labels') => {
    reactive(state.theme).navMode = mode
  })
  Object.assign(state.updates, { dialogOpen: false, running: false })
  Object.assign(state.search, { open: false, available: true })
  state.taskComposer.isOpen = false
  state.search.show.mockImplementation(() => { reactive(state.search).open = true })
  state.search.hide.mockImplementation(() => { reactive(state.search).open = false })
  state.updates.startFromButton.mockImplementation(() => { reactive(state.updates).dialogOpen = true })
  viewport = Object.assign(new EventTarget(), { matches: true })
  vi.stubGlobal('matchMedia', vi.fn(() => viewport))

  // jsdom implements .open but not the native dialog methods or top-layer focus rules.
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: { configurable: true, value(this: HTMLDialogElement) {
      this.open = true
      this.querySelector<HTMLElement>('[autofocus]')?.focus()
    } },
    close: { configurable: true, value(this: HTMLDialogElement) {
      this.open = false
      if (this.contains(document.activeElement)) (document.activeElement as HTMLElement).blur()
    } },
  })
})

afterEach(async () => {
  unmount?.()
  unmount = undefined
  host?.remove()
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal')
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close')
  vi.unstubAllGlobals()
  vi.clearAllMocks()
  await setLocale('en')
})

async function mount(path = '/explorer', compact = true) {
  viewport.matches = compact
  const navigation = router()
  await navigation.push(path)
  host = document.createElement('div')
  document.body.append(host)
  const app = createApp(AppShell).use(navigation)
  unmount = () => app.unmount()
  app.mount(host)
  await nextTick()
  return navigation
}

const trigger = () => host.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]')!
const drawer = () => host.querySelector<HTMLDialogElement>('dialog')!
const currentLink = () => host.querySelector<HTMLElement>('nav [aria-current="page"]')!
const sidebarToggle = () => host.querySelector<HTMLButtonElement>('button.rail-toggle')!

async function openDrawer() {
  trigger().focus()
  trigger().click()
  await nextTick()
}

async function resize(compact: boolean) {
  viewport.matches = compact
  viewport.dispatchEvent(Object.assign(new Event('change'), { matches: compact }))
  await nextTick()
}

async function shortcut() {
  const event = new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true })
  document.activeElement!.dispatchEvent(event)
  await nextTick()
  return event
}

describe('adaptive Studio navigation', () => {
  it('uses a single named drawer containing the full navigation and the exact current page', async () => {
    const navigation = await mount('/documents/graph')
    expect(window.matchMedia).toHaveBeenCalledWith('(width < 600px)')
    expect(drawer().open).toBe(false)
    expect(trigger().getAttribute('aria-expanded')).toBe('false')
    expect(trigger().getAttribute('aria-controls')).toBe(drawer().id)
    await openDrawer()
    expect(drawer().open).toBe(true)
    expect(sidebarToggle()).toBeNull()
    expect(state.theme.setNavMode).not.toHaveBeenCalled()
    expect(trigger().getAttribute('aria-expanded')).toBe('true')
    expect(document.getElementById(drawer().getAttribute('aria-labelledby')!)!.textContent).toBe(en.nav.navigation)
    expect(document.activeElement?.getAttribute('aria-label')).toBe(en.common.close)
    const links = [...host.querySelectorAll('nav a')].map(link => link.getAttribute('href'))
    expect(links).toHaveLength(18) // 16 primary destinations, Settings and the plugin.
    expect(new Set(links).size).toBe(links.length)
    expect(currentLink().getAttribute('href')).toBe('/documents/graph')
    expect([...drawer().querySelectorAll('.nav-link-active')]).toEqual([currentLink()])
    drawer().querySelector<HTMLAnchorElement>('a[href="/plugin/test"]')!.click()
    await vi.waitFor(() => expect(navigation.currentRoute.value.path).toBe('/plugin/test'))
    expect(drawer().open).toBe(false)
    expect(document.activeElement).toBe(trigger())
    await openDrawer()
    expect(currentLink().getAttribute('href')).toBe('/plugin/test')
    currentLink().click() // the already-selected link closes the drawer too
    expect(drawer().open).toBe(false)
  })

  it('closes on the native cancel event, a real route change, or its explicit Close control', async () => {
    const navigation = await mount()
    await openDrawer()
    const cancel = new Event('cancel', { cancelable: true })
    drawer().dispatchEvent(cancel)
    expect(cancel.defaultPrevented).toBe(true)
    expect(drawer().open).toBe(false)
    expect(document.activeElement).toBe(trigger())

    await openDrawer()
    await navigation.push('/settings')
    expect(drawer().open).toBe(false)
    expect(currentLink().getAttribute('href')).toBe('/settings')
    expect(document.activeElement).toBe(trigger())

    await openDrawer()
    drawer().querySelector<HTMLButtonElement>('[autofocus]')!.click()
    await nextTick()
    expect(trigger().getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(trigger())
  })

  it('keeps desktop preferences and hands focus to the replacement navigation on resize', async () => {
    state.theme.navMode = 'labels'
    await mount('/settings')
    const page = host.querySelector('#page-action')
    await openDrawer()
    await resize(false)
    expect(drawer()).toBeNull()
    expect(trigger()).toBeNull()
    expect(host.querySelector('nav')!.classList.contains('rail-labels')).toBe(true)
    expect(document.activeElement).toBe(currentLink())
    reactive(state.theme).navMode = 'icons'
    await nextTick()
    expect(host.querySelector('nav')!.classList.contains('rail-icons')).toBe(true)
    await resize(true)
    expect(drawer().open).toBe(false)
    expect(document.activeElement).toBe(trigger())
    expect(host.querySelector('#page-action')).toBe(page)
    expect(host.querySelector('footer')?.textContent).toBe('Status')
    expect(state.search.load).toHaveBeenCalledTimes(1)
    expect(state.updates.load).toHaveBeenCalledTimes(1)
  })

  it('keeps the toggle above Search and outside the scrolling destinations in both rail modes', async () => {
    state.theme.navMode = 'labels'
    await mount('/producer', false)
    const seam = host.querySelector('[data-page-seam-rail]')
    const page = host.querySelector('#page-action')
    const search = host.querySelector<HTMLButtonElement>('button.rail-search')!
    const toggle = sidebarToggle()
    const destinations = document.getElementById(toggle.getAttribute('aria-controls')!)!
    const scroll = destinations.querySelector('.rail-scroll')!
    const producer = currentLink()
    expect(seam).not.toBeNull()
    expect(producer.getAttribute('href')).toBe('/producer')
    expect(toggle.nextElementSibling).toBe(search)
    expect(destinations.contains(toggle)).toBe(false)
    expect(destinations.contains(search)).toBe(false)
    expect(scroll.contains(producer)).toBe(true)
    expect(toggle.type).toBe('button')
    expect(toggle.getAttribute('aria-label')).toBe(en.nav.collapseSidebar)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')

    // A native button handles Enter/Space in the browser. jsdom does not synthesize that
    // activation, so click on the focused button to exercise the same event and focus path.
    toggle.focus()
    toggle.click()
    await nextTick()
    expect(state.theme.setNavMode).toHaveBeenNthCalledWith(1, 'icons')
    expect(host.querySelector('nav')?.classList.contains('rail-icons')).toBe(true)
    expect(document.activeElement).toBe(toggle)
    expect(sidebarToggle()).toBe(toggle)
    expect(toggle.nextElementSibling).toBe(search)
    expect(document.getElementById(toggle.getAttribute('aria-controls')!)).toBe(destinations)
    expect(toggle.getAttribute('aria-label')).toBe(en.nav.expandSidebar)
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(toggle.getAttribute('data-vxs-tooltip')).toBe(en.nav.expandSidebar)

    search.focus()
    search.click()
    await nextTick()
    expect(state.search.show).toHaveBeenCalledTimes(1)
    document.querySelector<HTMLElement>('[role="dialog"][aria-label="Search"] button')!.click()
    await nextTick()
    expect(document.activeElement).toBe(search)

    toggle.focus()
    toggle.click()
    await nextTick()
    expect(state.theme.setNavMode).toHaveBeenNthCalledWith(2, 'labels')
    expect(host.querySelector('nav')?.classList.contains('rail-labels')).toBe(true)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(document.activeElement).toBe(toggle)
    expect(host.querySelector('[data-page-seam-rail]')).toBe(seam)
    expect(host.querySelector('#page-action')).toBe(page)
    expect(currentLink()).toBe(producer)
  })

  it('does not expand on hover and keeps exactly one named current destination', async () => {
    await mount('/documents/graph', false)
    const toggle = sidebarToggle()
    const destinations = document.getElementById(toggle.getAttribute('aria-controls')!)!
    toggle.dispatchEvent(new MouseEvent('mouseenter'))
    destinations.dispatchEvent(new MouseEvent('mouseenter'))
    await nextTick()
    expect(state.theme.setNavMode).not.toHaveBeenCalled()
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect([...destinations.querySelectorAll('[aria-current="page"]')]).toEqual([currentLink()])
    expect([...destinations.querySelectorAll('.nav-link-active')]).toEqual([currentLink()])
    expect(currentLink().getAttribute('aria-label')).toBe(en.nav.section.documentsGraph)
    expect(currentLink().getAttribute('data-vxs-tooltip')).toBe(en.nav.section.documentsGraph)
  })

  it('shows a localized expand/collapse action even when Search is unavailable', async () => {
    state.search.available = false
    await mount('/explorer', false)
    expect(host.querySelector('button.rail-search')).toBeNull()
    expect(sidebarToggle().getAttribute('aria-label')).toBe(en.nav.expandSidebar)
    await setLocale('ru')
    await nextTick()
    expect(sidebarToggle().getAttribute('aria-label')).toBe(ru.nav.expandSidebar)
    sidebarToggle().click()
    await nextTick()
    expect(sidebarToggle().getAttribute('aria-label')).toBe(ru.nav.collapseSidebar)
    expect(sidebarToggle().getAttribute('data-vxs-tooltip')).toBe(ru.nav.collapseSidebar)
  })

  it('keeps the toggle focused and usable after the appearance save fails', async () => {
    const error = new Error('Appearance save failed')
    const report = vi.spyOn(console, 'error').mockImplementation(() => {})
    state.theme.setNavMode.mockRejectedValueOnce(error)
    try {
      await mount('/explorer', false)
      const toggle = sidebarToggle()
      toggle.focus()
      toggle.click()
      await vi.waitFor(() => expect(report).toHaveBeenCalledWith('Could not save the sidebar mode', error))
      expect(toggle.getAttribute('aria-expanded')).toBe('false')
      expect(document.activeElement).toBe(toggle)
      toggle.click()
      await nextTick()
      expect(toggle.getAttribute('aria-expanded')).toBe('true')
      expect(document.activeElement).toBe(toggle)
    } finally {
      report.mockRestore()
    }
  })

  it.each([
    ['.rail-search', 'Search'],
    ['[aria-label="' + en.nav.changelog.title + '"]', 'Changelog'],
    ['[aria-label="' + en.nav.about.title + '"]', 'About'],
    ['.nav-link-update', 'Update'],
  ])('hands off %s to %s without stacking and returns focus to the drawer trigger', async (selector, label) => {
    await mount()
    await openDrawer()
    const action = drawer().querySelector<HTMLButtonElement>(selector)!
    action.focus()
    action.click()
    expect(drawer().open).toBe(false)
    await nextTick()
    const dialog = document.querySelector<HTMLElement>(`[role="dialog"][aria-label="${label}"]`)!
    expect(dialog).not.toBeNull()
    if (label !== 'Search') {
      expect((await shortcut()).defaultPrevented).toBe(false)
      expect(state.search.open).toBe(false)
    }
    dialog.querySelector('button')!.click()
    await nextTick()
    expect(document.activeElement).toBe(trigger())
    expect(drawer().open).toBe(false)
  })

  it('supports Ctrl+K inside the drawer and recovers focus if its opener disappears during Search', async () => {
    await mount('/settings')
    await openDrawer()
    expect((await shortcut()).defaultPrevented).toBe(true)
    expect(drawer().open).toBe(false)
    expect(document.querySelector('[role="dialog"][aria-label="Search"]')).not.toBeNull()
    await resize(false)
    reactive(state.search).hide()
    await nextTick()
    await nextTick()
    expect(document.activeElement).toBe(currentLink())
  })

  it('closes when an external task composer opens', async () => {
    await mount()
    await openDrawer()
    reactive(state.taskComposer).isOpen = true
    expect(drawer().open).toBe(false)
    await nextTick()
    expect(document.querySelector('[role="dialog"][aria-label="Task composer"]')).not.toBeNull()
  })
})
