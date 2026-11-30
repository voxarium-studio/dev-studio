<script setup lang="ts">
/**
 * Backend/model picker shared by members, tasks, chats and plugin pages (spec
 * §10.3/§10.9, §9.3 `runtime.components`). `backends` narrows the icon row to what the
 * caller can actually run — Graphify reads documents through `claude -p`, so it passes
 * `['claude_code']`.
 */
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { ChevronDown } from 'lucide-vue-next'
import type { MemberOptions } from '@/api/types'
import AgentBackendIcon from './AgentBackendIcon.vue'
import { t } from '@/i18n'
import { apiConnections, loadApiConnections } from '@/lib/api-backends'
onMounted(() => loadApiConnections())

const props = defineProps<{
  backend: string | null
  model: string | null
  options: MemberOptions | null
  inheritedBackend?: string
  inheritedModel?: string
  allowInherit?: boolean
  allowAuto?: boolean
  disabled?: boolean
  label?: string
  backends?: readonly string[]
}>()
const emit = defineEmits<{ change: [backend: string | null, model: string | null] }>()
const ALL_BACKENDS = ['claude_code', 'codex', 'qwen', 'antigravity'] as const
const backends = computed(() => {
  const allowed = props.backends ? [...props.backends] : [...new Set([
    ...ALL_BACKENDS, ...Object.keys(props.options?.agent_backends ?? {}).filter(id =>
      !id.startsWith('openai_api:') || apiConnections.value.some(c => `openai_api:${c.id}` === id)
      || !apiConnections.value.length),
    ...apiConnections.value.map(c => `openai_api:${c.id}`),
    ...(props.backend ? [props.backend] : []),
  ])]
  return allowed.length ? allowed : [...ALL_BACKENDS]
})
const selectedBackend = computed(() => props.backend || props.inheritedBackend || backends.value[0])
const models = computed(() => {
  const connection = apiConnections.value.find(c => `openai_api:${c.id}` === selectedBackend.value)
  // §10.6: shared global metadata is fresher than a mounted member-options snapshot.
  if (connection) {
    return [...new Set([connection.model, ...(connection.models ?? [])])].map(id => ({
      id, label: id, group: connection.name,
    }))
  }
  const entries = (props.options?.suggested_models ?? []).filter(
    entry => !entry.backend || entry.backend === selectedBackend.value,
  )
  return entries
})
const custom = ref(false)
const customField = ref<HTMLInputElement | null>(null)
const modelList = ref<HTMLSelectElement | null>(null)
watch(() => [props.backend, props.model], () => { custom.value = false })
const listed = computed(() => props.model === null || props.model === '' || (props.allowAuto && props.model === 'auto') || models.value.some(entry => entry.id === props.model))
const editingCustom = computed(() => custom.value || !listed.value)
const modelValue = computed(() => editingCustom.value ? '__custom__' : props.model === null
  ? (props.allowInherit && selectedBackend.value === props.inheritedBackend ? '__inherit__' : '') : props.model)

function backendLabel(name: string): string {
  return apiConnections.value.find(c => `openai_api:${c.id}` === name)?.name
    || props.options?.agent_backends[name]?.label || name
}

function chooseBackend(value: string): void {
  if (props.disabled) return
  if (value === selectedBackend.value) return
  custom.value = false
  if (props.allowInherit && value === props.inheritedBackend) {
    emit('change', null, null)
  } else {
    emit('change', value, '')
  }
}

function chooseModel(value: string): void {
  if (value.trim() === 'auto' && !props.allowAuto) return
  if (value === '__custom__') {
    custom.value = true
    void nextTick(() => customField.value?.focus({ preventScroll: true }))
    return
  }
  custom.value = false
  emit('change', props.backend, value === '__inherit__' ? null : value)
}
function showList(): void {
  custom.value = false
  emit('change', props.backend, props.allowInherit && selectedBackend.value === props.inheritedBackend
    ? null : '')
  void nextTick(() => modelList.value?.focus({ preventScroll: true }))
}
</script>

<template>
  <div class="flex min-w-0 flex-wrap items-center gap-1" :aria-label="label || t('teams.editor.model')" data-model-selector>
    <div class="flex max-w-full shrink-0 flex-wrap items-center gap-0.5" role="group" :aria-label="t('teams.editor.backend')">
      <button v-for="name in backends" :key="name" type="button" class="vxs-icon-btn vxs-icon-btn--compact"
        :data-vxs-tooltip="backendLabel(name)" :aria-label="backendLabel(name)" :aria-pressed="selectedBackend === name" :disabled="disabled"
        @click.stop="chooseBackend(name)">
        <AgentBackendIcon :backend="name" class="size-4" />
      </button>
    </div>
    <div class="model-selector-field flex items-center gap-1">
      <template v-if="editingCustom">
        <input ref="customField" class="vxs-field vxs-compact min-w-0 flex-1 font-mono" :value="model ?? ''"
          :aria-label="t('teams.editor.modelId')" :placeholder="t('teams.editor.modelId')" :disabled="disabled"
          @change="chooseModel(($event.target as HTMLInputElement).value.trim())" />
        <button type="button" class="vxs-icon-btn vxs-icon-btn--compact shrink-0"
          :data-vxs-tooltip="t('teams.editor.model')" :aria-label="t('teams.editor.model')" :disabled="disabled" @click.stop="showList">
          <ChevronDown class="size-4" />
        </button>
      </template>
      <select v-else ref="modelList" class="vxs-field vxs-compact min-w-0 flex-1" :value="modelValue" :aria-label="label || t('teams.editor.model')"
        :disabled="disabled" @change="chooseModel(($event.target as HTMLSelectElement).value)">
        <option v-if="allowInherit && selectedBackend === inheritedBackend" value="__inherit__">
          {{ t('tasks.overrides.sameAsMemberValue', { value: inheritedModel || t('chat.defaultModel') }) }}
        </option>
        <option v-if="allowAuto" value="auto">{{ t('effortSolver.autoModel') }}</option>
        <option value="">{{ t('chat.defaultModel') }}</option>
        <optgroup v-for="group in [...new Set(models.map(entry => entry.group))]" :key="group" :label="group">
          <option v-for="entry in models.filter(item => item.group === group)" :key="entry.id" :value="entry.id">{{ entry.label }}</option>
        </optgroup>
        <option value="__custom__">{{ t('teams.editor.somethingElse') }}</option>
      </select>
    </div>
  </div>
</template>

<style scoped>
/* §7: keep short selections readable with the native arrow and field padding.
   Wrap the field as a unit rather than dropping or shrinking the backend choices. */
.model-selector-field {
  flex: 1 1 6em;
  min-inline-size: min(100%, 6em);
}
</style>
