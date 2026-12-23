import { useState, type FormEvent } from 'react'
import { createBackend, parseBackendUrl, type Connection } from '../backend'
import { messageOf } from './hooks'
import { Failure } from './ui'

export function ConnectionView({ connection, onChange }: { connection: Connection; onChange: (c: Connection) => void }) {
  const [kind, setKind] = useState(connection.kind)
  const [address, setAddress] = useState(connection.kind === 'http' ? connection.url : '')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; text: string }>()

  const save = async (e: FormEvent) => {
    e.preventDefault()
    setResult(undefined)
    const url = parseBackendUrl(address)
    if (kind === 'http' && !url) return setResult({ ok: false, text: 'Enter a full address, like http://localhost:8000. Leave out passwords and anything after a ? or #.' })
    const next: Connection = kind === 'http' ? { kind, url: url! } : { kind: 'sample' }
    setBusy(true)
    try {
      const info = await createBackend(next).info()
      onChange(next)
      setResult({ ok: true, text: kind === 'http' ? `Connected to ${info.name} ${info.version}.` : 'Now using sample data.' })
    } catch (err) {
      setResult({ ok: false, text: `${messageOf(err)} Your connection was not changed.` })
    }
    setBusy(false)
  }

  return (
    <div className="wrap page split">
      <div>
        <h1>Connection</h1>
        <p>Choose where investigations come from. This is saved in this browser only.</p>
        <p>Now using: <strong>{connection.kind === 'http' ? connection.url : 'sample data'}</strong></p>
      </div>
      <form className="form" onSubmit={save} noValidate>
        <fieldset>
          <legend>Source</legend>
          <label className="choice"><input type="radio" name="kind" checked={kind === 'sample'} onChange={() => setKind('sample')} /><span><strong>Sample data</strong><span className="hint">Made-up packages, for demonstrations.</span></span></label>
          <label className="choice"><input type="radio" name="kind" checked={kind === 'http'} onChange={() => setKind('http')} /><span><strong>Aegis backend</strong><span className="hint">A server that runs real investigations.</span></span></label>
        </fieldset>
        {kind === 'http' && (
          <label>Backend address<input type="url" value={address} placeholder="http://localhost:8000" autoComplete="off" spellCheck={false} onChange={(e) => setAddress(e.target.value)} /></label>
        )}
        {result && (result.ok ? <p className="success" role="status">{result.text}</p> : <Failure message={result.text} />)}
        <button className="button primary" disabled={busy}>{busy ? 'Checking' : kind === 'http' ? 'Test and connect' : 'Use sample data'}</button>
      </form>
    </div>
  )
}
