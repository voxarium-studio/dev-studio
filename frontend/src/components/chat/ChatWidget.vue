<script setup lang="ts">
/**
 * Chat with a team member — a floating popup or the two-pane Chats page (§10.9).
 *
 * The floating widget sits beside the routed surface, above the status bar (§6.1), and its
 * corner button is on every page. Docking teleports the same instance into the Chats or the
 * Producer page (§10.9) — the Producer page only while the popup is closed, so the button
 * there can lift the conversation out of its slot and back.
 *
 * What the member is told with each message is decided here, because only the component
 * sees all three sources: the route (the section, the Explorer's file), the docs store (the
 * open document and its live heading) and the page's text selection, watched through
 * `selectionchange` and kept as *the last non-empty selection made outside the popup* — a
 * click into the composer collapses the page's selection, and dropping the context at that
 * exact moment would make it impossible to select something and then ask about it.
 */
import {
  ArrowLeft,
  ChevronDown,
  MessageCircle,
  Maximize2,
  Plus,
  Send,
  Square,
  Trash2,
  X,
} from 'lucide-vue-next'
import { computed, nextTick, onBeforeUnmount, onMounted, provide, ref, watch } from 'vue'
import { useRoute } from 'vue-router'

import type { ChatContext, TeamMember } from '@/api/types'
import MemberMark from '@/components/teams/MemberMark.vue'
import MemberSelect from '@/components/teams/MemberSelect.vue'
import TaskLauncher from '@/components/teams/TaskLauncher.vue'
import { hasMessage, t } from '@/i18n'
import {
  DEFAULT_CHAT_SIZE,
  dragChatSize,
  fitChatSize,
  readChatSize,
  type ChatSize,
  type ResizeEdge,
} from '@/lib/chat-size'
import { basename, describeLocation, pageLabelOnScreen, selectedText } from '@/lib/user-context'
import AttachmentPicker from '@/components/ui/AttachmentPicker.vue'
import ModelSelector from '@/components/ui/ModelSelector.vue'
import type { UploadedAttachment } from '@/api/client'
import { useCloseGuard } from '@/desktop/close-barrier'
import { dialogEscape, type EscapeConsumer } from '@/lib/dialog'
import { readDraft, useChatStore, writeDraft } from '@/stores/chat'
import { useDocsStore } from '@/stores/docs'
import { useTeamsStore } from '@/stores/teams'

import ConversationPanel from '@/components/teams/ConversationPanel.vue'
import type { GenUiUserAction } from '@/components/genui'
import SessionStatus from '@/components/teams/SessionStatus.vue'
import { subagents } from '@/lib/subagents'
import ChatLauncher from './ChatLauncher.vue'
import ChatList from './ChatList.vue'
import ChatHeaderChips from './ChatHeaderChips.vue'
import ProducerControls from './ProducerControls.vue'
import ProducerTaskStatus from './ProducerTaskStatus.vue'

defineProps<{ launchersTo?: string }>()

const chat = useChatStore()
const teams = useTeamsStore()
const docs = useDocsStore()
const route = useRoute()
// One mounted widget moves into the page so drafts and pending uploads survive (§10.9).
const fullscreen = computed(() => route.name === 'chats')
const conversationPage = computed(() => fullscreen.value && chat.view !== 'list')
const producerRoute = computed(() => route.name === 'producer')
/**
 * The Chats page *is* the widget, so it always holds it. The Producer page holds its
 * conversation only while the popup is closed: the corner button is on every page, and
 * there it lifts the same instance out of the page's slot into a popup — over another
 * member, or this one — and puts it back when the popup is minimised (§10.11).
 */
const docked = computed(() => fullscreen.value || (producerRoute.value && !chat.open))
/**
 * The Producer workspace's own panel, not merely the route: the floating popup on that
 * page is an ordinary chat, with the header, the list and the member picker it hides
 * when the conversation is docked in the page.
 */
const producerPage = computed(() => docked.value && producerRoute.value)
const dockTarget = computed(() => producerPage.value ? '#producer-chat' : fullscreen.value ? '#chats-page' : null)
const visible = computed(() => docked.value || chat.open)
// §10.9: mount the conversation lazily, then keep the same scroll and draft DOM
// through popup reversals and moves into and out of a dock.
const hasShown = ref(visible.value)
watch(visible, shown => { if (shown) hasShown.value = true }, { flush: 'sync' })
watch(docked, value => chat.pageVisible = value, { immediate: true, flush: 'sync' })

