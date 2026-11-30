<script setup lang="ts">
import { computed, useId } from 'vue'

import { t } from '@/i18n'
import type { GenUiCell, GenUiNode } from '@/lib/genui'

import { useGenUi } from './context'
import { useGenUiNumber } from './DataNumber'

type DataView = 'progress' | 'metric' | 'table'

const props = defineProps<{ node: GenUiNode<DataView> }>()
const { getValue, toggleSelection } = useGenUi()
const id = useId()
const format = useGenUiNumber()
const progressText = computed(() => {
  const node = props.node
  return node.type === 'progress'
    ? t('genui.progressOf', { value: format(node.value), max: format(node.max) }) : undefined
})
const selected = computed(() => props.node.type === 'table' && props.node.selectable
  ? getValue(props.node.id) : undefined)

function text(cell: GenUiCell) {
  if (typeof cell === 'number') return format(cell)
  if (cell === null) return t('genui.cellNull')
  if (typeof cell === 'boolean') return t(cell ? 'genui.cellTrue' : 'genui.cellFalse')
  return cell
}
</script>

<template>
  <div v-if="node.type === 'progress'" class="genui-progress">
    <div class="genui-progress__caption">
      <label :for="id">{{ node.label }}</label>
      <span class="genui-data-number" aria-hidden="true">{{ progressText }}</span>
    </div>
    <progress
      :id="id"
      :value="node.value"
      :max="node.max"
      :aria-valuetext="progressText"
    />
  </div>

  <dl v-else-if="node.type === 'metric'" class="genui-metric">
    <dt>{{ node.label }}</dt>
    <dd class="genui-metric__readout">
      <strong class="genui-data-number">{{ format(node.value) }}</strong>
      <span v-if="node.unit" class="genui-metric__unit">{{ node.unit }}</span>
    </dd>
    <dd v-if="node.delta !== undefined" class="genui-metric__delta genui-data-number">{{
      t('genui.metricDelta', { value: format(node.delta, true) })
    }}</dd>
  </dl>

  <div
    v-else-if="node.type === 'table'"
    :aria-labelledby="id"
    class="genui-table-scroll"
    role="region"
    tabindex="0"
  >
    <table class="genui-table">
      <caption :id="id" :class="{ 'sr-only': !node.title }">{{ node.title ?? t('genui.tableLabel') }}</caption>
      <thead>
        <tr>
          <th v-for="column in node.columns" :key="column.id" scope="col">{{ column.label }}</th>
          <th v-if="node.selectable" scope="col">{{ t('genui.tableSelection') }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-if="!node.rows.length">
          <td :colspan="node.columns.length + (node.selectable ? 1 : 0)" class="genui-table__empty">{{
            t('genui.tableEmpty')
          }}</td>
        </tr>
        <tr
          v-for="(row, rowIndex) in node.rows"
          :key="row.id"
          :class="{ 'genui-table__selected': selected === row.id }"
        >
          <td
            v-for="(cell, columnIndex) in row.cells"
            :key="node.columns[columnIndex].id"
            :class="{ 'genui-data-number': typeof cell === 'number' }"
          >{{ text(cell) }}</td>
          <td v-if="node.selectable" class="genui-table__action">
            <button
              :aria-label="t('genui.tableSelectRow', { row: format(rowIndex + 1) })"
              :aria-pressed="selected === row.id"
              class="vxs-chip"
              type="button"
              @click="toggleSelection(node.id, row.id)"
            >
              <svg
                aria-hidden="true"
                :class="{ 'genui-table__check--visible': selected === row.id }"
                class="genui-table__check"
                viewBox="0 0 16 16"
                width="16"
                height="16"
                fill="none"
              >
                <path d="m3 8 3 3 7-7" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
              </svg>
              {{ t('genui.tableSelect') }}
            </button>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.genui-progress,
.genui-metric {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--vxs-space-1);
}

.genui-progress__caption,
.genui-metric__readout {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--vxs-space-1) var(--vxs-space-2);
}

.genui-progress__caption { justify-content: space-between; }

.genui-progress label,
.genui-metric dt {
  font-weight: 600;
}

.genui-data-number { font-variant-numeric: tabular-nums; }

.genui-progress progress {
  display: block;
  inline-size: 100%;
  block-size: var(--vxs-space-2);
  border: 0;
  border-radius: var(--vxs-radius-pill);
  accent-color: var(--vxs-control-primary);
}

.genui-progress progress::-webkit-progress-bar {
  border-radius: var(--vxs-radius-pill);
  background: var(--vxs-bg-elevated);
  box-shadow: inset 0 0 0 1px var(--vxs-border);
}

.genui-progress progress::-webkit-progress-value {
  border-radius: var(--vxs-radius-pill);
  background: var(--vxs-control-primary);
}

.genui-metric,
.genui-metric dd { margin: 0; }

.genui-metric {
  min-inline-size: 0;
  padding: var(--vxs-space-3);
  border: 1px solid var(--vxs-border);
  border-radius: var(--vxs-radius-md);
  background: var(--vxs-bg-inset);
}

.genui-metric__readout strong {
  font: var(--md-sys-typescale-title-medium-weight) var(--md-sys-typescale-title-medium-size) /
    var(--md-sys-typescale-title-medium-line-height) var(--md-sys-typescale-title-medium-font);
  font-variant-numeric: inherit;
}

.genui-metric__unit,
.genui-metric__delta,
.genui-progress__caption > span {
  color: var(--vxs-text-secondary);
}

.genui-metric__delta {
  font-size: var(--vxs-text-small);
}

.genui-table-scroll {
  max-inline-size: 100%;
  overflow-x: auto;
  border: 1px solid var(--vxs-border);
  border-radius: var(--vxs-radius-lg);
  background: var(--vxs-bg-inset);
}

.genui-table {
  display: table;
  inline-size: 100%;
  margin: 0;
  border-collapse: collapse;
  font-size: var(--vxs-text-size);
}

.genui-table caption {
  padding: var(--vxs-space-2) var(--vxs-space-3);
  font-weight: 600;
  text-align: start;
}

.genui-table :is(th, td) {
  min-inline-size: 7ch;
  max-inline-size: 32ch;
  padding: var(--vxs-space-2) var(--vxs-space-3);
  text-align: start;
  white-space: pre-wrap;
}

.genui-table th {
  color: var(--vxs-text-primary);
  background: var(--vxs-bg-elevated);
  font-weight: 600;
}

.genui-table td { border-block-start: 1px solid var(--vxs-border); }

.genui-table td.genui-table__empty { color: var(--vxs-text-secondary); }

.genui-table td.genui-table__action {
  inline-size: 1%;
  white-space: nowrap;
}

.genui-table__check { visibility: hidden; }
.genui-table__check--visible { visibility: visible; }

.genui-table__selected {
  color: var(--vxs-text-on-accent-container);
  background: var(--vxs-bg-active);
}

@media (forced-colors: active) {
  .genui-progress progress::-webkit-progress-bar {
    border: 1px solid CanvasText;
    background: Canvas;
  }

  .genui-progress progress::-webkit-progress-value {
    forced-color-adjust: none;
    background: Highlight;
  }
}
</style>
