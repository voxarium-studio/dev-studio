import { describe, expect, it } from 'vitest'
import { GENUI_TYPES, type GenUiType } from './catalog'
import { createGenUiDispatch, createGenUiRegistry } from './registry'
import type { GenUiComponent, GenUiDocument } from './schema-types'
import { createGenUiSession } from './session'
import { validateGenUi } from './validate'

const children = [
  ...(['bar', 'line', 'area'] as const).map(type => ({
    type, id: type, series: [{ id: 'one', label: 'One', points: [{ x: 'Apr', y: 42 }] }],
  })),
  { type: 'scatter', id: 'scatter', series: [{ id: 'one', label: 'One', points: [{ x: 1, y: 2 }] }] },
  ...(['pie', 'donut'] as const).map(type => ({
    type, id: type, slices: [{ id: 'one', label: 'One', value: 42 }],
  })),
  { type: 'progress', id: 'progress', label: 'Progress', value: 7, max: 10 },
  { type: 'metric', id: 'metric', label: 'Time', value: 42, unit: 'ms' },
  { type: 'table', id: 'table', columns: [{ id: 'c', label: 'One' }], rows: [{ id: 'r', cells: [null] }] },
  ...(['flow', 'architecture', 'dependency'] as const).map(type => ({
    type, id: type, nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }],
    edges: [{ id: 'ab', from: 'a', to: 'b' }],
  })),
  {
    type: 'sequence', id: 'sequence', participants: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }],
    messages: [{ id: 'ab', from: 'a', to: 'b', label: 'Hello' }],
  },
  { type: 'tree', id: 'tree', nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B', parent: 'a' }] },
  { type: 'timeline', id: 'timeline', events: [{ id: 'today', label: 'Start', at: 'T+0' }] },
  { type: 'card', id: 'card', children: [] },
  { type: 'h-stack', id: 'h-stack', children: [{ type: 'divider', id: 'divider' }] },
  { type: 'grid', id: 'grid', columns: 2, children: [] },
  { type: 'badge', id: 'badge', label: '<b>Just text</b>', tone: 'info' },
  { type: 'collapsible', id: 'collapsible', title: 'Details', children: [] },
  { type: 'button', id: 'reset', label: 'Start over', action: { kind: 'reset' } },
  { type: 'button', id: 'draft', label: 'Draft', action: { kind: 'suggest-message', text: 'Continue?' } },
  { type: 'slider', id: 'slider', label: 'Count', min: 0, max: 10, step: 0.1, initial: 0.3 },
  { type: 'checkbox', id: 'checkbox', label: 'On', initial: false },
  { type: 'radio', id: 'radio', label: 'Pick one', options: [{ id: 'a', label: 'A' }], initial: 'a' },
  { type: 'select', id: 'select', label: 'Pick one', options: [{ id: 'a', label: 'A' }] },
  { type: 'input', id: 'input', label: 'Change the label', maxLength: 5 },
  {
    type: 'calculator', id: 'calculator', label: 'Quotient', operation: 'divide',
    operands: [{ kind: 'literal', value: 12 }, { kind: 'slider', id: 'slider' }],
  },
] satisfies GenUiComponent[]
const sample: GenUiDocument = { version: 1, root: { type: 'v-stack', id: 'demo', children } }
const of = (node: object) => JSON.stringify({ version: 1, root: { id: 'demo', ...node } })