const root = ref<HTMLElement | null>(null)
const panel = ref<HTMLElement | null>(null)
const launchers = ref<HTMLElement | null>(null)
const composer = ref<HTMLTextAreaElement | null>(null)
const memberPicker = ref<InstanceType<typeof MemberSelect> | null>(null)
// Only the current member picker registers. Its body-teleported listbox must
// close separately when the retained panel becomes inert.
let dismissMemberList: EscapeConsumer | undefined
provide(dialogEscape, dismiss => { dismissMemberList = dismiss })
function closeMemberList(): boolean {
  return Boolean(memberPicker.value && dismissMemberList?.())
}

// ---- reading position (§10.9)

interface ReadingPosition {
  transcript: HTMLElement
  scrollTop: number
  tailDistance: number
  anchor?: { row: Element; offset: number; height: number }
}
// Match ConversationPanel's definition of being at the latest message.
const NEAR_TAIL_PX = 32
let positionBeforeMove: ReadingPosition | undefined

function transcriptGeometry(transcript: HTMLElement) {
  const rect = transcript.getBoundingClientRect()
  // The popup can be partway through a scale transition. Measure in scroll pixels,
  // not visual pixels, so the anchor does not drift when that transform goes away.
  const scale = (transcript.offsetHeight && rect.height / transcript.offsetHeight) || 1
  return { top: rect.top + transcript.clientTop * scale, scale }
}

// Read synchronously: the routed view can remove the outgoing target before ChatWidget patches.
watch(dockTarget, () => {
  positionBeforeMove = undefined
  const transcript = panel.value?.querySelector<HTMLElement>('[data-conversation-transcript]')
  if (!transcript?.isConnected) return

  const { scrollTop, scrollHeight, clientHeight } = transcript
  const tailDistance = Math.max(0, scrollHeight - scrollTop - clientHeight)
  const position: ReadingPosition = { transcript, scrollTop, tailDistance }
  // When reading history, anchor to the first visible row: the number of pixels
  // above it can change as the text wraps.
  if (tailDistance >= NEAR_TAIL_PX) {
    const { top, scale } = transcriptGeometry(transcript)
    for (const row of transcript.children) {
      const rect = row.getBoundingClientRect()
      if (rect.height && rect.bottom > top) {
        position.anchor = { row, offset: (rect.top - top) / scale, height: rect.height / scale }
        break
      }
    }
  }
  positionBeforeMove = position
}, { flush: 'sync' })

watch(dockTarget, () => {
  const position = positionBeforeMove
  positionBeforeMove = undefined
  if (!position) return
  const { transcript, anchor, scrollTop, tailDistance } = position
  if (!transcript.isConnected || !panel.value?.contains(transcript)) return

  // Reparenting can reset scrollTop even though Teleport preserves the DOM nodes.
  if (tailDistance < NEAR_TAIL_PX) {
    transcript.scrollTop = transcript.scrollHeight - transcript.clientHeight - tailDistance
  } else if (anchor?.row.parentElement === transcript) {
    const { top, scale } = transcriptGeometry(transcript)
    const rect = anchor.row.getBoundingClientRect()
    // If we were partway through a message that rewrapped, keep its relative depth.
    const rowHeight = rect.height / scale
    const offset = anchor.offset < 0 ? anchor.offset * rowHeight / anchor.height : anchor.offset
    transcript.scrollTop += (rect.top - top) / scale - offset
  } else {
    transcript.scrollTop = scrollTop
  }
}, { flush: 'post' })

// ---- who

const agents = computed(() => teams.members.filter((member) => member.kind === 'agent'))

function memberOf(id: string | null): TeamMember | null {
  return id ? (teams.memberById.get(id) ?? teams.teams.flatMap(team => team.members).find(member => member.id === id) ?? null) : null
}

const activeMember = computed(() => memberOf(chat.activeChat?.member_id ?? null))
const readOnlyHistory = computed(() => chat.view === 'chat' && activeMember.value?.kind === 'human')

/**
 * The task dialog's Status column, on the Chats page only (§10.9): the popup is too narrow
 * for a third column and the Producer page has its own task column. A chat has no declared
 * write files and no commit, so only the session half — sub-agents, skills, MCP servers —
 * is shown, read from the transcript exactly as a task's is.
 */
const showStatus = computed(() => fullscreen.value && chat.view === 'chat' && Boolean(chat.activeChatId))
const chatSubagents = computed(() => (showStatus.value ? subagents(chat.activeMessages) : []))
const newMember = computed(() => memberOf(chat.newMemberId))

// §10.9: chat replies have their own runtime settings, independent of the
// Producer's policy for scoring and launching tasks.
const runMember = computed(() => chat.view === 'new' ? newMember.value : activeMember.value)
const runSettings = computed(() => chat.view === 'new' ? chat.newRunSettings : chat.activeChat)
const showRunSettings = computed(() => chat.view !== 'list' && runMember.value?.kind === 'agent')
const effortLevels = computed(() => [...new Set(teams.options?.effort_levels ?? [])]
  .filter(level => level && level !== 'auto'))
