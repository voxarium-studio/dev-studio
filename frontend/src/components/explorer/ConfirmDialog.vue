<script setup lang="ts">
/**
 * A question with two answers, used for the two irreversible things the Explorer can do:
 * deleting (recursive, and there is no undo) and overwriting what a transfer collided with.
 *
 * `items` is what makes it honest — the paths are named rather than counted, because
 * "Delete 12 items?" is not something anyone can agree to.
 */
import { useId } from 'vue'

import ModalDialog from '@/components/ui/ModalDialog.vue'
import { t } from '@/i18n'

defineProps<{
  title: string
  message: string
  items?: string[]
  confirmLabel: string
  danger?: boolean
  busy?: boolean
}>()

const emit = defineEmits<{ confirm: []; cancel: [] }>()

const messageId = useId()
</script>

<template>
  <!-- Focus starts on the frame, never on Delete. Long paths and zoomed text
       scroll without pushing either answer out of a short window (§7). -->
  <ModalDialog role="alertdialog" :label="title" :describedby="messageId" panel-class="w-[28rem]" @close="emit('cancel')">
    <div class="min-h-0 overflow-auto p-6 focus-visible:-outline-offset-4" :tabindex="items?.length ? 0 : undefined">
      <h2 class="vxs-type-headline" :class="danger && 'text-danger'">{{ title }}</h2>
      <p :id="messageId" class="vxs-type-body mt-3 wrap-anywhere">{{ message }}</p>
      <ul v-if="items?.length" class="mt-3 rounded-md bg-inset p-2">
        <li v-for="item in items" :key="item" class="wrap-anywhere font-mono text-small">{{ item }}</li>
      </ul>
    </div>
    <footer class="flex shrink-0 flex-wrap justify-end gap-2 px-6 pb-4">
      <button type="button" class="vxs-btn vxs-btn--text" @click="emit('cancel')">{{ t('common.cancel') }}</button>
      <button type="button" class="vxs-btn" :class="danger ? 'vxs-btn--text vxs-btn--danger' : 'vxs-btn--filled'"
        :disabled="busy" @click="emit('confirm')">{{ confirmLabel }}</button>
    </footer>
  </ModalDialog>
</template>
