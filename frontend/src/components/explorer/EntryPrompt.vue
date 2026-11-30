<script setup lang="ts">
/**
 * "What should it be called?" — the one dialog behind New file, New folder and Rename.
 *
 * It stays open when the backend refuses the name, because a 400 ("that is not a valid
 * name") or a 409 ("something is already called that") is answered by editing the field
 * that is already on screen, not by starting again.
 */
import { nextTick, onMounted, ref, useId } from 'vue'

import { t } from '@/i18n'
import ModalDialog from '@/components/ui/ModalDialog.vue'

const props = defineProps<{
  title: string
  hint: string
  initial: string
  confirmLabel: string
  /** Preselect the name without its extension, which is the part a rename usually changes. */
  selectStem?: boolean
  busy?: boolean
  error?: string | null
}>()

const emit = defineEmits<{ submit: [value: string]; cancel: [] }>()

const value = ref(props.initial)
const errorId = useId()
const input = ref<HTMLInputElement | null>(null)

onMounted(async () => {
  await nextTick()
  const field = input.value
  if (!field) return
  field.focus()
  const dot = props.initial.lastIndexOf('.')
  const stemEnd = props.selectStem && dot > 0 ? dot : props.initial.length
  field.setSelectionRange(0, stemEnd)
})

function submit(): void {
  const next = value.value.trim()
  if (next && !props.busy) emit('submit', next)
}
</script>

<template>
  <ModalDialog :label="title" panel-class="w-[26rem]" @close="emit('cancel')">
    <form @submit.prevent="submit">
      <header class="border-b border-line px-4 py-3">
        <h2 class="font-medium">{{ title }}</h2>
        <p class="truncate text-small text-faint" :data-vxs-tooltip="hint">{{ hint }}</p>
      </header>

      <div class="p-4">
        <input
          ref="input"
          v-model="value"
          class="vxs-field vxs-compact w-full font-mono"
          spellcheck="false"
          :aria-label="title"
          :aria-invalid="!!error"
          :aria-describedby="error ? errorId : undefined"
        />
        <p v-if="error" :id="errorId" class="mt-2 break-all text-danger">{{ error }}</p>
      </div>

      <footer class="flex justify-end gap-2 border-t border-line px-4 py-3">
        <button
          type="button"
          class="vxs-btn vxs-btn--text vxs-compact"
          @click="emit('cancel')"
        >
          {{ t('common.cancel') }}
        </button>
        <button
          type="submit"
          class="vxs-btn vxs-btn--filled vxs-compact"
          :disabled="busy || !value.trim()"
        >
          {{ confirmLabel }}
        </button>
      </footer>
    </form>
  </ModalDialog>
</template>
