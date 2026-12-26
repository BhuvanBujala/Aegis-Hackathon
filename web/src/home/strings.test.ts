import { expect, test } from 'vitest'
import { back, DOWN, forth, HOLD, lid, OPEN, RATE, REST, UP } from './lids'
import { report } from './parts'
import { DONE, layout, starts, threads, Twang } from './strings'

const list = threads(report)

test('there is one thread for each thing each recorded run did, and no others', () => {
  const runs = report.runs.filter((r) => r.variant !== 'ablated')
  expect(list).toHaveLength(runs.reduce((n, r) => n + r.behaviorIds.length, 0))
  // Red is only for what the update does and the old version never did
  expect([...new Set(list.filter((t) => t.bad).map((t) => t.to))].sort()).toEqual(['connect-out', 'read-credentials'])
  expect(list.some((t) => t.bad && t.from === 'A')).toBe(false)
})

test('the runs come one after another, and all of them are done by the end', () => {
  const when = starts(list)
  const first = (from: string, run: number) => Math.min(...when.filter((_, n) => list[n].from === from && list[n].run === run))
  for (const from of ['A', 'B']) for (let run = 1; run < 10; run++) expect(first(from, run)).toBeGreaterThan(first(from, run - 1))
  expect(Math.max(...when)).toBeLessThan(DONE)
})

test.each(['wide', 'tall'] as const)('on the %s picture every thread runs from inside its own case up to its pin', (name) => {
  const plan = layout(name, list)
  plan.lines.forEach((l, n) => {
    const edge = plan.edges[list[n].from], [x, y] = plan.pins[list[n].to]
    expect(l.a[0]).toBeGreaterThan(edge[0][0]); expect(l.a[0]).toBeLessThan(edge.at(-1)![0])
    expect(l.a[1]).toBeGreaterThan(Math.min(...edge.map((p) => p[1])))
    expect(Math.hypot(l.b[0] - x, l.b[1] - y)).toBeLessThan(0.03)
    for (const v of [...l.a, ...l.b]) { expect(v).toBeGreaterThan(0); expect(v).toBeLessThan(1) }
  })
  expect(plan.edges.A.at(-1)![0]).toBeLessThan(plan.edges.B[0][0])
})

test('a plucked thread swings through and comes to rest, however slow the screen is', () => {
  for (const gap of [1 / 120, 1 / 60, 0.05, 0.1]) {
    const t = new Twang(3); t.pull(0.5, 20)
    expect(t.at(0.5)).toBeCloseTo(20); expect(t.at(0)).toBe(0); expect(t.at(1)).toBeCloseTo(0)
    t.let()
    let low = 0, high = 0
    for (let s = 0; s < 6 && !t.quiet; s += Math.min(gap, 0.05)) { t.step(gap); low = Math.min(low, t.at(0.5)); high = Math.max(high, Math.abs(t.at(0.5))) }
    expect(low).toBeLessThan(-5); expect(high).toBeLessThan(26); expect(t.quiet).toBe(true)
  }
})

test('turning around halfway goes on from the same height of the lid', () => {
  expect(lid(OPEN)).toBe(UP - 1); expect(lid(REST)).toBe(0); expect(lid(0)).toBe(0)
  for (let p = 0; p < UP + HOLD + DOWN; p++) {
    const time = (p + 0.5) / RATE
    expect(Math.abs(lid(forth(time)) - lid(time))).toBeLessThanOrEqual(1); expect(forth(time)).toBeLessThan(OPEN)
    expect(Math.abs(lid(back(time)) - lid(time))).toBeLessThanOrEqual(1); expect(back(time)).toBeGreaterThan(OPEN)
  }
})
