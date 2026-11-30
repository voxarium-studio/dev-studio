<script setup lang="ts">
/** The same chat list in the popup and the Chats page (§10.9). */
import { Bot, MessagesSquare, Plus, Trash2 } from 'lucide-vue-next'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import MemberMark from '@/components/teams/MemberMark.vue'
import { t } from '@/i18n'
import I18nT from '@/i18n/I18nT.vue'
import { formatTime } from '@/lib/status'
import { useChatStore } from '@/stores/chat'
import { useTeamsStore } from '@/stores/teams'

defineProps<{ variant?: 'page' }>()

const chat = useChatStore()
const teams = useTeamsStore()
const agents = computed(() => teams.members.filter(member => member.kind === 'agent'))
const rowMember = (id: string) => teams.memberById.get(id) ?? null
const currentChat = (id: string) => chat.view === 'chat' && chat.activeChatId === id

// Follow FileContextMenu's single, body-teleported menu pattern (§10.9).
const menu = shallowRef<{ id: string; x: number; y: number; trigger: HTMLElement } | null>(null)
const menuRoot = ref<HTMLElement | null>(null)
const deleteButton = ref<HTMLButtonElement | null>(null)
const position = ref({ left: '0px', top: '0px' })

function closeMenu(restoreFocus = true) {
  const trigger = menu.value?.trigger
  menu.value = null
  if (restoreFocus && trigger?.isConnected) trigger.focus()
}

async function openMenu(event: MouseEvent | KeyboardEvent, id: string) {
  event.preventDefault()
  event.stopPropagation()
  const trigger = event.currentTarget as HTMLElement
  const rect = trigger.getBoundingClientRect()
  const keyboard = event instanceof KeyboardEvent || (event.clientX === 0 && event.clientY === 0)
  const current = { id, x: keyboard ? rect.left : event.clientX, y: keyboard ? rect.bottom : event.clientY, trigger }
  menu.value = current
  await nextTick()
  if (menu.value !== current || !menuRoot.value) return
  const bounds = menuRoot.value.getBoundingClientRect()
  // Measure rather than estimate so either language stays inside the viewport.
  position.value = {
    left: `${Math.max(8, Math.min(current.x, window.innerWidth - bounds.width - 8))}px`,
    top: `${Math.max(8, Math.min(current.y, window.innerHeight - bounds.height - 8))}px`,
  }
  deleteButton.value?.focus()
}

function onRowKeydown(event: KeyboardEvent, id: string) {
  if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) void openMenu(event, id)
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

function removeChat() {
  const id = menu.value?.id
  closeMenu()
  if (id) void chat.remove(id)
}

function dismissMenu() { closeMenu() }
function onScroll(event: Event) {
  if (!(event.target instanceof Node) || !menuRoot.value?.contains(event.target)) closeMenu()
}
onMounted(() => {
  window.addEventListener('resize', dismissMenu)
  window.addEventListener('scroll', onScroll, true)
  window.addEventListener('blur', dismissMenu)
})
onBeforeUnmount(() => {
  window.removeEventListener('resize', dismissMenu)
  window.removeEventListener('scroll', onScroll, true)
  window.removeEventListener('blur', dismissMenu)
})
watch(() => chat.chats.map(entry => entry.id), ids => {
  if (menu.value && !ids.includes(menu.value.id)) closeMenu(false)
})
</script>

