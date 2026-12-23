// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { SAMPLES } from '../backend/samples'
import { isNew, tally } from '../report'

let box: HTMLElement
const button = (name: string) => [...box.querySelectorAll('button')].find((b) => b.textContent === name)!
const press = (name: string) => act(async () => { button(name).click() })
const show = (node: React.ReactNode) => act(async () => { createRoot(box).render(node) })

beforeAll(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  class Watcher { observe() {} disconnect() {} }
  vi.stubGlobal('IntersectionObserver', Watcher)
  vi.stubGlobal('ResizeObserver', Watcher)
  // Motion off, as for people who ask their computer for less of it
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }))
})
beforeEach(() => { box = document.body.appendChild(document.createElement('div')) })
afterEach(() => box.remove())

test('the guessing game reveals each sample report and starts over', async () => {
  const { Judge } = await import('./Judge')
  await show(<Judge />)
  for (const [n, id] of ['colorkit', 'csvtools', 'tablefmt'].entries()) {
    const { report } = SAMPLES.find((s) => s.id === id)!
    expect(box.textContent).not.toContain(report.verdict.headline)
    await press(n % 2 ? 'Approve it' : 'Stop it')
    expect(box.textContent).toContain(report.verdict.headline)
    await press(n === 2 ? 'Play again' : 'Next update')
  }
  expect(box.textContent).toContain('Update 1 of 3')
})

test('each verdict colors as many runs as its sample recorded', async () => {
  const { ANSWERS } = await import('./Answers')
  for (const answer of ANSWERS) {
    const { report } = SAMPLES.find((s) => s.report.verdict.status === answer.verdict)!
    const runs = report.runs.filter((r) => r.variant === 'candidate')
    const hot = runs.flatMap((r, n) => (r.behaviorIds.some((b) => isNew(report, b)) ? [n] : []))
    expect(answer.hot).toEqual(hot)
  }
})

test('with motion off the verdicts are a plain list of links', async () => {
  const { Answers } = await import('./Answers')
  await show(<Answers />)
  expect([...box.querySelectorAll('li b')].map((b) => b.textContent)).toEqual(['Block', 'Review', 'Inconclusive', 'Pass'])
  expect(box.querySelector('canvas')).toBeNull()
})

test('asking a question shows its answer', async () => {
  const { Ask } = await import('./Ask')
  await show(<Ask />)
  await press('Does an AI decide?')
  expect(button('Does an AI decide?').getAttribute('aria-pressed')).toBe('true')
  expect(box.querySelector('[role=status]')!.textContent).toMatch(/^Never\. Fixed rules decide/)
})

test('the box holds exactly what the sample recorded, with the new things marked', async () => {
  const { ITEMS } = await import('./Film')
  const { report } = SAMPLES[0]
  expect(ITEMS.map((i) => i.hot)).toEqual(report.behaviors.map((b) => isNew(report, b.id)))
  expect(ITEMS.filter((i) => i.hot)).toHaveLength(2)
  expect(ITEMS.filter((i) => !i.hot)).toHaveLength(4)
})

test('with motion off the opening shows the headline and the report at once', async () => {
  const { Film } = await import('./Film')
  await show(<Film />)
  expect(box.querySelector('h1')!.textContent).toBe('Look inside the update')
  expect(box.querySelector('.report-card')!.hasAttribute('inert')).toBe(false)
  expect(box.querySelector('canvas')).toBeNull()
})

test('real cases open one at a time and link to their source', async () => {
  const { Why } = await import('./Why')
  await show(<Why />)
  await press('ultralytics2024')
  expect([...box.querySelectorAll('.incidents button')].map((b) => b.getAttribute('aria-expanded'))).toEqual(['false', 'true', 'false'])
  expect(box.querySelector('.incidents .open a')!.getAttribute('href')).toContain('PYSEC-2024-154')
})

test('the run sheet marks exactly the runs in the sample', async () => {
  const { LANES } = await import('./Story')
  const { report } = SAMPLES[0]
  for (const lane of LANES) (['baseline', 'candidate', 'ablated'] as const).forEach((variant, n) => {
    expect(lane.marks[n].filter(Boolean)).toHaveLength(tally(report, lane.id, variant).seen)
  })
})
