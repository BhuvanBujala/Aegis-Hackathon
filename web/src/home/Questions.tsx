import { useEffect, useRef, useState } from 'react'
import { canPlay } from '../film/reel'
import { picture, Tape } from '../film/tape'
import { clamp, ease, useCalm, useTicker } from '../motion'
import { MOST, Turntable, type Pose } from './turn'

/** Each question has its own object, in the same order as in `asks` in tools/film/play.py. */
export const QUESTIONS = [
  { ask: 'Can Aegis promise an update is safe?', text: 'No. Finding nothing only covers these runs. Code can wait, or notice it’s being tested.' },
  { ask: 'I already use a vulnerability scanner. Is this different?', text: 'Yes. A scanner tells you what others have already reported. Aegis runs the update and shows you what it does. Keep both.' },
  { ask: 'Does an AI decide?', text: 'Never. Fixed rules decide from the recorded runs. AI can suggest an explanation. It’s labeled, and it can’t change the answer.' },
  { ask: 'Do my real passwords or keys go in?', text: 'No. The design runs each version in a sealed container, with fake keys and a simulated network.' },
  { ask: 'Is any of this data real?', text: 'Not yet. Aegis is a hackathon prototype. Every investigation here is a labeled sample until its testing engine, Sleeper, is connected.' },
]
let tape: Tape | undefined

export function Questions() {
  const calm = useCalm(), [open, setOpen] = useState(0), [near, setNear] = useState(false), [alive, setAlive] = useState(false), [gone, setGone] = useState(() => !canPlay())
  const box = useRef<HTMLElement>(null), canvas = useRef<HTMLCanvasElement>(null), moving = !calm && !gone
  const m = useRef({ table: null as Turntable | null, set: 0, angle: -14, speed: 0, was: null as Pose | null, mix: 1, hand: 0, rest: 9, clock: 0, drawn: '' })

  useEffect(() => {
    if (!moving) return
    const watch = new IntersectionObserver(([e]) => { if (e.isIntersecting) setNear(true) }, { rootMargin: '100% 0px' })
    watch.observe(box.current!)
    return () => watch.disconnect()
  }, [moving])
  useEffect(() => {
    if (!moving || !near) return
    tape ??= new Tape('asks'); void tape.load(0).then(() => tape!.load(1))
    const s = m.current, el = canvas.current!, lost = () => { setGone(true); setAlive(false) }
    try { s.table = new Turntable(el, tape, lost) } catch { return lost() }
    el.addEventListener('webglcontextlost', lost)
    return () => { el.removeEventListener('webglcontextlost', lost); s.table?.spool.free(); s.table = null }
  }, [moving, near])

  const choose = (n: number) => {
    const s = m.current
    if (n === open) return
    // The table swings round: the old thing leaves on one side, the new one arrives from the other
    const way = n > open ? 1 : -1; s.was = { set: s.set, angle: s.angle }; s.set = n; s.angle = -MOST * way; s.speed = 40 * way; s.mix = 0; setOpen(n)
  }
  const point = (e: React.PointerEvent) => { const r = box.current!.getBoundingClientRect(), s = m.current; s.hand = clamp((e.clientX - r.left) / r.width) * 2 - 1; s.rest = 0 }

  useTicker(canvas, (gap) => {
    const s = m.current, el = canvas.current
    if (!s.table || !el) return
    s.rest += gap; s.clock += gap
    // Without a hand near it, it sways a little by itself, so it's clear that it can turn
    const to = s.rest > 2.5 ? Math.sin(s.clock * 0.7) * 11 : s.hand * (MOST - 2)
    for (let left = gap; left > 0; left -= 1 / 120) { const h = Math.min(left, 1 / 120); s.speed += ((to - s.angle) * 46 - s.speed * 12.5) * h; s.angle = clamp(s.angle + s.speed * h, -MOST, MOST) }
    if (s.was) { s.mix = Math.min(1, s.mix + gap / 0.5); s.was.angle = clamp(s.was.angle + Math.sign(-s.angle || 1) * gap * 70 * ease(0, 0.4, s.mix), -MOST, MOST); if (s.mix >= 1) s.was = null }
    const now = `${s.set} ${s.angle.toFixed(2)} ${s.mix.toFixed(3)} ${el.clientWidth} ${el.clientHeight}`
    if (now === s.drawn && !s.table.spool.stale) return
    s.table.spool.stale = false
    if (s.table.draw({ set: s.set, angle: s.angle }, s.was, ease(0.12, 0.7, s.mix), s.speed)) { s.drawn = now; if (!alive) setAlive(true) }
  }, moving && near)

  return (
    <section className="questions" id="questions" ref={box} onPointerMove={moving ? point : undefined}>
      <div>
        <h2>Questions</h2>
        {QUESTIONS.map((q, n) => <details key={q.ask} name="question" open={n === open} onToggle={(e) => { if (e.currentTarget.open) choose(n) }}><summary>{q.ask}</summary><p>{q.text}</p></details>)}
      </div>
      <div className="turning" aria-hidden="true">
        <img src={picture(`ask-${open + 1}`)} alt="" loading="lazy" />
        {moving && <canvas ref={canvas} className={alive ? 'on' : undefined} />}
      </div>
    </section>
  )
}
