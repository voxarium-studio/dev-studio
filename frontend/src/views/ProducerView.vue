<script setup lang="ts">
/** Producer workspace: one pinned conversation and a horizontal live task strip (§10.11). */
import { ChevronLeft, ChevronRight, MessagesSquare, Plus, Trash2 } from 'lucide-vue-next'
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import ProducerControls from '@/components/chat/ProducerControls.vue'
import ChatHeaderChips from '@/components/chat/ChatHeaderChips.vue'
import ProducerPlan from '@/components/producer/ProducerPlan.vue'
import TaskConversation from '@/components/producer/TaskConversation.vue'
import { useDesktopPageTarget } from '@/desktop/page-state'
import { t } from '@/i18n'
import { producerActiveTasks } from '@/lib/producer'
import { rendererSession } from '@/session/project-session'
import { useChatStore } from '@/stores/chat'
import { useTeamsStore } from '@/stores/teams'

const chat = useChatStore()
const teams = useTeamsStore()
const route = useRoute()
const router = useRouter()
const loading = ref(true)
const activePane = ref<'chat' | 'tasks'>('chat')
const chatPaneId = useId()
const tasksPaneId = useId()
let alive = true
let selectionRequest = 0
onBeforeUnmount(() => { alive = false; selectionRequest++ })
const strip = ref<HTMLElement | null>(null)
const producerIds = computed(() => new Set(teams.teams.flatMap(team =>
  team.members.filter(member => member.builtin === 'producer').map(member => member.id))))
const conversations = computed(() => chat.chats.filter(item => producerIds.value.has(item.member_id)))
const selectedMemberId = computed(() => chat.view === 'new' ? chat.newMemberId : chat.activeChat?.member_id)
const team = computed(() => teams.teams.find(entry => entry.members.some(member =>
  member.id === selectedMemberId.value)) ?? teams.team)
const producer = computed(() => team.value?.members.find(member => member.builtin === 'producer'))
const tasks = computed(() => team.value ? producerActiveTasks(team.value.tasks, team.value.id) : [])
const selection = computed(() => chat.view === 'chat' ? chat.activeChatId ?? '' : '')
const changingChat = ref(false)

async function newChat(): Promise<void> {
  if (!producer.value || changingChat.value) return
  const request = ++selectionRequest
  changingChat.value = true
  try {
    const id = await chat.createProducerChat(producer.value.id)
    if (alive && request === selectionRequest && id && chat.activeChatId === id) {
      void router.replace({ path: '/producer', query: { chat: id } })
    }
  } finally {
    changingChat.value = false
  }
}

async function deleteChat(): Promise<void> {
  const id = selection.value
  if (!id || chat.busy || changingChat.value) return
  const request = ++selectionRequest
  changingChat.value = true
  try {
    const removed = await chat.remove(id)
    if (!alive || request !== selectionRequest || !removed || chat.view !== 'list') return
    const next = conversations.value[0]
    if (next) await selectChat(next.id)
    else {
      // Leave an empty composer; deleting the last conversation must not create another.
      chat.startNew(producer.value?.id)
      void router.replace({ path: '/producer' })
    }
  } finally {
    changingChat.value = false
  }
}

let pendingSelection: { id: string; promise: Promise<void> } | null = null
function selectChat(id: string): Promise<void> {
  if (pendingSelection?.id === id) return pendingSelection.promise
  const selection = { id, promise: Promise.resolve() }
  pendingSelection = selection
  selection.promise = openSelectedChat(id).finally(() => {
    if (pendingSelection === selection) pendingSelection = null
  })
  return selection.promise
}

async function openSelectedChat(id: string): Promise<void> {
  const conversation = conversations.value.find(item => item.id === id)
  if (!conversation) return
  const request = ++selectionRequest
  const owner = teams.teams.find(entry => entry.members.some(member => member.id === conversation.member_id))
  const opening = chat.openChat(id)
  if (owner && teams.activeTeamId !== owner.id) {
    teams.activeTeamId = owner.id
    try {
      await teams.refreshTeam()
    } catch (cause) {
      if (alive && request === selectionRequest) teams.error = cause instanceof Error ? cause.message : String(cause)
      return
    }
  }
  await opening
  if (!alive || request !== selectionRequest || chat.view !== 'chat' || chat.activeChatId !== id || chat.error) return
  if (!await chat.ensureProducerChat(id)) return
  if (!alive || request !== selectionRequest || chat.activeChatId !== id) return
  void router.replace({ path: '/producer', query: { chat: id } })
}

