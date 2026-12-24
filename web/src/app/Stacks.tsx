import { useRef } from 'react'
import type { Case } from '../boxes/draw'
import { useBoxes } from '../boxes/useBoxes'
import type { RunCount } from '../backend/types'

const HALF = 0.135
/** One stack for each version. Every finished run drops a case on it, and while you wait you can knock them over. */
export function Stacks({ lanes }: { lanes: RunCount[] }) {
  const canvas = useRef<HTMLCanvasElement>(null), m = useRef({ dropped: lanes.map(() => 0), wait: 0 }), want = useRef(lanes)
  want.current = lanes
  useBoxes(canvas, (w, h) => ({ unit: Math.min(h / 4.5, w / (lanes.length * 2.3)), floor: h * 0.13, layers: [0], dark: true }), (s, gap) => {
    const p = m.current, now = want.current
    p.wait -= gap
    if (!s.cases || p.wait > 0) return
    // One at a time, taking turns
    const lane = now.map((l, i) => ({ i, left: l.done - (p.dropped[i] ?? 0) })).filter((l) => l.left > 0).sort((a, b) => b.left - a.left)[0]?.i
    if (lane === undefined) return
    const n = p.dropped[lane] = (p.dropped[lane] ?? 0) + 1, half = Math.min(0.84, s.world.side / now.length - 0.1), wide = (s.world.side * 2) / now.length
    if (!s.list.length) s.cases.print(Array.from({ length: Math.max(...now.map((l) => l.total)) }, (_, i) => `Run ${i + 1}`))
    const body = s.world.add({ w: half, h: HALF, x: -s.world.side + wide * (lane + 0.5) + Math.sin(n * 2.4 + lane) * 0.035, y: s.sight.height / s.sight.unit + 0.4, vy: -4, turn: Math.sin(n * 1.7 + lane) * 0.03 })
    s.list.push({ body, label: `Run ${n}`, paint: 0, glow: 0, deep: 0.5 } satisfies Case); s.letters = 0.19
    p.wait = 0.12
  }, true)
  return <canvas ref={canvas} className="stacks" aria-hidden="true" />
}