describe('GenUI validation and catalog', () => {
  it('accepts a representative tree spanning every registered type with immutable values', () => {
    const found = validateGenUi(JSON.stringify(sample))
    expect(found).toEqual({ ok: true, value: sample })
    if (!found.ok || found.value.root.type !== 'v-stack') throw new Error('Expected a stack')
    const catalog = new Set(['v-stack', 'divider', ...children.map(node => node.type)])
    expect(new Set(GENUI_TYPES)).toEqual(catalog)
    expect(GENUI_TYPES.length).toBe(catalog.size)
    expect(Object.isFrozen(found.value.root.children)).toBe(true)
    expect(Object.isFrozen(found.value.root.children[0])).toBe(true)
  })

  it.each([
    ['{"version":2,"root":{"type":"divider","id":"demo"}}', 'unsupported-version'],
    ['{"version":"1","root":{"type":"divider","id":"demo"}}', 'unsupported-version'],
    ['{"version":1,"version":1,"root":{"type":"divider","id":"demo"}}', 'invalid-json'],
    ['{"version":1,"root":{"type":"divider","id":"demo","\\u0074ype":"divider"}}', 'invalid-json'],
    ['{"version":1,"root":{"type":"divider","id":"demo","__proto__":{}}}', 'unsafe-key'],
    ['{"version":1,"root":{"type":"divider","id":"demo","toString":0}}', 'invalid-schema'],
    ['{"version":1,"root":{"type":"divider","id":"demo"},"extra":false}', 'invalid-schema'],
    ['{"version":1,"root":{"type":"metric","id":"demo","label":"n","value":1e900}}', 'invalid-value'],
    ['{"version":1,"root":{"type":"metric","id":"demo","label":"n","value":NaN}}', 'invalid-json'],
    ['{"version":1,"root":{"type":"badge","id":"demo","label":"\\ud800"}}', 'invalid-json'],
    ['{"version":1,"root":', 'invalid-json'],
    [of({ type: 'iframe' }), 'invalid-schema'],
    [of({ type: 'divider', id: 'a\n' }), 'invalid-schema'],
    [of({ type: 'divider', id: 'constructor' }), 'invalid-schema'],
    [of({ type: 'divider', id: 'prototype' }), 'invalid-schema'],
    [of({ type: 'divider', id: '__proto__' }), 'invalid-schema'],
    [of({ type: 'divider', id: 'a.b' }), 'invalid-schema'],
    [of({ type: 'divider', id: 'а' }), 'invalid-schema'],
    [of({ type: 'divider', html: '<b>Not allowed</b>' }), 'invalid-schema'],
    [of({ type: 'button', label: 'Run', action: { kind: 'shell', text: 'anything' } }), 'invalid-schema'],
    [of({ type: 'card', children: [{ type: 'divider', id: 'demo' }] }), 'duplicate-id'],
    [of({ type: 'progress', label: 'P', value: 11, max: 10 }), 'invalid-value'],
    [of({ type: 'slider', label: 'X', min: 0, max: 10, initial: 4, step: 3 }), 'invalid-value'],
    [of({ type: 'select', label: 'X', options: [{ id: 'a', label: 'A' }], initial: 'b' }), 'invalid-reference'],
    [of({ type: 'input', label: 'X', maxLength: 1, initial: '🙂' }), 'invalid-value'],
    [of({ type: 'pie', slices: [{ id: 'a', label: 'A', value: 0 }] }), 'invalid-value'],
    [of({ type: 'table', columns: [{ id: 'c', label: 'A' }], rows: [{ id: 'r', cells: [1, 2] }] }), 'invalid-value'],
    [of({ type: 'flow', nodes: [{ id: 'a', label: 'A' }], edges: [{ id: 'e', from: 'a', to: 'b' }] }), 'invalid-reference'],
    [of({ type: 'tree', nodes: [{ id: 'r', label: 'Root' }, { id: 'a', label: 'A', parent: 'a' }] }), 'invalid-value'],
    [of({ type: 'calculator', operation: 'sum', label: 'X', operands: [
      { kind: 'literal', value: 12 }, { kind: 'slider', id: 'demo' },
    ] }), 'invalid-reference'],
  ])('rejects invalid input %# without exposing payload', (body, reason) => {
    expect(validateGenUi(body)).toEqual({ ok: false, reason })
  })

  it('matches host adapters by catalog tag and refuses duplicate/unknown registrations', () => {
    const registry = createGenUiRegistry<string>()
    registry.register('divider', 'DividerView')
    expect(registry.get('divider')).toBe('DividerView')
    expect(registry.get('bar')).toBeUndefined()
    expect(() => registry.register('divider', 'OtherView')).toThrow(/Duplicate/)
    expect(() => registry.register('unknown' as GenUiType, 'OtherView')).toThrow(/Unknown/)

    const dispatch = createGenUiDispatch<number, string>()
    dispatch.register('slider', (slider, multiplier) => String(slider.max * multiplier))
    expect(dispatch.dispatch(children.find(node => node.type === 'slider')!, 2)).toBe('20')
    expect(dispatch.dispatch({ type: 'divider', id: 'a' }, 1)).toBeUndefined()
  })
})

describe('GenUI local action and state contract', () => {
  it('keeps same-named controls isolated, validates local updates, and resets only this block', () => {
    const accepted = validateGenUi(JSON.stringify(sample))
    if (!accepted.ok) throw new Error(accepted.reason)
    const first = createGenUiSession(accepted.value)
    const second = createGenUiSession(accepted.value)
    expect(first.getValue('slider')).toBe(0.3)
    expect(first.setValue('slider', '3')).toBe(false)
    expect(first.setValue('slider', 0.35)).toBe(false)
    expect(first.setValue('slider', 3)).toBe(true)
    expect(first.getValue('slider')).toBe(3)
    expect(second.getValue('slider')).toBe(0.3)
    expect(first.calculate('calculator')).toEqual({ ok: true, value: 4 })
    expect(first.setValue('slider', 0)).toBe(true)
    expect(first.calculate('calculator')).toEqual({ ok: false, reason: 'division-by-zero' })
    expect(first.setValue('radio', 'b')).toBe(false)
    expect(first.setValue('radio', null)).toBe(true)
    expect(first.getValue('radio')).toBeNull()
    expect(first.setValue('input', '🙂🙂🙂')).toBe(false)
    expect(first.setValue('input', 'local')).toBe(true)
    expect(first.activate('draft')).toEqual({ kind: 'suggest-message', text: 'Continue?' })
    expect(first.getValue('input')).toBe('local')
    second.setValue('input', 'other')
    expect(first.activate('reset')).toEqual({ kind: 'reset' })
    expect(first.getValue('radio')).toBe('a')
    expect(first.getValue('slider')).toBe(0.3)
    expect(second.getValue('input')).toBe('other')
    expect(first.activate('slider')).toBeUndefined()
  })
})
