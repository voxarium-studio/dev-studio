<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { t } from '@/i18n'
const api = window.voxariumStartup
const supported = ref(false)
const enabled = ref(false)
const busy = ref(true)
const error = ref('')
let stateChanges = 0
let unsubscribe: (() => void) | undefined

function accept(state?: { supported: boolean; enabled: boolean }) {
  supported.value = state?.supported ?? false
  enabled.value = state?.enabled ?? false
}

async function refresh(value?: boolean) {
  busy.value = true
  error.value = ''
  const observed = stateChanges
  try {
    const state = await (value === undefined ? api?.getState() : api?.setEnabled(value))
    if (observed === stateChanges) accept(state)
  } catch (cause) { error.value = cause instanceof Error ? cause.message : String(cause) }
  finally { busy.value = false }
}
onMounted(() => {
  unsubscribe = api?.onStateChange?.(state => { ++stateChanges; accept(state) })
  void refresh()
})
onBeforeUnmount(() => unsubscribe?.())
</script>

<template>
  <h2 class="mb-3 font-semibold">{{ t('settings.startup.title') }}</h2>
  <label class="vxs-choice flex items-center gap-3">
    <input type="checkbox" :checked="enabled" :disabled="busy || !supported" class="vxs-check" @change="refresh(($event.target as HTMLInputElement).checked)" />
    <span>{{ t('settings.startup.label') }}</span>
  </label>
  <p class="mt-2 text-small text-muted">{{ t(supported ? 'settings.startup.description' : 'settings.startup.desktopOnly') }}</p>
  <p v-if="error" class="mt-2 text-small text-danger" role="alert">{{ error }}</p>
</template>
