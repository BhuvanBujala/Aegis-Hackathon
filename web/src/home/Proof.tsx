import { useEffect, useRef, useState } from 'react'
import { useHands } from '../film/hands'
import { canPlay, makeReel, type Reel } from '../film/reel'
import { focusAt } from '../film/shots'
import { PARTS } from '../film/stage'
import { ROWS } from '../film/story'
import { openTape, sizes } from '../film/tape'
import { clamp, ease, tilt, useCalm, useTicker } from '../motion'
import { CODE, lineAt } from './lines'
import { baseline, candidate, LINES } from './parts'

const IN = 125, OUT = 186, PLATE = PARTS.indexOf('floor')
type Row = (typeof ROWS)[number]

/** Ten runs, ten marks. A filled one means it happened. */
const Marks = ({ runs }: { runs: boolean[] }) => <><span className="marks" aria-hidden="true">{runs.map((on, i) => <i key={i} className={on ? 'on' : undefined} style={{ animationDelay: `${i * 70}ms` }} />)}</span><span className="tally">{runs.filter(Boolean).length} of {runs.length}</span></>

/** The reader takes the suspect lines out, and sees what the recorded runs did without them. */
export function Proof() {
  const [broken, setBroken] = useState(() => !canPlay()), still = useCalm() || broken
  const canvas = useRef<HTMLCanvasElement>(null), box = useRef<HTMLElement>(null), print = useRef<HTMLDivElement>(null), reel = useRef<Reel>(null), at = useRef(IN), clock = useRef(0)
  const [out, setOut] = useState(false)
  // The line that is pointed at. Its marker is drawn from left to right, like the one in the film.
  const [line, setLine] = useState<number | null>(null), pen = useRef({ line: 0, drawn: 0, own: 0 })
  const read = (e: React.PointerEvent) => {
    const r = print.current!.getBoundingClientRect()
    setLine(at.current < OUT - 5 ? null : lineAt(reel.current?.flat(PLATE, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height) ?? null))
  }
  // Pulled far enough, the plate comes out by itself, the same as with the button. Pulled again, it goes back.
  const hands = useHands(print, reel, () => at.current, !still, (part, pulled) => { if (part === 'floor' && pulled > 0.45) { setOut(!out); return true } })

  useEffect(() => {
    if (still || !canvas.current) return
    const made = reel.current = makeReel(canvas.current, openTape(), () => setBroken(true))
    // A first picture is drawn while the page loads. Getting the graphics chip ready takes a moment, and that shouldn't land in the middle of a scroll.
    let left = 5
    const warm = window.setInterval(() => { made?.draw({ moment: IN, focus: focusAt(IN), lean: { x: 0, y: 0 }, clock: 0 }); if (!--left) { clearInterval(warm); made?.rest() } }, 160)
    return () => { clearInterval(warm); made?.stop(); reel.current = null }
  }, [still])
  useTicker(box, (gap) => {
    openTape().load(0); openTape().load(1)
    at.current += clamp((out ? OUT : IN) - at.current, -gap * 40, gap * 40)
    clock.current += gap
    hands.step(gap, at.current)
    const p = pen.current, on = line !== null && at.current > OUT - 5
    if (on && p.line !== line) { p.line = line; p.drawn = 0 }
    p.drawn += ((on ? 1 : 0) - p.drawn) * (1 - Math.exp(-gap * 14)); p.own += ((on ? 0 : 1) - p.own) * (1 - Math.exp(-gap * 9))
    const [down, from, to] = CODE[p.line].place
    reel.current?.draw({ moment: at.current, focus: focusAt(at.current), lean: tilt, clock: clock.current, mark: ease(168, OUT, at.current) * p.own, hands, line: [down, from - 0.014, from - 0.014 + (to - from + 0.028) * (on ? p.drawn : 1), on ? 1 : p.drawn] })
  }, !still, () => reel.current?.rest())

  const rows: { name: string; note: string; of?: (r: Row) => boolean[] }[] = [
    { name: baseline, note: 'the version you trust', of: (r) => r.before },
    { name: candidate, note: 'the update', of: (r) => r.kept },
    { name: candidate, note: 'without the eight lines', of: out ? (r) => r.cut : undefined },
  ]
  return (
    <section ref={box} className="proof" id="proof">
      <div ref={print} className="proof-print" onPointerMove={read} onPointerDown={read} onPointerLeave={() => setLine(null)}><img {...sizes(still && out ? 'hold-4' : 'hold-3')} sizes="(max-width: 760px) 130vw, 75vw" alt={out ? `The hidden plate lifted out of the update, with ${LINES} etched on it` : 'Both versions taken apart. The old one is empty. The update has a plate of code, a key and a red tray inside.'} loading="lazy" />{!still && <canvas ref={canvas} aria-hidden="true" />}
        {out && !still && <>
          <p className="meaning" role="status">{line === null ? 'Point at a line to see what it does.' : <><span>Line {CODE[line].line}</span>{CODE[line].means}</>}</p>
          <ol className="sr-only">{CODE.map((l, n) => <li key={l.line}><button type="button" onFocus={() => setLine(n)} onBlur={() => setLine(null)} onClick={() => setLine(n)}>Line {l.line}: {l.means}</button></li>)}</ol>
        </>}
      </div>
      <div className="proof-text">
        <h2>See which lines did it</h2>
        <p>Aegis takes the suspect lines out and runs the update again. If the behavior stops, those lines caused it.</p>
        <div className="do"><button type="button" className="solid" onClick={() => setOut(!out)}>{out ? 'Put them back' : 'Take the eight lines out'}</button>{!still && <p>{out ? 'Or push the plate away.' : 'Or pull the plate out yourself.'}</p>}</div>
        <table>
          <thead><tr><th scope="col"><span className="sr-only">Version</span></th>{ROWS.map((r) => <th key={r.id} scope="col">{r.name}</th>)}</tr></thead>
          <tbody>{rows.map((row) => <tr key={row.note}><th scope="row">{row.name}<span>{row.note}</span></th>{ROWS.map((r) => <td key={r.id} data-what={r.name}>{row.of ? <Marks runs={row.of(r)} /> : <span className="yet">Not run yet</span>}</td>)}</tr>)}</tbody>
        </table>
        <p className="so" role="status">{out ? 'Both stopped. Those eight lines are the cause.' : ''}</p>
        {out && still && <ol className="meanings">{CODE.map((l) => <li key={l.line}><span>Line {l.line}</span>{l.means}</li>)}</ol>}
      </div>
    </section>
  )
}
