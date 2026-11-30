<script setup lang="ts">
/**
 * The task composer, as a dialog (§10.4).
 *
 * It used to be a strip that unrolled between the board's header and the columns, and that
 * was the wrong shape twice over. It pushed the board down the moment it opened, so the
 * cards you were assigning *around* jumped out from under the cursor; and being only as
 * tall as the page could spare, the brief — the field that actually decides what the agent
 * does — got three cramped rows while two `<select>`s took the top billing. Centred, the
 * form sets its own size: the title leads, the brief gets room to be written in, and the
 * board stays exactly where it was, dimmed behind.
 *
 * The renderer's composer store retains the draft between openings, regardless of
 * whether the launcher or the task board opened this dialog.
 */
import { X } from 'lucide-vue-next'
import { storeToRefs } from 'pinia'
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'

import DependencyPicker from '@/components/teams/DependencyPicker.vue'
import MemberSelect from '@/components/teams/MemberSelect.vue'
import RequiredContextEditor from '@/components/teams/RequiredContextEditor.vue'
import RunOverrides from '@/components/teams/RunOverrides.vue'
import TaskWritePaths from '@/components/teams/TaskWritePaths.vue'
import ModalDialog from '@/components/ui/ModalDialog.vue'
import AttachmentPicker from '@/components/ui/AttachmentPicker.vue'
import {
  AiAccessError, AiTaskDispatchError, createAiAssignmentTask, loadAiAssignments, type AiAssignment,
} from '@/api/ai-access'
import { locale, t } from '@/i18n'
import I18nT from '@/i18n/I18nT.vue'
import { statusLabel } from '@/lib/status'
import { writePathsFromText } from '@/lib/task-write-paths'
import { rendererSession } from '@/session/project-session'
import { validPaths, validText, validTitle } from '@/stores/ai-access'
import { useTaskComposerStore } from '@/stores/task-composer'
import { useTeamsStore } from '@/stores/teams'

const teams = useTeamsStore()
const composer = useTaskComposerStore()
const { form, attachments, sourceKey } = storeToRefs(composer)
const uploadingAttachments = ref(false)

const titleInput = ref<HTMLInputElement | null>(null)
const createButton = ref<HTMLButtonElement | null>(null)
const createError = ref<HTMLElement | null>(null)
const assignments = shallowRef<AiAssignment[]>([])

function revealFocusedField(event: FocusEvent) {
  const { target, currentTarget: body } = event
  if (!(target instanceof HTMLElement) || !(body instanceof HTMLElement) ||
      !target.matches(':focus-visible')) return
  // §10.4: on Tab Chromium may scroll only the textarea's caret into view.
  // Reveal the field and its focus ring in the form body, not the outer dialog.
  void nextTick(() => {
    if (!target.isConnected || body.ownerDocument.activeElement !== target) return
    const field = target.getBoundingClientRect()
    const viewport = body.getBoundingClientRect()
    if (viewport.height <= 8 || field.height === 0) return
    const top = viewport.top + 4
    const bottom = viewport.bottom - 4
    if (field.top < top || field.height > bottom - top) body.scrollTop += field.top - top
    else if (field.bottom > bottom) body.scrollTop += field.bottom - bottom
  })
}
const isRemote = computed(() => sourceKey.value !== '')
const assignment = computed(() => assignments.value.find(row => row.key === sourceKey.value))
const directoryState = ref<'loading' | 'ready' | 'unavailable' | 'notBound'>('loading')
const remoteBusy = ref(false)
const localBusy = ref(false)
const submitting = computed(() => localBusy.value || remoteBusy.value)
const cannotClose = computed(() => submitting.value || uploadingAttachments.value)
const remoteFinal = ref(false)
const remoteMessage = ref('')
const remoteProblem = ref(false)
let disposed = false
let stopCreateFocusWatch: (() => void) | undefined

