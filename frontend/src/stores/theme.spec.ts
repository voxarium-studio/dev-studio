import { createPinia, disposePinia, setActivePinia, type Pinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ThemeConfig } from '@/api/types'

const { api } = vi.hoisted(() => ({
  api: { updateSettings: vi.fn(), updateApplicationSettings: vi.fn(), applicationSettings: vi.fn() },
}))
vi.mock('@/api/client', () => ({ api }))

import { DEFAULT_THEME } from '@/lib/appearance'
import { useThemeStore } from './theme'
import { useApplicationSettingsStore } from './application-settings'

let pinia: Pinia
beforeEach(() => {
  pinia = createPinia()
  setActivePinia(pinia)
  vi.resetAllMocks()
  api.updateApplicationSettings.mockResolvedValue(undefined)
  vi.stubGlobal('document', {
    documentElement: { dataset: {}, style: { setProperty: vi.fn(), removeProperty: vi.fn() } },
    head: { querySelector: () => ({}) },
  })
  vi.stubGlobal('window', {
    matchMedia: () => ({ matches: false, addEventListener: vi.fn() }),
  })
})
afterEach(() => { disposePinia(pinia); vi.unstubAllGlobals() })

describe('theme persistence scope', () => {
  it('keeps the icon rail as the default for a fresh profile', () => {
    const theme = useThemeStore()
    theme.hydrate(undefined)
    expect(theme.navMode).toBe('icons')
    expect(document.documentElement.dataset.sidebar).toBe('icons')
  })

  it.each([
    ['labels', 'labels'],
    ['icons', 'icons'],
    ['auto', 'labels'],
  ])('hydrates the old rail mode %s as %s without bringing back the grid', (sidebar, expected) => {
    const theme = useThemeStore()
    const legacy = { ...DEFAULT_THEME, sidebar, canvas_grid: 'none',
      node_tint: 9, custom_tokens: { '--vxs-node-tint': '0%', '--vxs-accent-seed': '#000000' } }
    theme.hydrate(legacy as ThemeConfig)
    expect(theme.navMode).toBe(expected)
    expect(document.documentElement.dataset.sidebar).toBe(expected)
    expect(theme.theme).not.toHaveProperty('canvas_grid')
    expect(theme.theme).not.toHaveProperty('node_tint')
    expect(theme.theme).not.toHaveProperty('custom_tokens')
    expect(document.documentElement.style.setProperty).not.toHaveBeenCalledWith('--vxs-node-tint', expect.anything())
  })

  it('optimistically toggles the rail and saves just that preference globally', async () => {
    const theme = useThemeStore()
    theme.hydrate({ ...DEFAULT_THEME, accent: '#ff0000' })
    api.applicationSettings.mockResolvedValue({
      theme: { ...DEFAULT_THEME, sidebar: 'labels' },
    })
    const request = theme.setNavMode('labels')
    expect(theme.navMode).toBe('labels')
    expect(document.documentElement.dataset.sidebar).toBe('labels')
    await request
    expect(api.updateApplicationSettings).toHaveBeenCalledExactlyOnceWith({ theme: { sidebar: 'labels' } })
    expect(api.updateSettings).not.toHaveBeenCalled()
    expect(theme.theme.accent).toBe('#ff0000')
  })

  it('restores the previous rail mode on failure and still saves the next appearance change', async () => {
    const theme = useThemeStore()
    theme.hydrate(DEFAULT_THEME)
    api.updateApplicationSettings
      .mockRejectedValueOnce(new Error('cannot save'))
    api.applicationSettings.mockResolvedValue({ theme: { ...DEFAULT_THEME, text_size: 16 } })
    const rail = theme.setNavMode('labels')
    const appearance = theme.update({ text_size: 16 })
    expect(api.updateApplicationSettings).toHaveBeenCalledTimes(1)
    await expect(rail).rejects.toThrow('cannot save')
    await appearance
    expect(theme.navMode).toBe('icons')
    expect(document.documentElement.dataset.sidebar).toBe('icons')
    expect(theme.theme.text_size).toBe(16)
    expect(theme.saving).toBe(false)
  })

  it('retains both an appearance change and a rail change made before the first save settles', async () => {
    const theme = useThemeStore()
    theme.hydrate(DEFAULT_THEME)
    api.applicationSettings
      .mockResolvedValueOnce({ theme: { ...DEFAULT_THEME, text_size: 17 } })
      .mockResolvedValueOnce({ theme: { ...DEFAULT_THEME, text_size: 17, sidebar: 'labels' } })
    await Promise.all([theme.update({ text_size: 17 }), theme.setNavMode('labels')])
    expect(api.updateApplicationSettings).toHaveBeenNthCalledWith(1, { theme: { text_size: 17 } })
    expect(api.updateApplicationSettings).toHaveBeenNthCalledWith(2, { theme: { sidebar: 'labels' } })
    expect(theme.theme).toMatchObject({ text_size: 17, sidebar: 'labels' })
    expect(theme.saving).toBe(false)
  })

  it('saves appearance globally and drops any legacy project accent in the patch', async () => {
    const theme = useThemeStore()
    theme.hydrate({ ...DEFAULT_THEME, accent: '#ff0000' })
    api.applicationSettings.mockResolvedValue({
      theme: { ...DEFAULT_THEME, mode: 'light' },
    })
    const legacyPatch = { mode: 'light' as const, accent: '#00ff00', node_tint: 0,
      custom_tokens: { '--vxs-node-tint': '100%' } }
    await theme.update(legacyPatch)
    expect(api.updateApplicationSettings).toHaveBeenCalledExactlyOnceWith({ theme: { mode: 'light' } })
    expect(api.updateSettings).not.toHaveBeenCalled()
    expect(theme.theme).toMatchObject({ mode: 'light', accent: '#ff0000' })
  })

  it('saves only the accent to the project and keeps the shared appearance', async () => {
    const theme = useThemeStore()
    theme.hydrate({ ...DEFAULT_THEME, mode: 'light' })
    api.updateSettings.mockResolvedValue({
      theme: { ...DEFAULT_THEME, mode: 'dark', accent: '#00ff00' },
    })
    await theme.updateAccent('#00ff00')
    expect(api.updateSettings).toHaveBeenCalledExactlyOnceWith({ theme: { accent: '#00ff00' } })
    expect(api.updateApplicationSettings).not.toHaveBeenCalled()
    expect(theme.theme).toMatchObject({ mode: 'light', accent: '#00ff00' })
  })

  it('keeps a remote change that lands during a failed optimistic save', async () => {
    const theme = useThemeStore()
    theme.hydrate({ ...DEFAULT_THEME, accent: '#ff0000' })
    let fail!: (error: Error) => void
    api.updateApplicationSettings.mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject }))
    const pending = theme.setNavMode('labels')
    api.applicationSettings.mockResolvedValue({ theme: { ...DEFAULT_THEME, mode: 'light', accent: '#badbad' } })
    await useApplicationSettingsStore().refresh()
    expect(theme.theme).toMatchObject({ mode: 'light', sidebar: 'labels', accent: '#ff0000' })
    fail(new Error('cannot save'))
    await expect(pending).rejects.toThrow('cannot save')
    expect(theme.theme).toMatchObject({ mode: 'light', sidebar: 'icons', accent: '#ff0000' })
  })

  it.each(['application', 'project'] as const)('rolls back an unsuccessful %s save', async (scope) => {
    const theme = useThemeStore()
    theme.hydrate(DEFAULT_THEME)
    api.updateApplicationSettings.mockRejectedValue(new Error('cannot save'))
    api.updateSettings.mockRejectedValue(new Error('cannot save'))
    const saving = scope === 'application' ? theme.update({ mode: 'light' }) : theme.updateAccent('#ff0000')
    await expect(saving).rejects.toThrow('cannot save')
    expect(theme.theme).toEqual(DEFAULT_THEME)
    expect(theme.saving).toBe(false)
  })
})
