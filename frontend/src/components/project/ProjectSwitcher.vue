<script setup lang="ts">
import { defineAsyncComponent, onBeforeUnmount, onMounted, ref } from 'vue'
import { PopoverRoot, PopoverTrigger, PopoverPortal, PopoverContent } from 'reka-ui'
import { ChevronDown } from 'lucide-vue-next'
import { useSessionStore } from '@/stores/session'
import { t } from '@/i18n'

const ProjectMenuPanel = defineAsyncComponent(() => import('./ProjectMenuPanel.vue'))
const session = useSessionStore()
const open = ref(false)
const show = () => { open.value = true }
onMounted(() => window.addEventListener('studio:open-project', show))
onBeforeUnmount(() => window.removeEventListener('studio:open-project', show))
</script>

<template>
  <PopoverRoot v-model:open="open">
    <PopoverTrigger class="vxs-disclosure flex max-w-full items-center gap-2 px-2" :data-vxs-tooltip="`${session.project?.root ?? ''}\n${t('nav.switchProject')}`" :aria-label="`${session.projectName}: ${t('nav.switchProject')}`">
      <img src="/studio-logo.png" alt="" aria-hidden="true" class="size-6 shrink-0" />
      <span class="truncate font-medium">{{ session.projectName }}</span>
      <ChevronDown class="size-3.5 shrink-0 text-muted" />
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent align="start" :side-offset="8" :collision-padding="12" class="vxs-menu z-50 overflow-hidden" :aria-label="t('project.open.title')" @interact-outside="session.switching && $event.preventDefault()">
        <ProjectMenuPanel @close="open = false" />
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
