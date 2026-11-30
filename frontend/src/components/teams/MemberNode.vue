<script setup lang="ts">
/**
 * One member on the org canvas.
 *
 * Four handles, and the pairing is what carries the meaning: the top and bottom ones are
 * the **management vertical** (`manager_id`), the side ones are a **sideways route**
 * (`can_assign_to`, §10.4). Drawing a connection is the edit — that is why the handles are
 * labelled and why the two kinds cannot be joined to each other.
 *
 * `data.editing` is the chart's lock. The handles and the context menu are the affordances
 * that *change* the team, so they are hidden while it is on rather than merely inert — an
 * offered handle that refuses to connect is worse than no handle. They are hidden, not
 * removed: an edge needs its handle mounted to have something to anchor to.
 *
 * Buttons carry `nodrag` so pressing one does not start a canvas drag instead.
 *
 * An agent's skills (§10.10) are a row of their own under the name: what the member has been
 * equipped with is read off the chart as often as who they report to. Read from
 * `data.member`, which the chart's watcher repaints, so giving a skill in the rail shows here
 * without rebuilding the node; the skills store only decides whether a name is still a skill.
 */
import { GraduationCap, Trash2 } from 'lucide-vue-next'
import { Handle, Position } from '@vue-flow/core'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

import type { TeamMember } from '@/api/types'
import MemberMark from '@/components/teams/MemberMark.vue'
import ModelSelector from '@/components/ui/ModelSelector.vue'
import { t } from '@/i18n'
import { skillChips, skillDisplayName } from '@/lib/skills'
import { statusColor } from '@/lib/status'
import { useSkillsStore } from '@/stores/skills'
import { useTeamsStore } from '@/stores/teams'

const props = defineProps<{
  data: {
    member: TeamMember
    /** Painted on by the chart's watcher, so a task count never rebuilds the node. */
    active: number
    review: number
    waiting: number
    routesToAnyone: boolean
    /** The chart's lock, painted on by its watcher so toggling it never rebuilds a node. */
    editing: boolean
    onDelete: (memberId: string) => void
  }
  selected?: boolean
}>()

const menu = ref(false)
const menuRoot = ref<HTMLElement | null>(null)
const deleteButton = ref<HTMLButtonElement | null>(null)
const trigger = ref<HTMLElement | null>(null)
const menuPosition = ref({ left: '0px', top: '0px' })
function closeMenu(restore = true) {
  menu.value = false
  if (restore && trigger.value?.isConnected) trigger.value.focus()
}
async function openMenu(event: MouseEvent | KeyboardEvent) {
  event.preventDefault()
  event.stopPropagation()
  trigger.value = event.currentTarget as HTMLElement
  const rect = trigger.value.getBoundingClientRect()
  const keyboard = event instanceof KeyboardEvent || (event.clientX === 0 && event.clientY === 0)
  const x = keyboard ? rect.left : event.clientX
  const y = keyboard ? rect.bottom : event.clientY
  menu.value = true
  await nextTick()
  if (!menu.value || !menuRoot.value) return
  const bounds = menuRoot.value.getBoundingClientRect()
  menuPosition.value = { left: `${Math.max(8, Math.min(x, window.innerWidth - bounds.width - 8))}px`, top: `${Math.max(8, Math.min(y, window.innerHeight - bounds.height - 8))}px` }
  if (deleteButton.value?.disabled) menuRoot.value.focus()
  else deleteButton.value?.focus()
}
function onKeydown(event: KeyboardEvent) {
  if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) void openMenu(event)
}
function onMenuKeydown(event: KeyboardEvent) {
  event.stopPropagation()
  if (event.key === 'Escape' || event.key === 'Tab') {
    if (event.key === 'Escape') event.preventDefault()
    closeMenu()
  } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
    event.preventDefault()
    deleteButton.value?.focus()
  }
}
function requestDelete() { closeMenu(false); props.data.onDelete(props.data.member.id) }
function dismissMenu() { closeMenu(false) }
onMounted(() => {
  window.addEventListener('resize', dismissMenu)
  window.addEventListener('scroll', dismissMenu, true)
  window.addEventListener('blur', dismissMenu)
})
onBeforeUnmount(() => {
  window.removeEventListener('resize', dismissMenu)
  window.removeEventListener('scroll', dismissMenu, true)
  window.removeEventListener('blur', dismissMenu)
})