const effortValue = computed(() => runSettings.value?.effort ?? '')
const storedEffortUnknown = computed(() => effortValue.value && effortValue.value !== 'auto'
  && !effortLevels.value.includes(effortValue.value))
watch(() => visible.value && showRunSettings.value, show => {
  if (show) void teams.loadOptions()
}, { immediate: true })

function effortLabel(level: string): string {
  const key = `chat.runSettings.levels.${level}`
  return hasMessage(key) ? t(key) : level
}

const producerName = computed(() => (chat.view === 'new' ? newMember.value : activeMember.value)?.name ?? t('chat.theMember'))

const newMemberModel = computed({
  get: () => chat.newMemberId,
  set: (value: string | null) => {
    chat.newMemberId = value
  },
})

// The first agent is the default addressee, so the new-chat screen never opens on nobody.
watch(
  agents,
  (list) => {
    if (!list.length) return
    if (!chat.newMemberId || !list.some((member) => member.id === chat.newMemberId)) {
      chat.newMemberId = list[0]!.id
    }
  },
  { immediate: true },
)

// ---- the size

/**
 * Two values, as `SidePane` keeps them: the size the user chose, which is what is stored,
 * and the size that fits this window, which is what is drawn. Storing the fitted one would
 * file the choice down to the smallest window the popup was ever opened in.
 */
const SIZE_KEY = 'voxarium_studio.chat.size'
const chosenSize = ref<ChatSize>(
  readChatSize(
    (() => {
      try {
        return window.localStorage.getItem(SIZE_KEY)
      } catch {
        return null
      }
    })(),
  ),
)
const viewport = ref({ width: window.innerWidth, height: window.innerHeight })
const compact = computed(() => viewport.value.width < 600)
const size = computed(() =>
  fitChatSize(chosenSize.value, viewport.value.width, viewport.value.height),
)
// Keep the desktop dimensions available at every width. CSS switches sizing and
// placement together, so crossing 600px never briefly unbounds the transcript.
const panelStyle = computed(() => ({
  '--chat-width': `${size.value.width}px`,
  '--chat-height': `${size.value.height}px`,
}))
const resizing = ref(false)

function onViewportResize(): void {
  viewport.value = { width: window.innerWidth, height: window.innerHeight }
}

let pendingSize: ReturnType<typeof setTimeout> | undefined
watch(chosenSize, (value) => {
  clearTimeout(pendingSize)
  pendingSize = setTimeout(() => {
    try {
      window.localStorage.setItem(SIZE_KEY, JSON.stringify(value))
    } catch {
      /* remembered or not, it still resizes */
    }
  }, 250)
})

/** A drag on the top edge, the left edge or the corner between them — the popup is
 * anchored bottom-right, so that is where it can grow from. */
