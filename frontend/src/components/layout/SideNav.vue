<script setup lang="ts">
/**
 * Adaptive navigation (§6.1). Built-in sections come first; anything a
 * plugin registered is appended below a divider, so it is always obvious which parts of
 * the app are core and which arrived with a plugin.
 *
 * The sidebar control switches between the expanded rail and the icon rail (§7).
 * Below 600 CSS px the destinations live in a modal drawer, always with labels.
 */
import {
  ArrowUpCircle,
  Blocks,
  Brain,
  ChartLine,
  FileText,
  FolderTree,
  FolderCog,
  GitBranch,
  GraduationCap,
  Info,
  Loader2,
  Menu,
  MessageCircle,
  Clapperboard,
  PanelLeftClose,
  PanelLeftOpen,
  Plug,
  ScrollText,
  Search,
  Settings,
  SquareKanban,
  Users,
  Waypoints,
  Workflow,
  X,
  Zap,
  type LucideIcon,
} from 'lucide-vue-next'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch, type CSSProperties } from 'vue'
import { useRoute } from 'vue-router'

import AboutDialog from '@/components/project/AboutDialog.vue'
import ChangelogDialog from '@/components/project/ChangelogDialog.vue'
import UpdateDialog from '@/components/project/UpdateDialog.vue'
import { t, type MessageKey } from '@/i18n'
import { pluginNavItems } from '@/plugin-runtime/loader'
import { useSearchStore } from '@/stores/search'
import { useTaskComposerStore } from '@/stores/task-composer'
import { useThemeStore } from '@/stores/theme'
import { useUpdatesStore } from '@/stores/updates'

interface NavItem {
  to: string
  /**
   * The section's name as a message key, resolved while rendering: the rail outlives every
   * page, so a name read once when it mounted would stay in the language it mounted in.
   */
  labelKey: MessageKey
  icon: LucideIcon
  /**
   * The section's own icon colour, one of the `--vxs-nav-*` tokens (`tokens.css`): the rail's
   * colour lives on its icons, and the rows themselves stay grey.
   */
  tint: string
}

const theme = useThemeStore()
const updates = useUpdatesStore()
const search = useSearchStore()
const taskComposer = useTaskComposerStore()
const showingChangelog = ref(false)
const showingAbout = ref(false)
// The rail is where the build already is, so it is where "there is a newer one" belongs.
onMounted(() => void updates.load())
// And where the search field lives — shown only once a plugin has something to answer it
// with (§6.1, §9.7); the store follows `plugin.changed` from here on.
onMounted(() => void search.load())

const sidebar = computed(() => theme.navMode)
const sidebarExpanded = computed(() => sidebar.value === 'labels')
const sidebarAction = computed(() => t(sidebarExpanded.value ? 'nav.collapseSidebar' : 'nav.expandSidebar'))

async function toggleSidebar(): Promise<void> {
  try {
    await theme.setNavMode(sidebarExpanded.value ? 'icons' : 'labels')
  } catch (error) {
    // The store restores the previous mode on failure; leave the button focused and usable.
    console.error('Could not save the sidebar mode', error)
  }
}

const route = useRoute()
const navigation = ref<HTMLElement | null>(null)
const opener = ref<HTMLButtonElement | null>(null)
const panel = ref<HTMLElement | null>(null)
const destinationsId = useId()
const drawerId = useId()
const drawerTitleId = useId()
const drawerOpen = ref(false)
// Keep this threshold aligned with AppShell's compact workspace layout (§6.1).
const compactQuery = typeof window.matchMedia === 'function' ? window.matchMedia('(width < 600px)') : null
const compact = ref(compactQuery?.matches ?? false)

function nativeDrawer(): HTMLDialogElement | null {
  return panel.value instanceof HTMLDialogElement ? panel.value : null
}

const shellDialogOpen = computed(() =>
  search.open || taskComposer.isOpen || showingChangelog.value || showingAbout.value || updates.dialogOpen,
)

function openDrawer(): void {
  const dialog = nativeDrawer()
  if (!dialog || dialog.open || shellDialogOpen.value ||
      document.querySelector('[aria-modal="true"]:not([inert] *)')) return
  dialog.showModal()
  drawerOpen.value = true
  // The native autofocus target is Close. Also reveal the current section, which can be
  // below the fold when there are many destinations or the browser is zoomed in.
  dialog.querySelector<HTMLElement>('.nav-link-active')?.scrollIntoView?.({ block: 'nearest' })
}