<template>
  <div class="min-h-0 flex-1 overflow-y-auto" :class="{ 'chat-list--page': variant === 'page' }">
    <p v-if="chat.error && chat.view === 'list'" role="alert" class="chat-list__error px-3 py-2 text-small text-danger">{{ chat.error }}</p>
    <p v-if="chat.loading && !chat.loaded" class="chat-list__message p-4 text-faint">{{ t('common.loading') }}</p>
    <p v-else-if="!chat.chats.length && !agents.length && teams.members.length" class="chat-list__message p-4 text-faint">
      <I18nT keypath="chat.list.peopleOnly">
        <template #teams>
          <RouterLink to="/teams" class="text-accent hover:underline">
            {{ t('chat.page.teams') }}
          </RouterLink>
        </template>
      </I18nT>
    </p>
    <div v-else-if="!chat.chats.length" class="chat-list__empty flex h-full flex-col items-center justify-center gap-3 p-4 text-center">
      <div v-if="variant === 'page'" class="chat-list__empty-mark" aria-hidden="true">
        <MessagesSquare class="size-6" />
      </div>
      <p class="chat-list__message max-w-[16rem] text-faint">{{ t('chat.list.empty') }}</p>
      <button
        v-if="agents.length"
        type="button"
        class="vxs-btn vxs-btn--tonal"
        :class="{ 'vxs-compact': variant !== 'page' }"
        @click="chat.startNew()"
      >
        <Plus class="size-4 shrink-0" aria-hidden="true" />
        <span>{{ t('chat.newChat') }}</span>
      </button>
    </div>
    <ul v-else class="chat-list__items py-1" role="list">
      <li v-for="entry in chat.chats" :key="entry.id">
        <button
          type="button"
          class="chat-list__row vxs-list-action flex w-full items-center gap-2 px-3 text-left"
          :aria-current="currentChat(entry.id) ? 'true' : undefined"
          :data-selected="variant === 'page' && currentChat(entry.id) ? 'true' : undefined"
          aria-haspopup="menu"
          :aria-expanded="menu?.id === entry.id"
          @contextmenu="openMenu($event, entry.id)"
          @keydown="onRowKeydown($event, entry.id)"
          @click="chat.openChat(entry.id)"
        >
          <template v-if="variant === 'page'">
            <span class="chat-list__avatar" aria-hidden="true">
              <MemberMark v-if="rowMember(entry.member_id)" :member="rowMember(entry.member_id)" variant="badge" :corner="false" />
              <span v-else class="chat-list__fallback"><Bot class="size-4" /></span>
            </span>
            <span class="chat-list__body">
              <span class="chat-list__title truncate">{{ entry.title || t('chat.newChat') }}</span>
              <span class="chat-list__support flex items-center gap-1.5">
                <span
                  v-if="entry.is_running || chat.unread.has(entry.id)"
                  class="chat-list__dot size-2 shrink-0 rounded-full"
                  :class="{ 'vxs-dot-live': entry.is_running }"
                  :data-vxs-tooltip="t(entry.is_running ? 'chat.answering' : 'chat.list.newReply')"
                >
                  <span class="sr-only">{{ t(entry.is_running ? 'chat.answering' : 'chat.list.newReply') }}</span>
                </span>
                <span class="chat-list__member min-w-0 flex-1 truncate">{{ rowMember(entry.member_id)?.name ?? entry.member_id }}</span>
                <span v-if="entry.producer_mode" class="chat-list__kind shrink-0">{{ t('chat.producer.label') }}</span>
              </span>
              <span v-if="entry.last_message_at" class="chat-list__time truncate">{{ formatTime(entry.last_message_at) }}</span>
            </span>
          </template>
          <template v-else>
            <MemberMark
              :member="rowMember(entry.member_id)"
              variant="badge"
              :corner="false"
              class="shrink-0"
            />
            <span class="min-w-0 flex-1 leading-tight">
              <span class="flex items-baseline gap-2">
                <span class="truncate font-medium">
                  {{ rowMember(entry.member_id)?.name ?? entry.member_id }}
                </span>
                <span class="ml-auto shrink-0 text-small text-faint">
                  {{ formatTime(entry.last_message_at) }}
                </span>
              </span>
              <span class="flex items-center gap-1.5 text-small text-muted">
                <span
                  v-if="entry.is_running"
                  class="vxs-dot-live size-1.5 shrink-0 rounded-full bg-accent"
                  :data-vxs-tooltip="t('chat.answering')"
                />
                <span
                  v-else-if="chat.unread.has(entry.id)"
                  class="size-1.5 shrink-0 rounded-full bg-accent"
                  :data-vxs-tooltip="t('chat.list.newReply')"
                />
                <span class="truncate">{{ entry.title || t('chat.newChat') }}</span>
                <span v-if="entry.producer_mode" class="shrink-0 rounded-pill bg-accent-soft px-1.5 text-accent">
                  {{ t('chat.producer.label') }}
                </span>
              </span>
            </span>
          </template>
        </button>
      </li>
    </ul>
  </div>

  <Teleport to="body">
    <template v-if="menu">
      <div
        class="fixed inset-0 z-50"
        @pointerdown="closeMenu()"
        @contextmenu.prevent="closeMenu()"
      />
      <div
        ref="menuRoot"
        role="menu"
        :aria-label="chat.chats.find(entry => entry.id === menu?.id)?.title || t('chat.newChat')"
        class="vxs-menu fixed z-50 w-44 max-w-[calc(100vw-16px)] max-h-[calc(100vh-16px)] overflow-y-auto"
        :style="position"
        @keydown="onMenuKeydown"
        @contextmenu.prevent
        @focusout="event => { if (!menuRoot?.contains(event.relatedTarget as Node)) closeMenu(false) }"
      >
        <button
          ref="deleteButton"
          type="button"
          role="menuitem"
          class="vxs-menu-item vxs-menu-item--danger flex w-full items-center gap-2 text-left"
          @click="removeChat"
        >
          <Trash2 class="size-4 text-danger" aria-hidden="true" />
          <span class="text-danger">{{ t('common.delete') }}</span>
        </button>
      </div>
    </template>
  </Teleport>
