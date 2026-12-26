import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { takes } from './hands'
import { ahead, canPlay, nearest, pair, touch, unwrap } from './reel'
import { land, PARTS, stand } from './stage'

test('the pictures either side of a moment, and how far between them it is', () => {
  const all = () => true
  expect(pair(10.25, all, 335)).toEqual({ from: 10, to: 11, part: 0.25 })
  expect(pair(335, all, 335)).toEqual({ from: 335, to: 335, part: 0 })
})

test('while the film is still arriving, the closest picture stands in, never a mix of two far apart', () => {
  expect(pair(13.5, (n) => n % 8 === 0, 335)).toEqual({ from: 16, to: 16, part: 0 })
  expect(pair(2, (n) => n % 8 === 0, 335)).toEqual({ from: 0, to: 0, part: 0 })
  expect(pair(2, () => false, 335)).toBeNull()
})

test('on a fast scroll it unpacks where the page is going, not where it was', () => {
  expect(ahead(50, 0, 299)).toBe(50)
  expect(ahead(50, 0.4, 299)).toBe(50)
  expect(ahead(50, 8, 299)).toBeGreaterThan(58)
  expect(ahead(50, -8, 299)).toBeLessThan(42)
  expect(ahead(298, 20, 299)).toBe(299)
  expect(ahead(2, -20, 299)).toBe(0)
})

test('a browser that cannot unpack film is not asked to', () => expect(canPlay()).toBe(false))

test('the closest photograph takes over near its moment, and lets go smoothly', () => {
  expect(nearest(125)).toMatchObject({ at: 125, name: 'hold-3', away: 0, share: 1 })
  expect(nearest(126.5).share).toBe(1)
  expect(nearest(129.5).share).toBeGreaterThan(0.1); expect(nearest(129.5).share).toBeLessThan(0.9)
  expect(nearest(150)).toMatchObject({ at: 125, share: 0 })
})

test('the shapes unpack into corners and triangles, with the room last', () => {
  const file = readFileSync('public/film/shape.bin'), { points, faces } = unwrap(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer), corners = points.length / 4
  expect(Math.max(...faces)).toBe(corners - 1)
  expect([...faces.slice(-12)].every((k) => points[k * 4 + 3] === 0)).toBe(true)
  // Every part that moves has a shape
  expect(new Set(Array.from({ length: corners }, (_, n) => points[n * 4 + 3])).size).toBe(8)
})

test('what is picked up is what the pointer is on, by its real shape', () => {
  const file = readFileSync('public/film/shape.bin'), mesh = unwrap(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer), all = stand(125, { x: 0, y: 0, bob: 0 }).out
  const at = (name: (typeof PARTS)[number], p: number[], above?: Float32Array) => { const [u, v] = land(all, PARTS.indexOf(name), p); return PARTS[touch(mesh, all, u, v, (n) => takes(n, 125), above)] }
  expect(at('key', [-0.4, 0.05, 0.12])).toBe('key'); expect(at('key', [0.3, 0.05, 0.02])).toBe('key')
  expect(at('floor', [0, 0.03, -0.2])).toBe('floor'); expect(at('tray', [0.4, 0.2, 0.569])).toBe('tray')
  expect(at('lidA', [0, 0.05, 1.256])).toBe('lidA'); expect(at('lidB', [0, 0.05, 1.256])).toBe('lidB')
  // A case can't be taken, and neither can the wall
  expect(at('B', [0, 0.4, 0.625])).toBe('room'); expect(PARTS[touch(mesh, all, 0.05, 0.1, (n) => takes(n, 125))]).toBe('room')
  // What is being drawn over the rest is also what gets picked up
  const above = new Float32Array(PARTS.length); above[PARTS.indexOf('floor')] = 1
  expect(at('floor', [-0.5, 0.03, 0.5], above)).toBe('floor')
})
