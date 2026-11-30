<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { api } from '@/api/client'
import type { ApiBackendConnection } from '@/api/types'
import { apiConnections, loadApiConnections } from '@/lib/api-backends'
import { t } from '@/i18n'
import MemberIconPicker from '@/components/teams/MemberIconPicker.vue'
import AgentBackendIcon from '@/components/ui/AgentBackendIcon.vue'

const draft = ref<(Omit<ApiBackendConnection, 'has_api_key' | 'tpm'> & {
  api_key: string; has_api_key?: boolean; tpm: number | ''
}) | null>(null)
const busy = ref(false)
const error = ref('')
const removeTarget = ref<string | null>(null)
const clearKey = ref(false)
const modelIds = ref('')
let original: ApiBackendConnection | undefined
onMounted(() => loadApiConnections(true))
function edit(item?: ApiBackendConnection) {
  error.value = ''
  original = item
  clearKey.value = false
  modelIds.value = (item?.models ?? []).join('\n')
  draft.value = item ? { ...item, use_limits: item.use_limits ?? false, tpm: item.tpm ?? 1_000_000, models: [...(item.models ?? [])], api_mode: item.api_mode ?? 'auto', api_key: '' } : {
    id: crypto.randomUUID(), name: '', base_url: 'https://api.openai.com/v1', model: '', models: [], use_limits: false, tpm: 1_000_000, api_mode: 'auto', context_window: null, icon: null, api_key: '',
  }
}
async function save() {
  if (!draft.value || busy.value) return
  busy.value = true
  error.value = ''
  try {
    const known = JSON.stringify(apiConnections.value.find(item => item.id === draft.value!.id))
    const tpm = Number(draft.value.tpm)
    const values = { ...draft.value,
      models: [...new Set(modelIds.value.split(/\r?\n/).map(id => id.trim()).filter(Boolean))],
      // An invalid edit hidden by disabling limits must not block saving the other fields.
      tpm: draft.value.use_limits || (Number.isInteger(tpm) && tpm > 0) ? tpm : undefined,
      api_key: clearKey.value ? '' : draft.value.api_key || undefined }
    let saved: ApiBackendConnection
    if (original) {
      // An open editor can outlive changes in another renderer. Only submit what
      // this editor actually changed, including an explicit credential clear.
      const before = { ...original, use_limits: original.use_limits ?? false,
        tpm: original.tpm ?? 1_000_000, api_mode: original.api_mode ?? 'auto',
        models: original.models ?? [] }
      const changes = Object.fromEntries((Object.keys(before) as (keyof ApiBackendConnection)[])
        .filter(key => key !== 'id' && key !== 'has_api_key'
          && JSON.stringify(values[key]) !== JSON.stringify(before[key]))
        .map(key => [key, values[key]]))
      saved = await api.saveApiBackend({ ...changes, id: values.id, api_key: values.api_key }, true)
    } else saved = await api.saveApiBackend(values)
    await loadApiConnections(true, () => {
      // Only use the confirmed write response as a fallback for a failed latest
      // read, and never replace an intervening confirmed catalogue item.
      const index = apiConnections.value.findIndex(item => item.id === saved.id)
      if (JSON.stringify(apiConnections.value[index]) !== known) return
      if (index < 0) apiConnections.value.push(saved)
      else apiConnections.value[index] = saved
    })
    draft.value = null
  } catch (cause) { error.value = cause instanceof Error ? cause.message : String(cause) }
  finally { busy.value = false }
}
async function remove(id: string) {
  busy.value = true
  error.value = ''
  try {
    await api.deleteApiBackend(id)
    await loadApiConnections(true, () => { apiConnections.value = apiConnections.value.filter(item => item.id !== id) })
    removeTarget.value = null
    if (draft.value?.id === id) draft.value = null
  } catch (cause) { error.value = cause instanceof Error ? cause.message : String(cause) }
  finally { busy.value = false }
}
</script>