let pressedBackdrop = false

function closeDrawer(restoreFocus = true): void {
  const dialog = nativeDrawer()
  if (!dialog?.open) return
  dialog.close()
  drawerOpen.value = false
  pressedBackdrop = false
  if (restoreFocus) opener.value?.focus({ preventScroll: true })
}

function onDrawerClosed(): void {
  if (!nativeDrawer()?.open) drawerOpen.value = false
}

function onDrawerEscape(event: KeyboardEvent): void {
  // The browser handles Escape with `cancel`; don't let the page handle this Escape too.
  if (drawerOpen.value) event.stopPropagation()
}

function onBackdrop(event: PointerEvent): boolean {
  const dialog = nativeDrawer()
  if (!dialog || event.target !== dialog) return false
  const box = dialog.getBoundingClientRect()
  return event.clientX < box.left || event.clientX >= box.right ||
    event.clientY < box.top || event.clientY >= box.bottom
}

function pressBackdrop(event: PointerEvent): void {
  pressedBackdrop = drawerOpen.value && event.button === 0 && onBackdrop(event)
}

function releaseBackdrop(event: PointerEvent): void {
  if (pressedBackdrop && onBackdrop(event)) closeDrawer()
  pressedBackdrop = false
}

function selectDestination(event: MouseEvent): void {
  // Modified link clicks still get the browser's normal link behavior.
  if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey && event.button === 0) closeDrawer()
}

function launchFromNav(action: () => void): void {
  // Close synchronously: ModalDialog records the focused opener in setup, and a hidden
  // drawer control cannot be that opener. Desktop has no drawer, so its origin is unchanged.
  closeDrawer()
  action()
}

function openUpdate(): void {
  launchFromNav(() => {
    if (updates.running) updates.dialogOpen = true
    else void updates.startFromButton()
  })
}

function focusNavigation(): void {
  if (compact.value) opener.value?.focus({ preventScroll: true })
  else {
    const target = panel.value?.querySelector<HTMLElement>('.nav-link-active') ??
      panel.value?.querySelector<HTMLElement>('a[href]')
    target?.focus()
  }
}

function onCompactChange(event: MediaQueryListEvent): void {
  const hadFocus = navigation.value?.contains(document.activeElement)
  closeDrawer(false)
  compact.value = event.matches
  if (hadFocus) void nextTick(() => {
    if (document.activeElement === document.body) focusNavigation()
  })
}

let returnToNavigation = false
watch(shellDialogOpen, (isOpen) => {
  if (!isOpen) return
  // The global Ctrl+K shortcut, update and task flows can open independently of the rail.
  closeDrawer()
  returnToNavigation = navigation.value?.contains(document.activeElement) ?? false
}, { flush: 'sync' })
watch(shellDialogOpen, (isOpen) => {
  if (isOpen || !returnToNavigation) return
  returnToNavigation = false
  // If the dialog's opener disappeared across a resize, focus the replacement only after
  // the dialog has had its chance to restore focus.
  void nextTick(() => {
    if (!shellDialogOpen.value && document.activeElement === document.body) focusNavigation()
  })
}, { flush: 'post' })
watch(() => route.fullPath, () => closeDrawer(), { flush: 'sync' })

onMounted(() => compactQuery?.addEventListener('change', onCompactChange))
onBeforeUnmount(() => {
  compactQuery?.removeEventListener('change', onCompactChange)
  closeDrawer(false)
})

