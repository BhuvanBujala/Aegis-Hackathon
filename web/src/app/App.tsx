import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { createBackend, loadConnection, saveConnection, type Connection } from '../backend'
import { parseReport, ReportError, type Report } from '../report'
import { ReportView } from '../ReportView'
import { BenchmarkView } from './BenchmarkView'
import { ConnectionView } from './ConnectionView'
import { BackendProvider } from './hooks'
import { InvestigationView } from './InvestigationView'
import { List } from './List'
import { QuickFind } from './QuickFind'
import { New } from './New'
import { Link, RouterProvider, useRouter } from './router'
import { Sidebar } from './Sidebar'
import { Failure } from './ui'

const TITLES: Record<string, string> = { list: 'Investigations', new: 'New investigation', benchmark: 'Benchmark', connection: 'Connection', file: 'Report file', investigation: 'Investigation' }

export function App() {
  const { query, navigate } = useRouter()
  const [connection, setConnection] = useState<Connection>(loadConnection)
  const backend = useMemo(() => createBackend(connection), [connection])
  const [file, setFile] = useState<{ name: string; report: Report }>()
  const [fileError, setFileError] = useState<string>()
  const [finding, setFinding] = useState(false)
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

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setFinding((f) => !f)
      }
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [])
  const setView = (view: 'graph' | 'report') => {
    const { view: _old, ...rest } = query
    navigate(view === 'report' ? { ...rest, view } : rest, true)
  }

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
  return (
    <RouterProvider value={navigate}>
      <BackendProvider value={backend}>
        <a className="skip" href="#main">Skip to content</a>
        <div className="shell">
        <Sidebar page={page} current={query.investigation} place={place} onFind={() => setFinding(true)} onFile={open} source={connection.kind === 'http' ? connection.url : ''} />
        <main id="main" ref={main} tabIndex={-1}>
          {fileError && <Failure message={fileError} />}
          {page === 'list' && <List />}
          {page === 'new' && <New query={query} />}
          {page === 'benchmark' && <BenchmarkView />}
          {page === 'connection' && <ConnectionView connection={connection} onChange={connect} />}
          {page === 'investigation' && <InvestigationView key={query.investigation} id={query.investigation} view={query.view} onView={setView} />}
          {page === 'file' && (file ? <ReportView key={file.name + file.report.generatedAt} report={file.report} banner view={query.view} onView={setView} /> : (
            <div className="page"><h1>No file open</h1><p className="after-title">Files stay in this browser and are not kept after a reload. Use "Open a report file" to open one.</p></div>
          ))}
          {!(page in TITLES) && <div className="page"><h1>Page not found</h1><p className="after-title"><Link to={{}}>See all investigations</Link></p></div>}
        </main>
        </div>
        {finding && <QuickFind onClose={() => setFinding(false)} />}
      </BackendProvider>
    </RouterProvider>
  )
}
