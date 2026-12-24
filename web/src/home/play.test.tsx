// @vitest-environment jsdom
import { existsSync, statSync } from 'node:fs'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { report } from './parts'
import { front } from './bench'
import { chain, PACKAGES, why } from './express'
import { above } from './Lamp'
import { CODE, lineAt } from './lines'
import { layout, threads, tuning } from './strings'
import { between, COUNT, MOST, STEP } from './turn'

let box: HTMLElement
const show = (node: React.ReactNode) => act(async () => { createRoot(box).render(node) })
const button = (name: RegExp) => [...box.querySelectorAll('button')].find((b) => name.test(b.textContent!))
const press = async (name: RegExp) => { await act(async () => { button(name)!.click() }); await act(async () => { await new Promise((r) => setTimeout(r, 15)) }) }
const file = (name: string) => `public/film/${name}`
beforeAll(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  class Watcher { observe() {} disconnect() {} }
  vi.stubGlobal('IntersectionObserver', Watcher); vi.stubGlobal('ResizeObserver', Watcher)
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }))
  HTMLMediaElement.prototype.play = async () => {}
})
beforeEach(() => { box = document.body.appendChild(document.createElement('div')) })
afterEach(() => box.remove())

test('every etched line has a meaning and a place, in the order of the code', () => {
  expect(CODE.map((c) => c.line)).toEqual(report.attribution.patch.filter((l) => l.type === 'add').map((l) => l.line))
  for (const c of CODE) { expect(c.means).toBeTruthy(); expect(c.place).toHaveLength(3) }
  CODE.forEach((c, n) => expect(lineAt([0, (0.5 - c.place[0]) * 1.0269])).toBe(n))
  expect(lineAt([1, 0])).toBeNull(); expect(lineAt([0, 0.52])).toBeNull(); expect(lineAt(null)).toBeNull()
})

test('the threads are tuned like a harp: every one has a note, and more than a few differ', () => {
  const list = threads(report), { pins } = layout('wide', list) as unknown as { pins: Record<string, unknown> }
  const notes = tuning(list, (to) => Math.max(0, Object.keys(pins ?? {}).indexOf(to)))
  expect(notes).toHaveLength(list.length)
  for (const n of notes) expect(Number.isFinite(n)).toBe(true)
  expect(new Set(notes).size).toBeGreaterThan(3)
})

test('every package in the pile leads back to express', () => {
  expect(PACKAGES).toHaveLength(65)
  expect(new Set(PACKAGES.map((p) => p[0])).size).toBe(65)
  PACKAGES.forEach((p, n) => { expect(p[1]).toMatch(/^\d+\.\d+\.\d+/); expect(chain(n).at(-1)).toBe(0); expect(why(n)).toBeTruthy() })
})

test('the game says what the recorded reports say, and each case has its film', async () => {
  const { ROUNDS } = await import('./Game')
  expect(ROUNDS.map((r) => r.report.verdict.status).toSorted()).toEqual(['BLOCK', 'INCONCLUSIVE', 'PASS', 'REVIEW'])
  expect(new Set(ROUNDS.map((r) => r.clip)).size).toBe(4)
  for (const r of ROUNDS) {
    const all = JSON.stringify(r.report)
    expect(all).toContain(r.by); expect(all).toContain(r.file); expect(all).toContain(r.change)
    expect(statSync(file(`gate-${r.clip}.mp4`)).size).toBeGreaterThan(100_000)
    expect(`${r.found} ${r.took} ${r.held}`).not.toMatch(/\bsafe\b/)
  }
  expect(existsSync(file('gate.webp'))).toBe(true)
})

test('the game can be played to the end with the buttons, and again', async () => {
  const { Game, ROUNDS } = await import('./Game')
  await show(<Game />)
  for (let n = 0; n < ROUNDS.length; n++) {
    expect(box.textContent).toContain(ROUNDS[n].report.subject.name)
    expect(box.textContent).not.toContain(ROUNDS[n].found)
    await press(n % 2 ? /^Install it/ : /^Hold off/)
    expect(box.textContent).toContain(ROUNDS[n].found)
    expect(box.textContent).toContain(n % 2 ? ROUNDS[n].took : ROUNDS[n].held)
    await press(n === ROUNDS.length - 1 ? /See how you did/ : /Next update/)
  }
  expect([...box.querySelectorAll('.score dd')].map((d) => d.textContent)).toEqual(['Pass. You held off.', 'Block. You installed it.', 'Review. You held off.', 'Inconclusive. You installed it.'])
  expect(box.textContent).toContain('You let 2 in')
  await press(/Play again/)
  expect(box.textContent).toContain(ROUNDS[0].report.subject.name); expect(box.textContent).not.toContain(ROUNDS[0].found)
})

test('a label laid on the case is a proper, near upright shape in the middle of the picture', () => {
  const m = front(1000, 400).match(/-?[\d.]+/g)!.slice(1).map(Number), at = (x: number, y: number) => { const w = m[3] * x + m[7] * y + m[15]; return [(m[0] * x + m[4] * y + m[12]) / w, (m[1] * x + m[5] * y + m[13]) / w] }
  const [a, b, c, d] = [at(0, 0), at(1000, 0), at(1000, 400), at(0, 400)]
  expect(a[0]).toBeCloseTo(1 - b[0], 4); expect(a[1]).toBeCloseTo(b[1], 4); expect(b[0] - a[0]).toBeGreaterThan(0.12); expect(d[1]).toBeGreaterThan(a[1]); expect(c[0]).toBeCloseTo(1 - d[0], 4)
})

test('any angle lies between two neighboring pictures', () => {
  for (let angle = -MOST - 5; angle <= MOST + 5; angle += 0.37) {
    const { a, b, k } = between(angle), real = Math.min(MOST, Math.max(-MOST, angle))
    expect(b).toBe(a + 1); expect(a).toBeGreaterThanOrEqual(0); expect(b).toBeLessThan(COUNT); expect(k).toBeGreaterThanOrEqual(0); expect(k).toBeLessThanOrEqual(1.000001)
    expect(-MOST + (a + k) * STEP).toBeCloseTo(real, 6)
  }
})

test('the lamp stays on its cable, and moves the way the hand does', () => {
  for (let x = -0.5; x < 1.5; x += 0.05) { expect(above(x)).toBeGreaterThanOrEqual(0); expect(above(x)).toBeLessThanOrEqual(1); expect(above(x + 0.05)).toBeGreaterThanOrEqual(above(x)) }
  expect(above(0.2)).toBeLessThan(above(0.6))
})

test('each question has its own object, and without motion it is a still picture', async () => {
  const { Questions, QUESTIONS } = await import('./Questions')
  await show(<Questions />)
  expect(box.querySelector('canvas')).toBeNull()
  for (let n = 0; n < QUESTIONS.length; n++) {
    await act(async () => { const d = box.querySelectorAll('details')[n]; d.open = true; d.dispatchEvent(new Event('toggle')) })
    expect(box.querySelector('.turning img')!.getAttribute('src')).toContain(`ask-${n + 1}.webp`)
  }
})
