import { ArrowRight } from 'lucide-react'
import { useRef } from 'react'
import { SAMPLES } from '../backend/samples'
import type { makeBox } from '../box/box'
import { contents, shippingLabel } from '../box/contents'
import { VerdictTag } from '../icons'
import { Wordmark } from '../logo'
import { ease, tilt, useCalm, useStage } from '../motion'
import { tally, type Variant } from '../report'
import { useScenes } from './useScenes'

const { id, report } = SAMPLES[0]
const { name, candidate } = report.subject
const NOTE = 'Add install metrics'
export const ITEMS = contents(report)

const BEATS = [
  { title: 'It arrives sealed', text: `The label says “${NOTE}.” It doesn’t say what the code will do on your computer.` },
  { title: 'Aegis opens it', text: 'It installs the update in a sealed container with fake credentials, and records everything it does.' },
  { title: 'Two surprises inside', text: 'The old version did four things. This one does six.' },
]
const ROWS: [string, Variant][] = [['Old version', 'baseline'], ['New version', 'candidate'], ['Eight lines removed', 'ablated']]

export function Film() {
  const calm = useCalm()
  const section = useRef<HTMLElement>(null), canvas = useRef<HTMLCanvasElement>(null), card = useRef<HTMLDivElement>(null)
  const heat = useRef<HTMLElement>(null), cue = useRef<HTMLParagraphElement>(null), clock = useRef<HTMLElement>(null)
  const { target, now, jump } = useScenes(section, clock, BEATS.length + 2, calm)

  const at = useRef(0)
  // The words are up first; the box arrives as soon as its code and typeface have
  useStage<ReturnType<typeof makeBox>>(canvas, async (el) => (await import('../box/box')).makeBox(el, shippingLabel(report, NOTE), ITEMS), ({ seconds, gap, width, height }, box) => {
    at.current += (target.current - at.current) * (1 - Math.exp(-gap * 9))
    const q = at.current, show = ease(3.25, 3.8, q)
    box?.draw({ q, seconds, width, height, tilt })
    heat.current!.style.opacity = String(ease(1.35, 1.95, q))
    cue.current!.style.opacity = String(1 - ease(0.05, 0.35, q))
    card.current!.style.opacity = String(show)
    card.current!.style.transform = `translateY(${(1 - show) * 60}vh) perspective(1400px) rotateY(${tilt.x * 10}deg) rotateX(${-tilt.y * 8}deg) rotateZ(${-2 + (1 - show) * 10}deg)`
  }, !calm)

  const last = BEATS.length + 1
  const reach = (n: number) => (calm || now === n ? undefined : -1)
  return (
    <section ref={section} className={calm ? 'film still' : 'film scene'} aria-label="What Aegis does">
      <div className="pin">
        <i ref={heat} className="heat" aria-hidden="true" />
        {!calm && <canvas ref={canvas} aria-hidden="true" />}
        <header className="site-header wrap">
          <a className="wordmark" href="./"><Wordmark /></a>
          <nav aria-label="Main"><a href="#why">Why it matters</a><a href="#how">How it works</a><a href="#graph">Evidence</a><a href="#limits">Questions</a><a href="./app/">Open the app</a></nav>
        </header>
        <div className="wrap beats" id="main">
          <div className={now === 0 ? 'beat now' : 'beat'}>
            <h1>Look inside the update</h1>
            <div className="lead"><p>Aegis runs the old version of a package and the new one, then shows you what changed. You find out before you install it.</p>
            <div className="actions"><a className="button primary" href={`./app/?investigation=${id}`} tabIndex={reach(0)}>See a sample check</a><a className="plain-link" href="#how" tabIndex={reach(0)}>How it works</a></div></div>
          </div>
          {!calm && BEATS.map((b, n) => <div key={b.title} className={now === n + 1 ? 'beat now' : 'beat'}><h2>{b.title}</h2><p>{b.text}</p></div>)}
          {!calm && (
            <div className={now === last ? 'beat now' : 'beat'}>
              <h2>So you don’t install it</h2>
              <p>You get a clear answer, the proof, and the exact lines to blame.</p>
              <div className="actions"><a className="button primary" href={`./app/?investigation=${id}`} tabIndex={reach(last)}>See a sample check</a></div>
            </div>
          )}
          <div className="report-card" ref={card} inert={!calm && now !== last}>
            <div><VerdictTag verdict="BLOCK" /><span>{name} {candidate}</span></div>
            <p>It reads your AWS credentials</p>
            <dl>
              {ROWS.map(([title, variant]) => {
                const { seen, total } = tally(report, 'read-credentials', variant)
                return <div key={variant}><dt>{title}</dt><dd><span className="cells" aria-hidden="true">{Array.from({ length: total }, (_, n) => <i key={n} className={n < seen ? 'on' : undefined} />)}</span>{seen} of {total}<span className="sr-only"> runs</span></dd></div>
              })}
            </dl>
            <a href={`./app/?investigation=${id}`}>Open the sample report<ArrowRight aria-hidden /></a>
          </div>
        </div>
        {!calm && <p ref={cue} className="cue"><button type="button" tabIndex={reach(0)} onClick={() => jump(1)}>Scroll to open the box</button></p>}
      </div>
    </section>
  )
}