const member = computed(() => props.data.member)
const teams = useTeamsStore()
const selection = ref({ backend: member.value.agent_backend, model: member.value.model })
watch(member, value => { if (!pendingModel) selection.value = { backend: value.agent_backend, model: value.model } })
let modelTimer: ReturnType<typeof setTimeout> | null = null
let pendingModel: { backend: string; model: string } | null = null
function setModel(backend: string | null, model: string | null): void {
  pendingModel = { backend: backend ?? member.value.agent_backend, model: model ?? '' }
  selection.value = pendingModel
  if (modelTimer) clearTimeout(modelTimer)
  modelTimer = setTimeout(() => {
    const choice = pendingModel
    pendingModel = null
    modelTimer = null
    if (choice) void teams.saveMember(member.value.id, { agent_backend: choice.backend, model: choice.model })
  }, 500)
}
onBeforeUnmount(() => {
  if (modelTimer) clearTimeout(modelTimer)
  if (pendingModel) void teams.saveMember(member.value.id, {
    agent_backend: pendingModel.backend, model: pendingModel.model,
  })
})
const isHuman = computed(() => member.value.kind === 'human')
const avatar = computed(() => member.value.avatar_color ?? 'var(--vxs-accent)')

/** Message keys rather than words, resolved in the template, so the chips follow the language. */
const badges = computed(() =>
  (
    [
      {
        count: props.data.waiting,
        status: 'pending',
        label: 'teams.node.inbox',
        hint: 'teams.node.inboxHint',
      },
      {
        count: props.data.active,
        status: 'in_progress',
        label: 'teams.node.active',
        hint: 'teams.node.activeHint',
      },
      {
        count: props.data.review,
        status: 'needs_review',
        label: 'teams.node.review',
        hint: 'teams.node.reviewHint',
      },
    ] as const
  ).filter((badge) => badge.count > 0),
)

const skillsStore = useSkillsStore()

/** How many skills fit on a 220px card before the rest become "+N"; the tooltip names them all. */
const SHOWN_SKILLS = 3

/** A person has no session to tell, so a list kept from when they were an agent is not drawn. */
const skills = computed(() =>
  isHuman.value ? [] : skillChips(member.value.skills ?? [], skillsStore.skills),
)
const shownSkills = computed(() => skills.value.slice(0, SHOWN_SKILLS))
const skillsTitle = computed(() =>
  skills.value
    .map((chip) =>
      chip.missing
        ? t('teams.node.skillMissing', { name: chip.name })
        : chip.skill?.description
          ? `${skillDisplayName(chip.skill)} — ${chip.skill.description}`
          : chip.skill ? skillDisplayName(chip.skill) : chip.name,
    )
    .join('\n'),
)
</script>

