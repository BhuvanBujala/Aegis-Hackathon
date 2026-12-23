import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { Summary } from '../backend'
import { useBackend } from './hooks'
import { useNavigate, type Query } from './router'

const PAGES: { name: string; detail: string; to: Query }[] = [
  { name: 'New investigation', detail: 'Page', to: { page: 'new' } }, { name: 'Investigations', detail: 'Page', to: {} },
  { name: 'Benchmark', detail: 'Page', to: { page: 'benchmark' } }, { name: 'Connection', detail: 'Page', to: { page: 'connection' } },
]

export function QuickFind({ onClose }: { onClose: () => void }) {
  const backend = useBackend()
  const navigate = useNavigate()
  const dialog = useRef<HTMLDialogElement>(null)
  const [items, setItems] = useState<Summary[]>([])
  const [text, setText] = useState('')
  const [active, setActive] = useState(0)
  useEffect(() => { dialog.current?.showModal?.() }, [])
  useEffect(() => {
    const stop = new AbortController()
    backend.listInvestigations(stop.signal).then((l) => stop.signal.aborted || setItems(l), () => {})
    return () => stop.abort()
  }, [backend])

  const results = [...items.map((i) => ({ name: i.repository, detail: i.verdict ?? i.status, to: { investigation: i.id } as Query })), ...PAGES]
    .filter((r) => `${r.name} ${r.detail}`.toLowerCase().includes(text.trim().toLowerCase())).slice(0, 9)
  const go = (n: number) => { if (results[n]) { navigate(results[n].to); onClose() } }
  const keys = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((n) => (n + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % Math.max(1, results.length))
    } else if (e.key === 'Enter') { e.preventDefault(); go(active) }
  }
  return (
    <dialog ref={dialog} className="find-dialog" aria-label="Find" onClose={onClose} onClick={(e) => e.target === dialog.current && onClose()}>
      <input autoFocus role="combobox" aria-expanded="true" aria-controls="find-results" aria-activedescendant={results[active] ? `find-${active}` : undefined} aria-label="Find a page or investigation" placeholder="Find a page or investigation" value={text} onKeyDown={keys} onChange={(e) => { setText(e.target.value); setActive(0) }} />
      <ul id="find-results" role="listbox" aria-label="Results">
        {results.map((r, n) => <li key={JSON.stringify(r.to)} id={`find-${n}`} role="option" aria-selected={n === active} onPointerMove={() => setActive(n)} onClick={() => go(n)}>{r.name}<span>{r.detail}</span></li>)}
      </ul>
      {results.length === 0 && <p>Nothing matches "{text.trim()}".</p>}
    </dialog>
  )
}
