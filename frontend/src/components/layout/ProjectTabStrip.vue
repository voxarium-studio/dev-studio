<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ArrowUpRight, Plus, X } from 'lucide-vue-next'
import { t } from '@/i18n'
import { createDesktopTabGestures, type DesktopShellState } from '@/desktop/tabs'
import type { DesktopTabDragRect } from '@/desktop'

const props = defineProps<{ state: DesktopShellState | null; pending: readonly string[] }>()
const emit = defineEmits<{ activate: [tabId: string]; open: [] }>()
const strip = ref<HTMLElement | null>(null), tablist = ref<HTMLElement | null>(null)
const openButton = ref<HTMLButtonElement | null>(null)
const failed = ref(false), commanding = ref(false)
const bridge = window.voxariumTabs
const gestures = createDesktopTabGestures({ bridge, state: () => props.state,
  activate: tabId => emit('activate', tabId), error: () => { failed.value = true } })
const openingRoots = computed(() => props.pending.filter(root => !props.state?.tabs.some(tab => tab.project.root === root || tab.tabId === root)))
const pendingTab = (tabId: string, root: string) => props.pending.includes(tabId) || props.pending.includes(root)
let captured: { id: number; node: HTMLButtonElement } | null = null
let observer: ResizeObserver | undefined, disposed = false, geometryQueued = false
let viewportWidth = 0
const observed = new WeakSet<Element>()

