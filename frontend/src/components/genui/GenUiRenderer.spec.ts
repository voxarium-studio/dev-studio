// @vitest-environment jsdom
import { createApp, h, nextTick, shallowRef, type App } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  GENUI_TYPES, splitGenUiMarkdown, validateGenUi,
  type GenUiComponent, type GenUiDocument, type GenUiType,
} from '@/lib/genui'

import { createGenUiContext } from './context'
import { GenUiRenderer, type GenUiUserAction } from './index'
import { resolveGenUiView } from './registry'

const series = [{ id: 'series', label: 'Series A', points: [{ x: 1, y: 2 }, { x: 3, y: 4 }] }]
const slices = [{ id: 'first', label: 'First', value: 3 }, { id: 'second', label: 'Second', value: 1 }]
const nodes = [{ id: 'first', label: 'First' }, { id: 'second', label: 'Second' }]
const edges = [{ id: 'one', from: 'first', to: 'second', label: 'Transition' }]
const chart = { title: 'Chart title', series }
const graph = { title: 'Graph title', nodes, edges, selectable: true }
const samples = {
  bar: chart, line: chart, area: chart, scatter: chart,
  pie: { title: 'Pie title', slices, selectable: true }, donut: { title: 'Donut title', slices },
  progress: { label: 'Progress', value: 3, max: 4 }, metric: { label: 'Cost', value: 12, delta: -3 },
  table: { title: 'Table title', columns: [{ id: 'value', label: 'Value' }], rows: [{ id: 'r', cells: [42] }] },
  flow: graph, architecture: graph, dependency: graph,
  sequence: { title: 'Sequence title', participants: nodes, messages: edges },
  tree: { title: 'Tree title', nodes: [{ ...nodes[0] }, { ...nodes[1], parent: 'first' }] },
  timeline: { title: 'Timeline title', events: [{ id: 'first', label: 'Planning', at: '2026-11-26' }] },
  card: { title: 'Card title', detail: 'Literal detail', children: [] },
  'h-stack': { children: [] }, 'v-stack': { children: [] }, grid: { columns: 2, children: [] },
  divider: { label: 'Divider label' }, badge: { label: 'Badge label', tone: 'success' },
  collapsible: { title: 'Expandable', open: false, children: [] },
  button: { label: 'Reset', action: { kind: 'reset' } },
  slider: { label: 'Denominator', min: 0, max: 4, step: 1, initial: 2 },
  checkbox: { label: 'Include tax', initial: false }, radio: { label: 'Radio group', options: nodes },
  select: { label: 'Select group', options: nodes }, input: { label: 'Display name', maxLength: 10 },
  calculator: { label: 'Quotient', operation: 'divide', operands: [{ kind: 'literal', value: 12 }, { kind: 'literal', value: 2 }] },
} satisfies Record<GenUiType, object>

function validate(root: object): GenUiDocument {
  const result = validateGenUi(JSON.stringify({ version: 1, root }))
  if (!result.ok) throw new Error(`Bad GenUI test fixture: ${result.reason}`)
  return result.value
}

const mounted: { app: App; target: HTMLElement }[] = []
afterEach(() => {
  for (const { app, target } of mounted.splice(0)) {
    app.unmount()
    target.remove()
  }
})

function mount(render: () => ReturnType<typeof h>): HTMLElement {
  const target = document.createElement('div')
  document.body.append(target)
  const app = createApp({ render })
  app.mount(target)
  mounted.push({ app, target })
  return target
}

function button(element: ParentNode, label: string): HTMLButtonElement {
  const control = [...element.querySelectorAll('button')].find(item => item.textContent?.trim() === label)
  if (!control) throw new Error(`No button named ${label}`)
  return control
}

