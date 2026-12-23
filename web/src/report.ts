// The report.json format. The engine writes it; this site only displays it.
// See web/README.md for a description of each field.

export const VERDICTS = ['PASS', 'REVIEW', 'BLOCK', 'INCONCLUSIVE'] as const
export type Verdict = (typeof VERDICTS)[number]
export const VARIANTS = ['baseline', 'candidate', 'ablated'] as const
export type Variant = (typeof VARIANTS)[number]
export const NODE_TYPES = ['account', 'commit', 'file', 'version', 'behavior'] as const
export type NodeType = (typeof NODE_TYPES)[number]

export interface Run {
  id: string
  variant: Variant
  completed: boolean
  behaviorIds: string[]
}
export interface Behavior {
  id: string
  kind: 'file' | 'process' | 'network'
  label: string
  detail: string
  evidenceId: string
}
export interface PatchLine {
  type: 'add' | 'remove' | 'context'
  line: number
  text: string
}
export interface Attribution {
  status: 'isolated' | 'inconclusive' | 'not_run'
  summary: string
  file?: string
  startLine?: number
  endLine?: number
  patch: PatchLine[]
  evidenceId?: string
}
export interface Evidence {
  id: string
  title: string
  detail: string
  source: string
  url?: string
}
export interface TimelineEntry {
  at: string
  title: string
  detail: string
  evidenceId: string
  firstSuspicious?: boolean
}
export interface GraphNode {
  id: string
  type: NodeType
  label: string
  evidenceId: string
  suspicious?: boolean
}
export interface GraphEdge {
  from: string
  to: string
  label: string
  evidenceId: string
}
export interface Report {
  schemaVersion: '0.1'
  provenance: 'sample' | 'recorded'
  generatedAt: string
  subject: { name: string; ecosystem: string; baseline: string; candidate: string }
  verdict: { status: Verdict; headline: string; reasons: string[] }
  behaviors: Behavior[]
  runs: Run[]
  attribution: Attribution
  evidence: Evidence[]
  timeline: TimelineEntry[]
  graph: { nodes: GraphNode[]; edges: GraphEdge[] }
  contributorSignals: { title: string; usual: string; observed: string; evidenceId: string }[]
  narrative: { text: string; model: string; evidenceIds: string[] } | null
  remediation: { action: string; why: string }[]
  limits: string[]
}

export class ReportError extends Error {}

type Obj = Record<string, unknown>

const fail = (path: string, expected: string): never => {
  throw new ReportError(`${path} should be ${expected}.`)
}
const obj = (v: unknown, path: string): Obj =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : fail(path, 'an object')
const list = (v: unknown, path: string): unknown[] => (Array.isArray(v) ? v : fail(path, 'a list'))
const strings = (o: Obj, keys: string[], path: string) => {
  for (const k of keys) if (typeof o[k] !== 'string') fail(`${path}.${k}`, 'text')
}
const oneOf = (v: unknown, options: readonly string[], path: string) => {
  if (!options.includes(v as string)) fail(path, `one of ${options.join(', ')}`)
}
const stringList = (v: unknown, path: string) =>
  list(v, path).forEach((s, i) => typeof s === 'string' || fail(`${path}[${i}]`, 'text'))
const date = (v: unknown, path: string) => {
  if (typeof v !== 'string' || Number.isNaN(Date.parse(v))) fail(path, 'a date')
}