const builtinItems: NavItem[] = [
  // Explorer and Documents sit together at the top: both are the project's files — the
  // tree of everything, then the team's own writing (§6.1). The work sections follow.
  { to: '/explorer', labelKey: 'nav.section.explorer', icon: FolderTree, tint: 'var(--vxs-nav-explorer)' },
  { to: '/documents', labelKey: 'nav.section.documents', icon: FileText, tint: 'var(--vxs-nav-documents)' },
  // The whole corpus as a graph, on a page of its own: the same documents, read by their links
  // rather than by their folders. It is a peer navigation row with the Documents tint (§6.1).
  { to: '/documents/graph', labelKey: 'nav.section.documentsGraph', icon: Waypoints, tint: 'var(--vxs-nav-documents)' },
  { to: '/chats', labelKey: 'nav.section.chats', icon: MessageCircle, tint: 'var(--vxs-nav-teams)' },
  { to: '/pipelines', labelKey: 'nav.section.pipelines', icon: Workflow, tint: 'var(--vxs-nav-automations)' },
  { to: '/automations', labelKey: 'nav.section.automations', icon: Zap, tint: 'var(--vxs-nav-automations)' },
  { to: '/tasks', labelKey: 'nav.section.tasks', icon: SquareKanban, tint: 'var(--vxs-nav-tasks)' },
  { to: '/producer', labelKey: 'producerPage.title', icon: Clapperboard, tint: 'var(--vxs-nav-tasks)' },
  { to: '/teams', labelKey: 'nav.section.teams', icon: Users, tint: 'var(--vxs-nav-teams)' },
  // Under Teams because it is about the team's work: what it has cost, over time and by
  // member, archived tasks included (§10.4).
  { to: '/statistics', labelKey: 'nav.section.statistics', icon: ChartLine, tint: 'var(--vxs-nav-statistics)' },
  // The project-shaped configuration pages sit together, after the sections that are about
  // the work itself: what the project is under, what its agents know, what they can reach.
  { to: '/vcs', labelKey: 'nav.section.vcs', icon: GitBranch, tint: 'var(--vxs-nav-vcs)' },
  // What every agent is told the project has learned (§10.12) — before Skills, which are given
  // member by member.
  { to: '/memory', labelKey: 'nav.section.memory', icon: Brain, tint: 'var(--vxs-nav-memory)' },
  // Above MCP Servers: both are what an agent is equipped with, and a skill is given member by
  // member where a server is handed to every session (§10.10).
  { to: '/skills', labelKey: 'nav.section.skills', icon: GraduationCap, tint: 'var(--vxs-nav-skills)' },
  { to: '/mcp', labelKey: 'nav.section.mcp', icon: Plug, tint: 'var(--vxs-nav-mcp)' },
  { to: '/plugins', labelKey: 'nav.section.plugins', icon: Blocks, tint: 'var(--vxs-nav-plugins)' },
  { to: '/project-settings', labelKey: 'nav.section.projectSettings', icon: FolderCog, tint: 'var(--vxs-text-muted)' },
]

/**
 * The current section's mark, as one piece that travels (§7, the motion section): the row it
 * belongs to is measured the way `SegmentedControl` measures its checked option, and where it
 * sits is published on the rows' box as `--vxs-mark-x` / `--vxs-mark-y` (level 3 of the styling
 * rules), so `base.css` can carry a single mark from the section left to the one arrived at on
 * the spring — instead of one row's mark vanishing while another's appears.
 *
 * Layout values (`offsetTop` and friends), in the frame of the positioned box around the rows,
 * which scrolls with them. Only the scrolling list is measured: Settings sits in the foot and
 * keeps the mark drawn on its own row, and while it is current the travelling mark is simply not
 * there — as on a page no row names, such as a pipeline's editor. Nothing is drawn before the
 * first measurement, so the mark never slides in from the top of the rail.
 *
 * Only a change of section *travels*. Rows also change height under the mark — a font
 * arriving, the text size knob, and the rail switching between icons and labels,
 * which can move rows — and there the rows jump in one frame, so a mark that
 * sprang after them would trail its own row. Those measurements land with the transition off.
 */
const rows = ref<HTMLElement | null>(null)
const mark = ref<CSSProperties | null>(null)

function measureMark(travel = false): void {
  const current = !compact.value && rows.value?.querySelector<HTMLElement>('.nav-link-active')
  mark.value = current
    ? {
        '--vxs-mark-x': `${current.offsetLeft}px`,
        '--vxs-mark-y': `${Math.round(current.offsetTop + current.offsetHeight / 2)}px`,
        transition: travel ? undefined : 'none',
      }
    : null
}

// The active class follows the route in the render after it changes.
watch(
  () => route.path,
  () => void nextTick(() => measureMark(true)),
)

// A plugin's rows arriving, or the rail changing shape, moves rows without a new section.
watch(
  () => [pluginNavItems.length, sidebar.value],
  () => void nextTick(() => measureMark()),
)

let rowsObserver: ResizeObserver | null = null