function displayTarget(row: AiAssignment): string {
  const label = t('aiAccess.assignment.member', { name: row.memberName, source: row.source, team: row.teamName })
  // Use whole IDs when labels collide. IDs are display-only here, not parsed back into an address.
  const repeated = assignments.value.some(other => other !== row && other.memberName === row.memberName
    && other.teamName === row.teamName && other.source === row.source)
  const unique = repeated ? `${label} · ${row.target.executor_registration_id}/${row.teamId}/${row.memberId}/${row.grantId}` : label
  return row.executorEpoch ? unique : t('aiAccess.assignment.offlineTarget', { target: unique })
}

async function loadAssignments() {
  directoryState.value = 'loading'
  assignments.value = []
  try {
    const rows = await loadAiAssignments()
    if (!disposed) { assignments.value = rows; directoryState.value = 'ready' }
  } catch (cause) {
    if (disposed) return
    directoryState.value = cause instanceof AiAccessError && cause.code === 'not_bound' ? 'notBound' : 'unavailable'
  }
}

function closeDialog() {
  if (cannotClose.value) return
  // A terminal remote result may already have created a task. Leave its receipt
  // visible until dismissed, but do not turn it back into a submittable draft.
  if (remoteFinal.value) composer.resetDraft()
  composer.hide()
}

/** Assigning "as" a member is what exercises the routing rules; the default is the user,
 *  who the backend allows to assign to anyone. Anyone with a route out — reports or a
 *  `can_assign_to` entry — can stand in as the creator. */
const possibleActors = computed(() =>
  teams.members.filter((member) => teams.assignableFrom(member.id).length > 0),
)

/** Who the chosen creator is actually allowed to assign to (§10.4). */
const possibleAssignees = computed(() => teams.assignableFrom(form.value.createdBy).map(member => member.kind === 'agent'
  ? { ...member, name: t('aiAccess.assignment.localMember', { name: member.name }) } : member))

watch(possibleAssignees, (members) => {
  if (form.value.assigneeId === null && form.value.createdBy === null) {
    form.value.assigneeId = members[0]?.id ?? null
  }
}, { immediate: true })

const assigneeIsHuman = computed(() => teams.isHuman(form.value.assigneeId))
const hasLocalOnlyInput = computed(() => attachments.value.length > 0 || form.value.createdBy !== null
  || form.value.requiredSkills.length > 0 || form.value.requiredDocuments.length > 0
  || form.value.dependsOn.length > 0 || !!form.value.backend || !!form.value.model || !!form.value.effort)
const remoteValid = computed(() => validTitle(form.value.title) && validText(form.value.brief)
  && validPaths(writePathsFromText(form.value.writePaths)))

const canSubmit = computed(
  () => !cannotClose.value && !remoteFinal.value && (isRemote.value
    ? !!assignment.value?.executorEpoch && remoteValid.value && !hasLocalOnlyInput.value
    : !teams.busy && !!teams.team && possibleAssignees.value.some(member => member.id === form.value.assigneeId)
      && !!form.value.title.trim()),
)

// The title, not the panel: this form is opened to be typed into, and the field it is
// opened *for* is the one nobody can fill in for you. `ModalDialog` leaves the focus where
// this puts it, and `Escape` still reaches it — the handler is on the panel around us.
onMounted(async () => {
  teams.subscribe()
  if (!teams.team && !teams.loading) void teams.load()
  void loadAssignments()
  await nextTick()
  titleInput.value?.focus()
})

// A create that failed left its message on the store, and it belongs to a form that is
// no longer on screen. Clearing on unmount keeps it from reappearing over the board.
onUnmounted(() => {
  disposed = true
  stopCreateFocusWatch?.()
  if (teams.error) teams.error = null
})

const clearRemoteNotice = () => { remoteMessage.value = ''; remoteProblem.value = false }

