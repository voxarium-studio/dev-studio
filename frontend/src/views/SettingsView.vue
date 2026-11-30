<script setup lang="ts">
/** Application preferences, stored in the user config (spec §5.1, §7). */
import {
  AlertTriangle,
  ArrowUpCircle,
  CheckCircle2,
  Loader2,
  RefreshCw,
} from 'lucide-vue-next'
import { computed, ref, watch } from 'vue'

import type { ThemeConfig } from '@/api/types'
import ApiBackendsSettings from '@/components/settings/ApiBackendsSettings.vue'
import OrchestratorSettings from '@/components/settings/OrchestratorSettings.vue'
import StartupSettings from '@/components/settings/StartupSettings.vue'
import RemoteServersSettings from '@/components/settings/RemoteServersSettings.vue'
import RemoteAiAccessSettings from '@/components/settings/RemoteAiAccessSettings.vue'
import SettingsPage from '@/components/settings/SettingsPage.vue'
import SegmentedControl from '@/components/ui/SegmentedControl.vue'
import { LOCALES, locale, t, type Locale, type MessageKey } from '@/i18n'
import I18nT from '@/i18n/I18nT.vue'
import {
  MODES,
  MONO_FONTS,
  STATUS_PALETTES,
  TEXT_SIZE,
  exportApplicationTheme,
  parseImportedApplicationTheme,
} from '@/lib/appearance'
import { formatTime, statusColor, statusLabel } from '@/lib/status'
import { useApplicationSettingsStore } from '@/stores/application-settings'
import { useSessionStore } from '@/stores/session'
import { useThemeStore } from '@/stores/theme'
import { useUpdatesStore } from '@/stores/updates'

const session = useSessionStore()
const application = useApplicationSettingsStore()
const theme = useThemeStore()
const updates = useUpdatesStore()

const saveError = ref<string | null>(null)
const savingOther = ref(false)

const config = computed(() => session.project?.config ?? null)

const SECTIONS: readonly { id: string; titleKey: MessageKey }[] = [
  { id: 'settings-startup', titleKey: 'settings.startup.title' },
  { id: 'settings-language', titleKey: 'settings.language.title' },
  { id: 'settings-appearance', titleKey: 'settings.appearance.title' },
  { id: 'settings-explorer', titleKey: 'settings.explorer.title' },
  { id: 'settings-api-backends', titleKey: 'settings.apiBackends.title' },
  { id: 'settings-orchestrator', titleKey: 'settings.orchestrator.title' },
  { id: 'settings-execution', titleKey: 'settings.execution.title' },
  { id: 'settings-remote-servers', titleKey: 'settings.remoteServers.title' },
  { id: 'settings-remote-ai', titleKey: 'aiAccess.title' },
  { id: 'settings-updates', titleKey: 'settings.updates.title' },
]

const languageError = ref<string | null>(null)

/** Persist the interface language for every project on this machine (§6.4). */
async function chooseLocale(next: Locale) {
  languageError.value = null
  try {
    await application.update({ language: next })
  } catch (cause) {
    languageError.value = cause instanceof Error ? cause.message : String(cause)
  }
}

/** Free-form response preference is independent from the interface locale (§6.4). */
const savedRespondLanguage = computed(() => config.value?.respond_language ?? 'English')
const respondLanguage = ref(savedRespondLanguage.value)
const respondLanguageError = ref<string | null>(null)
const savingRespondLanguage = ref(false)
const respondLanguageDirty = computed(() => respondLanguage.value.trim() !== savedRespondLanguage.value)
watch(savedRespondLanguage, (value, previous) => {
  if (respondLanguage.value.trim() === previous) respondLanguage.value = value
})

async function saveRespondLanguage() {
  const value = respondLanguage.value.trim()
  if (!value || !respondLanguageDirty.value || savingRespondLanguage.value) return
  savingRespondLanguage.value = true
  respondLanguageError.value = null
  try {
    await application.update({ respond_language: value })
    respondLanguage.value = savedRespondLanguage.value
  } catch (cause) {
    respondLanguageError.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    savingRespondLanguage.value = false
  }
}

async function setTheme(patch: Parameters<typeof theme.update>[0]) {
  saveError.value = null
  try {
    await theme.update(patch)
  } catch (cause) {
    saveError.value = cause instanceof Error ? cause.message : String(cause)
  }
}

