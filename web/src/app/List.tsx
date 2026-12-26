import { ArrowDown, ArrowUp } from 'lucide-react'
import { useState } from 'react'
import type { Backend, Summary } from '../backend'
import { VERDICTS } from '../report'
import { useLoad } from './hooks'
import { Link } from './router'
import { Failure, Loading, Outcome, shortDate } from './ui'

const load = (b: Backend, signal: AbortSignal) => b.listInvestigations(signal)
const ORDER = ['BLOCK', 'REVIEW', 'INCONCLUSIVE', 'PASS', 'none']
const label = (v: string) => v === 'none' ? 'No verdict' : v[0] + v.slice(1).toLowerCase()
const SORT = {
  repository: (i: Summary) => i.repository,
  verdict: (i: Summary) => String(ORDER.indexOf(i.verdict ?? 'none')),
  createdAt: (i: Summary) => i.createdAt,
}
type Key = keyof typeof SORT
const describe = (i: Summary) => i.headline ?? { queued: 'Waiting for a free slot.', running: 'Runs are in progress.', failed: 'It stopped before a verdict. Open it to see why.', cancelled: 'Stopped before a verdict.', done: '' }[i.status]

/** What is waiting on a person, in one sentence. */
function Waiting({ items }: { items: Summary[] }) {
  const count = (v: string) => items.filter((i) => i.verdict === v).length
  const parts = [[count('BLOCK'), 'to avoid'], [count('REVIEW'), 'to review'], [count('INCONCLUSIVE'), 'with no clear answer']].filter(([n]) => n)
  const text = parts.map(([n, t], i) => i ? `${n} ${t}` : `${n} ${n === 1 ? 'update' : 'updates'} ${t}`)
  return <p className="waiting">{text.length ? `${text.length > 1 ? `${text.slice(0, -1).join(', ')} and ${text.at(-1)}` : text[0]}.` : 'Nothing is waiting on you.'}</p>
}

export function List({ heading = 'Investigations' }: { heading?: string }) {
  const { data, error, retry } = useLoad(load)
  const [search, setSearch] = useState('')
  const [show, setShow] = useState('all')
  const [view, setView] = useState<'table' | 'board'>('table')
  const [sort, setSort] = useState<{ key: Key; down: boolean }>({ key: 'verdict', down: false })
  const matches = data
    ?.filter((i) => i.repository.toLowerCase().includes(search.trim().toLowerCase()) && (show === 'all' || (i.verdict ?? 'none') === show))
    .sort((a, b) => SORT[sort.key](a).localeCompare(SORT[sort.key](b)) * (sort.down ? -1 : 1))
  const head = (key: Key, name: string) => (
    <th scope="col" aria-sort={sort.key === key ? (sort.down ? 'descending' : 'ascending') : 'none'}>
      <button type="button" onClick={() => setSort({ key, down: sort.key === key ? !sort.down : key === 'createdAt' })}>{name}{sort.key === key && (sort.down ? <ArrowDown /> : <ArrowUp />)}</button>
    </th>
  )

  return (
    <div className="page wide-page">
      <h1>{heading}</h1>
      {data && data.length > 0 && <Waiting items={data} />}
      {error && <Failure message={error} onRetry={retry} />}
      {!data && !error && <Loading what="investigations" />}
      {data?.length === 0 && <div className="empty"><h2>Nothing here yet</h2><p>Pick a repository and two versions to see what changed between them.</p><Link className="button primary" to={{ page: 'new' }}>Start the first investigation</Link></div>}
      {data && data.length > 0 && matches && (
        <>
          <div className="view-bar">
            <div className="tabs" role="group" aria-label="View">
              <button type="button" aria-pressed={view === 'table'} onClick={() => setView('table')}>Table</button>
              <button type="button" aria-pressed={view === 'board'} onClick={() => setView('board')}>Board</button>
            </div>
            <label className="search"><span className="sr-only">Find a repository</span><input type="search" placeholder="Find a repository" value={search} onChange={(e) => setSearch(e.target.value)} /></label>
          </div>
          <div className="chips" role="group" aria-label="Filter by verdict">
            {['all', ...VERDICTS, 'none'].map((v) => {
              const n = v === 'all' ? data.length : data.filter((i) => (i.verdict ?? 'none') === v).length
              return n > 0 || v === show ? <button key={v} type="button" aria-pressed={show === v} onClick={() => setShow(v)}>{v === 'all' ? 'All' : label(v)} <span>{n}</span></button> : null
            })}
          </div>
          <p className="sr-only" role="status">{matches.length} shown</p>
          {matches.length === 0 ? (
            <div className="empty"><p>No investigations match.</p><button type="button" className="button" onClick={() => { setSearch(''); setShow('all') }}>Clear filters</button></div>
          ) : view === 'table' ? (
            <table className="database list">
              <thead><tr>{head('verdict', 'Verdict')}{head('repository', 'Package')}<th scope="col">Versions</th>{head('createdAt', 'Started')}</tr></thead>
              <tbody>
                {matches.map((i) => (
                  <tr key={i.id}>
                    <td className={`verdict ${(i.verdict ?? 'none').toLowerCase()}`}><Outcome status={i.status} verdict={i.verdict} /></td>
                    <th scope="row"><Link to={{ investigation: i.id }} from=".tag">{i.repository}</Link><span>{describe(i)}</span></th>
                    <td>{i.baseline} to {i.candidate}</td><td>{shortDate(i.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="board scroll-x" tabIndex={0} role="group" aria-label="Board">
              {ORDER.map((v) => {
                const group = matches.filter((i) => (i.verdict ?? 'none') === v)
                return group.length > 0 && (
                  <section key={v}><h2>{label(v)}<span>{group.length}</span></h2>
                    {group.map((i) => <Link key={i.id} className="card" to={{ investigation: i.id }}><strong>{i.repository}</strong><span>{describe(i)}</span><span className="quiet">{i.baseline} to {i.candidate}</span></Link>)}
                  </section>
                )
              })}
            </div>
          )}
        </>
      )}
    </div>
  )
}
