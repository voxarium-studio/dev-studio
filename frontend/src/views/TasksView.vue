<script setup lang="ts">
/**
 * The task board (spec §10.4) — everything about work in flight, on its own page.
 *
 * Split out of Teams, which now only edits the roster. The two were sharing one right
 * rail and one sidebar, which meant assigning work and configuring a member competed for
 * the same space; a board wants width, and an org chart wants a form beside it.
 *
 * Arriving with `?assign=<member id>` opens the composer for that member. The Teams page
 * used to link here from each node; that button is gone, because the roster is not where
 * work gets created. The entry point stays — "give this person something to do" is a
 * reasonable thing to land on, and nothing about it depended on the org chart.
 */
import { Archive, Play, Plus, SlidersHorizontal, Users } from 'lucide-vue-next'
import { useElementSize, useMediaQuery } from '@vueuse/core'
import { computed, onMounted, ref, useId, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import EmptyState from '@/components/ui/EmptyState.vue'
import ModalDialog from '@/components/ui/ModalDialog.vue'
import TokenUsageChip from '@/components/ui/TokenUsageChip.vue'
import TaskBoard from '@/components/teams/TaskBoard.vue'
import TaskDetail from '@/components/teams/TaskDetail.vue'
import { setDesktopPageSelector, useDesktopPageTarget } from '@/desktop/page-state'
import { t } from '@/i18n'
import { statusLabel } from '@/lib/status'
import { tokenDirections, type TokenDirections } from '@/lib/token-directions'
import { rendererSession } from '@/session/project-session'
import { useTaskComposerStore } from '@/stores/task-composer'
import { useTeamsStore } from '@/stores/teams'

const teams = useTeamsStore()
const composer = useTaskComposerStore()
const doneUsage = computed(() => {
  const sums: TokenDirections = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }
  for (const task of teams.tasks.filter(task => task.status === 'done')) {
    const usage = tokenDirections({ ...task }, task.total_tokens)
    for (const key of ['inputTokens', 'outputTokens', 'cacheReadTokens'] as const) {
      sums[key] = sums[key] === null || usage[key] === null ? null : sums[key]! + usage[key]!
    }
  }
  return sums
})
const route = useRoute()
const router = useRouter()

let initialLoadComplete = false

// §5.3: only entity selectors survive a renderer restart, not dialog drafts.
// Non-immediate watchers leave the initial deep link intact until it is consumed;
// synchronous flush also records close/selection before a consuming URL replace.
watch(
  () => teams.openTask?.id ?? null,
  (id) => setDesktopPageSelector('/tasks', 'task', id),
  { flush: 'sync' },
)

/**
 * Whether the Archived column is drawn (§10.4). Off on every visit: the archive exists so
 * finished work is *not* on the board, and remembering the switch would undo that on the
 * next reload for anyone who looked once.
 */
const showArchived = ref(false)
const boardPage = ref<HTMLElement | null>(null)
const { width: boardWidth } = useElementSize(boardPage)
const narrowWindow = useMediaQuery('(width < 600px)')
const compact = computed(() => boardWidth.value ? boardWidth.value < 600 : narrowWindow.value)
const optionsOpen = ref(false)
const optionsId = useId()
const optionsToggle = ref<HTMLButtonElement | null>(null)

function closeOptions(): void {
  if (!compact.value || !optionsOpen.value) return
  optionsOpen.value = false
  optionsToggle.value?.focus({ preventScroll: true })
}

function toggleArchived(): void {
  showArchived.value = !showArchived.value
  closeOptions()
}

// The switch is rendered only while something is archived, so an archive emptied from
// its own column would otherwise leave a column on screen with no way to dismiss it.
watch(
  () => teams.archivedTasks.length,
  (count) => {
    if (!count) showArchived.value = false
  },
)

let initialLoad: Promise<void> = Promise.resolve()
onMounted(() => { initialLoad = loadPage() })
async function loadPage() {
  teams.subscribe()
  await teams.load()
  initialLoadComplete = true

  consumeAssign()
  openRequestedTask()
  if (typeof route.query.task !== 'string') {
    setDesktopPageSelector('/tasks', 'task', teams.openTask?.id ?? null)
  }
}

