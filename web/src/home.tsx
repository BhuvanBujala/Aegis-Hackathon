import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/archivo/wdth.css'
import './style.css'
import { Gel } from './Gel'
import { Header } from './Header'
import { loadReport, type Report } from './report'

function Home() {
  const [report, setReport] = useState<Report>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    loadReport('./report.json').then(setReport, () => setFailed(true))
  }, [])

  return (
    <>
      <Header home="./">
        <nav aria-label="Main">
          <a href="#how">How it works</a>
          <a href="#limits">Limits</a>
          <a href="./investigation/">Example</a>
        </nav>
      </Header>
      <main>
        <section className="hero wrap">
          <h1>See what a package update really does</h1>
          <div className="hero-side">
            <p>
              Aegis installs the old and new versions of an open-source package side by side, many times
              over. It shows you what the new one started doing, and which lines are responsible.
            </p>
            <a className="button primary" href="./investigation/">Open the example investigation</a>
          </div>
          <div className="hero-gel">
            {report && (
              <>
                <p className="sample-note">
                  Sample data: a made-up Python package, {report.subject.name}, updated from{' '}
                  {report.subject.baseline} to {report.subject.candidate}.
                </p>
                <Gel report={report} />
              </>
            )}
            {failed && <p>The example could not be loaded. Reload the page to try again.</p>}
          </div>
        </section>

        <section className="wrap band-section" id="how">
          <h2>How it works</h2>
          <ol className="steps">
            <li>
              <h3>Run both versions</h3>
              <p>Each version is installed repeatedly in a sealed container, with fake credentials and a simulated network. Every file, process and connection is recorded.</p>
            </li>
            <li>
              <h3>Compare the runs</h3>
              <p>Software varies a little every time. Repeating the runs separates that noise from behavior that only the new version shows.</p>
            </li>
            <li>
              <h3>Take the change out</h3>
              <p>Aegis removes the suspect lines and runs again. If the behavior stops, those lines caused it. If it doesn't, the report says the cause is unknown.</p>
            </li>
          </ol>
        </section>

        <section className="wrap band-section">
          <h2>What it adds to a vulnerability scanner</h2>
          <div className="table-scroll" tabIndex={0} role="group" aria-label="Comparison table">
            <table className="compare">
              <thead>
                <tr><th scope="col">Question</th><th scope="col">Typical scanner</th><th scope="col">Aegis</th></tr>
              </thead>
              <tbody>
                <tr><th scope="row">Is there a published vulnerability?</th><td>Yes, its main job</td><td>Shown as context</td></tr>
                <tr><th scope="row">Did the update start doing something new?</th><td>Not usually tested</td><td>Tested by running both versions</td></tr>
                <tr><th scope="row">Which lines caused it?</th><td>Not covered</td><td>Tested by removing them</td></tr>
                <tr><th scope="row">How did the change get in?</th><td>Not covered</td><td>Traced through commits and releases</td></tr>
              </tbody>
            </table>
          </div>
        </section>

        <section className="wrap band-section split" id="limits">
          <h2>What it can't tell you</h2>
          <ul className="plain">
            <li><strong>That a package is safe.</strong> Finding nothing means nothing showed up in these runs. Code can wait, or notice that it is being tested.</li>
            <li><strong>What someone intended.</strong> Unusual contributor activity is context. New people and big refactors look unusual too.</li>
            <li><strong>Anything on an AI's word alone.</strong> Verdicts come from recorded runs and fixed rules. AI-written explanations are labeled.</li>
          </ul>
        </section>
      </main>
      <footer className="wrap">
        <p>Aegis is a hackathon prototype. This page describes the intended design, and the example uses sample data until the testing engine, Sleeper, is connected.</p>
      </footer>
    </>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><Home /></StrictMode>)
