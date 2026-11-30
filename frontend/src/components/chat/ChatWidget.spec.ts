// @vitest-environment jsdom
/** Mounted §5.3/§10.9 regressions: draft/upload guards and one retained chat surface. */
import { createPinia, disposePinia, setActivePinia, type Pinia } from 'pinia'
import { createApp, h, nextTick, type App } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentChat, AgentChatMessage, MemberOptions, TeamMember } from '@/api/types'
import { rendererCloseBarrier } from '@/desktop/close-barrier'
import { t } from '@/i18n'
import { useTaskComposerStore } from '@/stores/task-composer'

const transport = vi.hoisted(() => ({
  chats: vi.fn(), upload: vi.fn(), createChat: vi.fn(), sendChatMessage: vi.fn(),
  setChatModel: vi.fn(), apiBackends: vi.fn(async () => []),
}))
vi.mock('@/api/client', () => ({
  api: transport, ApiError: class extends Error {},
  uploadAttachment: transport.upload, attachmentUrl: (reference: string) => `/attachment/${reference}`,
}))
vi.mock('@/ws/connection', () => ({ onEvent: vi.fn(() => () => {}) }))
vi.mock('@/stores/session', () => ({ useSessionStore: () => ({ project: { root: 'D:/close-chat' } }) }))
vi.mock('@/stores/docs', () => ({ useDocsStore: () => ({ open: null, draftTitle: '' }) }))
vi.mock('@/stores/teams', () => {
  const members = [
    { id: 'agent', kind: 'agent', name: 'Developer', agent_backend: 'claude_code', model: 'sonnet' },
    { id: 'other', kind: 'agent', name: 'Other developer', agent_backend: 'codex', model: 'project-model' },
    { id: 'director', kind: 'human', name: 'Director' },
  ] as TeamMember[]
  const options: MemberOptions = {
    agent_backends: {}, effort_levels: ['low', 'high'], permission_modes: [], common_tools: [],
    suggested_models: [{ id: 'project-model', backend: 'codex', label: 'Project model', group: 'Codex', note: '' }],
    studio_tool_prefix: '',
  }
  return { useTeamsStore: () => ({
    members, teams: [], memberById: new Map(members.map(member => [member.id, member])),
    busy: false, options, loadOptions: vi.fn(),
  }) }
})
// The route the widget reads, reactive so a test can navigate a mounted widget.
vi.mock('vue-router', async () => {
  const { reactive } = await import('vue')
  const route = reactive({ name: 'home', path: '/', fullPath: '/' })
  return { useRoute: () => route, route }
})
// Display children only. The real transcript, AttachmentPicker and composer stay mounted.
vi.mock('@/components/teams/MemberMark.vue', () => ({ default: { template: '<span />' } }))
vi.mock('@/components/teams/SessionStatus.vue', () => ({ default: { template: '<span />' } }))
vi.mock('./ChatHeaderChips.vue', () => ({ default: { template: '<span />' } }))
vi.mock('./ProducerControls.vue', () => ({ default: { template: '<span />' } }))
vi.mock('./ProducerTaskStatus.vue', () => ({ default: { template: '<span />' } }))

const { default: ChatWidget } = await import('./ChatWidget.vue')
const { useChatStore } = await import('@/stores/chat')
const { route } = await import('vue-router') as unknown as {
  route: { name: string; path: string; fullPath: string }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (cause: Error) => void
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail })
  return { promise, resolve, reject }
}
async function flush() {
  for (let step = 0; step < 5; step++) { await Promise.resolve(); await nextTick() }
}

let app: App | undefined
let pinia: Pinia
let root: HTMLDivElement
let chat: ReturnType<typeof useChatStore>