watch([rows, compact], ([element, isCompact]) => {
  rowsObserver?.disconnect()
  measureMark()
  if (isCompact || !element || typeof ResizeObserver === 'undefined') return
  // The rows' box changes height whenever a row does (and is remounted at the breakpoint).
  rowsObserver = new ResizeObserver(() => measureMark())
  rowsObserver.observe(element)
}, { flush: 'post' })

onBeforeUnmount(() => rowsObserver?.disconnect())

/**
 * Desktop keeps the original update entry reachable for manual checks (§12.1).
 * Source checkouts offer it when a release is available or an update is running.
 */
const showUpdate = computed(() => updates.desktop || updates.available || updates.running)

const updateLabel = computed(() =>
  updates.running ? t('nav.update.updating') : updates.available ? updates.label : t('nav.update.label'),
)

const updateTitle = computed(() => {
  if (updates.running) return t('nav.update.updatingTitle')
  if (updates.desktop && !updates.available) return t('settings.updates.checkNow')
  const info = updates.status
  const lines = [t('nav.update.available', { version: info?.latest ?? '' }).trim()]
  if (info?.current) lines.push(t('nav.update.current', { version: info.current }))
  if (info?.upstream) lines.push(t('nav.update.upstream', { upstream: info.upstream }))
  if (info?.dirty) lines.push(t('nav.update.dirty'))
  lines.push(t('nav.update.click'))
  return lines.join('\n')
})

</script>

