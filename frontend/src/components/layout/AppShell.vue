<script setup lang="ts">
import { onBeforeUnmount, onMounted, useTemplateRef } from 'vue'

import { publishDesktopPageSeam } from '@/lib/desktop-page-seam'
import { useSearchStore } from '@/stores/search'

import ChatWidget from '@/components/chat/ChatWidget.vue'
import TaskComposerDialog from '@/components/teams/TaskComposerDialog.vue'
import { useTaskComposerStore } from '@/stores/task-composer'

import NotificationToasts from './NotificationToasts.vue'
import SearchPalette from './SearchPalette.vue'
import SideNav from './SideNav.vue'
import StudioStatusBar from './StudioStatusBar.vue'

const search = useSearchStore()
const taskComposer = useTaskComposerStore()
const props = defineProps<{ desktopTabId?: string }>()
const workspace = useTemplateRef<HTMLElement>('workspace')
const page = useTemplateRef<HTMLElement>('page')
let stopPageSeam: (() => void) | undefined

/**
 * `Ctrl+K` (or `Cmd+K`) opens the search panel from anywhere — the same chord every
 * editor and every app with a palette uses (§6.1). Only while a provider exists: with
 * nothing to answer, the chord does what the browser would have done.
 *
 * The block editor binds the same chord for links and handles it first, on its own
 * element; that arrives here with `defaultPrevented` set, and anything else editable is
 * left to its own devices too.
 */
function onKeydown(event: KeyboardEvent): void {
  if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return
  if (event.key.toLowerCase() !== 'k' || event.defaultPrevented || !search.available) return
  const target = event.target as HTMLElement | null
  if (target?.isContentEditable) return
  // The native navigation drawer can hand off to Search; other modal flows keep focus.
  if (document.querySelector('[aria-modal="true"]:not([inert] *)')) return
  event.preventDefault()
  search.show()
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  if (props.desktopTabId && workspace.value && page.value) {
    stopPageSeam = publishDesktopPageSeam(props.desktopTabId, workspace.value, page.value)
  }
})
onBeforeUnmount(() => {
  stopPageSeam?.()
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <div class="studio-shell">
    <div ref="workspace" class="studio-workspace relative flex min-h-0 min-w-0" :class="{ 'has-desktop-tab': desktopTabId }">
      <SideNav data-page-seam-rail />
      <!-- One stable action group: in keyboard order beside Navigation on compact
           windows, floating over the workspace on desktop (§6.1, §10.9). -->
      <div id="studio-global-actions" class="studio-global-actions" />
      <main ref="page" class="vxs-main min-w-0 flex-1">
        <!-- §6.1, §7: all routes, including plugin pages, share this surface. -->
        <div class="vxs-page-surface">
          <!-- §7: the common surface supplies wide-window gutters; the route
               decides which panes can grow and which have a reading measure.
               §5.3.2: only changing the pipeline replaces its parameter writer. -->
          <RouterView v-slot="{ Component, route }">
            <component :is="Component" :key="route.name === 'pipeline-editor' ? String(route.params.id) : undefined" />
          </RouterView>
        </div>
      </main>
      <ChatWidget launchers-to="#studio-global-actions" />
    </div>
    <StudioStatusBar />
    <TaskComposerDialog v-if="taskComposer.isOpen" />
    <SearchPalette v-if="search.open" @close="search.hide()" />
    <!-- What an automation's *notify* action shows, over every section (§6.5). -->
    <NotificationToasts />
  </div>
</template>

<style scoped>
/* The body-wide bridging border used to put the page surface above the rail
   too. Let the actual page and rail meet the shell in their own columns (§5.3.4). */
:global(body.desktop-project:has(.has-desktop-tab)) {
  border-block-start: 0;
  background-size: 100% calc(100% + var(--vxs-titlebar-height) / var(--desktop-project-zoom, 1));
}

.studio-global-actions {
  position: absolute;
  inset: auto 1.25rem 1.25rem auto;
  z-index: 40;
}

/* Give navigation/actions their own row. Neither the launchers nor an
   invisible hit box should cover a page's last control or footer. */
@media (width < 600px) {
  .studio-workspace {
    display: grid;
    grid-template: auto minmax(0, 1fr) / minmax(0, 1fr) auto;
  }
  .studio-global-actions {
    position: static;
    align-self: center;
    padding-inline-end: var(--vxs-space-2);
    z-index: auto;
  }
  .studio-global-actions :deep(.vxs-fab) { box-shadow: none; }
  .studio-workspace > .vxs-main {
    grid-area: 2 / 1 / 3 / -1;
    padding: 0 var(--vxs-space-2);
  }
  /* The compact navigation row belongs to the page, not a permanent rail. */
  .studio-workspace.has-desktop-tab { background: var(--vxs-bg-canvas); }
}
</style>
