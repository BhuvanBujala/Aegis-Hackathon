import { Database, FlaskConical, FolderOpen, Menu, Plug, Plus, Search, X } from 'lucide-react'
import { useEffect, useState, type ChangeEvent } from 'react'
import type { Summary } from '../backend'
import { Wordmark } from '../logo'
import { useBackend } from './hooks'
import { Link } from './router'

interface Props { page: string; current?: string; place: string; onFind: () => void; onFile: (e: ChangeEvent<HTMLInputElement>) => void; source: string }

export function Sidebar({ page, current, place, onFind, onFile, source }: Props) {
  const backend = useBackend()
  const [recent, setRecent] = useState<Summary[]>([])
  const [open, setOpen] = useState(false)
  // The list page reports errors. Here a failed load just shows no shortcuts.
  useEffect(() => {
    setOpen(false)
    const stop = new AbortController()
    backend.listInvestigations(stop.signal).then((list) => stop.signal.aborted || setRecent(list.slice(0, 7)), () => stop.signal.aborted || setRecent([]))
    return () => stop.abort()
  }, [backend, place])
  const is = (name: string) => (page === name ? 'page' as const : undefined)

  return (
    <div className={open ? 'sidebar open' : 'sidebar'}>
      <div className="sidebar-top">
        <a className="wordmark" href="../"><Wordmark /></a>
        <button type="button" className="icon-button menu" aria-expanded={open} aria-label={open ? 'Close menu' : 'Open menu'} onClick={() => setOpen(!open)}>{open ? <X /> : <Menu />}</button>
      </div>
      <div className="sidebar-body">
        <button type="button" className="side-item find" onClick={() => { setOpen(false); onFind() }}><Search />Find<kbd>⌘K</kbd></button>
        <nav aria-label="Main">
          <Link className="side-item" to={{ page: 'new' }} aria-current={is('new')}><Plus />New investigation</Link>
          <Link className="side-item" to={{}} aria-current={is('list')}><Database />Investigations</Link>
          <Link className="side-item" to={{ page: 'benchmark' }} aria-current={is('benchmark')}><FlaskConical />Benchmark</Link>
          <Link className="side-item" to={{ page: 'connection' }} aria-current={is('connection')}><Plug />Connection</Link>
          <label className="side-item file"><FolderOpen />Open a report file<input type="file" accept=".json,application/json" onChange={onFile} /></label>
        </nav>
        {recent.length > 0 && (
          <nav aria-label="Recent investigations">
            <h2>Recent</h2>
            {recent.map((i) => <Link key={i.id} className="side-item" to={{ investigation: i.id }} aria-current={current === i.id ? 'page' : undefined}><i className={`dot ${(i.verdict ?? i.status).toLowerCase()}`} /><span>{i.repository.split('/')[1] ?? i.repository}</span></Link>)}
          </nav>
        )}
        {/* An opened file has its own source, so this label would be wrong there. */}
        {page !== 'file' && <Link className="source" to={{ page: 'connection' }}>{backend.kind === 'sample' ? <><strong>Sample data</strong>Every result is made up. Connect a backend for real ones.</> : <><strong>Connected</strong>{source}</>}</Link>}
      </div>
    </div>
  )
}
