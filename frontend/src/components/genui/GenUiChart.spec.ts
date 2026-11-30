// @vitest-environment jsdom
import { createApp, h, nextTick, type App } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { validateGenUi } from '@/lib/genui'

import { cartesianGeometry, isRadial, radialGeometry, type ChartNode } from './ChartGeometry'
import { createGenUiContext, provideGenUi } from './context'
import GenUiChart from './GenUiChart.vue'

const mounts: { app: App; host: HTMLElement }[] = []
afterEach(() => {
  for (const { app, host } of mounts.splice(0)) {
    app.unmount()
    host.remove()
  }
})

function mount(node: ChartNode) {
  const result = validateGenUi(JSON.stringify({ version: 1, root: node }))
  if (!result.ok) throw new Error(`Invalid chart fixture: ${result.reason}`)
  const action = vi.fn()
  const context = createGenUiContext(() => result.value, action)
  const app = createApp({
    setup() {
      provideGenUi(context)
      return () => h(GenUiChart, { node: result.value.root as ChartNode })
    },
  })
  const host = document.createElement('div')
  document.body.append(host)
  app.mount(host)
  mounts.push({ app, host })
  return { host, context, action }
}

const payload = '<image href="https://example.invalid/chart" onerror="alert(1)">{{ 7 * 7 }}'
const series = [
  { id: 'one', label: payload, points: [{ x: 1, y: -20 }, { x: 3, y: 60 }] },
  { id: 'two', label: 'Second series', points: [{ x: 1, y: 40 }, { x: 3, y: 0 }] },
]

const slices = [
  { id: 'one', label: payload, value: 6 },
  { id: 'two', label: 'Second slice', value: 2 },
  { id: 'zero', label: 'Zero slice', value: 0 },
]

describe('GenUI charts', () => {
  it.each(['bar', 'line', 'area', 'scatter', 'pie', 'donut'] as const)('renders %s data as literal text and trusted geometry', type => {
    const node = type === 'pie' || type === 'donut'
      ? { type, id: 'chart', title: payload, slices }
      : { type, id: 'chart', title: payload, series }
    const { host, action } = mount(node)
    expect(host.querySelector('figcaption')?.textContent).toBe(payload)
    expect(host.querySelector('img, image, script, [onerror], [href], [src]')).toBeNull()
    expect(host.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
    expect(host.querySelector('summary')).not.toBeNull()
    expect(host.querySelectorAll('tbody tr')).toHaveLength(isRadial(node) ? 3 : 4)
    expect(host.querySelector('tbody th')?.textContent).toBe(payload)
    expect(host.querySelectorAll('svg g.genui-chart__mark, svg path.genui-chart__slice')).toHaveLength(isRadial(node) ? 2 : 4)
    expect(host.querySelector('svg')!.outerHTML).not.toMatch(/NaN|Infinity/)
    expect(action).not.toHaveBeenCalled()
  })

  it('inspects points by keyboard and filters the plot through native legend buttons, not the data table', async () => {
    const { host, action } = mount({ type: 'line', id: 'chart', series })
    const plot = host.querySelector<HTMLElement>('[role=group]')!
    const tooltip = host.querySelector('.genui-chart__readout')!
    plot.focus()
    await nextTick()
    expect(tooltip.textContent).toContain('-20')
    const event = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })
    plot.dispatchEvent(event)
    await nextTick()
    expect(event.defaultPrevented).toBe(true)
    expect(tooltip.textContent).toContain('60')
    plot.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await nextTick()
    expect(tooltip.textContent).toBe('')

    const legend = host.querySelector<HTMLButtonElement>('.genui-chart__legend button')!
    legend.focus()
    legend.click()
    await nextTick()
    expect(legend.getAttribute('aria-pressed')).toBe('false')
    expect(legend.type).toBe('button')
    expect(host.querySelectorAll('svg g.genui-chart__mark')).toHaveLength(2)
    expect(host.querySelectorAll('tbody tr')).toHaveLength(4)
    expect(action).not.toHaveBeenCalled()
  })

  it('selects slices by keyboard or button and does not leak selection between charts', async () => {
    const node = { type: 'donut', id: 'chart', selectable: true, slices } as const
    const first = mount(node)
    const other = mount(node)
    const plot = first.host.querySelector<HTMLElement>('[role=group]')!
    plot.focus()
    plot.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    // A pointer parked over a different arc must not change the keyboard target.
    plot.querySelector('path.genui-chart__slice')!.dispatchEvent(new Event('pointerenter'))
    plot.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await nextTick()
    const buttons = first.host.querySelectorAll<HTMLButtonElement>('.genui-chart__legend button')
    expect(first.context.getValue('chart')).toBe('two')
    expect(other.context.getValue('chart')).toBeNull()
    expect(buttons[1]?.getAttribute('aria-pressed')).toBe('true')

    buttons[2]!.click() // Zero has no visible arc, but remains operable in the legend.
    await nextTick()
    expect(first.context.getValue('chart')).toBe('zero')
    buttons[2]!.click()
    expect(first.context.getValue('chart')).toBeNull()
    expect(first.action).not.toHaveBeenCalled()
    expect(other.action).not.toHaveBeenCalled()
  })

  it('keeps radial inspection read-only when selection is not enabled', async () => {
    const { host, context, action } = mount({ type: 'pie', id: 'chart', slices })
    const legend = host.querySelector<HTMLButtonElement>('.genui-chart__legend button')!
    legend.click()
    await nextTick()
    expect(legend.getAttribute('aria-pressed')).toBe('true')
    expect(host.querySelector('.genui-chart__readout')?.textContent).toContain(payload)
    expect(context.getValue('chart')).toBeUndefined()
    expect(action).not.toHaveBeenCalled()
  })
})

