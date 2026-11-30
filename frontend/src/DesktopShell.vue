<script setup lang="ts">
/** Application-only shell. No project runtime is imported here (dev spec §5.3.4). */
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { createDesktopShellController, type DesktopShellController } from '@/desktop/tabs'
import DesktopTitleBar from '@/components/layout/DesktopTitleBar.vue'
import ProjectTabStrip from '@/components/layout/ProjectTabStrip.vue'
import { t } from '@/i18n'
import I18nT from '@/i18n/I18nT.vue'
import { connectShellColorMode } from '@/lib/shell-color-mode'
import { connectDesktopPageSeam, desktopZoomFactor, watchDesktopViewport } from '@/lib/desktop-page-seam'

const props = defineProps<{ controller?: DesktopShellController }>()
const controller = props.controller ?? createDesktopShellController()
const { state, pending, error, menuOpen, recent, listing, selected, picker, busy } = controller
const displayed = ref(false)
const openingMenu = ref(false)
const panel = ref<HTMLElement | null>(null)
const draft = ref('')
const showHidden = ref(false)
let returnFocus: HTMLElement | null = null
let menuGeneration = 0
const entries = computed(() => (listing.value?.entries ?? []).filter(entry => showHidden.value || !entry.hidden))
const canOpen = computed(() => !!selected.value?.exists && !!selected.value.is_dir && !busy.value)
const creates = computed(() => canOpen.value && !selected.value?.is_project)
const activeTab = computed(() => state.value?.tabs.find(tab => tab.tabId === state.value?.window.activeTabId))
const zoom = ref(desktopZoomFactor())
const pageStarts = reactive(new Map<string, number>())
const railInset = computed(() => activeTab.value ? (pageStarts.get(activeTab.value.tabId) ?? 0) / zoom.value : undefined)
let seam: ReturnType<typeof connectDesktopPageSeam> | undefined
let stopViewport: (() => void) | undefined
watch(() => activeTab.value?.tabId, tabId => { if (tabId) seam?.request(tabId) })
watch(state, value => {
  for (const id of pageStarts.keys()) {
    if (!value?.window.tabIds.includes(id)) pageStarts.delete(id)
  }
})
watch(selected, value => { draft.value = value?.path ?? '' })
watch(menuOpen, open => {
  if (!open && displayed.value) displayed.value = false
})

async function showMenu() {
  if (displayed.value || openingMenu.value) return
  openingMenu.value = true
  const generation = ++menuGeneration
  const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
  try {
    // Wait for main to hide the native project view before rendering above its area (§5.3.4).
    await controller.setMenuOpen(true)
  } catch (cause) {
    if (generation === menuGeneration) error.value = cause instanceof Error ? cause.message : String(cause)
    return
  } finally {
    openingMenu.value = false
  }
  if (generation !== menuGeneration || !menuOpen.value) return
  returnFocus = opener
  displayed.value = true
  await nextTick()
  panel.value?.querySelector<HTMLElement>('button:not(:disabled)')?.focus()
  void controller.refreshRecent()
}
async function closeMenu() {
  ++menuGeneration
  await controller.setMenuOpen(false)
  // Keep the dialog visible if a stale revision/native failure rejected close.
  if (!menuOpen.value) {
    displayed.value = false
    await nextTick()
    if (returnFocus?.isConnected) returnFocus.focus()
    else document.querySelector<HTMLElement>('.project-tab-strip__open')?.focus()
  }
}
async function confirm() {
  if (!canOpen.value || !selected.value) return
  await controller.openProject(selected.value.path, !selected.value.is_project)
  if (!error.value) await closeMenu()
}
async function openRecent(root: string) {
  // Recent metadata may be stale. Never infer permission to create from a row click.
  await controller.inspect(root)
  if (selected.value?.path && selected.value.exists && selected.value.is_dir && selected.value.is_project) {
    await controller.openProject(selected.value.path, false)
    if (!error.value) await closeMenu()
  }
}
function keydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && (displayed.value || menuOpen.value)) { event.preventDefault(); void closeMenu(); return }
  if (event.key !== 'Tab' || !displayed.value) return
  const nodes = Array.from(panel.value?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), summary') ?? [])
    .filter(node => !node.closest('details:not([open])') || node.matches('summary'))
  const first = nodes[0], last = nodes.at(-1)
  if (!panel.value?.contains(document.activeElement)) { event.preventDefault(); (event.shiftKey ? last : first)?.focus() }
  else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
}
let disconnectAppearance: (() => void) | undefined
onMounted(() => {
  disconnectAppearance = connectShellColorMode(document.documentElement)
  seam = connectDesktopPageSeam((tabId, inset) => {
    if (state.value?.window.tabIds.includes(tabId)) pageStarts.set(tabId, inset)
  })
  if (activeTab.value) seam.request(activeTab.value.tabId)
  stopViewport = watchDesktopViewport(() => { zoom.value = desktopZoomFactor() })
  document.addEventListener('keydown', keydown)
  void controller.start()
})
onBeforeUnmount(() => {
  disconnectAppearance?.()
  seam?.close()
  stopViewport?.()
  ++menuGeneration
  document.removeEventListener('keydown', keydown)
  controller.dispose()
})
</script>

