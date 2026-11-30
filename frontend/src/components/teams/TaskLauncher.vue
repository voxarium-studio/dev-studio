<script setup lang="ts">
import { ListPlus } from 'lucide-vue-next'

import { t } from '@/i18n'
import { useTaskComposerStore } from '@/stores/task-composer'

const composer = useTaskComposerStore()
</script>

<template>
  <button
    type="button"
    class="vxs-fab pointer-events-auto relative"
    :data-vxs-tooltip="t('tasks.newTask')"
    :aria-label="t('tasks.newTask')"
    aria-haspopup="dialog"
    :aria-expanded="composer.isOpen"
    @click="composer.show()"
  >
    <ListPlus class="size-5" />
  </button>
</template>
