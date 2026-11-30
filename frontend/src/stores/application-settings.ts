import { defineStore } from 'pinia'
import { shallowRef } from 'vue'

import { api } from '@/api/client'
import type { AppConfig, ApplicationSettings, ApplicationSettingsUpdate } from '@/api/types'

/** §5.2: a renderer-local replica of the user settings, not a writable project snapshot. */
export const useApplicationSettingsStore = defineStore('application-settings', () => {
  const snapshot = shallowRef<ApplicationSettings | null>(null)
  let generation = 0
  let pending: Promise<void> | null = null

  function refresh(): Promise<void> {
    ++generation
    if (pending) return pending
    pending = Promise.resolve().then(async () => {
      try {
        let read: number
        do {
          read = generation
          try {
            const next = await api.applicationSettings()
            if (read === generation) snapshot.value = next
          } catch (cause) {
            if (read === generation) throw cause
          }
        } while (read !== generation)
      } finally {
        pending = null
      }
    })
    return pending
  }

  async function update(patch: ApplicationSettingsUpdate): Promise<void> {
    await api.updateApplicationSettings(patch)
    // A delayed PUT response is not the latest state (and can contain project fields).
    await refresh()
  }

  return { snapshot, refresh, update }
})

/** Keep the resident's own project settings even when another tab performed the write. */
export function withApplicationSettings(config: AppConfig, settings: ApplicationSettings): AppConfig {
  return {
    ...config,
    language: settings.language,
    respond_language: settings.respond_language,
    node_cache_enabled: settings.node_cache_enabled,
    orchestrator_models: settings.orchestrator_models,
    updates: settings.updates,
    explorer: { ...config.explorer, show_data_dir: settings.show_data_dir },
    theme: { ...settings.theme, accent: config.theme?.accent },
  }
}