/**
 * What `tokens.css` sets `--vxs-text-size` to when the user has not picked one, so the
 * slider can show the inherited value. Restated here rather than read off the DOM because
 * the slider has to know it even while the page is showing somebody else's override.
 */
const BASE_TEXT_SIZE = 14
const effectiveTextSize = computed(() => theme.theme.text_size ?? BASE_TEXT_SIZE)

/** The board's seven columns, as the row of dots beside the status-palette knob. */
const STATUS_PREVIEW = ['todo', 'pending', 'in_progress', 'needs_review', 'done', 'blocked', 'cancelled']

/**
 * Studio updates (§12.1). The rail carries the button; this is where the setting behind
 * it lives, and where the answer is when there is nothing to offer — a rail that shows
 * nothing cannot tell "up to date" from "never checked".
 */
const UPDATE_INTERVALS = computed(() => [
  { value: 15, label: t('settings.updates.every15Minutes') },
  { value: 60, label: t('settings.updates.hourly') },
  { value: 180, label: t('settings.updates.every3Hours') },
  { value: 720, label: t('settings.updates.twiceADay') },
  { value: 1440, label: t('settings.updates.daily') },
])

const updatesSummary = computed(() => {
  const info = updates.status
  if (!info) return t('settings.updates.reading')
  if (!info.supported) return info.reason ?? t('settings.updates.cannotUpdate')
  if (info.available) return t('settings.updates.available', { version: info.latest ?? '' })
  if (updates.desktop) return t(info.error ? 'updates.dialog.stopped' : !info.checked_at ? 'updates.desktop.unchecked' : 'updates.desktop.upToDate')
  if (info.current) {
    return t('settings.updates.onLatest', {
      current: info.current,
      upstream: info.upstream ?? t('settings.updates.thisBranch'),
    })
  }
  return t('settings.updates.noRelease')
})

/** What follows the build's name on its line: when it was last checked, and a dirty tree. */
const buildNotes = computed(() => {
  const notes: string[] = []
  const info = updates.status
  if (info?.checked_at) notes.push(t('settings.updates.checked', { time: formatTime(info.checked_at) }))
  if (info?.dirty) notes.push(t('settings.updates.dirty'))
  return notes
})

async function setUpdates(patch: { enabled?: boolean; check_interval_minutes?: number }) {
  savingOther.value = true
  saveError.value = null
  try {
    await application.update({ updates: patch })
    // The poller was restarted on the backend; re-read so "checked" and the interval on
    // screen are the ones now in force.
    await updates.load()
  } catch (cause) {
    saveError.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    savingOther.value = false
  }
}

const fileInput = ref<HTMLInputElement | null>(null)