async function submitRemote(choice: AiAssignment, start: boolean) {
  if (start && !choice.canStart) return
  const current = rendererSession.capture()
  const checkCurrent = () => {
    current()
    if (disposed || sourceKey.value !== choice.key || assignment.value !== choice) throw new AiAccessError(409, 'stale_target')
  }
  remoteBusy.value = true
  clearRemoteNotice()
  try {
    const result = await createAiAssignmentTask(choice, { title: form.value.title.trim(), brief: form.value.brief.trim(),
      write_paths: writePathsFromText(form.value.writePaths), locale: locale.value }, start, checkCurrent)
    if (disposed) return
    remoteFinal.value = true
    remoteMessage.value = t(result.started ? 'aiAccess.assignment.startAccepted' : 'aiAccess.assignment.created',
      { source: choice.source, id: result.draftId })
  } catch (cause) {
    if (disposed) return
    remoteProblem.value = true
    const outcome = cause instanceof AiTaskDispatchError ? cause : null
    remoteFinal.value = !!(outcome?.unknown || outcome?.draftId)
    if (outcome && !outcome.unknown && ['stale_target', 'offline', 'denied', 'not_available', 'disabled', 'expired'].includes(outcome.code)) {
      // Keep the remote choice selected but unavailable; never turn a revoked choice into @local.
      assignments.value = assignments.value.filter(row => row.key !== choice.key)
    }
    remoteMessage.value = outcome?.unknown
      ? t(outcome.draftId ? 'aiAccess.assignment.startUnknown' : 'aiAccess.assignment.createUnknown',
        { source: choice.source, id: outcome.draftId ?? '', command: outcome.commandId ?? '' })
      : outcome?.draftId
        ? t('aiAccess.assignment.startRejected', { source: choice.source, id: outcome.draftId })
        : t('aiAccess.assignment.rejected', { source: choice.source })
  } finally {
    if (!disposed) remoteBusy.value = false
  }
}

async function submit(startRemote = false) {
  if (!canSubmit.value) return
  if (isRemote.value) {
    if (assignment.value) await submitRemote(assignment.value, startRemote)
    return // Never fall through, including on revocation or loss of the selected executor.
  }
  if (startRemote) return
  const assigneeId = form.value.assigneeId
  if (!assigneeId) return
  const button = createButton.value
  const doc = button?.ownerDocument
  const panel = button?.closest('[role="dialog"]')
  const origin = doc?.activeElement
  // The native disabled state can drop focus; the modal parks it on its panel.
  // Only recover that focus, never one the user has since moved to another control.
  let restoreFocus = !!(origin && (origin === button || (panel?.contains(origin) && origin.closest('fieldset'))))
  function onFocus(event: FocusEvent) {
    if (event.target !== origin && event.target !== panel) restoreFocus = false
  }
  if (restoreFocus && doc) {
    doc.addEventListener('focusin', onFocus, true)
    stopCreateFocusWatch = () => doc.removeEventListener('focusin', onFocus, true)
  }
  let failed = false
  localBusy.value = true
  try {
    await teams.createTask({
      assigneeId,
      title: form.value.title.trim(),
      brief: form.value.brief.trim(),
      writePaths: writePathsFromText(form.value.writePaths),
      attachments: attachments.value.map(entry => entry.reference),
      requiredSkills: form.value.requiredSkills,
      requiredDocuments: form.value.requiredDocuments,
      createdBy: form.value.createdBy,
      dependsOn: form.value.dependsOn,
      autoStart: form.value.autoStart,
      model: form.value.model,
      agent_backend: form.value.backend,
      effort: form.value.effort,
    })
    if (!disposed) {
      composer.resetDraft()
      composer.hide()
    }
  } catch {
    // The routing error is on the store, and shown in the dialog rather than behind it.
    failed = true
  } finally {
    localBusy.value = false
    if (failed && restoreFocus && !disposed) {
      await nextTick()
      const active = doc?.activeElement
      if (restoreFocus && button?.isConnected && (active === doc?.body || active === panel || active === origin)) {
        if (!button.disabled) button.focus({ preventScroll: true })
        else createError.value?.focus()
      }
    }
    stopCreateFocusWatch?.()
    stopCreateFocusWatch = undefined
  }
}
</script>