function startResize(edge: ResizeEdge, event: PointerEvent): void {
  if (event.button !== 0) return
  event.preventDefault()
  const origin = { x: event.clientX, y: event.clientY }
  const start = { ...size.value }
  resizing.value = true
  const move = (moved: PointerEvent) => {
    chosenSize.value = dragChatSize(
      start,
      edge,
      moved.clientX - origin.x,
      moved.clientY - origin.y,
      window.innerWidth,
      window.innerHeight,
    )
  }
  const stop = () => {
    resizing.value = false
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', stop)
    window.removeEventListener('pointercancel', stop)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', stop)
  window.addEventListener('pointercancel', stop)
}

function resetSize(): void {
  chosenSize.value = { ...DEFAULT_CHAT_SIZE }
}

// ---- the draft

const draft = ref('')
const attachmentDrafts = ref<Record<string, UploadedAttachment[]>>({})
const uploadingAttachments = ref(false)
const attachmentDraftKey = computed(() => currentDraftKey.value ?? 'new')
const attached = computed({
  get: () => attachmentDrafts.value[attachmentDraftKey.value] ?? [],
  set: (value: UploadedAttachment[]) => { attachmentDrafts.value[attachmentDraftKey.value] = value },
})
const currentDraftKey = computed(() => chat.currentDraftKey)
let pendingSave: ReturnType<typeof setTimeout> | undefined

watch(
  currentDraftKey,
  (key, previous) => {
    clearTimeout(pendingSave)
    if (previous && previous !== key) writeDraft(previous, draft.value)
    draft.value = key ? readDraft(key) : ''
  },
  { immediate: true },
)

watch(draft, (text) => {
  const key = currentDraftKey.value
  if (!key) return
  clearTimeout(pendingSave)
  pendingSave = setTimeout(() => writeDraft(key, text), 250)
})

// §5.3: a renderer close must drain the existing draft debounce, not send a message
// or invent a discard prompt. Uploaded composer attachments are only held in memory:
// retain this renderer until they are sent or explicitly removed (never serialize File).
function canCloseDraft(): boolean {
  if (uploadingAttachments.value || chat.busy || chat.error) return false
  if (Object.values(attachmentDrafts.value).some(entries => entries.length > 0)) return false
  const key = currentDraftKey.value
  return key ? readDraft(key) === draft.value : !draft.value
}

useCloseGuard(async () => {
  await nextTick()
  if (uploadingAttachments.value || chat.busy || chat.error) return false
  if (Object.values(attachmentDrafts.value).some(entries => entries.length > 0)) return false
  clearTimeout(pendingSave)
  const key = currentDraftKey.value
  if (!key) return !draft.value
  writeDraft(key, draft.value)
  // Storage helpers deliberately swallow quota/privacy failures while editing; a close
  // cannot mistake that for durable text. Verify through the same project-bound key.
  return canCloseDraft()
}, canCloseDraft)

const draftRows = computed(() => Math.min(6, Math.max(1, draft.value.split('\n').length)))

// §10.4: use the existing project/conversation-bound composer only. This never
// calls send(), changes run settings, overwrites a draft, or targets another chat.
const canOfferGenUiDraft = computed(() => visible.value && chat.view === 'chat'
  && !!currentDraftKey.value && !readOnlyHistory.value && activeMember.value?.kind === 'agent'
  && draft.value === '' && !attached.value.length && !uploadingAttachments.value)

function offerGenUiDraft(conversationId: string, messageId: string, action: GenUiUserAction) {
  if (!canOfferGenUiDraft.value || !composer.value || chat.activeChatId !== conversationId
    || !chat.canSuggestFrom(conversationId, messageId) || action.kind !== 'suggest-message') return
  draft.value = action.text
}

/** Addressed to whoever the message would go to — the picked member, or the open chat's. */
const composerPlaceholder = computed(() => {
  const member = chat.view === 'new' ? newMember.value : activeMember.value
  return member
    ? t('chat.composer.placeholder', { name: member.name })
    : t('chat.composer.placeholderNobody')
})

// ---- where the user is

const location = computed<Omit<ChatContext, 'selection'>>(() =>
  describeLocation(route, {
    docPath: docs.open?.path ?? null,
    docTitle: docs.draftTitle || docs.open?.title || null,
  }),
)

const placeChip = computed(() => {
  const here = location.value
  if (here.document) return { label: basename(here.document), title: here.document }
  if (here.file) return { label: basename(here.file), title: here.file }
  return null
})

function inWidget(node: Node | null): boolean {
  return !!node && !!(root.value?.contains(node) || launchers.value?.contains(node))
}

function onSelectionChange(): void {
  const text = selectedText(document.getSelection(), node => node instanceof Node && inWidget(node))
  if (text) {
    chat.setSelection(text)
    return
  }
  // An empty selection made *on the page* is the user letting go of it; one that merely
  // collapsed because they clicked into the popup keeps what they had selected.
  if (!inWidget(document.activeElement)) chat.clearSelection()
}

// A different page is a different context; a selection from the last one would mislead.
watch(() => route.fullPath, () => chat.clearSelection())

function context(): ChatContext {
  return { ...location.value, selection: chat.selection || null }
}

// ---- sending

// A message sent while the member is answering is not refused (§10.8): it is queued and
// reaches them at the next step, so the composer stays live and Stop sits beside Send.
const running = computed(() => chat.view === 'chat' && chat.activeChat?.is_running === true)
/** §10.11: a Producer turn summarizing its context says so in the last line. */
const compacting = computed(() => chat.view === 'chat' && chat.activeChat?.is_compacting === true)
const canSend = computed(
  () =>
    (draft.value.trim().length > 0 || attached.value.length > 0) &&
    !uploadingAttachments.value &&
    !chat.busy &&
    !readOnlyHistory.value &&
    !(chat.view === 'chat' && chat.activeChat?.producer_paused) &&
    (chat.view === 'chat' ? Boolean(chat.activeChatId) : Boolean(chat.newMemberId)),
)

async function submit(): Promise<void> {
  if (!canSend.value) return
  const text = draft.value
  const key = currentDraftKey.value
  const attachmentKey = attachmentDraftKey.value
  if (await chat.send(text, context(), attached.value.map(entry => entry.reference), producerPage.value)) {
    attachmentDrafts.value[attachmentKey] = []
    if (key === currentDraftKey.value) {
      if (draft.value === text) {
        draft.value = ''
        if (key) writeDraft(key, '')
      }
      await nextTick()
      if (key === currentDraftKey.value && visible.value) composer.value?.focus()
    } else if (key && readDraft(key) === text) {
      writeDraft(key, '')
    }
  }
}

function onComposerKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return
  event.preventDefault()
  void submit()
}