/** Checks an untrusted report. Throws ReportError naming the first bad field. */
export function parseReport(input: unknown): Report {
  const r = obj(input, 'report')
  oneOf(r.schemaVersion, ['0.1'], 'schemaVersion')
  oneOf(r.provenance, ['sample', 'recorded'], 'provenance')
  date(r.generatedAt, 'generatedAt')
  strings(obj(r.subject, 'subject'), ['name', 'ecosystem', 'baseline', 'candidate'], 'subject')

  const verdict = obj(r.verdict, 'verdict')
  oneOf(verdict.status, VERDICTS, 'verdict.status')
  strings(verdict, ['headline'], 'verdict')
  stringList(verdict.reasons, 'verdict.reasons')

  const each = (key: string, keys: string[], source: Obj = r, prefix = '') =>
    list(source[key], prefix + key).map((v, i) => {
      const path = `${prefix}${key}[${i}]`
      const o = obj(v, path)
      strings(o, keys, path)
      return { o, path }
    })
  const ids = (items: { o: Obj; path: string }[]) => {
    const seen = new Set<unknown>()
    for (const { o, path } of items) {
      if (seen.has(o.id)) fail(`${path}.id`, `unique, but "${o.id}" is repeated`)
      seen.add(o.id)
    }
    return seen
  }
  const ref = (known: Set<unknown>, v: unknown, path: string, what: string) => {
    if (!known.has(v)) throw new ReportError(`${path} points to ${what} "${v}", which is not in the report.`)
  }

  const evidence = each('evidence', ['id', 'title', 'detail', 'source'])
  evidence.forEach(({ o, path }) => o.url === undefined || strings(o, ['url'], path))
  const evidenceIds = ids(evidence)
  const cite = (v: unknown, path: string) => ref(evidenceIds, v, path, 'evidence')

  const behaviors = each('behaviors', ['id', 'label', 'detail'])
  behaviors.forEach(({ o, path }) => {
    oneOf(o.kind, ['file', 'process', 'network'], `${path}.kind`)
    cite(o.evidenceId, `${path}.evidenceId`)
  })
  const behaviorIds = ids(behaviors)

  const runs = each('runs', ['id'])
  ids(runs)
  runs.forEach(({ o, path }) => {
    oneOf(o.variant, VARIANTS, `${path}.variant`)
    if (typeof o.completed !== 'boolean') fail(`${path}.completed`, 'true or false')
    list(o.behaviorIds, `${path}.behaviorIds`).forEach((b, i) =>
      ref(behaviorIds, b, `${path}.behaviorIds[${i}]`, 'behavior'),
    )
  })

  const attribution = obj(r.attribution, 'attribution')
  oneOf(attribution.status, ['isolated', 'inconclusive', 'not_run'], 'attribution.status')
  strings(attribution, ['summary'], 'attribution')
  each('patch', ['text'], attribution, 'attribution.').forEach(({ o, path }) => {
    oneOf(o.type, ['add', 'remove', 'context'], `${path}.type`)
    if (typeof o.line !== 'number') fail(`${path}.line`, 'a number')
  })
  if (attribution.evidenceId !== undefined) cite(attribution.evidenceId, 'attribution.evidenceId')
  if (attribution.status === 'isolated') {
    strings(attribution, ['file'], 'attribution')
    for (const k of ['startLine', 'endLine'])
      if (typeof attribution[k] !== 'number') fail(`attribution.${k}`, 'a number')
  }

  each('timeline', ['title', 'detail']).forEach(({ o, path }) => {
    date(o.at, `${path}.at`)
    cite(o.evidenceId, `${path}.evidenceId`)
  })

  const graph = obj(r.graph, 'graph')
  const nodes = each('nodes', ['id', 'label'], graph, 'graph.')
  nodes.forEach(({ o, path }) => {
    oneOf(o.type, NODE_TYPES, `${path}.type`)
    cite(o.evidenceId, `${path}.evidenceId`)
  })
  const nodeIds = ids(nodes)
  each('edges', ['label'], graph, 'graph.').forEach(({ o, path }) => {
    ref(nodeIds, o.from, `${path}.from`, 'node')
    ref(nodeIds, o.to, `${path}.to`, 'node')
    cite(o.evidenceId, `${path}.evidenceId`)
  })

  each('contributorSignals', ['title', 'usual', 'observed']).forEach(({ o, path }) =>
    cite(o.evidenceId, `${path}.evidenceId`),
  )
  if (r.narrative !== null) {
    const n = obj(r.narrative, 'narrative')
    strings(n, ['text', 'model'], 'narrative')
    list(n.evidenceIds, 'narrative.evidenceIds').forEach((e, i) => cite(e, `narrative.evidenceIds[${i}]`))
  }
  each('remediation', ['action', 'why'])
  stringList(r.limits, 'limits')
  return input as Report
}

/** Runs that finished, in order. Unfinished runs never count either way. */
export const finishedRuns = (r: Report, variant: Variant) =>
  r.runs.filter((run) => run.variant === variant && run.completed)

export function tally(r: Report, behaviorId: string, variant: Variant) {
  const runs = finishedRuns(r, variant)
  return { seen: runs.filter((run) => run.behaviorIds.includes(behaviorId)).length, total: runs.length }
}

/** Seen in the new version and in none of the old version's finished runs. */
export function isNew(r: Report, behaviorId: string) {
  const old = tally(r, behaviorId, 'baseline')
  return old.total > 0 && old.seen === 0 && tally(r, behaviorId, 'candidate').seen > 0
}

/** Reports are untrusted, so only plain web links become clickable. */
export function safeUrl(url: string | undefined) {
  if (!url) return undefined
  try {
    return ['https:', 'http:'].includes(new URL(url).protocol) ? url : undefined
  } catch {
    return undefined
  }
}

export async function loadReport(url: string): Promise<Report> {
  const res = await fetch(url)
  if (!res.ok) throw new ReportError(`The report could not be loaded (HTTP ${res.status}).`)
  return parseReport(await res.json())
}
