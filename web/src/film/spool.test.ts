import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { Spool } from './spool'
import type { Tape } from './tape'

/** 24 pictures, with a full one every 8. */
function tape(have = 24) {
  let tell = () => {}
  const t = { failed: false, index: { codec: 'avc1', width: 4, height: 4, setup: '' }, start: Array.from({ length: 24 }, (_, n) => n - (n % 8)), pieces: Array.from({ length: 24 }, (_, n) => (n < have ? new Uint8Array(1) : undefined)), listen: (f: () => void) => { tell = f; return () => { tell = () => {} } }, arrive() { this.pieces = this.pieces.map(() => new Uint8Array(1)); tell() } }
  return t as unknown as Tape & { arrive(): void }
}
let made = 0, gone = 0, decoded: number[] = [], broken = false
const gl = new Proxy({} as Record<string, unknown>, { get: (_, k) => (k === 'createTexture' ? () => ({ id: ++made }) : k === 'deleteTexture' ? () => { gone++ } : typeof k === 'string' && k === k.toUpperCase() ? 1 : () => {}) }) as unknown as WebGL2RenderingContext
const rest = () => new Promise((r) => setTimeout(r, 5))

beforeEach(() => {
  made = gone = 0; decoded = []; broken = false
  vi.stubGlobal('EncodedVideoChunk', class { constructor(readonly init: { type: string; timestamp: number }) {} })
  vi.stubGlobal('VideoDecoder', class {
    state = 'unconfigured'; private list: { type: string; timestamp: number }[] = []
    constructor(private to: { output(f: unknown): void }) {}
    configure() { this.state = 'configured' }
    close() { this.state = 'closed' }
    decode(c: { init: { type: string; timestamp: number } }) { this.list.push(c.init) }
    async flush() { if (broken) throw new Error('No'); expect(this.list[0].type).toBe('key'); for (const c of this.list.splice(0)) { decoded.push(c.timestamp / 1000); this.to.output({ timestamp: c.timestamp, close() {} }) } }
  })
})
afterEach(() => vi.unstubAllGlobals())

test('unpacks only what belongs to the pictures that are asked for', async () => {
  const s = new Spool(gl, tape(), 8, () => {})
  s.ask([9, 10]); await rest()
  expect(decoded).toEqual([8, 9, 10, 11, 12, 13, 14, 15])
  expect(s.get(9)).toBeTruthy(); expect(s.get(3)).toBeUndefined()
  s.ask([9, 10]); await rest()
  expect(decoded).toHaveLength(8)
})

test('uses the memory of old pictures again', async () => {
  const s = new Spool(gl, tape(), 8, () => {})
  for (const n of [1, 9, 17, 1, 9, 17]) { s.ask([n]); await rest(); expect(s.get(n)).toBeTruthy() }
  expect(made).toBeLessThanOrEqual(16)
  s.free(); expect(gone).toBe(made)
})

test('shows the nearest one until the right one has been downloaded', async () => {
  const t = tape(4), s = new Spool(gl, t, 8, () => {})
  s.ask([6]); await rest()
  expect(s.get(6)).toBeUndefined(); expect(s.nearest(6, 0, 7)).toBe(3); expect(s.nearest(6, 8, 15)).toBeUndefined()
  t.arrive(); await rest()
  expect(s.get(6)).toBeTruthy()
})

test('gives up after a few tries, once, and says so', async () => {
  const lost = vi.fn(), s = new Spool(gl, tape(), 8, lost)
  broken = true; s.ask([0]); await rest()
  expect(lost).toHaveBeenCalledTimes(1)
  s.ask([0]); await rest(); expect(lost).toHaveBeenCalledTimes(1)
})
