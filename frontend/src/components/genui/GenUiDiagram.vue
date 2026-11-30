<script setup lang="ts">
import { List, Maximize2, X } from 'lucide-vue-next'
import { computed, nextTick, ref } from 'vue'

import ModalDialog from '@/components/ui/ModalDialog.vue'
import { t } from '@/i18n'
import type { GenUiNode } from '@/lib/genui'

import { diagramRelations, graphGeometry, sequenceGeometry } from './DiagramLayout'
import DiagramPresentation from './DiagramPresentation.vue'

const props = defineProps<{ node: GenUiNode<'flow' | 'architecture' | 'sequence' | 'tree' | 'dependency' | 'timeline'> }>()
const expanded = ref(false)
const textView = ref(false)
const opener = ref<HTMLButtonElement>()
const kind = computed(() => t(`genui.diagram.${props.node.type}`))
const name = computed(() => props.node.title?.trim() ? props.node.title : kind.value)
const layout = computed(() => {
  const node = props.node
  if (node.type === 'timeline') return
  const relations = diagramRelations(node)
  const geometry = node.type === 'sequence' ? sequenceGeometry(relations) : graphGeometry(relations, node.type)
  return { relations, geometry }
})

async function close(): Promise<void> {
  expanded.value = false
  // Also restore the opener after pointer activation on browsers that do not focus a
  // clicked button. Avoid stealing focus if another element has claimed it meanwhile.
  await nextTick()
  if (document.activeElement === document.body) opener.value?.focus({ preventScroll: true })
}
</script>

<template>
  <figure class="genui-diagram">
    <figcaption class="diagram-toolbar">
      <div class="diagram-title">
        <span class="diagram-kind">{{ kind }}</span>
        <strong v-if="node.title?.trim()" dir="auto">{{ node.title }}</strong>
      </div>
      <button
        v-if="layout?.geometry"
        type="button"
        class="vxs-icon-btn shrink-0"
        :aria-label="t('genui.diagram.textView')"
        :data-vxs-tooltip="t('genui.diagram.textView')"
        :aria-pressed="textView"
        @click="textView = !textView"
      >
        <List :size="18" aria-hidden="true" />
      </button>
      <button
        ref="opener"
        type="button"
        class="vxs-icon-btn shrink-0"
        :aria-label="t('genui.diagram.expand')"
        :data-vxs-tooltip="t('genui.diagram.expand')"
        aria-haspopup="dialog"
        @click="expanded = true"
      >
        <Maximize2 :size="18" aria-hidden="true" />
      </button>
    </figcaption>
    <DiagramPresentation :node="node" :name="name" :geometry="layout?.geometry" :relations="layout?.relations"
      :text-view="textView"
    />
  </figure>

  <ModalDialog v-if="expanded" :label="name" panel-class="w-[76rem]" instant @close="close">
    <div class="diagram-expanded">
      <header class="diagram-toolbar">
        <div class="diagram-title">
          <span class="diagram-kind">{{ kind }}</span>
          <h2 v-if="node.title?.trim()" dir="auto">{{ node.title }}</h2>
        </div>
        <button
          v-if="layout?.geometry"
          type="button"
          class="vxs-icon-btn shrink-0"
          :aria-label="t('genui.diagram.textView')"
          :data-vxs-tooltip="t('genui.diagram.textView')"
          :aria-pressed="textView"
          @click="textView = !textView"
        >
          <List :size="18" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="vxs-icon-btn shrink-0"
          :aria-label="t('genui.diagram.close')"
          :data-vxs-tooltip="t('genui.diagram.close')"
          @click="close"
        >
          <X :size="18" aria-hidden="true" />
        </button>
      </header>
      <DiagramPresentation :node="node" :name="name" :geometry="layout?.geometry" :relations="layout?.relations"
        :text-view="textView" expanded
      />
    </div>
  </ModalDialog>
</template>

<style scoped>
.genui-diagram {
  min-inline-size: 0;
  margin: 0;
  padding: var(--vxs-space-2);
  color: var(--vxs-text-primary);
  background: var(--vxs-bg-surface);
  border: 1px solid var(--vxs-border);
  border-radius: var(--vxs-radius-lg);
}

.diagram-expanded {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  padding: clamp(8px, 3vw, 24px);
  min-block-size: 0;
  max-block-size: min(82dvh, calc(100dvh - 3rem));
}

.diagram-toolbar {
  display: flex;
  align-items: start;
  gap: var(--vxs-space-1);
  padding-block-end: var(--vxs-space-2);
}

.diagram-title {
  display: grid;
  align-self: center;
  flex: 1;
  min-inline-size: 0;
  padding-inline-start: var(--vxs-space-2);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.diagram-title h2 { margin: 0; font-weight: 600; }
.diagram-kind {
  font-size: var(--vxs-text-small, 13px);
  font-weight: 600;
  color: var(--vxs-text-secondary);
}

.diagram-toolbar [aria-pressed='true'] {
  background: var(--vxs-control-primary-container);
  color: var(--vxs-control-on-primary-container);
}

@media (forced-colors: active) {
  .diagram-toolbar [aria-pressed='true'] { border-color: Highlight; }
}
</style>