// ---- deleting

async function deleteActive(): Promise<void> {
  const id = chat.activeChatId
  if (!id) return
  await chat.remove(id)
}

// ---- focus and lifecycle

function focusConversation(): void {
  void nextTick(() => {
    if (!visible.value) return
    // A newly opened list has no composer. Focus the named non-modal popup
    // itself, so its next Tab/Escape does not travel through the workspace.
    const target = (chat.view !== 'list' && composer.value) || (!docked.value && panel.value)
    if (target) target.focus({ preventScroll: true })
  })
}

watch(
  () => [visible.value, chat.view, docked.value] as const,
  ([open]) => {
    if (open) {
      focusConversation()
      return
    }
    const focused = document.activeElement
    // ChatList's body-teleported context menu dismisses on focusout.
    const ownsMenuFocus = focused?.closest('[role="menu"]')
      && panel.value?.querySelector('[aria-haspopup="menu"][aria-expanded="true"]')
    const memberListClosed = closeMemberList()
    if (panel.value?.contains(focused) || ownsMenuFocus || memberListClosed) {
      // The pre-render watcher runs before the retained panel becomes inert/aria-hidden.
      focusLauncher()
    }
  },
)

function focusLauncher(): void {
  launchers.value?.querySelector<HTMLButtonElement>('.chat-launcher')?.focus({ preventScroll: true })
}

function minimise(): void {
  focusLauncher()
  chat.hide()
}

function onEscape(): void {
  if (!docked.value && !closeMemberList()) minimise()
}

// The roster is needed only once the popup shows — a name on a row, the picker, a mark —
// so it is fetched on opening rather than on every page load, where the board's own view
// would be loading the same team a second time.
watch(
  () => visible.value,
  (open) => {
    if (open && !teams.members.length && !teams.busy) void teams.load()
  },
  { immediate: true },
)

onMounted(() => {
  void chat.load()
  document.addEventListener('selectionchange', onSelectionChange)
  window.addEventListener('resize', onViewportResize)
  if (visible.value) focusConversation()
})

onBeforeUnmount(() => {
  chat.pageVisible = false
  document.removeEventListener('selectionchange', onSelectionChange)
  window.removeEventListener('resize', onViewportResize)
  clearTimeout(pendingSave)
  clearTimeout(pendingSize)
  const key = currentDraftKey.value
  if (key) writeDraft(key, draft.value)
})

</script>

