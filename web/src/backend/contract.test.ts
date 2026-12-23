// Every adapter must pass this. Add new adapters to `adapters`.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createHttpBackend } from './http'
import { parseBackendUrl, parseRepository, type Backend } from './index'
import { parseBenchmark, parseInfo, parseInvestigation, parseSummary } from './parse'
import { createSampleBackend } from './sample'

let clock = 0
const memory = () => {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }
}
const sample = () => createSampleBackend({ now: () => clock, storage: memory() })

/** A tiny server that follows API.md, so the HTTP adapter is tested for real. */
function serve(b: Backend) {
  return async (url: string, init: RequestInit = {}) => {
    const path = new URL(url).pathname.replace('/api', '')
    const parts = path.split('/').filter(Boolean).map(decodeURIComponent)
    const run = () => {
      if (path === '/info') return b.info()
      if (path === '/benchmark') return b.getBenchmark()
      if (parts[0] === 'repositories') return b.listVersions(`${parts[1]}/${parts[2]}`).then((versions) => ({ versions }))
      if (init.method === 'POST' && parts[2] === 'cancel') return b.cancelInvestigation(parts[1])
      if (init.method === 'POST') return b.startInvestigation(JSON.parse(init.body as string))
      return parts[1] ? b.getInvestigation(parts[1]) : b.listInvestigations().then((investigations) => ({ investigations }))
    }
    try {
      return Response.json(await run())
    } catch (e) {
      const { message, code } = e as { message: string; code: string }
      return Response.json({ error: { message } }, { status: code === 'not_found' ? 404 : 400 })
    }
  }
}
const adapters: [string, () => Backend][] = [
  ['sample', sample],
  ['http', () => { vi.stubGlobal('fetch', serve(sample())); return createHttpBackend('http://localhost:8000/api/') }],
]
beforeEach(() => { clock = Date.parse('2026-12-23T10:00:00Z') })
afterEach(() => vi.unstubAllGlobals())

describe.each(adapters)('%s adapter', (_name, create) => {
  test('sends valid data everywhere', async () => {
    const b = create()
    parseInfo(await b.info())
    parseBenchmark(await b.getBenchmark())
    const all = await b.listInvestigations()
    expect(all.length).toBeGreaterThan(0)
    for (const s of all) {
      parseSummary(s)
      const full = parseInvestigation(await b.getInvestigation(s.id))
      expect([full.repository, full.baseline, full.candidate, full.verdict]).toEqual([s.repository, s.baseline, s.candidate, s.verdict])
    }
  })
  test('runs an investigation from start to report', async () => {
    const b = create()
    const { exampleRepositories, runOptions } = await b.info()
    const [candidate, baseline] = await b.listVersions(exampleRepositories[0])
    const started = await b.startInvestigation({ repository: exampleRepositories[0], baseline: baseline.id, candidate: candidate.id, runs: runOptions[0] })
    expect(started.status).toBe('running')
    expect((await b.listInvestigations())[0].id).toBe(started.id)
    clock += 4000
    expect((await b.getInvestigation(started.id)).progress?.stage).toBe('run_old')
    clock += 60_000
    const done = parseInvestigation(await b.getInvestigation(started.id))
    expect([done.status, done.report?.subject.candidate]).toEqual(['done', candidate.id])
  })
  test('cancels, and leaves finished investigations alone', async () => {
    const b = create()
    const { exampleRepositories: [repository] } = await b.info()
    const [candidate, baseline] = await b.listVersions(repository)
    const { id } = await b.startInvestigation({ repository, baseline: baseline.id, candidate: candidate.id, runs: 10 })
    expect((await b.cancelInvestigation(id)).status).toBe('cancelled')
    const finished = (await b.listInvestigations()).find((i) => i.status === 'done')!
    expect((await b.cancelInvestigation(finished.id)).status).toBe('done')
  })
  test('says when an investigation does not exist', async () => {
    await expect(create().getInvestigation('no/such id')).rejects.toMatchObject({ code: 'not_found' })
  })
})

test('sample mode refuses real repositories', async () => {
  const b = sample()
  await expect(b.listVersions('psf/requests')).rejects.toMatchObject({ code: 'refused' })
  await expect(b.startInvestigation({ repository: 'psf/requests', baseline: '1', candidate: '2', runs: 10 })).rejects.toMatchObject({ code: 'refused' })
})

describe('http failures', () => {
  const answer = (reply: () => Promise<Response>) => { vi.stubGlobal('fetch', reply); return createHttpBackend('http://localhost:8000') }
  test.each([
    ['unreachable', async () => { throw new TypeError('failed') }, 'could not be reached'],
    ['refused', async () => new Response('<h1>Bad gateway</h1>', { status: 502 }), 'HTTP 502'],
    ['bad_response', async () => new Response('hello'), 'response should be an object'],
    ['bad_response', async () => Response.json({ investigations: [{ id: 1 }] }), 'investigations[0].id should be text'],
  ])('%s', async (code, reply, message) => {
    await expect(answer(reply as () => Promise<Response>).listInvestigations()).rejects.toMatchObject({ code, message: expect.stringContaining(message) })
  })
  test('a verdict that disagrees with its report is refused', async () => {
    const good = await sample().getInvestigation('colorkit')
    await expect(answer(async () => Response.json({ ...good, verdict: 'PASS' })).getInvestigation('x')).rejects.toMatchObject({ code: 'bad_response' })
  })
  test('no benchmark is not an error', async () => {
    expect(await answer(async () => new Response(null, { status: 404 })).getBenchmark()).toBeNull()
  })
})

test('repository input', () => {
  for (const ok of ['a-b/c.d', ' https://github.com/a-b/c.d ', 'github.com/a-b/c.d.git', 'https://github.com/a-b/c.d/tree/main?x=1']) expect(parseRepository(ok)).toBe('a-b/c.d')
  for (const bad of ['', 'name', 'https://evil.test/a/b', 'a/..', 'a/b/c', 'https://github.com.evil.test/a/b']) expect(parseRepository(bad)).toBeUndefined()
})
test('backend addresses', () => {
  expect(parseBackendUrl(' http://localhost:8000/api/ ')).toBe('http://localhost:8000/api')
  for (const bad of ['', 'localhost:8000', 'javascript:alert(1)', 'https://user:pw@host', 'https://host?key=1']) expect(parseBackendUrl(bad)).toBeUndefined()
})