function releaseCapture() {
  const pointer = captured
  captured = null // Normal release's lostpointercapture is not a cancellation.
  if (pointer?.node.hasPointerCapture(pointer.id)) pointer.node.releasePointerCapture(pointer.id)
}
function cancel() { releaseCapture(); return gestures.cancel() }
function pointerdown(event: PointerEvent, tabId: string) {
  const tab = props.state?.tabs.find(item => item.tabId === tabId)
  if (event.button !== 0 || !event.isPrimary || event.pointerType !== 'mouse' || captured || commanding.value
    || !tab || pendingTab(tabId, tab.project.root) || tab.state !== 'ready' || !bridge) return
  const node = event.currentTarget as HTMLButtonElement
  // Focus stays in shell until native terminal/disarm; activating here changes
  // the lease revision and steals native focus into project contents (§5.3.4).
  event.preventDefault(); node.focus()
  try {
    node.setPointerCapture(event.pointerId)
    captured = { id: event.pointerId, node }
    failed.value = false
    if (!gestures.begin(tabId, { x: event.clientX, y: event.clientY })) releaseCapture()
  } catch { failed.value = true; void cancel() }
}
function pointermove(event: PointerEvent) {
  if (captured?.id === event.pointerId) gestures.move({ x: event.clientX, y: event.clientY })
}
function pointerup(event: PointerEvent) {
  if (captured?.id !== event.pointerId) return
  gestures.release({ x: event.clientX, y: event.clientY })
  releaseCapture() // No finish/detach IPC. Only main's native hook can accept release.
}
function pointercancel(event: PointerEvent) { if (captured?.id === event.pointerId) void cancel() }
function click(event: MouseEvent, tabId: string) {
  if (event.detail === 0) releaseCapture()
  void gestures.click(tabId, event.detail !== 0)
}
function escape(event: KeyboardEvent) {
  if (event.key === 'Escape') { void cancel() }
}
async function command(tabId: string, action: 'detach' | 'close' | number = 'detach') {
  if (!bridge || commanding.value) return
  commanding.value = true; failed.value = false
  try {
    if (!await cancel() || disposed) return
    const state = props.state, tab = state?.tabs.find(item => item.tabId === tabId)
    if (!state || !tab || (action === 'close' ? tab.state === 'closing' : tab.state !== 'ready') || tab.ownerWindowId !== state.window.windowId || pendingTab(tabId, tab.project.root)) return
    const request = { windowId: state.window.windowId, windowRevision: state.window.revision, tabId, tabRevision: tab.revision }
    if (action === 'close') {
      if (!bridge.closeTab || !(await bridge.closeTab(request)).closed) {
        if (!disposed) failed.value = true
      }
    } else if (action === 'detach') await bridge.detachTab(request)
    else await bridge.reorderTab({ ...request, index: action })
  } catch { if (!disposed) failed.value = true }
  finally { if (!disposed) commanding.value = false }
}
function navigate(event: KeyboardEvent) {
  const buttons = Array.from(tablist.value?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? [])
  const index = buttons.indexOf(event.target as HTMLButtonElement)
  if (index < 0) return
  const tabId = buttons[index]?.dataset.tabId
  if (event.ctrlKey && event.shiftKey && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
    event.preventDefault()
    const next = Math.max(0, Math.min(buttons.length - 1, index + (event.key === 'ArrowLeft' ? -1 : 1)))
    if (tabId && next !== index) void command(tabId, next)
    return
  }
  if ((event.shiftKey && event.key === 'F10') || event.key === 'ContextMenu') {
    event.preventDefault(); focusDetach(tabId); return
  }
  if (event.ctrlKey || event.altKey || event.shiftKey || captured) return
  let next: number
  switch (event.key) {
    case 'ArrowRight': next = (index + 1) % buttons.length; break
    case 'ArrowLeft': next = (index + buttons.length - 1) % buttons.length; break
    case 'Home': next = 0; break
    case 'End': next = buttons.length - 1; break
    default: return
  }
  event.preventDefault()
  buttons[next]?.focus()
  const id = buttons[next]?.dataset.tabId
  if (id) {
    if (gestures.armed) void cancel().then(disarmed => { if (disarmed && !disposed) emit('activate', id) })
    else emit('activate', id)
  }
}
function open() {
  if (gestures.armed) void cancel().then(disarmed => { if (disarmed && !disposed) emit('open') })
  else emit('open')
}
function focusDetach(tabId?: string) {
  const item = Array.from(strip.value?.querySelectorAll<HTMLButtonElement>('[data-detach-tab-id]') ?? [])
    .find(node => node.dataset.detachTabId === tabId)
  item?.focus()
}
function reportGeometry() {
  const state = props.state, viewport = tablist.value?.getBoundingClientRect()
  if (!bridge || !state || !viewport || disposed) return
  // Clipping is essential for horizontally scrolled tabs. Only role=tab buttons
  // are target zones: close/detach/open/status controls never become native drop zones.
  const tabs: DesktopTabDragRect[] = []
  for (const node of tablist.value?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? []) {
    if (observer && !observed.has(node)) { observer.observe(node); observed.add(node) }
    const rect = node.getBoundingClientRect(), x = Math.max(rect.left, viewport.left), y = Math.max(rect.top, viewport.top)
    const width = Math.min(rect.right, viewport.right) - x, height = Math.min(rect.bottom, viewport.bottom) - y
    if (node.dataset.tabId && width > 0 && height > 0) tabs.push({ tabId: node.dataset.tabId, x, y, width, height })
  }
  const openRect = openButton.value?.getBoundingClientRect()
  const stripRect = strip.value?.getBoundingClientRect()
  const append = openRect && stripRect && openRect.width > 0 && openRect.right < stripRect.right
    ? { appendStart: openRect.right, appendEnd: stripRect.right } : {}
  void bridge.setDragGeometry({ windowId: state.window.windowId, windowRevision: state.window.revision, tabs, ...append })
    .catch(() => { /* Stale geometry is rejected by main; next state/resize resends. */ })
}
function scheduleGeometry() {
  if (geometryQueued || disposed) return
  geometryQueued = true
  void nextTick(() => { geometryQueued = false; reportGeometry() })
}
function revealTab(preserveFocus = false) {
  const viewport = tablist.value
  if (viewport && viewport.scrollWidth > viewport.clientWidth) {
    const focus = document.activeElement
    const target = preserveFocus && focus && viewport.contains(focus)
      ? focus
      : viewport.querySelector('.project-tab-strip__item.is-active')
    target?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }
}
watch(() => props.state?.window.activeTabId, () => revealTab(), { flush: 'post' })
watch(() => props.state, () => { if (gestures.sync()) releaseCapture(); scheduleGeometry() }, { deep: true, flush: 'post' })
watch(() => props.pending, () => {
  const tabId = captured?.node.dataset.tabId, tab = props.state?.tabs.find(item => item.tabId === tabId)
  if (tab && pendingTab(tab.tabId, tab.project.root)) void cancel()
  scheduleGeometry()
}, { deep: true, flush: 'post' })
onMounted(() => {
  if (typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(() => {
      const width = tablist.value?.clientWidth ?? 0
      if (width < viewportWidth) revealTab(true)
      viewportWidth = width
      scheduleGeometry()
    })
    if (strip.value) observer.observe(strip.value)
    if (tablist.value) observer.observe(tablist.value)
  }
  window.addEventListener('resize', scheduleGeometry)
  window.visualViewport?.addEventListener('resize', scheduleGeometry)
  document.addEventListener('scroll', scheduleGeometry, true)
  document.addEventListener('keydown', escape)
  revealTab()
  scheduleGeometry()
})
onBeforeUnmount(() => {
  disposed = true; releaseCapture(); gestures.dispose(); observer?.disconnect()
  window.removeEventListener('resize', scheduleGeometry)
  window.visualViewport?.removeEventListener('resize', scheduleGeometry)
  document.removeEventListener('scroll', scheduleGeometry, true)
  document.removeEventListener('keydown', escape)
})
const label = (root: string) => root.split(/[\\/]/).filter(Boolean).at(-1) || root
</script>

