import { useState } from 'react'
import { isActive, STAGES, type Investigation, type Stage } from '../backend'
import { ReportView } from '../ReportView'
import { messageOf, useBackend, useInvestigation } from './hooks'
import { Link } from './router'
import { Failure, Loading } from './ui'

const STAGE_TEXT: Record<Stage, string> = {
  fetch: 'Downloading both versions',
  run_old: 'Running the trusted version',
  run_new: 'Running the new version',
  compare: 'Comparing the runs',
  attribute: 'Removing the suspect change and running again',
  report: 'Writing the report',
}

export function InvestigationView({ id, view, onView }: { id: string; view?: string; onView: (view: 'graph' | 'report') => void }) {
  const { investigation: i, error, retry } = useInvestigation(id)
  if (!i) return <div className="page">{error ? <><h1>Investigation not available</h1><Failure message={error} onRetry={retry} /></> : <Loading what="the investigation" />}</div>

  const again = { page: 'new', repository: i.repository, baseline: i.baseline, candidate: i.candidate }
  if (i.status === 'done' && i.report)
    return <ReportView report={i.report} banner view={view} onView={onView} actions={<Link className="button small" to={again}>Run again</Link>} />

  return (
    <div className="page">
      <p className="subject">{i.repository}, {i.baseline} to {i.candidate}</p>
      {isActive(i.status) && i.progress ? <Running investigation={i} connectionError={error} onCancelled={retry} /> : (
        <>
          <h1>{i.status === 'failed' ? 'This investigation failed' : 'This investigation was cancelled'}</h1>
          <p className="after-title">{i.error ?? 'It was stopped before there was enough evidence for a verdict.'}</p>
          <div className="button-row"><Link className="button primary" to={again}>Try again</Link><Link className="button" to={{}}>All investigations</Link></div>
        </>
      )}
    </div>
  )
}

function Running({ investigation: i, connectionError, onCancelled }: { investigation: Investigation; connectionError?: string; onCancelled: () => void }) {
  const backend = useBackend()
  const [stopping, setStopping] = useState(false)
  const [error, setError] = useState<string>()
  const { stage, runs } = i.progress!
  const current = STAGES.indexOf(stage)
  const cancel = async () => {
    setStopping(true)
    setError(undefined)
    try {
      await backend.cancelInvestigation(i.id)
      onCancelled()
    } catch (e) {
      setError(messageOf(e))
      setStopping(false)
    }
  }
  const lanes = (label: string, { done, total }: { done: number; total: number }) =>
    total > 0 && (
      <div className="plate-row">
        <dt>{label}</dt>
        <dd>
          <span className="cells" aria-hidden="true">
            {Array.from({ length: total }, (_, n) => <i key={n} className={n < done ? 'on' : undefined} />)}
          </span>
          <span className="count">{done} of {total} runs</span>
        </dd>
      </div>
    )

  return (
    <>
      <h1>{i.status === 'queued' ? 'Waiting to start' : 'Running both versions'}</h1>
      <p className="after-title">You can leave this page. The investigation keeps going, and the report appears here when it's done.</p>
      {connectionError && <Failure message={`${connectionError} Showing the last update. Still trying.`} />}
      <dl className="plate">
        {lanes(i.baseline, runs.baseline)}
        {lanes(i.candidate, runs.candidate)}
        {lanes(`${i.candidate} without the suspect change`, runs.ablated)}
      </dl>
      <p className="sr-only" role="status">{i.status === 'queued' ? 'Waiting to start' : STAGE_TEXT[stage]}</p>
      <ol className="stages">
        {STAGES.map((s, n) => (
          <li key={s} className={n < current ? 'past' : n === current && i.status === 'running' ? 'now' : undefined} aria-current={n === current ? 'step' : undefined}>
            {STAGE_TEXT[s]}<span>{n < current ? 'Done' : n === current && i.status === 'running' ? 'In progress' : 'Not started'}</span>
          </li>
        ))}
      </ol>
      {error && <Failure message={error} />}
      <button type="button" className="button" disabled={stopping} onClick={cancel}>{stopping ? 'Cancelling' : 'Cancel investigation'}</button>
    </>
  )
}
