<script setup lang="ts">
/**
 * The team roster (spec §10.2/§10.4) — who is on the team, who reports to whom, and who may
 * hand work to whom. Work in flight lives on the Tasks page.
 *
 * The roster is drawn as an interactive graph rather than a list, because its content *is*
 * the relationships: `OrgChart` makes the connection itself the edit, so the reporting
 * vertical and the sideways `can_assign_to` routes are set by drawing them. Per-member task
 * counts ride along on the nodes — read-only context, and exactly what you want in view
 * while deciding whether to move a line.
 *
 * The page is always editable (§10.2): roster gestures and settings save as you go.
 *
 * The roster is saved in `.voxarium_studio/teams/<team>.yaml`, comments and all; shared run
 * defaults and agent prompts live in `.voxarium_studio/config.yaml` (§10.2, §10.3).
 */
import { UserPlus, Users } from 'lucide-vue-next'
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, useId, watch } from 'vue'

import EmptyState from '@/components/ui/EmptyState.vue'
import MemberEditor from '@/components/teams/MemberEditor.vue'
import OrgChart from '@/components/teams/OrgChart.vue'
import TeamSettings from '@/components/teams/TeamSettings.vue'
import { AiAccessError, loadAiAssignments, type AiAssignment } from '@/api/ai-access'
import type { MemberKind } from '@/api/types'
import { t } from '@/i18n'
import { useSkillsStore } from '@/stores/skills'
import { useTeamsStore } from '@/stores/teams'

const teams = useTeamsStore()
const skills = useSkillsStore()
const activePane = ref<'settings' | 'chart' | 'member'>('chart')
const settingsId = useId()
const chartId = useId()
const memberId = useId()
watch(() => teams.editingMember?.id, (id) => {
  if (id) activePane.value = 'member'
  else if (activePane.value === 'member') activePane.value = 'chart'
}, { immediate: true })

const memberEditor = ref<InstanceType<typeof MemberEditor> | null>(null)
async function deleteMember(id: string) {
  configureMember(id)
  await nextTick()
  if (teams.editingMember?.id === id) memberEditor.value?.requestRemoval()
}

const memberFormOpen = ref(false)
const newMember = ref({ name: '', roleTitle: '', kind: 'agent' as MemberKind, managerId: '' })
const localAgents = computed(() => teams.members.filter(member => member.kind === 'agent'))
const assignments = shallowRef<AiAssignment[]>([])
const directory = ref<'loading' | 'ready' | 'unavailable' | 'notBound'>('loading')
let disposed = false

function remoteLabel(row: AiAssignment) {
  const label = t('aiAccess.assignment.member', { name: row.memberName, source: row.source, team: row.teamName })
  const duplicate = assignments.value.some(other => other !== row && other.memberName === row.memberName
    && other.teamName === row.teamName && other.source === row.source)
  return duplicate ? `${label} · ${row.target.executor_registration_id}/${row.teamId}/${row.memberId}/${row.grantId}` : label
}

async function loadAssignments() {
  assignments.value = []
  directory.value = 'loading'
  try {
    const rows = await loadAiAssignments()
    if (!disposed) { assignments.value = rows; directory.value = 'ready' }
  } catch (cause) {
    if (!disposed) directory.value = cause instanceof AiAccessError && cause.code === 'not_bound' ? 'notBound' : 'unavailable'
  }
}

onMounted(async () => {
  void loadAssignments()
  teams.subscribe()
  // Beside the roster, not after it: the cards name each agent's skills either way, and the
  // folder only decides which of those names are marked as gone from it (§10.10).
  skills.subscribe()
  void skills.load()
  await teams.load()
  void teams.loadOptions()
})
onUnmounted(() => { disposed = true })

function openMemberForm() {
  newMember.value = {
    name: '',
    roleTitle: '',
    kind: 'agent',
    managerId: teams.orgTree[0]?.member.id ?? '',
  }
  memberFormOpen.value = true
}

function configureMember(id: string) {
  teams.editMember(id)
  if (teams.editingMember?.id === id) activePane.value = 'member'
}

async function addMember() {
  if (!newMember.value.name.trim()) return
  const created = await teams.addMember({
    name: newMember.value.name.trim(),
    role_title: newMember.value.roleTitle.trim(),
    kind: newMember.value.kind,
    manager_id: newMember.value.managerId || null,
  })
  // `addMember` opens the editor for whoever it created, so the new row is ready to
  // configure rather than just present.
  if (created) memberFormOpen.value = false
}
</script>

