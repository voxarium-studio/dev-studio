import { createGenUiDispatch } from './registry'
import type { GenUiCalculator, GenUiComponent, GenUiDocument } from './schema-types'
import { sliderAcceptsValue } from './slider'
import { walkGenUi } from './tree'

export type GenUiLocalValue = string | number | boolean | null
export type GenUiActivation =
  | { readonly kind: 'reset' }
  | { readonly kind: 'suggest-message'; readonly text: string }
export type GenUiCalculation =
  | { readonly ok: true; readonly value: number }
  | { readonly ok: false; readonly reason: 'division-by-zero' | 'non-finite' }

interface LocalRule {
  initial: GenUiLocalValue
  accepts(value: GenUiLocalValue): boolean
}

function selection(items: readonly { id: string }[], initial: string | null = null): LocalRule {
  const ids = new Set(items.map(item => item.id))
  return { initial, accepts: value => value === null || (typeof value === 'string' && ids.has(value)) }
}

const bool = (initial: boolean): LocalRule => ({ initial, accepts: value => typeof value === 'boolean' })
const locals = createGenUiDispatch<void, LocalRule | undefined>()
locals.register('checkbox', node => bool(node.initial))
locals.register('collapsible', node => bool(node.open ?? false))
locals.register('slider', node => ({ initial: node.initial, accepts: value => sliderAcceptsValue(node, value) }))
locals.register('input', node => ({
  initial: node.initial ?? '',
  accepts: value => typeof value === 'string' && value.length <= node.maxLength,
}))
for (const type of ['radio', 'select'] as const) {
  locals.register(type, node => selection(node.options, node.initial ?? null))
}
for (const type of ['pie', 'donut'] as const) {
  locals.register(type, node => node.selectable ? selection(node.slices) : undefined)
}
for (const type of ['flow', 'architecture', 'dependency', 'tree'] as const) {
  locals.register(type, node => node.selectable ? selection(node.nodes) : undefined)
}
locals.register('table', node => node.selectable ? selection(node.rows) : undefined)
locals.register('timeline', node => node.selectable ? selection(node.events) : undefined)

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0)
const operations: Record<GenUiCalculator['operation'], (values: number[]) => number> = {
  sum,
  subtract: ([a, b]) => a - b,
  multiply: values => values.reduce((total, value) => total * value, 1),
  divide: ([a, b]) => a / b,
  min: values => Math.min(...values),
  max: values => Math.max(...values),
  average: values => sum(values) / values.length,
}

/**
 * One ephemeral state scope per validated fence. The host decides when to
 * create/dispose it and must invoke activate only from an explicit user gesture.
 * No feature here performs I/O, edits the composer, or auto-submits anything.
 */
export function createGenUiSession(document: GenUiDocument) {
  const nodes = new Map<string, GenUiComponent>()
  const controls = new Map<string, LocalRule>()
  const overrides = new Map<string, GenUiLocalValue>()
  for (const node of walkGenUi(document.root)) {
    nodes.set(node.id, node)
    const rule = locals.dispatch(node, undefined)
    if (rule) controls.set(node.id, rule)
  }

  function getValue(id: string): GenUiLocalValue | undefined {
    // null is a real override, e.g. clearing a radio with an initial selection.
    return overrides.has(id) ? overrides.get(id) : controls.get(id)?.initial
  }
  return {
    getValue,
    setValue(id: string, value: GenUiLocalValue): boolean {
      if (!controls.get(id)?.accepts(value)) return false
      overrides.set(id, value)
      return true
    },
    activate(id: string): GenUiActivation | undefined {
      const node = nodes.get(id)
      if (node?.type !== 'button') return
      if (node.action.kind === 'reset') overrides.clear()
      return node.action
    },
    calculate(id: string): GenUiCalculation | undefined {
      const node = nodes.get(id)
      if (node?.type !== 'calculator') return
      const operands = node.operands.map(operand => operand.kind === 'literal'
        ? operand.value : getValue(operand.id) as number)
      if (node.operation === 'divide' && operands[1] === 0) {
        return { ok: false, reason: 'division-by-zero' }
      }
      const value = operations[node.operation](operands)
      return Number.isFinite(value) ? { ok: true, value } : { ok: false, reason: 'non-finite' }
    },
  }
}