useDesktopPageTarget('/tasks', async (page, current) => {
  await initialLoad
  current()
  if (route.path !== '/tasks') return false
  const task = page.query?.task, assign = page.query?.assign
  if (assign && !teams.memberById.has(assign)) return false
  if (teams.openTask?.id !== task) await teams.selectTask(task ?? null)
  current()
  if (task && (teams.openTask?.id !== task || teams.error)) return false
  if (assign) composer.show(assign)
  else setDesktopPageSelector('/tasks', 'assign', null)
  setDesktopPageSelector('/tasks', 'task', task ?? null)
  return true
})

function consumeAssign(): void {
  // Deep link from the org chart. Drop the query afterwards so a reload does not reopen
  // a composer the user already dismissed.
  const requested = route.query.assign
  if (typeof requested === 'string' && teams.memberById.has(requested)) {
    composer.show(requested)
    const { assign: _consumed, ...rest } = route.query
    void router.replace({ path: route.path, query: rest })
  }
}

// §5.3: restore can target this already-mounted page. Until the initial load
// finishes, leave the latest query for onMounted to consume against the roster.
watch(() => route.query.assign, () => {
  if (!rendererSession.isLegacy && initialLoadComplete) consumeAssign()
})

/**
 * `?task=<id>` opens that task — where a notification about one leads (§6.5). Scrubbed like
 * `assign`, so a reload does not reopen a dialog the user closed. Watched as well as read on
 * mount: a notification clicked while the board is already open changes the query and mounts
 * nothing.
 */
function openRequestedTask(): void {
  const wanted = route.query.task
  if (typeof wanted !== 'string') return
  if (teams.tasks.some((task) => task.id === wanted)) {
    // Detail loading is asynchronous; preserve the validated consumed target before
    // scrubbing the URL, then let the actual open-task watcher track UI changes.
    setDesktopPageSelector('/tasks', 'task', wanted)
    void teams.selectTask(wanted)
  }
  const { task: _opened, ...rest } = route.query
  void router.replace({ path: route.path, query: rest })
}

watch(() => route.query.task, openRequestedTask)

async function toggleAutostartTasks() {
  if (!teams.team || teams.busy || teams.loading) return
  await teams.setAutostartTasks(!teams.team.autostart_tasks)
}
</script>

