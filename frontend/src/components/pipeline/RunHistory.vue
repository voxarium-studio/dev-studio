<script setup lang="ts">
/** Dropdown of recent runs for the open pipeline (spec §6.3 toolbar). */
import { History } from 'lucide-vue-next'
import { ref, useId, watch } from 'vue'

import type { Run } from '@/api/types'
import StatusBadge from '@/components/ui/StatusBadge.vue'
import { t } from '@/i18n'
import { formatDuration, formatTime } from '@/lib/status'

defineProps<{ runs: Run[]; compact?: boolean }>()
const emit = defineEmits<{ select: [string] }>()
const open = ref(false)
const trigger = ref<HTMLButtonElement | null>(null)
const menu = ref<HTMLElement | null>(null)
const emptyMessage = ref<HTMLElement | null>(null)
const menuId = useId()

function items() {
  return [...(menu.value?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])]
}

function onKey(event: KeyboardEvent) {
  if (!open.value || event.defaultPrevented) return
  if (event.key === 'Escape' || event.key === 'Tab') {
    event.preventDefault()
    event.stopPropagation()
    close()
    return
  }
  const options = items()
  if (!options.length) return
  const index = options.indexOf(document.activeElement as HTMLButtonElement)
  const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
  const target = event.key === 'Home' ? options[0] : event.key === 'End' ? options.at(-1)
    : step ? options[(index + step + options.length) % options.length] : undefined
  if (!target) return
  event.preventDefault()
  target.focus()
}

function close() {
  open.value = false
  trigger.value?.focus({ preventScroll: true })
}

function select(id: string) {
  close()
  emit('select', id)
}

watch(open, (shown) => {
  if (shown) (items()[0] ?? emptyMessage.value)?.focus({ preventScroll: true })
}, { flush: 'post' })
</script>

<template>
  <div :class="{ relative: !compact }" @keydown="onKey">
    <button
      ref="trigger"
      type="button"
      class="vxs-btn vxs-btn--outlined vxs-compact"
      aria-haspopup="menu"
      :aria-expanded="open"
      :aria-controls="open ? menuId : undefined"
      @click="open = !open"
    >
      <History class="size-3.5" aria-hidden="true" /> {{ t('pipelines.editor.history') }}
    </button>

    <template v-if="open">
      <!-- Click-catcher, so clicking anywhere else dismisses the dropdown. -->
      <div class="fixed inset-0 z-40" @click="close" />

      <div
        :id="menuId"
        ref="menu"
        class="vxs-menu absolute top-full right-0 z-50 mt-1 max-h-80 w-72 overflow-auto"
        :class="{ 'max-w-full': compact }"
        role="menu"
        :aria-label="t('pipelines.editor.history')"
      >
        <p
          v-if="!runs.length" ref="emptyMessage" role="menuitem" aria-disabled="true" tabindex="-1"
          class="vxs-menu-item p-3 text-faint"
        >{{ t('pipelines.history.empty') }}</p>

        <button type="button"
          v-for="run in runs"
          :key="run.id"
          class="vxs-menu-item flex w-full items-center gap-2 text-left"
          role="menuitem"
          tabindex="-1"
          @click="select(run.id)"
        >
          <StatusBadge :status="run.status" dot-only />
          <span class="min-w-0 flex-1">
            <span class="block truncate">{{ formatTime(run.created_at) }}</span>
            <span class="block truncate text-small text-faint">
              {{ formatDuration(run.started_at, run.finished_at) }}
              <template v-if="run.start_node_id">
                · {{ t('pipelines.history.fromNode', { node: run.start_node_id }) }}
              </template>
            </span>
          </span>
        </button>
      </div>
    </template>
  </div>
</template>
