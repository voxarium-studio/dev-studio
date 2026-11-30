<script setup lang="ts">
/** Bottom log dock: stdout/stderr streamed per node while a run is in flight. */
import { ChevronDown } from 'lucide-vue-next'
import { computed, nextTick, ref, useId, watch } from 'vue'

import { t } from '@/i18n'
import { statusColor } from '@/lib/status'
import { useRunsStore } from '@/stores/runs'

const props = defineProps<{ nodeLabels: Record<string, string>; compact?: boolean }>()

const runs = useRunsStore()
const collapsed = ref(false)
const scroller = ref<HTMLElement | null>(null)
const follow = ref(true)
const tablist = ref<HTMLElement | null>(null)
const panelId = useId()
const tabId = (id: string) => `${panelId}-${encodeURIComponent(id)}`

/**
 * A node the user clicked, versus the one the run is currently on. Kept apart because
 * a single field cannot tell its own automatic writes from the user's — auto-follow
 * would latch onto the first node that ran and never advance again.
 */
const pinnedNode = ref<string | null>(null)
const followedNode = ref<string | null>(null)

/** Nodes that have reached a non-pending state or already produced output. */
const availableNodes = computed(() => {
  const ids = new Set<string>()
  for (const [id, status] of Object.entries(runs.nodeStatus)) {
    if (status !== 'pending') ids.add(id)
  }
  for (const id of Object.keys(runs.logs)) ids.add(id)
  return [...ids]
})

const nodeIds = ref<string[]>([])
watch(
  [() => runs.trackedRunId, availableNodes],
  ([runId, ids], [previousRunId]) => {
    // Never move a mounted tab when its lazy read completes or a live node first logs.
    // Reparenting a keyed button can blur it in Chromium, besides changing arrow order.
    const available = new Set(ids)
    const ordered = runId === previousRunId
      ? nodeIds.value.filter((id) => available.delete(id))
      : []
    if (ordered.length !== nodeIds.value.length || available.size) {
      nodeIds.value = [...ordered, ...available]
    }
  },
  { immediate: true },
)
const selected = computed(() => {
  const preferred = pinnedNode.value ?? followedNode.value
  return preferred && nodeIds.value.includes(preferred) ? preferred : nodeIds.value[0] ?? null
})
const lines = computed(() => (selected.value ? (runs.logs[selected.value] ?? []) : []))

// Follow the tail unless the user has scrolled up to read something.
watch(
  () => lines.value.length,
  async () => {
    if (!follow.value || collapsed.value) return
    await nextTick()
    const element = scroller.value
    if (element) element.scrollTop = element.scrollHeight
  },
)

function onScroll() {
  const element = scroller.value
  if (!element) return
  follow.value = element.scrollHeight - element.scrollTop - element.clientHeight < 40
}

// Follow the run node by node, unless the user has pinned one.
watch(
  () => runs.nodeStatus,
  (statuses) => {
    if (pinnedNode.value) return
    const running = Object.entries(statuses).find(([, status]) => status === 'running')
    if (running) followedNode.value = running[0]
  },
  { deep: true },
)

// A new run releases the pin, so the panel follows the fresh run rather than staying on
// whichever node was being read from the previous one.
watch(
  () => runs.trackedRunId,
  () => {
    pinnedNode.value = null
    followedNode.value = null
    follow.value = true
  },
)

function label(nodeId: string): string {
  return props.nodeLabels[nodeId] ?? nodeId
}

async function selectNode(nodeId: string) {
  pinnedNode.value = nodeId
  // Historical runs have no buffered lines in memory — pull the file from the backend.
  if (!runs.logs[nodeId]?.length) await runs.fetchNodeLog(nodeId)
}

function moveTab(event: KeyboardEvent) {
  const tabs = [...(tablist.value?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? [])]
  const index = tabs.indexOf(event.target as HTMLButtonElement)
  if (!tabs.length || index < 0) return
  const diff = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
  const target = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
    : diff ? (index + diff + tabs.length) % tabs.length : -1
  if (target < 0) return
  event.preventDefault()
  tabs[target].focus()
  void selectNode(nodeIds.value[target])
}
</script>

<template>
  <section
    class="pipeline-logs flex shrink-0 flex-col border-t border-line bg-surface"
    :class="{ 'pipeline-logs--expanded': !collapsed, 'pipeline-logs--compact': compact }"
  >
    <header
      class="flex items-center gap-1 border-b border-line px-2 py-1"
      :class="{ 'pipeline-log-header--collapsed': collapsed }"
    >
      <button type="button"
        class="vxs-btn vxs-btn--text vxs-compact shrink-0"
        :aria-expanded="!collapsed"
        :aria-controls="panelId"
        @click="collapsed = !collapsed"
      >
        {{ t('pipelines.logs.title') }}
        <ChevronDown class="vxs-chevron size-3.5" :class="collapsed ? 'rotate-180' : ''" aria-hidden="true" />
      </button>
      <!-- One line of tabs that scrolls sideways. A pipeline has as many tabs as nodes, and
           squeezed into the header's width they broke their labels over two lines.
           No scrollbar: at this height it would be the strip. -->
      <div
        ref="tablist"
        class="pipeline-log-tabs flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none]!"
        role="tablist"
        :aria-label="t('pipelines.logs.title')"
        @keydown="moveTab"
      >
        <button type="button"
          v-for="nodeId in nodeIds"
          :key="nodeId"
          :id="tabId(nodeId)"
          class="vxs-tab inline-flex shrink-0 items-center gap-1.5 px-2 whitespace-nowrap"
          role="tab"
          :aria-selected="selected === nodeId"
          :aria-controls="panelId"
          :tabindex="selected === nodeId ? 0 : -1"
          @click="selectNode(nodeId)"
        >
          <span
            class="size-1.5 shrink-0 rounded-full"
            :style="{ background: statusColor(runs.nodeStatus[nodeId] ?? 'pending') }"
          />
          {{ label(nodeId) }}
        </button>
      </div>
    </header>

    <div
      v-show="!collapsed"
      ref="scroller"
      :id="panelId"
      :role="selected ? 'tabpanel' : undefined"
      :aria-labelledby="selected ? tabId(selected) : undefined"
      class="min-h-0 flex-1 overflow-auto bg-inset p-2 font-mono text-[12px] leading-relaxed"
      @scroll="onScroll"
    >
      <p v-if="!lines.length" class="text-faint">
        {{ nodeIds.length ? t('pipelines.logs.noOutput') : t('pipelines.logs.runToSee') }}
      </p>
      <p
        v-for="(entry, index) in lines"
        :key="index"
        class="whitespace-pre-wrap"
        :class="entry.stream === 'stderr' ? 'text-danger' : 'text-secondary'"
      >{{ entry.line }}</p>
    </div>
  </section>
</template>

<style scoped>
.pipeline-logs--expanded {
  block-size: 220px;
}

.pipeline-logs--compact.pipeline-logs--expanded {
  block-size: clamp(100px, 32%, 220px);
}

/* The scrollport clips external outlines. Inset the shared 2px ring by 1px
   beyond its width so fractional horizontal scroll positions don't clip it. */
.pipeline-log-tabs .vxs-tab:focus-visible {
  outline-offset: -3px;
}

/* The shell's corner launchers can overlap a folded log dock. The disclosure
   is at the start of the strip; leave the corner free of tab targets too. */
.pipeline-log-header--collapsed {
  padding-inline-end: 128px;
}
</style>