<template>
  <div ref="boardPage" class="tasks-page flex h-full">
    <section class="flex min-w-0 flex-1 flex-col">
      <header class="task-board-header vxs-pane relative flex shrink-0 flex-wrap items-center gap-2 border-b border-pane px-pane py-2"
        @keydown.esc="closeOptions">
        <div class="task-board-heading min-w-0 flex-[1_1_11rem] [overflow-wrap:anywhere]">
          <h1 class="vxs-type-headline">{{ t('tasks.title') }}</h1>
          <p v-if="teams.team" class="vxs-type-body truncate text-muted">{{ teams.team.name }}</p>
        </div>
        <button v-if="compact" ref="optionsToggle" type="button" class="vxs-icon-btn"
          :aria-label="t('settings.title')" :data-vxs-tooltip="t('settings.title')"
          :aria-expanded="optionsOpen" :aria-controls="optionsId" @click="optionsOpen = !optionsOpen"
        >
          <SlidersHorizontal class="size-4" aria-hidden="true" />
        </button>
        <div v-show="!compact || optionsOpen" :id="optionsId"
          class="task-board-options flex flex-wrap items-center gap-2">
        <!-- What the board has cost, over the board. Only Done counts, so the figure is
             about results rather than about work in flight — and archived tasks are in it,
             because archiving takes a card off the board and nothing off the books (§10.4). -->
        <span
          class="vxs-type-label inline-flex min-w-0 max-w-full flex-wrap items-center gap-1.5 text-muted"
          :data-vxs-tooltip="t('tasks.header.doneCostHint')"
        >
          {{ statusLabel('done') }}
          <TokenUsageChip :input-tokens="doneUsage.inputTokens" :output-tokens="doneUsage.outputTokens"
            :cached-tokens="doneUsage.cacheReadTokens" :cost-usd="teams.doneCost" class="task-board-usage" />
        </span>
        <!-- The archive is hidden on purpose; this is the one way to see it. Rendered only
             once something is in it, so a board nobody has tidied carries no control for a
             column that would be empty. -->
        <button
          v-if="teams.archivedTasks.length"
          class="vxs-chip shrink-0 text-small"
          :aria-pressed="showArchived"
          :data-vxs-tooltip="showArchived ? t('tasks.header.hideArchived') : t('tasks.header.showArchived')"
          @click="toggleArchived"
        >
          <Archive class="size-3" />
          {{ t('tasks.archived') }}
          <span class="font-medium tabular-nums">{{ teams.archivedTasks.length }}</span>
        </button>
        <button
          type="button"
          role="switch"
          class="vxs-list-action vxs-switch-row flex shrink-0 items-center gap-1.5 px-1 text-small"
          :aria-checked="teams.team?.autostart_tasks ?? false"
          :disabled="!teams.team || teams.loading"
          :aria-disabled="teams.busy || undefined"
          :aria-busy="teams.busy || undefined"
          :data-vxs-tooltip="t('tasks.header.autostartHint')"
          @click="toggleAutostartTasks"
        >
          <span class="vxs-switch-track" aria-hidden="true">
            <span class="vxs-switch-thumb" />
          </span>
          {{ t('tasks.header.autostart') }}
        </button>
        <button
          class="vxs-btn vxs-btn--outlined shrink-0"
          :disabled="teams.busy || teams.loading || !teams.startableTasks.length"
          :data-vxs-tooltip="t('tasks.header.startAllHint')"
          @click="teams.startAllTasks()"
        >
          <Play class="size-3.5" />
          {{ t('tasks.header.startAll') }}
        </button>
        </div>
        <button
          class="vxs-btn vxs-btn--filled shrink-0"
          :data-vxs-tooltip="t('tasks.header.newTaskHint')"
          @click="composer.show()"
        >
          <Plus class="size-3.5" />
          {{ t('tasks.newTask') }}
        </button>
      </header>

      <p v-if="teams.error" class="shrink-0 bg-danger-soft px-pane py-1 text-danger [overflow-wrap:anywhere]" role="alert">
        {{ teams.error }}
      </p>

      <div class="min-h-0 flex-1">
        <!-- The board's columns are the page's bands (`TaskBoard`); an empty board is one. -->
        <EmptyState
          v-if="!teams.tasks.length && !teams.loading"
          class="vxs-enter"
          :title="t('tasks.empty.title')"
          :hint="t('tasks.empty.hint')"
        >
          <template #icon><Users class="mx-auto mb-3 size-8 text-faint" /></template>
        </EmptyState>
        <TaskBoard
          v-else
          :tasks="teams.tasks"
          :selected-id="teams.openTask?.id ?? null"
          :show-archived="showArchived"
          @select="teams.selectTask($event)"
        />
      </div>
    </section>

    <!-- A set height, not one that hugs the content: a transcript is what this dialog is
         mostly made of, and a panel that grew with the number of messages would move its own
         footer buttons out from under the cursor. 95vh, because a transcript is also what
         wants every line it can get — while the width stays fixed, which is why there is no
         fill-the-window mode any more: the column cannot use the extra width, so expanding
         only framed the same content in empty panel (§10.4). `max-h-full` takes the height
         back down on a short window — a *height* rather than a second `max-height`, or the
         two would fight and whichever Tailwind emitted last would win.

         74rem + 10px, not 56rem: the changed-files column takes 298px of it, and the
         transcript keeps the 896px it reads at. On a narrow panel TaskDetail switches
         between the transcript and status in a single pane. -->
    <ModalDialog
      v-if="teams.openTask"
      :label="t('tasks.dialogLabel', { id: teams.openTask.display_id })"
      panel-class="h-[95vh] w-[calc(74rem+10px)]"
      @close="teams.selectTask(null)"
    >
      <TaskDetail :task="teams.openTask" @close="teams.selectTask(null)" />
    </ModalDialog>
  </div>
</template>

<style scoped>
.task-board-usage { max-inline-size: 100%; flex-wrap: wrap; }

.tasks-page { container: task-workspace / inline-size; }
@container task-workspace (width < 600px) {
  .task-board-header { padding-inline: var(--vxs-space-4); }
  .task-board-heading { flex-basis: 100%; }
  .task-board-options {
    position: absolute;
    inset-block-start: 100%;
    inset-inline: 0;
    z-index: 12;
    max-block-size: 45vh;
    padding: var(--vxs-space-2) var(--vxs-space-4);
    overflow: auto;
    border: 1px solid var(--vxs-border);
    border-radius: var(--vxs-radius-md);
    background: var(--vxs-bg-surface);
  }
}
</style>
