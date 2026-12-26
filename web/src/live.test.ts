// @vitest-environment node
import { expect, test } from 'vitest'
import { createHttpBackend } from './backend/http'
import { isActive, type Investigation } from './backend/types'
import { isNew, type Report } from './report'

const url = process.env.AEGIS_URL

test.skipIf(!url)('Sleeper serves recorded reports through the HTTP adapter', { timeout: 15 * 60_000 }, async () => {
  const backend = createHttpBackend(url!)
  const { exampleRepositories: [repository], runOptions: [runs] } = await backend.info()
  const [candidate, baseline, older] = await backend.listVersions(repository)

  async function investigate(old: string, next: string): Promise<Investigation> {
    let job = await backend.startInvestigation({ repository, baseline: old, candidate: next, runs })
    expect(job.status).toBe('queued')
    expect((await backend.listInvestigations()).some(row => row.id === job.id)).toBe(true)
    while (isActive(job.status)) {
      await new Promise(resolve => setTimeout(resolve, 1500))
      job = await backend.getInvestigation(job.id)
    }
    expect(job.error).toBeNull()
    expect(job.status).toBe('done')
    expect(job.report?.provenance).toBe('recorded')
    const row = (await backend.listInvestigations()).find(item => item.id === job.id)!
    expect([row.verdict, row.headline]).toEqual([job.report?.verdict.status, job.report?.verdict.headline])
    return job
  }

  const blocked = await investigate(baseline.id, candidate.id)
  expect(blocked.verdict).toBe('BLOCK')
  expect(blocked.report?.attribution).toMatchObject({ status: 'isolated', file: 'setup.py' })
  const report = blocked.report as Report
  const ablated = report.runs.filter(run => run.variant === 'ablated')
  const newIds = new Set(report.behaviors.filter(behavior => isNew(report, behavior.id)).map(behavior => behavior.id))
  expect(ablated).toHaveLength(runs)
  expect(ablated.every(run => run.completed && run.behaviorIds.every(id => !newIds.has(id)))).toBe(true)
  expect((await backend.cancelInvestigation(blocked.id)).status).toBe('done')

  const passed = await investigate(older.id, baseline.id)
  expect(passed.verdict).toBe('PASS')
  expect(passed.report?.attribution.status).toBe('not_run')
  await expect(backend.getInvestigation('does-not-exist')).rejects.toMatchObject({ code: 'not_found' })
  expect(await backend.getBenchmark()).toBeNull()
})

test.skipIf(!url)('Sleeper permits the configured web origin and rejects cross-origin writes', async () => {
  const endpoint = url!.replace(/\/+$/, '') + '/investigations'
  const origin = process.env.AEGIS_TEST_ORIGIN ?? 'http://localhost:5173'
  const preflight = await fetch(endpoint, {
    method: 'OPTIONS',
    headers: { Origin: origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'Content-Type' },
  })
  expect(preflight.ok).toBe(true)
  expect(preflight.headers.get('Access-Control-Allow-Origin')).toBe(origin)
  const refused = await fetch(endpoint, {
    method: 'POST',
    headers: { Origin: 'https://unapproved.example', 'Content-Type': 'application/json' },
    body: '{}',
  })
  expect(refused.status).toBe(403)
  expect(await refused.json()).toMatchObject({ error: { message: expect.any(String) } })
})
