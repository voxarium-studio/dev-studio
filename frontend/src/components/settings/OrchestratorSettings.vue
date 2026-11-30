<script setup lang="ts">
/** Global capability-to-model mapping, never saved to project settings (§10.11). */
import { computed, onMounted, ref } from 'vue'
import { api } from '@/api/client'
import type { MemberOptions, OrchestratorModels } from '@/api/types'
import ModelSelector from '@/components/ui/ModelSelector.vue'
import { t } from '@/i18n'
import { useSessionStore } from '@/stores/session'
import { useApplicationSettingsStore } from '@/stores/application-settings'
import { apiConnections } from '@/lib/api-backends'

const session = useSessionStore()
const application = useApplicationSettingsStore()
const options = ref<MemberOptions | null>(null)
const saving = ref(false)
const error = ref('')
const strengths = ['1', '2', '3'] as const
const saved = computed(() => ({
  ...Object.fromEntries(apiConnections.value.map(c => [
    `openai_api:${c.id}`, { '1': c.model, '2': c.model, '3': c.model },
  ])),
  ...session.project?.config.orchestrator_models ?? {},
}))
type CellPatch = Record<string, Partial<OrchestratorModels[string]>>
const edits = ref<CellPatch>({})
const draft = computed(() => {
  const columns = { ...saved.value }
  for (const [backend, cells] of Object.entries(edits.value)) {
    columns[backend] = { ...(columns[backend] ?? { '1': '', '2': '', '3': '' }), ...cells }
  }
  return columns
})
const backends = computed(() => [...new Set([
  ...Object.keys(options.value?.agent_backends ?? {}).filter(id => !id.startsWith('openai_api:')),
  ...apiConnections.value.map(c => `openai_api:${c.id}`),
])])
const dirty = computed(() => Object.keys(edits.value).length > 0)
const valid = computed(() => backends.value.length > 0 && backends.value.every(backend =>
  strengths.every(strength => {
    const value = draft.value[backend]?.[strength]?.trim()
    return !!value && value !== 'auto'
  }),
))

function choose(backend: string, strength: typeof strengths[number], model: string | null) {
  const value = model?.trim() ?? ''
  if (value === (saved.value[backend]?.[strength] ?? '')) {
    delete edits.value[backend]?.[strength]
    if (!Object.keys(edits.value[backend] ?? {}).length) delete edits.value[backend]
  } else {
    edits.value[backend] = { ...edits.value[backend], [strength]: value }
  }
}

onMounted(async () => {
  try { options.value = await api.memberOptions() }
  catch (cause) { error.value = String(cause) }
})

async function save() {
  if (saving.value || !valid.value || !dirty.value) return
  saving.value = true
  error.value = ''
  try {
    await application.update({ orchestrator_models_patch: JSON.parse(JSON.stringify(edits.value)) })
    edits.value = {}
  } catch (cause) { error.value = String(cause) }
  finally { saving.value = false }
}
</script>

<template>
  <h2 class="mb-2 font-medium">{{ t('settings.orchestrator.title') }}</h2>
  <div class="vxs-card space-y-3 rounded-lg border border-card bg-surface p-4 shadow-card">
    <p class="text-small text-faint">{{ t('settings.orchestrator.hint') }}</p>
    <div class="overflow-x-auto">
      <table class="w-full border-separate border-spacing-2">
        <thead><tr>
          <th scope="col" class="text-left text-small text-muted">{{ t('settings.orchestrator.strength') }}</th>
          <th v-for="backend in backends" :key="backend" scope="col" class="text-left font-mono text-small">{{ apiConnections.find(c => `openai_api:${c.id}` === backend)?.name || backend }}</th>
        </tr></thead>
        <tbody><tr v-for="strength in strengths" :key="strength">
          <th scope="row" class="text-left font-mono tabular-nums">{{ strength }}</th>
          <td v-for="backend in backends" :key="backend" class="min-w-64">
            <ModelSelector :backend="backend" :backends="[backend]" :model="draft[backend]?.[strength] ?? ''"
              :options="options" :disabled="saving" :label="t('settings.orchestrator.cell', { strength, backend })"
              @change="(_backend, model) => choose(backend, strength, model)" />
          </td>
        </tr></tbody>
      </table>
    </div>
    <button class="vxs-btn vxs-btn--filled" :disabled="saving || !dirty || !valid" @click="save">
      {{ t(saving ? 'common.saving' : 'common.save') }}
    </button>
    <p v-if="error" role="alert" class="text-small text-danger">{{ error }}</p>
  </div>
</template>