describe('trusted GenUI registrations', () => {
  it.each(GENUI_TYPES)('registers a trusted Vue view for %s', type => {
    const { root } = validate({ ...samples[type], type, id: 'sample' })
    expect(resolveGenUiView(root, () => [])).toMatchObject({ props: { node: root } })
  })

  it('does not resolve conventional DOM, Vue, or inherited names as registered views', () => {
    for (const type of ['img', 'component', 'toString', 'constructor', '__proto__']) {
      const root = { type, id: 'untrusted' } as unknown as GenUiComponent
      expect(resolveGenUiView(root, () => [])).toBeUndefined()
    }
  })

  it('renders the full catalog, including lazy chart and diagram views, with literal model text', async () => {
    const literal = '<img src=x onerror=alert(1)>{{ 7 * 7 }}'
    const children = GENUI_TYPES.map(type => ({ ...samples[type], type, id: `demo-${type}` }))
    const data = validate({ type: 'card', id: 'full', title: literal, children })
    const target = mount(() => h(GenUiRenderer, { document: data }))
    await vi.waitFor(() => {
      for (const value of ['Chart title', 'Pie title', 'Graph title', 'Sequence title', 'Tree title', 'Timeline title']) {
        expect(target.textContent).toContain(value)
      }
    })
    expect(target.textContent).toContain(literal)
    expect(target.querySelector('img,script,[onerror]')).toBeNull()
    expect(target.querySelector('progress')?.value).toBe(3)
    expect(target.querySelector('.genui-table')?.textContent).toContain('42')
    expect(target.querySelector('input[type=range]')).not.toBeNull()
    expect(target.querySelector('input[type=checkbox]')).not.toBeNull()
    expect(target.querySelector('input[type=radio]')).not.toBeNull()
    expect(target.querySelector('select')).not.toBeNull()
  })
})

