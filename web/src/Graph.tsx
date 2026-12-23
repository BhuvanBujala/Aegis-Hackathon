import { useState } from 'react'
import { NODE_TYPES, type GraphNode, type Report } from './report'
import { Cite } from './Cite'

const COLUMN_NAMES = { account: 'Account', commit: 'Commit', file: 'File', version: 'Version', behavior: 'Behavior' }

/** Places nodes in one column per type. Positions are percentages of the canvas. */
export function layout(nodes: GraphNode[]) {
  const columns = NODE_TYPES.filter((t) => nodes.some((n) => n.type === t))
  const at = new Map<string, { x: number; y: number }>()
  columns.forEach((type, c) => {
    const inColumn = nodes.filter((n) => n.type === type)
    inColumn.forEach((n, i) => at.set(n.id, { x: ((c + 0.5) / columns.length) * 100, y: ((i + 0.5) / inColumn.length) * 100 }))
  })
  return { columns, at }
}

export function Graph({ report }: { report: Report }) {
  const { nodes, edges } = report.graph
  const [selectedId, select] = useState(() => (nodes.find((n) => n.suspicious) ?? nodes[0])?.id)
  const selected = nodes.find((n) => n.id === selectedId)
  if (!selected) return <p>This report has no evidence graph.</p>

  const { columns, at } = layout(nodes)
  const name = (id: string) => nodes.find((n) => n.id === id)?.label
  const touching = edges.filter((e) => e.from === selected.id || e.to === selected.id)
  const tallest = Math.max(...columns.map((t) => nodes.filter((n) => n.type === t).length))

  return (
    <div className="graph">
      <div className="graph-scroll" tabIndex={0} role="group" aria-label="Evidence graph">
        <div className="graph-columns" aria-hidden="true">
          {columns.map((t) => <span key={t}>{COLUMN_NAMES[t]}</span>)}
        </div>
        <div className="graph-canvas" style={{ height: tallest * 84 }}>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {edges.map((e, i) => {
              const a = at.get(e.from)!
              const b = at.get(e.to)!
              const mid = (a.x + b.x) / 2
              return <path key={i} className={touching.includes(e) ? 'edge lit' : 'edge'} d={`M${a.x} ${a.y} C${mid} ${a.y} ${mid} ${b.y} ${b.x} ${b.y}`} />
            })}
          </svg>
          {nodes.map((n) => (
            <button
              key={n.id}
              type="button"
              className={n.suspicious ? 'node suspicious' : 'node'}
              aria-pressed={n.id === selected.id}
              style={{ left: `${at.get(n.id)!.x}%`, top: `${at.get(n.id)!.y}%`, maxWidth: `${88 / columns.length}%` }}
              onClick={() => select(n.id)}
            >
              <span className="sr-only">{COLUMN_NAMES[n.type]} </span>
              {n.label}
            </button>
          ))}
        </div>
      </div>
      <div className="graph-detail" aria-live="polite">
        <h3>{COLUMN_NAMES[selected.type]} {selected.label}</h3>
        <p>{report.evidence.find((e) => e.id === selected.evidenceId)?.detail}</p>
        <ul>
          {touching.map((e, i) => (
            <li key={i}>
              {name(e.from)} {e.label} {name(e.to)}. <Cite report={report} id={e.evidenceId} />
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
