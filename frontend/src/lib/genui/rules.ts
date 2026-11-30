import { createGenUiDispatch } from './registry'
import type { GenUiComponent, GenUiDocument } from './schema-types'
import { sliderAcceptsValue } from './slider'
import { walkGenUi } from './tree'

/** Cross-field constraints that cannot be expressed in standard JSON Schema. */
export type GenUiRelationError = 'duplicate-id' | 'invalid-reference' | 'invalid-value'
const rules = createGenUiDispatch<ReadonlyMap<string, GenUiComponent>, GenUiRelationError | undefined>()

function ids(items: readonly { id: string }[]): Set<string> {
  return new Set(items.map(item => item.id))
}

function unique(items: readonly { id: string }[]): GenUiRelationError | undefined {
  if (ids(items).size !== items.length) return 'duplicate-id'
}

function graph(
  nodes: readonly { id: string }[],
  edges: readonly { id: string; from: string; to: string }[],
): GenUiRelationError | undefined {
  const nodeIds = ids(nodes)
  if (nodeIds.size !== nodes.length || unique(edges)) return 'duplicate-id'
  if (edges.some(edge => !nodeIds.has(edge.from) || !nodeIds.has(edge.to))) return 'invalid-reference'
}

for (const type of ['bar', 'line', 'area', 'scatter'] as const) {
  rules.register(type, node => unique(node.series))
}
for (const type of ['pie', 'donut'] as const) {
  rules.register(type, node => unique(node.slices) ??
    (node.slices.some(slice => slice.value > 0) ? undefined : 'invalid-value'))
}
rules.register('progress', node => node.value > node.max ? 'invalid-value' : undefined)
rules.register('table', node => unique(node.columns) ?? unique(node.rows) ??
  (node.rows.some(row => row.cells.length !== node.columns.length) ? 'invalid-value' : undefined))

for (const type of ['flow', 'architecture', 'dependency'] as const) {
  rules.register(type, node => graph(node.nodes, node.edges))
}
rules.register('sequence', node => graph(node.participants, node.messages))
rules.register('timeline', node => unique(node.events))
rules.register('tree', node => {
  const index = new Map(node.nodes.map(item => [item.id, item]))
  if (index.size !== node.nodes.length) return 'duplicate-id'
  if (node.nodes.some(item => item.parent !== undefined && !index.has(item.parent))) return 'invalid-reference'
  const roots = node.nodes.filter(item => item.parent === undefined)
  if (roots.length !== 1) return 'invalid-value'
  const visited = new Set([roots[0].id])
  for (const item of node.nodes) {
    const path = new Set<string>()
    let id = item.id
    while (!visited.has(id)) {
      if (path.has(id)) return 'invalid-value'
      path.add(id)
      id = index.get(id)!.parent!
    }
    for (const id of path) visited.add(id)
  }
})

rules.register('slider', node => {
  if (node.min >= node.max || node.step > node.max - node.min ||
      node.min + node.step === node.min || node.max - node.step === node.max ||
      !sliderAcceptsValue(node, node.initial) || !sliderAcceptsValue(node, node.max)) {
    return 'invalid-value'
  }
})
for (const type of ['radio', 'select'] as const) {
  rules.register(type, node => unique(node.options) ??
    (node.initial !== undefined && !ids(node.options).has(node.initial) ? 'invalid-reference' : undefined))
}
rules.register('input', node =>
  (node.initial?.length ?? 0) > node.maxLength ? 'invalid-value' : undefined)
rules.register('calculator', (node, nodes) => {
  if ((node.operation === 'subtract' || node.operation === 'divide') && node.operands.length !== 2) {
    return 'invalid-value'
  }
  if (node.operands.some(operand => operand.kind === 'slider' && nodes.get(operand.id)?.type !== 'slider')) {
    return 'invalid-reference'
  }
})

export function validateGenUiRelations(document: GenUiDocument): GenUiRelationError | undefined {
  const nodes = new Map<string, GenUiComponent>()
  for (const node of walkGenUi(document.root)) {
    if (nodes.has(node.id)) return 'duplicate-id'
    nodes.set(node.id, node)
  }
  for (const node of nodes.values()) {
    const reason = rules.dispatch(node, nodes)
    if (reason) return reason
  }
}
