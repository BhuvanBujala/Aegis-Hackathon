import { LayoutGrid, Maximize, Minus, Plus, Waypoints } from 'lucide-react'
import { useEffect, useMemo, useReducer, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { NODE_ICON } from '../icons'
import type { Report } from '../report'
import { createLayout, neighbors, TYPE_NAME, wrap, type LayoutMode, type Placed } from './model'

interface Props {
  report: Report
  selected?: string
  onSelect: (id?: string) => void
  /** Nodes to light up. Defaults to the selected node and its neighbors. */
  lit?: Set<string>
  hidden?: Set<string>
  stopped?: Set<string>
  /** Zoom with the plain wheel. Off on pages that scroll. */
  wheelZoom?: boolean
  /** While the story plays: what to look at, and when each new thing appears, in seconds. */
  story?: { focus: string[]; delays: Map<string, number>; calm: boolean }
}
interface View { x: number; y: number; k: number }
const clamp = (k: number) => Math.min(2.5, Math.max(0.25, k))
const NONE = new Set<string>()
/** Zoomed out further than this, only the suspicious names are written. */
const QUIET = 0.58

export function Canvas({ report, selected, onSelect, lit, hidden = NONE, stopped = NONE, wheelZoom = false, story }: Props) {
  const { nodes, edges } = report.graph
  const [mode, setMode] = useState<LayoutMode>('flow')
  const [reset, tidy] = useReducer((n: number) => n + 1, 0)
  const [, redraw] = useReducer((n: number) => n + 1, 0)
  const { placed, simulation } = useMemo(() => createLayout(nodes, edges, mode, innerWidth < 900 ? 172 : 222), [nodes, edges, mode, reset])
  const at = useMemo(() => new Map(placed.map((p) => [p.id, p])), [placed])
  const box = useRef<HTMLDivElement>(null)
  const [view, setView] = useState<View>({ x: 480, y: 280, k: 0.8 })
  const touched = useRef(false)
  const drag = useRef<{ node?: Placed; x: number; y: number; moved: boolean } | null>(null)
  const [hovered, setHovered] = useState<string>()

  /** The view in which these nodes fill the screen. */
  const frame = (some: Placed[], most = 1.35): View | undefined => {
    const el = box.current
    if (!el?.clientWidth || !some.length) return
    // The zoom buttons sit along the bottom, so nothing is placed behind them
    const wide = el.clientWidth - 20
    const tall = el.clientHeight - 64
    // Names keep their size on the screen while the drawing shrinks, so the space they need depends on the zoom
    const bounds = (k: number) => {
      const grow = Math.max(1, k)
      const names = some.map((p) => {
        const n = nodes.find((x) => x.id === p.id)!
        const lines = k < QUIET && !n.suspicious ? [] : wrap(n.label)
        return { x: p.x * k, y: p.y * k, half: Math.max(29 * k, ...lines.map((t) => t.length * 4.4 * grow)), below: 29 * k + lines.length * 17 * grow }
      })
      return { l: Math.min(...names.map((n) => n.x - n.half)), r: Math.max(...names.map((n) => n.x + n.half)), t: Math.min(...names.map((n) => n.y - 29 * k)), b: Math.max(...names.map((n) => n.y + n.below)) }
    }
    let [low, k] = [0.25, most]
    for (let n = 0; n < 14; n++) {
      const middle = n ? (low + k) / 2 : k
      const { l, r, t, b } = bounds(middle)
      if (r - l <= wide && b - t <= tall) { low = middle; if (!n) break } else k = middle
    }
    k = low
    const { l, r, t, b } = bounds(k)
    return { k, x: el.clientWidth / 2 - (l + r) / 2, y: tall / 2 + 8 - (t + b) / 2 }
  }
  const fit = () => { const v = frame(placed); if (v) setView(v) }
  // The story moves the camera from one place to the next
  const now = useRef(view), going = useRef(0)
  now.current = view
  const place = story ? story.focus.join() || 'all' : undefined
  useEffect(() => {
    if (!place) return
    const to = frame(place === 'all' ? placed : placed.filter((p) => story!.focus.includes(p.id)), 1.12), from = now.current
    touched.current = place !== 'all'
    if (!to) return
    if (story!.calm) return setView(to)
    const start = performance.now(), run = (ms: number) => {
      const t = Math.min(1, Math.max(0, (ms - start) / 1050)), e = t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2, k = from.k * (to.k / from.k) ** e
      setView({ k, x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e })
      if (t < 1) going.current = requestAnimationFrame(run)
    }
    going.current = requestAnimationFrame(run)
    return () => cancelAnimationFrame(going.current)
  }, [place, placed])
  const zoom = (factor: number, cx?: number, cy?: number) => {
    touched.current = true
    const x = cx ?? (box.current?.clientWidth ?? 0) / 2
    const y = cy ?? (box.current?.clientHeight ?? 0) / 2
    setView((v) => {
      const k = clamp(v.k * factor)
      return { k, x: x - ((x - v.x) / v.k) * k, y: y - ((y - v.y) / v.k) * k }
    })
  }

  useEffect(() => {
    simulation.on('tick', redraw)
    return () => void simulation.on('tick', null).stop()
  }, [simulation])
  useEffect(() => {
    touched.current = false
    fit()
    if (typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(() => touched.current || fit())
    watch.observe(box.current!)
    return () => watch.disconnect()
  }, [placed])
  useEffect(() => {
    const el = box.current!
    const wheel = (e: WheelEvent) => {
      if (!wheelZoom && !e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      const r = el.getBoundingClientRect()
      zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX - r.left, e.clientY - r.top)
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [wheelZoom])

  const down = (e: PointerEvent, id?: string) => {
    if (e.button !== 0) return
    e.stopPropagation()
    cancelAnimationFrame(going.current)
    box.current?.setPointerCapture?.(e.pointerId)
    drag.current = { node: id ? at.get(id) : undefined, x: e.clientX, y: e.clientY, moved: false }
  }
  const move = (e: PointerEvent) => {
    const d = drag.current
    if (!d) return
    const [dx, dy] = [e.clientX - d.x, e.clientY - d.y]
    if (!d.moved && Math.hypot(dx, dy) < 4) return
    if (!d.moved && d.node) simulation.alphaTarget(0.2).restart()
    touched.current = true
    Object.assign(d, { moved: true, x: e.clientX, y: e.clientY })
    if (d.node) {
      d.node.fx = (d.node.fx ?? d.node.x) + dx / view.k
      d.node.fy = (d.node.fy ?? d.node.y) + dy / view.k
    } else setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }))
  }
  // A dropped node stays where it was put, until "Tidy up".
  const up = () => {
    const d = drag.current
    drag.current = null
    if (!d) return
    if (!d.moved) onSelect(d.node?.id)
    else if (d.node) simulation.alphaTarget(0)
  }
  const keys = (e: KeyboardEvent) => {
    const step: Record<string, [number, number]> = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] }
    if (step[e.key]) {
      e.preventDefault()
      touched.current = true
      setView((v) => ({ ...v, x: v.x + step[e.key][0], y: v.y + step[e.key][1] }))
    } else if (e.key === '+' || e.key === '=') zoom(1.2)
    else if (e.key === '-') zoom(1 / 1.2)
    else if (e.key === '0') fit()
    else if (e.key === 'Escape') onSelect(undefined)
  }

  const focus = hovered ?? selected
  const bright = lit ?? (hovered ? neighbors(edges, hovered) : selected ? neighbors(edges, selected) : undefined)
  const suspicious = new Set(nodes.filter((n) => n.suspicious).map((n) => n.id))

  // Too small for every name to fit: keep the suspicious ones and whatever is selected.
  const quiet = view.k < QUIET
  // Names never get smaller than 14.5 pixels on the screen, however far out you zoom
  const size = Math.max(14.5, 14.5 / view.k)
  return (
    <div className={story && !story.calm ? 'canvas telling' : 'canvas'} ref={box} onPointerDown={(e) => down(e)} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={keys}>
      <svg role="group" aria-label={`Link graph of ${report.subject.name}. Arrow keys move it, plus and minus zoom.`} tabIndex={0}>
        <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`} style={{ '--label': `${size}px` } as CSSProperties}>
          {edges.map((e, i) => {
            const a = at.get(e.from)
            const b = at.get(e.to)
            if (!a || !b || hidden.has(e.from) || hidden.has(e.to)) return null
            const hot = suspicious.has(e.to) && (suspicious.has(e.from) || nodes.find((n) => n.id === e.from)?.type === 'account')
            const off = stopped.has(e.to)
            const on = !bright || (bright.has(e.from) && bright.has(e.to))
            const bend = (b.x - a.x) * 0.45
            const way = `M${a.x} ${a.y} C${a.x + bend} ${a.y} ${b.x - bend} ${b.y} ${b.x} ${b.y}`, wait = story && { animationDelay: `${Math.max(story.delays.get(e.from) ?? 0, (story.delays.get(e.to) ?? 0) - 0.3).toFixed(2)}s` }
            return (
              <g key={i} style={wait} className={`link${hot ? ' hot' : ''}${off ? ' off' : ''}${on ? '' : ' dim'}`}>
                <path d={way} style={wait} pathLength={story && !hot ? 1 : undefined} />
                {story && !story.calm && <circle className="spark" r="5" style={{ ...wait, offsetPath: `path("${way}")` }} />}
                {focus && (e.from === focus || e.to === focus) && <text x={(a.x + b.x) / 2} y={(a.y + b.y) / 2 - 6}>{e.label}</text>}
              </g>
            )
          })}
          {nodes.map((n) => {
            const p = at.get(n.id)!
            if (hidden.has(n.id)) return null
            const Icon = NODE_ICON[n.type]
            const off = stopped.has(n.id)
            return (
              <g
                key={n.id} role="button" tabIndex={0} aria-pressed={n.id === selected}
                aria-label={`${TYPE_NAME[n.type]} ${n.label}${n.suspicious ? ', suspicious' : ''}${off ? ', stopped' : ''}`}
                className={`node${n.suspicious ? ' hot' : ''}${off ? ' off' : ''}${bright && !bright.has(n.id) ? ' dim' : ''}${quiet && !n.suspicious && !lit?.has(n.id) && n.id !== focus ? ' unnamed' : ''}`}
                transform={`translate(${p.x} ${p.y})`} style={story && { animationDelay: `${(story.delays.get(n.id) ?? 0).toFixed(2)}s` }}
                onPointerDown={(e) => down(e, n.id)} onPointerEnter={() => drag.current || setHovered(n.id)} onPointerLeave={() => setHovered(undefined)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(n.id) } }}
              >
                <circle className="ring" r="29" />
                <circle className="disc" r="22" />
                <Icon x={-10} y={-10} width={20} height={20} strokeWidth={1.9} aria-hidden />
                <text y={27 + size}>{wrap(n.label).map((line, i) => <tspan key={i} x={0} dy={i ? '1.05em' : 0}>{line}</tspan>)}</text>
              </g>
            )
          })}
        </g>
      </svg>
      <div className="canvas-tools" role="group" aria-label="Graph controls" onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
        <button type="button" title="Zoom in" aria-label="Zoom in" onClick={() => zoom(1.25)}><Plus /></button>
        <button type="button" title="Zoom out" aria-label="Zoom out" onClick={() => zoom(0.8)}><Minus /></button>
        <button type="button" title="Fit to screen" aria-label="Fit to screen" onClick={() => { touched.current = false; fit() }}><Maximize /></button>
        <button type="button" title={mode === 'flow' ? 'Arrange as a web' : 'Arrange in order'} aria-label={mode === 'flow' ? 'Arrange as a web' : 'Arrange in order'} onClick={() => setMode(mode === 'flow' ? 'web' : 'flow')}>{mode === 'flow' ? <Waypoints /> : <LayoutGrid />}</button>
        <button type="button" className="wide" onClick={tidy}>Tidy up</button>
      </div>
    </div>
  )
}
