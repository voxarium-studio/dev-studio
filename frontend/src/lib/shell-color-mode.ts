
/**
 * §7: the application-only desktop shell has no project store. Like the startup locale,
 * confirmed global appearance can be projected through same-origin storage.
 * This is a rendering cache, not the config; the project accent never enters it.
 */
import type { ThemeConfig } from '@/api/types'
import { fontStylesheet } from '@/lib/appearance'
import { LOCALE_STORAGE_KEY, setLocale, type Locale } from '@/i18n'

type Mode = ThemeConfig['mode']
export const SHELL_COLOR_MODE_KEY = 'voxarium_studio.appearance.mode'
const SHELL_TYPE_KEY = 'voxarium_studio.appearance.type'
type ShellAppearance = Pick<ThemeConfig, 'mode' | 'mono_font' | 'text_size'>

export function cacheShellColorMode(mode: Mode): void {
  try {
    localStorage.setItem(SHELL_COLOR_MODE_KEY, mode)
  } catch {
    // Theme still applies in the project renderer without a startup cache.
  }
}

export function cacheShellAppearance({ mode, mono_font, text_size }: ShellAppearance): void {
  cacheShellColorMode(mode)
  try { localStorage.setItem(SHELL_TYPE_KEY, JSON.stringify({ mono_font, text_size })) } catch { /* optional cache */ }
}

export function connectShellColorMode(root: HTMLElement): () => void {
  const previous = root.dataset.theme
  const osDark = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)') : null
  let latest: Partial<ShellAppearance> = {}
  let storageChanges = 0
  let localeChanged = false
  let disconnected = false
  const sync = (): void => {
    root.dataset.theme = latest.mode === 'light' || (latest.mode === 'system' && osDark?.matches === false)
      ? 'light' : 'dark'
    const mono = latest.mono_font
    if (mono === 'cascadia' || mono === 'jetbrains' || mono === 'fira' || mono === 'system') {
      root.dataset.mono = mono
      const href = fontStylesheet(mono)
      if (href && !document.head.querySelector(`link[data-vxs-font="${mono}"]`)) {
        const link = document.createElement('link')
        link.rel = 'stylesheet'
        link.href = href
        link.dataset.vxsFont = mono
        document.head.appendChild(link)
      }
    }
    if (typeof latest.text_size === 'number') root.style.setProperty('--vxs-text-size', `${latest.text_size}px`)
    else root.style.removeProperty('--vxs-text-size')
  }
  const syncCache = (): void => {
    try {
      const mode = localStorage.getItem(SHELL_COLOR_MODE_KEY)
      const type = JSON.parse(localStorage.getItem(SHELL_TYPE_KEY) ?? '{}') as Partial<ShellAppearance>
      latest = { ...type, mode: mode === 'dark' || mode === 'light' || mode === 'system' ? mode : undefined }
    } catch { /* optional cache */ }
    sync()
  }
  const onStorage = (event: StorageEvent): void => {
    if (event.key === SHELL_COLOR_MODE_KEY || event.key === SHELL_TYPE_KEY || event.key === null) {
      ++storageChanges
      syncCache()
    }
    if (event.key === LOCALE_STORAGE_KEY || event.key === null) {
      localeChanged = true
      let cached = event.newValue
      try { cached = localStorage.getItem(LOCALE_STORAGE_KEY) } catch { /* use the event */ }
      void setLocale(cached === 'ru' ? 'ru' : 'en', false).catch(() => {})
    }
  }
  syncCache()
  window.addEventListener('storage', onStorage)
  osDark?.addEventListener?.('change', sync)
  // The shell may open with zero project views (§5.3.4). Read only application
  // preferences and never start a project store/socket to populate its chrome.
  void Promise.resolve().then(async () => {
    const response = await fetch('/api/settings/application', { cache: 'no-store' })
    if (!response.ok || disconnected) return
    const { theme, language } = await response.json() as { theme: ShellAppearance; language: Locale | null }
    if (disconnected) return
    if (!storageChanges && theme) { latest = theme; sync() }
    if (!localeChanged && (language === 'en' || language === 'ru')) await setLocale(language, false)
  }).catch(() => { /* Offline chrome keeps its startup cache. */ })
  return () => {
    disconnected = true
    window.removeEventListener('storage', onStorage)
    osDark?.removeEventListener?.('change', sync)
    if (previous === undefined) delete root.dataset.theme
    else root.dataset.theme = previous
    delete root.dataset.mono
    root.style.removeProperty('--vxs-text-size')
  }
}
