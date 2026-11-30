import { Graph, layout, type EdgeLabel, type GraphLabel, type NodeLabel, type Point } from '@dagrejs/dagre'

import type { GenUiGraphEdge, GenUiGraphNode, GenUiNode } from '@/lib/genui'

export type DiagramNode = GenUiNode<'flow' | 'architecture' | 'sequence' | 'tree' | 'dependency' | 'timeline'>
type GraphNode = Exclude<DiagramNode, { type: 'timeline' }>

export interface DiagramRelations {
  readonly items: readonly GenUiGraphNode[]
  readonly connections: readonly GenUiGraphEdge[]
}

export interface DiagramBox extends GenUiGraphNode, Point {
  width: number
  height: number
}

interface DiagramConnector {
  id: string
  line: string
  arrow: string
  caption?: DiagramBox
}

export interface DiagramGeometry {
  width: number
  height: number
  boxes: DiagramBox[]
  connectors: DiagramConnector[]
  lifelines?: { fromY: number; toY: number }
}

const MARGIN = 20
// Labels remain full in the text alternative. These bounds keep the visual compact even
// when authored labels are long, without needing DOM or font measurements before layout.
const BOX_HEIGHT = 68
const CAPTION_HEIGHT = 55
const CAPTION_WIDTH = 180

export function diagramRelations(node: GraphNode): DiagramRelations {
  if (node.type === 'sequence') return { items: node.participants, connections: node.messages }
  if (node.type === 'tree') {
    return {
      items: node.nodes,
      connections: node.nodes.flatMap(item => item.parent
        ? [{ id: item.id, from: item.parent, to: item.id }] : []),
    }
  }
  return { items: node.nodes, connections: node.edges }
}

function boxWidth(label: string): number {
  const longest = Math.max(...label.split(/\r\n?|\n/).map(line => Array.from(line).length))
  return Math.min(210, Math.max(112, longest * 9 + 40))
}

function pointList(points: readonly Point[]): string {
  return points.map(({ x, y }) => `${x},${y}`).join(' ')
}

// Draw arrowheads as polygons rather than URL-referenced SVG markers. This keeps each
// fence/document/expanded copy independent, with no author-controlled DOM IDs or URLs.
function connector(id: string, points: readonly Point[], caption?: DiagramBox): DiagramConnector {
  const tip = points.at(-1)!
  let arrow = ''
  for (let index = points.length - 2; index >= 0; index--) {
    const prior = points[index]!
    const length = Math.hypot(tip.x - prior.x, tip.y - prior.y)
    if (length < 0.001) continue
    const ux = (tip.x - prior.x) / length
    const uy = (tip.y - prior.y) / length
    const base = { x: tip.x - ux * 9, y: tip.y - uy * 9 }
    arrow = pointList([tip,
      { x: base.x + uy * 4, y: base.y - ux * 4 },
      { x: base.x - uy * 4, y: base.y + ux * 4 },
    ])
    break
  }
  return { id, line: pointList(points), arrow, caption }
}

function finitePoint(point: { x?: number; y?: number }): point is Point {
  return Number.isFinite(point.x) && Number.isFinite(point.y)
}

/** Draw only trusted geometry. The caller can still show the entire text alternative if
 * Dagre fails; bad layout should not take down the enclosing Markdown response. */
