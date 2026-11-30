// @vitest-environment jsdom
import { createApp, h, nextTick, type App } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { validateGenUi } from '@/lib/genui'

import { createGenUiContext, provideGenUi } from './context'
import { diagramRelations, graphGeometry, sequenceGeometry, type DiagramNode } from './DiagramLayout'
import GenUiDiagram from './GenUiDiagram.vue'

vi.mock('@/i18n', () => ({
  t: (key: string, params?: { from: string; to: string }) => params
    ? `${params.from} to ${params.to}` : key,
}))

const graphs = ['flow', 'architecture', 'dependency'] as const
const graphExample = {
  id: 'diagram', title: '<svg onload="alert(1)">', selectable: true,
  nodes: [{ id: 'a', label: 'Alpha' }, { id: 'b', label: 'Beta' }, { id: 'c', label: 'Isolated' }],
  edges: [
    { id: 'one', from: 'a', to: 'b', label: 'Outgoing' },
    { id: 'two', from: 'b', to: 'a', label: 'Back' },
    { id: 'three', from: 'a', to: 'a', label: '<b>Loop</b>' },
    { id: 'four', from: 'a', to: 'b' },
  ],
} satisfies Omit<Extract<DiagramNode, { type: 'flow' }>, 'type'>

const apps: App[] = []
function mount(node: DiagramNode) {
  const parsed = validateGenUi(JSON.stringify({ version: 1, root: node }))
  if (!parsed.ok) throw new Error(parsed.reason)
  const onUserAction = vi.fn()
  const context = createGenUiContext(() => parsed.value, onUserAction)
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp({
    setup() {
      provideGenUi(context)
      return () => h(GenUiDiagram, { node: parsed.value.root as DiagramNode })
    },
  })
  app.mount(root)
  apps.push(app)
  return { root, context, onUserAction }
}

function button(root: ParentNode, label: string): HTMLButtonElement {
  const match = [...root.querySelectorAll('button')].find(item =>
    (item.getAttribute('aria-label') ?? item.textContent.trim()) === label)
  expect(match, label).toBeDefined()
  return match!
}

afterEach(() => {
  for (const app of apps.splice(0)) app.unmount()
  document.body.replaceChildren()
})