<template>
  <ModalDialog :label="t('tasks.newTask')" panel-class="w-[38rem]" @close="closeDialog">
    <form class="flex min-h-0 flex-1 flex-col" :aria-busy="cannotClose" @submit.prevent="submit()">
      <header class="flex shrink-0 items-start gap-2 border-b border-line px-4 py-3">
        <div class="min-w-0 flex-1">
          <h2 class="font-medium">{{ t('tasks.newTask') }}</h2>
          <p v-if="!isRemote" class="mt-0.5 text-small text-faint">
            <I18nT keypath="tasks.composer.intro">
              <template #todo>
                <strong class="font-medium text-muted">{{ statusLabel('todo') }}</strong>
              </template>
              <template #pending>
                <strong class="font-medium text-muted">{{ statusLabel('pending') }}</strong>
              </template>
            </I18nT>
          </p>
        </div>
        <button
          type="button"
          class="vxs-icon-btn vxs-icon-btn--compact shrink-0"
          :data-vxs-tooltip="t('common.close')"
          :aria-label="t('common.close')"
          :disabled="cannotClose"
          @click="closeDialog"
        >
          <X class="size-4" />
        </button>
      </header>

      <!-- Keep scrolling on a regular box: the fieldset's special content box
           must not push the footer off a short window. -->
      <div class="min-h-0 min-w-0 flex-1 overflow-y-auto" @focusin="revealFocusedField">
        <fieldset class="min-w-0 space-y-3 p-4" :disabled="submitting || remoteFinal">
          <label class="block">
            <span class="mb-1 block text-small text-faint">{{ t('tasks.composer.titleField') }}</span>
            <input
              ref="titleInput"
              v-model="form.title"
              :placeholder="t('tasks.composer.titlePlaceholder')"
              class="vxs-field w-full"
            />
          </label>

          <div class="space-y-1">
            <label class="block">
              <span class="mb-1 block text-small text-faint">{{ t('aiAccess.assignment.source') }}</span>
              <select v-model="sourceKey" data-testid="task-execution-source" class="vxs-field w-full"
                :disabled="uploadingAttachments" @change="clearRemoteNotice">
                <option value="">{{ t('aiAccess.assignment.localSource') }}</option>
                <option v-if="isRemote && !assignment" :value="sourceKey" disabled>{{ t('aiAccess.assignment.stale') }}</option>
                <option v-for="row in assignments" :key="row.key" :value="row.key" :disabled="!row.executorEpoch">
                  {{ displayTarget(row) }}
                </option>
              </select>
            </label>
            <div v-if="directoryState !== 'notBound'" class="flex items-center justify-between gap-2 text-small text-faint">
              <p v-if="directoryState === 'loading'" role="status">{{ t('aiAccess.assignment.loading') }}</p>
              <p v-else-if="directoryState === 'unavailable'" role="status">{{ t('aiAccess.assignment.unavailable') }}</p>
              <p v-else-if="!assignments.length" role="status">{{ t('aiAccess.assignment.noGrant') }}</p>
              <button v-if="directoryState !== 'loading'" type="button" class="vxs-btn vxs-btn--text vxs-compact ml-auto" @click="loadAssignments">
                {{ t('aiAccess.assignment.refresh') }}
              </button>
            </div>
          </div>

          <div v-if="!isRemote" class="flex gap-3">
            <div class="min-w-0 flex-1">
              <span class="mb-1 block text-small text-faint">{{ t('tasks.composer.actingAs') }}</span>
              <MemberSelect
                v-model="form.createdBy"
                :members="possibleActors"
                :empty-label="t('tasks.composer.actingAsYou')"
                :label="t('tasks.composer.actingAs')"
                :data-vxs-tooltip="t('tasks.composer.actingAsHint')"
              />
            </div>
            <div class="min-w-0 flex-1">
              <span class="mb-1 block text-small text-faint">{{ t('tasks.assignTo') }}</span>
              <MemberSelect
                v-model="form.assigneeId"
                :members="possibleAssignees"
                :label="t('tasks.assignTo')"
              />
            </div>
          </div>

          <p v-if="!isRemote && !teams.loading && !teams.members.length" class="text-small text-faint">
            {{ t('tasks.header.needsMembers') }}
          </p>
          <p v-if="isRemote" class="text-small text-muted">{{ t('aiAccess.assignment.remoteHint') }}</p>
          <p v-if="isRemote && hasLocalOnlyInput" role="alert" class="text-small text-danger">{{ t('aiAccess.assignment.localInputs') }}</p>

          <component :is="isRemote ? 'div' : AttachmentPicker"
            v-bind="isRemote ? {} : { modelValue: attachments, disabled: teams.busy }"
            @update:model-value="attachments = $event" @busy="uploadingAttachments = $event">
            <label class="block">
              <span class="mb-1 block text-small text-faint">
                {{ t('tasks.composer.brief') }}
              </span>
              <textarea
                v-model="form.brief"
                rows="7"
                :placeholder="t('tasks.composer.briefPlaceholder')"
                class="vxs-field w-full resize-y"
                @keydown.ctrl.enter.prevent="submit()"
                @keydown.meta.enter.prevent="submit()"
              />
            </label>
            <template #actions>
              <RequiredContextEditor
                v-if="!isRemote"
                v-model:skills="form.requiredSkills"
                v-model:documents="form.requiredDocuments"
                :backend="form.backend ?? teams.memberById.get(form.assigneeId ?? '')?.agent_backend"
                :disabled="cannotClose || teams.busy"
                compact
              />
            </template>
          </component>

          <TaskWritePaths v-model="form.writePaths" />

          <DependencyPicker
            v-if="!isRemote"
            v-model="form.dependsOn"
            :hint="t('tasks.composer.dependsOnHint')"
          />

          <!-- Both default to the assignee's, so the composer stays a title and a brief for
               anyone who has no opinion about either (§10.3). -->
          <RunOverrides
            v-if="!isRemote"
            v-model:backend="form.backend"
            v-model:model="form.model"
            v-model:effort="form.effort"
            :member="teams.memberById.get(form.assigneeId ?? '') ?? null"
            :disabled="assigneeIsHuman"
          />

          <p v-if="!isRemote && teams.error" ref="createError" role="alert" tabindex="-1"
            class="rounded-md bg-danger-soft px-2 py-1 text-danger">
            {{ teams.error }}
          </p>
        </fieldset>
      </div>

      <p v-if="remoteMessage" class="break-words border-t border-line px-4 py-2 text-small"
        :class="{ 'text-danger': remoteProblem }" :role="remoteProblem ? 'alert' : 'status'">{{ remoteMessage }}</p>
      <footer
        class="flex shrink-0 flex-wrap items-center gap-3 border-t border-line bg-elevated px-4 py-3"
      >
        <label
          v-if="!isRemote"
          class="flex flex-1 items-center gap-2"
          :class="assigneeIsHuman ? 'cursor-not-allowed text-faint' : 'cursor-pointer'"
          :data-vxs-tooltip="
            assigneeIsHuman
              ? t('tasks.composer.autoStartHuman')
              : t('tasks.composer.autoStartHint')
          "
        >
          <input
            v-model="form.autoStart"
            type="checkbox"
            :disabled="assigneeIsHuman"
            class="vxs-check"
          />
          {{ t('tasks.composer.autoStart') }}
        </label>
        <span v-else class="flex-1" />
        <!-- The brief is a textarea, so Enter belongs to it; this is the way out of it. -->
        <kbd v-if="!isRemote" class="shrink-0 font-mono text-small text-faint">Ctrl+Enter</kbd>
        <button
          type="button"
          class="vxs-btn vxs-btn--outlined"
          :disabled="cannotClose"
          @click="closeDialog"
        >
          {{ t(remoteFinal ? 'common.close' : 'common.cancel') }}
        </button>
        <button
          v-if="!remoteFinal"
          ref="createButton"
          type="submit"
          :class="{ 'vxs-btn--outlined': isRemote && assignment?.canStart,
            'vxs-btn--filled': !isRemote || !assignment?.canStart, 'vxs-btn--shape-press': !isRemote }"
          class="vxs-btn vxs-btn--text"
          :disabled="!canSubmit"
        >
          {{ t(isRemote ? 'aiAccess.assignment.createDraft' : 'tasks.composer.create') }}
        </button>
        <button v-if="isRemote && assignment?.canStart && !remoteFinal" type="button" data-testid="task-start-remote"
          class="vxs-btn vxs-btn--filled"
          :disabled="!canSubmit" @click="submit(true)">
          {{ t('aiAccess.assignment.start', { source: assignment.source }) }}
        </button>
      </footer>
    </form>
  </ModalDialog>
</template>