<template>
  <nav ref="strip" class="project-tab-strip" :aria-label="t('desktop.tabs.label')" @dragstart.prevent>
    <div ref="tablist" class="project-tab-strip__tabs" role="tablist" :aria-label="t('desktop.tabs.label')" @keydown="navigate">
      <div v-for="tab in props.state?.tabs ?? []" :key="tab.tabId" class="project-tab-strip__item" role="presentation"
        :class="{ 'is-active': tab.tabId === props.state?.window.activeTabId }">
        <button type="button" role="tab" :data-tab-id="tab.tabId" :aria-selected="tab.tabId === props.state?.window.activeTabId"
          :tabindex="tab.tabId === props.state?.window.activeTabId || !props.state?.window.activeTabId ? 0 : -1"
          :aria-busy="pendingTab(tab.tabId, tab.project.root) || tab.state === 'loading'"
          aria-keyshortcuts="Control+Shift+ArrowLeft Control+Shift+ArrowRight Shift+F10"
          :aria-description="`${tab.project.root}. ${t('desktop.tabs.reorderHint')}`"
          :data-vxs-tooltip="tab.state === 'ready' ? tab.project.root : `${tab.project.root} — ${t(`desktop.tabs.${tab.state}`)}`"
          class="vxs-tab project-tab-strip__tab" :class="{ 'is-crashed': tab.state === 'crashed' }"
          @pointerdown="pointerdown($event, tab.tabId)" @pointermove="pointermove" @pointerup="pointerup"
          @pointercancel="pointercancel" @lostpointercapture="pointercancel"
          @contextmenu.prevent="focusDetach(tab.tabId)" @click="click($event, tab.tabId)">
          <span class="project-tab-strip__name">{{ label(tab.project.root) }}</span>
          <!-- §5.3: shell receives summaries from main, never a project store/socket. -->
          <span class="project-tab-strip__counts">
            <span class="project-tab-strip__count" role="img" data-task-status="in_progress"
              :aria-label="t('project.taskCounts.inProgress', { count: tab.task_counts?.in_progress ?? '—' })"
              :data-vxs-tooltip="t('project.taskCounts.inProgress', { count: tab.task_counts?.in_progress ?? '—' })">
              {{ tab.task_counts?.in_progress ?? '—' }}<i class="project-tab-strip__dot" aria-hidden="true"
                :style="{ background: tab.task_counts?.in_progress ? 'var(--vxs-status-running)' : 'var(--vxs-status-todo)' }" />
            </span>
            <span class="project-tab-strip__count" role="img" data-task-status="needs_review"
              :aria-label="t('project.taskCounts.needsReview', { count: tab.task_counts?.needs_review ?? '—' })"
              :data-vxs-tooltip="t('project.taskCounts.needsReview', { count: tab.task_counts?.needs_review ?? '—' })">
              {{ tab.task_counts?.needs_review ?? '—' }}<i class="project-tab-strip__dot" aria-hidden="true"
                :style="{ background: tab.task_counts?.needs_review ? 'var(--vxs-status-review)' : 'var(--vxs-status-todo)' }" />
            </span>
          </span>
          <span v-if="pendingTab(tab.tabId, tab.project.root) || tab.state !== 'ready'" class="project-tab-strip__status">{{ t(`desktop.tabs.${pendingTab(tab.tabId, tab.project.root) ? 'pending' : tab.state}`) }}</span>
        </button>
        <!-- An inline command, never a popup painted below a WebContentsView. -->
        <button type="button" class="vxs-icon-btn vxs-icon-btn--compact project-tab-strip__detach" :data-detach-tab-id="tab.tabId"
          :disabled="!bridge || commanding || tab.state !== 'ready' || pendingTab(tab.tabId, tab.project.root)"
          :aria-label="`${t('desktop.tabs.detach')}: ${label(tab.project.root)}`" :data-vxs-tooltip="t('desktop.tabs.detach')"
          @click="command(tab.tabId)"><ArrowUpRight :size="16" aria-hidden="true" /></button>
        <button type="button" class="vxs-icon-btn vxs-icon-btn--compact project-tab-strip__close" :data-close-tab-id="tab.tabId"
          :disabled="!bridge?.closeTab || commanding || tab.state === 'closing' || pendingTab(tab.tabId, tab.project.root)"
          :aria-label="`${t('desktop.tabs.close')}: ${label(tab.project.root)}`" :data-vxs-tooltip="t('desktop.tabs.close')"
          @click="command(tab.tabId, 'close')"><X :size="16" aria-hidden="true" /></button>
      </div>
      <span v-for="root in openingRoots" :key="root" role="status" aria-busy="true" class="project-tab-strip__tab" :data-vxs-tooltip="root">
        <span class="project-tab-strip__name">{{ label(root) }}</span>
        <span class="project-tab-strip__status">{{ t('desktop.tabs.pending') }}</span>
      </span>
    </div>
    <span v-if="failed" role="alert" class="project-tab-strip__error" :data-vxs-tooltip="t('desktop.tabs.error')">{{ t('desktop.tabs.error') }}</span>
    <button ref="openButton" type="button" class="vxs-icon-btn vxs-icon-btn--compact project-tab-strip__open" :aria-label="t('desktop.tabs.open')" :data-vxs-tooltip="t('desktop.tabs.open')" aria-haspopup="dialog" @click="open"><Plus :size="20" aria-hidden="true" /></button>
  </nav>
