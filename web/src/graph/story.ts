import { isNew, tally, type NodeType, type Report } from '../report'

export interface Beat {
  title: string; detail: string; at?: string
  /** What appears now, and what to look at. Nothing to look at means the whole graph. */
  nodes: string[]; focus: string[]
  /** Which dated event this is, if it is one. */
  event?: number
}
const ORDER: NodeType[] = ['account', 'commit', 'file', 'version', 'behavior', 'host']

/** The report told in the order it happened: who changed what, what was released, and what each version then did when it ran. */
export function beats(r: Report): Beat[] {
  const { nodes, edges } = r.graph, by = new Map(nodes.map((n) => [n.id, n])), seen = new Set<string>(), list: Beat[] = []
  const before = (id: string) => { const found = new Set([id]), queue = [id]; while (queue.length) { const at = queue.pop()!; for (const e of edges) if (e.to === at && !found.has(e.from)) { found.add(e.from); queue.push(e.from) } } return [...found] }
  const after = (id: string) => edges.filter((e) => e.from === id).map((e) => e.to)
  const add = (beat: Omit<Beat, 'nodes'>, ids: string[]) => { const fresh = [...new Set(ids)].filter((id) => by.has(id) && !seen.has(id)); fresh.forEach((id) => seen.add(id)); list.push({ ...beat, nodes: fresh }) }
  const version = (label: string) => nodes.find((n) => n.type === 'version' && n.label === label)?.id
  const does = (id?: string) => (id ? after(id).filter((x) => by.get(x)?.type === 'behavior') : [])

  r.timeline.forEach((t, event) => {
    const node = nodes.find((n) => n.evidenceId === t.evidenceId && n.type !== 'account')
    if (!node) return
    const near = node.type === 'commit' ? [...before(node.id), ...after(node.id).filter((id) => by.get(id)?.type === 'file')] : before(node.id)
    add({ title: t.title, detail: t.detail, at: t.at, event, focus: near }, near)
  })
  const { baseline, candidate } = r.subject, old = version(baseline), next = version(candidate), fresh = (id: string) => { const b = by.get(id)?.behaviorId; return !!b && isNew(r, b) }
  if (old) add({ title: `Aegis runs ${baseline}`, detail: 'This is what a normal install does.', focus: [old, ...does(old)] }, [old, ...does(old)])
  if (next) {
    const same = does(next).filter((id) => !fresh(id))
    add({ title: `Aegis runs ${candidate}`, detail: does(next).some(fresh) ? 'It does the same. Then it goes on.' : 'It does the same, and nothing else.', focus: [next, ...same] }, [next, ...same])
    for (const id of does(next).filter(fresh)) {
      const { behaviorId } = by.get(id)!, { seen: n, total } = tally(r, behaviorId!, 'candidate'), way = [id, ...after(id)]
      add({ title: r.behaviors.find((b) => b.id === behaviorId)!.label, detail: `In ${n} of ${total} runs of ${candidate}, and never in ${baseline}.`, focus: [next, ...way] }, way)
    }
  }
  add({ title: r.verdict.headline, detail: '', focus: [] }, nodes.map((n) => n.id))
  return list
}

/** When each thing appears within its step, in seconds: people first, then what they did, then what came of it. */
export function delays(r: Report, story: Beat[]) {
  const type = new Map(r.graph.nodes.map((n) => [n.id, n.type]))
  return new Map(story.flatMap((b) => { const kinds = ORDER.filter((t) => b.nodes.some((id) => type.get(id) === t)); return b.nodes.map((id) => [id, kinds.indexOf(type.get(id)!) * 0.34] as const) }))
}
/** How long a step stays, in milliseconds: enough to appear and be read. */
export const stay = (b: Beat) => 1500 + (b.title.length + b.detail.length) * 26 + Math.min(4, b.nodes.length) * 160
