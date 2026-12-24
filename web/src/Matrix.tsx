import { useState } from 'react'
import { finishedRuns, isNew, tally, type Report, type Variant } from './report'

/** Behaviors by runs. Select a run to see everything it did. */
export function Matrix({ report, only, removed = false }: { report: Report; only?: string[]; removed?: boolean }) {
  const [picked, pick] = useState<{ variant: Variant; index: number }>()
  const { subject } = report
  const right: Variant = removed && finishedRuns(report, 'ablated').length ? 'ablated' : 'candidate'
  const name: Record<Variant, string> = { baseline: `${subject.baseline}, old version`, candidate: `${subject.candidate}, new version`, ablated: `${subject.candidate}, lines removed` }
  const behaviors = only ? report.behaviors.filter((b) => only.includes(b.id)) : report.behaviors
  const unfinished = report.runs.filter((r) => !r.completed).length
  const run = picked && finishedRuns(report, picked.variant)[picked.index]
  const isPicked = (variant: Variant, index: number) => picked?.variant === variant && picked.index === index

  const heads = (variant: Variant) => (
    <th scope="col">
      {name[variant]}
      <span className="cells run-numbers">
        {finishedRuns(report, variant).map((r, i) => (
          <button key={r.id} type="button" aria-label={`${name[variant]}, run ${i + 1}`} aria-pressed={isPicked(variant, i)} onClick={() => pick(isPicked(variant, i) ? undefined : { variant, index: i })}>{i + 1}</button>
        ))}
      </span>
    </th>
  )
  const cell = (id: string, variant: Variant) => {
    const { seen, total } = tally(report, id, variant)
    return (
      <td data-label={variant === 'baseline' ? subject.baseline : variant === 'candidate' ? subject.candidate : `${subject.candidate}, lines removed`}>
        <span className="cells" aria-hidden="true">
          {finishedRuns(report, variant).map((r, i) => <i key={i} className={`${r.behaviorIds.includes(id) ? 'on' : ''}${isPicked(variant, i) ? ' picked' : ''}`} />)}
        </span>
        <span className="count">{total ? <>{seen} of {total}<span className="sr-only"> runs</span></> : 'Not run'}</span>
      </td>
    )
  }
  return (
    <figure className="matrix">
      <div className="scroll-x" tabIndex={0} role="group" aria-label="Runs">
        <table>
          <caption className="sr-only">Behavior seen in each run of {subject.name}</caption>
          <thead><tr><th scope="col">Behavior</th>{heads('baseline')}{heads(right)}</tr></thead>
          <tbody>
            {behaviors.map((b) => {
              const fresh = isNew(report, b.id)
              return <tr key={b.id} className={fresh ? 'hot' : undefined}><th scope="row">{b.label}{fresh && <span className="new-tag">New in {subject.candidate}</span>}</th>{cell(b.id, 'baseline')}{cell(b.id, right)}</tr>
            })}
          </tbody>
        </table>
      </div>
      <figcaption aria-live="polite">
        {run ? <><strong>{name[picked!.variant]}, run {picked!.index + 1}:</strong> {run.behaviorIds.map((id) => report.behaviors.find((b) => b.id === id)!.label.toLowerCase()).join(', ') || 'nothing recorded'}.</> : <>A filled square means the behavior was seen in that run. Select a run number to see everything it did.</>}
        {unfinished > 0 && ` ${unfinished} unfinished ${unfinished === 1 ? 'run is' : 'runs are'} left out.`}
      </figcaption>
    </figure>
  )
}
