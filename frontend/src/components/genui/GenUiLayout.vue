<script setup lang="ts">
import { computed, useId } from 'vue'

import type { GenUiNode } from '@/lib/genui'

import { useGenUi } from './context'

type Layout = 'card' | 'h-stack' | 'v-stack' | 'grid' | 'divider' | 'badge' | 'collapsible'

const props = defineProps<{ node: GenUiNode<Layout> }>()
const { getValue, setValue } = useGenUi()
const id = useId()
const open = computed(() => props.node.type === 'collapsible' && getValue(props.node.id) === true)
</script>

<template>
  <section
    v-if="node.type === 'card'"
    :aria-labelledby="node.title ? id : undefined"
    class="genui-card"
  >
    <header v-if="node.title || node.detail" class="genui-card__header">
      <h3 v-if="node.title" :id="id" class="genui-card__title">{{ node.title }}</h3>
      <p v-if="node.detail" class="genui-card__detail">{{ node.detail }}</p>
    </header>
    <slot />
  </section>

  <div v-else-if="node.type === 'h-stack'" class="genui-h-stack"><slot /></div>
  <div v-else-if="node.type === 'v-stack'" class="genui-v-stack"><slot /></div>
  <div
    v-else-if="node.type === 'grid'"
    :style="{ '--genui-columns': node.columns }"
    class="genui-grid"
  >
    <div class="genui-grid__items"><slot /></div>
  </div>

  <div
    v-else-if="node.type === 'divider' && node.label"
    :aria-label="node.label"
    class="genui-divider"
    role="separator"
  >
    <span aria-hidden="true">{{ node.label }}</span>
  </div>
  <hr v-else-if="node.type === 'divider'" class="genui-divider">

  <span
    v-else-if="node.type === 'badge'"
    :class="{
      'genui-badge--info': node.tone === 'info',
      'genui-badge--success': node.tone === 'success',
      'genui-badge--warning': node.tone === 'warning',
      'genui-badge--danger': node.tone === 'danger',
    }"
    class="genui-badge"
  >{{ node.label }}</span>

  <div v-else-if="node.type === 'collapsible'" class="genui-collapsible">
    <button
      :aria-controls="id"
      :aria-expanded="open"
      class="vxs-disclosure genui-collapsible__button"
      type="button"
      @click="setValue(node.id, !open)"
    >
      <svg aria-hidden="true" class="vxs-chevron" viewBox="0 0 24 24" width="16" height="16" fill="none">
        <path d="m9 6 6 6-6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
      <span>{{ node.title }}</span>
    </button>
    <div :id="id" v-show="open" class="genui-collapsible__content"><slot /></div>
  </div>
</template>

<style scoped>
.genui-card,
.genui-v-stack,
.genui-collapsible__content {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--vxs-space-3);
}

.genui-card,
.genui-collapsible {
  border: 1px solid var(--vxs-border);
  border-radius: var(--vxs-radius-lg);
  background: var(--vxs-bg-surface);
}

.genui-card { padding: var(--vxs-space-4); }

.genui-card__header {
  display: grid;
  gap: var(--vxs-space-1);
}

.genui-card__title {
  margin: 0;
  font: var(--md-sys-typescale-title-medium-weight) var(--md-sys-typescale-title-medium-size) /
    var(--md-sys-typescale-title-medium-line-height) var(--md-sys-typescale-title-medium-font);
  letter-spacing: var(--md-sys-typescale-title-medium-tracking);
}

.genui-card__detail {
  margin: 0;
  color: var(--vxs-text-secondary);
  white-space: pre-wrap;
}

.genui-h-stack {
  display: flex;
  flex-wrap: wrap;
  align-items: start;
  gap: var(--vxs-space-3);
}

.genui-h-stack > :slotted(*) {
  flex: 0 1 auto;
  min-inline-size: 0;
  max-inline-size: 100%;
}

/* Preserve the authored count where it fits; cap it by the chat block's width, not
   the window (the transcript may be a narrow pane inside a wide workspace). */
.genui-grid {
  inline-size: 100%;
  container: genui-grid / inline-size;
}

.genui-grid__items {
  display: grid;
  grid-template-columns: repeat(min(var(--genui-columns), var(--genui-fit)), minmax(0, 1fr));
  gap: var(--vxs-space-3);
  --genui-fit: 1;
}

@container genui-grid (min-width: 24rem) { .genui-grid__items { --genui-fit: 2; } }
@container genui-grid (min-width: 36rem) { .genui-grid__items { --genui-fit: 3; } }
@container genui-grid (min-width: 48rem) { .genui-grid__items { --genui-fit: 4; } }
@container genui-grid (min-width: 60rem) { .genui-grid__items { --genui-fit: 5; } }
@container genui-grid (min-width: 72rem) { .genui-grid__items { --genui-fit: 6; } }

hr.genui-divider {
  inline-size: 100%;
  margin: var(--vxs-space-2) 0;
  border: 0;
  border-block-start: 1px solid var(--vxs-border);
}

div.genui-divider {
  display: flex;
  align-items: center;
  gap: var(--vxs-space-2);
  color: var(--vxs-text-secondary);
  font-size: var(--vxs-text-small);
}

div.genui-divider::before,
div.genui-divider::after {
  flex: 1 0 var(--vxs-space-2);
  border-block-start: 1px solid var(--vxs-border);
  content: '';
}

.genui-badge {
  display: inline-block;
  justify-self: start;
  max-inline-size: 100%;
  padding: var(--vxs-space-1) var(--vxs-space-2);
  border-radius: var(--vxs-radius-pill);
  color: var(--vxs-text-secondary);
  background: var(--vxs-bg-elevated);
  font-size: var(--vxs-text-small);
  font-weight: 600;
}

.genui-badge--info { color: var(--vxs-text-info); background: var(--vxs-info-soft); }
.genui-badge--success { color: var(--vxs-text-success); background: var(--vxs-success-soft); }
.genui-badge--warning { color: var(--vxs-text-warning); background: var(--vxs-warning-soft); }
.genui-badge--danger { color: var(--vxs-text-danger); background: var(--vxs-danger-soft); }

.genui-collapsible__button {
  display: flex;
  align-items: center;
  gap: var(--vxs-space-2);
  inline-size: 100%;
  min-block-size: var(--vxs-control-height);
  padding: var(--vxs-space-2) var(--vxs-space-3);
  border-radius: var(--vxs-radius-lg);
  color: var(--vxs-text-primary);
  font-weight: 600;
  text-align: start;
}

.genui-collapsible__button svg { flex: none; }
.genui-collapsible__button[aria-expanded="true"] svg { rotate: 90deg; }
.genui-collapsible__content { padding: var(--vxs-space-2) var(--vxs-space-3) var(--vxs-space-3); }
</style>
