// Checks for everything a backend can send. Reports are checked in ../report.ts.

import { parseReport, VERDICTS } from '../report'
import { count, date, fail, list, obj, oneOf, stringList, strings } from '../validate'
import { isActive, STAGES, STATUSES, type BackendInfo, type Benchmark, type Investigation, type PackageVersion, type Summary } from './types'

export function parseInfo(v: unknown): BackendInfo {
  const o = obj(v, 'info')
  strings(o, ['name', 'version'], 'info')
  stringList(o.exampleRepositories, 'info.exampleRepositories')
  const options = list(o.runOptions, 'info.runOptions')
  if (!options.length) fail('info.runOptions', 'a list with at least one number')
  options.forEach((n, i) => count(n, `info.runOptions[${i}]`))
  return v as BackendInfo
}

export const parseVersions = (v: unknown): PackageVersion[] =>
  list(obj(v, 'response').versions, 'versions').map((item, i) => {
    const o = obj(item, `versions[${i}]`)
    strings(o, ['id'], `versions[${i}]`)
    date(o.releasedAt, `versions[${i}].releasedAt`)
    return item as PackageVersion
  })

export function parseSummary(v: unknown, path = 'investigation'): Summary {
  const o = obj(v, path)
  strings(o, ['id', 'repository', 'baseline', 'candidate'], path)
  oneOf(o.status, STATUSES, `${path}.status`)
  date(o.createdAt, `${path}.createdAt`)
  if (o.verdict !== null) oneOf(o.verdict, VERDICTS, `${path}.verdict`)
  if (o.headline !== null) strings(o, ['headline'], path)
  if (o.status === 'done' && o.verdict === null) fail(`${path}.verdict`, 'set when the status is done')
  return v as Summary
}

export const parseSummaries = (v: unknown) =>
  list(obj(v, 'response').investigations, 'investigations').map((s, i) => parseSummary(s, `investigations[${i}]`))

export function parseInvestigation(v: unknown): Investigation {
  const summary = parseSummary(v)
  const o = v as unknown as Record<string, unknown>
  if (isActive(summary.status)) {
    const p = obj(o.progress, 'investigation.progress')
    oneOf(p.stage, STAGES, 'investigation.progress.stage')
    const runs = obj(p.runs, 'investigation.progress.runs')
    for (const k of ['baseline', 'candidate', 'ablated']) {
      const path = `investigation.progress.runs.${k}`
      const c = obj(runs[k], path)
      count(c.done, `${path}.done`)
      count(c.total, `${path}.total`)
    }
  }
  if (summary.status === 'done') {
    const report = parseReport(o.report)
    if (report.verdict.status !== summary.verdict) fail('investigation.verdict', 'the same as the verdict in its report')
  }
  if (summary.status === 'failed') strings(o, ['error'], 'investigation')
  return v as Investigation
}

export function parseBenchmark(v: unknown): Benchmark {
  const o = obj(v, 'benchmark')
  oneOf(o.provenance, ['sample', 'recorded'], 'benchmark.provenance')
  const methods = list(o.methods, 'benchmark.methods').map((m, i) => {
    strings(obj(m, `methods[${i}]`), ['id', 'name', 'description'], `methods[${i}]`)
    return (m as { id: string }).id
  })
  list(o.cases, 'benchmark.cases').forEach((c, i) => {
    const path = `cases[${i}]`
    const item = obj(c, path)
    strings(item, ['id', 'name', 'description'], path)
    oneOf(item.kind, ['harmful', 'harmless'], `${path}.kind`)
    const results = obj(item.results, `${path}.results`)
    methods.forEach((m) => oneOf(results[m], ['flagged', 'clear', 'inconclusive'], `${path}.results.${m}`))
  })
  return v as Benchmark
}
