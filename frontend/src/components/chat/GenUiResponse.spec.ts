// @vitest-environment jsdom
import { createPinia } from 'pinia'
import { createApp, h, nextTick, ref, type App, type VNode } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'

import ConversationPanel from '@/components/teams/ConversationPanel.vue'
import MarkdownText from '@/components/ui/MarkdownText.vue'
import { t } from '@/i18n'
import { GENUI_LIMITS, type GenUiComponent, type GenUiDocument } from '@/lib/genui'
import type { TranscriptMessage } from '@/lib/transcript'
import { useVerbosity } from '@/lib/transcript-verbosity'

import GenUiResponse from './GenUiResponse.vue'

const ticks = String.fromCharCode(96).repeat(3)
const opener = ticks + 'genui\n'
const fence = (body: string) => opener + body + '\n' + ticks
const wire = (root: GenUiComponent) => fence(JSON.stringify({ version: 1, root } satisfies GenUiDocument))
const badge = (label: string) => wire({ type: 'badge', id: 'badge', label })

const controls = (title: string) => wire({
  type: 'card', id: 'estimate', title, children: [
    { type: 'slider', id: 'units', label: 'Units', min: 0, max: 10, step: 1, initial: 2 },
    {
      type: 'calculator', id: 'subtotal', label: 'Subtotal', operation: 'multiply',
      operands: [{ kind: 'slider', id: 'units' }, { kind: 'literal', value: 24 }],
    },
    { type: 'collapsible', id: 'details', title: 'Details', children: [
      { type: 'input', id: 'name', label: 'Name', maxLength: 16, initial: 'Ada' },
    ] },
    { type: 'button', id: 'reset', label: 'Reset', action: { kind: 'reset' } },
    {
      type: 'button', id: 'draft', label: 'Ask for an explanation',
      action: { kind: 'suggest-message', text: 'Explain {units}.' },
    },
  ],
})

const mounted: { app: App; host: HTMLElement }[] = []

afterEach(() => {
  for (const { app, host } of mounted.splice(0)) {
    app.unmount()
    host.remove()
  }
})

function mount(render: () => VNode, pinia?: ReturnType<typeof createPinia>): HTMLElement {
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp({ render })
  if (pinia) app.use(pinia)
  app.mount(host)
  mounted.push({ app, host })
  return host
}

function response(text = '', streaming = false) {
  const state = ref({ text, streaming, cancelled: false })
  const visible = ref(true)
  const userAction = vi.fn()
  const submit = vi.fn((event: Event) => event.preventDefault())
  const host = mount(() => h('form', { onSubmit: submit }, [
    visible.value ? h(GenUiResponse, { ...state.value, canSuggestMessage: true, onUserAction: userAction }) : null,
  ]))
  const snapshot = async (text: string, streaming = state.value.streaming, cancelled = false) => {
    state.value = { text, streaming, cancelled }
    await nextTick()
  }
  return {
    host, snapshot, userAction, submit, visible,
    append: (delta: string) => snapshot(state.value.text + delta),
    finish: () => snapshot(state.value.text, false),
    cancel: () => snapshot(state.value.text, false, true),
  }
}

function find<E extends Element = HTMLElement>(host: ParentNode, selector: string): E {
  const result = host.querySelector<E>(selector)
  if (!result) throw new Error('Missing element: ' + selector)
  return result
}

function button(host: ParentNode, label: string): HTMLButtonElement {
  const result = [...host.querySelectorAll('button')].find(item => item.textContent?.trim() === label)
  if (!result) throw new Error('Missing button: ' + label)
  return result
}

function move(slider: HTMLInputElement, to: number) {
  slider.value = String(to)
  slider.dispatchEvent(new Event('input', { bubbles: true }))
}

const rendered = '.genui-renderer'
const slider = 'input[type=range]'

