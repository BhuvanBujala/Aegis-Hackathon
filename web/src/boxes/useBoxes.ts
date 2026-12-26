import { useEffect, useRef, type RefObject } from 'react'
import { useTicker } from '../motion'
import { Cases, under, type Case, type Sight } from './draw'
import { World, type Body } from './world'

export interface Stage { world: World; list: Case[]; cases: Cases | null; sight: Sight; stale: boolean; letters: number }

/** A canvas full of cases that fall, and that the pointer can pick up and throw. `plan` says how big things are for a size of the canvas, `tick` runs before each picture. */
export function useBoxes(canvas: RefObject<HTMLCanvasElement | null>, plan: (width: number, height: number) => Omit<Sight, 'width' | 'height'>, tick: (stage: Stage, gap: number) => void, on: boolean, onPoint?: (body: Body | null) => void) {
  const stage = useRef<Stage>(null), point = useRef(onPoint)
  point.current = onPoint
  stage.current ??= { world: new World(), list: [], cases: null, sight: { width: 0, height: 0, unit: 100, floor: 0, layers: [0] }, stale: true, letters: 0.3 }

  useEffect(() => {
    const el = canvas.current, s = stage.current!
    if (!on || !el) return
    let over: Body | null = null, layer = 0
    const spot = (e: PointerEvent, z: number) => { const r = el.getBoundingClientRect(); return under(s.sight, e.clientX - r.left, e.clientY - r.top, z) }
    /** The nearest case under the pointer. */
    const find = (e: PointerEvent) => { for (let n = s.sight.layers.length - 1; n >= 0; n--) { const p = spot(e, s.sight.layers[n] + 0.3), b = s.world.at(p.x, p.y, n, e.pointerType === 'mouse' ? 0 : 0.1); if (b) return b } return null }
    const tell = (b: Body | null) => { if (b !== over) { over = b; el.style.cursor = b ? 'grab' : ''; point.current?.(b) } }
    const move = (e: PointerEvent) => { if (s.world.grip) { const p = spot(e, s.sight.layers[layer] + 0.3); s.world.drag(p.x, Math.max(0.1, p.y)) } else tell(find(e)) }
    const down = (e: PointerEvent) => {
      const b = find(e)
      if (!b || e.button) return
      tell(b); layer = b.layer; const p = spot(e, s.sight.layers[layer] + 0.3); s.world.grab(b, p.x, p.y); el.setPointerCapture(e.pointerId); el.style.cursor = 'grabbing'
    }
    const up = () => { if (s.world.grip) { s.world.drop(); el.style.cursor = over ? 'grab' : '' } }
    const out = () => { if (!s.world.grip) tell(null) }
    // A finger that lands on a case holds it. Anywhere else it scrolls the page.
    const hold = (e: TouchEvent) => { if (s.world.grip) e.preventDefault() }
    el.addEventListener('pointermove', move); el.addEventListener('pointerdown', down); el.addEventListener('pointerleave', out); for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(n, up)
    el.addEventListener('touchstart', hold, { passive: false }); el.addEventListener('touchmove', hold, { passive: false })
    return () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerdown', down); el.removeEventListener('pointerleave', out); for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) el.removeEventListener(n, up); el.removeEventListener('touchstart', hold); el.removeEventListener('touchmove', hold) }
  }, [canvas, on])

  useEffect(() => {
    const el = canvas.current, s = stage.current!
    if (!el) return
    const size = new ResizeObserver(() => { const w = el.clientWidth, h = el.clientHeight; if (w && h) { s.sight = { width: w, height: h, ...plan(w, h) }; s.world.side = w / s.sight.unit / 2 - 0.1; s.world.wake(); s.stale = true } })
    size.observe(el)
    const lost = (e: Event) => { e.preventDefault(); s.cases = null }, back = () => { s.stale = true }
    el.addEventListener('webglcontextlost', lost); el.addEventListener('webglcontextrestored', back)
    return () => { size.disconnect(); el.removeEventListener('webglcontextlost', lost); el.removeEventListener('webglcontextrestored', back) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvas])

  useTicker(canvas, (gap) => {
    const s = stage.current!, el = canvas.current!
    if (!s.sight.width) return
    if (!s.cases) { try { s.cases = new Cases(el) } catch { return } if (s.list.length) s.cases.print(s.list.map((c) => c.label)); s.stale = true }
    tick(s, gap)
    const busy = !s.world.calm || s.stale
    s.world.step(gap)
    if (busy && s.list.length) { s.cases.draw(s.sight, s.list, s.letters); s.stale = false }
  }, on)
  return stage
}
