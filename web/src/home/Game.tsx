import { useEffect, useRef, useState } from 'react'
import { SAMPLES } from '../backend/samples'
import { clip, sizes } from '../film/tape'
import { clamp, useCalm, useTicker } from '../motion'
import type { Verdict } from '../report'
import { Bench, fit, front, WIDE, type Slide } from './bench'
import { HIGH as TALL, Label, WIDE as LONG } from './Label'

export const ANSWERS: { verdict: Verdict; means: string }[] = [
  { verdict: 'BLOCK', means: 'It does something harmful. Don’t install it.' },
  { verdict: 'REVIEW', means: 'It does something new. Have a person look first.' },
  { verdict: 'INCONCLUSIVE', means: 'The runs disagree, and Aegis won’t guess.' },
  { verdict: 'PASS', means: 'Nothing new was seen. That isn’t a promise it’s safe.' },
]
/** What is known before the case is opened, and what the runs found. `clip` is the case that opens: see `gate` in tools/film/play.py. */
export const ROUNDS = [
  { id: 'tablefmt', clip: 4, change: 'Rewrite column alignment', by: 'contributor-d', file: 'align.py', size: '640 lines', found: 'It did nothing that 2.1.0 didn’t do.', took: 'You installed it.', held: 'You held off, and that’s fine too.' },
  { id: 'colorkit', clip: 1, change: 'Add install metrics', by: 'contributor-b', file: 'setup.py', size: '8 lines', found: 'It read the file with your cloud keys and contacted an outside server.', took: 'You installed it. On a real computer, those keys would be stolen.', held: 'Good that you held off.' },
  { id: 'csvtools', clip: 2, change: 'Add native parser', by: 'maintainer-c', file: 'setup.py', size: '4 lines', found: 'It starts a C compiler, which 3.0.1 never did. That’s often harmless.', took: 'You installed it before anyone looked.', held: 'You held off, so someone can look first.' },
  { id: 'netping', clip: 3, change: 'Update build settings', by: 'maintainer-e', file: 'pyproject.toml', size: '', found: 'It looked up a server in 3 of 10 runs, and the cause isn’t clear.', took: 'You installed it, still not knowing.', held: 'You held off until it’s clear.' },
].map((r) => ({ ...r, report: SAMPLES.find((s) => s.id === r.id)!.report! }))
const FAR = 0.075, OUT = 0.75, AT = front(LONG, TALL), say = (v: Verdict) => v[0] + v.slice(1).toLowerCase()

