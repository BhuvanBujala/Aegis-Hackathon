import { SAMPLE_BENCHMARK, SAMPLES } from './samples'
import { BackendError, STAGES, type Backend, type Investigation, type Progress, type Stage, type Summary } from './types'

interface Job { id: string; sampleId: string; startedAt: number; cancelled: boolean }
interface Options { now?: () => number; storage?: Pick<Storage, 'getItem' | 'setItem'> }

const KEY = 'aegis.sample-jobs'
const SECONDS: Record<Stage, number> = { fetch: 1.5, run_old: 3.5, run_new: 3.5, compare: 1, attribute: 3.5, report: 1 }

/** Made-up data that behaves like a backend. It only knows its own packages, so
 *  it can never show invented findings about a real one. */
export function createSampleBackend({ now = Date.now, storage = sessionStorage }: Options = {}): Backend {
  const jobs = (): Job[] => {
    try {
      return JSON.parse(storage.getItem(KEY) ?? '[]')
    } catch {
      return []
    }
  }
  const save = (list: Job[]) => storage.setItem(KEY, JSON.stringify(list))
  const sampleFor = (repository: string) => {
    const found = SAMPLES.find((s) => s.repository === repository)
    if (!found) throw new BackendError('Sample mode only knows its own made-up packages. Connect a backend to check a real repository.', 'refused')
    return found
  }

  // Progress depends only on the start time, so a reload picks up where it was.
  function progressOf(job: Job, hasAttribution: boolean): Progress | null {
    let left = (now() - job.startedAt) / 1000
    const total = { run_old: 10, run_new: 10, attribute: hasAttribution ? 10 : 0 }
    const done = { run_old: 0, run_new: 0, attribute: 0 }
    for (const stage of STAGES) {
      const share = Math.min(1, left / SECONDS[stage])
      if (stage in done) done[stage as keyof typeof done] = Math.floor(share * total[stage as keyof typeof total])
      if (share < 1)
        return { stage, runs: {
          baseline: { done: done.run_old, total: total.run_old },
          candidate: { done: done.run_new, total: total.run_new },
          ablated: { done: done.attribute, total: total.attribute },
        } }
      left -= SECONDS[stage]
    }
    return null
  }

  function fromJob(job: Job): Investigation {
    const { repository, report } = SAMPLES.find((s) => s.id === job.sampleId)!
    const { baseline, candidate } = report.subject
    const progress = job.cancelled ? null : progressOf(job, report.attribution.status !== 'not_run')
    const done = !job.cancelled && !progress
    return {
      id: job.id, repository, baseline, candidate, createdAt: new Date(job.startedAt).toISOString(),
      status: job.cancelled ? 'cancelled' : done ? 'done' : 'running',
      verdict: done ? report.verdict.status : null, headline: done ? report.verdict.headline : null,
      progress, report: done ? report : null, error: null,
    }
  }
  const everything = (): Investigation[] => [
    ...jobs().map(fromJob).reverse(),
    ...SAMPLES.map(({ id, repository, createdAt, report }): Investigation => ({
      id, repository, createdAt, baseline: report.subject.baseline, candidate: report.subject.candidate, status: 'done',
      verdict: report.verdict.status, headline: report.verdict.headline, progress: null, report, error: null,
    })),
    { id: 'imgsize', repository: 'aegis-sample/imgsize-demo', baseline: '1.0.0', candidate: '1.1.0', createdAt: '2026-12-18T08:15:00Z',
      status: 'failed', verdict: null, headline: null, progress: null, report: null,
      error: '1.1.0 could not be installed. It needs Python 3.15, and the container has 3.13.' },
  ]
  const find = (id: string) => {
    const found = everything().find((i) => i.id === id)
    if (!found) throw new BackendError('This investigation does not exist.', 'not_found')
    return found
  }

  return {
    kind: 'sample',
    info: async () => ({ name: 'Sample data', version: '0.1', runOptions: [10], exampleRepositories: SAMPLES.map((s) => s.repository) }),
    listVersions: async (repository) => {
      const { report: { subject, timeline } } = sampleFor(repository)
      const released = (v: string) => timeline.find((t) => t.title === `${v} is released`)!.at
      return [subject.candidate, subject.baseline].map((id) => ({ id, releasedAt: released(id) }))
    },
    listInvestigations: async () =>
      everything().map(({ progress: _p, report: _r, error: _e, ...summary }): Summary => summary),
    getInvestigation: async (id) => find(id),
    startInvestigation: async ({ repository, baseline, candidate }) => {
      const sample = sampleFor(repository)
      const { subject } = sample.report
      if (baseline !== subject.baseline || candidate !== subject.candidate)
        throw new BackendError(`Sample mode can only compare ${subject.baseline} with ${subject.candidate} for this package.`, 'refused')
      const list = jobs()
      const job = { id: `run-${list.length + 1}-${now().toString(36)}`, sampleId: sample.id, startedAt: now(), cancelled: false }
      save([...list, job])
      return fromJob(job)
    },
    cancelInvestigation: async (id) => {
      if (find(id).status === 'running') save(jobs().map((j) => (j.id === id ? { ...j, cancelled: true } : j)))
      return find(id)
    },
    getBenchmark: async () => SAMPLE_BENCHMARK,
  }
}
