// @vitest-environment jsdom
import { createApp, nextTick, type App } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ChatList from './ChatList.vue'

const { chat, teams, entries } = vi.hoisted(() => {
  const entries = [
    { id: 'one', member_id: 'agent', title: 'First chat', last_message_at: '2026-11-26T12:00:00Z', producer_mode: true, is_running: false },
    { id: 'two', member_id: 'missing', title: 'Second chat', last_message_at: null, producer_mode: false, is_running: true },
  ]
  return {
    chat: {
      chats: entries,
      unread: new Set(), view: 'list', activeChatId: 'one',
      openChat: vi.fn(), remove: vi.fn(), startNew: vi.fn(),
    },
    teams: { members: [] as { id: string; kind: string; name: string }[], memberById: new Map() },
    entries,
  }
})
vi.mock('@/stores/chat', () => ({ useChatStore: () => chat }))
vi.mock('@/stores/teams', () => ({ useTeamsStore: () => teams }))
vi.mock('@/components/teams/MemberMark.vue', () => ({ default: { template: '<span />' } }))
vi.mock('@/i18n', () => ({ t: (key: string) => key, formatDate: () => '26 Nov, 12:00' }))

let app: App
let host: HTMLElement
const row = () => host.querySelectorAll('li button')[1] as HTMLButtonElement
const menu = () => document.querySelector<HTMLElement>('[role="menu"]')
const item = () => document.querySelector<HTMLButtonElement>('[role="menuitem"]')!
async function open() {
  row().dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 100, clientY: 100 }))
  await nextTick()
}
function mountList(variant?: 'page') {
  vi.clearAllMocks()
  host = document.createElement('div')
  document.body.append(host)
  app = createApp(ChatList, { variant })
  app.component('RouterLink', { template: '<a><slot /></a>' })
  app.mount(host)
}
afterEach(() => {
  app.unmount()
  host.remove()
  vi.restoreAllMocks()
})

describe.each(['popup', 'page'] as const)('%s chat row context menu', variant => {
  beforeEach(() => mountList(variant === 'page' ? variant : undefined))
  it('does not open/select the right-clicked chat and deletes that row directly', async () => {
    await open()
    expect(chat.openChat).not.toHaveBeenCalled()
    expect(menu()?.getAttribute('aria-label')).toBe('Second chat')
    expect(document.activeElement).toBe(item())
    item().click()
    await nextTick()
    expect(chat.remove).toHaveBeenCalledExactlyOnceWith('two')
    expect(menu()).toBeNull()
  })

  it('opens from the keyboard and restores focus on Escape', async () => {
    row().focus()
    row().dispatchEvent(new KeyboardEvent('keydown', { key: 'F10', shiftKey: true, bubbles: true, cancelable: true }))
    await nextTick()
    expect(menu()).not.toBeNull()
    item().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }))
    expect(document.activeElement).toBe(item())
    item().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    await nextTick()
    expect(menu()).toBeNull()
    expect(document.activeElement).toBe(row())
    expect(chat.openChat).not.toHaveBeenCalled()
    expect(chat.remove).not.toHaveBeenCalled()
  })

  it('dismisses on outside pointer, scroll and resize', async () => {
    await open()
    menu()!.previousElementSibling!.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await nextTick()
    expect(menu()).toBeNull()
    await open()
    host.dispatchEvent(new Event('scroll'))
    await nextTick()
    expect(menu()).toBeNull()
    await open()
    window.dispatchEvent(new Event('resize'))
    await nextTick()
    expect(menu()).toBeNull()
    expect(chat.remove).not.toHaveBeenCalled()
  })

  it('clamps the measured menu to the viewport', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 176, height: 40 } as DOMRect)
    row().dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true, clientX: window.innerWidth - 1, clientY: window.innerHeight - 1,
    }))
    await nextTick()
    await nextTick()
    expect(menu()!.style.left).toBe(`${window.innerWidth - 176 - 8}px`)
    expect(menu()!.style.top).toBe(`${window.innerHeight - 40 - 8}px`)
  })

  it('keeps normal left-click opening unchanged and removes the teleport on unmount', async () => {
    row().click()
    expect(chat.openChat).toHaveBeenCalledExactlyOnceWith('two')
    await open()
    app.unmount()
    expect(menu()).toBeNull()
    // Avoid a second unmount in cleanup.
    app = { unmount() {} } as App
  })
})

describe('Chats page Material list', () => {
  const agent = { id: 'agent', kind: 'agent', name: 'Team agent' }
  beforeEach(() => {
    chat.view = 'chat'
    chat.activeChatId = 'one'
    chat.chats = entries
    chat.unread = new Set(['one', 'two'])
    teams.members = [agent]
    teams.memberById = new Map([[agent.id, agent]])
  })

  it('keeps selection, status, member, and date distinct and retains the missing-member fallback', () => {
    mountList('page')
    const [first, second] = host.querySelectorAll('li button')
    expect(first.getAttribute('aria-current')).toBe('true')
    expect(first.getAttribute('data-selected')).toBe('true')
    expect(second.hasAttribute('data-selected')).toBe(false)
    expect(first.querySelector('.chat-list__title')?.textContent).toBe('First chat')
    expect(first.textContent).toContain('Team agent')
    expect(first.textContent).toContain('26 Nov, 12:00')
    expect(first.textContent).toContain('chat.producer.label')
    expect(first.textContent).toContain('chat.list.newReply')
    expect(second.textContent).toContain('chat.answering')
    expect(second.textContent).not.toContain('chat.list.newReply')
    expect(second.textContent).toContain('missing')
    expect(second.querySelector('.chat-list__fallback')).not.toBeNull()
  })

  it('keeps the empty state action available', () => {
    chat.chats = []
    mountList('page')
    expect(host.textContent).toContain('chat.list.empty')
    host.querySelector('button')?.click()
    expect(chat.startNew).toHaveBeenCalledOnce()
  })
})
