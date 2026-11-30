<script setup lang="ts">
/**
 * The tonal corner disclosure folds the popup out and back.
 *
 * It is the one chat control that belongs to the shell rather than to a page, so it is on
 * screen everywhere (§10.9). Beside a floating popup it sits under it, in the widget's own
 * column; where the widget is docked inside a page — the Producer workspace — it stays in
 * the corner and lifts the conversation out of its slot into a popup of its own (§10.11).
 */
import { ChevronDown, MessageCircle } from 'lucide-vue-next'

import { t } from '@/i18n'
import { useChatStore } from '@/stores/chat'

const chat = useChatStore()
</script>

<template>
  <button
    type="button"
    class="vxs-fab vxs-fab--tonal chat-launcher pointer-events-auto relative"
    :data-vxs-tooltip="chat.open ? t('chat.minimiseChat') : t('chat.label')"
    :aria-expanded="chat.open"
    :aria-label="chat.open ? t('chat.minimiseChat') : t('chat.label')"
    :aria-description="!chat.open && chat.unreadCount ? t('chat.unreadCount', { count: chat.unreadCount }) : undefined"
    @click="chat.toggle()"
  >
    <ChevronDown v-if="chat.open" class="size-5" />
    <MessageCircle v-else class="size-5" />
    <!-- `vxs-pop`: the count lands on the button when a reply does. -->
    <span
      v-if="!chat.open && chat.unreadCount"
      class="vxs-badge vxs-pop launcher-count absolute -top-0.5 -right-0.5 grid h-5 min-w-5 place-items-center rounded-pill px-1 text-small font-medium"
      aria-hidden="true"
    >
      {{ chat.unreadCount > 99 ? '99+' : chat.unreadCount }}
    </span>
  </button>
</template>

<style scoped>
.launcher-count { background: var(--vxs-control-error); color: var(--vxs-control-on-error); }
</style>
