import { Check, Copy, Download, FileText, Waypoints } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { adviceFor, summaryOf } from './advice'
import { Cite } from './Cite'
import { canRemoveChange } from './graph/model'
import { GraphView } from './graph/GraphView'
import { VerdictTag } from './icons'
import { Matrix } from './Matrix'
import { Patch } from './Patch'
import { isNew, safeUrl, type Report } from './report'

const VERDICT_TEXT = {
  PASS: 'No rule was triggered. This does not mean the package is safe.',
  REVIEW: 'A person should look at this before updating.',
  BLOCK: "Don't install this version.",
  INCONCLUSIVE: 'The runs did not give a clear answer.',
}
const CAUSE_TITLE = { isolated: 'What caused it', inconclusive: 'The cause is unknown', not_run: 'The cause was not tested' }

const day = (iso: string) => new Date(iso).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }) + ' UTC'

function download(report: Report, blob: Blob, extension: 'json' | 'pdf') {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `aegis-${report.subject.name}-${report.subject.candidate}.${extension}`.replace(/[^\w.-]+/g, '_')
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

/** Copies text and says so. If the browser refuses, it says that too. */
function CopyButton({ text, label, small }: { text: () => string; label: string; small?: boolean }) {
  const [state, setState] = useState<'done' | 'failed'>()
  useEffect(() => {
    if (!state) return
    const t = setTimeout(() => setState(undefined), 2200)
    return () => clearTimeout(t)
  }, [state])
  const copy = async () => { try { await navigator.clipboard.writeText(text()); setState('done') } catch { setState('failed') } }
  return <button type="button" className={small ? 'button small' : 'button'} onClick={copy}>{state === 'done' ? <Check /> : <Copy />}<span aria-live="polite">{state === 'done' ? 'Copied' : state === 'failed' ? 'Copying was blocked' : label}</span></button>
}

/** The first thing on the page: what to do about it. */
function Decision({ report }: { report: Report }) {
  const { command, installed, exposed } = adviceFor(report), { subject } = report
  return (
    <section className={`decision ${report.verdict.status.toLowerCase()}`} id="next" aria-labelledby="next-title">
      <div>
        <h2 id="next-title">What to do</h2>
        <ul>{report.remediation.map((r) => <li key={r.action}><strong>{r.action}</strong><span>{r.why}</span></li>)}</ul>
        {command && <div className="command"><code>{command}</code><CopyButton small label="Copy" text={() => command} /></div>}
      </div>
      {installed.length > 0 && (
        <div className="already">
          <h2>Already installed {subject.candidate}?</h2>
          {exposed.length > 0 && <p>It could have read your {exposed.join(', ')}. Treat them as stolen.</p>}
          <ol>{installed.map((step) => <li key={step}>{step}</li>)}</ol>
        </div>
      )}
    </section>
  )
}

export function ReportView({ report, banner, actions, view = 'graph', onView }: { report: Report; banner: boolean; actions?: ReactNode; view?: string; onView?: (view: 'graph' | 'report') => void }) {
  const { subject, verdict } = report
  const [pdfState, setPdfState] = useState<'preparing' | 'failed'>()
  const showGraph = view !== 'report'

  const downloadJson = () => download(report, new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }), 'json')
  const downloadPdf = async () => {
    setPdfState('preparing')
    try {
      const { createReportPdf } = await import('./reportPdf')
      download(report, await createReportPdf(report), 'pdf')
      setPdfState(undefined)
    } catch {
      setPdfState('failed')
    }
  }

  return (
    <div className={showGraph ? 'workspace fill' : 'workspace'}>
      <header className={`case-head ${verdict.status.toLowerCase()}`}>
        {banner && report.provenance === 'sample' && <p className="sample-line">Sample data. This package, its accounts and these runs are made up.</p>}
        <div className="case-title">
          <VerdictTag verdict={verdict.status} />
          <div><h1>{verdict.headline}</h1><p>{subject.name}, {subject.baseline} to {subject.candidate}. {VERDICT_TEXT[verdict.status]}</p></div>
        </div>
        <div className="case-bar">
          <div className="tabs" role="group" aria-label="View">
            <button type="button" aria-pressed={showGraph} onClick={() => onView?.('graph')}><Waypoints />Graph</button>
            <button type="button" aria-pressed={!showGraph} onClick={() => onView?.('report')}><FileText />Report</button>
          </div>
          <div className="button-row">
            {actions}
            <CopyButton small label="Copy summary" text={() => summaryOf(report)} />
            <button type="button" className="button small" onClick={downloadJson}><Download />Download JSON</button>
            <button type="button" className="button small" disabled={pdfState === 'preparing'} onClick={downloadPdf}>
              <Download /><span aria-live="polite">{pdfState === 'preparing' ? 'Preparing PDF' : 'Download PDF'}</span>
            </button>
          </div>
        </div>
        {pdfState === 'failed' && <p className="error" role="alert">The PDF couldn't be generated. Try Download PDF again.</p>}
      </header>
      {showGraph ? <GraphView report={report} /> : <Document report={report} />}
    </div>
  )
}

const Toggle = ({ title, id, children }: { title: string; id: string; children: ReactNode }) => (
  <details className="block" open id={id}><summary><h2>{title}</h2></summary><div className="block-body">{children}</div></details>
)

