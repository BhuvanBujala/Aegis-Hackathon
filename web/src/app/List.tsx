import { useState } from 'react'
import type { Backend } from '../backend'
import { VERDICTS } from '../report'
import { useLoad } from './hooks'
import { Link } from './router'
import { Failure, Loading, Outcome, shortDate } from './ui'

const load = (b: Backend, signal: AbortSignal) => b.listInvestigations(signal)

export function List() {
  const { data, error, retry } = useLoad(load)
  const [search, setSearch] = useState('')
  const [show, setShow] = useState('all')
  const matches = data?.filter(
    (i) =>
      i.repository.toLowerCase().includes(search.trim().toLowerCase()) &&
      (show === 'all' || (show === 'none' ? i.verdict === null : i.verdict === show)),
  )

  return (
    <div className="wrap page">
      <div className="page-head">
        <h1>Investigations</h1>
        <Link className="button primary" to={{ page: 'new' }}>New investigation</Link>
      </div>
      {error && <Failure message={error} onRetry={retry} />}
      {!data && !error && <Loading what="investigations" />}
      {data?.length === 0 && (
        <div className="empty">
          <h2>Nothing here yet</h2>
          <p>Pick a repository and two versions to see what changed between them.</p>
          <Link className="button primary" to={{ page: 'new' }}>Start the first investigation</Link>
        </div>
      )}
      {data && data.length > 0 && matches && (
        <>
          <div className="filters">
            <label>Find a repository<input type="search" value={search} onChange={(e) => setSearch(e.target.value)} /></label>
            <label>
              Verdict
              <select value={show} onChange={(e) => setShow(e.target.value)}>
                <option value="all">All</option>
                {VERDICTS.map((v) => <option key={v}>{v}</option>)}
                <option value="none">No verdict</option>
              </select>
            </label>
          </div>
          <p className="sr-only" role="status">{matches.length} shown</p>
          <ul className="rows">
            {matches.map((i) => (
              <li key={i.id}>
                <Link to={{ investigation: i.id }}>
                  <span className="row-outcome"><Outcome status={i.status} verdict={i.verdict} /></span>
                  <span className="row-main">
                    <strong>{i.repository}</strong>
                    <span>{i.headline ?? { queued: 'Waiting for a free slot.', running: 'Runs are in progress.', failed: 'It stopped before a verdict. Open it to see why.', cancelled: 'Stopped before a verdict.', done: '' }[i.status]}</span>
                  </span>
                  <span className="row-meta"><span>{i.baseline} to {i.candidate}</span><span>{shortDate(i.createdAt)}</span></span>
                </Link>
              </li>
            ))}
          </ul>
          {matches.length === 0 && (
            <div className="empty">
              <p>No investigations match.</p>
              <button type="button" className="button" onClick={() => { setSearch(''); setShow('all') }}>Clear filters</button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
