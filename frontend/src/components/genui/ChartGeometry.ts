import { scaleBand, scaleLinear, scalePoint } from 'd3-scale'
import { arc, area, line, pie, type PieArcDatum } from 'd3-shape'

import type { GenUiNode, GenUiSlice } from '@/lib/genui'

export type CartesianNode = GenUiNode<'bar' | 'line' | 'area' | 'scatter'>
export type RadialNode = GenUiNode<'pie' | 'donut'>
export type ChartNode = CartesianNode | RadialNode
type Coordinate = number | string

export function isRadial(node: ChartNode): node is RadialNode {
  return node.type === 'pie' || node.type === 'donut'
}

interface Tick {
  value: Coordinate
  position: number
}

interface PointMark {
  kind: 'point'
  key: string
  item: string
  label: string
  color: number
  x: Coordinate
  value: number
  px: number
  py: number
  bar?: { x: number; y: number; width: number; height: number }
}

interface SliceMark {
  kind: 'slice'
  key: string
  item: string
  label: string
  color: number
  value: number
  share: number
  path: string
}

export type ChartMark = PointMark | SliceMark

export const CHART_HEIGHT = 216
const TOP = 14
const BOTTOM = 184
export const CHART_LEFT = 66
const RIGHT = 30

function extent(values: readonly number[], baseline = false): [number, number] {
  const min = Math.min(...values, ...(baseline ? [0] : []))
  const max = Math.max(...values, ...(baseline ? [0] : []))
  if (min !== max) return [min, max]
  return min === 0 ? (baseline ? [0, 1] : [-1, 1]) : [min - Math.abs(min) * 0.1, max + Math.abs(max) * 0.1]
}

function numericAxis(values: readonly number[], start: number, end: number, count: number, baseline = false) {
  // Normalize subnormal/very small domains before D3 tick generation. The document
  // permits finite fractions far smaller than a reciprocal tick step can represent.
  const magnitude = Math.max(...values.map(Math.abs))
  const factor = magnitude > 0 && magnitude < 1e-100 ? magnitude : 1
  const domain = extent(values.map(value => value / factor), baseline)
  const scale = scaleLinear(domain, [start, end])
  const map = (value: number) => scale(value / factor)
  const generated = scale.ticks(count)
  const ticks: Tick[] = (generated.length >= 2 ? generated : domain)
    .map(value => ({ value: value * factor, position: scale(value) }))
  return { map, ticks: [...new Map(ticks.map(tick => [tick.value, tick])).values()] }
}

function sample<T>(values: readonly T[], count: number): T[] {
  if (values.length <= count) return [...values]
  return Array.from({ length: count }, (_, index) =>
    values[Math.round(index * (values.length - 1) / (count - 1))]!)
}

/** GenUI v1 charts (docs/genui.md): only validated data enters trusted geometry. */
export function cartesianGeometry(node: CartesianNode, width: number) {
  const right = width - RIGHT
  const points = node.series.flatMap(series => series.points)
  const values = points.map(point => point.x)
  const categoryCount = Math.max(2, Math.floor((right - CHART_LEFT) / 72))
  const isBar = node.type === 'bar'
  const y = numericAxis(points.map(point => point.y), BOTTOM, TOP, 4, isBar || node.type === 'area')
  const baseline = isBar || node.type === 'area' ? y.map(0) : BOTTOM
  const categories = [...new Set(values)] // Preserve the distinction between numeric and string X.
  const bands = scaleBand<Coordinate>(categories, [CHART_LEFT, right]).padding(0.16)
  const group = scaleBand(node.series.map(series => series.id), [0, bands.bandwidth()]).padding(0.12)
  const positions = scalePoint<Coordinate>(categories, [CHART_LEFT, right])

  let mapX: (value: Coordinate) => number
  let xTicks: Tick[]
  if (!isBar && values.every((value): value is number => typeof value === 'number')) {
    const numeric = numericAxis(values, CHART_LEFT, right, categoryCount)
    mapX = value => numeric.map(Number(value))
    xTicks = numeric.ticks
  } else {
    mapX = value => isBar ? bands(value)! + bands.bandwidth() / 2 : positions(value)!
    xTicks = sample(categories, categoryCount).map(value => ({ value, position: mapX(value) }))
  }

  const series = node.series.map((entry, color) => {
    const counts = new Map<Coordinate, number>()
    const occurrences = new Map<Coordinate, number>()
    if (isBar) {
      for (const point of entry.points) counts.set(point.x, (counts.get(point.x) ?? 0) + 1)
    }
    const marks = entry.points.map((point, index): PointMark => {
      const py = y.map(point.y)
      let bar: PointMark['bar']
      let px = mapX(point.x)
      if (isBar) {
        // Duplicate X coordinates in a series are valid. Give each its own bar
        // instead of painting different values directly on top of one another.
        const occurrence = occurrences.get(point.x) ?? 0
        occurrences.set(point.x, occurrence + 1)
        const slot = group.bandwidth() / counts.get(point.x)!
        const left = bands(point.x)! + group(entry.id)! + slot * occurrence
        bar = { x: left, y: Math.min(py, baseline), width: slot * 0.94, height: Math.abs(py - baseline) }
        px = left + bar.width / 2
      }
      return { kind: 'point', key: `${entry.id}:${index}`, item: entry.id, label: entry.label, color, x: point.x, value: point.y, px, py, bar }
    })
    return {
      id: entry.id,
      color,
      marks,
      linePath: node.type === 'line' || node.type === 'area'
        ? line<PointMark>().x(point => point.px).y(point => point.py)(marks) ?? '' : '',
      areaPath: node.type === 'area'
        ? area<PointMark>().x(point => point.px).y0(baseline).y1(point => point.py)(marks) ?? '' : '',
    }
  })

  return { right, top: TOP, bottom: BOTTOM, baseline, xTicks, yTicks: y.ticks, series }
}

export const RADIAL_SIZE = 208

export function radialGeometry(node: RadialNode): SliceMark[] {
  // The schema guarantees at least one positive value. Normalize by the
  // maximum so an all-subnormal but valid pie isn't lost to angle overflow.
  const max = Math.max(...node.slices.map(slice => slice.value))
  const sum = node.slices.reduce((total, slice) => total + slice.value / max, 0)
  const angles = pie<GenUiSlice>().value(slice => slice.value / max).sort(null)([...node.slices])
  const path = arc<PieArcDatum<GenUiSlice>>().innerRadius(node.type === 'donut' ? 52 : 0).outerRadius(92)
  return angles.map((slice, color) => ({
    kind: 'slice', key: slice.data.id, item: slice.data.id, label: slice.data.label, color,
    value: slice.data.value, share: slice.value / sum,
    path: slice.endAngle > slice.startAngle ? path(slice) ?? '' : '',
  }))
}
