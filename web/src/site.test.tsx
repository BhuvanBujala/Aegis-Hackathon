import { readFileSync } from 'node:fs'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { Gel } from './Gel'
import { layout } from './Graph'
import { Investigation, InvestigationPage } from './Investigation'
import { isNew, parseReport, safeUrl, tally, type Report } from './report'

const text = readFileSync('public/report.json', 'utf8')
const sample = (): Report => JSON.parse(text)
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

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
  render(<Gel report={r} />)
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

test('removing the change clears the new behavior, and it can be put back', async () => {
  render(<Gel report={sample()} />)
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
  render(<Investigation report={parseReport(r)} />)
  expect(screen.getByRole('heading', { name: 'The cause is unknown' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: /^Remove/ })).toBeNull()
})

test('a clean result never reads as safe', () => {
  const r = sample()
  r.verdict = { status: 'PASS', headline: 'No new behavior was seen.', reasons: [] }
  r.runs.forEach((x) => { x.behaviorIds = ['build'] })
  render(<Investigation report={r} />)
  expect(screen.getAllByText(/does not mean the package is safe/)).toHaveLength(2)
})

test('graph nodes get distinct positions', () => {
  const { nodes } = sample().graph
  expect(new Set([...layout(nodes).at.values()].map((p) => `${p.x},${p.y}`)).size).toBe(nodes.length)
})

test('selecting a graph node shows its connections', async () => {
  render(<Investigation report={sample()} />)
  await userEvent.click(screen.getByRole('button', { name: /5e0d7b1/ }))
  expect(screen.getByText(/maintainer-a wrote 5e0d7b1/)).toBeTruthy()
})

test('a bad file is explained and the open report stays', async () => {
  vi.stubGlobal('fetch', async () => new Response(text))
  render(<InvestigationPage url="report.json" />)
  await screen.findByRole('heading', { level: 1 })
  await userEvent.upload(screen.getByLabelText('Open a report file'), new File(['{'], 'broken.json', { type: 'application/json' }))
  await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('broken.json was not opened. The file is not valid JSON.'))
  expect(screen.getByRole('heading', { level: 1 })).toBeTruthy()
})
