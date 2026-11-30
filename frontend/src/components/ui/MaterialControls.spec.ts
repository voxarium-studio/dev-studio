// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createApp, h, nextTick, ref, type App } from 'vue'
import * as vue from 'vue'
import { afterEach, expect, it, vi } from 'vitest'

import type { AgentMemoryCandidate, AgentMemorySource } from '@/api/types'
import ConfirmDialog from '@/components/explorer/ConfirmDialog.vue'
import MemoryImportDialog from '@/components/memory/MemoryImportDialog.vue'
import MemberSelect from '@/components/teams/MemberSelect.vue'
import { t } from '@/i18n'
import { installTouchPress } from '@/lib/touch-press'
import MarkdownText from './MarkdownText.vue'
import ModalDialog from './ModalDialog.vue'
import ResizeHandle from './ResizeHandle.vue'
import SegmentedControl from './SegmentedControl.vue'

const { agentMemory } = vi.hoisted(() => ({ agentMemory: vi.fn() }))
vi.mock('@/api/client', () => ({ api: { agentMemory } }))

let host: HTMLDivElement
let app: App
function mount(render: () => ReturnType<typeof h>) {
  host = document.createElement('div')
  document.body.append(host)
  app = createApp({ render })
  app.mount(host)
}
afterEach(() => {
  app?.unmount()
  host?.remove()
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

it('tracks touch feedback for dynamic controls without capturing input or synthesizing activation', () => {
  mount(() => h('div'))
  const dispose = installTouchPress(document)
  const control = document.createElement('button')
  control.className = 'vxs-btn vxs-btn--filled vxs-btn--shape-press'
  const ink = control.appendChild(document.createElement('span'))
  host.append(control)
  const marker = 'data-vxs-touch-pressed'
  const click = vi.fn()
  control.addEventListener('click', click)
  function pointer(type: string, id = 1, pointerType = 'touch') {
    const event = Object.assign(new Event(type, { bubbles: true, cancelable: true }),
      { pointerId: id, pointerType, isPrimary: true, button: 0 })
    expect(ink.dispatchEvent(event)).toBe(true)
  }
  try {
    pointer('pointerdown', 1, 'mouse')
    expect(control.hasAttribute(marker)).toBe(false)
    pointer('pointerdown')
    expect(control.hasAttribute(marker)).toBe(true)
    pointer('pointerup', 2)
    expect(control.hasAttribute(marker)).toBe(true)
    pointer('pointercancel')
    expect(control.hasAttribute(marker)).toBe(false)
    pointer('pointerdown')
    pointer('lostpointercapture')
    expect(control.hasAttribute(marker)).toBe(false)
    control.setAttribute('aria-busy', 'true')
    pointer('pointerdown')
    expect(control.hasAttribute(marker)).toBe(false)
    control.removeAttribute('aria-busy')
    control.focus()
    pointer('pointerdown', 1, 'pen')
    control.blur()
    expect(control.hasAttribute(marker)).toBe(false)
    pointer('pointerdown')
    expect(control.hasAttribute(marker)).toBe(true)
    dispose()
    expect(control.hasAttribute(marker)).toBe(false)
    pointer('pointerdown')
    expect(control.hasAttribute(marker)).toBe(false)
    expect(click).not.toHaveBeenCalled()
  } finally { dispose() }
})

it.each(['en', 'ru'] as const)('renders the Graphify progress contract for %s', async locale => {
  type Progress = { running: boolean; progress?: { percent: number | null } }
  type PluginEvent = { plugin_id: string; name: string; data: Progress }
  const source = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)),
    '../../../../backend/plugins_builtin/graphify/frontend/SettingsPage.js'))
  const moduleUrl = 'data:text/javascript;base64,' + source.toString('base64')
  const factory = (await import(/* @vite-ignore */ moduleUrl)).default
  let publish: ((event: PluginEvent) => void) | undefined
  const component = factory({
    vue,
    i18n: {
      locale: ref(locale),
      translator: (messages: Record<string, unknown>) => (key: string, params: Record<string, unknown> = {}) => {
        const string = key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], messages[locale])
        if (typeof string !== 'string') throw new Error(key)
        return string.replace(/\{(\w+)\}/g, (_, param: string) => String(params[param] ?? ''))
      },
    },
    api: { memberOptions: async () => [] },
    settings: { get: async () => ({ documents: false }) },
    action: async () => ({ indexer: { running: true }, command: ['graphify'], resolved: 'graphify' }),
    onEvent: (_event: string, listener: (event: PluginEvent) => void) => {
      publish = listener
      return () => { publish = undefined }
    },
  })
  mount(() => h(component))
  await vi.waitFor(() => expect(publish).toBeTypeOf('function'))
  const bar = host.querySelector('[role="progressbar"]')!
  const name = locale === 'en' ? 'Indexing…' : 'Индексация…'
  const hint = locale === 'en' ? 'Progress is unknown.' : 'Степень готовности неизвестна.'
  for (const percent of [null, 0, 42, 100, null]) {
    publish!({ plugin_id: 'graphify', name: 'index', data: { running: true, progress: { percent } } })
    await nextTick()
    expect(host.querySelector('[role="progressbar"]')).toBe(bar)
    expect(bar.getAttribute('aria-label')).toBe(name)
    expect(bar.getAttribute('aria-valuenow')).toBe(percent === null ? null : String(percent))
    expect(bar.classList.contains('vxs-progress--unknown')).toBe(percent === null)
    const fill = bar.querySelector<HTMLElement>('.vxs-progress-fill')
    const description = document.getElementById(bar.getAttribute('aria-describedby') ?? '')
    if (percent === null) {
      expect(fill).toBeNull()
      expect(description?.textContent).toBe(hint)
      expect(bar.contains(description)).toBe(false)
    } else {
      expect(fill?.style.width).toBe(percent + '%')
      expect(description).toBeNull()
    }
  }
})

