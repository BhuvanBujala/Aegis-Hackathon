// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { VERDICTS } from '../report'
import { ROWS } from '../film/story'
import { LINES } from '../film/shots'
import { report } from './parts'

let box: HTMLElement
const press = (name: string) => act(async () => { [...box.querySelectorAll('button')].find((b) => b.textContent === name)!.click() })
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

test('with motion off the opening tells the whole story in pictures and words', async () => {
  const { Film } = await import('../film/Film')
  await show(<Film />)
  expect(box.querySelector('h1')!.textContent).toBe('Know what’s inside an update')
  expect(box.querySelector('canvas')).toBeNull()
  expect([...box.querySelectorAll('.plates li')].map((l) => l.textContent)).toEqual(LINES.map((l) => l.text))
  expect(box.querySelectorAll('.plates img')).toHaveLength(LINES.length)
  expect(box.textContent).toContain('Don’t install 1.4.3')
})

test('taking the lines out shows the recorded runs without them, and putting them back undoes it', async () => {
  const { Proof } = await import('./Proof')
  await show(<Proof />)
  const row = (n: number) => [...box.querySelectorAll(`tbody tr:nth-child(${n}) td`)].map((d) => d.textContent)
  const say = (pick: 'before' | 'kept' | 'cut') => ROWS.map((r) => `${r[pick].filter(Boolean).length} of ${r[pick].length}`)
  expect(row(1)).toEqual(say('before'))
  expect(row(2)).toEqual(say('kept'))
  expect(row(3)).toEqual(ROWS.map(() => 'Not run yet'))
  await press('Take the eight lines out')
  expect(row(3)).toEqual(say('cut'))
  expect(box.querySelector('[role=status]')!.textContent).toContain('Those eight lines are the cause')
  // One mark for each run, filled only where it happened
  expect(box.querySelectorAll('.marks i')).toHaveLength(ROWS.reduce((n, r) => n + r.before.length + r.kept.length + r.cut.length, 0))
  expect(box.querySelectorAll('.marks .on')).toHaveLength(ROWS.reduce((n, r) => n + [...r.before, ...r.kept, ...r.cut].filter(Boolean).length, 0))
  await press('Put them back')
  expect(row(3)).toEqual(ROWS.map(() => 'Not run yet'))
})

test('every verdict is explained, and Pass is never called safe', async () => {
  const { ANSWERS, Game } = await import('./Game')
  expect(ANSWERS.map((a) => a.verdict).sort()).toEqual([...VERDICTS].sort())
  await show(<Game />)
  expect(box.textContent).toContain('That isn’t a promise it’s safe')
})

test('every real case links to its source', async () => {
  const { Cases, CASES } = await import('./Cases')
  await show(<Cases />)
  expect([...box.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(CASES.map((c) => c.href))
})

test('questions open from the keyboard, because the browser does it', async () => {
  const { Questions } = await import('./Questions')
  await show(<Questions />)
  const all = [...box.querySelectorAll('details')]
  expect(all.length).toBeGreaterThan(3)
  expect(all.filter((d) => d.open)).toHaveLength(1)
  for (const d of all) expect(d.querySelector('summary')!.textContent).toMatch(/\?$/)
})

test('the cases in the last picture carry the name typed in the form', async () => {
  const { Finish, short, VIEW } = await import('./Finish')
  await show(<Finish />)
  const names = () => [...box.querySelectorAll('.print')].map((p) => p.firstChild!.textContent)
  expect(names()).toEqual(['colorkit-demo', 'colorkit-demo'])
  const input = box.querySelector<HTMLInputElement>('input[name=repository]')!
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'https://github.com/pallets/flask.git/'); input.dispatchEvent(new Event('input', { bubbles: true })) })
  expect(names()).toEqual(['flask', 'flask'])
  expect([short('  '), short('requests'), short('a/b/')]).toEqual(['your package', 'requests', 'b'])
  // The labels only sit right if the page and Blender use the same camera
  const { evening, dusk } = JSON.parse(readFileSync('tools/film/stills.json', 'utf8'))
  for (const picture of [evening, dusk]) expect(picture).toMatchObject({ ...VIEW, _f: 300, blank: 1 })
})

test('each real incident says what it looked like, what it did, and where to read about it', async () => {
  const { Cases, CASES } = await import('./Cases')
  await show(<Cases />)
  const items = [...box.querySelectorAll('li')]
  expect(items.map((i) => i.querySelector('h3')!.textContent)).toEqual(CASES.map((c) => `${c.name}, ${c.year}`))
  expect(items.map((i) => i.querySelector('a')!.href)).toEqual(CASES.map((c) => c.href))
})

test('the lamp at the end follows the page', () => {
  // A box with `overflow: hidden` counts as something that scrolls, and the lamp would then never come on
  const css = readFileSync('src/home.css', 'utf8'), rule = (name: string) => css.split('\n').filter((l) => l.startsWith(`${name} {`)).join('\n')
  expect(rule('.finish')).toContain('view-timeline: --end')
  expect(rule('.finish')).not.toContain('overflow: hidden')
  expect(css).toMatch(/\.room \.lit \{[^}]*animation-timeline: --end/)
})

test('the thread board counts what the recorded runs did, for both versions', async () => {
  const { PLACES, Threads } = await import('./Threads')
  await show(<Threads />)
  const pins = [...box.querySelectorAll('.board button')]
  expect(pins).toHaveLength(Object.keys(PLACES).length)
  const count = (variant: string, id: string) => report.runs.filter((r) => r.variant === variant && r.behaviorIds.includes(id)).length
  for (const [id, name] of Object.entries(PLACES)) {
    const pin = pins.find((p) => p.querySelector('strong')!.textContent === name)!
    expect([...pin.querySelectorAll('b')].map((b) => b.textContent)).toEqual([`${count('baseline', id)} of 10`, `${count('candidate', id)} of 10`])
  }
  // With motion off the finished picture is there at once, and there is nothing to play again
  expect(box.querySelector('[role=status]')!.textContent).toBe('Both do the usual work. Only 1.4.3 goes for your cloud keys, in 10 of 10 runs, and contacts an outside server in 9.')
  expect(box.querySelector('.again')).toBeNull()
})

test('a case opens and shuts with a press, and says what is inside', async () => {
  const { Cases, CASES } = await import('./Cases')
  await show(<Cases />)
  const all = [...box.querySelectorAll<HTMLButtonElement>('.case')]
  expect(all).toHaveLength(CASES.length)
  for (const [n, b] of all.entries()) {
    expect(b.getAttribute('aria-expanded')).toBe('false')
    await act(async () => b.click())
    expect(b.getAttribute('aria-expanded')).toBe('true')
    expect(b.getAttribute('aria-label')).toContain(CASES[n].inside)
    await act(async () => b.click())
    expect(b.getAttribute('aria-expanded')).toBe('false')
  }
})