async function mount(options: { open?: boolean; withShellActions?: boolean; withChatsPage?: boolean } = {}) {
  chat = useChatStore()
  chat.view = 'new'
  chat.open = options.open ?? true
  chat.newMemberId = 'agent'
  app = (options.withShellActions || options.withChatsPage ? createApp({ render: () => h('div', [
    options.withShellActions && h('div', { id: 'surface-actions' }),
    options.withChatsPage && route.name === 'chats' && h('div', { id: 'chats-page' }),
    h(ChatWidget, { launchersTo: options.withShellActions ? '#surface-actions' : undefined }),
  ]) }) : createApp(ChatWidget)).use(pinia)
  app.component('RouterLink', { template: '<span><slot /></span>' })
  app.mount(root)
  await flush()
}
async function type(text: string) {
  const field = document.querySelector<HTMLTextAreaElement>('[data-chat-widget] textarea')!
  expect(field).not.toBeNull()
  field.value = text
  field.dispatchEvent(new Event('input', { bubbles: true }))
  await flush()
  return field
}
async function pick() {
  const input = document.querySelector<HTMLInputElement>('[data-chat-widget] input[type=file]')!
  Object.defineProperty(input, 'files', { configurable: true, value: [new File(['image'], 'screen.png')] })
  input.dispatchEvent(new Event('change', { bubbles: true }))
  await flush()
}

function runSettingsField(which: 'model' | 'effort') {
  const selector = which === 'model' ? '[data-model-selector] select' : 'label select'
  const field = document.querySelector<HTMLSelectElement>(`[data-chat-run-settings] ${selector}`)
  expect(field).not.toBeNull()
  return field!
}

async function chooseRunSetting(which: 'model' | 'effort', value: string) {
  const field = runSettingsField(which)
  field.value = value
  field.dispatchEvent(new Event('change', { bubbles: true }))
  await flush()
}

const historyId = 'reading-history'
function message(index: number): AgentChatMessage {
  return { id: `entry-${index}`, chat_id: historyId, kind: 'message', text: `Message ${index}`,
    role: 'assistant', member_id: 'agent', created_at: '2026-11-24T10:34:00Z', data: {} }
}
function chatRow(extra: Partial<AgentChat> = {}): AgentChat {
  return {
    id: historyId, member_id: 'agent', title: 'Chat', is_running: false, agent_session_id: null,
    error: null, total_cost_usd: 0, num_turns: 0, total_tokens: 0,
    created_at: '2026-11-24T10:34:00Z', last_message_at: '2026-11-24T10:34:00Z', ...extra,
  }
}
async function showHistory() {
  chat.activeChatId = historyId
  chat.view = 'chat'
  chat.messages[historyId] = Array.from({ length: 24 }, (_, index) => message(index))
  await flush()
  return document.querySelector<HTMLElement>('[data-chat-widget] [data-conversation-transcript]')!
}

/** jsdom moves the real Teleport DOM but has no layout. Model the scroll reset on
 * reparenting and a wider dock where messages wrap less and the viewport grows. */
function simulateScrollLayout(transcript: HTMLElement) {
  const widget = transcript.closest<HTMLElement>('[data-chat-widget]')!
  let parent = widget.parentElement
  let scrollTop = 0
  const docked = () => widget.parentElement?.matches('#chats-page, #producer-chat')
  const rowHeight = () => docked() ? 70 : 100
  const viewHeight = () => docked() ? 460 : 300
  const scale = () => docked() ? 1 : 0.96
  const maxScroll = () => transcript.children.length * rowHeight() - viewHeight()
  const observeParent = () => {
    if (widget.parentElement === parent) return
    parent = widget.parentElement
    scrollTop = 0
  }
  Object.defineProperties(transcript, {
    clientHeight: { get: viewHeight },
    offsetHeight: { get: viewHeight },
    scrollHeight: { get: () => transcript.children.length * rowHeight() },
    scrollTop: {
      get() { observeParent(); return scrollTop },
      set(value: number) { observeParent(); scrollTop = Math.max(0, Math.min(maxScroll(), value)) },
    },
  })
  const top = () => docked() ? 40 : 180
  vi.spyOn(transcript, 'getBoundingClientRect').mockImplementation(() =>
    new DOMRect(0, top(), 300, viewHeight() * scale()))
  for (const [index, row] of Array.from(transcript.children).entries()) {
    vi.spyOn(row, 'getBoundingClientRect').mockImplementation(() =>
      new DOMRect(0, top() + (index * rowHeight() - transcript.scrollTop) * scale(), 300, rowHeight() * scale()))
  }
  function scrollTo(value: number) {
    transcript.scrollTop = value
    transcript.dispatchEvent(new Event('scroll'))
  }
  return { maxScroll, scrollTo, widget }
}