</template>

<style scoped>
.project-tab-strip {
  --tab-shoulder: var(--md-sys-shape-corner-small);
  display: flex;
  align-items: center;
  height: 100%;
  flex: 1;
  min-width: 0;
  padding-inline-end: var(--vxs-space-6);
  -webkit-app-region: drag;
}
.project-tab-strip__tabs {
  display: flex;
  align-self: stretch;
  min-width: 0;
  /* The viewport begins at the page seam. A full shoulder fits in its
     leading padding and overflow clips all shoulders here when scrolled. */
  padding: var(--vxs-space-1) var(--tab-shoulder) 0;
  overflow-x: auto;
  scrollbar-width: none;
  scroll-padding-inline: var(--tab-shoulder);
  -webkit-app-region: no-drag;
}
.project-tab-strip__item {
  position: relative;
  display: flex;
  align-items: center;
  flex: none;
  padding-inline-end: var(--vxs-space-1);
  border-radius: var(--md-sys-shape-corner-medium) var(--md-sys-shape-corner-medium) 0 0;
}
.project-tab-strip__item.is-active { z-index: 1; background-color: var(--md-sys-color-surface); }
/* The first selected tab starts at the workspace seam, without a left shoulder. */
.project-tab-strip__tabs:has(> .project-tab-strip__item:first-child.is-active) { padding-inline-start: 0; }
.project-tab-strip__item:first-child.is-active::before { display: none; }

