import { afterEach, expect, test, vi } from 'vitest'
import { place, starts, Tape, type Index } from './tape'

afterEach(() => vi.unstubAllGlobals())

const index: Index = { codec: 'avc1.640032', width: 16, height: 9, setup: '', film: 6, loop: 2, at: [0, 2, 3, 4, 8, 10], parts: [[[0, 3, 1], [4, 2, 1], [6, 1, 1]], [[1, 1, 0], [2, 1, 0], [3, 1, 0], [5, 1, 0], [7, 1, 0]]] }
const answer = (body: Uint8Array | string, cut = 2) => ({ ok: true, json: async () => JSON.parse(body as string), body: new ReadableStream({ start(c) { for (let i = 0; i < body.length; i += cut) c.enqueue((body as Uint8Array).slice(i, i + cut)); c.close() } }) })

test('a moment lands between the right two pictures, even where they are unevenly spaced', () => {
  expect(place(index.at, 0)).toBe(0)
  expect(place(index.at, 1)).toBe(0.5)
  expect(place(index.at, 3)).toBe(2)
  expect(place(index.at, 5)).toBe(3.25)
  expect(place(index.at, 10)).toBe(5)
  expect(place(index.at, 99)).toBe(5)
  expect(place(index.at, -1)).toBe(0)
})

test('every picture knows the full one it is built on', () => expect(starts(index)).toEqual([0, 0, 0, 0, 4, 4, 6, 6]))

test('pictures can be used as they arrive, however the download is cut up', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => url.endsWith('.json') ? answer(JSON.stringify(index)) : answer(Uint8Array.from([1, 2, 3, 4, 5, 6]))))
  const tape = new Tape('large'), counts: number[] = []
  tape.listen(() => counts.push(tape.pieces.filter(Boolean).length))
  await tape.load(0)
  expect([tape.pieces[0], tape.pieces[4], tape.pieces[6]].map((p) => [...p!])).toEqual([[1, 2, 3], [4, 5], [6]])
  expect(counts).toEqual([0, 1, 3])
  expect(tape.failed).toBe(false)
  // Asking again doesn't download it again
  await tape.load(0)
  expect(fetch).toHaveBeenCalledTimes(2)
})

test('a film that will not load is given up on, and says so', async () => {
  vi.useFakeTimers()
  const get = vi.fn(async (url: string) => url.endsWith('.json') ? answer(JSON.stringify(index)) : { ok: false, status: 404 })
  vi.stubGlobal('fetch', get)
  const tape = new Tape('large'), done = tape.load(0)
  await vi.runAllTimersAsync(); await done
  expect(tape.failed).toBe(true)
  expect(get).toHaveBeenCalledTimes(4)
  vi.useRealTimers()
})

test('a web page sent in place of the film counts as a failure', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('fetch', vi.fn(async (url: string) => url.endsWith('.json') ? answer(JSON.stringify(index)) : answer(new Uint8Array(500), 100)))
  const tape = new Tape('large'), done = tape.load(0)
  await vi.runAllTimersAsync(); await done
  expect(tape.failed).toBe(true)
  vi.useRealTimers()
})
