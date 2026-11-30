<script setup lang="ts">
import { computed, useId } from 'vue'

import { t } from '@/i18n'
import type { GenUiNode } from '@/lib/genui'

import { useGenUi } from './context'
import { useGenUiNumber } from './DataNumber'

type Control = 'button' | 'slider' | 'checkbox' | 'radio' | 'select' | 'input' | 'calculator'

const props = defineProps<{ node: GenUiNode<Control> }>()
const { activate, calculate, getValue, setValue, canSuggestMessage } = useGenUi()
const id = useId()
const format = useGenUiNumber()
const value = computed(() => getValue(props.node.id))
const slider = computed(() => typeof value.value === 'number' ? value.value : 0)
const choice = computed({
  get: () => typeof value.value === 'string' ? value.value : '',
  set: (next: string) => { setValue(props.node.id, next === '' ? null : next) },
})
const checked = computed({
  get: () => value.value === true,
  set: (next: boolean) => { setValue(props.node.id, next) },
})
const edited = computed({
  get: () => typeof value.value === 'string' ? value.value : '',
  set: (next: string) => { setValue(props.node.id, next) },
})
const result = computed(() => props.node.type === 'calculator' ? calculate(props.node.id) : undefined)

function updateSlider(event: Event) {
  const input = event.currentTarget as HTMLInputElement
  if (!setValue(props.node.id, input.valueAsNumber)) input.valueAsNumber = slider.value
}
</script>

<template>
  <button
    v-if="node.type === 'button'"
    :class="node.action.kind === 'reset' ? 'vxs-btn--outlined' : 'vxs-btn--tonal'"
    class="vxs-btn genui-button"
    type="button"
    :disabled="node.action.kind === 'suggest-message' && !canSuggestMessage()"
    @click="activate(node.id, $event)"
  >{{ node.label }}</button>

  <div v-else-if="node.type === 'slider'" class="genui-control genui-slider">
    <div class="genui-slider__caption">
      <label :for="id">{{ node.label }}</label>
      <span class="genui-number" aria-hidden="true">{{ format(slider) }}</span>
    </div>
    <input
      :id="id"
      :min="node.min"
      :max="node.max"
      :step="node.step"
      :value="slider"
      :aria-valuetext="format(slider)"
      type="range"
      @input="updateSlider"
    >
  </div>

  <label v-else-if="node.type === 'checkbox'" class="genui-check">
    <input v-model="checked" type="checkbox">
    <span>{{ node.label }}</span>
  </label>

  <fieldset v-else-if="node.type === 'radio'" class="genui-control genui-radio">
    <legend>{{ node.label }}</legend>
    <label v-for="option in node.options" :key="option.id" class="genui-check">
      <input v-model="choice" :name="id" :value="option.id" type="radio">
      <span>{{ option.label }}</span>
    </label>
  </fieldset>

  <div v-else-if="node.type === 'select'" class="genui-control">
    <label :for="id">{{ node.label }}</label>
    <select :id="id" v-model="choice" class="vxs-field">
      <option value="">{{ t('genui.noSelection') }}</option>
      <option v-for="option in node.options" :key="option.id" :value="option.id">{{ option.label }}</option>
    </select>
  </div>

  <div v-else-if="node.type === 'input'" class="genui-control">
    <label :for="id">{{ node.label }}</label>
    <textarea
      :id="id"
      v-model="edited"
      :maxlength="node.maxLength"
      class="vxs-field"
      rows="2"
    />
  </div>

  <div v-else-if="node.type === 'calculator'" class="genui-control genui-calculator">
    <label :for="id">{{ node.label }}</label>
    <output
      :id="id"
      :class="{ 'genui-calculator__error': !result?.ok }"
      class="genui-number"
    >{{
      result?.ok ? format(result.value)
        : t(result?.reason === 'division-by-zero' ? 'genui.divisionByZero' : 'genui.nonFiniteResult')
    }}</output>
  </div>
</template>

<style scoped>
.genui-control {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-content: start;
  gap: var(--vxs-space-1);
  min-inline-size: 0;
}

.genui-button {
  justify-self: start;
  max-inline-size: 100%;
  white-space: normal;
  overflow-wrap: anywhere;
}

.genui-control > label,
.genui-slider__caption > label,
.genui-radio > legend {
  color: var(--vxs-text-primary);
  font-weight: 600;
}

.genui-slider { gap: var(--vxs-space-2); }

.genui-slider__caption {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--vxs-space-1) var(--vxs-space-3);
}

.genui-slider input[type='range'] {
  inline-size: 100%;
  min-inline-size: 0;
  min-block-size: var(--vxs-control-compact);
  margin: 0;
}

.genui-number {
  color: var(--vxs-text-secondary);
  font-variant-numeric: tabular-nums;
}

.genui-radio {
  margin: 0;
  padding: 0;
  border: 0;
}

.genui-radio > legend { padding: 0; }

.genui-check {
  display: flex;
  align-items: center;
  gap: var(--vxs-space-2);
  min-block-size: var(--vxs-control-compact);
  color: var(--vxs-text-primary);
  cursor: pointer;
}

.genui-check > input {
  flex: none;
  inline-size: 1rem;
  block-size: 1rem;
  margin: 0;
  accent-color: var(--vxs-control-primary);
}

.genui-control > .vxs-field {
  inline-size: 100%;
  min-inline-size: 0;
}

.genui-control > textarea {
  resize: vertical;
}

.genui-calculator output {
  font-weight: 600;
}

.genui-calculator .genui-calculator__error {
  color: var(--vxs-text-danger);
}
</style>