async function navigateTo(name: 'home' | 'chats') {
  const path = name === 'home' ? '/' : '/chats'
  Object.assign(route, { name, path, fullPath: path })
  await flush()
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  localStorage.clear()
  transport.chats.mockResolvedValue([])
  pinia = createPinia()
  setActivePinia(pinia)
  Object.assign(route, { name: 'home', path: '/', fullPath: '/' })
  root = document.createElement('div')
  document.body.append(root)
})
afterEach(async () => {
  vi.restoreAllMocks()
  app?.unmount()
  app = undefined
  document.getElementById('producer-chat')?.remove()
  root.remove()
  disposePinia(pinia)
  vi.useRealTimers()
  expect(await rendererCloseBarrier.prepare()).toBe(true)
})

describe('chat model and effort', () => {
  it('sends the selected model and catalog effort in the first create, then displays them in the page', async () => {
    const created = chatRow({ agent_backend: 'codex', model: 'project-model', effort: 'high' })
    transport.createChat.mockResolvedValue(created)
    transport.sendChatMessage.mockResolvedValue({ chat: created, message: message(0) })
    await mount({ withChatsPage: true })

    expect(runSettingsField('model').value).toBe('__inherit__')
    expect([...runSettingsField('effort').options].map(option => option.value)).toEqual(['', 'auto', 'low', 'high'])
    expect(runSettingsField('effort').options[0]?.text).toBe(t('chat.runSettings.inheritEffort'))
    expect(runSettingsField('effort').options[1]?.text).toBe(t('chat.runSettings.autoEffort'))
    document.querySelector<HTMLButtonElement>('[data-chat-run-settings] button[aria-label="codex"]')!.click()
    await flush()
    await chooseRunSetting('model', 'project-model')
    await chooseRunSetting('effort', 'high')
    expect(transport.setChatModel).not.toHaveBeenCalled()
    const composer = await type('First message')
    composer.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    await flush()

    expect(transport.createChat).toHaveBeenCalledWith({
      member_id: 'agent', agent_backend: 'codex', model: 'project-model', effort: 'high',
    })
    expect(transport.sendChatMessage).toHaveBeenCalledWith(historyId, 'First message', expect.anything(), [])
    await navigateTo('chats')
    expect(runSettingsField('model').value).toBe('project-model')
    expect(runSettingsField('effort').value).toBe('high')
  })

  it('drops draft overrides on member change and preserves the legacy unset create payload', async () => {
    const created = chatRow({ member_id: 'other' })
    transport.createChat.mockResolvedValue(created)
    transport.sendChatMessage.mockResolvedValue({ chat: created, message: message(0) })
    await mount()
    await chooseRunSetting('model', 'auto')
    await chooseRunSetting('effort', 'auto')
    chat.newMemberId = 'other'
    await flush()
    expect(runSettingsField('model').value).toBe('__inherit__')
    expect(runSettingsField('effort').value).toBe('')
    const composer = await type('Inherit settings')
    composer.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    await flush()
    expect(transport.createChat).toHaveBeenCalledWith({ member_id: 'other' })
  })

  it('patches Auto independently and clears effort with null, not with omission', async () => {
    await mount()
    chat.chats = [chatRow()]
    await showHistory()
    const response = deferred<AgentChat>()
    transport.setChatModel.mockReturnValueOnce(response.promise)
    await chooseRunSetting('model', 'auto')
    expect(transport.setChatModel).toHaveBeenLastCalledWith(historyId, { agent_backend: null, model: 'auto' })
    expect(runSettingsField('model').disabled).toBe(true)
    expect(runSettingsField('effort').disabled).toBe(true)
    response.resolve(chatRow({ model: 'auto' }))
    await flush()

    transport.setChatModel.mockResolvedValueOnce(chatRow({ model: 'auto', effort: 'auto' }))
    await chooseRunSetting('effort', 'auto')
    expect(transport.setChatModel).toHaveBeenLastCalledWith(historyId, { effort: 'auto' })
    transport.setChatModel.mockResolvedValueOnce(chatRow({ model: 'auto', effort: null }))
    await chooseRunSetting('effort', '')
    expect(transport.setChatModel).toHaveBeenLastCalledWith(historyId, { effort: null })
    expect(runSettingsField('effort').value).toBe('')
    expect(runSettingsField('model').value).toBe('auto')
  })

  it('disables both controls while running and does not offer them in read-only history', async () => {
    await mount()
    chat.chats = [chatRow({ is_running: true })]
    await showHistory()
    expect(runSettingsField('model').disabled).toBe(true)
    expect(runSettingsField('effort').disabled).toBe(true)
    await chat.setEffort('auto')
    await chat.setModel(null, 'auto')
    expect(transport.setChatModel).not.toHaveBeenCalled()

    chat.chats = [chatRow({ member_id: 'director' })]
    await flush()
    expect(document.querySelector('[data-chat-run-settings]')).toBeNull()
    expect(document.querySelector('[data-chat-widget] textarea')).toBeNull()
  })
})