<template>
  <div
    ref="navigation"
    class="relative shrink-0"
    :class="compact ? 'nav-compact-slot' : ['nav-rail-slot w-rail', { 'nav-rail-slot--icons': !sidebarExpanded }]"
  >
    <div v-if="compact" class="compact-nav-bar">
      <button
        ref="opener"
        type="button"
        class="vxs-btn vxs-btn--text drawer-trigger"
        :aria-label="t('nav.openNavigation')"
        :aria-controls="drawerId"
        :aria-expanded="drawerOpen"
        aria-haspopup="dialog"
        @click="openDrawer"
      >
        <Menu class="size-4 shrink-0" aria-hidden="true" />
        {{ t('nav.navigation') }}
      </button>
    </div>

    <component
      :is="compact ? 'dialog' : 'div'"
      ref="panel"
      :id="compact ? drawerId : undefined"
      :aria-labelledby="compact ? drawerTitleId : undefined"
      :class="compact ? 'nav-drawer' : 'h-full'"
      @cancel.prevent="closeDrawer()"
      @close="onDrawerClosed"
      @keydown.esc="onDrawerEscape"
      @pointerdown="pressBackdrop"
      @pointerup="releaseBackdrop"
      @pointercancel="pressedBackdrop = false"
    >
      <header v-if="compact" class="drawer-header">
        <h2 :id="drawerTitleId" class="min-w-0 font-medium">{{ t('nav.navigation') }}</h2>
        <button
          type="button"
          class="vxs-icon-btn drawer-close"
          :aria-label="t('common.close')"
          autofocus
          @click="closeDrawer()"
        >
          <X class="size-5" aria-hidden="true" />
        </button>
      </header>
      <nav
        class="flex flex-col"
        :class="compact ? 'drawer-nav' : ['vxs-pane vxs-rail rail h-full pt-2', `rail-${sidebar}`]"
        :aria-label="t('nav.navigation')"
      >
        <!-- §7: the two actions sit above the destinations, never inside their scroller.
             Do not remount the toggle on a mode change: keyboard focus stays on it. -->
        <div v-if="search.available || !compact" class="rail-header">
          <button
            v-if="!compact"
            type="button"
            class="vxs-icon-btn vxs-icon-btn--tonal rail-toggle"
            :aria-label="sidebarAction"
            :aria-expanded="sidebarExpanded"
            :aria-controls="destinationsId"
            :data-vxs-tooltip="sidebarAction"
            @click="toggleSidebar"
          >
            <component :is="sidebarExpanded ? PanelLeftClose : PanelLeftOpen" class="size-[18px]" aria-hidden="true" />
          </button>
          <button
            v-if="search.available"
            type="button"
            class="vxs-btn vxs-btn--outlined rail-search text-left"
            :aria-label="t('nav.search.title')" :data-vxs-tooltip="compact ? undefined : t('nav.search.title')"
            @click="launchFromNav(search.show)"
          >
            <Search class="size-[18px] shrink-0" aria-hidden="true" />
            <span class="rail-label truncate">{{ t('nav.search.label') }}</span>
            <kbd class="rail-label ml-auto shrink-0 font-mono text-[10px] text-faint">Ctrl K</kbd>
          </button>
        </div>

        <div :id="compact ? undefined : destinationsId" class="rail-destinations">
          <div class="rail-scroll px-1">
            <!-- One positioned box around the rows: the frame the travelling mark is measured and
                 drawn in (`measureMark`), and it scrolls with them. -->
            <div ref="rows" class="rail-rows relative flex flex-col gap-1.5" :data-mark="mark ? '' : undefined">
              <RouterLink
                v-for="item in builtinItems"
                :key="item.to"
                :to="item.to"
                class="vxs-list-action nav-link"
                exact-active-class="nav-link-active"
                :aria-label="t(item.labelKey)" :data-vxs-tooltip="compact ? undefined : t(item.labelKey)"
                @click="selectDestination"
              >
                <component :is="item.icon" class="size-[18px] shrink-0" :style="{ color: item.tint }" aria-hidden="true" />
                <span class="rail-label truncate">{{ t(item.labelKey) }}</span>
              </RouterLink>

              <template v-if="pluginNavItems.length">
                <div class="my-1" aria-hidden="true" />
                <p class="rail-label px-2 pb-1 text-small tracking-wide text-faint uppercase">
                  {{ t('nav.pluginPages') }}
                </p>
                <RouterLink
                  v-for="item in pluginNavItems"
                  :key="item.route"
                  :to="item.route"
                  class="vxs-list-action nav-link"
                  exact-active-class="nav-link-active"
                  :aria-label="item.title" :data-vxs-tooltip="compact ? undefined : item.title"
                  @click="selectDestination"
                >
                  <Blocks class="size-[18px] shrink-0" style="color: var(--vxs-nav-plugin-page)" aria-hidden="true" />
                  <span class="rail-label truncate">{{ item.title }}</span>
                </RouterLink>
              </template>

              <span v-if="mark" class="rail-mark" :style="mark" aria-hidden="true" />
            </div>
          </div>

          <div class="rail-footer flex flex-col gap-1.5 px-1 py-2">
            <!-- The original update position; desktop also uses it for manual checks. -->
            <button
              v-if="showUpdate"
              type="button"
              class="vxs-list-action nav-link nav-link-update w-full"
              :aria-label="updateTitle" :data-vxs-tooltip="updateTitle"
              :disabled="updates.busy"
              @click="openUpdate"
            >
              <Loader2 v-if="updates.running" class="size-[18px] shrink-0 animate-spin" aria-hidden="true" />
              <ArrowUpCircle v-else class="size-[18px] shrink-0" aria-hidden="true" />
              <span class="rail-label truncate">{{ updateLabel }}</span>
            </button>
            <!-- Between the update button and Settings, because the three are one thought: is
                 there a newer Studio, what came with this one, and where its knobs are. Unlike
                 the button above it this is always here — a build with nothing to update to
                 still has a history worth reading. -->
            <button
              type="button"
              class="vxs-list-action nav-link w-full"
              :aria-label="t('nav.changelog.title')" :data-vxs-tooltip="compact ? undefined : t('nav.changelog.title')"
              @click="launchFromNav(() => { showingChangelog = true })"
            >
              <ScrollText class="size-[18px] shrink-0" aria-hidden="true" />
              <span class="rail-label truncate">{{ t('nav.changelog.label') }}</span>
            </button>
            <RouterLink
              to="/settings"
              class="vxs-list-action nav-link"
              exact-active-class="nav-link-active"
              :aria-label="t('nav.section.settings')" :data-vxs-tooltip="compact ? undefined : t('nav.section.settings')"
              @click="selectDestination"
            >
              <Settings class="size-[18px] shrink-0" aria-hidden="true" />
              <span class="rail-label truncate">{{ t('nav.section.settings') }}</span>
            </RouterLink>
            <!-- Last, under Settings: who makes the Studio and on what terms. -->
            <button type="button" class="vxs-list-action nav-link w-full" :aria-label="t('nav.about.title')" :data-vxs-tooltip="compact ? undefined : t('nav.about.title')" @click="launchFromNav(() => { showingAbout = true })">
              <Info class="size-[18px] shrink-0" aria-hidden="true" />
              <span class="rail-label truncate">{{ t('nav.about.label') }}</span>
            </button>
          </div>
        </div>
      </nav>
    </component>

    <ChangelogDialog v-if="showingChangelog" @close="showingChangelog = false" />
    <AboutDialog v-if="showingAbout" @close="showingAbout = false" />
    <UpdateDialog v-if="updates.dialogOpen" @close="updates.dialogOpen = false" />
  </div>
