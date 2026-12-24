import { useEffect, useRef, useState } from 'react'
import type { Case } from '../boxes/draw'
import { useBoxes } from '../boxes/useBoxes'
import type { Body } from '../boxes/world'
import { useCalm } from '../motion'
import { chain, DATE, PACKAGES, why } from './express'

const COUNT = PACKAGES.length, FIRST = 0.15, REST = 1.5, EVERY = 0.055
/** One real install. The package you asked for lands first, then everything it needs falls on top of it. They can all be picked up and thrown. */
export function Pile() {
  const calm = useCalm(), box = useRef<HTMLElement>(null), canvas = useRef<HTMLCanvasElement>(null)
  const [down, setDown] = useState(0), [over, setOver] = useState<number | null>(null)
  const m = useRef({ clock: 0, next: 0, bodies: [] as Body[], way: new Set<number>() })
  const stage = useBoxes(canvas, (w, h) => ({ unit: w < 760 ? 62 : Math.min(118, Math.max(84, w / 14.5)), floor: h * 0.13, layers: w < 760 ? [-0.75, 0, 0.75] : [-0.42, 0.42] }), (s, gap) => {
    const p = m.current, r = canvas.current!.getBoundingClientRect(), seen = Math.min(innerHeight, r.bottom) - Math.max(0, r.top)
    if (p.clock > 0 || seen > Math.min(innerHeight, r.height) * 0.55) p.clock += gap
    if (s.cases && !s.list.length && p.clock > 0) {
      const size = s.cases.print(PACKAGES.map((x) => x[0])), layers = s.sight.layers.length
      s.list = PACKAGES.map(([label], n): Case => ({ label, paint: n ? 0 : 1, glow: 0, deep: n ? 0.36 : 0.44, body: { x: 0, y: 99, turn: 0, vx: 0, vy: 0, spin: 0, mx: 0, my: 0, mturn: 0, layer: n ? n % layers : layers - 1, w: Math.max(0.5, (size(label) * (n ? 0.3 : 0.52) + 0.32) / 2), h: n ? 0.31 : 0.52 } }))
      p.bodies = s.list.map((c) => c.body)
    }
    // Falling in: later ones start a little to the side, so they make a heap and not a tower. With motion off this has happened before anyone looks.
    while (p.next < s.list.length && (calm || p.clock > (p.next ? REST + p.next * EVERY : FIRST))) {
      const n = p.next++, top = s.sight.height / s.sight.unit + 1, wide = Math.min(s.world.side * 0.62, 4.6)
      s.world.add(Object.assign(p.bodies[n], { x: n ? Math.sin(n * 2.399) * wide * Math.sqrt((n % 9) / 9 + 0.05) : 0, y: top + (n % 3) * 0.5, turn: n ? Math.sin(n * 1.7) * 0.5 : 0.09, vx: 0, vy: n ? -5 : -4, spin: Math.sin(n * 3.1) * 2, mx: 0, my: 0, mturn: 0 }))
      // `add` makes its own copy, so the picture follows that one
      s.list[n].body = p.bodies[n] = s.world.bodies.at(-1)!
      if (calm) s.world.skip(p.next < 2 ? 0.8 : p.next < s.list.length ? EVERY : 5)
      setDown(p.next)
    }
    s.list.forEach((c, n) => { const to = p.way.has(n) ? 1 : 0; if (Math.abs(c.glow - to) > 0.01) { c.glow += (to - c.glow) * (1 - Math.exp(-gap * 14)); s.stale = true } else c.glow = to })
  }, true, (b) => setOver(b ? m.current.bodies.indexOf(b) : null))
  useEffect(() => { m.current.way = new Set(over === null || over < 0 ? [] : chain(over)); stage.current!.stale = true }, [over, stage])
  const again = () => { const s = stage.current!; s.world.clear(); s.list = []; Object.assign(m.current, { clock: 0.01, next: 0, bodies: [] }); setDown(0); setOver(null) }

  return (
    <section ref={box} className="pile" id="pile">
      <div className="pile-text">
        <h2>One install is rarely one package</h2>
        <p>You ask for express. Your computer gets {COUNT} packages, and any of them can change in the next update.</p>
        <p className="pile-say" role="status">{over !== null && over >= 0 ? why(over) : down >= COUNT ? 'Pick one to see who asked for it, or throw it.' : `${down} of ${COUNT}`}</p>
        <button type="button" className="again" onClick={again} disabled={down < COUNT}>Install it again</button>
      </div>
      <canvas ref={canvas} aria-hidden="true" />
      <details className="pile-list"><summary>All {COUNT} by name</summary><ol>{PACKAGES.map(([name, version], n) => <li key={name}><strong>{name} {version}</strong>{why(n)}</li>)}</ol><p>From the npm registry, {DATE}. Being on this list says nothing bad about a package.</p></details>
    </section>
  )
}
