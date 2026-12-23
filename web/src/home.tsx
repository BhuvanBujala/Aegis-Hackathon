import { ArrowRight, Scissors, Undo2 } from 'lucide-react'
import { StrictMode, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/anybody/wdth.css'
import '@fontsource-variable/special-gothic/wdth.css'
import './style.css'
import './home.css'
import { SAMPLES } from './backend/samples'
import { Canvas } from './graph/Canvas'
import { stoppedNodes, traceBack, TYPE_NAME } from './graph/model'
import { Answers } from './home/Answers'
import { Ask } from './home/Ask'
import { Film } from './home/Film'
import { Finish } from './home/Finish'
import { Judge } from './home/Judge'
import { Story } from './home/Story'
import { Why } from './home/Why'

const { id, report } = SAMPLES[0]
const linkTo = (sample: string) => `./app/?investigation=${sample}`
const STOPPED = stoppedNodes(report)
const { startLine, endLine } = report.attribution
const LINES = `lines ${startLine} to ${endLine}`

function Explore() {
  const [selected, select] = useState<string>()
  const [removed, setRemoved] = useState(false)
  const node = report.graph.nodes.find((n) => n.id === selected)
  const lit = useMemo(() => (selected ? traceBack(report.graph, selected) : undefined), [selected])
  return (
    <section className="explore" id="graph">
      <div className="wrap explore-head">
        <div><h2>See how it knows</h2><p>Every line is something Aegis recorded. Remove the suspect code and watch the harm stop.</p></div>
        <button type="button" className={removed ? 'button' : 'button primary'} aria-pressed={removed} onClick={() => setRemoved(!removed)}>{removed ? <Undo2 /> : <Scissors />}{removed ? `Put ${LINES} back` : `Remove ${LINES}`}</button>
      </div>
      <div className="explore-graph">
        <Canvas report={report} selected={selected} onSelect={select} lit={lit} stopped={removed ? STOPPED : undefined} />
        <div className="graph-note" aria-live="polite">
          {node ? <><strong>{TYPE_NAME[node.type]} {node.label}</strong><span>{report.evidence.find((e) => e.id === node.evidenceId)!.detail}</span></> : <><strong>Drag anything, or select it to trace it back</strong><span>Sample data. {report.subject.name} is a made-up package.</span></>}
          <a href={linkTo(id)}>Open it in the app<ArrowRight aria-hidden /></a>
        </div>
      </div>
    </section>
  )
}

function Home() {
  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <main>
        <Film />
        <Why />
        <Story />
        <Explore />
        <Judge />
        <Answers />
        <Ask />
      </main>
      <Finish />
    </>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><Home /></StrictMode>)
