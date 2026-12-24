import { expect, test } from 'vitest'
import { elastic, Hands, leash, pick, reach, SIX, takes } from './hands'
import { BOXES, carry, grip, land, PARTS, stand } from './stage'

const index = (name: (typeof PARTS)[number]) => PARTS.indexOf(name)
const middle = (name: (typeof PARTS)[number]) => BOXES[name]![0].map((v, i) => (v + BOXES[name]![1][i]) / 2)

test('pointing at a case in the opening takes hold of its lid, and at a hanging part takes hold of that', () => {
  const at = (moment: number, name: (typeof PARTS)[number]) => { const all = stand(moment, { x: 0, y: 0, bob: 0 }).out, [u, v] = land(all, index(name), middle(name)); return PARTS[pick(all, u, v, (p) => takes(p, moment))] }
  expect(at(0, 'A')).toBe('lidA'); expect(at(0, 'B')).toBe('lidB')
  for (const name of ['lidA', 'lidB', 'tray', 'floor'] as const) expect(at(125, name)).toBe(name)
  const all = stand(125, { x: 0, y: 0, bob: 0 }).out
  expect(pick(all, 0.02, 0.02, (p) => takes(p, 125))).toBe(0)
})

test('nothing moves while the parts are on their way, and the cases never do', () => {
  for (const part of PARTS) for (const moment of [60, 90, 150, 205]) expect(reach(part, moment)).toBeNull()
  for (const part of ['room', 'A', 'B'] as const) for (let m = 0; m <= 300; m += 5) expect(reach(part, m)).toBeNull()
})

test('a pulled part follows, holds back more and more, and never gets away', () => {
  expect(elastic(0.05, 1)).toBeCloseTo(0.05, 1)
  expect(elastic(9, 1)).toBeLessThanOrEqual(1); expect(elastic(-9, 1)).toBeGreaterThanOrEqual(-1)
  expect(elastic(2, 1) - elastic(1, 1)).toBeLessThan(elastic(1, 1))
})

const still = { x: 0, y: 0, bob: 0 }
/** Takes hold of a part in its middle, or a little beside it, the way the page does. */
function take(name: (typeof PARTS)[number], moment = 125, du = 0, dv = 0) {
  const h = new Hands(), part = index(name), [u, v] = land(stand(moment, still).out, part, middle(name)), point = grip(stand(moment, still), part, u + du, v + dv)
  h.hold(part, point, u + du, v + dv, (...a) => carry(moment, still, ...a))
  return { h, part, point, u: u + du, v: v + dv, shows: () => land(stand(moment, { ...still, hands: h.at }).out, part, point) }
}

test('a hanging part is under the pointer in the very next picture, held by the same point', () => {
  for (const name of ['lidA', 'lidB', 'tray', 'floor', 'key'] as const) for (const [x, y] of [[0.05, 0.04], [-0.14, -0.09], [0.12, 0.2]]) {
    const { h, u, v, shows } = take(name, 125, 0.02, 0.005)
    h.to(u + x, v + y, 0.3); h.step(1 / 60, 125)
    expect(Math.hypot(shows()[0] - u - x, shows()[1] - v - y), `${name} ${x} ${y}`).toBeLessThan(0.0008)
  }
})

test('taking hold of a part does not move it, and it can never be pulled out of reach', () => {
  const { h, part, u, v } = take('tray', 125, 0.03, 0.01)
  h.step(1 / 60, 125)
  expect(Math.hypot(h.at[part * SIX], h.at[part * SIX + 1])).toBeLessThan(0.03)
  h.to(u + 3, v, 9); h.step(1 / 60, 125)
  expect(Math.hypot(h.at[part * SIX], h.at[part * SIX + 1])).toBeLessThanOrEqual(2.8)
  expect(leash(1.5, 2.8)).toBe(1.5); expect(leash(-90, 2.8)).toBeGreaterThanOrEqual(-2.8)
})

test('the plate goes on from the hand that lets go of it, and is on the way of the film before it passes the tray', () => {
  const { h, part, u, v } = take('floor'), k = part * SIX
  h.to(u - 0.1, v - 0.12, 0.7); for (let i = 0; i < 20; i++) h.step(1 / 60, 125)
  const from = h.at.slice(k, k + SIX); let last = from[0]
  h.send(125)
  for (let m = 125; m < 162; m += 40 / 60) {
    h.step(1 / 60, m)
    expect(Math.abs(h.at[k] - last)).toBeLessThan(0.06); expect(Math.abs(h.at[k])).toBeLessThanOrEqual(Math.abs(from[0]) + 1e-6); last = h.at[k]
    if (m < 155) { expect(h.apart).toBeGreaterThan(0); expect(h.off[part]).toBe(1) }
  }
  expect(h.at.every((n) => n === 0)).toBe(true); expect(h.apart).toBe(0)
})

test('put back while it is still on its way out, the plate swings home', () => {
  const { h, u, v } = take('floor')
  h.to(u - 0.1, v - 0.12, 0.7); h.step(1 / 60, 125); h.send(125)
  for (let m = 125; m < 140; m += 40 / 60) h.step(1 / 60, m)
  for (let m = 140; m > 125; m -= 40 / 60) h.step(1 / 60, m)
  for (let i = 0; i < 200; i++) h.step(1 / 60, 125)
  expect(h.moving).toBe(false); expect(h.at.every((n) => n === 0)).toBe(true)
})

test('let go, a part swings back to exactly where it was, however slow the screen is', () => {
  for (const gap of [1 / 120, 1 / 60, 0.05]) {
    const h = new Hands(), k = index('floor') * SIX
    h.grab(index('floor')); h.pull(0.6, 0.3, 125)
    for (let s = 0; s < 1; s += gap) h.step(gap, 125)
    expect(h.at[k]).toBeGreaterThan(0.3); expect(h.moving).toBe(true)
    h.drop()
    for (let s = 0; s < 4; s += gap) h.step(gap, 125)
    expect(h.moving).toBe(false); expect([...h.at].every((v) => v === 0)).toBe(true)
  }
})

test('a lid only goes up in the opening, and drops back on its case without going through it', () => {
  const h = new Hands(), y = index('lidB') * SIX + 1
  h.grab(index('lidB')); h.pull(0.4, 0.5, 0)
  for (let i = 0; i < 60; i++) h.step(1 / 60, 0)
  expect(h.at[y]).toBeGreaterThan(0.2); expect(h.at[y - 1]).toBe(0)
  h.drop()
  for (let i = 0; i < 240; i++) { h.step(1 / 60, 0); expect(h.at[y]).toBeGreaterThanOrEqual(0) }
  expect(h.moving).toBe(false)
})

test('scrolling on while holding a part lets go of it', () => {
  const h = new Hands(); h.grab(index('key')); h.pull(0.3, 0.3, 125); h.step(1 / 60, 125)
  h.step(1 / 60, 160)
  expect(h.held).toBe(0)
})
