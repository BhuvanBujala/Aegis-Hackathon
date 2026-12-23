import { useRef, type CSSProperties } from 'react'
import { SAMPLES } from '../backend/samples'
import { contents } from '../box/contents'
import { useCalm } from '../motion'
import { isNew, tally, type Variant } from '../report'
import { useScenes } from './useScenes'

const { report } = SAMPLES[0]
const { baseline, candidate } = report.subject
const { startLine, endLine } = report.attribution
const LINES = `lines ${startLine} to ${endLine}`

const SCENES: { tab: string; title: string; text: string }[] = [
  { tab: 'Old version', title: 'Run the old version', text: 'Aegis runs the version you already use, ten times, and marks everything it does.' },
  { tab: 'New version', title: 'Run the new version', text: 'The same test, ten more times. The red marks are new. The old version never did either.' },
  { tab: 'Lines cut', title: 'Cut the suspect lines', text: 'Aegis deletes eight lines of setup.py, changes nothing else, and runs it again. The red marks stop, so those lines were the cause.' },
  { tab: 'Traced', title: 'Trace them back', text: 'From the release to the file, the commit, and the account that added them.' },
  { tab: 'Verdict', title: 'Get a clear answer', text: 'It reads your AWS keys only when those lines are in, so the answer is Block. Fixed rules decide that. An AI never does.' },
]
const SHEETS: { variant: Variant; title: string }[] = [
  { variant: 'baseline', title: `Version ${baseline}` }, { variant: 'candidate', title: `Version ${candidate}` }, { variant: 'ablated', title: `Version ${candidate}, without ${LINES}` },
]
const NAMES = contents(report).map((i) => i.name)
/** Whether each run did each thing, straight from the sample report. */
export const LANES = report.behaviors.map((b, n) => ({
  id: b.id, name: NAMES[n], hot: isNew(report, b.id),
  marks: SHEETS.map(({ variant }) => report.runs.filter((r) => r.variant === variant).map((r) => r.behaviorIds.includes(b.id))),
}))
const PROOF: [string, Variant][] = [['Old version', 'baseline'], ['New version', 'candidate'], ['Lines cut', 'ablated']]
const CHAIN = [['Release', candidate], ['File', 'setup.py'], ['Commit', 'a91f3c2'], ['Account', 'contributor-b']]

/** Six rows of ten runs, then the chain back to the account, then the counts that decide it. */
function Sheet({ step }: { step: number }) {
  const sheet = Math.min(step, 2)
  return (
    <div className="wrap sheet" data-step={step} aria-hidden="true">
      <div className="lanes">
        <p>{SHEETS[sheet].title}</p>
        {LANES.map((lane, n) => {
          const { seen, total } = tally(report, lane.id, SHEETS[sheet].variant)
          return (
            <div key={lane.id} className={lane.hot ? 'lane hot' : 'lane'} data-seen={seen > 0}>
              <span>{lane.name}</span>
              <div>{lane.marks[sheet].map((on, i) => <i key={i} className={on ? 'on' : undefined} style={{ '--wait': `${i * 35 + n * 25}ms` } as CSSProperties} />)}</div>
              <span>{seen} of {total}</span>
            </div>
          )
        })}
      </div>
      <div className="chain">{CHAIN.map(([kind, value], n) => <p key={kind} style={{ transitionDelay: `${step === 3 ? 80 + n * 80 : 0}ms` }}>{kind}<b>{value}</b></p>)}</div>
      <div className="proof">{PROOF.map(([title, variant], n) => { const { seen, total } = tally(report, 'read-credentials', variant); return <p key={variant} className={seen ? 'lit' : undefined} style={{ transitionDelay: `${step === 4 ? 60 + n * 90 : 0}ms` }}><strong>{seen}</strong>of {total} runs<br />{title}</p> })}</div>
    </div>
  )
}

/** One investigation, told by scrolling. With reduced motion it's a plain list. */
export function Story() {
  const calm = useCalm()
  const section = useRef<HTMLElement>(null), clock = useRef<HTMLDivElement>(null)
  const { now, jump } = useScenes(section, clock, SCENES.length, calm)
  return (
    <section ref={section} id="how" className={calm ? 'story' : 'story scene'} aria-label="How it works">
      <div className="pin" data-step={now}>
        {!calm && <Sheet step={now} />}
        <ol className="wrap scenes">
          {SCENES.map((s, n) => <li key={s.tab} className={n === now ? 'now' : undefined}><h2>{s.title}</h2><p>{s.text}</p></li>)}
        </ol>
        {!calm && (
          <div ref={clock} className="wrap clock" role="group" aria-label="Jump to a step">
            {SCENES.map((s, n) => <button key={s.tab} type="button" aria-current={n === now ? 'step' : undefined} onClick={() => jump(n)}><i />{s.tab}</button>)}
          </div>
        )}
      </div>
    </section>
  )
}
