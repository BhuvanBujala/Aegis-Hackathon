import { ArrowRight, Check, Hand } from 'lucide-react'
import { useRef, useState } from 'react'
import { SAMPLES } from '../backend/samples'
import type { makeBox } from '../box/box'
import { contents, shippingLabel } from '../box/contents'
import { VerdictTag } from '../icons'
import { tilt, useCalm, useStage } from '../motion'
import type { Report } from '../report'

type Choice = 'approve' | 'stop'
const UPDATES: { id: string; title: string; author: string; size: string; replies: Record<Choice, string> }[] = [
  { id: 'colorkit', title: 'Add install metrics', author: 'contributor-b', size: '8 lines added to setup.py', replies: { approve: 'You let it in. The commit only said “metrics.”', stop: 'Good stop. The commit only said “metrics.”' } },
  { id: 'csvtools', title: 'Add native parser', author: 'maintainer-c', size: '4 lines added to setup.py', replies: { approve: 'Probably fine. A native parser needs a compiler, but read the new C code.', stop: 'Careful, but it may be a real feature. It needs reading, not blocking.' } },
  { id: 'tablefmt', title: 'Rewrite column alignment', author: 'contributor-d, a new contributor', size: '640 lines changed in align.py', replies: { approve: 'Nothing new ran. A big rewrite can still behave the same.', stop: 'It looks risky, but nothing new ran. Size alone isn’t evidence.' } },
]
/** The update as a sealed parcel. It opens once you have decided. */
function Parcel({ report, note, open }: { report: Report; note: string; open: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const at = useRef(0.95)
  useStage<ReturnType<typeof makeBox>>(canvas, async (el) => (await import('../box/box')).makeBox(el, shippingLabel(report, note), contents(report)), ({ seconds, gap, width, height }, box) => {
    at.current += ((open ? 2.85 : 0.95) - at.current) * (1 - Math.exp(-gap * 2.6))
    box?.draw({ q: at.current, seconds, width, height, tilt, side: -1 })
  }, true)
  return <canvas ref={canvas} aria-hidden="true" />
}

export function Judge() {
  const [turn, setTurn] = useState(0)
  const [choice, setChoice] = useState<Choice>()
  const calm = useCalm()
  const next = useRef<HTMLButtonElement>(null)
  const update = UPDATES[turn]
  const { report } = SAMPLES.find((s) => s.id === update.id)!
  const did = contents(report)

  const decide = (c: Choice) => { setChoice(c); requestAnimationFrame(() => next.current?.focus({ preventScroll: true })) }
  const last = turn === UPDATES.length - 1
  return (
    <section className={choice && did.some((d) => d.hot) ? 'judge full alarm' : 'judge full'} id="judge">
      {!calm && <Parcel key={turn} report={report} note={update.title} open={!!choice} />}
      <div className="wrap full-grid">
        <div>
          <h2>Would you install it?</h2>
          <div className="update" aria-live="polite">
            <p className="update-count">Update {turn + 1} of {UPDATES.length}</p>
            <h3>{update.title}</h3>
            <p>{update.author}. {update.size}.</p>
            {choice ? (
              <div className="reveal">
                <p><VerdictTag verdict={report.verdict.status} /><strong>{report.verdict.headline}</strong></p>
                <p>{update.replies[choice]}</p>
                <ul className={calm ? 'did' : 'sr-only'}>{did.map((d) => <li key={d.name}>{d.name}{d.hot && ' (new in this version)'}</li>)}</ul>
              </div>
            ) : <p className="reveal">This is all you’d normally see.</p>}
          </div>
          <div className="actions">
            {choice ? <>
              <button ref={next} type="button" className="button primary" onClick={() => { setChoice(undefined); setTurn(last ? 0 : turn + 1) }}>{last ? 'Play again' : 'Next update'}</button>
              <a className="plain-link" href={`./app/?investigation=${update.id}`}>Open the sample report</a>
            </> : <>
              <button type="button" className="button" onClick={() => decide('approve')}><Check />Approve it</button>
              <button type="button" className="button primary" onClick={() => decide('stop')}><Hand />Stop it</button>
            </>}
          </div>
        </div>
      </div>
      <a className="onward wrap" href="#answers">See the four verdicts<ArrowRight aria-hidden /></a>
    </section>
  )
}
