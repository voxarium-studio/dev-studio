<script setup lang="ts">
import { useElementSize } from '@vueuse/core'
import { computed, ref, useId, watch } from 'vue'

import { locale, t } from '@/i18n'
import type { GenUiNode } from '@/lib/genui'

import {
  cartesianGeometry, CHART_HEIGHT, CHART_LEFT, isRadial, radialGeometry, RADIAL_SIZE,
  type ChartMark,
} from './ChartGeometry'
import { useGenUi } from './context'

const props = defineProps<{ node: GenUiNode<'bar' | 'line' | 'area' | 'scatter' | 'pie' | 'donut'> }>()
const context = useGenUi()
const id = useId()
const plot = ref<HTMLElement | null>(null)
const { width: measured } = useElementSize(plot)
const width = computed(() => Math.max(232, Math.round(measured.value || 560)))
const radial = computed(() => isRadial(props.node) ? props.node : null)
const cartesian = computed(() => isRadial(props.node) ? null : props.node)
const selectable = computed(() => radial.value?.selectable === true)
const selected = computed(() => selectable.value ? context.getValue(props.node.id) : null)

const axes = computed(() => cartesian.value && cartesianGeometry(cartesian.value, width.value))
const slices = computed(() => radial.value ? radialGeometry(radial.value) : [])
const hidden = ref(new Set<string>())
const visible = computed(() => axes.value?.series.filter(series => !hidden.value.has(series.id)) ?? [])
const marks = computed<ChartMark[]>(() => axes.value ? visible.value.flatMap(series => series.marks) : slices.value)
const hoverKey = ref<string | null>(null)
const focusKey = ref<string | null>(null)
const pinnedKey = ref<string | null>(null)
const legendItem = ref<string | null>(null)
const plotFocused = ref(false)
const active = computed(() => {
  for (const key of [hoverKey.value, focusKey.value, pinnedKey.value]) {
    const mark = key === null ? undefined : marks.value.find(entry => entry.key === key)
    if (mark) return mark
  }
  return marks.value.find(entry => entry.item === legendItem.value)
})

watch(() => props.node, () => {
  hidden.value = new Set()
  hoverKey.value = focusKey.value = pinnedKey.value = legendItem.value = null
})

function toggleSeries(id: string): void {
  const next = new Set(hidden.value)
  if (!next.delete(id)) next.add(id)
  hidden.value = next
}

function inspect(mark: ChartMark): void {
  if (mark.kind === 'slice' && selectable.value) {
    context.toggleSelection(props.node.id, mark.item)
  } else {
    pinnedKey.value = pinnedKey.value === mark.key ? null : mark.key
  }
}

function move(step: number | 'first' | 'last'): void {
  const list = marks.value
  if (!list.length) return
  const current = list.findIndex(entry => entry.key === focusKey.value)
  const next = step === 'first' ? 0 : step === 'last' ? list.length - 1
    : current < 0 ? (step > 0 ? 0 : list.length - 1)
    : (current + step + list.length) % list.length
  hoverKey.value = null
  focusKey.value = list[next]!.key
}

function onPlotKey(event: KeyboardEvent): void {
  if (event.altKey || event.ctrlKey || event.metaKey) return
  switch (event.key) {
    case 'ArrowRight': case 'ArrowDown': move(1); break
    case 'ArrowLeft': case 'ArrowUp': move(-1); break
    case 'Home': move('first'); break
    case 'End': move('last'); break
    case 'Escape':
      hoverKey.value = focusKey.value = pinnedKey.value = null
      return
    case 'Enter': case ' ': {
      const focused = marks.value.find(mark => mark.key === focusKey.value)
      if (!selectable.value || !focused) return
      hoverKey.value = null
      if (!event.repeat) inspect(focused)
      break
    }
    default: return
  }
  event.preventDefault()
}

const numericFormat = computed(() => new Intl.NumberFormat(locale.value, { maximumSignificantDigits: 21 }))
const axisFormat = computed(() => new Intl.NumberFormat(locale.value, { maximumSignificantDigits: 5 }))
const smallFormat = computed(() => new Intl.NumberFormat(locale.value, {
  notation: 'scientific', maximumSignificantDigits: 21,
}))
const axisScientific = computed(() => new Intl.NumberFormat(locale.value, {
  notation: 'scientific', maximumSignificantDigits: 4,
}))
const shareFormat = computed(() => new Intl.NumberFormat(locale.value, {
  style: 'percent', maximumSignificantDigits: 3,
}))

function valueText(value: number | string): string {
  if (typeof value === 'string') return value
  return ((value !== 0 && Math.abs(value) < 0.001) ? smallFormat.value : numericFormat.value).format(value)
}