<template>
  <div class="teams-page flex h-full min-h-0 flex-col">
    <div class="teams-switcher flex shrink-0 flex-wrap gap-1 border-b border-line px-2 py-1" role="group" :aria-label="t('nav.section.teams')" :data-editing="Boolean(teams.editingMember)">
      <button type="button" class="vxs-btn vxs-btn--text" :class="{ 'vxs-btn--tonal': activePane === 'chart' }" :aria-controls="chartId" @click="activePane = 'chart'">
        {{ t('nav.section.teams') }}
      </button>
      <button type="button" class="vxs-btn vxs-btn--text" :class="{ 'vxs-btn--tonal': activePane === 'settings' }" :aria-controls="settingsId" @click="activePane = 'settings'">
        {{ t('teams.settings.title') }}
      </button>
      <button v-if="teams.editingMember" type="button" class="vxs-btn vxs-btn--text max-w-full" :class="{ 'vxs-btn--tonal': activePane === 'member' }" :aria-controls="memberId" @click="activePane = 'member'">
        <span class="min-w-0 truncate">{{ t('teams.node.settingsFor', { name: teams.editingMember.name }) }}</span>
      </button>
    </div>
    <div class="teams-workspace flex min-h-0 flex-1" :data-active-pane="activePane" :data-editing="Boolean(teams.editingMember)">
    <aside :id="settingsId" class="teams-settings w-[22rem] min-w-0 shrink-0 border-r border-line bg-surface" :aria-label="t('teams.settings.title')">
      <TeamSettings />
    </aside>
    <section :id="chartId" class="teams-chart flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto" :aria-label="t('nav.section.teams')">
      <header class="vxs-pane flex shrink-0 flex-wrap items-center gap-2 border-b border-pane px-pane py-2">
        <h1 class="vxs-type-headline min-w-0 flex-1 break-words">
          {{ teams.team?.name ?? t('teams.page.fallbackTitle') }}
        </h1>
        <span class="order-last w-full text-small text-faint">
          {{ t('teams.page.savesAsYouGo') }}
        </span>
        <button
          class="vxs-btn vxs-btn--tonal shrink-0"
          :data-vxs-tooltip="t('teams.page.addMemberTitle')"
          @click="openMemberForm()"
        >
          <UserPlus class="size-3.5" />
          {{ t('teams.page.addMember') }}
        </button>
      </header>

      <!-- A remote executor is an authorized destination, not a member of the local org. -->
      <details class="shrink-0 border-b border-line px-pane py-2" open>
        <summary class="vxs-disclosure text-small">{{ t('aiAccess.assignment.teamExecutors') }}</summary>
        <div class="mt-2 max-h-36 space-y-1 overflow-y-auto text-small">
          <ul class="flex flex-wrap gap-1.5">
            <li v-for="member in localAgents" :key="member.id" class="max-w-full rounded-pill border border-line px-2 py-0.5 [overflow-wrap:anywhere]">
              <bdi>{{ t('aiAccess.assignment.localMember', { name: member.name }) }}</bdi>
            </li>
            <li v-for="row in assignments" :key="row.key" class="max-w-full rounded-pill border border-line px-2 py-0.5 [overflow-wrap:anywhere]"
              :data-vxs-tooltip="`${row.target.executor_registration_id}/${row.teamId}/${row.memberId}/${row.grantId}`">
              <bdi>{{ remoteLabel(row) }}</bdi>
              <span v-if="!row.executorEpoch" class="text-faint"> · {{ t('aiAccess.requester.offline') }}</span>
            </li>
          </ul>
          <div class="flex flex-wrap items-center gap-2">
            <p v-if="directory === 'loading'" role="status" class="text-faint">{{ t('aiAccess.assignment.loading') }}</p>
            <p v-else-if="directory === 'unavailable'" role="status" class="text-faint">{{ t('aiAccess.assignment.unavailable') }}</p>
            <p v-else-if="directory === 'ready' && !assignments.length" role="status" class="text-faint">{{ t('aiAccess.assignment.noGrant') }}</p>
            <button v-if="directory !== 'loading' && directory !== 'notBound'" type="button" class="vxs-btn vxs-btn--text vxs-compact" @click="loadAssignments">
              {{ t('aiAccess.assignment.refresh') }}
            </button>
          </div>
        </div>
      </details>

      <p v-if="teams.error" class="shrink-0 bg-danger-soft px-pane py-1 text-danger">
        {{ teams.error }}
      </p>

      <form
        v-if="memberFormOpen"
        class="shrink-0 border-b border-line bg-elevated p-pane"
        @submit.prevent="addMember"
      >
        <div class="flex max-w-3xl flex-wrap items-end gap-2">
          <label class="min-w-40 flex-1">
            <span class="mb-1 block text-small text-faint">{{ t('teams.fields.name') }}</span>
            <input
              v-model="newMember.name"
              :placeholder="t('teams.fields.name')"
              class="vxs-field vxs-compact w-full"
            />
          </label>
          <label class="min-w-40 flex-1">
            <span class="mb-1 block text-small text-faint">{{ t('teams.fields.role') }}</span>
            <input
              v-model="newMember.roleTitle"
              :placeholder="t('teams.page.rolePlaceholder')"
              class="vxs-field vxs-compact w-full"
            />
          </label>
          <label class="min-w-32">
            <span class="mb-1 block text-small text-faint">{{ t('teams.fields.kind') }}</span>
            <select
              v-model="newMember.kind"
              class="vxs-field vxs-compact w-full"
            >
              <option value="agent">{{ t('teams.kind.aiAgent') }}</option>
              <option value="human">{{ t('teams.kind.person') }}</option>
            </select>
          </label>
          <label class="min-w-40">
            <span class="mb-1 block text-small text-faint">{{ t('teams.fields.reportsTo') }}</span>
            <select
              v-model="newMember.managerId"
              class="vxs-field vxs-compact w-full"
            >
              <option value="">{{ t('teams.page.noManager') }}</option>
              <option v-for="member in teams.members" :key="member.id" :value="member.id">
                {{ member.name }}
              </option>
            </select>
          </label>
          <div class="flex gap-2">
            <button
              type="submit"
              class="vxs-btn vxs-btn--filled"
              :disabled="teams.busy || !newMember.name.trim()"
            >
              {{ t('common.add') }}
            </button>
            <button
              type="button"
              class="vxs-btn vxs-btn--text"
              @click="memberFormOpen = false"
            >
              {{ t('common.cancel') }}
            </button>
          </div>
        </div>
      </form>

      <!-- The chart is the page's one band (`vxs-enter`, §7): it arrives under a header that
           stays still. The member rail beside it opens on a click, not on a navigation. -->
      <div class="teams-canvas vxs-enter min-h-0 flex-1">
        <EmptyState
          v-if="!teams.members.length && !teams.loading"
          :title="t('teams.page.emptyTitle')"
          :hint="t('teams.page.emptyHintEditing', { dir: '.voxarium_studio/teams/' })"
        >
          <template #icon><Users class="mx-auto mb-3 size-8 text-faint" /></template>
        </EmptyState>
        <OrgChart v-else @configure="configureMember" @delete="deleteMember" />
      </div>
    </section>

    <aside v-if="teams.editingMember" :id="memberId" class="teams-member w-96 min-w-0 shrink-0" :aria-label="t('teams.node.settingsFor', { name: teams.editingMember.name })">
      <MemberEditor ref="memberEditor" :member="teams.editingMember" @close="teams.editMember(null)" />
    </aside>
    </div>
  </div>