<template>
  <h2 class="mb-2 font-medium">{{ t('settings.apiBackends.title') }}</h2>
  <div class="vxs-card space-y-4 rounded-lg border border-card bg-surface p-4 shadow-card">
    <p class="text-small text-faint">{{ t('settings.apiBackends.hint') }}</p>
    <div v-for="item in apiConnections" :key="item.id" class="flex items-center gap-3">
      <AgentBackendIcon :backend="`openai_api:${item.id}`" class="size-5 shrink-0" />
      <div class="min-w-0 flex-1"><p class="truncate">{{ item.name }}</p><p class="truncate text-small text-faint">{{ item.model }} · {{ item.base_url }}</p></div>
      <button type="button" class="vxs-btn vxs-btn--outlined vxs-compact" :disabled="busy" @click="edit(item)">{{ t('common.edit') }}</button>
      <button v-if="removeTarget !== item.id" type="button" class="vxs-btn vxs-btn--text vxs-btn--danger vxs-compact" :disabled="busy" @click="removeTarget = item.id">{{ t('common.delete') }}</button>
      <template v-else>
        <span class="text-small text-warning">{{ t('settings.apiBackends.deleteHint') }}</span>
        <button type="button" class="vxs-btn vxs-btn--text vxs-btn--danger vxs-compact text-warning" :disabled="busy" @click="remove(item.id)">{{ t('common.delete') }}</button>
        <button type="button" class="vxs-btn vxs-btn--text vxs-btn--danger vxs-compact" :disabled="busy" @click="removeTarget = null">{{ t('common.cancel') }}</button>
      </template>
    </div>
    <button v-if="!draft" type="button" class="vxs-btn vxs-btn--filled" @click="edit()">{{ t('settings.apiBackends.add') }}</button>
    <form v-if="draft" class="space-y-3 rounded-lg border border-line p-3" @submit.prevent="save">
      <label class="block"><span class="mb-1 block text-muted">{{ t('settings.apiBackends.name') }}</span>
        <input v-model="draft.name" required maxlength="120" class="vxs-field vxs-compact w-full" :disabled="busy" /></label>
      <label class="block"><span class="mb-1 block text-muted">{{ t('settings.apiBackends.url') }}</span>
        <input v-model="draft.base_url" required type="url" class="vxs-field vxs-compact w-full font-mono" :disabled="busy" /></label>
      <label class="block"><span class="mb-1 block text-muted">{{ t('settings.apiBackends.apiMode') }}</span>
        <select v-model="draft.api_mode" class="vxs-field vxs-compact w-full" :disabled="busy">
          <option value="auto">{{ t('settings.apiBackends.apiModeAuto') }}</option>
          <option value="responses">{{ t('settings.apiBackends.apiModeResponses') }}</option>
          <option value="chat_completions">{{ t('settings.apiBackends.apiModeChat') }}</option>
        </select>
        <span class="mt-1 block text-small text-faint">{{ t('settings.apiBackends.apiModeHint') }}</span></label>
      <label class="block"><span class="mb-1 block text-muted">{{ t('settings.apiBackends.key') }}</span>
        <input v-model="draft.api_key" type="password" autocomplete="new-password" class="vxs-field vxs-compact w-full font-mono" :disabled="busy || clearKey" />
        <span class="text-small text-faint">{{ t(draft.has_api_key ? 'settings.apiBackends.keySaved' : 'settings.apiBackends.keyOptional') }}</span></label>
      <label v-if="draft.has_api_key" class="vxs-choice flex items-center gap-2"><input class="vxs-check" v-model="clearKey" type="checkbox" :disabled="busy" />{{ t('settings.apiBackends.clearKey') }}</label>
      <label class="block"><span class="mb-1 block text-muted">{{ t('settings.apiBackends.model') }}</span>
        <input v-model="draft.model" required maxlength="200" class="vxs-field vxs-compact w-full font-mono" :disabled="busy" /></label>
      <label class="block"><span class="mb-1 block text-muted">{{ t('settings.apiBackends.models') }}</span>
        <textarea v-model="modelIds" rows="4" class="vxs-field w-full font-mono" :disabled="busy" />
        <span class="text-small text-faint">{{ t('settings.apiBackends.modelsHint') }}</span></label>
      <label class="block"><span class="mb-1 block text-muted">{{ t('settings.apiBackends.contextWindow') }}</span>
        <input type="number" min="1024" max="100000000" step="1" :value="draft.context_window ?? ''"
          class="vxs-field vxs-compact w-full font-mono" :disabled="busy"
          @input="draft.context_window = ($event.target as HTMLInputElement).value === '' ? null : Number(($event.target as HTMLInputElement).value)" />
        <span class="text-small text-faint">{{ t('settings.apiBackends.contextWindowHint') }}</span></label>
      <label class="vxs-choice flex items-center gap-2"><input class="vxs-check" v-model="draft.use_limits" type="checkbox" :disabled="busy" />
        {{ t('settings.apiBackends.useLimits') }}</label>
      <label v-if="draft.use_limits" class="block"><span class="mb-1 block text-muted">{{ t('settings.apiBackends.tpm') }}</span>
        <input v-model.number="draft.tpm" required type="number" min="1" step="1"
          class="vxs-field vxs-compact w-full font-mono" :disabled="busy" /></label>
      <div><span class="mb-1 block text-muted">{{ t('settings.apiBackends.icon') }}</span><MemberIconPicker v-model="draft.icon" /></div>
      <div class="flex gap-2">
        <button type="submit" class="vxs-btn vxs-btn--filled" :disabled="busy">{{ t(busy ? 'common.saving' : 'common.save') }}</button>
        <button type="button" class="vxs-btn vxs-btn--outlined vxs-compact" :disabled="busy" @click="draft = null">{{ t('common.cancel') }}</button>
      </div>
    </form>
    <p v-if="error" role="alert" class="text-small text-warning">{{ error }}</p>
  </div>
</template>
