import { useEffect, useRef, useState, type FormEvent } from 'react'
import { parseRepository, type Backend, type PackageVersion } from '../backend'
import { messageOf, useBackend, useLoad } from './hooks'
import { Link, useNavigate, type Query } from './router'
import { Failure, Loading, shortDate } from './ui'

const loadInfo = (b: Backend, signal: AbortSignal) => b.info(signal)

export function New({ query }: { query: Query }) {
  const backend = useBackend()
  const navigate = useNavigate()
  const { data: info, error: infoError, retry } = useLoad(loadInfo)
  const [input, setInput] = useState(query.repository ?? '')
  const [inputError, setInputError] = useState<string>()
  const [found, setFound] = useState<{ repository: string; versions: PackageVersion[] }>()
  const [baseline, setBaseline] = useState('')
  const [candidate, setCandidate] = useState('')
  const [runs, setRuns] = useState<number>()
  const [busy, setBusy] = useState<'versions' | 'start'>()
  const [error, setError] = useState<string>()
  const latest = useRef(0)

  const lookUp = async (text: string) => {
    const repository = parseRepository(text)
    const request = ++latest.current
    setFound(undefined)
    setError(undefined)
    setInputError(repository ? undefined : 'Enter a GitHub link, or a name like owner/repository.')
    if (!repository) return setBusy(undefined)
    setBusy('versions')
    try {
      const versions = await backend.listVersions(repository)
      if (request !== latest.current) return
      if (versions.length < 2) setInputError('This repository has fewer than two released versions, so there is nothing to compare.')
      else {
        const known = (v?: string) => versions.find((x) => x.id === v)?.id
        setFound({ repository, versions })
        setCandidate(known(query.candidate) ?? versions[0].id)
        setBaseline(known(query.baseline) ?? versions[1].id)
      }
    } catch (e) {
      if (request === latest.current) setInputError(messageOf(e))
    }
    if (request === latest.current) setBusy(undefined)
  }

  // "Run again" links arrive with the repository filled in.
  useEffect(() => {
    if (query.repository) lookUp(query.repository)
  }, [backend])

  const released = (id: string) => Date.parse(found?.versions.find((v) => v.id === id)?.releasedAt ?? '')
  const orderError =
    found && baseline === candidate ? 'Pick two different versions.'
    : found && released(baseline) > released(candidate) ? 'The trusted version should be the older one.'
    : undefined

  const start = async (e: FormEvent) => {
    e.preventDefault()
    if (!found) return lookUp(input)
    if (orderError || busy) return
    setBusy('start')
    setError(undefined)
    try {
      const started = await backend.startInvestigation({ repository: found.repository, baseline, candidate, runs: runs ?? info!.runOptions[0] })
      navigate({ investigation: started.id })
    } catch (err) {
      setError(messageOf(err))
      setBusy(undefined)
    }
  }

  const versionSelect = (label: string, hint: string, value: string, set: (v: string) => void) => (
    <label>
      {label}
      <select value={value} onChange={(e) => set(e.target.value)}>
        {found!.versions.map((v) => <option key={v.id} value={v.id}>{v.id}, released {shortDate(v.releasedAt)}</option>)}
      </select>
      <span className="hint">{hint}</span>
    </label>
  )

  return (
    <div className="page new-page">
      <div>
        <h1>New investigation</h1>
        <p>Compare a version you trust with the update you're thinking of installing.</p>
        {backend.kind === 'http' && <p><Link to={{ page: 'new', mode: 'samples' }}>Try sample packages</Link></p>}
      </div>
      {infoError ? <Failure message={infoError} onRetry={retry} /> : !info ? <Loading what="options" /> : (
        <form className="form" onSubmit={start} noValidate>
          <div className="field">
            <label htmlFor="repository">GitHub repository</label>
            <div className="input-row">
              <input
                id="repository" value={input} autoComplete="off" spellCheck={false} placeholder="owner/repository"
                aria-invalid={!!inputError} aria-describedby="repository-note"
                onChange={(e) => { setInput(e.target.value); setFound(undefined); setInputError(undefined); setBusy(undefined); latest.current++ }}
              />
              <button type="button" className="button" disabled={busy === 'versions'} onClick={() => lookUp(input)}>
                {busy === 'versions' ? 'Finding versions' : 'Find versions'}
              </button>
            </div>
            <p id="repository-note" role={inputError ? 'alert' : undefined} className={inputError ? 'field-error' : 'hint'}>
              {inputError ?? 'Only use public repositories, or ones you have permission to test.'}
            </p>
          </div>
          {info.exampleRepositories.length > 0 && !found && (
            <div className="examples">
              <p>{backend.kind === 'sample' ? 'Sample mode has these made-up packages:' : 'Or try one of these:'}</p>
              {info.exampleRepositories.map((r) => (
                <button key={r} type="button" className="button" onClick={() => { setInput(r); lookUp(r) }}>{r.split('/')[1]}</button>
              ))}
            </div>
          )}
          {found && (
            <>
              <div className="pair">
                {versionSelect('Trusted version', 'What you use now.', baseline, setBaseline)}
                {versionSelect('New version', 'The update to check.', candidate, setCandidate)}
              </div>
              {orderError && <p className="field-error" role="alert">{orderError}</p>}
              <label>
                Runs of each version
                <select value={runs ?? info.runOptions[0]} onChange={(e) => setRuns(Number(e.target.value))}>
                  {info.runOptions.map((n) => <option key={n}>{n}</option>)}
                </select>
                <span className="hint">More runs take longer, and separate real changes from noise better.</span>
              </label>
              {error && <Failure message={error} />}
              <button className="button primary" disabled={!!orderError || !!busy}>{busy === 'start' ? 'Starting' : 'Start investigation'}</button>
            </>
          )}
        </form>
      )}
    </div>
  )
}