it.each([
  { fail: false, moved: false, blurAgain: false },
  { fail: true, moved: false, blurAgain: false },
  { fail: true, moved: true, blurAgain: false },
  { fail: false, moved: true, blurAgain: true },
])('recovers Unreal Save focus only when it was lost on disable ($fail/$moved/$blurAgain)', async ({ fail, moved, blurAgain }) => {
  const source = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)),
    '../../../../backend/plugins_builtin/unreal/frontend/SettingsPage.js'))
  const moduleUrl = 'data:text/javascript;base64,' + source.toString('base64')
  const factory = (await import(/* @vite-ignore */ moduleUrl)).default
  let respond!: () => void
  const save = vi.fn(async () => {
    await new Promise<void>(resolve => { respond = resolve })
    if (fail) throw new Error('Service unavailable (503)')
  })
  const component = factory({
    vue, i18n: { locale: ref('en'), translator: () => (key: string) => key },
    api: { nodeTypes: async () => ({ node_types: [] }) },
    settings: { get: async () => ({ project: 'Fixture.uproject' }), save },
  })
  mount(() => h(component))
  await vi.waitFor(() => expect(host.querySelector('button')).not.toBeNull())
  const button = host.querySelector('button')!
  button.focus()
  button.click()
  await nextTick()
  expect(button.disabled).toBe(true)
  button.click()
  expect(save).toHaveBeenCalledTimes(1)
  button.blur()
  const other = host.querySelector('input')!
  if (moved) other.focus()
  if (blurAgain) other.blur()
  respond()
  await vi.waitFor(() => expect(button.disabled).toBe(false))
  await nextTick()
  expect(document.activeElement).toBe(blurAgain ? document.body : moved ? other : button)
  expect(host.querySelector('[role="alert"]')?.textContent).toBe(fail ? 'Service unavailable (503)' : undefined)
})

it('maintains one Tab stop and selects and focuses choices with the arrow keys and Home/End', async () => {
  const value = ref('b')
  const options = [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }, { value: 'c', label: 'C' }]
  mount(() => h(SegmentedControl, {
    options, modelValue: value.value,
    'onUpdate:modelValue': (selected: string) => { value.value = selected },
  }))
  const [first, second, third] = host.querySelectorAll<HTMLButtonElement>('[role="radio"]')
  expect([first?.tabIndex, second?.tabIndex, third?.tabIndex]).toEqual([-1, 0, -1])
  second!.focus()
  second!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
  await nextTick()
  expect(value.value).toBe('c')
  expect(document.activeElement).toBe(third)
  expect(third?.getAttribute('aria-checked')).toBe('true')
  third!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))
  await nextTick()
  expect(document.activeElement).toBe(first)
  expect([first?.tabIndex, second?.tabIndex, third?.tabIndex]).toEqual([0, -1, -1])
  first!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
  await nextTick()
  expect(value.value).toBe('c')
})

it('forwards a member-picker tooltip to its named trigger rather than the wrapper or options', async () => {
  const label = t('teams.select.label')
  const hint = t('tasks.composer.actingAsHint')
  mount(() => h(MemberSelect, {
    modelValue: null, members: [], label,
    'data-vxs-tooltip': hint,
  }))
  const trigger = host.querySelector<HTMLButtonElement>('[role="combobox"]')!
  expect(trigger.getAttribute('aria-label')).toBe(label)
  expect(trigger.getAttribute('data-vxs-tooltip')).toBe(hint)
  expect(trigger.hasAttribute('title')).toBe(false)
  expect(trigger.parentElement?.hasAttribute('data-vxs-tooltip')).toBe(false)
  trigger.click()
  await nextTick()
  const options = document.querySelector('[role="listbox"]')
  expect(options).not.toBeNull()
  expect(options?.hasAttribute('data-vxs-tooltip')).toBe(false)
  expect(options?.querySelector('[data-vxs-tooltip]')).toBeNull()
})