describe('mounted ChatWidget close guard', () => {
  it('moves keyboard focus into a newly opened chat list and back to the launcher on Escape', async () => {
    await mount({ withShellActions: true, open: false })
    chat.showList()
    const launcher = root.querySelector<HTMLButtonElement>('.chat-launcher')!
    launcher.focus()
    launcher.click()
    await flush()
    expect(document.activeElement).toBe(root.querySelector('[role="dialog"]'))
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    await flush()
    expect(chat.open).toBe(false)
    expect(document.activeElement).toBe(launcher)
  })

  it('returns focus to the single shell launcher and keeps the draft when the launcher is outside the widget', async () => {
    await mount({ withShellActions: true })
    const actions = root.querySelector('#surface-actions')!
    const launcher = actions.querySelector<HTMLButtonElement>('.chat-launcher')!
    expect(actions.querySelectorAll('.vxs-fab')).toHaveLength(2)
    const field = await type('Not sent')
    field.focus()
    await vi.advanceTimersByTimeAsync(2)
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    await flush()
    expect(document.activeElement).toBe(launcher)
    launcher.click()
    await flush()
    expect(root.querySelector('textarea')?.value).toBe('Not sent')
    expect(document.querySelectorAll('.chat-launcher')).toHaveLength(1)
  })

  it('preserves the composer draft and restores focus to the disclosure on Escape', async () => {
    await mount()
    const launcher = root.querySelector<HTMLButtonElement>('.chat-launcher')!
    const field = await type('Draft kept when minimised')
    expect(launcher.getAttribute('aria-expanded')).toBe('true')
    expect(launcher.getAttribute('aria-label')).toBe(t('chat.minimiseChat'))
    field.focus()
    await vi.advanceTimersByTimeAsync(2)
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    await flush()
    expect(chat.open).toBe(false)
    const closedLauncher = root.querySelector<HTMLButtonElement>('.chat-launcher')!
    expect(closedLauncher.getAttribute('aria-expanded')).toBe('false')
    expect(closedLauncher.getAttribute('aria-label')).toBe(t('chat.label'))
    expect(document.activeElement).toBe(closedLauncher)
    closedLauncher.click()
    await flush()
    expect(root.querySelector('textarea')?.value).toBe('Draft kept when minimised')
  })

  it('flushes the real 250ms draft debounce without sending or prompting', async () => {
    await mount()
    const confirm = vi.spyOn(window, 'confirm')
    const send = vi.spyOn(chat, 'send')
    await type('Unsent question')
    const key = chat.currentDraftKey!
    expect(localStorage.getItem(key)).toBeNull()
    expect(await rendererCloseBarrier.prepare()).toBe(true)
    expect(localStorage.getItem(key)).toBe('Unsent question')
    expect(document.querySelector('textarea')?.value).toBe('Unsent question')
    expect(send).not.toHaveBeenCalled()
    expect(confirm).not.toHaveBeenCalled()
  })

  it('fails closed when draft storage throws, retaining the composer for retry', async () => {
    await mount()
    const field = await type('Keep this text')
    const storage = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota') })
    expect(await rendererCloseBarrier.prepare()).toBe(false)
    expect(field.value).toBe('Keep this text')
    storage.mockRestore()
    expect(await rendererCloseBarrier.prepare()).toBe(true)
    expect(localStorage.getItem(chat.currentDraftKey!)).toBe('Keep this text')
  })

  it('invalidates an approval for a late composer edit without writing in validation', async () => {
    await mount()
    await type('Prepared draft')
    expect(await rendererCloseBarrier.prepare()).toBe(true)
    expect(rendererCloseBarrier.validate()).toBe(true)
    const storage = vi.spyOn(Storage.prototype, 'setItem')
    await type('New edit while another form saves')
    expect(rendererCloseBarrier.validate()).toBe(false)
    expect(localStorage.getItem(chat.currentDraftKey!)).toBe('Prepared draft')
    expect(storage).not.toHaveBeenCalled()
  })

  it('does not flush the composer merely on focus or popup hide/show', async () => {
    await mount()
    const field = await type('Mounted draft')
    field.focus()
    chat.hide()
    await flush()
    chat.show()
    await flush()
    expect(localStorage.getItem(chat.currentDraftKey!)).toBeNull()
    expect(document.querySelector('textarea')?.value).toBe('Mounted draft')
    expect(await rendererCloseBarrier.prepare()).toBe(true)
  })

  it('keeps pending/failed uploads closed, and follows the existing retry/remove UX', async () => {
    await mount()
    expect(await rendererCloseBarrier.prepare()).toBe(true)
    expect(rendererCloseBarrier.validate()).toBe(true)
    const upload = deferred<never>()
    transport.upload.mockReturnValueOnce(upload.promise)
    await pick()
    expect(rendererCloseBarrier.validate()).toBe(false)
    upload.reject(new Error('Upload refused'))
    await flush()
    expect(document.querySelector('[role=alert]')?.textContent).toBe('Upload refused')
    expect(rendererCloseBarrier.validate()).toBe(false)
    expect(await rendererCloseBarrier.prepare()).toBe(false)

    transport.upload.mockResolvedValueOnce({ reference: 'stored', name: 'screen.png', image: false, size: 5 })
    await pick()
    expect(document.querySelector('[role=alert]')).toBeNull()
    // Uploaded chat metadata is intentionally memory-only; no new crash recovery.
    expect(await rendererCloseBarrier.prepare()).toBe(false)
    document.querySelector<HTMLButtonElement>(`button[aria-label="${t('attachments.remove', { name: 'screen.png' })}"]`)!.click()
    await flush()
    expect(await rendererCloseBarrier.prepare()).toBe(true)
  })
})

