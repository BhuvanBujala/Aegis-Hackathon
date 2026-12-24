import { existsSync, readFileSync, statSync } from 'node:fs'
import { expect, test } from 'vitest'
import { report } from '../home/parts'
import { isNew, tally } from '../report'
import { LAST } from './moves'
import { badAt, focusAt, LENGTH, lineAt, LINES, markAt, momentAt, PINS, PRINTS, readAt, scanAt, strength, VERDICT } from './shots'
import { land, PARTS, stage, stand } from './stage'
import { ROWS } from './story'
import { starts, type Index } from './tape'

test('captions run in order, never overlap, and end before the verdict', () => {
  LINES.forEach((l, n) => { expect(l.end).toBeGreaterThan(l.at); expect(lineAt(l.at + 0.6)).toBe(l); if (n) expect(l.at).toBeGreaterThanOrEqual(LINES[n - 1].end) })
  expect(LINES.at(-1)!.end).toBeLessThanOrEqual(VERDICT)
  expect(VERDICT).toBeLessThan(LENGTH)
})

test('every caption is fully shown for a while, and gone at both ends', () => {
  for (const l of LINES) { expect(strength(l.at, l.at, l.end)).toBe(0); expect(strength((l.at + l.end) / 2, l.at, l.end)).toBe(1); expect(strength(l.end, l.at, l.end)).toBe(0) }
})

test('scrolling runs through the whole film in order, never jumps, and never stands still', () => {
  expect(momentAt(0)).toBe(0); expect(momentAt(LENGTH)).toBeCloseTo(LAST)
  for (let t = 0; t < LENGTH - 0.1; t += 0.1) {
    const step = momentAt(t + 0.1) - momentAt(t)
    expect(step, `at ${t.toFixed(1)}`).toBeGreaterThan(0.25)
    expect(step, `at ${t.toFixed(1)}`).toBeLessThan(1.5)
    expect(focusAt(momentAt(t))).toBeGreaterThan(0.3)
  }
})

test('each caption is up while its photograph is on screen', () => {
  for (const l of LINES) { const m = Number(Object.keys(PRINTS).find((k) => PRINTS[+k] === l.print)); expect(momentAt(l.at + 0.7)).toBeLessThan(m); expect(momentAt(l.end - 0.6)).toBeGreaterThan(m) }
})

test('each label comes up just after the light has reached its part, and points at something on screen', () => {
  for (const pin of PINS) {
    const part = PARTS.indexOf(pin.part), high = stand(momentAt(pin.at)).high.subarray(part * 4, part * 4 + 4)
    const up = high[0] * pin.point[0] + high[1] * pin.point[1] + high[2] * pin.point[2] + high[3]
    // The old version has no part to name, so its label waits until the light has been all the way through
    if (pin.part === 'A') expect(scanAt(pin.at + 0.4)).toBeLessThan(1.02); else expect(Math.abs(scanAt(pin.at + 0.4) - up), pin.text).toBeLessThan(0.75)
    for (const t of [pin.at, pin.end]) { const [x, y] = land(stage(momentAt(t)), part, [...pin.point]); expect(x, pin.text).toBeGreaterThan(0.3); expect(x, pin.text).toBeLessThan(0.88); expect(y).toBeGreaterThan(0.1); expect(y).toBeLessThan(0.8) }
  }
})

test('effects start and end with their captions', () => {
  const [, both, code] = LINES
  expect([scanAt(both.at), scanAt(both.end)]).toEqual([-1, -1])
  expect(readAt(code.at)).toBe(0); expect(markAt(code.at)).toBe(0)
  expect(readAt(code.end)).toBe(1); expect(markAt(code.end - 0.6)).toBe(1)
  expect(badAt(LINES.at(-1)!.end)).toBe(0); expect(badAt(LENGTH)).toBe(1)
})

const NAMES = [...Object.values(PRINTS), ...LINES.map((l) => l.print), 'dusk', 'evening', 'looked', 'were', 'peek', 'behind', 'board-wide', 'board-tall']
test('every photograph the page asks for is there, large and small', () => {
  expect(NAMES.flatMap((n) => [n, `${n}-small`]).filter((n) => !existsSync(`public/film/${n}.webp`))).toEqual([])
  expect([1, 2, 3].filter((n) => !existsSync(`public/film/open-${n}.mp4`))).toEqual([])
  expect(['product', 'product-phone'].filter((n) => !existsSync(`public/${n}.webp`))).toEqual([])
})

test.each(['large', 'small'])('the %s tape is whole and in order', (name) => {
  const index: Index = JSON.parse(readFileSync(`public/film/${name}.json`, 'utf8')), { film, loop, at, parts } = index
  // Runs from the first moment to the last, with no gap big enough to see
  expect(at).toHaveLength(film); expect(at[0]).toBe(0); expect(at.at(-1)).toBe(LAST)
  at.forEach((t, n) => { if (n) { expect(t).toBeGreaterThan(at[n - 1]); expect(t - at[n - 1]).toBeLessThan(4) } })
  // Every picture is there once, and the file is exactly as long as its index says
  expect(parts.flat().map((p) => p[0]).sort((a, b) => a - b)).toEqual(Array.from({ length: film + loop }, (_, n) => n))
  parts.forEach((p, n) => expect(statSync(`public/film/${name}-${n}.bin`).size).toBe(p.reduce((sum, x) => sum + x[1], 0)))
  // Any picture is at most seven others away from a full one, and those come with the first part
  starts(index).forEach((from, n) => expect(n - from).toBeLessThan(8))
  expect(parts[1].some((p) => p[2])).toBe(false)
})

test('the code etched in the film is the code in the sample report', () => {
  const etched = JSON.parse(readFileSync('tools/film/code.json', 'utf8'))
  expect(etched.map((l: string) => l.trimEnd())).toEqual(report.attribution.patch.filter((l) => l.type === 'add').map((l) => `${l.line}  ${l.text}`.trimEnd()))
})

test('the numbers only ever show what the sample recorded', () => {
  expect(ROWS.map((r) => r.id)).toEqual(report.behaviors.filter((b) => isNew(report, b.id)).map((b) => b.id))
  for (const row of ROWS) for (const [marks, variant] of [[row.before, 'baseline'], [row.kept, 'candidate'], [row.cut, 'ablated']] as const) expect(marks.filter(Boolean)).toHaveLength(tally(report, row.id, variant).seen)
})
