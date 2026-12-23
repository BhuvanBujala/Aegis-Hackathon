import { useState } from 'react'
import { finishedRuns, isNew, tally, type Report, type Variant } from './report'

/** One lane per run, one band per behavior seen in that run. */
export function Gel({ report }: { report: Report }) {
  const [removed, setRemoved] = useState(false)
  const { subject, attribution: cause } = report
  const canRemove = cause.status === 'isolated' && finishedRuns(report, 'ablated').length > 0
  const right: Variant = removed && canRemove ? 'ablated' : 'candidate'
  const lines = `lines ${cause.startLine} to ${cause.endLine}`
  const unfinished = report.runs.filter((r) => !r.completed).length

  const cell = (id: string, variant: Variant) => {
    const { seen, total } = tally(report, id, variant)
    return (
      <td className="gel-cell">
        <span className="lanes" aria-hidden="true">
          {finishedRuns(report, variant).map((run, i) => (
            <i key={i} className={run.behaviorIds.includes(id) ? 'band on' : 'band'} style={{ animationDelay: `${i * 35}ms` }} />
          ))}
        </span>
        <span className="count">{total ? `${seen} of ${total} runs` : 'Not run'}</span>
      </td>
    )
  }

  return (
    <figure className="gel">
      <table>
        <caption className="sr-only">Behavior seen in each run of {subject.name}</caption>
        <thead>
          <tr>
            <th scope="col">Behavior</th>
            <th scope="col">{subject.baseline}, old version</th>
            <th scope="col" aria-live="polite">
              {right === 'ablated' ? `${subject.candidate} without ${lines}` : `${subject.candidate}, new version`}
            </th>
          </tr>
        </thead>
        <tbody>
          {report.behaviors.map((b) => (
            <tr key={b.id} className={isNew(report, b.id) ? 'is-new' : undefined}>
              <th scope="row">
                {b.label}
                {isNew(report, b.id) && <span className="new-tag">New in {subject.candidate}</span>}
              </th>
              {cell(b.id, 'baseline')}
              {cell(b.id, right)}
            </tr>
          ))}
        </tbody>
      </table>
      <figcaption>
        <p>
          Each column is one run. Each band is a behavior seen in that run.
          {unfinished > 0 && ` ${unfinished} unfinished ${unfinished === 1 ? 'run is' : 'runs are'} left out.`}
        </p>
        {canRemove && (
          <button type="button" className="button" aria-pressed={removed} onClick={() => setRemoved(!removed)}>
            {removed ? `Put ${lines} back` : `Remove ${lines} of ${cause.file}`}
          </button>
        )}
      </figcaption>
    </figure>
  )
}
