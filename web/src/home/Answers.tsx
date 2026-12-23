import { ArrowRight } from 'lucide-react'
import { useRef, type CSSProperties } from 'react'
import { SAMPLES } from '../backend/samples'
import { Wordmark } from '../logo'
import { useCalm } from '../motion'
import type { Verdict } from '../report'
import { useScenes } from './useScenes'

/** `hot` is which of the ten runs showed something new, as recorded in each sample. `fit` sizes the word to the screen. */
export const ANSWERS: { verdict: Verdict; word: string; meaning: string; fact: string; hot: number[]; color: string; fit: number }[] = [
  { verdict: 'BLOCK', word: 'Block', meaning: 'It does something harmful. Don’t install it.', fact: 'All 10 runs read your credentials', hot: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], color: '#661b1c', fit: 19 },
  { verdict: 'REVIEW', word: 'Review', meaning: 'It does something new. Read it first.', fact: 'All 10 runs started a compiler', hot: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], color: '#531516', fit: 16.5 },
  { verdict: 'INCONCLUSIVE', word: 'Inconclusive', meaning: 'The runs disagree, and Aegis won’t guess.', fact: '3 of 10 runs looked up a server', hot: [1, 4, 8], color: '#1b222c', fit: 10.4 },
  { verdict: 'PASS', word: 'Pass', meaning: 'Nothing new was seen. That isn’t a promise.', fact: '0 of 10 runs did anything new', hot: [], color: '#12151c', fit: 21 },
]
const sampleOf = (verdict: Verdict) => SAMPLES.find((s) => s.report.verdict.status === verdict)!
const linkTo = (verdict: Verdict) => `./app/?investigation=${sampleOf(verdict).id}`

/** The paper tag tied to a parcel once it has been checked. */
function Tag({ answer }: { answer: (typeof ANSWERS)[number] }) {
  const { subject } = sampleOf(answer.verdict).report
  return (
    <div className="tag-hang" aria-hidden="true">
      <div className="paper-tag">
        <Wordmark ink="#12151c" />
        <p><b>{subject.name}</b>{subject.baseline} to {subject.candidate}</p>
        <strong className={`stamp ${answer.verdict.toLowerCase()}`}>{answer.word}</strong>
        <div className="ticks">{Array.from({ length: 10 }, (_, n) => <i key={n} className={answer.hot.includes(n) ? 'on' : undefined} />)}</div>
        <p>{answer.fact}</p>
      </div>
    </div>
  )
}

export function Answers() {
  const calm = useCalm()
  const section = useRef<HTMLElement>(null), clock = useRef<HTMLDivElement>(null)
  const { now, jump } = useScenes(section, clock, ANSWERS.length, calm)

  if (calm) return (
    <section className="answers" id="answers">
      <div className="wrap"><h2>You get one of four answers</h2></div>
      <ul>{ANSWERS.map((a) => <li key={a.verdict}><a href={linkTo(a.verdict)}><b>{a.word}</b><span>{a.meaning}<em>Open a sample</em></span></a></li>)}</ul>
    </section>
  )
  return (
    <section ref={section} className="scene verdicts" id="answers" aria-label="The four answers you can get">
      <div className="pin">
        {ANSWERS.map((a, n) => <i key={a.verdict} className={n <= now ? 'pour in' : 'pour'} style={{ background: a.color }} aria-hidden="true" />)}
        <Tag key={now} answer={ANSWERS[now]} />
        <ol className="wrap scenes">
          {ANSWERS.map((a, n) => (
            <li key={a.verdict} className={n === now ? 'now' : undefined}>
              <h2 style={{ '--fit': a.fit } as CSSProperties}>{a.word}</h2>
              <p>{a.meaning}</p>
              <a className="button" href={linkTo(a.verdict)} tabIndex={n === now ? undefined : -1}>Open a sample<ArrowRight aria-hidden /></a>
            </li>
          ))}
        </ol>
        <div ref={clock} className="wrap clock" role="group" aria-label="Choose a verdict">
          {ANSWERS.map((a, n) => <button key={a.verdict} type="button" aria-current={n === now ? 'step' : undefined} onClick={() => jump(n)}><i />{a.word}</button>)}
        </div>
      </div>
    </section>
  )
}
