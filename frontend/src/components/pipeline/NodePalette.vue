<script setup lang="ts">
/**
 * Searchable node palette, grouped by category (spec §6.3).
 *
 * Docked on wide workspaces and revealed from the toolbar on compact ones. It carries
 * no width of its own: the editor owns the space shared with the canvas.
 */
import { Search } from 'lucide-vue-next'
import { computed, ref } from 'vue'

import type { NodeTypeSchema } from '@/api/types'
import { t } from '@/i18n'
import { resolveIcon } from '@/lib/icons'
import { usePipelinesStore } from '@/stores/pipelines'

const emit = defineEmits<{ add: [NodeTypeSchema] }>()

const pipelines = usePipelinesStore()
const query = ref('')

const grouped = computed(() => {
  const needle = query.value.trim().toLowerCase()
  const groups = new Map<string, NodeTypeSchema[]>()
  for (const schema of pipelines.nodeTypes) {
    const haystack = `${schema.name} ${schema.id} ${schema.category} ${schema.description}`
    if (needle && !haystack.toLowerCase().includes(needle)) continue
    const list = groups.get(schema.category) ?? []
    list.push(schema)
    groups.set(schema.category, list)
  }
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))
})
</script>

<template>
  <div class="flex h-full shrink-0 flex-col overflow-hidden bg-surface">
    <header class="grid shrink-0 gap-2 border-b border-line p-2">
      <h2 class="vxs-type-title px-1">{{ t('pipelines.palette.title') }}</h2>
      <div class="relative min-w-0">
        <Search class="absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-faint" aria-hidden="true" />
        <input
          v-model="query"
          :aria-label="t('pipelines.palette.search')"
          :placeholder="t('pipelines.palette.search')"
          class="vxs-field vxs-compact vxs-field--search w-full pl-7"
        />
      </div>
    </header>

    <div class="min-h-0 flex-1 overflow-auto p-2">
      <section v-for="[category, schemas] in grouped" :key="category" class="mb-3">
        <h3 class="vxs-type-label mb-1 px-1 text-muted [overflow-wrap:anywhere]">
          {{ category }}
        </h3>
        <button type="button"
          v-for="schema in schemas"
          :key="schema.id"
          class="vxs-list-action flex w-full items-center gap-2 px-2 py-1 text-left"
          :data-vxs-tooltip="schema.description || schema.id"
          :aria-label="schema.name"
          @click="emit('add', schema)"
        >
          <component
            :is="resolveIcon(schema.icon)"
            class="vxs-node-category-icon size-4 shrink-0"
            :style="{ '--node-accent': pipelines.colorFor(schema.id) }"
          />
          <span class="min-w-0 flex-1 [overflow-wrap:anywhere]">
            <span class="vxs-type-body block">{{ schema.name }}</span>
            <span class="vxs-type-label block font-mono text-muted">{{ schema.id }}</span>
          </span>
        </button>
      </section>

      <p v-if="!grouped.length" class="px-1 py-2 text-faint">
        {{ t('pipelines.palette.noMatch', { query }) }}
      </p>
    </div>
  </div>
</template>