function scrollTasks(direction: number): void {
  if (!strip.value) return
  const card = strip.value.querySelector<HTMLElement>('.producer-task')
  strip.value.scrollBy({ left: direction * ((card?.offsetWidth ?? 320) + 12),
    behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
}

let initialLoad: Promise<void> = Promise.resolve()
onMounted(() => {
  initialLoad = initialise()
  return initialLoad
})

async function initialise(): Promise<void> {
  teams.subscribe()
  await Promise.all([teams.load(), chat.load()])
  if (!alive) return
  const explicit = typeof route.query.chat === 'string'
  const requested = explicit ? route.query.chat : chat.activeChatId
  // §5.3.6: an explicit desktop target must never become another conversation.
  const selected = conversations.value.find(item => item.id === requested)
    ?? ((!explicit || rendererSession.isLegacy) ? conversations.value[0] : undefined)
  if (selected) await selectChat(selected.id)
  else if (explicit && !rendererSession.isLegacy) chat.showList()
  else chat.startNew(producer.value?.id)
  if (!alive) return
  loading.value = false
}

useDesktopPageTarget('/producer', async (page, current) => {
  await initialLoad
  current()
  if (!alive) return false
  const id = page.query?.chat
  if (!id) return !loading.value && !teams.error && !chat.error
  if (!conversations.value.some(item => item.id === id)) return false
  if (pendingSelection?.id === id) await pendingSelection.promise
  else if (chat.view !== 'chat' || chat.activeChat?.id !== id || chat.error) await selectChat(id)
  current()
  return alive && chat.view === 'chat' && chat.activeChat?.id === id && chat.activeChatId === id
    && !chat.error && !teams.error
})

// Keep a newly created Producer conversation addressable and recover if deleted elsewhere.
watch(() => chat.activeChatId, id => {
  if (!loading.value && chat.view === 'chat' && conversations.value.some(item => item.id === id)) {
    void router.replace({ path: '/producer', query: { chat: id } })
  }
})
watch(() => chat.view, view => {
  // The page owns its conversation while the widget is docked in it. Once the corner
  // button has lifted that widget into a floating popup, the popup is in charge: the
  // page must not answer a "back to all chats" made in the popup by re-opening a
  // Producer chat inside it (§10.11).
  if (chat.open) return
  if (!loading.value && !changingChat.value && view === 'list') {
    if (!rendererSession.isLegacy && typeof route.query.chat === 'string') return
    const next = conversations.value[0]
    if (next) void selectChat(next.id)
    else {
      chat.startNew(producer.value?.id)
      void router.replace({ path: '/producer' })
    }
  }
})
watch(() => route.query.chat, id => {
  if (!loading.value && typeof id === 'string' && id !== chat.activeChatId) void selectChat(id)
})
</script>

<template>
  <div class="producer-page flex h-full min-h-0 flex-col" data-producer-workspace>
    <p v-if="teams.error" class="break-words px-4 py-2 text-danger" role="alert">{{ teams.error }}</p>
    <p v-if="chat.error && chat.view === 'list'" class="break-words px-4 py-2 text-danger" role="alert">{{ chat.error }}</p>
    <div class="producer-pane-switcher flex shrink-0 flex-wrap gap-1 border-b border-line px-2 py-1" role="group" :aria-label="t('producerPage.title')">
      <button type="button" class="vxs-btn vxs-btn--text" :class="{ 'vxs-btn--tonal': activePane === 'chat' }"
        :aria-pressed="activePane === 'chat'" :aria-controls="chatPaneId" @click="activePane = 'chat'">{{ t('producerPage.chat') }}</button>
      <button type="button" class="vxs-btn vxs-btn--text" :class="{ 'vxs-btn--tonal': activePane === 'tasks' }"
        :aria-pressed="activePane === 'tasks'" :aria-controls="tasksPaneId" @click="activePane = 'tasks'">{{ t('producerPage.tasks') }}</button>
    </div>
    <div class="producer-workspace min-h-0 flex-1" :data-active-pane="activePane">
      <section :id="chatPaneId" class="producer-pinned flex min-h-0 min-w-0 flex-col overflow-y-auto rounded-lg bg-surface" :aria-label="t('producerPage.chat')">
        <ProducerControls v-if="!loading && producer && chat.view === 'chat'" toolbar />
        <header class="shrink-0 border-b border-line">
          <div class="flex h-14 items-center gap-2 px-3">
            <select :value="selection" :disabled="loading" :aria-label="t('producerPage.selectChat')"
              class="vxs-field vxs-compact min-w-0 flex-1"
              @change="selectChat(($event.target as HTMLSelectElement).value)">
              <option value="" disabled>{{ t('producerPage.newChat') }}</option>
              <option v-for="item in conversations" :key="item.id" :value="item.id">{{ item.title || t('producerPage.chat') }}</option>
            </select>
            <button class="vxs-icon-btn vxs-icon-btn--compact shrink-0"
              :disabled="loading || !producer || changingChat" :data-vxs-tooltip="t('producerPage.newChatHint')" :aria-label="t('producerPage.newChat')" @click="newChat">
              <Plus class="size-4" />
            </button>
            <button class="vxs-btn vxs-btn--danger vxs-compact shrink-0"
              :disabled="loading || !selection || chat.busy || changingChat" :data-vxs-tooltip="t('producerPage.deleteChat')" :aria-label="t('producerPage.deleteChat')" @click="deleteChat">
              <Trash2 class="size-4 text-danger" />
            </button>
          </div>
          <ChatHeaderChips v-if="!loading && chat.view === 'chat' && producer && chat.activeChat?.member_id === producer.id"
            :chat="chat.activeChat" :member="producer" :messages="chat.activeMessages" :levels="teams.options?.effort_levels" />
        </header>
        <p v-if="loading" class="p-4 text-muted">{{ t('producerPage.loading') }}</p>
        <p v-else-if="!producer" class="p-4 text-muted">{{ t('producerPage.noProducer') }}</p>
        <div class="producer-conversation" :class="{ hidden: loading || !producer }">
          <ProducerPlan :items="chat.view === 'chat' ? chat.activeChat?.producer_checklist ?? [] : []" />
          <!-- One persistent widget retains attachments and drafts across page navigation.
               The corner button can lift it out into a popup (§10.9), so say where it went
               rather than leave a blank half of the column. -->
          <div id="producer-chat" class="min-h-0 min-w-0" :class="chat.open ? 'grid place-items-center p-4 text-center text-small text-faint' : ''">
            <p v-if="chat.open">{{ t('producerPage.chatInPopup') }}</p>
          </div>
        </div>
      </section>
      <section :id="tasksPaneId" class="producer-tasks flex min-h-0 min-w-0 flex-col" :aria-label="t('producerPage.tasks')">
        <header class="flex min-h-14 shrink-0 flex-wrap items-center gap-2 px-3 py-2">
          <MessagesSquare class="size-4 text-faint" />
          <h2 class="vxs-type-title min-w-0">{{ t('producerPage.tasks') }}</h2>
          <span class="rounded-pill bg-inset px-2 text-small tabular-nums text-muted">{{ tasks.length }}</span>
          <div v-if="tasks.length" class="ml-auto flex gap-1">
            <button class="vxs-icon-btn vxs-icon-btn--compact"
              :aria-label="t('producerPage.previous')" :data-vxs-tooltip="t('producerPage.previous')" @click="scrollTasks(-1)"><ChevronLeft class="size-4" /></button>
            <button class="vxs-icon-btn vxs-icon-btn--compact"
              :aria-label="t('producerPage.next')" :data-vxs-tooltip="t('producerPage.next')" @click="scrollTasks(1)"><ChevronRight class="size-4" /></button>
          </div>
        </header>
        <div v-if="!tasks.length" class="m-auto max-w-sm p-6 text-center">
          <MessagesSquare class="mx-auto mb-3 size-8 text-faint" />
          <h3 class="vxs-type-title">{{ t('producerPage.emptyTasks') }}</h3>
          <p class="vxs-type-body mt-2 text-muted">{{ t('producerPage.emptyTasksHint') }}</p>
        </div>
        <div v-else ref="strip" class="producer-strip min-h-0 flex-1" tabindex="0" :aria-label="t('producerPage.tasks')">
          <TaskConversation v-for="task in tasks" :key="task.id" :task="task"
            class="producer-task rounded-lg bg-surface" />
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.producer-page { container: producer-workspace / inline-size; }
.producer-pane-switcher { display: none; }
.producer-workspace { display: grid; grid-template-columns: clamp(360px, calc(26% + 160px), 580px) minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); }
/* §10.11: keep the checklist and docked composer usable when the settings wrap.
   In a short column the pinned pane scrolls instead of shrinking their rows to zero. */
.producer-conversation {
  --producer-plan-min: 5.5rem;
  --producer-chat-min: max(16rem, 19em);
  display: grid;
  flex: 1 0 calc(var(--producer-plan-min) + var(--producer-chat-min));
  min-height: 0;
  grid-template-rows: minmax(var(--producer-plan-min), 1fr) minmax(var(--producer-chat-min), 2fr);
}
.producer-conversation.hidden { display: none; }
.producer-strip { display: flex; gap: 12px; overflow-x: auto; overscroll-behavior-x: contain; padding: 0 0 0 12px; }
/* §10.11: the strip owns the card width independently of the Tasks dialog. */
.producer-task { flex: 0 0 calc((100% + 200px - 24px) / 2.5 - 100px); min-width: min(100%, 360px); }
@container producer-workspace (width < 760px) {
  .producer-pane-switcher { display: flex; }
  .producer-workspace { grid-template-columns: minmax(0, 1fr); }
  .producer-workspace[data-active-pane='chat'] .producer-tasks,
  .producer-workspace[data-active-pane='tasks'] .producer-pinned { display: none; }
  .producer-task { flex-basis: 100%; }
  .producer-strip { padding-inline-start: 0; }
  .producer-tasks { overflow-y: auto; }
  .producer-strip { min-block-size: 16rem; }
  @media (width >= 600px) {
    .producer-workspace { padding-block-end: 3.5rem; }
  }
}
</style>
