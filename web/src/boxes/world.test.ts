import { expect, test } from 'vitest'
import { meet, World } from './world'

const run = (w: World, seconds: number) => { for (let t = 0; t < seconds; t += 1 / 60) w.step(1 / 60) }

test('a dropped box lands flat on the floor and comes to rest', () => {
  const w = new World(), b = w.add({ w: 0.6, h: 0.3, y: 3 })
  run(w, 4)
  expect(w.calm).toBe(true)
  expect(b.y).toBeCloseTo(0.3, 1); expect(Math.abs(b.turn)).toBeLessThan(0.02)
})

test('ten boxes make a stack that stays up', () => {
  const w = new World(), all = Array.from({ length: 10 }, (_, n) => w.add({ w: 0.8, h: 0.15, x: (n % 2 ? 1 : -1) * 0.03, y: 0.2 + n * 0.5 }))
  run(w, 8)
  expect(w.calm).toBe(true)
  all.forEach((b, n) => { expect(b.y, `box ${n}`).toBeCloseTo(0.15 + n * 0.3, 0); expect(Math.abs(b.x)).toBeLessThan(0.2) })
})

test('a pile settles without boxes sinking into each other or leaving', () => {
  const w = new World(); w.side = 5
  for (let n = 0; n < 34; n++) w.add({ w: 0.5 + (n * 7 % 5) * 0.12, h: 0.35, x: Math.sin(n * 2.4) * 2, y: 1 + n * 0.8, turn: Math.sin(n) * 0.5 })
  run(w, 14)
  expect(w.calm).toBe(true)
  let deep = 0
  w.bodies.forEach((a, i) => { expect(Math.abs(a.x)).toBeLessThan(5); expect(a.y).toBeGreaterThan(0.2); w.bodies.slice(i + 1).forEach((b) => meet(a, b)?.points.forEach((p) => { deep = Math.max(deep, p.deep) })) })
  expect(deep).toBeLessThan(0.05)
})

test('boxes in different layers pass each other', () => {
  const w = new World(), a = w.add({ w: 0.5, h: 0.3, y: 0.3 }), b = w.add({ w: 0.5, h: 0.3, y: 2, layer: 1 })
  run(w, 3)
  expect(a.y).toBeCloseTo(0.3, 1); expect(b.y).toBeCloseTo(0.3, 1)
})

test('a box follows the hand, and flies on when let go', () => {
  const w = new World(), b = w.add({ w: 0.5, h: 0.3, y: 0.3 })
  expect(w.at(0.2, 0.3, 0)).toBe(b); expect(w.at(2, 0.3, 0)).toBeUndefined()
  w.grab(b, 0, 0.3)
  for (let t = 0; t < 0.4; t += 1 / 60) { w.drag(t * 6, 0.3 + t * 6); w.step(1 / 60) }
  expect(b.x).toBeGreaterThan(1.5)
  w.drop(); const before = b.x; run(w, 0.2)
  expect(b.x).toBeGreaterThan(before + 0.4)
})
