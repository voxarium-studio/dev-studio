<script setup lang="ts">
import { Check } from 'lucide-vue-next'
import { computed } from 'vue'

import { t } from '@/i18n'

import type { DiagramBox, DiagramGeometry, DiagramNode, DiagramRelations } from './DiagramLayout'
import { useGenUi } from './context'

const props = defineProps<{
  node: DiagramNode
  name: string
  expanded?: boolean
  textView: boolean
  geometry?: DiagramGeometry
  relations?: DiagramRelations
}>()

const state = useGenUi()
const selectable = computed(() => props.node.type !== 'sequence' && props.node.selectable === true)
const selected = computed(() => selectable.value ? state.getValue(props.node.id) : undefined)
const labels = computed(() => new Map(props.relations?.items.map(item => [item.id, item.label])))

function select(id: string): void {
  if (selectable.value) state.toggleSelection(props.node.id, id)
}

function boxStyle(box: DiagramBox) {
  return {
    insetInlineStart: `${box.x - box.width / 2}px`,
    top: `${box.y - box.height / 2}px`,
    width: `${box.width}px`, height: `${box.height}px`,
  }
}
</script>

<template>
  <div
    :class="['diagram-viewport', { 'diagram-viewport--expanded': expanded }]"
    role="region"
    :aria-label="name"
    tabindex="0"
  >
    <!-- Timeline is an ordered account, not a date axis. Display strings and order are authored. -->
    <ol v-if="node.type === 'timeline'" class="diagram-timeline">
      <li v-for="item in node.events" :key="item.id" class="diagram-event">
        <div class="diagram-event-card">
          <span class="diagram-when diagram-copy" dir="auto">{{ item.at }}</span>
          <button
            v-if="selectable"
            type="button"
            class="diagram-event-label diagram-select"
            :aria-pressed="selected === item.id"
            @click="select(item.id)"
          >
            <span class="diagram-copy" dir="auto">{{ item.label }}</span>
            <Check v-if="selected === item.id" :size="16" class="diagram-check" aria-hidden="true" />
          </button>
          <strong v-else class="diagram-event-label diagram-copy" dir="auto">{{ item.label }}</strong>
          <p v-if="item.detail !== undefined" class="diagram-event-detail diagram-copy" dir="auto">{{ item.detail }}</p>
        </div>
      </li>
    </ol>

    <div v-else-if="!textView && geometry" class="diagram-canvas" dir="ltr"
      :style="{ width: `${geometry.width}px`, height: `${geometry.height}px` }"
    >
      <svg :width="geometry.width" :height="geometry.height" class="diagram-wires" aria-hidden="true" focusable="false">
        <template v-if="geometry.lifelines">
          <line v-for="box in geometry.boxes" :key="box.id"
            :x1="box.x" :x2="box.x" :y1="geometry.lifelines.fromY" :y2="geometry.lifelines.toY"
            class="diagram-lifeline"
          />
        </template>
        <g v-for="edge in geometry.connectors" :key="edge.id">
          <polyline :points="edge.line" class="diagram-line" />
          <polygon v-if="edge.arrow" :points="edge.arrow" class="diagram-arrow" />
        </g>
      </svg>
      <template v-for="edge in geometry.connectors" :key="edge.id">
        <div v-if="edge.caption" class="diagram-caption" :style="boxStyle(edge.caption)" aria-hidden="true">
          <span class="diagram-copy diagram-clamp" dir="auto" :title="edge.caption.label">{{ edge.caption.label }}</span>
        </div>
      </template>
      <div :class="{ 'diagram-participants': geometry.lifelines }"
        :style="geometry.lifelines ? { height: `${geometry.lifelines.fromY}px` } : undefined"
      >
        <template v-for="item in geometry.boxes" :key="item.id">
          <button v-if="selectable" type="button" class="diagram-box diagram-select" :style="boxStyle(item)"
            :aria-pressed="selected === item.id" @click="select(item.id)"
          >
            <span class="diagram-copy diagram-clamp" dir="auto" :title="item.label">{{ item.label }}</span>
            <Check v-if="selected === item.id" :size="14" class="diagram-box-check" aria-hidden="true" />
          </button>
          <div v-else class="diagram-box" :style="boxStyle(item)">
            <span class="diagram-copy diagram-clamp" dir="auto" :title="item.label">{{ item.label }}</span>
          </div>
        </template>
      </div>
    </div>

    <!-- This is also the failure path for a valid graph the layout library cannot place.
         List all authored items (including isolated nodes), then every directed connection. -->
    <div v-else-if="relations" class="diagram-text">
      <ul class="diagram-item-list">
        <li v-for="item in relations.items" :key="item.id">
          <button v-if="selectable" type="button" class="diagram-item diagram-select"
            :aria-pressed="selected === item.id" @click="select(item.id)"
          >
            <span class="diagram-copy" dir="auto">{{ item.label }}</span>
            <Check v-if="selected === item.id" :size="14" class="diagram-check" aria-hidden="true" />
          </button>
          <span v-else class="diagram-item diagram-copy" dir="auto">{{ item.label }}</span>
        </li>
      </ul>
      <ol v-if="relations.connections.length" class="diagram-connections">
        <li v-for="edge in relations.connections" :key="edge.id" class="diagram-copy">
          {{ t('genui.diagram.connection', { from: labels.get(edge.from)!, to: labels.get(edge.to)! }) }}
          <span v-if="edge.label !== undefined" class="diagram-connection-caption" dir="auto">{{ edge.label }}</span>
        </li>
      </ol>
    </div>
  </div>