it('keeps the keyboard resize separator named independently of its detailed hint', () => {
  mount(() => h(ResizeHandle, { side: 'left', modelValue: 300, resetTo: 250 }))
  const handle = host.querySelector<HTMLElement>('[role="separator"]')!
  expect(handle.tabIndex).toBe(0)
  expect(handle.getAttribute('aria-label')).toBe(t('ui.resize.drag'))
  expect(handle.getAttribute('data-vxs-tooltip')).toBe(t('ui.resize.dragOrReset'))
  expect(handle.hasAttribute('title')).toBe(false)
})

it('names a Markdown link with an empty label separately from its visual hint', () => {
  mount(() => h(MarkdownText, {
    text: '[Reference](https://example.com "Source") [](https://example.com "More")',
  }))
  const [named, empty] = host.querySelectorAll('a')
  expect(named?.textContent).toBe('Reference')
  expect(named?.getAttribute('data-vxs-tooltip')).toBe('Source')
  expect(empty?.getAttribute('aria-label')).toBe('More')
  expect(empty?.getAttribute('data-vxs-tooltip')).toBe('More')
  expect(empty?.hasAttribute('title')).toBe(false)
})

it('wraps Tab on the teleported dialog, skips disabled controls and restores the opener on Escape', async () => {
  const open = ref(false)
  mount(() => h('div', [
    h('button', { onClick: () => { open.value = true } }, 'Open'),
    open.value ? h(ModalDialog, { label: 'Edit', instant: true, onClose: () => { open.value = false } }, () => [
      h('button', { id: 'first', style: { visibility: 'visible' } }, 'First'),
      h('button', { disabled: true, style: { visibility: 'visible' } }, 'Disabled'),
      h('button', { id: 'last', style: { visibility: 'visible' } }, 'Last'),
    ]) : null,
  ]))
  const opener = host.querySelector('button')!
  opener.focus()
  opener.click()
  await nextTick()
  await nextTick()
  const panel = document.querySelector<HTMLElement>('[role="dialog"]')!
  expect(document.activeElement).toBe(panel)
  for (const node of panel.querySelectorAll('button')) {
    vi.spyOn(node, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList)
  }
  panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }))
  expect(document.activeElement?.id).toBe('first')
  document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }))
  expect(document.activeElement?.id).toBe('last')
  document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  await nextTick()
  expect(document.querySelector('[role="dialog"]')).toBeNull()
  expect(document.activeElement).toBe(opener)
})

it('describes the destructive Explorer action without focusing it; Escape cancels and returns focus', async () => {
  const open = ref(false)
  const confirm = vi.fn()
  mount(() => h('div', [
    h('button', { onClick: () => { open.value = true } }, 'Remove…'),
    open.value ? h(ConfirmDialog, { title: 'Delete files?', message: 'This cannot be undone.',
      confirmLabel: 'Delete', items: ['folder/a.txt'], danger: true,
      onConfirm: confirm, onCancel: () => { open.value = false },
    }) : null,
  ]))
  const opener = host.querySelector('button')!
  opener.focus()
  opener.click()
  await nextTick()
  await nextTick()
  const dialog = document.querySelector<HTMLElement>('[role="alertdialog"]')!
  expect(dialog.getAttribute('aria-label')).toBe('Delete files?')
  expect(document.getElementById(dialog.getAttribute('aria-describedby')!)?.textContent).toBe('This cannot be undone.')
  expect(dialog.querySelector('li')?.textContent).toBe('folder/a.txt')
  expect(document.activeElement).toBe(dialog)
  dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  await nextTick()
  expect(open.value).toBe(false)
  expect(confirm).not.toHaveBeenCalled()
  expect(document.activeElement).toBe(opener)
})

it('uses a mixed native checkbox for partial imports, without silently selecting replacements', async () => {
  function candidate(name: string, state: AgentMemoryCandidate['state']): AgentMemoryCandidate {
    return { id: name, name, state, backend: 'codex', scope: 'project', related: true, kind: null,
      description: '', content: '', source: name, truncated: false }
  }
  const sources: AgentMemorySource[] = [{ backend: 'codex', locations: [], truncated: false, candidates: [
    candidate('a-new', 'new'), candidate('b-new', 'new'), candidate('c-existing', 'differs'),
  ] }]
  agentMemory.mockResolvedValue({ sources })
  mount(() => h(MemoryImportDialog, { folder: 'Studio' }))
  await nextTick()
  await nextTick()
  const [all, first, second, replacement] = document.querySelectorAll<HTMLInputElement>('[role="dialog"] input[type="checkbox"]')
  expect(all?.checked).toBe(true)
  expect(all?.indeterminate).toBe(false)
  first!.click()
  await nextTick()
  expect(all?.checked).toBe(false)
  expect(all?.indeterminate).toBe(true)
  expect(second?.checked).toBe(true)
  all!.click()
  await nextTick()
  expect(all?.indeterminate).toBe(false)
  expect(first?.checked).toBe(true)
  expect(replacement?.checked).toBe(false)
  all!.click()
  await nextTick()
  expect([all?.checked, first?.checked, second?.checked]).toEqual([false, false, false])
})
