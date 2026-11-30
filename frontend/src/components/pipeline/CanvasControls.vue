<script setup lang="ts">
/** Host controls for Vue Flow (§6.3, §7); the canvas still owns navigation and editing. */
import { Panel, PanelPosition, useVueFlow } from '@vue-flow/core'
import { Lock, LockOpen, Maximize, Minus, Plus } from 'lucide-vue-next'
import { computed } from 'vue'

import { t } from '@/i18n'

defineProps<{ compact?: boolean }>()

const {
  nodesDraggable, nodesConnectable, elementsSelectable, setInteractive,
  zoomIn, zoomOut, fitView, viewport, minZoom, maxZoom,
} = useVueFlow()
const locked = computed(() => !(nodesDraggable.value || nodesConnectable.value || elementsSelectable.value))
</script>

<template>
  <Panel
    :position="compact ? PanelPosition.TopLeft : PanelPosition.BottomLeft"
    class="vxs-menu flex gap-0.5 p-1"
    :class="compact ? 'flex-row' : 'flex-col'"
    role="group"
    :aria-label="t('pipelines.editor.canvasControls')"
  >
    <button
      type="button"
      class="vxs-icon-btn vxs-icon-btn--compact"
      :data-vxs-tooltip="t('pipelines.editor.zoomIn')"
      :aria-label="t('pipelines.editor.zoomIn')"
      :disabled="viewport.zoom >= maxZoom"
      @click="zoomIn()"
    ><Plus class="size-3.5" aria-hidden="true" /></button>
    <button
      type="button"
      class="vxs-icon-btn vxs-icon-btn--compact"
      :data-vxs-tooltip="t('pipelines.editor.zoomOut')"
      :aria-label="t('pipelines.editor.zoomOut')"
      :disabled="viewport.zoom <= minZoom"
      @click="zoomOut()"
    ><Minus class="size-3.5" aria-hidden="true" /></button>
    <button
      type="button"
      class="vxs-icon-btn vxs-icon-btn--compact"
      :data-vxs-tooltip="t('pipelines.editor.fitView')"
      :aria-label="t('pipelines.editor.fitView')"
      @click="fitView()"
    ><Maximize class="size-3.5" aria-hidden="true" /></button>
    <button
      type="button"
      class="vxs-icon-btn vxs-icon-btn--compact"
      :data-vxs-tooltip="t('pipelines.editor.lockCanvas')"
      :aria-label="t('pipelines.editor.lockCanvas')"
      :aria-pressed="locked"
      @click="setInteractive(locked)"
    >
      <Lock v-if="locked" class="size-3.5" aria-hidden="true" />
      <LockOpen v-else class="size-3.5" aria-hidden="true" />
    </button>
  </Panel>
</template>
