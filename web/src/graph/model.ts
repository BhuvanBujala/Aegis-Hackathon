import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type Simulation } from 'd3-force'
import { finishedRuns, isNew, NODE_TYPES, tally, type GraphEdge, type GraphNode, type NodeType, type Report } from '../report'

export const TYPE_NAME: Record<NodeType, string> = { account: 'Account', commit: 'Commit', file: 'File', version: 'Version', behavior: 'Behavior', host: 'Server' }
export const TYPE_PLURAL: Record<NodeType, string> = { account: 'Accounts', commit: 'Commits', file: 'Files', version: 'Versions', behavior: 'Behaviors', host: 'Servers' }

export type LayoutMode = 'flow' | 'web'
export interface Placed { id: string; x: number; y: number; vx?: number; vy?: number; fx?: number | null; fy?: number | null }

/** Settled positions, plus the simulation that keeps nodes moving while dragged. */
export function createLayout(nodes: GraphNode[], edges: GraphEdge[], mode: LayoutMode) {
  const columns = NODE_TYPES.filter((t) => nodes.some((n) => n.type === t))
  const column = (id: string) => (columns.indexOf(nodes.find((n) => n.id === id)!.type) - (columns.length - 1) / 2) * 172
  const placed: Placed[] = nodes.map((n) => {
    const peers = nodes.filter((p) => p.type === n.type)
    return { id: n.id, x: column(n.id), y: (peers.indexOf(n) - (peers.length - 1) / 2) * 105 }
  })
  const flow = mode === 'flow'
  const simulation: Simulation<Placed, undefined> = forceSimulation(placed)
    .force('link', forceLink<Placed, { source: string; target: string }>(edges.map((e) => ({ source: e.from, target: e.to }))).id((n) => n.id).distance(flow ? 172 : 115).strength(flow ? 0.05 : 0.5))
    .force('charge', forceManyBody().strength(flow ? -120 : -620))
    .force('collide', forceCollide(flow ? 50 : 56))
    .force('x', forceX<Placed>((n) => (flow ? column(n.id) : 0)).strength(flow ? 0.9 : 0.05))
    .force('y', forceY<Placed>(0).strength(flow ? 0.04 : 0.09))
    .stop()
  simulation.tick(260)
  return { placed, simulation }
}

export const neighbors = (edges: GraphEdge[], id: string) =>
  new Set([id, ...edges.flatMap((e) => (e.from === id ? [e.to] : e.to === id ? [e.from] : []))])

/** Everything that leads to a node. A suspicious node is traced through
 *  suspicious nodes only, plus the account behind them. */
export function traceBack({ nodes, edges }: Report['graph'], id: string) {
  const by = new Map(nodes.map((n) => [n.id, n]))
  const strict = by.get(id)?.suspicious
  const found = new Set([id])
  const queue = [id]
  while (queue.length) {
    const at = queue.pop()!
    for (const e of edges) {
      const from = by.get(e.from)
      if (e.to !== at || !from || found.has(from.id)) continue
      if (strict && !from.suspicious && from.type !== 'account') continue
      found.add(from.id)
      queue.push(from.id)
    }
  }
  return found
}

export const canRemoveChange = (r: Report) => r.attribution.status === 'isolated' && finishedRuns(r, 'ablated').length > 0

/** Nodes that disappear when the suspect change is taken out, read from the
 *  recorded runs without it. */
export function stoppedNodes(r: Report) {
  if (!canRemoveChange(r)) return new Set<string>()
  const stopped = new Set(
    r.graph.nodes.filter((n) => n.behaviorId && isNew(r, n.behaviorId) && tally(r, n.behaviorId, 'ablated').seen === 0).map((n) => n.id),
  )
  for (const n of r.graph.nodes) {
    const incoming = r.graph.edges.filter((e) => e.to === n.id)
    if (n.type === 'host' && incoming.length && incoming.every((e) => stopped.has(e.from))) stopped.add(n.id)
  }
  return stopped
}
