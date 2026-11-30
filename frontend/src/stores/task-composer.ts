import { defineStore } from 'pinia'
import { ref } from 'vue'

import type { UploadedAttachment } from '@/api/client'
import { setDesktopPageSelector } from '@/desktop/page-state'

function blankForm() {
  return {
    assigneeId: null as string | null,
    title: '',
    brief: '',
    writePaths: '',
    requiredSkills: [] as string[],
    requiredDocuments: [] as string[],
    createdBy: null as string | null,
    dependsOn: [] as string[],
    autoStart: true,
    // Null overrides use the assignee's settings (§10.3).
    model: null as string | null,
    backend: null as string | null,
    effort: null as string | null,
  }
}

/** One draft per project renderer (§10.4), independent of the dialog and the route. */
export const useTaskComposerStore = defineStore('task-composer', () => {
  const isOpen = ref(false)
  const form = ref(blankForm())
  const attachments = ref<UploadedAttachment[]>([])
  const sourceKey = ref('')

  function show(assign?: string): void {
    // Only an explicit assignment link changes the draft's assignee.
    if (assign) {
      form.value.assigneeId = assign
      setDesktopPageSelector('/tasks', 'assign', assign)
    }
    isOpen.value = true
  }

  function hide(): void {
    isOpen.value = false
    setDesktopPageSelector('/tasks', 'assign', null)
  }

  function resetDraft(): void {
    form.value = blankForm()
    attachments.value = []
    sourceKey.value = ''
  }

  return { isOpen, form, attachments, sourceKey, show, hide, resetDraft }
})
