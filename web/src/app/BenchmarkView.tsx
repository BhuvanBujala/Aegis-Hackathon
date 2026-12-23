import type { Backend, Benchmark } from '../backend'
import { useBackend, useLoad } from './hooks'
import { Failure, Loading } from './ui'

const load = (b: Backend, signal: AbortSignal) => b.getBenchmark(signal)
const RESULT = { flagged: 'Flagged', clear: 'Not flagged', inconclusive: 'Inconclusive' }

export function score(b: Benchmark, method: string) {
  const of = (kind: string) => b.cases.filter((c) => c.kind === kind)
  const n = (kind: string, result: string) => of(kind).filter((c) => c.results[method] === result).length
  return {
    caught: n('harmful', 'flagged'), harmful: of('harmful').length,
    falseAlarms: n('harmless', 'flagged'), harmless: of('harmless').length,
    inconclusive: n('harmful', 'inconclusive') + n('harmless', 'inconclusive'),
  }
}

const Marks = ({ n, of }: { n: number; of: number }) => (
  <span className="marks" aria-hidden="true">{Array.from({ length: of }, (_, i) => <i key={i} className={i < n ? 'on' : undefined} />)}</span>
)

export function BenchmarkView() {
  const { data, error, retry } = useLoad(load)
  const backend = useBackend()
  return (
    <div className="page wide-page">
      <h1>Benchmark</h1>
      <p className="after-title">The same package updates, checked in different ways. Some are harmful and some only look that way.</p>
      {error && <Failure message={error} onRetry={retry} />}
      {data === undefined && !error && <Loading what="the benchmark" />}
      {data === null && <div className="empty"><h2>No benchmark yet</h2><p>Results appear here once the backend has run one.</p></div>}
      {data && (
        <>
          {data.provenance === 'sample' && backend.kind !== 'sample' && <p className="success">Sample data. These results are made up.</p>}
          <div className="scroll-x" tabIndex={0} role="group" aria-label="Scores">
            <table className="database scores">
              <thead><tr><th scope="col">Method</th><th scope="col">Harmful updates caught</th><th scope="col">False alarms</th><th scope="col">Inconclusive</th></tr></thead>
              <tbody>
                {data.methods.map((m) => {
                  const s = score(data, m.id)
                  return (
                    <tr key={m.id}>
                      <th scope="row"><strong>{m.name}</strong><span>{m.description}</span></th>
                      <td><strong>{s.caught}</strong> of {s.harmful}<Marks n={s.caught} of={s.harmful} /></td>
                      <td><strong>{s.falseAlarms}</strong> of {s.harmless}<Marks n={s.falseAlarms} of={s.harmless} /></td>
                      <td><strong>{s.inconclusive}</strong> of {data.cases.length}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {(['harmful', 'harmless'] as const).map((kind) => (
            <section className="block-section" key={kind}>
              <h2>{kind === 'harmful' ? 'Harmful updates' : 'Harmless updates'}</h2>
              <div className="scroll-x" tabIndex={0} role="group" aria-label={`${kind} cases`}>
                <table className="database cases">
                  <thead><tr><th scope="col">Case</th>{data.methods.map((m) => <th scope="col" key={m.id}>{m.name}</th>)}</tr></thead>
                  <tbody>
                    {data.cases.filter((c) => c.kind === kind).map((c) => (
                      <tr key={c.id}>
                        <th scope="row"><strong>{c.name}</strong><span>{c.description}</span></th>
                        {data.methods.map((m) => {
                          const result = c.results[m.id]
                          const wrong = result === (kind === 'harmful' ? 'clear' : 'flagged')
                          return <td key={m.id}>{RESULT[result]}{wrong && <span className="wrong">{kind === 'harmful' ? 'Missed' : 'False alarm'}</span>}</td>
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
        </>
      )}
    </div>
  )
}