/** Export application appearance without the current project’s accent (§7). */
function downloadTheme() {
  const blob = new Blob([exportApplicationTheme(theme.theme)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = 'voxarium-studio-theme.json'
  anchor.click()
  URL.revokeObjectURL(url)
}

/** Read a theme file back; whatever it holds is checked field by field before it is applied. */
async function importTheme(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  saveError.value = null
  try {
    await theme.update(parseImportedApplicationTheme(await file.text()))
  } catch (cause) {
    saveError.value = cause instanceof Error ? cause.message : String(cause)
  }
}

async function setShowDataDir(value: boolean) {
  savingOther.value = true
  saveError.value = null
  try {
    await application.update({ show_data_dir: value })
  } catch (cause) {
    saveError.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    savingOther.value = false
  }
}

async function setNodeCache(value: boolean) {
  savingOther.value = true
  saveError.value = null
  try {
    await application.update({ node_cache_enabled: value })
  } catch (cause) {
    saveError.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    savingOther.value = false
  }
}

</script>

<template>
  <SettingsPage
    title-key="settings.title"
    :subtitle="t('settings.scopeHint')"
    :sections="SECTIONS"
    :available="!!config"
    :message="saveError"
  >
    <template v-if="config">
          <section id="settings-startup" class="vxs-enter scroll-mt-4"><StartupSettings /></section>

          <section id="settings-language" class="vxs-enter scroll-mt-4">
            <h2 class="mb-2 vxs-type-title">{{ t('settings.language.title') }}</h2>

            <div class="vxs-card space-y-4 rounded-lg border border-card bg-surface p-4 shadow-card">
              <div class="settings-row">
                <span class="settings-row-label text-muted">{{ t('settings.language.label') }}</span>
                <div class="w-full min-w-0 flex-1 space-y-1.5">
                  <SegmentedControl
                    :model-value="locale"
                    :options="LOCALES"
                    :aria-label="t('settings.language.title')"
                    @update:model-value="chooseLocale"
                  />
                  <p class="text-small text-faint">
                    <I18nT keypath="settings.language.hint">
                      <template #file><code class="font-mono">config.yaml</code></template>
                    </I18nT>
                  </p>
                  <p v-if="languageError" class="text-small text-warning">{{ languageError }}</p>
                </div>
              </div>
              <form class="settings-row" @submit.prevent="saveRespondLanguage">
                <label for="respond-language" class="settings-row-label text-muted">
                  {{ t('settings.language.respondLabel') }}
                </label>
                <div class="w-full min-w-0 flex-1 space-y-1.5">
                  <div class="flex flex-wrap items-center gap-2">
                    <input
                      id="respond-language"
                      v-model="respondLanguage"
                      type="text"
                      required
                      :disabled="savingRespondLanguage"
                      aria-describedby="respond-language-hint"
                      class="vxs-field vxs-compact w-64 min-w-0 max-w-full"
                    />
                    <button
                      type="submit"
                      class="vxs-btn vxs-btn--filled"
                      :disabled="savingRespondLanguage || !respondLanguage.trim() || !respondLanguageDirty"
                    >
                      {{ t(savingRespondLanguage ? 'common.saving' : 'common.save') }}
                    </button>
                  </div>
                  <p id="respond-language-hint" class="text-small text-faint">
                    {{ t('settings.language.respondHint') }}
                  </p>
                  <p v-if="respondLanguageError" role="alert" class="text-small text-warning">
                    {{ respondLanguageError }}
                  </p>
                </div>
              </form>
            </div>
          </section>

          <section id="settings-appearance" class="vxs-enter scroll-mt-4">
            <h2 class="mb-2 vxs-type-title">{{ t('settings.appearance.title') }}</h2>

            <div class="vxs-card space-y-4 rounded-lg border border-card bg-surface p-4 shadow-card">
              <div class="settings-row">
                <span class="settings-row-label text-muted">{{ t('settings.appearance.mode') }}</span>
                <SegmentedControl
                  :model-value="theme.theme.mode"
                  :options="MODES"
                  :aria-label="t('settings.appearance.mode')"
                  @update:model-value="setTheme({ mode: $event })"
                />
              </div>

              <div class="settings-row">
                <span class="settings-row-label text-muted">{{ t('settings.appearance.textSize') }}</span>
                <div class="w-full min-w-0 flex-1 space-y-1.5">
                  <div class="flex items-center gap-3">
                    <input
                      type="range"
                      :min="TEXT_SIZE.min"
                      :max="TEXT_SIZE.max"
                      :value="effectiveTextSize"
                      class="vxs-slider w-56 min-w-0" :aria-label="t('settings.appearance.textSize')"
                      @change="setTheme({ text_size: Number(($event.target as HTMLInputElement).value) })"
                    />
                    <span class="tabular-nums">
                      {{ t('settings.appearance.pixels', { size: effectiveTextSize }) }}
                    </span>
                  </div>
                  <p class="text-small text-faint">
                    <template v-if="theme.theme.text_size === null">
                      {{ t('settings.appearance.textSizeInherited') }}
                    </template>
                    <template v-else>
                      {{ t('settings.appearance.textSizePicked') }}
                      <button
                        type="button"
                        class="vxs-btn vxs-btn--text vxs-compact"
                        @click="setTheme({ text_size: null })"
                      >
                        {{ t('settings.appearance.useDefaultSize') }}
                      </button>
                    </template>
                  </p>
                </div>
              </div>

              <div class="settings-row">
                <span class="settings-row-label text-muted">{{ t('settings.appearance.fonts') }}</span>
                <div class="flex min-w-0 max-w-full flex-wrap gap-3">
                  <label class="flex min-w-0 max-w-full flex-col gap-1">
                    <span class="text-small text-faint">{{ t('settings.appearance.fontCode') }}</span>
                    <select
                      :value="theme.theme.mono_font"
                      class="vxs-field vxs-compact min-w-0"
                      @change="
                        setTheme({
                          mono_font: ($event.target as HTMLSelectElement).value as ThemeConfig['mono_font'],
                        })
                      "
                    >
                      <option v-for="face in MONO_FONTS" :key="face.value" :value="face.value">
                        {{ face.label }}
                      </option>
                    </select>
                  </label>
                </div>
              </div>

              <div class="settings-row">
                <span class="settings-row-label text-muted">{{ t('settings.appearance.statusColours') }}</span>
                <div class="w-full min-w-0 flex-1 space-y-1.5">
                  <div class="flex flex-wrap items-center gap-3">
                    <SegmentedControl
                      :model-value="theme.theme.status_palette"
                      :options="STATUS_PALETTES"
                      :aria-label="t('settings.appearance.statusColours')"
                      @update:model-value="setTheme({ status_palette: $event })"
                    />
                    <span class="flex items-center gap-1.5">
                      <span
                        v-for="status in STATUS_PREVIEW"
                        :key="status"
                        class="block size-2.5 rounded-full"
                        :style="{ background: statusColor(status) }"
                        :data-vxs-tooltip="statusLabel(status)"
                      />
                    </span>
                  </div>
                  <p class="text-small text-faint">{{ t('settings.appearance.statusColoursHint') }}</p>
                </div>
              </div>

              <div class="settings-row">
                <span class="settings-row-label text-muted">{{ t('settings.appearance.themeFile') }}</span>
                <div class="flex w-full min-w-0 flex-1 flex-wrap gap-2">
                  <button
                    type="button"
                    class="vxs-btn vxs-btn--outlined vxs-compact"
                    @click="downloadTheme"
                  >
                    {{ t('settings.appearance.exportTheme') }}
                  </button>
                  <button
                    type="button"
                    class="vxs-btn vxs-btn--outlined vxs-compact"
                    @click="fileInput?.click()"
                  >
                    {{ t('settings.appearance.importTheme') }}
                  </button>
                  <input
                    ref="fileInput"
                    type="file"
                    accept="application/json,.json"
                    class="hidden"
                    @change="importTheme"
                  />
                </div>
              </div>
            </div>
          </section>

          <section id="settings-explorer" class="vxs-enter scroll-mt-4">
            <h2 class="mb-2 vxs-type-title">{{ t('settings.explorer.title') }}</h2>
            <label class="vxs-choice vxs-card flex cursor-pointer items-center gap-2 rounded-lg border border-card bg-surface p-4 shadow-card">
              <input
                type="checkbox"
                :checked="config.explorer.show_data_dir"
                :disabled="savingOther"
                class="vxs-check"
                @change="setShowDataDir(($event.target as HTMLInputElement).checked)"
              />
              <span>
                <I18nT keypath="settings.explorer.showDataDir">
                  <template #dir><code class="font-mono">.voxarium_studio/</code></template>
                </I18nT>
                <span class="block text-small text-faint">
                  {{ t('settings.explorer.showDataDirHint') }}
                </span>
              </span>
            </label>
          </section>

          <section id="settings-api-backends" class="vxs-enter scroll-mt-4"><ApiBackendsSettings /></section>

          <section id="settings-orchestrator" class="vxs-enter scroll-mt-4"><OrchestratorSettings /></section>

          <section id="settings-execution" class="vxs-enter scroll-mt-4">
            <h2 class="mb-2 vxs-type-title">{{ t('settings.execution.title') }}</h2>
            <div class="vxs-card space-y-3 rounded-lg border border-card bg-surface p-4 shadow-card">
              <label class="vxs-choice flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  :checked="config.node_cache_enabled"
                  :disabled="savingOther"
                  class="vxs-check"
                  @change="setNodeCache(($event.target as HTMLInputElement).checked)"
                />
                <span>
                  {{ t('settings.execution.reuseCache') }}
                  <span class="block text-small text-faint">
                    {{ t('settings.execution.reuseCacheHint') }}
                  </span>
                </span>
              </label>

            </div>
          </section>

          <section id="settings-remote-servers" class="vxs-enter scroll-mt-4">
            <RemoteServersSettings />
          </section>

          <section id="settings-remote-ai" class="vxs-enter scroll-mt-4 space-y-3">
            <h2 class="vxs-type-title">{{ t('aiAccess.title') }}</h2>
            <RouterLink :to="{ name: 'remote-ai' }" class="text-accent underline">
              {{ t('aiAccess.openWorkspace') }}
            </RouterLink>
            <RemoteAiAccessSettings />
          </section>

          <section id="settings-updates" class="vxs-enter scroll-mt-4">
            <h2 class="mb-2 vxs-type-title">{{ t('settings.updates.title') }}</h2>
            <div class="vxs-card space-y-3 rounded-lg border border-card bg-surface p-4 shadow-card">
              <div class="flex items-start gap-2">
                <Loader2 v-if="updates.running" class="mt-0.5 size-4 shrink-0 animate-spin text-accent" />
                <ArrowUpCircle
                  v-else-if="updates.available"
                  class="mt-0.5 size-4 shrink-0 text-accent"
                />
                <AlertTriangle
                  v-else-if="updates.status && !updates.status.supported"
                  class="mt-0.5 size-4 shrink-0 text-faint"
                />
                <CheckCircle2 v-else class="mt-0.5 size-4 shrink-0 text-success" />
                <div class="min-w-0 flex-1">
                  <p>{{ updatesSummary }}</p>
                  <p class="text-small text-faint">
                    <I18nT keypath="settings.updates.thisBuild">
                      <template #version>
                        <span class="font-mono">{{ session.project?.version?.display }}</span>
                      </template>
                    </I18nT>
                    <!-- The separator is literal text in the loop, not part of the message: a
                         block holding nothing but an interpolation loses the whitespace around it,
                         which ran the notes into the version. -->
                    <template v-for="note in buildNotes" :key="note"> · {{ note }}</template>
                  </p>
                  <p v-if="updates.status?.error" class="text-small text-warning">
                    {{ updates.status.error }}
                  </p>
                </div>
              </div>

              <div v-if="updates.status?.supported" class="flex flex-wrap gap-2">
                <button
                  v-if="updates.available || updates.running"
                  class="vxs-btn vxs-btn--filled flex items-center gap-2"
                  @click="updates.running ? (updates.dialogOpen = true) : updates.startFromButton()"
                >
                  <ArrowUpCircle class="size-4" />
                  {{ updates.running ? t('settings.updates.updating') : updates.label }}
                </button>
                <button
                  class="vxs-btn vxs-btn--outlined vxs-compact flex items-center gap-2"
                  :disabled="updates.busy || updates.running"
                  @click="updates.check()"
                >
                  <RefreshCw class="size-4" :class="{ 'animate-spin': updates.busy }" />
                  {{ t('settings.updates.checkNow') }}
                </button>
              </div>

              <label v-if="!updates.desktop" class="vxs-choice flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  :checked="config.updates.enabled"
                  :disabled="savingOther"
                  class="vxs-check"
                  @change="setUpdates({ enabled: ($event.target as HTMLInputElement).checked })"
                />
                <span>
                  {{ t('settings.updates.automatic') }}
                  <span class="block text-small text-faint">
                    {{ t('settings.updates.automaticHint') }}
                  </span>
                </span>
              </label>

              <label v-if="!updates.desktop" class="block">
                <span class="mb-1 block text-muted">{{ t('settings.updates.howOften') }}</span>
                <select
                  class="vxs-field vxs-compact"
                  :value="config.updates.check_interval_minutes"
                  :disabled="savingOther || !config.updates.enabled"
                  @change="
                    setUpdates({
                      check_interval_minutes: Number(($event.target as HTMLSelectElement).value),
                    })
                  "
                >
                  <option v-for="option in UPDATE_INTERVALS" :key="option.value" :value="option.value">
                    {{ option.label }}
                  </option>
                </select>
              </label>

              <p class="text-small text-faint">
                <span v-if="updates.desktop">{{ t('updates.desktop.schedule') }}</span>
                <I18nT v-else keypath="settings.updates.howItWorks">
                  <template #command><code class="font-mono">git pull</code></template>
                </I18nT>
              </p>
            </div>
          </section>
    </template>
  </SettingsPage>
</template>

<style scoped>
.settings-row {
  display: flex;
  flex-direction: column;
  align-items: start;
  gap: var(--vxs-space-2);
}

@container settings-form (inline-size >= 34rem) {
  .settings-row {
    flex-direction: row;
    gap: var(--vxs-space-3);
  }

  .settings-row-label {
    inline-size: 7rem;
    flex-shrink: 0;
    padding-block-start: var(--vxs-space-1);
  }
}
</style>
