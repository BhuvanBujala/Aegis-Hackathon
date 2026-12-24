import board from '../../tools/film/board.json'
import { at } from '../film/moves'
import { land, matrices, PARTS } from '../film/stage'
import { clamp } from '../motion'
import { isNew, type Report } from '../report'

/** One thread is one thing one recorded run did: which version, which run, and what it touched. */
export interface Thread { from: 'A' | 'B'; run: number; to: string; bad: boolean }
export function threads(report: Report): Thread[] {
  const all = (['baseline', 'candidate'] as const).flatMap((variant) => report.runs.filter((r) => r.variant === variant && r.completed).map((r, run) => r.behaviorIds.map((to): Thread => ({ from: variant === 'baseline' ? 'A' : 'B', run, to, bad: variant === 'candidate' && isNew(report, to) }))))
  return all.flat()
}

type P = [x: number, y: number]
const WALL = -2.7, RIM = 1.065
/** The sun's direction, for the shadows on the wall. It has to agree with board.py. */
const AZ = 0.66, EL = 0.3, SUN = [Math.cos(EL) * Math.cos(AZ), -Math.sin(EL), -Math.cos(EL) * Math.sin(AZ)]
/** Always the same made-up number for the same thread, from 0 to 1. */
const chance = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x) }

/** Where everything is on the picture, 0 to 1 across and down. */
export function layout(name: 'wide' | 'tall', list: Thread[]) {
  const { size: [w, h], from, look, fov, pins } = board[name], all = matrices({ ...at(0), from, look, fov }).out
  const spot = (part: (typeof PARTS)[number], p: number[]): P => { const [u, v] = land(all, PARTS.indexOf(part), p); return [u, 0.5 + (v - 0.5) * (9 / 16) * (w / h)] }
  const pin = (id: string) => pins[id as keyof typeof pins]
  // A thread's shadow lies on the wall. The wall ends at the table, and so does the shadow.
  const shade = (x: number, y: number, z: number): P => { const k = (WALL - z) / SUN[2]; return spot('room', [x + SUN[0] * k, y + SUN[1] * k, WALL]) }
  const lines = list.map((t, n) => {
    const [x, y] = pin(t.to), left = t.from === 'A' ? -1 : 1, ox = (chance(n) - 0.5) * 1.1, oz = (chance(n + 400) - 0.5) * 0.5, turn = chance(n + 800) - 0.5
    const [cx, cz] = t.from === 'A' ? [0, -0.35] : [2.25, 0]
    return { a: spot(t.from, [ox, 0.5, oz]), b: spot('room', [x + left * 0.035 + turn * 0.02, y - 0.02 + turn * 0.05, WALL + 0.07 + chance(n + 90) * 0.08]), shadeA: shade(cx + ox, 0.5, cz + oz), shadeB: shade(x, y, WALL + 0.11) }
  })
  /** The near edge of a case. A thread comes up from behind it. */
  const edge = (part: 'A' | 'B') => {
    const ring: P[] = [], c = 0.14, hw = 0.95 - 0.045, hd = 0.625 - 0.045
    for (let q = 0; q < 4; q++) for (let i = 0; i <= 8; i++) { const a = (q + i / 8) * Math.PI / 2, sx = q === 0 || q === 3 ? 1 : -1, sz = q < 2 ? 1 : -1; ring.push(spot(part, [sx * (hw - c) + Math.cos(a) * c, RIM, sz * (hd - c) + Math.sin(a) * c])) }
    const low = ring.reduce((m, p, i) => p[0] < ring[m][0] ? i : m, 0), high = ring.reduce((m, p, i) => p[0] > ring[m][0] ? i : m, 0)
    const walk = (step: 1 | -1) => { const out: P[] = []; for (let i = low; ; i = (i + step + ring.length) % ring.length) { out.push(ring[i]); if (i === high) return out } }
    const mean = (l: P[]) => l.reduce((s, p) => s + p[1], 0) / l.length, one = walk(1), two = walk(-1)
    return mean(one) > mean(two) ? one : two
  }
  const heads = Object.values(pins).map(([x, y]) => { const c = spot('room', [x, y, WALL + 0.23]), r = spot('room', [x + 0.097, y, WALL + 0.23]); return { at: c, wide: r[0] - c[0] } })
  return { ratio: h / w, lines, edges: { A: edge('A'), B: edge('B') }, heads, floor: spot('room', [0, 0, WALL])[1], pins: Object.fromEntries(Object.entries(pins).map(([k, [x, y]]) => [k, spot('room', [x, y, WALL + 0.11])])) as Record<string, P> }
}