<template>
  <Teleport defer :disabled="!dockTarget" :to="dockTarget ?? 'body'">
    <div
      ref="root"
      class="vxs-chat"
      :class="docked ? 'h-full min-h-0' : 'chat-floating pointer-events-none absolute right-5 bottom-20 z-40 flex max-h-[calc(100%_-_6.25rem)] flex-col items-end'"
      data-chat-widget
    >
      <section
        v-if="hasShown"
        ref="panel"
        class="pointer-events-auto relative flex"
        :class="[docked ? ['h-full min-h-0', { 'bg-surface': !conversationPage }] : 'chat-popup vxs-dialog flex-col', resizing ? 'select-none' : '']"
        :style="docked ? undefined : panelStyle"
        :role="docked ? 'region' : 'dialog'"
        :tabindex="docked ? undefined : -1"
        :data-open="docked ? undefined : chat.open"
        :inert="!visible || undefined"
        :aria-hidden="!visible ? 'true' : undefined"
        :aria-label="t('chat.label')"
        @keydown.esc.stop.prevent="onEscape"
      >
        <!-- Resize from the free side: the left edge, the top edge and the corner between
             them. The popup is anchored bottom-right, so a drag up and left grows it; a
             double-click on the corner goes back to the default size. The handles sit
             outside the clipped content below, reaching a few pixels past the border: the
             rounded corner would otherwise cut the corner handle out of hit-testing. -->
        <div
          v-if="!docked && !compact"
          class="absolute -left-1 top-3 bottom-3 z-10 w-2 cursor-ew-resize"
          :data-vxs-tooltip="t('chat.resize.edge')"
          @pointerdown="startResize('left', $event)"
        />
        <div
          v-if="!docked && !compact"
          class="absolute -top-1 right-3 left-3 z-10 h-2 cursor-ns-resize"
          :data-vxs-tooltip="t('chat.resize.edge')"
          @pointerdown="startResize('top', $event)"
        />
        <div
          v-if="!docked && !compact"
          class="absolute -top-1 -left-1 z-10 size-5 cursor-nwse-resize"
          :data-vxs-tooltip="t('chat.resize.corner')"
          @pointerdown="startResize('corner', $event)"
          @dblclick="resetSize"
        />
        <aside
          v-if="fullscreen"
          class="flex min-h-0 w-[clamp(12rem,30%,20rem)] shrink-0 flex-col border-r border-line bg-canvas max-sm:w-full"
          :class="chat.view !== 'list' ? 'max-sm:hidden' : ''"
          :aria-label="t('chat.allChats')"
        >
          <header class="flex h-12 shrink-0 items-center gap-2 border-b border-line px-3">
            <MessageCircle class="size-4 shrink-0 text-faint" />
            <h1 class="min-w-0 flex-1 truncate font-medium">{{ t('chat.chats') }}</h1>
            <button v-if="agents.length" class="vxs-btn vxs-btn--text vxs-compact text-small" @click="chat.startNew()">
              <Plus class="size-4" />
              <span>{{ t('chat.newChat') }}</span>
            </button>
          </header>
          <ChatList variant="page" />
        </aside>
        <div class="flex min-h-0 min-w-0 flex-1 flex-col rounded-[inherit]"
          :class="[
            producerPage || conversationPage ? 'overflow-y-auto' : 'overflow-hidden',
            fullscreen && chat.view === 'list' ? 'max-sm:hidden' : '',
            conversationPage ? '@container/catalog vxs-page-list' : '',
          ]"
          :data-conversation-page="conversationPage || undefined">
        <!-- Header: where we are in the popup, and the way out. -->
        <header v-if="!producerPage" class="shrink-0 border-b border-line">
          <div class="flex h-12 items-center gap-2 px-2">
            <button
              v-if="chat.view !== 'list'"
              :class="fullscreen ? 'sm:hidden' : ''"
              class="vxs-icon-btn vxs-icon-btn--compact shrink-0"
              :data-vxs-tooltip="t('chat.allChats')"
              :aria-label="t('chat.allChats')"
              @click="chat.showList()"
            >
              <ArrowLeft class="size-4" />
            </button>

            <template v-if="chat.view === 'chat' && activeMember">
              <MemberMark :member="activeMember" variant="badge" :corner="false" class="shrink-0" />
              <div class="min-w-0 flex-1 leading-tight">
                <p class="truncate font-medium">{{ activeMember.name }}</p>
                <p class="truncate text-small text-muted">
                  {{ running ? t('chat.answeringNow') : activeMember.role_title }}
                </p>
              </div>
              <button
                class="vxs-icon-btn vxs-icon-btn--compact shrink-0"
                :data-vxs-tooltip="t('chat.delete.action')"
                :disabled="chat.busy"
                :aria-label="t('chat.delete.action')"
                @click="deleteActive"
              >
                <Trash2 class="size-4" />
              </button>
            </template>

            <template v-else-if="chat.view === 'chat'">
              <p class="min-w-0 flex-1 truncate font-medium">{{ t('chat.title') }}</p>
            </template>

            <template v-else-if="chat.view === 'new'">
              <p class="min-w-0 flex-1 truncate font-medium">{{ t('chat.newChat') }}</p>
            </template>

            <template v-else>
              <MessageCircle class="ml-1 size-4 shrink-0 text-faint" />
              <p class="min-w-0 flex-1 truncate font-medium">{{ t('chat.chats') }}</p>
              <button
                v-if="!docked && agents.length"
                class="vxs-btn vxs-btn--text vxs-compact shrink-0 text-small"
                :data-vxs-tooltip="t('chat.startChat')"
                @click="chat.startNew()"
              >
                <Plus class="size-4" />
                <span>{{ t('chat.newChat') }}</span>
              </button>
            </template>

            <RouterLink v-if="!docked" to="/chats" class="vxs-icon-btn vxs-icon-btn--compact shrink-0" :data-vxs-tooltip="t('chat.openPage')" :aria-label="t('chat.openPage')">
              <Maximize2 class="size-4" />
            </RouterLink>
            <button
              v-if="!docked"
              class="vxs-icon-btn vxs-icon-btn--compact shrink-0"
              :data-vxs-tooltip="t('chat.minimise')"
              :aria-label="t('chat.minimise')"
              @click="minimise"
            >
              <ChevronDown class="size-4" />
            </button>
          </div>
          <div v-if="showRunSettings && runMember"
            class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-3 pb-2" data-chat-run-settings>
            <ModelSelector class="min-w-40 max-w-80 flex-1"
              :backend="runSettings?.agent_backend ?? null" :model="runSettings?.model ?? null"
              :inherited-backend="runMember.agent_backend" :inherited-model="runMember.model"
              :options="teams.options" :disabled="chat.runSettingsBusy" allow-inherit allow-auto
              @change="chat.setModel" />
            <label class="flex max-w-full flex-wrap items-center gap-1 text-small text-faint">
              <span>{{ t('chat.runSettings.effort') }}</span>
              <select class="vxs-field vxs-compact min-w-0" :value="effortValue" :disabled="chat.runSettingsBusy"
                @change="chat.setEffort(($event.target as HTMLSelectElement).value || null)">
                <option value="">{{ t('chat.runSettings.inheritEffort') }}</option>
                <option value="auto">{{ t('chat.runSettings.autoEffort') }}</option>
                <option v-if="storedEffortUnknown" :value="effortValue" disabled>{{ effortLabel(effortValue) }}</option>
                <option v-for="level in effortLevels" :key="level" :value="level">{{ effortLabel(level) }}</option>
              </select>
            </label>
          </div>
          <ChatHeaderChips v-if="chat.view === 'chat' && chat.activeChat && activeMember?.kind === 'agent'"
            :chat="chat.activeChat" :messages="chat.activeMessages" />
        </header>

          <ProducerControls v-if="!producerPage" />
          <ChatList v-if="!docked && chat.view === 'list'" />
        <div v-else-if="chat.view === 'list'" class="flex min-h-0 flex-1 items-center justify-center p-6 text-center text-faint">
          <p>{{ t('chat.chooseConversation') }}</p>
        </div>

        <!-- Keep one conversation across the popup and both docks (§10.9, §10.11).
             The Producer's "new" screen still shows an empty transcript. -->
        <ConversationPanel
          v-else-if="producerPage || chat.view === 'chat'"
          :conversation-id="chat.view === 'chat' ? chat.activeChatId : null"
          :messages="chat.view === 'chat' ? chat.activeMessages : []"
          :chat="{ name: producerName, running, compacting: producerPage && compacting }"
          :can-suggest-message="canOfferGenUiDraft"
          :empty-text="t(chat.view === 'new' ? 'chat.new.hint' : 'chat.transcript.empty', { name: producerName })"
          @suggest-message="offerGenUiDraft"
        />

        <!-- A chat that does not exist yet: who, then the first message. -->
        <div v-else class="flex min-h-0 flex-1 flex-col">
          <div class="border-b border-line px-3 py-3">
            <MemberSelect
              ref="memberPicker"
              v-model="newMemberModel"
              :members="agents"
              :label="t('chat.new.talkTo')"
              :placeholder="t('chat.new.pickMember')"
            />
          </div>
          <p class="m-auto max-w-[18rem] px-4 text-center text-faint">
            {{ t('chat.new.hint', { name: newMember?.name ?? t('chat.theMember') }) }}
          </p>
        </div>

        <ProducerTaskStatus v-if="!producerPage" />

        <!-- The composer, under the list too — but only where something can be sent. -->
        <p v-if="readOnlyHistory" :data-chat-read-only="conversationPage || undefined" class="shrink-0 border-t border-line p-3 text-small text-faint">
          {{ t('chat.removedAgentHistory') }}
        </p>
        <footer v-else-if="chat.view !== 'list'" class="shrink-0 border-t border-line px-3 pt-2 pb-3">
          <p v-if="chat.error" class="mb-2 text-small text-danger">{{ chat.error }}</p>

          <!-- What goes with the message: the page, what is open there, what is selected. -->
          <p class="mb-2 flex flex-wrap items-center gap-1 text-small text-faint">
            <span class="rounded-pill bg-inset px-2 leading-5" :data-vxs-tooltip="location.route">
              {{ pageLabelOnScreen(location.page) }}
            </span>
            <span
              v-if="placeChip"
              class="max-w-[10rem] truncate rounded-pill bg-inset px-2 leading-5"
              :data-vxs-tooltip="placeChip.title"
            >
              {{ placeChip.label }}
            </span>
            <span
              v-if="chat.selection"
              class="flex max-w-[12rem] items-center gap-1 rounded-pill bg-accent-soft px-2 leading-5 text-primary"
              :data-vxs-tooltip="chat.selection.slice(0, 400)"
            >
              <span class="truncate">
                {{ t('chat.context.selection', { count: chat.selection.length }) }}
              </span>
              <button
                class="vxs-icon-btn vxs-icon-btn--compact shrink-0"
                :data-vxs-tooltip="t('chat.composer.withoutSelection')"
                :aria-label="t('chat.composer.withoutSelection')"
                @click="chat.clearSelection()"
              >
                <X class="size-3" />
              </button>
            </span>
          </p>

          <AttachmentPicker :key="attachmentDraftKey" v-model="attached" :disabled="chat.busy" @busy="uploadingAttachments = $event">
          <div class="flex items-end gap-2">
            <textarea
              ref="composer"
              v-model="draft"
              :rows="draftRows"
              class="vxs-field min-w-0 flex-1 resize-none"
              :placeholder="composerPlaceholder"
              :aria-label="composerPlaceholder"
              @keydown="onComposerKeydown"
            />
            <button
              v-if="running && chat.activeChatId"
              class="vxs-btn vxs-btn--danger vxs-compact shrink-0"
              :data-vxs-tooltip="t('chat.composer.stop')"
              :aria-label="t('chat.composer.stop')"
              @click="chat.stop(chat.activeChatId)"
            >
              <Square class="size-3.5" />
            </button>
            <button
              class="vxs-icon-btn vxs-icon-btn--tonal shrink-0"
              :disabled="!canSend"
              :data-vxs-tooltip="running ? t('chat.composer.sendQueued', { name: producerName }) : t('chat.composer.send')"
              :aria-label="running ? t('chat.composer.sendQueued', { name: producerName }) : t('chat.composer.send')"
              @click="submit"
            >
              <Send class="size-4" />
            </button>
          </div>
          </AttachmentPicker>
        </footer>
        </div>
        <!-- Full height beside the conversation, as in the task dialog; dropped below `lg`,
             where three columns would leave the transcript too narrow to read. -->
        <aside v-if="showStatus" class="w-[298px] shrink-0 border-l border-line max-lg:hidden">
          <SessionStatus :messages="chat.activeMessages" :subagents="chatSubagents" />
        </aside>
      </section>

    </div>
  </Teleport>
  <!-- The same controls keep focus when the conversation docks or the window resizes. -->
  <!-- The host target is a sibling in this same render; resolve it after the
       shell has entered the document, including on a cold direct-route load. -->
  <Teleport defer :to="launchersTo ?? 'body'" :disabled="!launchersTo">
    <div ref="launchers" class="flex items-center gap-2">
      <TaskLauncher />
      <ChatLauncher />
    </div>
  </Teleport>