<template>
  <div class="desktop-shell" :style="{ '--desktop-shell-zoom': zoom }">
    <DesktopTitleBar class="desktop-shell__titlebar" :rail-inset="railInset" :inert="displayed ? true : undefined">
      <ProjectTabStrip :state="state" :pending="pending" @activate="controller.activate" @open="showMenu" />
    </DesktopTitleBar>
    <main class="desktop-shell__body" :class="{ 'has-project': activeTab }" :inert="displayed ? true : undefined">
      <p v-if="error" role="alert" class="text-danger">{{ t('desktop.tabs.error') }}: {{ error }}</p>
      <button v-if="error && !state" type="button" class="vxs-btn vxs-btn--outlined" @click="controller.start()">{{ t('common.retry') }}</button>
      <p v-if="activeTab?.state === 'crashed'" role="alert" class="text-danger">{{ t('desktop.tabs.crashed') }}: {{ activeTab.project.root }}</p>
      <p v-if="pending.length" role="status">{{ t('desktop.tabs.pending') }}</p>
      <template v-if="!state?.tabs.length">
        <p class="vxs-type-title">{{ t('desktop.tabs.empty') }}</p>
        <button type="button" class="vxs-btn vxs-btn--filled vxs-btn--shape-press" aria-haspopup="dialog" :aria-disabled="openingMenu || undefined" @click="showMenu">{{ t('desktop.tabs.open') }}</button>
      </template>
    </main>
    <div v-if="displayed" class="desktop-shell__backdrop" @pointerdown.self="closeMenu">
      <section ref="panel" role="dialog" aria-modal="true" :aria-label="t('project.open.title')" class="desktop-shell__menu vxs-dialog" :aria-busy="busy">
        <header class="flex items-center justify-between border-b border-line px-4 py-3">
          <h1 class="vxs-type-headline">{{ t('project.open.title') }}</h1>
          <button type="button" class="vxs-btn vxs-btn--text" @click="closeMenu">{{ t('common.cancel') }}</button>
        </header>
        <div class="space-y-3 p-4">
          <p v-if="error" role="alert" class="text-danger">{{ error }}</p>
          <button type="button" class="vxs-btn vxs-btn--tonal" :disabled="busy || !picker?.available" @click="controller.pick()">{{ t('project.open.browseComputer') }}</button>
          <p v-if="picker && !picker.available" class="text-small text-muted">{{ t('project.open.pickerUnavailable', { reason: picker.reason }) }}</p>
          <h2 class="vxs-type-title">{{ t('project.open.recent') }}</h2>
          <ul class="max-h-40 overflow-y-auto">
            <li v-for="project in recent" :key="project.root" class="flex items-center gap-2">
              <button type="button" class="vxs-list-action min-w-0 flex-1 truncate text-left" :disabled="busy" :data-vxs-tooltip="project.root" :aria-description="project.root" @click="openRecent(project.root)">{{ project.name }} <span v-if="!project.exists" class="text-muted">({{ t('project.open.missing') }})</span></button>
              <button type="button" class="vxs-btn vxs-btn--text text-small" :disabled="busy" :aria-label="`${t('project.open.forget')}: ${project.name}`" @click="controller.forgetRecent(project.root)">{{ t('project.open.forget') }}</button>
            </li>
          </ul>
          <details @toggle="(event) => { if ((event.target as HTMLDetailsElement).open && !listing) controller.browse('') }">
            <summary class="vxs-disclosure">{{ t('project.open.browse') }}</summary>
            <label class="my-2 flex min-h-8 items-center gap-2 text-small"><input v-model="showHidden" type="checkbox" class="vxs-check" />{{ t('project.open.showHidden') }}</label>
            <div class="rounded border border-line">
              <div class="flex items-center gap-2 border-b border-line p-2">
                <button type="button" :disabled="busy || !listing || listing.parent === null" @click="controller.browse(listing?.parent ?? '')" class="vxs-btn vxs-btn--text">{{ t('project.open.up') }}</button>
                <span class="truncate font-mono text-small" :data-vxs-tooltip="listing?.path">{{ listing?.path || listing?.name }}</span>
              </div>
              <ul class="max-h-40 overflow-y-auto">
                <li v-for="entry in entries" :key="entry.path"><button type="button" class="vxs-list-action w-full text-left" :disabled="busy" @click="controller.browse(entry.path)">{{ entry.name }} <span v-if="entry.is_project" class="text-small text-accent">{{ t('project.open.projectTag') }}</span></button></li>
                <li v-if="listing && !entries.length" class="p-2 text-muted">{{ t('project.open.noSubfolders') }}</li>
              </ul>
              <p v-if="listing?.truncated" class="p-2 text-small text-muted">{{ t('project.open.truncated') }}</p>
            </div>
          </details>
          <form class="flex items-end gap-2" @submit.prevent="controller.inspect(draft.trim())">
            <label class="min-w-0 flex-1"><span class="mb-1 block text-small text-muted">{{ t('project.open.folder') }}</span><input v-model="draft" spellcheck="false" class="vxs-field w-full font-mono" :disabled="busy" /></label>
            <button type="submit" class="vxs-btn vxs-btn--outlined" :disabled="busy || !draft.trim()">{{ t('project.open.browse') }}</button>
          </form>
          <p v-if="selected && (!selected.exists || !selected.is_dir)" role="status" class="text-warning">{{ t('project.open.notAFolder', { path: selected.path }) }}</p>
          <p v-else-if="creates" class="text-warning"><I18nT keypath="project.open.willInitialise" :params="{ name: selected?.name ?? '' }"><template #dir><code>.voxarium_studio/</code></template></I18nT></p>
          <p v-else-if="selected?.is_project" class="text-muted">{{ t('project.open.opensExisting', { name: selected.name }) }}</p>
        </div>
        <footer class="flex justify-end border-t border-line px-4 py-3"><button type="button" class="vxs-btn vxs-btn--filled" :disabled="!canOpen || draft.trim() !== selected?.path" @click="confirm">{{ creates ? t('project.open.createAndOpen') : t('common.open') }}</button></footer>
      </section>
    </div>
  </div>
