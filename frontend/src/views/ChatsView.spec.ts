// @vitest-environment jsdom
import { createPinia, disposePinia, type Pinia } from 'pinia'
import { createApp, h, nextTick, type App } from 'vue'
import { createMemoryHistory, createRouter, RouterView, type Router } from 'vue-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { t } from '@/i18n'
import { useChatStore } from '@/stores/chat'
import ChatWidget from '@/components/chat/ChatWidget.vue'
import ChatsView from './ChatsView.vue'

const server = vi.hoisted(() => ({ chats: vi.fn(), chat: vi.fn(), apiBackends: vi.fn(async () => []) }))
vi.mock('@/api/client', async (original) => ({ ...await original<typeof import('@/api/client')>(), api: server }))
vi.mock('@/ws/connection', () => ({ onEvent: vi.fn(() => () => {}) }))
vi.mock('@/stores/session', () => ({ useSessionStore: () => ({ project: { root: 'D:/test-project' } }) }))
vi.mock('@/stores/docs', () => ({ useDocsStore: () => ({ open: null, draftTitle: '' }) }))
vi.mock('@/stores/teams', () => {
  const member = { id: 'agent', kind: 'agent', name: 'Alex', role_title: 'Developer', agent_backend: 'codex', model: 'auto' }
  return { useTeamsStore: () => ({
    members: [member], memberById: new Map([[member.id, member]]), teams: [], busy: false,
    options: null, loadOptions: vi.fn(),
  }) }
})
vi.mock('@/components/teams/ConversationPanel.vue', () => ({ default: { render: () => null } }))
vi.mock('@/components/teams/MemberMark.vue', () => ({ default: { render: () => null } }))
vi.mock('@/components/teams/MemberSelect.vue', () => ({ default: { render: () => null } }))
vi.mock('@/components/teams/SessionStatus.vue', () => ({ default: { render: () => null } }))
vi.mock('@/components/chat/ChatHeaderChips.vue', () => ({ default: { render: () => null } }))
vi.mock('@/components/chat/ProducerControls.vue', () => ({ default: { render: () => null } }))
vi.mock('@/components/chat/ProducerTaskStatus.vue', () => ({ default: { render: () => null } }))

let app: App
let pinia: Pinia
let host: HTMLElement
let router: Router

async function flush() {
  for (let step = 0; step < 7; step++) { await Promise.resolve(); await nextTick() }
}

beforeEach(async () => {
  vi.useFakeTimers()
  localStorage.clear()
  vi.clearAllMocks()
  const thread = { id: 'thread', member_id: 'agent', title: 'First conversation', last_message_at: '2026-11-13T10:00:00+00:00' }
  server.chats.mockResolvedValue([thread])
  server.chat.mockResolvedValue({ ...thread, messages: [] })
  pinia = createPinia()
  router = createRouter({ history: createMemoryHistory(), routes: [
    { path: '/chats', name: 'chats', component: ChatsView },
    { path: '/other', name: 'other', component: { render: () => h('main', 'Other page') } },
  ] })
  await router.push('/chats')
  host = document.body.appendChild(document.createElement('div'))
  app = createApp({ render: () => [h(RouterView), h(ChatWidget)] }).use(pinia).use(router)
  app.mount(host)
  await flush()
})

afterEach(() => {
  app?.unmount()
  if (pinia) disposePinia(pinia)
  host?.remove()
  vi.useRealTimers()
})

it('keeps the teleported chat resident, returns focus to the named conversation list and restores a draft', async () => {
  const page = host.querySelector<HTMLElement>('#chats-page')!
  const widget = page.querySelector('[data-chat-widget]')
  const list = widget!.querySelector('aside')!
  expect(list.getAttribute('aria-label')).toBe(t('chat.allChats'))
  expect(page.dataset.view).toBe('list')
  const row = list.querySelector<HTMLButtonElement>('li button')!
  row.focus()
  row.click()
  await flush()
  expect(page.dataset.view).toBe('chat')
  expect(useChatStore(pinia).activeChatId).toBe('thread')
  const composer = page.querySelector<HTMLTextAreaElement>('textarea')!
  expect(document.activeElement).toBe(composer)
  composer.value = 'A draft, not a message'
  composer.dispatchEvent(new Event('input', { bubbles: true }))
  await flush()

  const back = [...widget!.querySelectorAll('button')].find(button => button.getAttribute('aria-label') === t('chat.allChats'))!
  back.focus()
  back.click()
  await flush()
  expect(page.dataset.view).toBe('list')
  expect(document.activeElement).toBe(row)
  row.click()
  await flush()
  expect(page.querySelector('textarea')?.value).toBe('A draft, not a message')
  expect(page.querySelector('[data-chat-widget]')).toBe(widget)
})

it('uses the full-page presentation only on the chats route, preserving the popup conversation', async () => {
  const page = host.querySelector<HTMLElement>('#chats-page')!
  const widget = page.querySelector<HTMLElement>('[data-chat-widget]')!
  expect(widget.querySelector('section')?.getAttribute('role')).toBe('region')
  expect(widget.querySelector('aside[aria-label]')?.getAttribute('aria-label')).toBe(t('chat.allChats'))
  expect(widget.querySelector('[data-conversation-page]')).toBeNull()

  widget.querySelector<HTMLButtonElement>('aside li button')!.click()
  await flush()
  expect(page.dataset.view).toBe('chat')
  expect(useChatStore(pinia).activeChatId).toBe('thread')
  const detail = widget.querySelector('[data-conversation-page]')
  expect(detail?.classList.contains('vxs-page-list')).toBe(true)
  expect(detail?.querySelector('header')).not.toBeNull()
  expect(detail?.querySelector('footer textarea')).not.toBeNull()

  // Leaving the route must not turn the ordinary floating chat into a page.
  useChatStore(pinia).open = true
  await router.push('/other')
  await flush()
  expect(host.querySelector('#chats-page')).toBeNull()
  expect(host.querySelector('[data-chat-widget]')).toBe(widget)
  expect(widget.querySelector('section')?.getAttribute('role')).toBe('dialog')
  expect(widget.querySelector('aside[aria-label]')).toBeNull()
  expect(widget.querySelector('[data-conversation-page], .vxs-page-list')).toBeNull()
  expect(useChatStore(pinia).activeChatId).toBe('thread')

  await router.push('/chats')
  await flush()
  expect(host.querySelector('#chats-page [data-chat-widget]')).toBe(widget)
  expect(widget.querySelector('section')?.getAttribute('role')).toBe('region')
  expect(widget.querySelector('aside[aria-label]')?.getAttribute('aria-label')).toBe(t('chat.allChats'))
  expect(widget.querySelector('[data-conversation-page]')).toBe(detail)
})
