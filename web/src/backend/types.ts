// The only thing the screens know about a backend. To connect a new one, write
// an object with this shape and return it from createBackend in ./index.ts.

import type { Report, Verdict } from '../report'

export const STATUSES = ['queued', 'running', 'done', 'failed', 'cancelled'] as const
export type Status = (typeof STATUSES)[number]
export const STAGES = ['fetch', 'run_old', 'run_new', 'compare', 'attribute', 'report'] as const
export type Stage = (typeof STAGES)[number]

export interface BackendInfo {
  name: string
  version: string
  /** Choices for how many times each version is run. */
  runOptions: number[]
  /** Offered as one-click choices on the new investigation form. May be empty. */
  exampleRepositories: string[]
}
export interface PackageVersion {
  id: string
  releasedAt: string
}
export interface NewInvestigation {
  /** Always "owner/name". */
  repository: string
  baseline: string
  candidate: string
  runs: number
}
export interface Summary {
  id: string
  repository: string
  baseline: string
  candidate: string
  status: Status
  createdAt: string
  verdict: Verdict | null
  headline: string | null
}
export interface RunCount {
  done: number
  total: number
}
export interface Progress {
  stage: Stage
  runs: { baseline: RunCount; candidate: RunCount; ablated: RunCount }
}
export interface Investigation extends Summary {
  /** Set while queued or running. */
  progress: Progress | null
  /** Set when done. */
  report: Report | null
  /** Set when failed: what went wrong, in words a user can act on. */
  error: string | null
}
export interface Benchmark {
  provenance: 'sample' | 'recorded'
  methods: { id: string; name: string; description: string }[]
  cases: {
    id: string
    name: string
    description: string
    kind: 'harmful' | 'harmless'
    results: Record<string, 'flagged' | 'clear' | 'inconclusive'>
  }[]
}

export interface Backend {
  kind: 'sample' | 'http'
  info(signal?: AbortSignal): Promise<BackendInfo>
  /** Newest first. */
  listVersions(repository: string, signal?: AbortSignal): Promise<PackageVersion[]>
  /** Newest first. */
  listInvestigations(signal?: AbortSignal): Promise<Summary[]>
  getInvestigation(id: string, signal?: AbortSignal): Promise<Investigation>
  startInvestigation(request: NewInvestigation): Promise<Investigation>
  cancelInvestigation(id: string): Promise<Investigation>
  /** null when no benchmark has been run. */
  getBenchmark(signal?: AbortSignal): Promise<Benchmark | null>
}

/** An error whose message is safe and useful to show. */
export class BackendError extends Error {
  constructor(message: string, readonly code: 'not_found' | 'refused' | 'unreachable' | 'bad_response') {
    super(message)
  }
}

export const isActive = (s: Status) => s === 'queued' || s === 'running'

/** Accepts "owner/name" or a GitHub link. Returns "owner/name", or undefined. */
export function parseRepository(input: string) {
  const m =
    /^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w-]+)\/([\w.-]+?)(?:\.git)?(?:[/?#].*)?$/i.exec(input.trim()) ??
    /^([\w-]+)\/([\w.-]+)$/.exec(input.trim())
  return m && !/^\.+$/.test(m[2]) ? `${m[1]}/${m[2]}` : undefined
}
