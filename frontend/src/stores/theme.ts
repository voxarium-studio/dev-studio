/**
 * Applies the persisted theme (spec §7) to the document.
 *
 * Appearance lives in the user config; only the accent travels in the managed project's
 * `.voxarium_studio/config.yaml` (§5.1, §7). The API returns the combined theme.
 * Applying one is only ever a matter of setting attributes and a few
 * custom properties on `<html>`; nothing is rebuilt and no classes are regenerated,
 * because every utility resolves through `var(--vxs-*)` at runtime.
 *
 * The store writes the project's accent seed and optional text size; the other
 * choices select built-in CSS token sets. A missing monospace face is fetched on
 * demand; the interface face is always Allo, bundled.
 */

import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'

import { api } from '@/api/client'
import type { ThemeConfig } from '@/api/types'
import { DEFAULT_THEME, fontStylesheet, resolveSidebar } from '@/lib/appearance'
import { cacheShellAppearance } from '@/lib/shell-color-mode'
import { useApplicationSettingsStore } from './application-settings'

/** Pick only supported fields from old cached/HTTP data and imported patches. */
function applicationFields(source: Partial<ThemeConfig> = {}) {
  const { mode, text_size, mono_font, sidebar, status_palette } = source
  return {
    ...(mode !== undefined && { mode }),
    ...(text_size !== undefined && { text_size }),
    ...(mono_font !== undefined && { mono_font }),
    ...(sidebar !== undefined && { sidebar: resolveSidebar(sidebar) }),
    ...(status_palette !== undefined && { status_palette }),
  }
}

export const useThemeStore = defineStore('theme', () => {
  const application = useApplicationSettingsStore()
  const theme = ref<ThemeConfig>({ ...DEFAULT_THEME })
  let confirmed: ThemeConfig = { ...DEFAULT_THEME }
  let optimistic: Partial<ThemeConfig> | undefined
  const saving = ref(false)
  let saveTail: Promise<void> | undefined

  /** Tracks the OS preference so `mode: "system"` keeps following it after load. */
  let mediaQuery: MediaQueryList | null = null
  const systemDark = ref(false)

  /**
   * Dark or light *right now*, with `system` already resolved — and reactive, which is
   * what makes it publishable. Anything that has to re-render on a theme change reads
   * this: the Explorer's syntax highlighting picks its Shiki theme from it, and it must
   * reflow without a reload. The alternative for a consumer is reading
   * `<html data-theme>`, which holds the same answer and never tells anyone it changed.
   */
  const resolvedMode = computed<'dark' | 'light'>(() =>
    theme.value.mode === 'system' ? (systemDark.value ? 'dark' : 'light') : theme.value.mode,
  )

  const navMode = computed(() => theme.value.sidebar)

  /**
   * Fetch a Google Fonts face the first time the user asks for it. Idempotent: the link
   * is keyed by the choice, and a face `index.html` or the OS already provides has no
   * stylesheet to fetch.
   */
  function ensureFontLoaded(choice: string): void {
    const href = fontStylesheet(choice)
    if (!href || document.head.querySelector(`link[data-vxs-font="${choice}"]`)) return
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = href
    link.dataset.vxsFont = choice
    document.head.appendChild(link)
  }

  function apply(next: ThemeConfig): void {
    theme.value = next
    const root = document.documentElement

    root.dataset.theme = resolvedMode.value
    root.dataset.sidebar = next.sidebar
    root.dataset.mono = next.mono_font
    root.dataset.statusPalette = next.status_palette

    root.style.setProperty('--vxs-accent-seed', next.accent)
    // Null means "follow the density knob", and following is what an absent property does.
    if (next.text_size) root.style.setProperty('--vxs-text-size', `${next.text_size}px`)
    else root.style.removeProperty('--vxs-text-size')

    ensureFontLoaded(next.mono_font)

  }

  function render(): void { apply({ ...confirmed, ...optimistic }) }

  watch(() => application.snapshot?.theme, next => {
    if (!next) return
    confirmed = { ...confirmed, ...applicationFields(next) }
    render()
    cacheShellAppearance(confirmed)
  }, { flush: 'sync' })

  function watchSystemPreference(): void {
    if (mediaQuery) return
    mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
    systemDark.value = mediaQuery.matches
    mediaQuery.addEventListener('change', (event) => {
      systemDark.value = event.matches
      // `resolvedMode` has already followed; this is what re-stamps the DOM attribute.
      if (theme.value.mode === 'system') apply(theme.value)
    })
  }

  /** Apply the config that came back with `GET /api/project`. */
  function hydrate(next: ThemeConfig | undefined | null): void {
    watchSystemPreference()
    const fields = applicationFields(application.snapshot?.theme ?? next ?? {})
    confirmed = { ...DEFAULT_THEME, ...fields, accent: next?.accent ?? DEFAULT_THEME.accent }
    render()
  }

  async function saveTheme(patch: Partial<ThemeConfig>, save: () => Promise<void>): Promise<void> {
    optimistic = patch
    render()
    try {
      await save()
    } finally {
      // A live update may have arrived while saving. Do not roll it back.
      optimistic = undefined
      render()
    }
  }

  /** Snapshots cover the whole theme: keep rail clicks and Settings saves from racing. */
  async function persist(patch: Partial<ThemeConfig>, save: () => Promise<void>): Promise<void> {
    saving.value = true
    const request = saveTail ? saveTail.then(() => saveTheme(patch, save)) : saveTheme(patch, save)
    const tail = request.catch(() => {})
    saveTail = tail
    try {
      await request
    } finally {
      if (saveTail === tail) {
        saveTail = undefined
        saving.value = false
      }
    }
  }

  /** Appearance settings belong to the user, independently of the open project (§7). */
  async function update(patch: Partial<Omit<ThemeConfig, 'accent'>>): Promise<void> {
    const fields = applicationFields(patch)
    if (Object.keys(fields).length) await persist(fields, () => application.update({ theme: fields }))
  }

  /** The rail toggle is application chrome, not part of the project (§7). */
  function setNavMode(sidebar: ThemeConfig['sidebar']): Promise<void> {
    return update({ sidebar })
  }

  /** The one theme field that identifies the current project (§7). */
  async function updateAccent(accent: string): Promise<void> {
    await persist({ accent }, async () => {
      const config = await api.updateSettings({ theme: { accent } })
      confirmed = { ...confirmed, accent: config.theme.accent }
    })
  }

  return { theme, saving, resolvedMode, navMode, hydrate, update, setNavMode, updateAccent }
})