function tickText(value: number | string): string {
  if (typeof value === 'string') {
    const characters = Array.from(value)
    return characters.length > 10 ? characters.slice(0, 9).join('') + '…' : value
  }
  const magnitude = Math.abs(value)
  return (magnitude >= 10000 || (magnitude > 0 && magnitude < 0.01) ? axisScientific.value : axisFormat.value)
    .format(value)
}

const palette = ['primary', 'blue', 'amber', 'pink', 'green', 'red', 'cyan', 'tertiary'] as const
const colorClass = (index: number) => `chart-ink--${palette[index % palette.length]}`
const dash = (index: number) => index % 4 === 0 ? undefined : ['6 3', '2 3', '8 3 2 3'][index % 4 - 1]

const chartName = computed(() => t(`genui.chart.type.${props.node.type}`))
</script>

<template>
  <figure class="genui-chart">
    <figcaption v-if="node.title" class="genui-chart__title" dir="auto">{{ node.title }}</figcaption>
    <p :id="`${id}-hint`" class="sr-only">
      {{ t(selectable ? 'genui.chart.navigateSelect' : 'genui.chart.navigate') }}
    </p>

    <div
      ref="plot"
      class="genui-chart__plot"
      role="group"
      :aria-label="node.title ? t('genui.chart.named', { title: node.title, type: chartName }) : chartName"
      :aria-describedby="`${id}-hint`"
      tabindex="0"
      @focus="plotFocused = true; move('first')"
      @blur="plotFocused = false; focusKey = null"
      @pointerleave="hoverKey = null"
      @keydown="onPlotKey"
    >
      <svg
        v-if="axes"
        class="genui-chart__cartesian"
        :height="CHART_HEIGHT"
        :viewBox="`0 0 ${width} ${CHART_HEIGHT}`"
        aria-hidden="true"
        focusable="false"
      >
        <g class="genui-chart__grid">
          <path v-for="tick in axes.yTicks" :key="tick.value" :d="`M${CHART_LEFT} ${tick.position}H${axes.right}`" />
        </g>
        <path
          class="genui-chart__baseline"
          :d="`M${CHART_LEFT} ${axes.top}V${axes.bottom}H${axes.right}M${CHART_LEFT} ${axes.baseline}H${axes.right}`"
        />
        <g class="genui-chart__ticks">
          <text
            v-for="tick in axes.yTicks"
            :key="tick.value"
            :x="CHART_LEFT - 7"
            :y="tick.position + 4"
            text-anchor="end"
          >{{ tickText(tick.value) }}</text>
          <text
            v-for="tick in axes.xTicks"
            :key="tick.value"
            :x="Math.max(28, Math.min(width - 28, tick.position))"
            :y="axes.bottom + 17"
            text-anchor="middle"
          >{{ tickText(tick.value) }}</text>
        </g>
        <g v-for="series in visible" :key="series.id" :class="colorClass(series.color)">
          <path v-if="series.areaPath" class="genui-chart__area" :d="series.areaPath" />
          <path v-if="series.linePath" class="genui-chart__line" :d="series.linePath" :stroke-dasharray="dash(series.color)" />
          <g
            v-for="mark in series.marks"
            :key="mark.key"
            class="genui-chart__mark"
            :class="{ 'is-active': active?.key === mark.key }"
            @pointerenter="hoverKey = mark.key"
            @pointerleave="hoverKey = null"
            @click="inspect(mark)"
          >
            <rect
              v-if="mark.bar && mark.bar.height > 0"
              class="genui-chart__bar"
              :x="mark.bar.x"
              :y="mark.bar.y"
              :width="mark.bar.width"
              :height="mark.bar.height"
            />
            <circle v-else class="genui-chart__point" :cx="mark.px" :cy="mark.py" :r="active?.key === mark.key ? 5 : 3" />
            <circle v-if="!mark.bar || mark.bar.height === 0" class="genui-chart__hit" :cx="mark.px" :cy="mark.py" r="8" />
          </g>
        </g>
        <circle
          v-if="active?.kind === 'point'"
          class="genui-chart__indicator"
          :cx="active.px"
          :cy="active.py"
          r="6"
        />
      </svg>

      <svg
        v-else
        class="genui-chart__radial"
        :viewBox="`${-RADIAL_SIZE / 2} ${-RADIAL_SIZE / 2} ${RADIAL_SIZE} ${RADIAL_SIZE}`"
        aria-hidden="true"
        focusable="false"
      >
        <path
          v-for="slice in slices.filter(mark => mark.path)"
          :key="slice.key"
          class="genui-chart__slice"
          :class="[colorClass(slice.color), { 'is-active': active?.key === slice.key, 'is-selected': selected === slice.item }]"
          :d="slice.path"
          @pointerenter="hoverKey = slice.key"
          @pointerleave="hoverKey = null"
          @click="inspect(slice)"
        />
      </svg>
    </div>

    <div v-if="cartesian && (cartesian.xLabel || cartesian.yLabel)" class="genui-chart__axis-labels">
      <span v-if="cartesian.xLabel">{{ t('genui.chart.xAxis', { label: cartesian.xLabel }) }}</span>
      <span v-if="cartesian.yLabel">{{ t('genui.chart.yAxis', { label: cartesian.yLabel }) }}</span>
    </div>

    <!-- A stable, non-overlapping tooltip. The same readout serves hover, focus
         and touch; only keyboard interactions are announced as live updates. -->
    <div class="genui-chart__readout" :aria-live="plotFocused ? 'polite' : 'off'" aria-atomic="true">
      <p v-if="active?.kind === 'point'">
        <bdi>{{ active.label }}</bdi> · <bdi>{{ valueText(active.x) }}</bdi> · <strong>{{ valueText(active.value) }}</strong>
      </p>
      <p v-else-if="active?.kind === 'slice'">
        <bdi>{{ active.label }}</bdi> · <strong>{{ valueText(active.value) }}</strong> · {{ shareFormat.format(active.share) }}
      </p>
      <p v-else-if="axes && !visible.length">{{ t('genui.chart.noVisibleSeries') }}</p>
    </div>

    <ul class="genui-chart__legend" :aria-label="t('genui.chart.legend')">
      <li v-for="(series, index) in cartesian?.series ?? []" :key="series.id">
        <button
          type="button"
          class="vxs-chip genui-chart__legend-button"
          :aria-pressed="!hidden.has(series.id)"
          @focus="legendItem = series.id"
          @blur="legendItem = null"
          @click="toggleSeries(series.id)"
        >
          <span class="genui-chart__swatch" :class="colorClass(index)" aria-hidden="true" />
          <bdi>{{ series.label }}</bdi>
        </button>
      </li>
      <li v-for="slice in slices" :key="slice.key">
        <button
          type="button"
          class="vxs-chip genui-chart__legend-button"
          :aria-label="t('genui.chart.sliceLegend', {
            label: slice.label, value: valueText(slice.value), share: shareFormat.format(slice.share),
          })"
          :aria-pressed="selectable ? selected === slice.item : pinnedKey === slice.key"
          @focus="legendItem = slice.item"
          @blur="legendItem = null"
          @pointerenter="hoverKey = slice.key"
          @pointerleave="hoverKey = null"
          @click="inspect(slice)"
        >
          <span class="genui-chart__swatch" :class="colorClass(slice.color)" aria-hidden="true" />
          <bdi>{{ slice.label }}</bdi>
          <span class="genui-chart__share">{{ shareFormat.format(slice.share) }}</span>
        </button>
      </li>
    </ul>

    <details class="genui-chart__details">
      <summary>{{ t('genui.chart.data') }}</summary>
      <div class="genui-chart__table-wrap" role="region" :aria-label="t('genui.chart.data')" tabindex="0">
        <table>
          <caption class="sr-only">{{ node.title ?? chartName }}</caption>
          <thead v-if="cartesian">
            <tr>
              <th scope="col">{{ t('genui.chart.series') }}</th>
              <th scope="col">{{ cartesian.xLabel ?? t('genui.chart.x') }}</th>
              <th scope="col">{{ cartesian.yLabel ?? t('genui.chart.y') }}</th>
            </tr>
          </thead>
          <thead v-else>
            <tr>
              <th scope="col">{{ t('genui.chart.slice') }}</th>
              <th scope="col">{{ t('genui.chart.value') }}</th>
              <th scope="col">{{ t('genui.chart.share') }}</th>
            </tr>
          </thead>
          <tbody v-for="series in cartesian?.series ?? []" :key="series.id">
            <tr v-for="(point, index) in series.points" :key="index">
              <th scope="row"><bdi>{{ series.label }}</bdi></th>
              <td><bdi>{{ valueText(point.x) }}</bdi></td>
              <td>{{ valueText(point.y) }}</td>
            </tr>
          </tbody>
          <tbody v-if="radial">
            <tr v-for="slice in slices" :key="slice.key">
              <th scope="row"><bdi>{{ slice.label }}</bdi></th>
              <td>{{ valueText(slice.value) }}</td>
              <td>{{ shareFormat.format(slice.share) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </details>
  </figure>
</template>

<style scoped>
.genui-chart {
  min-inline-size: 0;
  margin: 0;
  padding: var(--vxs-space-3);
  border: 1px solid var(--vxs-border);
  border-radius: var(--vxs-radius-md);
  background: var(--vxs-bg-inset);
  color: var(--vxs-text-primary);
  overflow-wrap: anywhere;
}
.genui-chart__title { margin-block-end: var(--vxs-space-2); font-weight: 600; }
.genui-chart__plot { border-radius: var(--vxs-radius-md); }
.genui-chart__cartesian,
.genui-chart__radial { display: block; inline-size: 100%; margin-inline: auto; }
.genui-chart__radial { max-inline-size: 208px; }
.genui-chart__grid { stroke: var(--vxs-border); }
.genui-chart__baseline { stroke: var(--vxs-border-strong); fill: none; }
.genui-chart__ticks {
  fill: var(--vxs-text-secondary);
  font-size: var(--md-sys-typescale-label-small-size);
  font-variant-numeric: tabular-nums;
}
.chart-ink--primary { --chart-ink: var(--vxs-control-primary); }
.chart-ink--blue { --chart-ink: var(--vxs-status-info, var(--vxs-blue)); }
.chart-ink--amber { --chart-ink: var(--vxs-warning); }
.chart-ink--pink { --chart-ink: var(--vxs-pink); }
.chart-ink--green { --chart-ink: var(--vxs-success); }
.chart-ink--red { --chart-ink: var(--vxs-danger); }
.chart-ink--cyan { --chart-ink: var(--vxs-cyan); }
.chart-ink--tertiary { --chart-ink: var(--md-sys-color-tertiary); }
.genui-chart__line { fill: none; stroke: var(--chart-ink); stroke-width: 2; stroke-linejoin: round; }
.genui-chart__bar, .genui-chart__area, .genui-chart__point, .genui-chart__slice { fill: var(--chart-ink); }
.genui-chart__area { opacity: 0.22; pointer-events: none; }
.genui-chart__point, .genui-chart__slice { stroke: var(--vxs-bg-inset); stroke-width: 1.5; }
.genui-chart__hit { fill: transparent; }
.genui-chart__mark, .genui-chart__slice { cursor: pointer; }
.genui-chart__indicator { fill: none; stroke: var(--vxs-text-primary); stroke-width: 1.5; pointer-events: none; }
.genui-chart__slice.is-active, .genui-chart__slice.is-selected {
  stroke: var(--vxs-text-primary);
  stroke-width: 2;
  paint-order: fill stroke;
}
.genui-chart__slice.is-selected { stroke-width: 3; stroke-dasharray: 4 2; }
.genui-chart__axis-labels, .genui-chart__legend {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--vxs-space-2);
}
.genui-chart__axis-labels { justify-content: center; }
.genui-chart__axis-labels, .genui-chart__readout, .genui-chart__details {
  font-size: var(--md-sys-typescale-body-small-size);
  color: var(--vxs-text-secondary);
}
.genui-chart__readout { min-block-size: 1.5em; margin-block: var(--vxs-space-1); }
.genui-chart__readout strong { color: var(--vxs-text-primary); }
.genui-chart__legend { list-style: none; padding: 0; margin: 0; }
.genui-chart__legend li { min-inline-size: 0; max-inline-size: 100%; }
.genui-chart__legend-button {
  min-block-size: var(--vxs-control-compact);
  max-inline-size: 100%;
  padding-inline: var(--vxs-space-2);
  border-color: var(--vxs-border);
  text-align: start;
  white-space: normal;
  overflow-wrap: anywhere;
}
.genui-chart__legend-button[aria-pressed=true] {
  color: var(--vxs-text-primary);
  border-color: var(--vxs-border-strong);
  background-color: var(--vxs-bg-active);
}
.genui-chart__legend-button:hover { border-color: var(--vxs-control-primary); }
.genui-chart__swatch { flex: none; inline-size: 0.7em; block-size: 0.7em; border-radius: 50%; background: var(--chart-ink); }
.genui-chart__share { font-variant-numeric: tabular-nums; }
.genui-chart__details { margin-block-start: var(--vxs-space-2); }
.genui-chart__details summary { cursor: pointer; min-block-size: var(--vxs-control-compact); align-content: center; }
.genui-chart__table-wrap { max-block-size: 20rem; overflow: auto; }
.genui-chart__table-wrap table { inline-size: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
.genui-chart__table-wrap :is(th, td) { padding: var(--vxs-space-1) var(--vxs-space-2); text-align: start; border-block-end: 1px solid var(--vxs-border); }
.genui-chart__table-wrap th { color: var(--vxs-text-primary); }

@media (forced-colors: active) {
  .genui-chart__bar, .genui-chart__point, .genui-chart__slice { fill: CanvasText; stroke: Canvas; }
  .genui-chart__line, .genui-chart__indicator { stroke: CanvasText; }
  .genui-chart__slice.is-active, .genui-chart__slice.is-selected { stroke: Highlight; }
  .genui-chart__swatch { background: CanvasText; }
  .genui-chart__legend-button[aria-pressed=true] { border-color: Highlight; }
}
</style>