/** How long a run waits for the one before it, how long its own steps are apart, and how long a thread flies, in seconds. */
const NEXT = 0.36, STEP = 0.08, FLY = 0.55
export const starts = (list: Thread[]) => list.map((t, n) => t.run * NEXT + list.slice(0, n).filter((o) => o.from === t.from && o.run === t.run).length * STEP)
export const DONE = 9 * NEXT + 5 * STEP + FLY

/** The note each thread plays, as a piano key. The pins go up a scale from left to right and the runs climb it, so any sweep fits the music. The red ones are low and a little uneasy. */
const SCALE = [0, 2, 5, 7, 9], LOW = [50, 53, 57, 60, 62]
export function tuning(list: Thread[], across: (to: string) => number) {
  const order = [...new Set(list.map((t) => t.to))].sort((a, b) => across(a) - across(b))
  return list.map((t) => { const step = order.indexOf(t.to) * 2 + (t.run % 5); return t.bad ? LOW[t.run % 5] : 55 + Math.floor(step / 5) * 12 + SCALE[step % 5] })
}

const TONES = 4
/** One tight string. Pulled aside it makes a corner, and let go it swings the way a real one does: as a few pure waves that die out, the fine ones first. */
export class Twang {
  private readonly size = new Float32Array(TONES)
  private readonly speed = new Float32Array(TONES)
  held: { s: number; by: number } | null = null
  private readonly pitch: number
  /** How far aside it lets itself be pulled before it slips off, in screen points. */
  readonly slip: number
  constructor(n: number) { this.pitch = 24 + chance(n + 50) * 9; this.slip = 24 + chance(n + 70) * 66 }
  pull(s: number, by: number) { this.held = { s, by } }
  let() {
    if (!this.held) return
    const { s, by } = this.held, k = clamp(s, 0.06, 0.94)
    for (let n = 1; n <= TONES; n++) { this.size[n - 1] += (2 * by) / (n * n * Math.PI * Math.PI * k * (1 - k)) * Math.sin(n * Math.PI * k); this.speed[n - 1] = 0 }
    this.held = null
  }
  /** A knock, as when a thread arrives and pulls tight. */
  knock(by: number) { this.speed[0] += by * this.pitch; this.speed[1] -= by * this.pitch * 0.8 }
  get quiet() { return !this.held && this.size.every((a, n) => Math.abs(a) < 0.12 && Math.abs(this.speed[n]) < 4) }
  step(gap: number) {
    for (let left = Math.min(gap, 0.05); left > 0; left -= 1 / 240) {
      const dt = Math.min(left, 1 / 240)
      for (let n = 0; n < TONES; n++) { const w = this.pitch * (n + 1); this.speed[n] -= (w * w * this.size[n] + (2.5 + n * 2.4) * this.speed[n]) * dt; this.size[n] += this.speed[n] * dt }
    }
  }
  /** How far aside it is at a place along it, 0 to 1. */
  at(s: number) {
    let d = this.held ? this.held.by * (s < this.held.s ? s / this.held.s : (1 - s) / (1 - this.held.s)) : 0
    for (let n = 0; n < TONES; n++) d += this.size[n] * Math.sin((n + 1) * Math.PI * s)
    return d
  }
}
