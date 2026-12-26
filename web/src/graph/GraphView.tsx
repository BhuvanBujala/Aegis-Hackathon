import { ArrowLeft, ArrowRight, Eye, EyeOff, Pause, Play, Route, Scissors, Search, Undo2, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { framed } from '../app/framed'
import { NODE_ICON } from '../icons'
import { useCalm } from '../motion'
import { isNew, NODE_TYPES, safeUrl, tally, type NodeType, type Report } from '../report'
import { Canvas } from './Canvas'
import { canRemoveChange, stoppedNodes, traceBack, TYPE_NAME, TYPE_PLURAL } from './model'
import { beats, delays, stay } from './story'

/** The graph, with a panel to inspect it and a strip of dated events. */
export function GraphView({ report }: { report: Report }) {
  const { nodes, edges } = report.graph
  const [selected, select] = useState<string>()
  const [tracing, setTracing] = useState(false)
  const [removed, setRemoved] = useState(false)
  const [offTypes, setOffTypes] = useState<Set<NodeType>>(new Set())
  const [onlySuspicious, setOnlySuspicious] = useState(false)
  const [search, setSearch] = useState('')
  // The story: which step it is at, and whether it goes on by itself
  const calm = useCalm(), [step, setStep] = useState<number | null>(null), [running, setRunning] = useState(false), strip = useRef<HTMLOListElement>(null), side = useRef<HTMLElement>(null)
  const story = useMemo(() => beats(report), [report]), when = useMemo(() => delays(report, story), [report, story]), beat = step === null ? undefined : story[step], end = step === story.length - 1
  const tell = () => { select(undefined); setTracing(false); setRemoved(false); setOffTypes(new Set()); setOnlySuspicious(false); setSearch(''); setStep(0); setRunning(!calm) }
  useEffect(() => {
    if (!beat || !running) return
    if (end) return setRunning(false)
    const t = setTimeout(() => setStep((s) => (s === null ? s : s + 1)), stay(beat))
    return () => clearTimeout(t)
  }, [beat, running, end])
  // On a small screen the graph is further down
  const telling = !!beat
  useEffect(() => { if (telling && innerWidth <= 1080) side.current?.scrollIntoView?.({ block: 'start', behavior: calm ? 'auto' : 'smooth' }) }, [telling, calm])
  useEffect(() => { const li = beat?.event === undefined ? undefined : strip.current?.children[beat.event] as HTMLElement | undefined; if (li && strip.current) strip.current.scrollTo?.({ left: li.offsetLeft - 40, behavior: calm ? 'auto' : 'smooth' }) }, [beat, calm])

  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes])
  const stopped = useMemo(() => (removed ? stoppedNodes(report) : new Set<string>()), [removed, report])
  const hidden = useMemo(() => {
    const accounts = new Set(edges.filter((e) => byId.get(e.to)?.suspicious).map((e) => e.from))
    return new Set(nodes.filter((n) => offTypes.has(n.type) || (onlySuspicious && !n.suspicious && !(n.type === 'account' && accounts.has(n.id)))).map((n) => n.id))
  }, [nodes, edges, byId, offTypes, onlySuspicious])
  const early = useMemo(() => new Set(step === null ? [] : story.slice(step + 1).flatMap((b) => b.nodes)), [story, step])
  const query = search.trim().toLowerCase()
  const matches = query ? new Set(nodes.filter((n) => n.label.toLowerCase().includes(query)).map((n) => n.id)) : undefined
  const node = selected ? byId.get(selected) : undefined
  const lit = tracing && node ? traceBack(report.graph, node.id) : !node ? matches : undefined

  const choose = (id?: string) => { if (id) setStep(null); select(id); setTracing(false) }
  const toggleType = (t: NodeType) => setOffTypes((old) => { const next = new Set(old); next.has(t) ? next.delete(t) : next.add(t); return next })
  const { startLine, endLine } = report.attribution
  const types = NODE_TYPES.filter((t) => nodes.some((n) => n.type === t))
  const hasSuspicious = nodes.some((n) => n.suspicious)

  if (!nodes.length) return <p className="page">This report has no link graph.</p>
  return (
    <div className={beat ? 'graph-view told' : 'graph-view'}>
      <div className="graph-bar">
        <div className="chips" role="group" aria-label="Show or hide">
          {types.map((t) => {
            const Icon = NODE_ICON[t]
            return <button key={t} type="button" aria-pressed={!offTypes.has(t)} onClick={() => toggleType(t)}><Icon />{TYPE_PLURAL[t]}</button>
          })}
        </div>
        <button type="button" className="button small" onClick={beat ? () => setStep(null) : tell}>{beat ? <X /> : <Play />}{beat ? 'Close the story' : 'Play the story'}</button>
        {hasSuspicious && <button type="button" className="button small" aria-pressed={onlySuspicious} onClick={() => setOnlySuspicious(!onlySuspicious)}>{onlySuspicious ? <Eye /> : <EyeOff />}{onlySuspicious ? 'Show everything' : 'Hide normal activity'}</button>}
        {canRemoveChange(report) && (
          <button type="button" className={removed ? 'button small' : 'button small primary'} aria-pressed={removed} onClick={() => setRemoved(!removed)}>
            {removed ? <Undo2 /> : <Scissors />}{removed ? `Put lines ${startLine} to ${endLine} back` : `Remove lines ${startLine} to ${endLine}`}
          </button>
        )}
      </div>
      <div className="graph-main">
        <Canvas report={report} selected={selected} onSelect={choose} lit={beat ? (beat.focus.length ? new Set(beat.focus) : undefined) : lit} hidden={beat ? early : hidden} stopped={stopped} story={beat && { focus: beat.focus, delays: when, calm }} wheelZoom={!framed} />
        {removed && <p className="canvas-note" role="status">Without these lines, {[...stopped].filter((id) => byId.get(id)?.type === 'behavior').map((id) => `"${byId.get(id)!.label}"`).join(' and ') || 'nothing'} stopped in every run.</p>}
      </div>
      <aside ref={side} className="inspector" aria-label={beat ? 'Story' : 'Inspector'}>
        {beat ? (
          <div className="telling-note">
            <div role="status" key={step}>{beat.at && <time dateTime={beat.at}>{new Date(beat.at).toLocaleString('en-US', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'UTC' })}</time>}<strong>{beat.title}</strong>{beat.detail && <p>{beat.detail}</p>}</div>
            <div className="button-row">
              {!end && !calm && <button type="button" className="button small" onClick={() => setRunning(!running)}>{running ? <Pause /> : <Play />}{running ? 'Pause' : 'Go on'}</button>}
              {end ? <button type="button" className="button small" onClick={tell}><Play />Play it again</button> : <button type="button" className="button small" onClick={() => setStep(step! + 1)}>Next</button>}
            </div>
            <progress max={story.length - 1} value={step!} aria-label="How far the story is" />
          </div>
        ) : node ? <Details key={node.id} report={report} id={node.id} tracing={tracing} onTrace={() => setTracing(!tracing)} onSelect={choose} /> : (
          <>
            <h2>Everything in this graph</h2>
            <label className="search"><Search aria-hidden /><span className="sr-only">Find in the graph</span><input type="search" placeholder="Find in the graph" value={search} onChange={(e) => setSearch(e.target.value)} /></label>
            {types.map((t) => {
              const shown = nodes.filter((n) => n.type === t && (!matches || matches.has(n.id)))
              const Icon = NODE_ICON[t]
              return shown.length > 0 && (
                <details key={t} open><summary>{TYPE_PLURAL[t]} <span>{shown.length}</span></summary>
                  <ul className="outline">{shown.map((n) => <li key={n.id}><button type="button" className={n.suspicious ? 'hot' : undefined} onClick={() => choose(n.id)}><Icon />{n.label}</button></li>)}</ul>
                </details>
              )
            })}
            {matches?.size === 0 && <p>Nothing matches "{search.trim()}".</p>}
          </>
        )}
      </aside>
      <ol ref={strip} className="event-strip" aria-label="Timeline">
        {report.timeline.map((t, i) => {
          const target = nodes.find((n) => n.evidenceId === t.evidenceId && n.type !== 'account')
          return (
            <li key={i} className={beat?.event === i ? 'told' : undefined}>
              <button type="button" disabled={!target} aria-pressed={!!target && target.id === selected} className={t.firstSuspicious ? 'hot' : undefined} onClick={() => choose(target?.id)}>
                <time dateTime={t.at}>{new Date(t.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })}</time>{t.title}
              </button>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

function Details({ report, id, tracing, onTrace, onSelect }: { report: Report; id: string; tracing: boolean; onTrace: () => void; onSelect: (id?: string) => void }) {
  const { nodes, edges } = report.graph
  const node = nodes.find((n) => n.id === id)!
  const Icon = NODE_ICON[node.type]
  const evidence = report.evidence.find((e) => e.id === node.evidenceId)!
  const url = safeUrl(evidence.url)
  const behavior = report.behaviors.find((b) => b.id === node.behaviorId)
  const incoming = edges.filter((e) => e.to === id)
  const outgoing = edges.filter((e) => e.from === id)
  const row = (variant: 'baseline' | 'candidate' | 'ablated', label: string) => {
    const { seen, total } = tally(report, behavior!.id, variant)
    return total > 0 && <div><dt>{label}</dt><dd>{seen} of {total} runs</dd></div>
  }
  const links = (list: typeof edges, end: 'from' | 'to') => (
    <ul className="outline">
      {list.map((e, i) => {
        const other = nodes.find((n) => n.id === e[end])!
        const OtherIcon = NODE_ICON[other.type]
        return <li key={i}><button type="button" className={other.suspicious ? 'hot' : undefined} onClick={() => onSelect(other.id)}><OtherIcon />{other.label}<span>{e.label}</span></button></li>
      })}
    </ul>
  )
  return (
    <>
      <div className="inspector-head">
        <span className={node.suspicious ? 'entity hot' : 'entity'}><Icon /></span>
        <h2>{node.label}</h2>
        <button type="button" className="icon-button" aria-label="Close details" onClick={() => onSelect(undefined)}><X /></button>
      </div>
      <dl className="props">
        <div><dt>Type</dt><dd>{TYPE_NAME[node.type]}</dd></div>
        <div><dt>Status</dt><dd>{node.suspicious ? (behavior && isNew(report, behavior.id) ? `New in ${report.subject.candidate}` : 'On the suspicious path') : 'Nothing unusual'}</dd></div>
        {behavior && <>{row('baseline', report.subject.baseline)}{row('candidate', report.subject.candidate)}{row('ablated', 'Lines removed')}</>}
      </dl>
      {behavior && <p>{behavior.detail}</p>}
      {incoming.length > 0 && <button type="button" className="button small" aria-pressed={tracing} onClick={onTrace}><Route />{tracing ? 'Stop tracing' : 'Trace to origin'}</button>}
      {incoming.length > 0 && <section><h3><ArrowLeft aria-hidden />Comes from</h3>{links(incoming, 'from')}</section>}
      {outgoing.length > 0 && <section><h3><ArrowRight aria-hidden />Leads to</h3>{links(outgoing, 'to')}</section>}
      <section><h3>Evidence</h3><p><strong>{evidence.title}.</strong> {evidence.detail}</p><code>{url ? <a href={url} rel="noreferrer">{evidence.source}</a> : evidence.source}</code></section>
    </>
  )
}