</template>

<style scoped>
.desktop-shell { height: 100%; display: flex; flex-direction: column; color: var(--vxs-text-primary); }
.desktop-shell {
  /* Native project views start at a fixed DIP inset (§5.3.4). Keep this row
     at the same physical boundary even when the shell's CSS viewport zooms. */
  --desktop-shell-header: calc(var(--vxs-titlebar-height) / var(--desktop-shell-zoom, 1));
}
.desktop-shell__titlebar { isolation: isolate; }
.desktop-shell__titlebar::before {
  content: '';
  position: absolute;
  inset: 0 0 0 var(--desktop-rail-inset, 0px);
  z-index: -1;
  background: var(--md-sys-color-surface-container-high) var(--vxs-shell-gradient) fixed;
  pointer-events: none;
}
.desktop-shell__body.has-project { background-color: var(--md-sys-color-surface); }
.desktop-shell__body { flex: 1; min-height: 0; overflow: auto; overflow-wrap: anywhere; padding: var(--vxs-space-6); display: flex; flex-direction: column; align-items: center; gap: var(--vxs-space-4); color: var(--vxs-text-muted); }
.desktop-shell__backdrop { position: fixed; inset: var(--desktop-shell-header) 0 0; z-index: 50; background: var(--vxs-modal-scrim); padding: var(--vxs-space-3); overflow: auto; -webkit-app-region: no-drag; }
.desktop-shell__menu { width: min(600px, 100%); margin: 0 auto; }

/* §5.3.4, §7: the rail and workspace both continue below this title bar in
   the native project view. The inactive strip takes the header's tonal fill. */
[data-theme='light'] .desktop-shell__titlebar { background: var(--vxs-rail-fill); }
[data-theme='light'] .desktop-shell__titlebar::before { background: var(--vxs-header-fill); }
[data-theme='light'] .desktop-shell__body { background-color: var(--md-sys-color-surface); }

/* The two light surface tones alone are too close to signal selection.
   Keep the indicator at the top so the tab still joins the workspace below. */
[data-theme='light'] .desktop-shell__titlebar :deep(.project-tab-strip__item.is-active) {
  box-shadow: inset 0 2px var(--vxs-control-primary);
}
</style>
