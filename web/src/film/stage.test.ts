import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { at, LAST } from './moves'
import { land, stage } from './stage'

test('the page puts every point exactly where Blender does', () => {
  const seen: [number, number, number[], number[]][] = JSON.parse(readFileSync('tools/film/where.json', 'utf8'))
  expect(seen.length).toBeGreaterThan(100)
  let worst = 0
  for (const [moment, part, p, [x, y, far]] of seen) {
    if (far < 0.5) continue
    const got = land(stage(moment), part, p)
    worst = Math.max(worst, Math.abs(got[0] - x) * 1920, Math.abs(got[1] - y) * 1080)
  }
  expect(worst, 'pixels off, on a 1920 wide picture').toBeLessThan(0.35)
})

test('nothing in the film jumps', () => {
  let last = at(0)
  for (let m = 0.25; m <= LAST; m += 0.25) {
    const now = at(m)
    for (const k in now) { const a = [last[k as 'from']].flat(), b = [now[k as 'from']].flat(); b.forEach((v, i) => expect(Math.abs(v - a[i]) / (k === 'sun' ? 40000 : /lamp|card$/.test(k) ? 10 : 1), `${k} at ${m}`).toBeLessThan(0.2)) }
    last = now
  }
})

test('the camera keeps moving, even where there is something to read', () => {
  for (let m = 2; m < LAST - 2; m++) expect(Math.hypot(...at(m + 1).from.map((v, i) => v - at(m).from[i])), `still at ${m}`).toBeGreaterThan(0.002)
})
