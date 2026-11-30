<script setup lang="ts">
import { ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { setDesktopPageSelector, useDesktopPageTarget } from '@/desktop/page-state'
import { useChatStore } from '@/stores/chat'

const router = useRouter()
const chat = useChatStore()
const page = ref<HTMLElement | null>(null)

// ChatWidget focuses the composer on open. On back, return keyboard focus to
// the conversation it came from (or the first available list action).
let listOrigin: HTMLButtonElement | null = null
let restoreListFocus = false
watch(() => chat.view, (view, previous) => {
  const list = page.value?.querySelector('aside:first-child')
  const focused = document.activeElement
  if (!list) {
    restoreListFocus = false
    return
  }
  restoreListFocus = view === 'list' && !!page.value?.contains(focused) && !list.contains(focused)
  if (previous === 'list' && focused instanceof HTMLButtonElement && list.contains(focused)) {
    listOrigin = focused
  }
}, { flush: 'sync' })
watch(() => chat.view, (view) => {
  if (view !== 'list' || !restoreListFocus) return
  restoreListFocus = false
  // In the narrow layout the list is display:none until this render has patched.
  const list = page.value?.querySelector('aside:first-child')
  const target = listOrigin?.isConnected ? listOrigin : list?.querySelector<HTMLButtonElement>('button:not(:disabled)')
  target?.focus({ preventScroll: true })
}, { flush: 'post' })

// §5.3.6: wait for the persistent widget's shared loader before acknowledging
// a restored conversation. No popup/draft/File state enters the descriptor.
useDesktopPageTarget('/chats', async (page, current) => {
  await chat.load()
  current()
  const id = page.query?.chat
  if (id) {
    await chat.openChat(id)
    current()
    if (chat.view !== 'chat' || chat.activeChatId !== id || chat.error) return false
  } else chat.showList()
  setDesktopPageSelector('/chats', 'chat', id ?? null)
  if (router.currentRoute.value.query.chat) await router.replace({ path: '/chats' })
  return !chat.error
})
</script>

<template>
  <!-- ChatWidget stays mounted in AppShell and teleports here after this view renders.
       The page and popup share drafts, uploads and the active conversation (§10.9). -->
  <div id="chats-page" ref="page" :data-view="chat.view" class="chats-workspace h-full min-h-0" />
</template>

<style scoped>
.chats-workspace { container: chats-workspace / inline-size; }

/* §10.9: let the page show through between messages. The common list measure
   centers the dialog in the space left by the list and Status panes. */
.chats-workspace :deep([data-conversation-page]) {
  gap: var(--vxs-space-2);
  padding: var(--vxs-space-2) clamp(var(--vxs-space-2), 2.5cqi, var(--vxs-pane-pad));
}

.chats-workspace :deep([data-conversation-page] > :is(header, footer, [data-chat-read-only])) {
  background: var(--vxs-bg-surface);
  border: 0;
  border-radius: var(--vxs-radius-xl);
}

.chats-workspace :deep([data-conversation-page] > [data-conversation-transcript]) {
  padding: var(--vxs-space-2) 0;
  overflow-wrap: anywhere;
}

/* The follow/verbosity controls sit outside the transcript's scroll area. */
.chats-workspace :deep([data-conversation-page] > [data-conversation-transcript] + div) {
  border: 0;
  padding-inline: 0;
}

/* ChatWidget is shared with the popup and Producer. Scope the list-detail layout
   to its full-page teleport target (§10.9) and use the available width, not the
   viewport: the rail and the window insets can take a substantial share of it. */
@container chats-workspace (width >= 600px) {
  .chats-workspace :deep([data-chat-widget] > section > aside:first-child) {
    display: flex;
    width: clamp(12rem, 30%, 20rem);
  }
  .chats-workspace :deep([data-chat-widget] > section > aside:first-child + div) { display: flex; }
  .chats-workspace :deep([data-chat-widget] > section > div > header button.sm\:hidden) { display: none; }
}

@container chats-workspace (width < 600px) {
  .chats-workspace[data-view='list'] :deep([data-chat-widget] > section > aside:first-child) { display: flex; width: 100%; }
  .chats-workspace[data-view='list'] :deep([data-chat-widget] > section > aside:first-child + div),
  .chats-workspace:not([data-view='list']) :deep([data-chat-widget] > section > aside:first-child) { display: none; }
  .chats-workspace :deep([data-chat-widget] > section > div > header button.sm\:hidden) { display: inline-flex; }
  .chats-workspace :deep([data-conversation-page] > .flex-1) { min-height: 8rem; }
}

/* The list takes 30%; leave room for 298px of status and at least 320px of chat. */
@container chats-workspace (width < 900px) {
  .chats-workspace :deep([data-chat-widget] > section > aside:last-child:not(:first-child)) { display: none; }
  /* Only desktop has floating launchers; compact windows have a top row. */
  @media (width >= 600px) {
    .chats-workspace :deep([data-conversation-page] > footer) {
      margin-block-end: calc(4.25rem - var(--vxs-space-2));
    }
  }
}

/* Keep history usable even when a tall draft or short window requires the
   detail pane itself to scroll. */
@media (height < 500px) {
  .chats-workspace :deep([data-conversation-page] > [data-conversation-transcript]) { min-height: 8rem; }
}
</style>
