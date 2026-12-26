import { FolderOpen, Menu, Plus, Search, X } from 'lucide-react'
import { useEffect, useState, type ChangeEvent } from 'react'
import { Wordmark } from '../logo'
import { useBackend } from './hooks'
import { Link } from './router'

interface Props {
  page: string
  place: string
  browsingSamples: boolean
  onFind: () => void
  onFile: (e: ChangeEvent<HTMLInputElement>) => void
  source: string
}

export function TopBar({ page, place, browsingSamples, onFind, onFile, source }: Props) {
  const backend = useBackend()
  const [open, setOpen] = useState(false)
  useEffect(() => setOpen(false), [place])
  const is = (name: string) => (page === name ? 'page' as const : undefined)
  return (
    <header className={open ? 'bar open' : 'bar'}>
      <a className="wordmark" href="../"><Wordmark /></a>
      <button type="button" className="icon-button menu" aria-expanded={open} aria-label={open ? 'Close menu' : 'Open menu'} onClick={() => setOpen(!open)}>{open ? <X /> : <Menu />}</button>
      <div className="bar-body">
        <nav aria-label="Main">
          <Link to={{ mode: 'live' }} aria-current={browsingSamples && source ? undefined : is('list')}>Investigations</Link>
          {source && <Link to={{ mode: 'samples' }} aria-current={browsingSamples ? is('list') : undefined}>Samples</Link>}
          <Link to={{ page: 'benchmark' }} aria-current={is('benchmark')}>Benchmark</Link>
          <Link to={{ page: 'connection', mode: 'live' }} aria-current={is('connection')}>Connection</Link>
        </nav>
        {/* An opened file has its own source, so this label would be wrong there. */}
        {page !== 'file' && <Link className="source" to={{ page: 'connection', mode: 'live' }}>{backend.kind === 'sample' ? 'Sample data. Every result is made up.' : `Connected to ${source}`}</Link>}
        <div className="bar-tools">
          <label className="button small file"><FolderOpen /><span>Open a report file</span><input type="file" accept=".json,application/json" onChange={onFile} /></label>
          <button type="button" className="button small" onClick={() => { setOpen(false); onFind() }}><Search />Find<kbd>⌘K</kbd></button>
          <Link className="button small primary" to={{ page: 'new' }} aria-current={is('new')}><Plus />New</Link>
        </div>
      </div>
    </header>
  )
}
