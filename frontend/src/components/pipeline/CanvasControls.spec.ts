// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { createApp, nextTick, type Slots } from 'vue'

import CanvasControls from './CanvasControls.vue'

vi.mock('@/i18n', () => ({ t: (key: string) => key }))
const { flow } = vi.hoisted(() => ({
  flow: {
    zoomIn: vi.fn(),
    zoomOut: vi.fn(),
    fitView: vi.fn(),
    setInteractive: vi.fn(),
  },
}))
vi.mock('@vue-flow/core', async () => {
  const { h, ref } = await import('vue')
  return {
    Panel: { setup: (_: unknown, { slots }: { slots: Slots }) => () => h('div', slots.default?.()) },
    PanelPosition: { BottomLeft: 'bottom-left' },
    useVueFlow: () => ({
      ...flow,
      nodesDraggable: ref(true),
      nodesConnectable: ref(true),
      elementsSelectable: ref(true),
      viewport: ref({ zoom: 0.2 }),
      minZoom: ref(0.2),
      maxZoom: ref(2),
    }),
  }
})

afterEach(() => { document.body.replaceChildren(); vi.clearAllMocks() })

it('keeps delegated zoom clamping, fit and interaction lock on native named buttons', async () => {
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(CanvasControls)
  app.mount(host)
  await nextTick()

  const action = (name: string) => host.querySelector<HTMLButtonElement>(`[aria-label="pipelines.editor.${name}"]`)!
  expect(action('zoomOut').disabled).toBe(true)
  action('zoomOut').click()
  expect(flow.zoomOut).not.toHaveBeenCalled()
  action('zoomIn').click()
  action('fitView').click()
  expect(flow.zoomIn).toHaveBeenCalledOnce()
  expect(flow.fitView).toHaveBeenCalledOnce()
  expect(action('lockCanvas').getAttribute('aria-pressed')).toBe('false')
  action('lockCanvas').click()
  expect(flow.setInteractive).toHaveBeenCalledWith(false)
  app.unmount()
})