</template>

<style scoped>
.nav-link {
  display: flex;
  align-items: center;
  gap: var(--vxs-space-2);
  padding: 7px var(--vxs-row-pad-x);
  border-radius: var(--vxs-radius-pill);
}

.rail :is(.nav-link, .rail-search, .rail-toggle) {
  min-block-size: 36px;
  min-inline-size: 36px;
  block-size: 36px;
}

.rail .nav-link { padding-inline: 9px; }

/* The current section: a grey pill on its own edge with a mark down its leading edge. The
   section's icon carries the colour and the mark carries the position, so the words stay
   plain — the row used to be named by accent-coloured lettering instead. */
.nav-link-active {
  position: relative;
  --_control-bg: var(--vxs-accent-container);
  --_control-fg: var(--vxs-text-on-accent-container);
}

.nav-link-active::before,
.rail-mark {
  content: '';
  position: absolute;
  width: 2px;
  height: 16px;
  margin-top: -8px;
  border-radius: 2px;
  background: var(--vxs-text-secondary);
}

.nav-link-active::before {
  left: 0;
  top: 50%;
}

/* The list's mark travels (`measureMark`, and its move in `base.css`), so once it has been
   measured the current row there stops drawing its own. Settings, in the foot, keeps its own
   mark, and so does every row before the first measurement. Placed with `left` and `translate`
   from the row it belongs to — only the vertical part changes between rows, so only that part
   moves. After the rows in the markup and above them, or the current row's pill would paint
   over it. */
.rail-rows[data-mark] .nav-link-active::before {
  content: none;
}

.rail-mark {
  top: 0;
  left: var(--vxs-mark-x);
  z-index: 1;
  translate: 0 var(--vxs-mark-y);
  pointer-events: none;
}

/* Forced colours may discard the active fill. Keep position visible without
   overriding the user's colour choices or confusing selection with focus. */
@media (forced-colors: active) {
  .nav-link-active::before, .rail-mark {
    border-inline-start: 2px solid Highlight;
  }
}

/* The list says when there is more of it. With a few plugin pages installed the rows no longer
   fit a laptop's height, and the list simply stopped mid-row above the foot — which read as
   the last row being cut off rather than as a list that scrolls. Its edge fades instead, and
   only the edge there is more beyond: a scroll timeline of the list itself moves two lengths,
   so at the top only the bottom fades, at the end only the top, and a list that fits has no
   timeline, keeps both at zero and is not masked at all. The mask's black and transparent are
   coverage, not paint. Chromium's alone for now; elsewhere the list is as it was. */
@property --vxs-rail-fade-top {
  syntax: '<length>';
  inherits: false;
  initial-value: 0px;
}

@property --vxs-rail-fade-bottom {
  syntax: '<length>';
  inherits: false;
  initial-value: 0px;
}

@supports (animation-timeline: scroll()) {
  .nav-rail-slot .rail-scroll:not(:focus-within) {
    mask-image: linear-gradient(
      to bottom,
      transparent,
      black var(--vxs-rail-fade-top),
      black calc(100% - var(--vxs-rail-fade-bottom)),
      transparent
    );
    animation: rail-fade linear both;
    animation-timeline: scroll(self);
  }
}

@keyframes rail-fade {
  0% {
    --vxs-rail-fade-top: 0px;
    --vxs-rail-fade-bottom: 24px;
  }
  12% {
    --vxs-rail-fade-top: 24px;
  }
  88% {
    --vxs-rail-fade-bottom: 24px;
  }
  100% {
    --vxs-rail-fade-top: 24px;
    --vxs-rail-fade-bottom: 0px;
  }
}

/* "There is a newer Studio" is the one announcement in the rail: a lifted row whose icon
   takes the green of news, because it is news and not a place. The words stay plain, like
   every other row's — the icon already says it is not a section. */