/* The two outside corners meet the project surface at the native view boundary (§5.3.4). */
.project-tab-strip__item.is-active::before,
.project-tab-strip__item.is-active::after {
  content: '';
  position: absolute;
  bottom: 0;
  width: var(--tab-shoulder);
  height: var(--tab-shoulder);
  background-color: inherit;
  mask-image: radial-gradient(circle at var(--corner-x) top, transparent calc(var(--tab-shoulder) - .5px), black calc(var(--tab-shoulder) + .5px));
  pointer-events: none;
}
.project-tab-strip__item.is-active::before { right: 100%; --corner-x: left; }
.project-tab-strip__item.is-active::after { left: 100%; --corner-x: right; }
.project-tab-strip__item:not(.is-active) + .project-tab-strip__item:not(.is-active)::before {
  content: '';
  position: absolute;
  inset-inline-start: 0;
  width: 1px;
  height: var(--vxs-space-4);
  background-color: var(--vxs-border);
  pointer-events: none;
}
.project-tab-strip button { -webkit-app-region: no-drag; outline-offset: -3px; min-block-size: 0; min-inline-size: 0; }
.project-tab-strip__tab {
  display: flex;
  align-items: center;
  gap: var(--vxs-space-2);
  height: 100%;
  padding-inline: var(--vxs-space-3) var(--vxs-space-2);
  border-radius: inherit;
  background-color: transparent;
  color: var(--vxs-text-secondary);
  font: var(--md-sys-typescale-label-large-weight) var(--md-sys-typescale-label-large-size) /
    var(--md-sys-typescale-label-large-line-height) var(--md-sys-typescale-label-large-font);
  letter-spacing: var(--md-sys-typescale-label-large-tracking);
  user-select: none;
  /* Touch scrolls the strip natively; only the mouse arms a tab move (§5.3.4). */
  touch-action: pan-x;
}
.project-tab-strip__tab[aria-selected='true'] { color: var(--vxs-text-primary); }
.project-tab-strip__tab.is-crashed { color: var(--vxs-control-error); }
.project-tab-strip__name { max-inline-size: 16ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.project-tab-strip__status, .project-tab-strip__error, .project-tab-strip__counts { font-size: var(--vxs-text-small); white-space: nowrap; }
.project-tab-strip__counts { display: inline-flex; align-items: center; gap: var(--vxs-space-2); color: var(--vxs-text-muted); font-variant-numeric: tabular-nums; }
.project-tab-strip__count { display: inline-flex; align-items: center; gap: var(--vxs-space-1); }
.project-tab-strip__dot { width: 6px; height: 6px; flex: none; border-radius: var(--vxs-radius-pill); }
.project-tab-strip__tabs > [role='status'] { flex: none; align-self: center; }
.project-tab-strip__error { max-width: 220px; overflow: hidden; text-overflow: ellipsis; color: var(--vxs-control-error); }
@media (width < 600px) {
  .project-tab-strip { padding-inline-end: var(--vxs-space-4); }
  .project-tab-strip__name { max-inline-size: 8ch; }
}
</style>