</template>

<style scoped>
/* §10.9: a stable surface retargets from the current frame, rather than replaying
   enter/exit classes. A closed popup stays laid out (scroll/draft), but is inert
   immediately and stops being visible only after its fade. */
.chat-popup {
  --popup-duration: var(--vxs-motion-base);
  --popup-hide-delay: 0s;
  width: var(--chat-width);
  height: var(--chat-height);
  opacity: 1;
  visibility: visible;
  animation: none; /* No generic dialog keyframe, including on undock. */
  transition:
    opacity var(--popup-duration) var(--vxs-ease-out),
    visibility 0s linear var(--popup-hide-delay);
}

.chat-popup[data-open='false'] {
  --popup-duration: var(--vxs-motion-fast);
  --popup-hide-delay: var(--popup-duration);
  opacity: 0;
  visibility: hidden;
  pointer-events: none;
}

@starting-style {
  /* Only the first mount needs a starting style; later toggles use the live values. */
  .chat-popup[data-open='true'] { opacity: 0; }
}

@media (prefers-reduced-motion: no-preference) {
  .chat-popup {
    /* Desktop launcher center: 24px in from the right, 36px below the panel. */
    transform-origin: calc(100% - 24px) calc(100% + 36px);
    scale: 1;
    transition:
      opacity var(--popup-duration) var(--vxs-ease-out),
      scale var(--popup-duration) var(--vxs-ease-out),
      visibility 0s linear var(--popup-hide-delay);
  }
  .chat-popup[data-open='false'] { scale: .96; }
  @starting-style {
    .chat-popup[data-open='true'] { scale: .96; }
  }
  @media (width < 600px) {
    .chat-popup { transform-origin: top right; }
  }
}

@media (prefers-reduced-motion: reduce) {
  .chat-popup[data-open] {
    --popup-duration: var(--vxs-motion-quick);
    /* Opt into opacity alone despite the global reduced-motion duration reset. */
    transition:
      opacity var(--popup-duration) linear,
      visibility 0s linear var(--popup-hide-delay) !important;
  }
}

@media (width < 600px) {
  .chat-floating {
    grid-area: 2 / 1 / 3 / -1;
    inset: var(--vxs-space-1) var(--vxs-space-2) 0;
    max-block-size: none;
    align-items: stretch;
  }
  .chat-popup {
    width: auto;
    height: 100%;
    min-block-size: 0;
  }
}
</style>