<template>
  <div
    class="member"
    :class="{ 'member-selected': selected, 'member-locked': !data.editing }"
    :style="{ '--member-accent': avatar }"
    tabindex="0" aria-haspopup="menu" :aria-expanded="menu"
    @contextmenu="openMenu" @keydown="onKeydown"
  >
    <Handle
      id="manager"
      type="target"
      :position="Position.Top"
      :data-vxs-tooltip="t('teams.node.handleManager')"
    />
    <Handle
      id="route-in"
      type="target"
      :position="Position.Left"
      class="route-handle"
      :data-vxs-tooltip="t('teams.node.handleRouteIn')"
    />

    <div class="flex items-center gap-2 px-2 py-1.5">
      <!-- The member's icon where they have chosen one, their initials where they have not
           — one rule, drawn here and on every card by `MemberMark`. -->
      <MemberMark :member="member" variant="badge" />

      <span class="min-w-0 flex-1">
        <span class="block truncate font-medium">{{ member.name }}</span>
        <span class="block truncate text-small text-faint">
          {{ member.role_title || (isHuman ? t('teams.kind.person') : t('teams.kind.agent')) }}
        </span>
      </span>


    </div>

    <div v-if="!isHuman" class="nodrag border-t border-line-subtle px-2 py-1" @pointerdown.stop @click.stop>
      <ModelSelector :backend="selection.backend" :model="selection.model" :options="teams.options"
        :disabled="!data.editing" @change="setModel" />
    </div>

    <!-- Only when there are any, like the task load below: an agent with no skills is the
         default, and a row saying so on every card would be noise. -->
    <!-- Wrapped rather than cut: a skill's name is the whole of what the chip says, and two
         names sharing one line of a 220px card were each cut down to a few letters. -->
    <div
      v-if="skills.length"
      class="flex items-start gap-1.5 border-t border-line-subtle px-2 py-1"
      :data-vxs-tooltip="skillsTitle"
    >
      <GraduationCap class="mt-1 size-3 shrink-0" style="color: var(--vxs-nav-skills)" />
      <span class="flex min-w-0 flex-wrap items-center gap-1">
        <span
          v-for="chip in shownSkills"
          :key="chip.name"
          class="max-w-full truncate rounded-sm bg-inset px-1.5 py-0.5 font-mono text-small"
          :class="chip.missing ? 'text-warning line-through' : 'text-muted'"
        >
          {{ chip.skill ? skillDisplayName(chip.skill) : chip.name }}
        </span>
        <span v-if="skills.length > SHOWN_SKILLS" class="text-small text-faint">
          +{{ skills.length - SHOWN_SKILLS }}
        </span>
      </span>
    </div>

    <!-- Task load only, and only when there is any: assigning work happens on the Tasks
         page, so this row is read-only context and an empty bar is just a bar. -->
    <div
      v-if="badges.length || data.routesToAnyone"
      class="flex items-center gap-1 border-t border-line-subtle px-2 py-1"
    >
      <span
        v-for="badge in badges"
        :key="badge.label"
        class="shrink-0 rounded-sm px-1.5 py-0.5 text-small"
        :style="{
          color: statusColor(badge.status),
          background: `color-mix(in oklab, ${statusColor(badge.status)} 14%, transparent)`,
        }"
        :data-vxs-tooltip="t(badge.hint, { count: badge.count })"
      >
        {{ t(badge.label, { count: badge.count }) }}
      </span>
      <span
        v-if="data.routesToAnyone"
        class="shrink-0 rounded-sm border border-dashed border-line px-1.5 py-0.5 text-small text-faint"
        :data-vxs-tooltip="t('teams.node.anyoneTitle')"
      >
        {{ t('teams.node.anyone') }}
      </span>
    </div>

    <Handle
      id="reports"
      type="source"
      :position="Position.Bottom"
      :data-vxs-tooltip="t('teams.node.handleReports')"
    />
    <Handle
      id="route-out"
      type="source"
      :position="Position.Right"
      class="route-handle"
      :data-vxs-tooltip="t('teams.node.handleRouteOut')"
    />
  </div>
  <Teleport to="body">
    <template v-if="menu">
      <div class="fixed inset-0 z-50" @pointerdown="closeMenu()" @contextmenu.prevent="closeMenu()" />
      <div ref="menuRoot" tabindex="-1" role="menu" :aria-label="member.name" class="vxs-menu fixed z-50 w-44 max-w-[calc(100vw-16px)]" :style="menuPosition"
        @keydown="onMenuKeydown" @contextmenu.prevent
        @focusout="event => { if (!menuRoot?.contains(event.relatedTarget as Node)) closeMenu(false) }">
        <button ref="deleteButton" type="button" role="menuitem" class="vxs-menu-item vxs-menu-item--danger flex w-full items-center gap-2 text-left"
          :disabled="!!member.builtin || !data.editing" @click="requestDelete">
          <Trash2 class="size-4 text-danger" aria-hidden="true" /><span class="text-danger">{{ t('common.delete') }}</span>
        </button>
      </div>
    </template>
  </Teleport>
</template>

<style scoped>
.member {
  width: 220px;
  border: 2px solid var(--vxs-border);
  border-left: 3px solid var(--member-accent);
  border-radius: var(--vxs-radius-lg);
  background: var(--vxs-bg-surface);
  box-shadow: var(--vxs-shadow-md);
  overflow: hidden;
}

.member-selected {
  border-color: var(--vxs-accent);
}

/* Locked: no handles to aim at, and the card does not claim to be draggable. Hidden rather
   than unmounted so the edges keep their anchor points. */
/* `visibility`, not `opacity`: it keeps the layout box Vue Flow measures to anchor an edge,
   while taking the handle out of the accessibility tree — a locked chart should not offer
   "drop a manager's line here" to a screen reader either. */
.member-locked :deep(.vue-flow__handle) {
  visibility: hidden;
  pointer-events: none;
}

.member-locked {
  cursor: default;
}

/* Sideways routes are a different relationship, so their handles read differently from
   the vertical ones — square and hollow against the vertical's filled dot. */
.route-handle {
  border-radius: 2px;
  background: var(--vxs-bg-surface);
  border: 1px solid var(--vxs-accent);
}
</style>