describe('GenUI chart geometry', () => {
  it('draws grouped bars from zero and keeps repeated or mixed-type coordinates separate', () => {
    const geometry = cartesianGeometry({
      type: 'bar', id: 'chart', series: [
        { id: 'one', label: 'One', points: [{ x: 1, y: -4 }, { x: 1, y: 4 }, { x: '1', y: 2 }] },
        { id: 'two', label: 'Two', points: [{ x: 1, y: 2 }] },
      ],
    }, 400)
    const [negative, positive, string] = geometry.series[0]!.marks
    expect(negative?.bar?.y).toBe(geometry.baseline)
    expect((positive?.bar?.y ?? 0) + (positive?.bar?.height ?? 0)).toBeCloseTo(geometry.baseline)
    expect(negative?.px).toBeLessThan(positive!.px)
    expect(positive?.px).toBeLessThan(geometry.series[1]!.marks[0]!.px)
    expect(geometry.series[1]!.marks[0]!.px).toBeLessThan(string!.px)
    expect(geometry.xTicks.map(tick => tick.value)).toEqual([1, '1'])
  })

  it('uses numeric spacing and finite geometry for subnormal axes and slice values', () => {
    const unit = Number.MIN_VALUE
    const geometry = cartesianGeometry({
      type: 'scatter', id: 'chart', series: [
        { id: 'only', label: 'Only', points: [
          { x: unit, y: -unit }, { x: unit * 2, y: 0 }, { x: unit * 5, y: unit },
        ] },
      ],
    }, 400)
    const [a, b, c] = geometry.series[0]!.marks
    expect(c!.px - b!.px).toBeCloseTo(3 * (b!.px - a!.px))
    expect([...geometry.xTicks, ...geometry.yTicks].every(tick => Number.isFinite(tick.position))).toBe(true)

    const marks = radialGeometry({
      type: 'donut', id: 'chart', slices: [
        { id: 'one', label: 'One', value: unit },
        { id: 'two', label: 'Two', value: unit * 2 },
      ],
    })
    expect(marks[0]?.share).toBeCloseTo(1 / 3)
    expect(marks.every(mark => mark.path.length > 0 && !/NaN|Infinity/.test(mark.path))).toBe(true)
  })
})