/** Four sealed updates. Slide each one left to install it or right to hold off, and it opens on what it really did. */
export function Game() {
  const calm = useCalm(), box = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), sheet = useRef<HTMLDivElement>(null), leaving = useRef<HTMLDivElement>(null)
  const films = useRef<(HTMLVideoElement | null)[]>([])
  const [n, setN] = useState(0), [picks, setPicks] = useState<boolean[]>([]), [shown, setShown] = useState(false), [near, setNear] = useState(false), [last, setLast] = useState<number | null>(null)
  const m = useRef({ x: 0, speed: 0, to: 0, held: null as null | { from: number; at: number }, opening: false, gone: null as null | { film: number; x: number }, shut: null as HTMLImageElement | null, bench: null as Bench | null, stale: true, nudge: -1, wide: 1 })
  const round = ROUNDS[Math.min(n, ROUNDS.length - 1)], picked = picks.length > n, over = n >= ROUNDS.length, { subject, verdict } = round.report

  useEffect(() => {
    const watch = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setNear(true); watch.disconnect() } }, { rootMargin: '90% 0px' })
    watch.observe(box.current!)
    const size = new ResizeObserver(([e]) => { const { width, height } = e.contentRect, s = fit(width, height); m.current.wide = s * WIDE; m.current.stale = true; box.current!.style.setProperty('--wide', String(s * WIDE)) })
    size.observe(box.current!)
    return () => { watch.disconnect(); size.disconnect() }
  }, [])
  useEffect(() => {
    if (!near) return
    let on = true
    const get = async (name: string) => { const i = new Image(); i.src = sizes(name).src; await i.decode(); return i }
    Promise.all([get('bench'), get('gate')]).then(([table, shut]) => { if (!on || !canvas.current) return; try { m.current.bench = new Bench(canvas.current, table) } catch { return } m.current.shut = shut; m.current.stale = true }).catch(() => {})
    return () => { on = false }
  }, [near])

  const pick = (install: boolean) => {
    const s = m.current
    if (picked || over) return
    setPicks([...picks, install])
    s.held = null; s.opening = true
    if (calm) { s.x = 0; s.to = 0 } else { s.speed += (install ? -1 : 1) * 0.55 }
    const film = films.current[round.clip]
    const open = () => { if (film) { film.currentTime = calm ? Math.max(0, film.duration - 0.05) : 0; if (!calm) film.play().catch(() => {}) } m.current.stale = true; setTimeout(() => setShown(true), calm ? 0 : 420) }
    setTimeout(open, calm ? 0 : 420)
  }
  const next = () => {
    // The last case stays on the table while you see how you did
    if (n + 1 < ROUNDS.length) swap()
    setShown(false); setN(n + 1)
  }
  /** The case on the table makes way for a new one. */
  const swap = () => { const s = m.current; s.gone = calm ? null : { film: round.clip, x: s.x }; setLast(calm ? null : Math.min(n, ROUNDS.length - 1)); Object.assign(s, { x: calm ? 0 : -OUT, speed: 0, opening: false, stale: true }) }
  const again = () => { swap(); ROUNDS.forEach((r) => { const f = films.current[r.clip]; if (f && r !== round) f.currentTime = 0 }); setPicks([]); setN(0) }

  const down = (e: React.PointerEvent) => {
    if (picked || over || e.button || (e.target as Element).closest('button')) return
    const r = box.current!.getBoundingClientRect(), s = m.current, at = (e.clientX - r.left - r.width / 2) / s.wide
    if (Math.abs(at - s.x) > 0.16 || (e.clientY - r.top) / r.height < 0.25) return
    s.held = { from: e.clientX, at: s.x }; e.currentTarget.setPointerCapture(e.pointerId)
  }
  const move = (e: React.PointerEvent) => { const s = m.current; if (!s.held) return; const by = (e.clientX - s.held.from) / s.wide; s.to = clamp(s.held.at + by, -0.2, 0.2) }
  const up = () => { const s = m.current; if (!s.held) return; const { to } = s; s.held = null; s.to = 0; if (Math.abs(to) > FAR) pick(to < 0) }

  useTicker(box, (gap) => {
    const s = m.current, el = box.current!, film = films.current[round.clip]
    if (!s.bench || !s.shut) return
    const r = el.getBoundingClientRect()
    // Once, when it is first seen, the case shifts a little to show that it can be slid
    if (!calm && s.nudge < 0 && n === 0 && r.top < innerHeight * 0.35) s.nudge = 0
    if (s.nudge >= 0 && s.nudge < 1.6) { s.nudge += gap; if (!s.held && !picked) s.to = Math.sin((s.nudge / 1.6) * Math.PI * 2) * 0.018 * (1 - s.nudge / 1.6); if (s.nudge >= 1.6) s.to = 0 }
    for (let left = gap; left > 0; left -= 1 / 120) { const h = Math.min(left, 1 / 120), stiff = s.held ? 900 : 120; s.speed += ((s.to - s.x) * stiff - s.speed * (s.held ? 56 : 21)) * h; s.x += s.speed * h }
    if (s.gone) { s.gone.x += gap * (0.35 + s.gone.x * 3.4); if (s.gone.x > OUT) { const f = films.current[s.gone.film]; if (f) f.currentTime = 0; s.gone = null; setLast(null); s.stale = true } }
    const playing = s.opening && !!film && film.readyState > 1, moving = Math.abs(s.x - s.to) > 1e-4 || Math.abs(s.speed) > 1e-3 || !!s.gone || (playing && !film.paused && !film.ended)
    if (!moving && !s.stale) return
    s.stale = moving || (s.opening && !playing)
    const slides: Slide[] = []
    if (s.gone) { const f = films.current[s.gone.film]; slides.push({ picture: f && f.readyState > 1 ? f : s.shut, x: s.gone.x }) }
    slides.push({ picture: playing ? film : s.shut, x: s.x })
    s.bench.draw(el.clientWidth, el.clientHeight, slides)
    if (sheet.current) sheet.current.style.transform = `translateX(${s.x * s.wide}px)`
    if (leaving.current && s.gone) leaving.current.style.transform = `translateX(${s.gone.x * s.wide}px)`
    el.style.setProperty('--lean', clamp(s.held ? s.x / FAR : 0, -1, 1).toFixed(3))
  }, near)

  const bad = ROUNDS.filter((r, i) => r.report.verdict.status !== 'PASS' && picks[i]).length, gone = last === null ? null : ROUNDS[last]
  return (
    <section className="game" id="game">
      <div ref={box} className={picked || over ? 'bench' : 'bench ready'} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { m.current.held = null; m.current.to = 0 }}>
        <img {...sizes('bench')} sizes="100vw" alt="" loading="lazy" /><canvas ref={canvas} aria-hidden="true" />
        {near && ROUNDS.map((r) => <video key={r.clip} ref={(v) => { films.current[r.clip] = v }} src={clip(`gate-${r.clip}`)} muted playsInline preload="auto" tabIndex={-1} aria-hidden="true" onSeeked={() => { m.current.stale = true }} />)}
        <div className="fronts" aria-hidden="true">
          {gone && <div ref={leaving}><Label at={AT} name={gone.report.subject.name} below={gone.report.subject.candidate} /></div>}
          <div ref={sheet} key={subject.name}><Label at={AT} name={subject.name} below={subject.candidate} /></div>
        </div>
        <div className="game-text">
          <h2>Would you install it?</h2>
          {over ? <><p>From the outside, you can’t tell. So Aegis runs the update first and shows you what it did. These four are made-up samples.</p>
            <dl className="score">{ROUNDS.map((r, i) => <div key={r.id}><dt>{r.report.subject.name}</dt><dd>{say(r.report.verdict.status)}. {picks[i] ? 'You installed it.' : 'You held off.'}</dd></div>)}</dl></> : <>
            <p>This is all you get to see. Slide the case left to install it, or right to hold off.</p>
            <dl key={n}><div><dt>Update</dt><dd>{subject.name}, {subject.baseline} to {subject.candidate}</dd></div><div><dt>Change</dt><dd>“{round.change}” by {round.by}</dd></div><div><dt>File</dt><dd>{round.file}{round.size && `, ${round.size}`}</dd></div></dl>
          </>}
        </div>
        {!over && !picked && <div className="choose"><button type="button" onClick={() => pick(true)}>Install it</button><button type="button" onClick={() => pick(false)}>Hold off</button></div>}
        <div className="found" role="status">
          {over ? <><strong>{bad === 3 ? 'You let all three in' : bad ? `You let ${bad} in` : 'You let none in'}</strong><p>Three of these four did something new.</p><button type="button" className="again" onClick={again}>Play again</button></>
            : shown && <><strong>{say(verdict.status)}</strong><p>{round.found}</p><p>{picks[n] ? round.took : round.held}</p><button type="button" className="again" onClick={next}>{n + 1 < ROUNDS.length ? 'Next update' : 'See how you did'}</button></>}
        </div>
      </div>
      <div className="answers">
        <h3>Every check ends in one of four answers</h3>
        <dl>{ANSWERS.map((a) => { const i = ROUNDS.findIndex((r) => r.report.verdict.status === a.verdict), seen = i < n || (i === n && shown); return <div key={a.verdict} className={seen ? 'seen' : undefined}><dt>{say(a.verdict)}</dt><dd>{a.means}</dd></div> })}</dl>
      </div>
    </section>
  )
}
