<script setup lang="ts">
import { ref, watch } from 'vue'

import type { GenUiDocument } from '@/lib/genui'

import { createGenUiContext, provideGenUi, type GenUiUserAction } from './context'
import { GenUiNodeView } from './registry'

defineOptions({ inheritAttrs: false })

// §10.4, docs/genui.md: mount only the validated `ui` segment, never pending JSON.
// Chat keys the renderer by conversation + assistant item + fence offset.
const props = withDefaults(defineProps<{ document: GenUiDocument; canSuggestMessage?: boolean }>(), {
  canSuggestMessage: false,
})
const emit = defineEmits<{ 'user-action': [action: GenUiUserAction] }>()

provideGenUi(createGenUiContext(() => props.document, action => emit('user-action', action), () => props.canSuggestMessage))

// A replaced document also discards view-local UI (e.g. open chart data or legends).
const generation = ref(0)
watch(() => props.document, () => { generation.value++ }, { flush: 'sync' })

function keepEnterLocal(event: KeyboardEvent) {
  // Preserve native button/select activation and IME confirmation, but never turn
  // Enter in a GenUI text field into an implicit submit on a surrounding form.
  if (!event.isComposing && event.target instanceof HTMLInputElement && event.target.type === 'text') {
    event.preventDefault()
  }
}
</script>

<template>
  <div class="genui-renderer" @keydown.enter.stop="keepEnterLocal" @keyup.enter.stop>
    <GenUiNodeView :key="generation" :node="document.root" />
  </div>
</template>

<style scoped>
.genui-renderer {
  min-inline-size: 0;
  max-inline-size: 100%;
  overflow-wrap: anywhere;
  text-align: start;
  color: var(--vxs-text-primary);
}
</style>