</template>

<style scoped>
/* §10.9: the page pane uses a two-line Material list (§7); the shared popup stays compact. */
.chat-list--page {
  display: flex;
  flex-direction: column;
  container: chat-list / inline-size;
  background: var(--md-sys-color-surface-container-low);
}

.chat-list--page .chat-list__items {
  display: grid;
  flex: none;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--vxs-space-1);
  padding: var(--vxs-space-2);
}

.chat-list--page .chat-list__row {
  min-block-size: 72px;
  gap: var(--vxs-space-2);
  padding: var(--vxs-space-2) var(--vxs-space-3);
  border-radius: var(--md-sys-shape-corner-large);
  text-align: start;
}

.chat-list--page .chat-list__row:not([data-selected='true']) { --_control-fg: var(--md-sys-color-on-surface); }

.chat-list__avatar {
  display: grid;
  flex: none;
  inline-size: 40px;
  place-items: center;
}

.chat-list__fallback,
.chat-list__empty-mark {
  display: grid;
  flex: none;
  place-items: center;
  border-radius: var(--md-sys-shape-corner-full);
  background: var(--md-sys-color-secondary-container);
  color: var(--md-sys-color-on-secondary-container);
}

.chat-list__fallback { inline-size: 28px; block-size: 28px; }
.chat-list__empty-mark { inline-size: 56px; block-size: 56px; }

.chat-list__body {
  display: grid;
  flex: 1;
  min-inline-size: 0;
  grid-template-columns: minmax(0, 1fr) minmax(0, auto);
  column-gap: var(--vxs-space-2);
  align-items: baseline;
}

.chat-list__title {
  font: var(--md-sys-typescale-label-large-weight) var(--md-sys-typescale-label-large-size) /
    var(--md-sys-typescale-label-large-line-height) var(--md-sys-typescale-label-large-font);
  letter-spacing: var(--md-sys-typescale-label-large-tracking);
}

.chat-list__support,
.chat-list__time,
.chat-list--page .chat-list__message {
  color: var(--md-sys-color-on-surface-variant);
}

.chat-list__member,
.chat-list--page .chat-list__message {
  font: var(--md-sys-typescale-body-medium-weight) var(--md-sys-typescale-body-medium-size) /
    var(--md-sys-typescale-body-medium-line-height) var(--md-sys-typescale-body-medium-font);
}

.chat-list__row[data-selected='true'] :is(.chat-list__support, .chat-list__time) { color: inherit; }
.chat-list__time {
  grid-area: 1 / 2;
  max-inline-size: 8rem;
  font-size: var(--vxs-text-small);
  font-variant-numeric: tabular-nums;
}
.chat-list__support { grid-column: 1 / -1; }
.chat-list__dot { background: var(--md-sys-color-primary); }
.chat-list__kind {
  padding-inline: var(--vxs-space-2);
  border-radius: var(--md-sys-shape-corner-full);
  background: var(--md-sys-color-surface-container-highest);
  color: var(--md-sys-color-on-surface-variant);
  font-size: var(--vxs-text-small);
}

.chat-list--page .chat-list__error {
  flex: none;
  margin: var(--vxs-space-2) var(--vxs-space-2) 0;
  padding: var(--vxs-space-2) var(--vxs-space-3);
  border: 1px solid var(--md-sys-color-outline-variant);
  border-radius: var(--md-sys-shape-corner-medium);
  color: var(--md-sys-color-error);
  overflow-wrap: anywhere;
}

.chat-list--page .chat-list__empty { height: auto; flex: 1 0 auto; }

/* At the pane's minimum width, keep the title legible instead of squeezing
   it next to a localized date. Let the badge wrap below the member if needed. */
@container chat-list (width <= 248px) {
  .chat-list__avatar { inline-size: 32px; }
  .chat-list__body { grid-template-columns: minmax(0, 1fr); }
  .chat-list__time { grid-area: auto; max-inline-size: none; }
  .chat-list__support { flex-wrap: wrap; }
  .chat-list__member { flex-basis: calc(100% - 16px); }
  .chat-list__kind { max-inline-size: 100%; overflow-wrap: anywhere; }
}

@media (forced-colors: active) {
  .chat-list--page .chat-list__row[data-selected='true'] { border-color: Highlight; }
  .chat-list__dot { outline: 1px solid ButtonText; }
}
</style>
