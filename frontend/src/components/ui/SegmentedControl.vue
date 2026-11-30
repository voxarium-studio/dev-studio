<script setup lang="ts" generic="T extends string">
/**
 * A row of mutually exclusive choices, for the settings that are one of three or four
 * words (spec §7's knobs). A `<select>` hides the alternatives behind a click; when the
 * whole set fits on one line, showing it is the better answer.
 */
import { Check } from 'lucide-vue-next'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, type CSSProperties } from 'vue'

import type { Choice } from '@/lib/appearance'

const props = defineProps<{
  options: readonly Choice<T>[]
  modelValue: T
  disabled?: boolean
  /** A transient async lock: block activation without blurring the focused radio. */
  pending?: boolean
}>()
const emit = defineEmits<{ 'update:modelValue': [T] }>()

const group = ref<HTMLElement | null>(null)
const tabStop = computed(() => props.options.find(option => option.value === props.modelValue)?.value
  ?? props.options[0]?.value)

function select(value: T): void {
  if (!props.disabled && !props.pending) emit('update:modelValue', value)
}

function onKeydown(event: KeyboardEvent): void {
  if (props.disabled || event.altKey || event.ctrlKey || event.metaKey || !group.value) return
  const radios = [...group.value.querySelectorAll<HTMLButtonElement>('button[role="radio"]:enabled')]
  const from = radios.indexOf(event.target as HTMLButtonElement)
  if (from < 0) return
  let to: number
  switch (event.key) {
    case 'ArrowRight':
    case 'ArrowDown': to = (from + 1) % radios.length; break
    case 'ArrowLeft':
    case 'ArrowUp': to = (from - 1 + radios.length) % radios.length; break
    case 'Home': to = 0; break
    case 'End': to = radios.length - 1; break
    default: return
  }
  event.preventDefault()
  if (props.pending) return
  radios[to]?.focus({ preventScroll: true })
  const option = props.options[to]
  if (option && option.value !== props.modelValue) select(option.value)
}

/**
 * Where the checked option sits, as four custom properties on the group — so the stylesheet
 * can draw one thumb *under* the options and slide it between them (`base.css`, the motion
 * section): the switcher is one raised piece that moves, not two buttons swapping colour.
 * Level 3 of the styling rules, a subtree scoped by an inline property, because the options
 * are as wide as their words, so the geometry can only be measured, and this is the one
 * component that knows which option is checked. The group is `relative`, which makes
 * `offsetLeft` its own coordinate. `data-thumb` arrives with the first measurement, and the
 * thumb is not drawn before it, so nothing slides in from zero on mount.
 *
 * Re-measured when the value changes (after the DOM has moved `aria-checked`) and whenever
 * the group's size does — which is any option's width changing, a font arriving included.
 */
const thumb = ref<CSSProperties | null>(null)

function measure(): void {
  const checked = group.value?.querySelector<HTMLElement>('[aria-checked="true"]')
  if (!checked) {
    thumb.value = null
    return
  }
  thumb.value = {
    '--vxs-thumb-x': `${checked.offsetLeft}px`,
    '--vxs-thumb-y': `${checked.offsetTop}px`,
    '--vxs-thumb-w': `${checked.offsetWidth}px`,
    '--vxs-thumb-h': `${checked.offsetHeight}px`,
  }
}

watch(
  () => props.modelValue,
  () => void nextTick(measure),
)

let observer: ResizeObserver | null = null

onMounted(() => {
  measure()
  if (typeof ResizeObserver === 'undefined' || !group.value) return
  observer = new ResizeObserver(measure)
  observer.observe(group.value)
})

onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <!-- `vxs-segmented` draws the rest (`base.css`): the well of the canvas grey, the raised
       checked option, and the thumb that carries the raise from one option to the next. -->
  <div
    ref="group"
    class="vxs-segmented"
    role="radiogroup"
    :aria-busy="pending || undefined"
    :style="thumb ?? undefined"
    :data-thumb="thumb ? '' : undefined"
    @keydown="onKeydown"
  >
    <button
      v-for="option in options"
      :key="option.value"
      type="button"
      role="radio"
      :aria-checked="option.value === modelValue"
      class="whitespace-nowrap"
      :tabindex="option.value === tabStop ? 0 : -1"
      :data-vxs-tooltip="option.hint"
      :disabled="disabled"
      :aria-disabled="pending || undefined"
      @click="select(option.value)"
    >
      <Check class="size-3.5 shrink-0" :class="{ invisible: option.value !== modelValue }" aria-hidden="true" />
      {{ option.label }}
    </button>
  </div>
</template>
