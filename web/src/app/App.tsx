import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { createBackend, loadConnection, saveConnection, type Connection } from '../backend'
import { Header } from '../Header'
import { parseReport, ReportError, type Report } from '../report'
import { ReportView } from '../ReportView'
import { BenchmarkView } from './BenchmarkView'
import { ConnectionView } from './ConnectionView'
import { BackendProvider } from './hooks'
import { InvestigationView } from './InvestigationView'
import { List } from './List'
import { New } from './New'
import { Link, RouterProvider, useRouter } from './router'
import { Failure } from './ui'

const TITLES: Record<string, string> = { list: 'Investigations', new: 'New investigation', benchmark: 'Benchmark', connection: 'Connection', file: 'Report file', investigation: 'Investigation' }

export function App() {
  const { query, navigate } = useRouter()
  const [connection, setConnection] = useState<Connection>(loadConnection)
  const backend = useMemo(() => createBackend(connection), [connection])
  const [file, setFile] = useState<{ name: string; report: Report }>()
  const [fileError, setFileError] = useState<string>()
  const main = useRef<HTMLElement>(null)
  const page = query.investigation ? 'investigation' : (query.page ?? 'list')
  const place = `${page}/${query.investigation ?? ''}`

  const first = useRef(true)
  useEffect(() => {
    document.title = `${TITLES[page] ?? 'Page not found'} | Aegis`
    setFileError(undefined)
    if (first.current) first.current = false
    else main.current?.focus({ preventScroll: true })
  }, [place])

  const open = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target
    const picked = input.files?.[0]
    if (!picked) return
    try {
      setFile({ name: picked.name, report: parseReport(JSON.parse(await picked.text())) })
      setFileError(undefined)
      navigate({ page: 'file' })
    } catch (e) {
      setFileError(`${picked.name} was not opened. ${e instanceof ReportError ? e.message : 'The file is not valid JSON.'}`)
    }
    input.value = ''
  }
  const connect = (next: Connection) => {
    saveConnection(next)
    setConnection(next)
  }
  const tab = (name: string, to: Record<string, string>) => (
    <Link to={to} aria-current={page === (to.page ?? 'list') ? 'page' : undefined}>{name}</Link>
  )

  return (
    <RouterProvider value={navigate}>
      <BackendProvider value={backend}>
        <a className="skip" href="#main">Skip to content</a>
        <Header home="../">
          <nav aria-label="Main">{tab('Investigations', {})}{tab('Benchmark', { page: 'benchmark' })}{tab('Connection', { page: 'connection' })}</nav>
          <label className="button file">Open a report file<input type="file" accept=".json,application/json" onChange={open} /></label>
        </Header>
        {backend.kind === 'sample' && page !== 'file' && (
          <p className="sample-banner"><span className="wrap">Sample data. Every package, account and result here is made up. <Link to={{ page: 'connection' }}>Connect a backend</Link></span></p>
        )}
        {fileError && <div className="wrap"><Failure message={fileError} /></div>}
        <main id="main" ref={main} tabIndex={-1}>
          {page === 'list' && <List />}
          {page === 'new' && <New query={query} />}
          {page === 'benchmark' && <BenchmarkView />}
          {page === 'connection' && <ConnectionView connection={connection} onChange={connect} />}
          {page === 'investigation' && <InvestigationView id={query.investigation} />}
          {page === 'file' && (file ? <ReportView key={file.name + file.report.generatedAt} report={file.report} banner /> : (
            <div className="wrap page"><h1>No file open</h1><p className="after-title">Files stay in this browser and are not kept after a reload. Use "Open a report file" to open one.</p></div>
          ))}
          {!(page in TITLES) && <div className="wrap page"><h1>Page not found</h1><p className="after-title"><Link to={{}}>See all investigations</Link></p></div>}
        </main>
      </BackendProvider>
    </RouterProvider>
  )
}