</template>

<style scoped>
.diagram-viewport {
  max-block-size: 17rem;
  min-inline-size: 0;
  overflow: auto;
  color: var(--vxs-text-primary);
  background: var(--vxs-bg-inset);
  border-radius: var(--vxs-radius-md);
  border: 1px solid var(--vxs-border);
  font-size: var(--vxs-text-small, 13px);
}

.diagram-viewport--expanded {
  max-block-size: none;
  min-block-size: 0;
  overscroll-behavior: contain;
}

.diagram-viewport:focus-visible,
.diagram-select:focus-visible {
  outline: 2px solid var(--vxs-control-primary);
  outline-offset: -2px;
}

.diagram-canvas {
  position: relative;
  margin-inline: auto;
}

.diagram-wires {
  position: absolute;
  inset: 0;
  max-inline-size: none;
  pointer-events: none;
}

.diagram-line,
.diagram-lifeline {
  fill: none;
  stroke: var(--vxs-border-strong);
  stroke-width: 1.5;
  stroke-linejoin: round;
}

.diagram-lifeline { stroke-dasharray: 4 5; }
.diagram-arrow { fill: var(--vxs-border-strong); }

.diagram-participants {
  position: sticky;
  inset-block-start: 0;
  background: var(--vxs-bg-inset);
}

.diagram-box,
.diagram-caption {
  position: absolute;
  display: grid;
  place-items: center;
  min-inline-size: 0;
  line-height: 1.25;
  text-align: center;
}

.diagram-box {
  padding: var(--vxs-space-2) var(--vxs-space-4);
  border: 1px solid var(--vxs-border-strong);
  border-radius: var(--vxs-radius-md);
  background: var(--vxs-bg-elevated);
  font-weight: 600;
}

.diagram-caption { padding-inline: var(--vxs-space-1); }
.diagram-caption .diagram-copy {
  padding-inline: var(--vxs-space-1);
  border-radius: var(--vxs-radius-sm);
  background: var(--vxs-bg-inset);
  color: var(--vxs-text-secondary);
}

.diagram-copy {
  min-inline-size: 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.diagram-clamp {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  overflow: hidden;
}

.diagram-select { cursor: pointer; }
.diagram-select:hover { background: var(--vxs-bg-hover); }
.diagram-select[aria-pressed='true'] {
  border-color: var(--vxs-control-primary);
  background: var(--vxs-control-primary-container);
  color: var(--vxs-control-on-primary-container);
}

.diagram-box[aria-pressed='true'] { padding-inline-end: var(--vxs-space-5); }
.diagram-box-check { position: absolute; inset-inline-end: var(--vxs-space-1); inset-block-start: var(--vxs-space-1); }
.diagram-check { flex-shrink: 0; }

.diagram-timeline,
.diagram-text { padding: var(--vxs-space-4); margin: 0; }

.diagram-timeline { list-style-type: none; }
.diagram-event {
  position: relative;
  margin-inline-start: var(--vxs-space-2);
  padding-inline-start: var(--vxs-space-5);
  padding-block: var(--vxs-space-1) var(--vxs-space-3);
  border-inline-start: 2px solid var(--vxs-border-strong);
}

.diagram-event::before {
  position: absolute;
  inset-inline-start: -6px;
  inset-block-start: var(--vxs-space-3);
  inline-size: 10px;
  block-size: 10px;
  border: 2px solid var(--vxs-control-primary);
  border-radius: var(--vxs-radius-pill);
  background: var(--vxs-bg-inset);
  content: '';
}

.diagram-event:last-child { padding-block-end: 0; border-inline-start-color: transparent; }
.diagram-event-card { display: grid; gap: var(--vxs-space-1); }
.diagram-when,
.diagram-event-detail { color: var(--vxs-text-secondary); }
.diagram-event-detail { margin: 0; }
.diagram-event-label { font-weight: 600; }

.diagram-item-list {
  display: flex;
  flex-wrap: wrap;
  gap: var(--vxs-space-2);
  list-style-type: none;
  padding: 0;
  margin: 0;
}

.diagram-item-list li { min-inline-size: 0; }
.diagram-item,
button.diagram-event-label {
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--vxs-space-2);
  min-block-size: 2.75rem;
  max-inline-size: 100%;
  justify-self: start;
  padding: var(--vxs-space-1) var(--vxs-space-2);
  text-align: start;
  border: 1px solid var(--vxs-border-strong);
  border-radius: var(--vxs-radius-sm);
  background: var(--vxs-bg-elevated);
}

.diagram-connections {
  margin: var(--vxs-space-3) 0 0;
  padding-inline-start: var(--vxs-space-5);
  list-style-type: decimal;
}

.diagram-connections li + li { margin-block-start: var(--vxs-space-2); }
.diagram-connection-caption { display: block; color: var(--vxs-text-secondary); }

@media (forced-colors: active) {
  .diagram-arrow { fill: CanvasText; }
  .diagram-line, .diagram-lifeline { stroke: CanvasText; }
  .diagram-viewport:focus-visible, .diagram-select:focus-visible { outline-color: Highlight; }
  .diagram-select[aria-pressed='true'] { border-color: Highlight; }
  .diagram-event:last-child { border-inline-start-style: none; padding-inline-start: calc(var(--vxs-space-5) + 2px); }
}
</style>