describe('GenUiResponse in an assistant message (§10.4)', () => {
  it('keeps Markdown and multiple accepted blocks in their original order', () => {
    const literal = '**literal** <img src=x>'
    const source = [
      '# Before', '', badge(literal), '', '- One', '- Two', '',
      badge('Second block, same local ID'), '', '**After**',
    ].join('\n')
    const { host } = response(source)
    expect([...host.querySelectorAll('h1, .genui-badge, ul, strong')].map(el => el.textContent)).toEqual([
      'Before', literal, 'OneTwo', 'Second block, same local ID', 'After',
    ])
    expect(host.querySelectorAll(rendered)).toHaveLength(2)
    expect(host.querySelector('img, pre')).toBeNull()
  })

  it('retains document-wide Markdown reference syntax across a rich block at EOF', () => {
    const source = [
      '# Before', '', '[Reference label][ref], [green]{.green}.', '',
      badge('A rich block'), '',
      '[ref]: https://example.test', '', 'After',
    ].join('\n')
    const { host } = response(source)
    expect(host.textContent).toContain('Reference label, green.')
    expect(host.textContent).not.toContain('[Reference label][ref]')
    expect(host.querySelector('.green')?.textContent).toBe('green')
    // The existing Markdown renderer leaves reference links inert.
    expect(host.querySelector('a')).toBeNull()
    expect(host.querySelectorAll(rendered)).toHaveLength(1)
  })

  it('accepts cumulative snapshots with every UTF-16 unit split, but only closes on a complete line or EOF', async () => {
    const { host, append, finish } = response('', true)
    const wireA = ticks + 'genui\r\n{"version":1,"root":{"type":"badge","id":"badge","label":"First 🧪"}}\r\n'
    const wireB = '~~~genui\n{"version":1,"root":{"type":"badge","id":"badge","label":"Second"}}\n'
    const pushUnits = async (value: string) => {
      for (let index = 0; index < value.length; index++) {
        await append(value[index])
        expect(host.textContent).not.toMatch(/"version"|"root"/)
      }
    }
    await pushUnits('**Intro**\r\n\r\n' + wireA + ticks + '\r')
    expect(find(host, 'strong').textContent).toBe('Intro')
    expect(host.querySelector(rendered)).toBeNull()
    expect(host.textContent).not.toMatch(/First|version|root/)
    await append('\n')
    expect(find(host, '.genui-badge').textContent).toBe('First 🧪')
    const first = find(host, rendered)
    await pushUnits('\r\n*Between*\n\n' + wireB + '~~~')
    expect(find(host, 'em').textContent).toBe('Between')
    expect(host.querySelectorAll(rendered)).toHaveLength(1)
    expect(host.textContent).not.toMatch(/Second|version|root/)

    await finish()
    expect([...host.querySelectorAll('.genui-badge')].map(el => el.textContent)).toEqual(['First 🧪', 'Second'])
    expect(find(host, rendered)).toBe(first)
  })

  it.each([
    ['malformed JSON', '{"private": "# Not Markdown"'],
    ['unknown component', '{"version":1,"root":{"type":"widget","id":"item","label":"private"}}'],
    ['unsupported version', '{"version":2,"root":{"type":"badge","id":"item","label":"private"}}'],
  ])('renders an inert notice for %s and recovers to subsequent Markdown and GenUI', (_, body) => {
    const { host, userAction } = response('Before\n\n' + fence(body) + '\n\n**After**\n\n' + badge('Recovered'))
    expect(host.textContent).toContain('Before')
    expect(host.textContent).toContain(t('genui.unavailable'))
    expect(find(host, 'strong').textContent).toBe('After')
    expect(host.querySelectorAll(rendered)).toHaveLength(1)
    expect(find(host, '.genui-badge').textContent).toBe('Recovered')
    expect(host.textContent).not.toMatch(/private|Not Markdown|version/)
    expect(host.querySelector('pre, h1')).toBeNull()
    expect(userAction).not.toHaveBeenCalled()
  })

  it('falls back at EOF for a truncated fence without flashing original content', async () => {
    const { host, append, finish, userAction } = response('Keep this.\n\n', true)
    await append(opener + '{"version":1,"private-candidate":"# Truncated body"')
    expect(host.textContent).toContain('Keep this.')
    expect(host.textContent).not.toContain(t('genui.unavailable'))
    expect(host.textContent).not.toMatch(/private-candidate|Truncated body|version/)
    expect(host.querySelector(rendered)).toBeNull()

    await finish()
    expect(host.textContent).toContain(t('genui.unavailable'))
    expect(host.textContent).not.toMatch(/private-candidate|Truncated body|version/)
    expect(host.querySelector('pre, h1, ' + rendered)).toBeNull()
    expect(userAction).not.toHaveBeenCalled()
  })

  it('does not promote an unconfirmed closer on cancellation', async () => {
    const { host, append, cancel } = response(badge('Already committed') + '\n\n', true)
    const committed = find(host, rendered)
    await append(badge('Interrupted block'))
    expect(host.querySelectorAll(rendered)).toHaveLength(1)
    await cancel()

    expect(find(host, rendered)).toBe(committed)
    expect(host.querySelectorAll(rendered)).toHaveLength(1)
    expect(host.textContent).toContain(t('genui.unavailable'))
    expect(host.textContent).not.toContain('Interrupted block')
  })

  it('reports an oversized body before its close, without leaking it or poisoning the rest of the stream', async () => {
    const { host, append, finish } = response('**Start**\n\n' + opener, true)
    await append(' '.repeat(GENUI_LIMITS.maxBytes) + '\nprivate-overflow-body')
    expect(host.textContent).toContain(t('genui.unavailable'))
    expect(host.textContent).not.toContain('private-overflow-body')
    expect(host.querySelector(rendered)).toBeNull()

    await append('\n' + ticks + '\n\n*Recovered prose*\n\n' + badge('Recovered widget') + '\n')
    await finish()
    expect(find(host, 'em').textContent).toBe('Recovered prose')
    expect(find(host, '.genui-badge').textContent).toBe('Recovered widget')
    expect(host.textContent).not.toContain('private-overflow-body')
    expect(host.querySelector('pre')).toBeNull()
  })

  it('projects a native provider transcript fixture and a differently formatted text fence identically', () => {
    // Exact output from backend teams.genui.native.native_arguments_to_fence for
    // this badge with "tone":null (the strict native omitted-field encoding).
    const nativeTranscript = opener
      + '{"version":1,"root":{"type":"badge","id":"parity","label":"Same & literal <tag>"}}\n' + ticks
    const textTranscript = [
      '~~~~genui', '{ "root": {', '    "label": "Same & literal <tag>", "id": "parity",',
      '    "type": "badge"', '  }, "version": 1 }', '~~~~', '',
    ].join('\r\n')
    const native = response(nativeTranscript).host
    const text = response(textTranscript).host
    expect(find(native, '.genui-badge').textContent).toBe('Same & literal <tag>')
    expect(find(native, rendered).outerHTML).toBe(find(text, rendered).outerHTML)
    expect(native.querySelector('tag')).toBeNull()
  })

  it('keeps legacy Markdown and copyable code snippets, including nested GenUI examples, unchanged', async () => {
    const sample = badge('Documentation only')
    const markdown = [
      '### Notes', '', 'A **bold** [link](https://example.test/) and **X**.',
      '', '- [x] done', '- next', '', '| Status |', '| --- |', '| [ok]{.green} |',
      '', ticks + 'ts', 'const message = "literal";', ticks, '',
      ...sample.split('\n').map(line => '> ' + line),
    ].join('\n')
    const legacy = mount(() => h(MarkdownText, { text: markdown }))
    const { host, append, finish } = response('', true)
    for (let index = 0; index < markdown.length; index += 11) await append(markdown.slice(index, index + 11))
    await finish()

    expect(find(host, '.markdown-body').innerHTML).toBe(find(legacy, '.markdown-body').innerHTML)
    expect(find<HTMLInputElement>(host, '.task-item input').disabled).toBe(true)
    expect(find(host, 'tbody td .green').textContent).toBe('ok')
    expect(find(host, 'pre code').textContent).toBe('const message = "literal";')
    expect(find(host, 'blockquote pre code').textContent).toContain('Documentation only')
    expect(host.querySelectorAll('button.code-copy-button')).toHaveLength(2)
    expect(host.querySelector(rendered)).toBeNull()

    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { userAgent: navigator.userAgent, clipboard: { writeText } })
    try {
      find<HTMLButtonElement>(host, 'button.code-copy-button').click()
      await nextTick()
      expect(writeText).toHaveBeenCalledExactlyOnceWith('const message = "literal";')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('does not remount accepted UI or share control state as the same message grows and completes', async () => {
    const { host, append, finish, userAction, submit } = response('Start\n\n' + controls('First estimate') + '\n', true)
    const first = find(host, rendered)
    const range = find<HTMLInputElement>(first, slider)
    const disclosure = button(first, 'Details')
    move(range, 5)
    disclosure.click()
    await nextTick()
    const input = find<HTMLTextAreaElement>(first, 'textarea')
    input.value = 'Grace'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.focus()
    await nextTick()
    expect(find<HTMLOutputElement>(first, 'output').value).toBe('120')

    await append('\n**Middle**\n\n' + opener)
    expect(find(host, rendered)).toBe(first)
    expect(document.activeElement).toBe(input)
    await append(controls('Second estimate').slice(opener.length) + '\n\nFinal paragraph.')
    await finish()

    const [firstAfter, second] = [...host.querySelectorAll(rendered)]
    expect(firstAfter).toBe(first)
    expect(find(firstAfter, slider)).toBe(range)
    expect(document.activeElement).toBe(input)
    expect(disclosure.getAttribute('aria-expanded')).toBe('true')
    expect(input.value).toBe('Grace')
    expect(range.value).toBe('5')
    expect(find<HTMLOutputElement>(first, 'output').value).toBe('120')
    expect(find<HTMLInputElement>(second, slider).value).toBe('2')
    expect(find<HTMLOutputElement>(second, 'output').value).toBe('48')

    await append(' Then a late snapshot.')
    expect([...host.querySelectorAll(rendered)][0]).toBe(first)
    expect([...host.querySelectorAll(rendered)][1]).toBe(second)
    expect(find(first, slider)).toBe(range)
    expect(find<HTMLOutputElement>(first, 'output').value).toBe('120')
    expect(host.textContent).toContain('Final paragraph. Then a late snapshot.')

    move(find<HTMLInputElement>(second, slider), 4)
    button(first, 'Reset').click()
    await nextTick()
    expect(range.value).toBe('2')
    expect(find<HTMLOutputElement>(second, 'output').value).toBe('96')
    expect(userAction).not.toHaveBeenCalled()
    expect(submit).not.toHaveBeenCalled()
  })

  it('discards stale blocks and local values on a non-append snapshot replacement', async () => {
    const { host, snapshot, finish } = response('Original\n\n' + controls('Old block') + '\n', true)
    const old = find(host, rendered)
    move(find<HTMLInputElement>(old, slider), 7)
    await nextTick()

    const replacement = 'Replaced\n\n' + controls('New block')
    await snapshot(replacement.slice(0, -ticks.length))
    expect(host.querySelector(rendered)).toBeNull()
    expect(host.textContent).not.toMatch(/Original|Old block|New block|version/)
    await snapshot(replacement)
    await finish()
    const current = find(host, rendered)
    expect(current).not.toBe(old)
    expect(current.textContent).toContain('New block')
    expect(find<HTMLInputElement>(current, slider).value).toBe('2')
  })

  it('reopens completed transcript data with authored defaults and no external action', async () => {
    const { host, visible, userAction, submit } = response('Stored reply\n\n' + controls('Stored block'))
    const original = find(host, rendered)
    move(find<HTMLInputElement>(original, slider), 5)
    button(original, 'Details').click()
    await nextTick()
    expect(find<HTMLOutputElement>(original, 'output').value).toBe('120')

    visible.value = false
    await nextTick()
    expect(host.querySelector(rendered)).toBeNull()
    visible.value = true
    await nextTick()

    const reopened = find(host, rendered)
    expect(reopened).not.toBe(original)
    expect(find(host, 'p').textContent).toBe('Stored reply')
    expect(find<HTMLOutputElement>(reopened, 'output').value).toBe('48')
    expect(button(reopened, 'Details').getAttribute('aria-expanded')).toBe('false')
    // jsdom manufactures untrusted clicks; these must not offer a draft either.
    button(reopened, 'Ask for an explanation').click()
    await nextTick()
    expect(userAction).not.toHaveBeenCalled()
    expect(submit).not.toHaveBeenCalled()
  })
})

function message(id: string, text: string, overrides: Partial<TranscriptMessage> = {}): TranscriptMessage {
  return {
    id, text, kind: 'text', role: 'assistant',
    member_id: 'developer', created_at: '2026-11-26T12:00:00Z', data: {}, ...overrides,
  }
}

describe('ConversationPanel GenUI boundaries', () => {
  it('renders only assistant answer fences in chat, without changing the task transcript', async () => {
    const verbosity = useVerbosity()
    const original = verbosity.value
    const talk = ref(true)
    const history = [
      message('user', badge('User content'), { role: 'user' }),
      message('thinking', badge('Thinking content'), { kind: 'thinking' }),
      message('tool', badge('Tool content'), { kind: 'tool_result', role: 'system' }),
      message('answer', badge('Answer content')),
    ]
    try {
      verbosity.value = 'verbose'
      const host = mount(() => h(ConversationPanel, {
        conversationId: 'conversation', messages: history, emptyText: 'Empty',
        chat: talk.value ? { name: 'Developer', running: false } : undefined,
      }), createPinia())
      expect([...host.querySelectorAll('.genui-badge')].map(el => el.textContent)).toEqual(['Answer content'])
      expect(host.textContent).toContain(badge('User content'))
      expect(host.textContent).toContain('Thinking content')
      expect(host.textContent).toContain('Tool content')

      talk.value = false
      await nextTick()
      expect(host.querySelector(rendered)).toBeNull()
      expect([...host.querySelectorAll('pre code')].some(el => el.textContent?.includes('Answer content'))).toBe(true)
    } finally {
      verbosity.value = original
    }
  })

  it('masks a live fence in the activity preview and keeps state scoped to its conversation', async () => {
    const verbosity = useVerbosity()
    const original = verbosity.value
    const conversation = ref('chat-a')
    const prefix = 'Visible explanation.\n\n'
    const full = prefix + controls('Later estimate') + '\n'
    const partial = full.slice(0, full.indexOf('Later estimate') + 'Later estimate'.length)
    const messages = ref([
      message('user', 'Show an estimate.', { role: 'user' }),
      message('answer', partial),
    ])
    try {
      verbosity.value = 'default'
      const host = mount(() => h(ConversationPanel, {
        conversationId: conversation.value, messages: messages.value, emptyText: 'Empty',
        chat: { name: 'Developer', running: true },
      }), createPinia())
      const activity = find(host, '.vxs-task-activity')
      expect(activity.textContent?.trim()).toBe('Visible explanation.')
      expect(activity.getAttribute('data-vxs-tooltip')).toBe('Visible explanation.')
      expect(host.innerHTML).not.toMatch(/Later estimate|&quot;root&quot;|"version"/)
      expect(host.querySelector(rendered)).toBeNull()

      messages.value = [messages.value[0], message('answer', full)]
      await nextTick()
      const range = find<HTMLInputElement>(host, slider)
      move(range, 7)
      await nextTick()

      messages.value = [messages.value[0], message('answer', full + '\n**Later prose.**')]
      await nextTick()
      expect(find(host, slider)).toBe(range)
      expect(range.value).toBe('7')
      expect(find(host, 'strong').textContent).toBe('Later prose.')

      // Native blocks arrive in a separate assistant row. An unfinished fence
      // in the preceding row must not consume that row's complete block.
      messages.value = [
        messages.value[0],
        message('answer', messages.value[1].text + '\n\n' + opener + '{"private":"incomplete"'),
        message('native', badge('Standalone block') + '\n'),
      ]
      await nextTick()
      expect(find(host, '.genui-badge').textContent).toBe('Standalone block')
      expect(find(host, slider)).toBe(range)
      expect(host.textContent).not.toContain('incomplete')

      // Even the same row ID and fence source must acquire a fresh local session.
      conversation.value = 'chat-b'
      await nextTick()
      const moved = find<HTMLInputElement>(host, slider)
      expect(moved).not.toBe(range)
      expect(moved.value).toBe('2')
    } finally {
      verbosity.value = original
    }
  })
})