describe('local GenUI interaction', () => {
  const data = validate({ type: 'card', id: 'demo', title: 'Estimate', children: [
    { ...samples.slider, type: 'slider', id: 'denominator' },
    { ...samples.calculator, type: 'calculator', id: 'quotient',
      operands: [{ kind: 'literal', value: 12 }, { kind: 'slider', id: 'denominator' }] },
    { type: 'collapsible', id: 'more', title: 'More settings', children: [
      { ...samples.input, type: 'input', id: 'name', initial: 'Ada' },
      { ...samples.radio, type: 'radio', id: 'radio', initial: 'first' },
    ] },
    { ...samples.button, type: 'button', id: 'reset' },
    { type: 'button', id: 'explain', label: 'Explain', action: { kind: 'suggest-message', text: 'Literal draft {denominator}' } },
  ] })

  it('updates calculator and native labelled controls without crossing fences or emitting a host event', async () => {
    const onUserAction = vi.fn()
    const onSubmit = vi.fn((event: Event) => event.preventDefault())
    const onComposerKey = vi.fn()
    const target = mount(() => h('form', { onSubmit, onKeydown: onComposerKey }, [
      h(GenUiRenderer, { key: 'one', document: data, onUserAction }),
      h(GenUiRenderer, { key: 'two', document: data, onUserAction }),
    ]))
    const [first, second] = [...target.querySelectorAll('.genui-renderer')]
    const range = first.querySelector<HTMLInputElement>('input[type=range]')!
    expect([...range.labels!].map(label => label.textContent).join(' ')).toContain('Denominator')
    expect(first.textContent).toContain('6')
    range.value = '0'
    range.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    expect(first.textContent).toMatch(/divid(e|ision) by zero/i)
    expect(second.textContent).not.toMatch(/divid(e|ision) by zero/i)
    expect(second.querySelector<HTMLInputElement>('input[type=range]')!.value).toBe('2')

    button(first, 'More settings').click()
    button(second, 'More settings').click()
    await nextTick()
    const [firstGroup, secondGroup] = [first, second].map(scope => [...scope.querySelectorAll<HTMLInputElement>('input[type=radio]')])
    expect(firstGroup[0].name).not.toBe(secondGroup[0].name)
    firstGroup[1].click()
    await nextTick()
    expect(firstGroup[1].checked).toBe(true)
    expect(secondGroup[0].checked).toBe(true)
    const input = first.querySelector<HTMLTextAreaElement>('textarea')!
    expect(input, 'the first fence exposes a native text field').not.toBeNull()
    expect(input.labels?.[0]?.textContent).toContain('Display name')
    expect(input.maxLength).toBe(10)
    input.value = 'Grace'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    expect(input.dispatchEvent(enter)).toBe(true) // allow a newline in the GenUI text field
    expect(onComposerKey).not.toHaveBeenCalled()
    expect(second.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe('Ada')

    button(first, 'Explain').click() // programmatic clicks cannot propose drafts
    button(first, 'Reset').click()
    await nextTick()
    expect(range.value).toBe('2')
    expect(first.textContent).not.toMatch(/divid(e|ision) by zero/i)
    expect(button(first, 'More settings').getAttribute('aria-expanded')).toBe('false')
    expect(button(second, 'More settings').getAttribute('aria-expanded')).toBe('true')
    expect(onUserAction).not.toHaveBeenCalled()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('keeps checkbox, select and data-table row selection local and resets them together', async () => {
    const data = validate({ type: 'v-stack', id: 'settings', children: [
      { ...samples.checkbox, type: 'checkbox', id: 'tax' },
      { ...samples.select, type: 'select', id: 'select', initial: 'first' },
      { ...samples.table, type: 'table', id: 'versions', selectable: true },
      { ...samples.button, type: 'button', id: 'reset' },
    ] })
    const onUserAction = vi.fn()
    const target = mount(() => h(GenUiRenderer, { document: data, onUserAction }))
    const checkbox = target.querySelector<HTMLInputElement>('input[type=checkbox]')!
    const select = target.querySelector<HTMLSelectElement>('select')!
    const rowButton = button(target, 'Select')
    expect(checkbox.labels?.[0]?.textContent).toContain('Include tax')
    expect(select.labels?.[0]?.textContent).toContain('Select group')
    expect(rowButton.getAttribute('aria-label')).toBe('Select row 1')
    checkbox.click()
    select.value = 'second'
    select.dispatchEvent(new Event('change', { bubbles: true }))
    rowButton.click()
    await nextTick()
    expect(checkbox.checked).toBe(true)
    expect(select.value).toBe('second')
    expect(rowButton.getAttribute('aria-pressed')).toBe('true')
    button(target, 'Reset').click()
    await nextTick()
    expect(checkbox.checked).toBe(false)
    expect(select.value).toBe('first')
    expect(rowButton.getAttribute('aria-pressed')).toBe('false')
    expect(onUserAction).not.toHaveBeenCalled()
  })

  it('keeps mount, transcript replay and replacing a rendered document inert', async () => {
    const wire = '```genui\n' + JSON.stringify(data) + '\n```'
    const parse = () => {
      const [segment] = splitGenUiMarkdown(wire, validateGenUi)
      if (segment.kind !== 'ui') throw new Error('Expected a GenUI segment')
      return segment.value
    }
    const document = shallowRef(parse())
    const onUserAction = vi.fn()
    const target = mount(() => h(GenUiRenderer, { document: document.value, onUserAction }))
    const range = target.querySelector<HTMLInputElement>('input[type=range]')!
    range.value = '3'
    range.dispatchEvent(new Event('input', { bubbles: true }))
    document.value = parse()
    await nextTick()
    expect(target.querySelector<HTMLInputElement>('input[type=range]')?.value).toBe('2')
    expect(onUserAction).not.toHaveBeenCalled()
  })

  it('renders a localized error instead of exposing a non-finite arithmetic result', () => {
    const data = validate({ ...samples.calculator, type: 'calculator', id: 'overflow',
      operands: [{ kind: 'literal', value: 1 }, { kind: 'literal', value: Number.MIN_VALUE }] })
    const target = mount(() => h(GenUiRenderer, { document: data }))
    const output = target.querySelector<HTMLOutputElement>('output')!
    expect(output.labels?.[0]?.textContent).toContain('Quotient')
    expect(output.value).toBe('The result is outside the supported number range.')
  })

  it('only offers a draft for an explicit trusted activation, without interpolating local values', () => {
    const emit = vi.fn<(action: GenUiUserAction) => void>()
    const local = createGenUiContext(() => data, emit)
    const nativeClick = { isTrusted: true } as MouseEvent // browser-only event bit; jsdom cannot set it
    expect(local.setValue('denominator', 3)).toBe(true)
    expect(local.calculate('quotient')).toEqual({ ok: true, value: 4 })
    local.activate('explain', new MouseEvent('click'))
    local.activate('denominator', nativeClick)
    local.activate('reset', nativeClick)
    expect(emit).not.toHaveBeenCalled()
    local.activate('explain', nativeClick)
    expect(emit).toHaveBeenCalledExactlyOnceWith({ kind: 'suggest-message', nodeId: 'explain', text: 'Literal draft {denominator}' })
  })
})
