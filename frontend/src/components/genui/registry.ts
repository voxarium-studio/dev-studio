import { defineAsyncComponent, defineComponent, h, type Component, type VNodeChild } from 'vue'

import { t } from '@/i18n'
import { createGenUiDispatch, type GenUiComponent, type GenUiNode, type GenUiType } from '@/lib/genui'

import GenUiControl from './GenUiControl.vue'
import GenUiData from './GenUiData.vue'
import GenUiLayout from './GenUiLayout.vue'

const LoadingView = defineComponent({
  setup: () => () => h('p', { role: 'status' }, t('genui.loading')),
})
const UnavailableView = defineComponent({
  setup: () => () => h('p', { role: 'status' }, t('genui.unavailable')),
})

function lazy<T extends Component>(loader: () => Promise<{ default: T }>) {
  return defineAsyncComponent({ loader, loadingComponent: LoadingView, errorComponent: UnavailableView })
}

const ChartView = lazy(() => import('./GenUiChart.vue'))
const DiagramView = lazy(() => import('./GenUiDiagram.vue'))

type RenderChildren = () => VNodeChild[]
const views = createGenUiDispatch<RenderChildren, VNodeChild>()

function register<K extends GenUiType>(
  types: readonly K[],
  render: (node: GenUiNode<K>, children: RenderChildren) => VNodeChild,
) {
  for (const type of types) views.register(type, render)
}

// Trusted registrations only. The validated tag resolves an adapter, never a Vue name,
// module path, spread of JSON props/attributes, handler, or template from the model.
register(['bar', 'line', 'area', 'scatter', 'pie', 'donut'], node => h(ChartView, { node }))
register(['flow', 'architecture', 'dependency', 'sequence', 'tree', 'timeline'], node => h(DiagramView, { node }))
register(['progress', 'metric', 'table'], node => h(GenUiData, { node }))
register(['button', 'slider', 'checkbox', 'radio', 'select', 'input', 'calculator'], node => h(GenUiControl, { node }))
register(['card', 'h-stack', 'v-stack', 'grid', 'divider', 'badge', 'collapsible'],
  (node, children) => h(GenUiLayout, { node }, { default: children }))

export function resolveGenUiView(node: GenUiComponent, children: RenderChildren): VNodeChild {
  return views.dispatch(node, children)
}

export function renderGenUiNode(node: GenUiComponent): VNodeChild {
  return resolveGenUiView(node, () => ('children' in node
    ? node.children.map(child => h(GenUiNodeView, { key: child.id, node: child }))
    : [])) ?? h(UnavailableView)
}

// A keyed Vue boundary for every component ID, including nested layouts.
export const GenUiNodeView = defineComponent((props: { node: GenUiComponent }) => {
  return () => renderGenUiNode(props.node)
}, { props: ['node'], inheritAttrs: false })