function EvidenceList({ entries }: { entries: Report['evidence'] }) {
  return <ul className="plain evidence">
    {entries.map(entry => {
      const url = safeUrl(entry.url)
      return (
        <li key={entry.id} id={`evidence-${entry.id}`}>
          <strong>{entry.title}.</strong> {entry.detail}
          <code>{url ? <a href={url} rel="noreferrer">{entry.source}</a> : entry.source}</code>
        </li>
      )
    })}
  </ul>
}

export function Document({ report }: { report: Report }) {
  const { subject, verdict, attribution: cause, narrative } = report
  const [removed, setRemoved] = useState(false)
  const fresh = report.behaviors.filter((b) => isNew(report, b.id))
  const publicEvidence = report.evidence.filter(entry => entry.id.startsWith('osint-'))
  const runEvidence = report.evidence.filter(entry => !entry.id.startsWith('osint-'))
  const lines = `lines ${cause.startLine} to ${cause.endLine}`

  // A link to evidence has to work even when that block is closed.
  useEffect(() => {
    const reveal = (event?: Event) => {
      const target = location.hash.startsWith('#') && document.getElementById(decodeURIComponent(location.hash.slice(1)))
      const block = target && target.closest('details')
      if (block && !block.open) { block.open = true; target.scrollIntoView() }
      // The report is drawn after the browser looked for the link's target, so go there now
      else if (!event && target) target.scrollIntoView()
    }
    reveal()
    addEventListener('hashchange', reveal)
    return () => removeEventListener('hashchange', reveal)
  }, [])

  return (
    <article className="document">
      <Decision report={report} />
      <dl className="props">
        <div><dt>Verdict</dt><dd><VerdictTag verdict={verdict.status} /></dd></div>
        <div><dt>Package</dt><dd>{subject.name} ({subject.ecosystem})</dd></div>
        <div><dt>Trusted version</dt><dd>{subject.baseline}</dd></div>
        <div><dt>New version</dt><dd>{subject.candidate}</dd></div>
        <div><dt>Report created</dt><dd>{day(report.generatedAt)}</dd></div>
      </dl>
      <ul className="reasons">{verdict.reasons.map((r) => <li key={r}>{r}</li>)}</ul>

      <Toggle title="What changed" id="changed">
        <Matrix report={report} removed={removed} />
        {fresh.length ? (
          <dl className="notes">{fresh.map((b) => <div key={b.id}><dt>{b.label}</dt><dd>{b.detail} <Cite report={report} id={b.evidenceId} /></dd></div>)}</dl>
        ) : <p className="callout">No behavior was seen only in {subject.candidate}. That covers these runs, and does not mean the package is safe.</p>}
      </Toggle>

      <Toggle title={CAUSE_TITLE[cause.status]} id="cause">
        <p>{cause.summary} {cause.evidenceId && <Cite report={report} id={cause.evidenceId} />}</p>
        {cause.patch.length > 0 && <Patch cause={cause} removed={removed} />}
        {canRemoveChange(report) && <button type="button" className="button primary" aria-pressed={removed} onClick={() => setRemoved(!removed)}>{removed ? `Put ${lines} back` : `Remove ${lines} of ${cause.file}`}</button>}
      </Toggle>

      <Toggle title="History" id="history">
        <ol className="timeline">
          {report.timeline.map((t, i) => (
            <li key={i} className={t.firstSuspicious ? 'hot' : undefined}>
              <time dateTime={t.at}>{day(t.at)}</time><h3>{t.title}</h3>
              <p>{t.detail} <Cite report={report} id={t.evidenceId} /></p>
              {t.firstSuspicious && <p className="new-tag">Earliest version tested that shows the new behavior</p>}
            </li>
          ))}
        </ol>
      </Toggle>

      {report.contributorSignals.length > 0 && (
        <Toggle title="Contributor activity" id="contributors">
          <p>Context only. These signals did not affect the verdict, and unusual activity is often harmless.</p>
          <div className="scroll-x" tabIndex={0} role="group" aria-label="Contributor activity"><table className="database">
            <thead><tr><th scope="col">Signal</th><th scope="col">This time</th><th scope="col">Before</th><th scope="col">Source</th></tr></thead>
            <tbody>{report.contributorSignals.map((s) => <tr key={s.title}><th scope="row">{s.title}</th><td>{s.observed}</td><td>{s.usual}</td><td><Cite report={report} id={s.evidenceId} /></td></tr>)}</tbody>
          </table></div>
        </Toggle>
      )}

      {narrative && (
        <Toggle title="Possible explanation" id="explanation">
          <div className="callout ai">
            <p><strong>Written by AI.</strong> It is a hypothesis and did not affect the verdict.</p>
            <p>{narrative.text}</p>
            <p className="quiet">Model: {narrative.model}. Based on: {narrative.evidenceIds.map((id, i) => <span key={id}>{i > 0 && ', '}<Cite report={report} id={id} /></span>)}</p>
          </div>
        </Toggle>
      )}

      <Toggle title="What this didn't cover" id="limits"><ul className="plain">{report.limits.map((l) => <li key={l}>{l}</li>)}</ul></Toggle>
      {publicEvidence.length > 0 && <Toggle title="Public release evidence" id="release-evidence"><EvidenceList entries={publicEvidence} /></Toggle>}
      <Toggle title="Evidence" id="evidence"><EvidenceList entries={runEvidence} /></Toggle>
    </article>
  )
}
