import { Pause, Play, Volume2, VolumeX } from 'lucide-react'
import { Fragment, useEffect, useRef, useState, type CSSProperties } from 'react'
import { Checker } from '../home/Checker'
import { candidate, id, linkTo } from '../home/parts'
import { clamp, ease, tilt, useCalm, useTicker } from '../motion'
import { score, setSound, useSound } from '../sound'
import { useHands } from './hands'
import { canPlay, makeReel, type Reel } from './reel'
import { badAt, focusAt, LENGTH, lineAt, LINES, markAt, momentAt, PACE, PINS, readAt, scanAt, strength, VERDICT } from './shots'
import { PARTS } from './stage'
import { ROWS } from './story'
import { openTape, sizes } from './tape'

/** A sentence whose words come up one after another. */
const Words = ({ text }: { text: string }) => { const all = text.split(' '); return <p className="line" style={{ '--n': all.length } as CSSProperties}>{all.map((w, i) => <Fragment key={i}><span style={{ '--i': i } as CSSProperties}>{w}</span>{' '}</Fragment>)}</p> }
const seen = (runs: boolean[]) => `${runs.filter(Boolean).length} of ${runs.length} runs`

/** The opening. Scrolling moves it, and so does the play button, which scrolls the page by itself. */
export function Film() {
  const [broken, setBroken] = useState(() => !canPlay()), still = useCalm() || broken
  const canvas = useRef<HTMLCanvasElement>(null), root = useRef<HTMLElement>(null), pin = useRef<HTMLDivElement>(null), slider = useRef<HTMLInputElement>(null), reel = useRef<Reel>(null)
  const c = useRef({ t: 0, placed: -1, clock: 0 })
  const sound = useSound()
  const [playing, setPlaying] = useState(false), [starting, setStarting] = useState(false)

  const hands = useHands(pin, reel, () => momentAt(c.current.t), !still)

  const reach = () => root.current!.offsetHeight - innerHeight
  const go = (t: number) => { scrollTo({ top: root.current!.offsetTop + (t / LENGTH) * reach(), behavior: 'instant' }); c.current.placed = scrollY }
  const stop = () => setPlaying(false)
  const play = async () => {
    if (playing) { stop(); return setSound(false) }
    const from = c.current.t > LENGTH - 0.5 ? 0 : c.current.t
    setStarting(true)
    try { await score(from) } catch { setSound(false) }
    go(from); c.current.t = from
    setStarting(false); setPlaying(true)
  }

  useEffect(() => {
    if (still || !canvas.current) return
    const tape = openTape(), made = reel.current = makeReel(canvas.current, tape, () => setBroken(true))
    // The start of the film is enough to begin with. The rest follows straight away, so it's there before the first scroll gets that far.
    tape.load(0).then(() => tape.load(1))
    if (import.meta.env.DEV) Object.assign(window, { film: (t: number) => { go(t); c.current.t = t } })
    return () => { made?.stop(); reel.current = null }
  }, [still])

  useTicker(root, (gap) => {
    const box = root.current, m = c.current
    if (!box) return
    if (playing) {
      if (Math.abs(scrollY - m.placed) > 4) stop()
      else { m.t = Math.min(LENGTH, m.t + gap * PACE); go(m.t); if (m.t >= LENGTH) stop() }
    } else {
      const goal = clamp((scrollY - box.offsetTop) / reach()) * LENGTH
      m.t += (goal - m.t) * (Math.abs(goal - m.t) > 12 ? 1 : 1 - Math.exp(-gap * 30))
      if (Math.abs(goal - m.t) < 0.002) m.t = goal
    }
    const { t } = m, moment = momentAt(t), wide = box.clientWidth, high = innerHeight
    m.clock += gap
    hands.step(gap, moment)
    reel.current?.draw({ moment, focus: focusAt(moment), lean: tilt, clock: m.clock, read: readAt(t), mark: markAt(t), scan: scanAt(t), bad: badAt(t), hands })
    // Labels go wherever their parts go
    box.querySelectorAll<HTMLElement>('.pinned').forEach((el, n) => {
      const pin = PINS[n], on = strength(t, pin.at, pin.end), at = on > 0.01 ? reel.current?.spot(PARTS.indexOf(pin.part), [...pin.point]) : null
      el.style.visibility = at ? 'visible' : 'hidden'
      if (at) { el.style.opacity = String(on); el.style.setProperty('--in', ease(pin.at, pin.at + 1, t).toFixed(3)); el.style.transform = `translate(${(at[0] * wide).toFixed(2)}px, ${(at[1] * high).toFixed(2)}px)` }
    })
    // Words come up out of the dark and go back into it. The left of the picture dims with them.
    let dark = 0
    box.querySelectorAll<HTMLElement>('[data-from]').forEach((el) => {
      const from = Number(el.dataset.from), on = strength(t, from, Number(el.dataset.to))
      if (on > 0.01) el.style.setProperty('--in', ease(from, from + 1.6, t).toFixed(3))
      el.style.opacity = String(on); el.style.visibility = on > 0.01 ? 'visible' : 'hidden'
      dark = Math.max(dark, on)
    })
    box.querySelector<HTMLElement>('.shade')!.style.opacity = String(dark)
    if (slider.current) {
      if (document.activeElement !== slider.current || playing) slider.current.value = String(t)
      slider.current.style.setProperty('--at', `${(t / LENGTH) * 100}%`)
      slider.current.setAttribute('aria-valuetext', `${Math.round(t / PACE)} of ${Math.round(LENGTH / PACE)} seconds. ${lineAt(t)?.text ?? ''}`)
    }
  }, !still, () => reel.current?.rest())

  const open = <><h1>Know what’s inside an update</h1><p>Aegis runs a package update before you install it, and shows you what it really does.</p><Checker />{!still && <p className="try look">Point at a case to see through it.</p>}</>
  const facts = <ul className="facts">{ROWS.map((r) => <li key={r.id}>{r.name} in {seen(r.kept)}</li>)}</ul>
  const verdict = <><p className="dont">Don’t install {candidate}</p><p>Check yours before you do.</p><Checker /><p><a href={linkTo(id)}>See the full report</a></p></>
  if (still) return (
    <section className="film still" id="main">
      <div className="still-open"><img {...sizes('hold-0')} sizes="100vw" alt="Two identical metal cases, marked colorkit 1.4.2 and colorkit 1.4.3" /><div className="words">{open}</div></div>
      <div className="still-rest">
        <ol className="plates">{LINES.map((l) => <li key={l.at}><img {...sizes(l.print)} sizes="(max-width: 760px) 100vw, 50vw" alt="" loading="lazy" /><p>{l.text}</p></li>)}</ol>
        <div className="still-end">{verdict}</div>
      </div>
    </section>
  )

  return (
    <section ref={root} className="film" id="main" aria-label="What Aegis does">
      <div ref={pin} className="pin">
        <div className="screen"><img {...sizes('hold-0')} sizes="100vw" alt="Two identical metal cases, marked colorkit 1.4.2 and colorkit 1.4.3" fetchPriority="high" /><canvas ref={canvas} aria-hidden="true" /><div className="shade" aria-hidden="true" /></div>
        <div className="words" data-from={-1} data-to={2.4}>{open}</div>
        {PINS.map((p) => <p key={p.text} className={p.part === 'A' ? 'pinned bare' : 'pinned'} aria-hidden="true"><span>{p.text}</span></p>)}
        <p className="sr-only">{LINES.map((l) => l.text).join(' ')}</p>
        {LINES.map((l) => <div key={l.at} className={`words at-${l.print}`} aria-hidden="true" data-from={l.at} data-to={l.end}><Words text={l.text} />{l.print === 'hold-3' && <p className="try">Drag any part.</p>}{l.print === 'hold-5' && facts}</div>)}
        <div className="words" data-from={VERDICT} data-to={99}>{verdict}</div>
        <div className="film-bar">
          <button type="button" disabled={starting} onClick={play}>{playing ? <Pause /> : <Play />}{playing ? 'Pause' : starting ? 'Loading' : 'Play the film'}</button>
          <input ref={slider} type="range" min={0} max={LENGTH} step={0.1} defaultValue={0} aria-label="Film position" onInput={(e) => { stop(); go(Number(e.currentTarget.value)) }} />
          <button type="button" aria-label="Music" aria-pressed={sound.playing} onClick={sound.toggle}>{sound.playing ? <Volume2 /> : <VolumeX />}</button>
          <a href="#runs">Skip</a>
        </div>
      </div>
    </section>
  )
}
