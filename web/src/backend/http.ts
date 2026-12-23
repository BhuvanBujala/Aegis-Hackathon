import { ReportError } from '../validate'
import { parseBenchmark, parseInfo, parseInvestigation, parseSummaries, parseVersions } from './parse'
import { BackendError, type Backend } from './types'

const TIMEOUT_MS = 20_000

/** Talks to a server that follows web/API.md. */
export function createHttpBackend(baseUrl: string): Backend {
  const base = baseUrl.replace(/\/+$/, '')

  async function call<T>(path: string, parse: (v: unknown) => T, init: RequestInit = {}): Promise<T> {
    const timeout = AbortSignal.timeout(TIMEOUT_MS)
    let res: Response
    try {
      res = await fetch(base + path, {
        ...init,
        headers: { Accept: 'application/json', ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
        signal: init.signal ? AbortSignal.any([init.signal, timeout]) : timeout,
      })
    } catch (e) {
      if (init.signal?.aborted) throw e
      throw new BackendError(
        timeout.aborted ? 'The backend took too long to answer.' : `The backend at ${base} could not be reached.`,
        'unreachable',
      )
    }
    const body: unknown = await res.json().catch(() => undefined)
    if (!res.ok) {
      const sent = (body as { error?: { message?: unknown } } | undefined)?.error?.message
      throw new BackendError(
        typeof sent === 'string' && sent ? sent : `The backend answered with an error (HTTP ${res.status}).`,
        res.status === 404 ? 'not_found' : 'refused',
      )
    }
    try {
      return parse(body)
    } catch (e) {
      if (!(e instanceof ReportError)) throw e
      throw new BackendError(`The backend sent data this site can't read. ${e.message}`, 'bad_response')
    }
  }

  const post = (body?: unknown): RequestInit => ({ method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) })
  const at = (id: string) => `/investigations/${encodeURIComponent(id)}`

  return {
    kind: 'http',
    info: (signal) => call('/info', parseInfo, { signal }),
    listVersions: (repository, signal) =>
      call(`/repositories/${repository.split('/').map(encodeURIComponent).join('/')}/versions`, parseVersions, { signal }),
    listInvestigations: (signal) => call('/investigations', parseSummaries, { signal }),
    getInvestigation: (id, signal) => call(at(id), parseInvestigation, { signal }),
    startInvestigation: (request) => call('/investigations', parseInvestigation, post(request)),
    cancelInvestigation: (id) => call(`${at(id)}/cancel`, parseInvestigation, post()),
    getBenchmark: async (signal) => {
      try {
        return await call('/benchmark', parseBenchmark, { signal })
      } catch (e) {
        if (e instanceof BackendError && e.code === 'not_found') return null
        throw e
      }
    },
  }
}
