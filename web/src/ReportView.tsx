import type { ReactNode } from 'react'
import { Cite } from './Cite'
import { Gel } from './Gel'
import { Graph } from './Graph'
import { isNew, safeUrl, type Report } from './report'

const VERDICT_TEXT = {
  PASS: 'No rule was triggered. This does not mean the package is safe.',
  REVIEW: 'A person should look at this before updating.',
  BLOCK: "Don't install this version.",
  INCONCLUSIVE: 'The runs did not give a clear answer.',
}
const CAUSE_TITLE = {
  isolated: 'What caused it',
  inconclusive: 'The cause is unknown',
  not_run: 'The cause was not tested',
}

const day = (iso: string) =>
  new Date(iso).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }) + ' UTC'
function download(report: Report) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `aegis-${report.subject.name}-${report.subject.candidate}.json`.replace(/[^\w.-]+/g, '_')
  link.click()
  URL.revokeObjectURL(url)
}

export function ReportView({ report, banner, actions }: { report: Report; banner: boolean; actions?: ReactNode }) {
  const { subject, verdict, attribution: cause, narrative } = report
  const fresh = report.behaviors.filter((b) => isNew(report, b.id))

  return (
    <div className="investigation">
      {banner && report.provenance === 'sample' && (
        <p className="sample-banner"><span className="wrap">Sample data. This package, its accounts and these runs are made up to show how a report looks.</span></p>
      )}
      <section className="wrap verdict">
        <p className="subject">{subject.name}, {subject.baseline} to {subject.candidate} ({subject.ecosystem})</p>
        <h1>{verdict.headline}</h1>
        <div className="verdict-call">
          <strong className={`stamp ${verdict.status.toLowerCase()}`}>{verdict.status}</strong>
          <span>{VERDICT_TEXT[verdict.status]}</span>
        </div>
        <ul className="reasons">{verdict.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
        <div className="button-row">
          {actions}
          <button type="button" className="button" onClick={() => download(report)}>Download report</button>
        </div>
        <nav className="jump" aria-label="In this report">
          <a href="#changed">What changed</a><a href="#cause">Cause</a><a href="#history">History</a>
          <a href="#connections">Connections</a><a href="#next">What to do</a><a href="#evidence">Evidence</a>
        </nav>
      </section>

      <section className="wrap band-section" id="changed">
        <h2>What changed</h2>
        <Gel report={report} />
        {fresh.length ? (
          <dl className="notes">
            {fresh.map((b) => (
              <div key={b.id}><dt>{b.label}</dt><dd>{b.detail} <Cite report={report} id={b.evidenceId} /></dd></div>
            ))}
          </dl>
        ) : (
          <p className="nothing-new">No behavior was seen only in {subject.candidate}. That covers these runs, and does not mean the package is safe.</p>
        )}
      </section>

      <section className="wrap band-section split" id="cause">
        <div>
          <h2>{CAUSE_TITLE[cause.status]}</h2>
          <p>{cause.summary}</p>
          {cause.evidenceId && <p><Cite report={report} id={cause.evidenceId} /></p>}
        </div>
        {cause.patch.length > 0 && (
          <figure className="patch">
            <figcaption>{cause.file ?? 'Changed lines'}</figcaption>
            <pre tabIndex={0}>
              {cause.patch.map((l, i) => (
                <code key={i} className={l.type}>
                  <span className="line-no">{l.line}</span>
                  <span className="sign">{{ add: '+', remove: '-', context: ' ' }[l.type]}</span>
                  {l.text + '\n'}
                </code>
              ))}
            </pre>
          </figure>
        )}
      </section>

      <section className="wrap band-section split" id="history">
        <h2>{fresh.length ? 'How it got in' : 'History'}</h2>
        <ol className="timeline">
          {report.timeline.map((t, i) => (
            <li key={i} className={t.firstSuspicious ? 'first' : undefined}>
              <time dateTime={t.at}>{day(t.at)}</time>
              <h3>{t.title}</h3>
              <p>{t.detail} <Cite report={report} id={t.evidenceId} /></p>
              {t.firstSuspicious && <p className="new-tag">Earliest version tested that shows the new behavior</p>}
            </li>
          ))}
        </ol>
      </section>

      <section className="wrap band-section" id="connections">
        <h2>How the evidence connects</h2>
        <Graph report={report} />
      </section>

      {report.contributorSignals.length > 0 && (
        <section className="wrap band-section split">
          <div>
            <h2>Contributor activity</h2>
            <p>Context only. These signals did not affect the verdict, and unusual activity is often harmless.</p>
          </div>
          <dl className="signals">
            {report.contributorSignals.map((s) => (
              <div key={s.title}>
                <dt>{s.title}</dt>
                <dd>This time: {s.observed}</dd>
                <dd>Before: {s.usual}</dd>
                <dd><Cite report={report} id={s.evidenceId} /></dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {narrative && (
        <section className="wrap band-section split">
          <div>
            <h2>Possible explanation</h2>
            <p>Written by AI. It is a hypothesis and did not affect the verdict.</p>
          </div>
          <div className="ai">
            <p>{narrative.text}</p>
            <p className="ai-meta">
              Model: {narrative.model}. Based on:{' '}
              {narrative.evidenceIds.map((id, i) => <span key={id}>{i > 0 && ', '}<Cite report={report} id={id} /></span>)}
            </p>
          </div>
        </section>
      )}

      <section className="wrap band-section split" id="next">
        <h2>What to do</h2>
        <ul className="plain">{report.remediation.map((r) => <li key={r.action}><strong>{r.action}.</strong> {r.why}</li>)}</ul>
      </section>
      <section className="wrap band-section split">
        <h2>What this didn't cover</h2>
        <ul className="plain">{report.limits.map((l) => <li key={l}>{l}</li>)}</ul>
      </section>
      <section className="wrap band-section split" id="evidence">
        <h2>Evidence</h2>
        <ul className="plain evidence">
          {report.evidence.map((e) => {
            const url = safeUrl(e.url)
            return (
              <li key={e.id} id={`evidence-${e.id}`}>
                <strong>{e.title}.</strong> {e.detail}
                <code>{url ? <a href={url} rel="noreferrer">{e.source}</a> : e.source}</code>
              </li>
            )
          })}
        </ul>
      </section>
      <footer className="wrap"><p>Report created {day(report.generatedAt)}.</p></footer>
    </div>
  )
}