</template>

<style scoped>
.teams-page { container: teams-page / inline-size; }
.teams-switcher { display: none; }
.teams-canvas { container: teams-canvas / inline-size; }

/* Preserve the org chart, shared settings and the open editor. Selecting a pane
   changes display only, so unsaved settings and canvas navigation stay resident. */
@container teams-page (760px <= width < 1120px) {
  .teams-switcher[data-editing='true'] { display: flex; }
  .teams-workspace[data-editing='true']:not([data-active-pane='member']) .teams-member,
  .teams-workspace[data-active-pane='member'] .teams-settings { display: none; }
}

@container teams-page (width < 760px) {
  .teams-switcher { display: flex; }
  .teams-settings, .teams-member { width: 100%; border: none; }
  .teams-workspace:not([data-active-pane='chart']) .teams-chart,
  .teams-workspace:not([data-active-pane='settings']) .teams-settings,
  .teams-workspace:not([data-active-pane='member']) .teams-member { display: none; }
  .teams-canvas { min-height: 14rem; }
  .teams-settings :deep(fieldset) { min-inline-size: 0; }
  .teams-member :deep(.vxs-field) { min-inline-size: 0; max-inline-size: 100%; }
}

@container teams-canvas (width < 400px) {
  /* The legend and the Tidy action are independent Vue Flow overlays. At this
     width they overlap if they both occupy the top line. */
  .teams-canvas :deep(.vue-flow__panel.top.left) { inset-block-start: 2.75rem; }
}
</style>