.nav-link-update { --_control-bg: var(--vxs-bg-elevated); }

.nav-link-update > svg {
  color: var(--vxs-nav-update);
}

.rail-header {
  display: flex;
  flex: none;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--vxs-space-2);
  padding: 0 var(--vxs-space-1) var(--vxs-space-2);
}

.rail .rail-destinations {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-block-size: 0;
}

.rail .rail-scroll {
  flex: 1;
  overflow: hidden auto;
  overscroll-behavior-y: contain;
  padding-block: var(--vxs-space-1);
}

.rail .rail-footer { flex: none; }

/* Keep the footer reachable in a very short window, even at high zoom. Only the
   destinations scroll here; the header keeps Search and the toggle above them. */
@media (height < 400px) {
  .rail .rail-destinations {
    overflow: hidden auto;
    overscroll-behavior-y: contain;
  }
  .rail .rail-scroll { flex: none; overflow: visible; }
}

.rail-toggle {
  inline-size: 36px;
  block-size: 36px;
}

.rail-search {
  inline-size: 100%;
  justify-content: flex-start;
  padding-inline: 9px;
}

/* §7: the rail and the workspace move together, rather than jumping between modes.
   Animate the actual slot so the desktop tab seam's ResizeObserver follows every frame.
   Reduced motion disables the transition through the shared motion rules. */
.nav-rail-slot {
  width: var(--vxs-rail-width);
  transition: width var(--vxs-motion-slow) var(--vxs-ease-in-out);
}

/* Icons only: leave room for the targets, focus outline and classic scrollbars.
   This is still the actual rail slot measured by the desktop tab seam (§5.3.4). */
.nav-rail-slot--icons {
  width: calc(36px + 2 * var(--vxs-space-1));
}
.rail-icons .rail-label { display: none; }
.rail.rail-icons :is(.nav-link, .rail-search, .rail-toggle) {
  min-inline-size: 36px;
  min-block-size: 36px;
  inline-size: 36px;
  block-size: 36px;
}

.rail-icons .rail-scroll {
  scrollbar-width: none;
  padding-inline: var(--vxs-space-1);
}

.rail-icons :is(.nav-link, .rail-search) {
  justify-content: flex-start;
}

/* §6.1: a compact window with many destinations uses a modal drawer, not a bottom bar. */
.compact-nav-bar {
  padding-inline: var(--vxs-space-2);
}

.drawer-trigger {
  min-block-size: var(--vxs-control-touch);
  --_control-fg: var(--vxs-text-primary);
}

.nav-drawer {
  position: fixed;
  inset-block: 0;
  inset-inline: 0 auto;
  inline-size: min(360px, calc(100% - 48px));
  block-size: 100%;
  max-inline-size: none;
  max-block-size: none;
  margin: 0;
  border-start-end-radius: var(--vxs-radius-xl);
  border-end-end-radius: var(--vxs-radius-xl);
  color: var(--vxs-text-primary);
  background: var(--vxs-bg-surface);
}

.nav-drawer[open] {
  display: flex;
  flex-direction: column;
}

.nav-drawer::backdrop {
  background: color-mix(in srgb, var(--vxs-gray-950) 60%, transparent);
}

.drawer-header {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  gap: var(--vxs-space-2);
  padding: var(--vxs-space-1) var(--vxs-space-2) var(--vxs-space-1) var(--vxs-space-4);
  border-bottom: 1px solid var(--vxs-border);
  overflow-wrap: anywhere;
}

.drawer-close {
  inline-size: var(--vxs-control-touch);
  block-size: var(--vxs-control-touch);
  min-block-size: var(--vxs-control-touch);
}

.drawer-nav {
  min-height: 0;
  padding-block: var(--vxs-space-2);
  overflow-y: auto;
  overscroll-behavior: contain;
}

.drawer-nav > * { flex-shrink: 0; }

.drawer-nav :is(.nav-link, .rail-search) {
  min-block-size: var(--vxs-control-touch);
  border-radius: var(--vxs-radius-pill);
}

.drawer-nav .rail-label:not(kbd) {
  white-space: normal;
  overflow-wrap: anywhere;
}

.drawer-nav kbd { display: none; }
.drawer-nav .nav-link { padding-inline: var(--vxs-space-4); }
</style>