export function graphGeometry(
  relations: DiagramRelations,
  kind: Exclude<GraphNode['type'], 'sequence'>,
): DiagramGeometry | undefined {
  try {
    const graph = new Graph<GraphLabel, NodeLabel, EdgeLabel>({ multigraph: true })
    graph.setGraph({
      rankdir: kind === 'flow' || kind === 'tree' ? 'TB' : 'LR',
      marginx: MARGIN,
      marginy: MARGIN,
      nodesep: 24,
      edgesep: 16,
      ranksep: 60,
    })
    // Dagre owns its node/edge namespace. Never hand authored keys off to its internals.
    const internalIds = new Map(relations.items.map((item, index) => [item.id, `v${index}`]))
    const edges = relations.connections.map((edge, index) => ({
      v: internalIds.get(edge.from)!, w: internalIds.get(edge.to)!, name: `e${index}`,
    }))
    for (const item of relations.items) {
      graph.setNode(internalIds.get(item.id)!, { width: boxWidth(item.label), height: BOX_HEIGHT })
    }
    relations.connections.forEach((edge, index) => {
      graph.setEdge(edges[index]!, edge.label === undefined ? {} : {
        width: CAPTION_WIDTH, height: CAPTION_HEIGHT, labeloffset: 10,
      })
    })
    // Skip optional crossing-optimization passes for larger untrusted inputs. Rank,
    // direction, routes and captions still come from Dagre either way.
    layout(graph, { disableOptimalOrderHeuristic: edges.length > 96 })

    const boxes: DiagramBox[] = []
    const routes: Array<{ id: string; points: Point[]; caption?: DiagramBox }> = []
    let left = Infinity
    let top = Infinity
    let right = -Infinity
    let bottom = -Infinity
    const include = ({ x, y }: Point, width = 0, height = 0) => {
      left = Math.min(left, x - width / 2)
      right = Math.max(right, x + width / 2)
      top = Math.min(top, y - height / 2)
      bottom = Math.max(bottom, y + height / 2)
    }
    for (const item of relations.items) {
      const position = graph.node(internalIds.get(item.id)!)
      if (!position || !finitePoint(position)) return
      include(position, position.width, position.height)
      boxes.push({ ...item, x: position.x, y: position.y, width: position.width, height: position.height })
    }
    for (const [index, edge] of relations.connections.entries()) {
      const position = graph.edge(edges[index]!)
      if (!position?.points || position.points.length < 2 || !position.points.every(finitePoint)) return
      let caption: DiagramBox | undefined
      if (edge.label !== undefined) {
        if (!finitePoint(position)) return
        caption = { id: edge.id, label: edge.label, x: position.x, y: position.y,
          width: CAPTION_WIDTH, height: CAPTION_HEIGHT }
        include(caption, caption.width, caption.height)
      }
      for (const point of position.points) include(point)
      routes.push({ id: edge.id, points: position.points, caption })
    }
    // Dagre's nominal size is based on nodes and labels; self-loop/parallel routes
    // can protrude past it. Enclose the real drawing, then leave room for arrowheads.
    const width = Math.ceil(right - left + MARGIN * 2)
    const height = Math.ceil(bottom - top + MARGIN * 2)
    if (!Number.isFinite(width + height) || width <= 0 || height <= 0) return
    const move = <T extends Point,>(point: T): T => ({ ...point, x: point.x - left + MARGIN, y: point.y - top + MARGIN })
    return {
      width, height, boxes: boxes.map(move),
      connectors: routes.map(({ id, points, caption }) => connector(id, points.map(move), caption && move(caption))),
    }
  } catch {
    return undefined
  }
}

export function sequenceGeometry(relations: DiagramRelations): DiagramGeometry {
  const laneWidth = CAPTION_WIDTH + 48
  const boxes = relations.items.map((item, index) => ({
    ...item, x: MARGIN + laneWidth * (index + 0.5), y: MARGIN + BOX_HEIGHT / 2,
    width: boxWidth(item.label), height: BOX_HEIGHT,
  }))
  const laneById = new Map(boxes.map(box => [box.id, box.x]))
  const width = MARGIN * 2 + laneWidth * boxes.length
  const fromY = MARGIN + BOX_HEIGHT
  let y = fromY + 14
  const connectors = relations.connections.map(message => {
    const from = laneById.get(message.from)!
    const to = laneById.get(message.to)!
    const isLoop = from === to
    const direction = from + laneWidth <= width ? 1 : -1
    const labelY = y + CAPTION_HEIGHT / 2
    if (message.label !== undefined) y += CAPTION_HEIGHT
    const caption = message.label === undefined ? undefined : {
      id: message.id, label: message.label, x: isLoop ? from + direction * 14 : (from + to) / 2,
      y: labelY, width: CAPTION_WIDTH, height: CAPTION_HEIGHT,
    }
    const points = isLoop
      ? [{ x: from, y }, { x: from + direction * 56, y },
        { x: from + direction * 56, y: y + 20 }, { x: from, y: y + 20 }]
      : [{ x: from, y }, { x: to, y }]
    y += isLoop ? 42 : 24
    return connector(message.id, points, caption)
  })
  return { width, height: y + MARGIN, boxes, connectors, lifelines: { fromY, toY: y } }
}
