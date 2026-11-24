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
import { computed, onMounted, onUnmounted, ref, shallowRef } from 'vue'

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
  <div class="flex h-full">
    <aside class="w-[22rem] shrink-0 border-r border-line bg-surface">
      <TeamSettings />
    </aside>
    <section class="flex min-w-0 flex-1 flex-col">
      <header class="vxs-pane flex shrink-0 flex-wrap items-center gap-2 border-b border-pane px-pane py-2">
        <span class="flex-1 truncate text-title font-medium">
          {{ teams.team?.name ?? t('teams.page.fallbackTitle') }}
        </span>
        <span class="order-last w-full text-small text-faint">
          {{ t('teams.page.savesAsYouGo') }}
        </span>
        <button
          class="flex shrink-0 items-center gap-1.5 rounded-pill border border-line px-3 py-1 hover:bg-hover"
          :title="t('teams.page.addMemberTitle')"
          @click="openMemberForm()"
        >
          <UserPlus class="size-3.5" />
          {{ t('teams.page.addMember') }}
        </button>
      </header>

      <!-- A remote executor is an authorized destination, not a member of the local org. -->
      <details class="shrink-0 border-b border-line px-pane py-2" open>
        <summary class="cursor-pointer text-small font-medium">{{ t('aiAccess.assignment.teamExecutors') }}</summary>
        <div class="mt-2 max-h-36 space-y-1 overflow-y-auto text-small">
          <ul class="flex flex-wrap gap-1.5">
            <li v-for="member in localAgents" :key="member.id" class="rounded-pill border border-line px-2 py-0.5">
              <bdi>{{ t('aiAccess.assignment.localMember', { name: member.name }) }}</bdi>
            </li>
            <li v-for="row in assignments" :key="row.key" class="rounded-pill border border-line px-2 py-0.5"
              :title="`${row.target.executor_registration_id}/${row.teamId}/${row.memberId}/${row.grantId}`">
              <bdi>{{ remoteLabel(row) }}</bdi>
              <span v-if="!row.executorEpoch" class="text-faint"> · {{ t('aiAccess.requester.offline') }}</span>
            </li>
          </ul>
          <div class="flex flex-wrap items-center gap-2">
            <p v-if="directory === 'loading'" role="status" class="text-faint">{{ t('aiAccess.assignment.loading') }}</p>
            <p v-else-if="directory === 'unavailable'" role="status" class="text-faint">{{ t('aiAccess.assignment.unavailable') }}</p>
            <p v-else-if="directory === 'ready' && !assignments.length" role="status" class="text-faint">{{ t('aiAccess.assignment.noGrant') }}</p>
            <button v-if="directory !== 'loading' && directory !== 'notBound'" type="button" class="vxs-btn" @click="loadAssignments">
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
              class="w-full rounded-md border border-line bg-inset px-2 py-1 outline-none focus:border-accent"
            />
          </label>
          <label class="min-w-40 flex-1">
            <span class="mb-1 block text-small text-faint">{{ t('teams.fields.role') }}</span>
            <input
              v-model="newMember.roleTitle"
              :placeholder="t('teams.page.rolePlaceholder')"
              class="w-full rounded-md border border-line bg-inset px-2 py-1 outline-none focus:border-accent"
            />
          </label>
          <label class="min-w-32">
            <span class="mb-1 block text-small text-faint">{{ t('teams.fields.kind') }}</span>
            <select
              v-model="newMember.kind"
              class="w-full rounded-md border border-line bg-inset px-2 py-1 outline-none focus:border-accent"
            >
              <option value="agent">{{ t('teams.kind.aiAgent') }}</option>
              <option value="human">{{ t('teams.kind.person') }}</option>
            </select>
          </label>
          <label class="min-w-40">
            <span class="mb-1 block text-small text-faint">{{ t('teams.fields.reportsTo') }}</span>
            <select
              v-model="newMember.managerId"
              class="w-full rounded-md border border-line bg-inset px-2 py-1 outline-none focus:border-accent"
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
              class="vxs-btn-primary px-3 py-1.5 font-medium text-on-accent disabled:opacity-50"
              :disabled="teams.busy || !newMember.name.trim()"
            >
              {{ t('common.add') }}
            </button>
            <button
              type="button"
              class="rounded-md border border-line px-3 py-1.5 hover:bg-hover"
              @click="memberFormOpen = false"
            >
              {{ t('common.cancel') }}
            </button>
          </div>
        </div>
      </form>

      <!-- The chart is the page's one band (`vxs-enter`, §7): it arrives under a header that
           stays still. The member rail beside it opens on a click, not on a navigation. -->
      <div class="vxs-enter min-h-0 flex-1">
        <EmptyState
          v-if="!teams.members.length && !teams.loading"
          :title="t('teams.page.emptyTitle')"
          :hint="t('teams.page.emptyHintEditing', { dir: '.voxarium_studio/teams/' })"
        >
          <template #icon><Users class="mx-auto mb-3 size-8 text-faint" /></template>
        </EmptyState>
        <OrgChart v-else @configure="teams.editMember($event)" />
      </div>
    </section>

    <aside v-if="teams.editingMember" class="w-96 shrink-0">
      <MemberEditor :member="teams.editingMember" @close="teams.editMember(null)" />
    </aside>
  </div>
</template>