describe('GenUI diagram geometry and text alternatives', () => {
  it.each(graphs)('renders %s with a cycle, labeled self-loop, parallel edge, and isolated node', async type => {
    const { root } = mount({ type, ...graphExample })
    expect(root.querySelectorAll('svg.diagram-wires polyline')).toHaveLength(4)
    expect(root.querySelectorAll('svg.diagram-wires polygon')).toHaveLength(4)
    const wires = root.querySelector('svg.diagram-wires')!
    const width = Number(wires.getAttribute('width'))
    const height = Number(wires.getAttribute('height'))
    for (const path of wires.querySelectorAll('polyline, polygon')) {
      expect(path.getAttribute('points')!.split(' ').every(point => {
        const [x, y] = point.split(',').map(Number)
        return x! > 0 && y! > 0 && x! < width && y! < height
      })).toBe(true)
    }
    expect(root.querySelector('svg[onload], b')).toBeNull()
    expect(root.textContent).toContain(graphExample.title)
    expect(root.textContent).toContain('<b>Loop</b>')
    expect(button(root, 'Isolated').getAttribute('aria-pressed')).toBe('false')

    button(root, 'genui.diagram.textView').click()
    await nextTick()
    expect(root.querySelector('svg.diagram-wires')).toBeNull()
    expect([...root.querySelectorAll('.diagram-connections li')].map(li => li.textContent.trim().replace(/\s+/g, ' ')))
      .toEqual(['Alpha to Beta Outgoing', 'Beta to Alpha Back', 'Alpha to Alpha <b>Loop</b>', 'Alpha to Beta'])
  })

  it('places uneven tree branches rather than relying on authored order', async () => {
    const node = { type: 'tree', id: 'diagram', nodes: [
      { id: 'last', label: 'Grandchild', parent: 'branch' }, { id: 'root', label: 'Root' },
      { id: 'branch', label: 'First branch', parent: 'root' }, { id: 'other', label: 'Second branch', parent: 'root' },
    ] } as const
    const geometry = graphGeometry(diagramRelations(node), 'tree')!
    expect(geometry.connectors).toHaveLength(3)
    const boxes = new Map(geometry.boxes.map(box => [box.id, box]))
    expect(boxes.get('root')!.y).toBeLessThan(boxes.get('branch')!.y)
    expect(boxes.get('branch')!.y).toBeLessThan(boxes.get('last')!.y)
    const { root } = mount(node)
    expect(root.querySelectorAll('.diagram-box')).toHaveLength(4)
    expect(root.querySelectorAll('.diagram-box button, button.diagram-box')).toHaveLength(0)
    button(root, 'genui.diagram.textView').click()
    await nextTick()
    expect(root.querySelector('.diagram-connections')?.textContent).toContain('First branch to Grandchild')
  })

  it('retains sequence message order and direction including messages to the current participant', async () => {
    const node = { type: 'sequence', id: 'diagram', participants: graphExample.nodes.slice(0, 2),
      messages: graphExample.edges.slice(0, 3) } as const
    const geometry = sequenceGeometry(diagramRelations(node))
    expect(geometry.lifelines?.toY).toBeGreaterThan(geometry.lifelines!.fromY)
    expect(geometry.connectors[0]!.line.split(' ')[0]).toMatch(new RegExp(`^${geometry.boxes[0]!.x},`))
    expect(geometry.connectors[1]!.line.split(' ')[0]).toMatch(new RegExp(`^${geometry.boxes[1]!.x},`))
    expect(geometry.connectors[2]!.line.split(' ')).toHaveLength(4)
    const { root } = mount(node)
    expect(root.querySelectorAll('line.diagram-lifeline')).toHaveLength(2)
    button(root, 'genui.diagram.textView').click()
    await nextTick()
    expect([...root.querySelectorAll('.diagram-connection-caption')].map(item => item.textContent))
      .toEqual(['Outgoing', 'Back', '<b>Loop</b>'])
  })

  it('renders timeline display strings, labels and details in authored order', async () => {
    const { root, context } = mount({ type: 'timeline', id: 'diagram', selectable: true, events: [
      { id: 'tomorrow', at: 'Tomorrow', label: 'Review', detail: '<script>hello()</script>' },
      { id: 'earlier', at: 'Yesterday', label: 'Plan' },
    ] })
    expect([...root.querySelectorAll('.diagram-when')].map(item => item.textContent)).toEqual(['Tomorrow', 'Yesterday'])
    expect(root.querySelector('.diagram-event-detail')?.textContent).toBe('<script>hello()</script>')
    expect(root.querySelector('script, time')).toBeNull()
    button(root, 'Review').click()
    await nextTick()
    expect(context.getValue('diagram')).toBe('tomorrow')
    expect(button(root, 'Review').getAttribute('aria-pressed')).toBe('true')
  })
})

describe('GenUI diagram interactions', () => {
  it('shares local selection between preview, expanded dialog and text view, but not other fences', async () => {
    const node = { type: 'flow', ...graphExample } as const
    const { root, context, onUserAction } = mount(node)
    const other = mount(node)
    const opener = button(root, 'genui.diagram.expand')
    opener.focus()
    opener.click()
    await nextTick()
    await nextTick()
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!
    expect(dialog.getAttribute('aria-label')).toBe(graphExample.title)
    expect(document.activeElement).toBe(dialog)

    button(dialog, 'Alpha').click()
    await nextTick()
    expect(context.getValue('diagram')).toBe('a')
    expect(button(root, 'Alpha').getAttribute('aria-pressed')).toBe('true')
    expect(other.context.getValue('diagram')).toBe(null)
    expect(button(other.root, 'Alpha').getAttribute('aria-pressed')).toBe('false')

    button(dialog, 'genui.diagram.textView').click()
    await nextTick()
    expect(button(dialog, 'Alpha').getAttribute('aria-pressed')).toBe('true')
    button(dialog, 'Alpha').click()
    await nextTick()
    expect(context.getValue('diagram')).toBe(null)
    expect(button(root, 'Alpha').getAttribute('aria-pressed')).toBe('false')

    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await nextTick()
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(opener)
    expect(onUserAction).not.toHaveBeenCalled()
    expect(other.onUserAction).not.toHaveBeenCalled()
  })
})