describe('the corner chat button', () => {
  it('lazily mounts one popup, returning focus before the surface becomes inert', async () => {
    await mount({ withShellActions: true, open: false })
    const launcher = root.querySelector<HTMLButtonElement>('.chat-launcher')!
    const dialog = () => root.querySelector<HTMLElement>('[data-chat-widget] [role=dialog]')
    expect(dialog()).toBeNull()

    launcher.click()
    await flush()
    const popup = dialog()!
    const field = await type('A draft across an interruption')
    expect(popup.dataset.open).toBe('true')
    expect(document.activeElement).toBe(field)
    const focusReturnedBeforeInert = vi.fn(() => expect(popup.hasAttribute('inert')).toBe(false))
    launcher.addEventListener('focus', focusReturnedBeforeInert, { once: true })
    await vi.advanceTimersByTimeAsync(2)
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    expect(chat.open).toBe(false)
    await flush()
    expect(focusReturnedBeforeInert).toHaveBeenCalledOnce()
    expect(document.activeElement).toBe(launcher)
    expect(dialog()).toBe(popup)
    expect(popup.dataset.open).toBe('false')
    expect(popup.hasAttribute('inert')).toBe(true)
    expect(popup.getAttribute('aria-hidden')).toBe('true')

    launcher.click()
    expect(chat.open).toBe(true)
    await flush()
    expect(dialog()).toBe(popup)
    expect(popup.dataset.open).toBe('true')
    expect(popup.hasAttribute('inert')).toBe(false)
    expect(popup.hasAttribute('aria-hidden')).toBe(false)
    expect(document.activeElement).toBe(field)
    expect(field.value).toBe('A draft across an interruption')
  })

  it('keeps the same transcript and its scroll through quick toggles at the 599/600 breakpoint', async () => {
    const resize = (width: number) => {
      vi.stubGlobal('innerWidth', width)
      window.dispatchEvent(new Event('resize'))
    }
    try {
      resize(600)
      await mount()
      chat.view = 'chat'
      await flush()
      const popup = root.querySelector<HTMLElement>('[data-chat-widget] [role=dialog]')!
      const transcript = popup.querySelector<HTMLElement>('[data-conversation-transcript]')!
      const launcher = root.querySelector<HTMLButtonElement>('.chat-launcher')!
      const calls = transport.chats.mock.calls.length
      const resizeHandle = () => popup.querySelector(`[data-vxs-tooltip="${t('chat.resize.corner')}"]`)
      expect(resizeHandle()).not.toBeNull()
      transcript.scrollTop = 160
      for (const [delay, width] of [[0, 599], [40, 600], [100, 599]] as const) {
        launcher.click()
        await flush()
        resize(width)
        await vi.advanceTimersByTimeAsync(delay)
        launcher.click()
        await flush()
        expect(root.querySelector('[data-chat-widget] [role=dialog]')).toBe(popup)
        expect(popup.querySelector('[data-conversation-transcript]')).toBe(transcript)
        expect(transcript.scrollTop).toBe(160)
        expect(resizeHandle() === null).toBe(width === 599)
      }
      expect(transport.chats).toHaveBeenCalledTimes(calls)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('restores the leading message and reading offset in both directions of the Chats Teleport', async () => {
    await mount({ withChatsPage: true })
    const transcript = await showHistory()
    const { scrollTo, widget } = simulateScrollLayout(transcript)
    const draft = await type('Continue reading before sending')
    scrollTo(230) // 30% through the third message in the popup.
    await flush()

    await navigateTo('chats')
    expect(widget.parentElement?.id).toBe('chats-page')
    expect(widget.querySelector('[data-conversation-transcript]')).toBe(transcript)
    expect(transcript.scrollTop).toBeCloseTo(161) // 30% through the same rewrapped message.
    expect(document.activeElement).toBe(draft)
    expect(draft.value).toBe('Continue reading before sending')

    scrollTo(385) // 50% through the sixth message in the dock.
    await flush()
    await navigateTo('home')
    expect(document.getElementById('chats-page')).toBeNull()
    expect(root.contains(widget)).toBe(true)
    expect(widget.querySelector('[data-conversation-transcript]')).toBe(transcript)
    expect(transcript.scrollTop).toBeCloseTo(550)
    expect(document.activeElement).toBe(draft)

    // Reading history must not turn into tail-follow on the next incoming message.
    chat.messages[historyId]!.push(message(24))
    await flush()
    expect(transcript.scrollTop).toBeCloseTo(550)
  })

  it('stays at the latest message after a move and still follows incoming messages', async () => {
    await mount({ withChatsPage: true })
    const transcript = await showHistory()
    const { maxScroll, scrollTo } = simulateScrollLayout(transcript)
    scrollTo(maxScroll())
    await flush()

    for (const [index, destination] of (['chats', 'home'] as const).entries()) {
      await navigateTo(destination)
      expect(transcript.scrollTop).toBe(maxScroll())
      chat.messages[historyId]!.push(message(24 + index))
      await flush()
      expect(transcript.scrollTop).toBe(maxScroll())
    }
  })

  it('does not toggle Follow back on when moving from the Producer dock to the popup', async () => {
    Object.assign(route, { name: 'producer', path: '/producer', fullPath: '/producer' })
    const slot = document.createElement('div')
    slot.id = 'producer-chat'
    document.body.append(slot)
    await mount({ open: false })
    const transcript = await showHistory()
    const { maxScroll, scrollTo, widget } = simulateScrollLayout(transcript)
    const follow = widget.querySelector<HTMLInputElement>('input[type=checkbox]')!
    follow.click()
    scrollTo(maxScroll())
    await flush()

    root.querySelector<HTMLButtonElement>('.chat-launcher')!.click()
    await flush()
    expect(root.contains(widget)).toBe(true)
    expect(widget.querySelector('[data-conversation-transcript]')).toBe(transcript)
    expect(widget.querySelector('input[type=checkbox]')).toBe(follow)
    expect(follow.checked).toBe(false)
    const previousTail = maxScroll()
    expect(transcript.scrollTop).toBe(previousTail)
    chat.messages[historyId]!.push(message(24))
    await flush()
    expect(transcript.scrollTop).toBe(previousTail)
  })

  it('dismisses the retained popup’s body-teleported member picker and context menu on hide', async () => {
    await mount()
    const popup = root.querySelector<HTMLElement>('[data-chat-widget] [role=dialog]')!
    const launcher = root.querySelector<HTMLButtonElement>('.chat-launcher')!
    const scroll = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView')
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { value: vi.fn(), configurable: true })
    try {
      const picker = popup.querySelector<HTMLButtonElement>('[role=combobox]')!
      picker.focus()
      picker.click()
      await flush()
      expect(document.body.querySelector('[role=listbox]')).not.toBeNull()
      chat.hide()
      await flush()
      expect(document.body.querySelector('[role=listbox]')).toBeNull()
      expect(document.activeElement).toBe(launcher)

      chat.showList()
      chat.chats = [{ id: 'row', member_id: 'agent', title: 'Retained chat row', is_running: false,
        last_message_at: '2026-11-24T10:34:00Z' } as AgentChat]
      chat.show()
      await flush()
      const row = popup.querySelector<HTMLButtonElement>('[aria-haspopup=menu]')!
      row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
      await flush()
      const menu = document.body.querySelector('[role=menu]')!
      expect(menu).not.toBeNull()
      expect(menu.contains(document.activeElement)).toBe(true)
      chat.hide()
      await flush()
      expect(document.body.querySelector('[role=menu]')).toBeNull()
      expect(document.activeElement).toBe(launcher)
    } finally {
      if (scroll) Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', scroll)
      else Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView')
    }
  })

  it('keeps the task shortcut just left of chat on regular and docked pages', async () => {
    await mount({ open: false })
    const taskButton = () => {
      const matches = root.querySelectorAll<HTMLButtonElement>(`button[aria-label="${t('tasks.newTask')}"]`)
      expect(matches).toHaveLength(1)
      expect(matches[0]!.nextElementSibling).toBe(root.querySelector('.chat-launcher'))
      return matches[0]!
    }
    taskButton().click()
    const composer = useTaskComposerStore()
    expect(composer.isOpen).toBe(true)
    expect(chat.open).toBe(false)

    composer.form.title = 'Unfinished task'
    composer.hide()
    const slot = document.createElement('div')
    slot.id = 'chats-page'
    document.body.append(slot)
    Object.assign(route, { name: 'chats', path: '/chats', fullPath: '/chats' })
    await flush()
    taskButton().click()
    expect(composer.isOpen).toBe(true)
    expect(composer.form.title).toBe('Unfinished task')
    app?.unmount()
    app = undefined
    slot.remove()
  })

  /** VS-185: the button is on every page — including Producer Mode, whose own slot the
   * widget leaves as a popup and returns to when that popup closes. */
  it('lifts the Producer page conversation into a popup, and puts it back', async () => {
    Object.assign(route, { name: 'producer', path: '/producer', fullPath: '/producer' })
    const slot = document.createElement('div')
    slot.id = 'producer-chat'
    document.body.append(slot)
    await mount({ open: false })

    // Docked: the widget sits in the workspace's slot, the button in the shell's corner.
    expect(chat.pageVisible).toBe(true)
    const panel = slot.querySelector('[data-chat-widget] [role=region]')!
    expect(panel).not.toBeNull()
    expect(panel.hasAttribute('data-open')).toBe(false)
    expect(document.querySelectorAll('.chat-launcher')).toHaveLength(1)
    expect(root.querySelector('.chat-launcher')).not.toBeNull()

    root.querySelector<HTMLButtonElement>('.chat-launcher')!.click()
    await flush()
    expect(chat.open).toBe(true)
    expect(chat.pageVisible).toBe(false)
    expect(slot.querySelector('[data-chat-widget]')).toBeNull()
    // Out of the page panel the same instance is an ordinary chat again: it has the header
    // the workspace replaces, so the member and the list are reachable from here.
    expect(root.querySelector('[data-chat-widget] [role=dialog]')).toBe(panel)
    expect(root.querySelector(`button[aria-label="${t('chat.minimise')}"]`)).not.toBeNull()
    expect(document.querySelectorAll('.chat-launcher')).toHaveLength(1)

    root.querySelector<HTMLButtonElement>('.chat-launcher')!.click()
    await flush()
    expect(chat.open).toBe(false)
    expect(chat.pageVisible).toBe(true)
    expect(slot.querySelector('[data-chat-widget] [role=region]')).toBe(panel)
    expect(panel.hasAttribute('data-open')).toBe(false)
    expect(panel.hasAttribute('inert')).toBe(false)
  })
})
