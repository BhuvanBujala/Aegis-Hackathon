import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test } from 'vitest'
import colorkit from './backend/samples/colorkit.json'
import { createLayout, stoppedNodes, traceBack } from './graph/model'
import { Matrix } from './Matrix'
import { ReportView } from './ReportView'
import { isNew, parseReport, safeUrl, tally, type Report } from './report'

const sample = () => structuredClone(colorkit) as unknown as Report
afterEach(cleanup)

test('the bundled sample is valid and labeled as sample', () => {
  expect(parseReport(sample()).provenance).toBe('sample')
})

test('names the first bad field', () => {
  const r = sample()
  r.behaviors[0].evidenceId = 'gone'
  expect(() => parseReport(r)).toThrow('behaviors[0].evidenceId points to evidence "gone"')
  expect(() => parseReport({ ...sample(), runs: undefined })).toThrow('runs should be a list')
  expect(() => parseReport({ ...sample(), schemaVersion: '9' })).toThrow('schemaVersion')
  expect(() => parseReport(null)).toThrow('report should be an object')
})

test('separates new behavior from noise', () => {
  const r = sample()
  expect(r.behaviors.filter((b) => isNew(r, b.id)).map((b) => b.id)).toEqual(['read-credentials', 'connect-out'])
  expect(tally(r, 'connect-out', 'candidate')).toEqual({ seen: 9, total: 10 })
})

test('unfinished runs are left out of counts and disclosed', () => {
  const r = sample()
  r.runs.find((x) => x.variant === 'candidate')!.completed = false
  expect(tally(r, 'read-credentials', 'candidate')).toEqual({ seen: 9, total: 9 })
  render(<Matrix report={r} />)
  expect(screen.getByText(/1 unfinished run is left out/)).toBeTruthy()
})

test('nothing is called new when the old version never finished a run', () => {
  const r = sample()
  r.runs = r.runs.filter((x) => x.variant !== 'baseline')
  expect(isNew(r, 'read-credentials')).toBe(false)
})

test('only web links are clickable', () => {
  expect(safeUrl('javascript:alert(1)')).toBeUndefined()
  expect(safeUrl('not a url')).toBeUndefined()
  expect(safeUrl('https://example.com/x')).toBe('https://example.com/x')
})

test('public release evidence links to the recorded source', () => {
  const report = sample()
  report.evidence.push({
    id: 'osint-review', title: 'Public review', detail: 'Approved.', source: 'metadata/osint-review.json',
    url: 'https://github.com/example/project/pull/1#pullrequestreview-1',
  })
  render(<ReportView banner view="report" report={parseReport(report)} />)
  expect(screen.getByRole('heading', { name: 'Public release evidence' })).toBeTruthy()
  expect(screen.getByRole('link', { name: 'metadata/osint-review.json' }).getAttribute('href'))
    .toBe('https://github.com/example/project/pull/1#pullrequestreview-1')
})

test('removing the change clears the new behavior, and it can be put back', async () => {
  render(<ReportView banner view="report" report={sample()} />)
  const row = () => screen.getByRole('row', { name: /Reads ~\/.aws/ }).textContent
  expect(row()).toContain('10 of 10 runs')
  await userEvent.click(screen.getByRole('button', { name: 'Remove lines 41 to 48 of setup.py' }))
  expect(row()).not.toContain('10 of 10 runs')
  await userEvent.click(screen.getByRole('button', { name: 'Put lines 41 to 48 back' }))
  expect(row()).toContain('10 of 10 runs')
})

test('an unknown cause offers no removal control', () => {
  const r = sample()
  r.attribution = { status: 'inconclusive', summary: 'Removing it changed nothing.', patch: [] }
  render(<ReportView banner view="report" report={parseReport(r)} />)
  expect(screen.getByRole('heading', { name: 'The cause is unknown' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: /^Remove/ })).toBeNull()
})

test('a clean result never reads as safe', () => {
  const r = sample()
  r.verdict = { status: 'PASS', headline: 'No new behavior was seen.', reasons: [] }
  r.runs.forEach((x) => { x.behaviorIds = ['build'] })
  render(<ReportView banner view="report" report={r} />)
  expect(screen.getAllByText(/does not mean the package is safe/)).toHaveLength(2)
})

test('graph nodes never overlap, in either layout', () => {
  const { nodes, edges } = sample().graph
  for (const mode of ['flow', 'web'] as const) {
    const { placed } = createLayout(nodes, edges, mode)
    for (const a of placed) for (const b of placed) if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(44)
  }
})

test('tracing a suspicious server leads to one account', () => {
  const { graph } = sample()
  expect([...traceBack(graph, 'h1')].sort()).toEqual(['b', 'c2', 'f2', 'h1', 'n2', 'v2'])
})

test('taking the lines out stops only what the recorded runs show', () => {
  expect([...stoppedNodes(sample())].sort()).toEqual(['h1', 'n1', 'n2'])
  const r = sample()
  r.runs.find((x) => x.variant === 'ablated')!.behaviorIds.push('connect-out')
  expect([...stoppedNodes(r)]).toEqual(['n1'])
})

test('the graph can be inspected, traced and filtered', async () => {
  render(<ReportView banner report={sample()} />)
  await userEvent.click(screen.getByRole('button', { name: 'Server collect.example, suspicious' }))
  expect(screen.getByRole('heading', { name: 'collect.example' })).toBeTruthy()
  await userEvent.click(screen.getByRole('button', { name: 'Trace to origin' }))
  expect(screen.getByRole('button', { name: 'Stop tracing' })).toBeTruthy()
  await userEvent.click(screen.getByRole('button', { name: 'Remove lines 41 to 48' }))
  expect(screen.getByRole('button', { name: 'Server collect.example, suspicious, stopped' })).toBeTruthy()
  await userEvent.click(screen.getByRole('button', { name: 'Hide normal activity' }))
  expect(screen.queryByRole('button', { name: 'File convert.py' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Account contributor-b' })).toBeTruthy()
})

test('selecting a run says what it did', async () => {
  render(<Matrix report={sample()} />)
  await userEvent.click(screen.getByRole('button', { name: '1.4.3, new version, run 7' }))
  expect(screen.getByText(/run 7:/).parentElement!.textContent).toMatch(/reads ~\/.aws\/credentials\.$/)
})
