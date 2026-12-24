import { useEffect, useRef, type RefObject } from 'react'
import { clamp, ease } from '../motion'
import type { Reel } from './reel'
import { BOXES, type carry, land, PARTS } from './stage'

type Part = (typeof PARTS)[number]
/** For each part: how far it has been pulled away (across, up, towards you) and how far it has turned about those three. */
export const SIX = 6
const N = PARTS.length * SIX

/** How far each part can be pulled at a moment, and whether only upward. A `free` one goes wherever the pointer goes: it was photographed by itself, and its shadow goes with it. */
export function reach(part: Part, moment: number): { far: number; up?: boolean; free?: boolean } | null {
  if (moment < 44) return part === 'lidA' || part === 'lidB' ? { far: 0.4, up: true } : null
  if (moment > 104 && moment < 142) return /^(lid|tray|floor|key)/.test(part) ? { far: 2.8, free: true } : null
  if (moment > 172 && moment < 197) return part === 'floor' ? { far: 0.16 } : null
  if (moment > 218 && moment < 243) return part === 'key' ? { far: 0.14 } : null
  return null
}

/** What moves when a part is taken hold of. In the opening the whole case is a handle for its lid. */
export function takes(part: Part, moment: number): Part | null {
  const to = moment < 44 && part === 'A' ? 'lidA' : moment < 44 && part === 'B' ? 'lidB' : part
  return reach(to, moment) ? to : null
}

/** Which part is under a point of the picture: the closest one whose outline the point is inside of. */
export function pick(all: Float32Array, u: number, v: number, takes: (part: Part) => Part | null) {
  let best = 0, near = Infinity
  PARTS.forEach((name, n) => {
    const box = BOXES[name], to = box && takes(name)
    if (!box || !to) return
    const [low, high] = box, corners = Array.from({ length: 8 }, (_, i) => land(all, n, [0, 1, 2].map((k) => (i >> k & 1 ? high : low)[k])))
    if (corners.some((c) => c[2] <= 0)) return
    const far = corners.reduce((sum, c) => sum + c[2], 0) / 8
    if (far < near && inside(corners, u, v)) { near = far; best = PARTS.indexOf(to) }
  })
  return best
}
/** Inside the smallest outline around some points, with a little to spare for thin things. */
function inside(points: number[][], u: number, v: number, spare = 0.006) {
  for (let i = 0; i < 24; i++) {
    const a = i / 24 * Math.PI * 2, x = Math.cos(a), y = Math.sin(a)
    if (u * x + v * y > Math.max(...points.map((p) => p[0] * x + p[1] * y)) + spare) return false
  }
  return true
}
/** Follows closely at first and then holds back more and more, like something on elastic. It never gets past `far`. */
export const elastic = (pull: number, far: number) => far * (1 - Math.exp(-Math.abs(pull) / far)) * Math.sign(pull)

/** Goes along exactly for most of the way, and only holds back close to the end. */
export const leash = (pull: number, far: number) => { const free = far * 0.7; return Math.abs(pull) < free ? pull : (free + elastic(Math.abs(pull) - free, far - free)) * Math.sign(pull) }
/** Pulled this far, a part counts as taken out. */
const AWAY = 0.95
/** The moment at which the parts hang apart, and the one at which the plate is clear of the tray and the key on its way out. */
const HUNG = 125, CLEAR = 161
type Carry = (part: number, held: number[], u: number, v: number, near: number, lean: number[]) => ReturnType<typeof carry> | null

/** Everything that can be picked up in the scene, each part on its own spring. */
export class Hands {
  readonly at = new Float32Array(N)
  private readonly speed = new Float32Array(N)
  private readonly aim = new Float32Array(N)
  /** Where the pointer is on the picture, and how much its light is on. */
  readonly light = { u: 0.5, v: 0.5, on: 0 }
  /** The round window into the closed cases. It goes with the pointer, and when nobody points it wanders from one case to the other by itself. */
  readonly glass = { u: 0.56, v: 0.69, on: 0 }
  private alone = 0
  over = 0
  held = 0
  /** How far the held part has been pulled, 0 to 1. */
  pulled = 0
  private lit = 0
  moving = false
  /** For parts that hang freely. How much each one is drawn over everything else, how far it has left its place, and how much of the scene is put together from its parts, all 0 to 1. */
  readonly above = new Float32Array(PARTS.length)
  readonly off = new Float32Array(PARTS.length)
  apart = 0
  /** Where the held part is held, and where the pointer wants that point to be. */
  /** A part that was taken out. It goes on from where it was let go, and is on the film's own path by the time it is clear of the others. */
  private gone: { part: number; from: Float32Array; since: number; last: number } | null = null
  private grasp: { point: number[]; u: number; v: number; near: number; lean: number[]; carry: Carry } | null = null

  point(u: number, v: number, lit = 1) { this.light.u = u; this.light.v = v; this.lit = lit }
  away() { this.lit = 0; this.over = 0 }
  grab(part: number) { this.held = part; this.pulled = 0; this.grasp = null; this.gone = null }
  /** Takes hold of a free part by one of its points. */
  hold(part: number, point: number[], u: number, v: number, carry: Carry) {
    this.grab(part)
    // It may still be on its way back from the last time, a little turned
    const k = part * SIX, near = this.at[k + 2], own = carry(part, point, u, v, near, [0, 0])
    this.grasp = { point, u, v, near, lean: own ? [this.at[k + 3] - own[3], this.at[k + 4] - own[4]] : [0, 0], carry }
  }
  to(u: number, v: number, far: number) { if (this.grasp) { this.grasp.u = u; this.grasp.v = v; this.pulled = far / AWAY } }
  /** Lets go of a part that has been taken out, while the film goes on from here. */
  send(moment: number) { const part = this.held, k = part * SIX; this.drop(); if (part) this.gone = { part, from: this.at.slice(k, k + SIX), since: moment, last: moment } }
  /** A held part goes exactly where the pointer is. Only its turning is loose, so it swings a little when it's moved fast. */
  private follow(gap: number) {
    const g = this.grasp!, k = this.held * SIX, room = reach(PARTS[this.held], 125)!, soft = 1 - Math.exp(-gap * 12)
    g.near += (0.3 - g.near) * soft
    g.lean[0] += (clamp(this.speed[k + 1] * -0.035, -0.14, 0.14) - g.lean[0]) * soft; g.lean[1] += (clamp(this.speed[k] * 0.035, -0.14, 0.14) - g.lean[1]) * soft
    const by = g.carry(this.held, g.point, g.u, g.v, g.near, g.lean)
    if (!by) return
    const long = Math.hypot(by[0], by[1]), keep = long ? leash(long, room.far) / long : 1
    by[0] *= keep; by[1] *= keep
    for (let i = 0; i < SIX; i++) { this.speed[k + i] += (clamp((by[i] - this.at[k + i]) / Math.max(gap, 1 / 240), -7, 7) - this.speed[k + i]) * (1 - Math.exp(-gap * 20)); this.at[k + i] = by[i] }
  }
  /** Pulls the held part. Lengths are in the scene's own measure. */
  pull(x: number, y: number, moment: number) {
    const room = this.held && reach(PARTS[this.held], moment)
    if (!room) return this.drop()
    const k = this.held * SIX, long = Math.hypot(x, y) || 1, far = elastic(long, room.far)
    this.aim.fill(0, k, k + SIX)
    if (room.up) this.aim[k + 1] = Math.max(0, elastic(y, room.far))
    else { this.aim.set([(x / long) * far, (y / long) * far, 0.22], k); this.aim[k + 3] = clamp(-y * 0.32, -0.5, 0.5); this.aim[k + 4] = clamp(x * 0.42, -0.6, 0.6) }
    this.pulled = far / room.far
  }
  drop() { if (this.held) this.aim.fill(0, this.held * SIX, this.held * SIX + SIX); this.held = 0; this.pulled = 0; this.grasp = null }

  private look(gap: number) {
    const g = this.glass
    this.alone = this.lit ? 0 : this.alone + gap
    // It starts at the old version, waits a little on each case, and never hurries
    const wait = this.alone - 1.1, turn = (Math.max(0, wait) / 9) % 1, there = ease(0.12, 0.42, turn) - ease(0.62, 0.92, turn)
    const [u, v] = this.lit ? [this.light.u, this.light.v] : wait > 0 ? [0.572 + there * 0.262, 0.7 - Math.sin(turn * Math.PI * 4) * 0.012] : [g.u, g.v]
    const k = 1 - Math.exp(-gap * (this.lit ? 16 : 3.2))
    g.u += (u - g.u) * k; g.v += (v - g.v) * k
    g.on += ((this.held || !(this.lit || wait > 0) ? 0 : 1) - g.on) * (1 - Math.exp(-gap * 6))
    if (g.on < 0.004) g.on = 0
  }
  step(gap: number, moment: number) {
    if (this.held && !reach(PARTS[this.held], moment)) this.drop()
    this.light.on += (this.lit - this.light.on) * (1 - Math.exp(-gap * 5))
    if (this.light.on < 0.004) this.light.on = 0
    if (moment < 12) this.look(gap)
    if (this.held && this.grasp && gap > 0) this.follow(gap)
    let most = 0
    if (this.gone) {
      const g = this.gone, k = g.part * SIX, left = 1 - ease(g.since, CLEAR - 4, moment)
      for (let i = 0; i < SIX; i++) { this.at[k + i] = g.from[i] * left; this.speed[k + i] = 0 }
      // Turned back halfway, it swings home from where it is
      if (moment < g.last - 0.01 || moment >= CLEAR) this.gone = null
      else { g.last = moment; most = 1 }
    }
    for (let left = Math.min(gap, 0.05); left > 0; left -= 1 / 240) {
      const dt = Math.min(left, 1 / 240)
      for (let i = 0; i < N; i++) {
        const part = Math.floor(i / SIX), axis = i % SIX, hold = part === this.held
        if (part === this.gone?.part) continue
        if (hold && this.grasp) { most = 1; continue }
        // Something pointed at leans in a little, so it's clear that it can be picked up
        let to = this.aim[i]
        const room = part ? reach(PARTS[part], moment) : null
        if (!hold && part === this.over && room) { to = room.up ? (axis === 1 && !this.glass.on ? 0.11 : 0) : axis === 2 ? 0.12 : axis === 3 ? 0.05 : 0 }
        // Held, it keeps up with the hand. Let go, it swings back and settles.
        const stiff = hold ? 1600 : 90, drag = hold ? 72 : room ? 14 : 8.5
        this.speed[i] += (stiff * (to - this.at[i]) - drag * this.speed[i]) * dt
        this.at[i] += this.speed[i] * dt
        most = Math.max(most, Math.abs(this.at[i]), Math.abs(this.speed[i]) * 0.1)
      }
    }
    // A lid can't go down into its own case
    if (moment < 50) for (const name of ['lidA', 'lidB'] as const) { const y = PARTS.indexOf(name) * SIX + 1; if (this.at[y] < 0) { this.at[y] = 0; this.speed[y] = Math.abs(this.speed[y]) * 0.28 } }
    // A free part that is held goes over everything else, and back in between once it is home. Both take a moment, so nothing jumps.
    const end = this.gone ? CLEAR : 150, loose = moment > 96 && moment < end, turn = gap / 0.12, stirred = loose && (most > 0.0008 || Math.abs(moment - HUNG) < 0.5)
    for (let n = 1; n < PARTS.length; n++) {
      const away = Math.hypot(this.at[n * SIX], this.at[n * SIX + 1], this.at[n * SIX + 2]), over = loose && (n === this.held || n === this.gone?.part || (this.above[n] > 0 && away > 0.15))
      this.above[n] = clamp(this.above[n] + (over ? turn : -turn)); this.off[n] = !loose ? 0 : n === this.gone?.part ? Math.max(this.off[n], ease(0.13, 0.42, away)) : ease(0.13, 0.42, away)
    }
    this.apart = loose ? Math.min(clamp(this.apart + (stirred ? turn : -turn)), 1 - ease(end - (this.gone ? 5 : 8), end, moment)) : 0
    this.moving = most > 0.0008
    if (most <= 0.0008) { this.at.fill(0); this.speed.fill(0) }
  }
}

/** Lets the mouse or a finger pick up the parts of a film. `moment` says where the film is. `onPull` hears how far a part has been pulled: when it is let go, or right away for one that can't go far. If it returns true, the part has been taken and doesn't swing back. */
export function useHands(box: RefObject<HTMLElement | null>, reel: RefObject<Reel | null>, moment: () => number, on: boolean, onPull?: (part: Part, pulled: number) => boolean | void) {
  const hands = useRef<Hands>(null); hands.current ??= new Hands()
  const now = useRef({ moment, onPull }); now.current = { moment, onPull }
  useEffect(() => {
    const el = box.current, h = hands.current!
    if (!on || !el) return
    let start = [0, 0], finger = -1
    const place = (e: PointerEvent) => { const r = el.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height] }
    const can = (part: Part) => takes(part, now.current.moment())
    const busy = (e: PointerEvent) => !!(e.target as Element).closest('a, button, input, label, form')
    const find = (e: PointerEvent) => { const [x, y] = place(e); return busy(e) ? 0 : reel.current?.pick(x, y, can) ?? 0 }
    const take = (part: number, [x, y]: number[]) => {
      const point = reach(PARTS[part], now.current.moment())?.free && reel.current?.grip(part, x, y), to = reel.current?.inside(x, y)
      if (point && to) h.hold(part, point, to[0], to[1], (...a) => reel.current?.carry(...a) ?? null); else h.grab(part)
    }
    const move = (e: PointerEvent) => {
      const [x, y] = place(e)
      if (finger === e.pointerId) {
        const part = h.held, d = reel.current?.drag(part, x - start[0], y - start[1]), to = reel.current?.inside(x, y)
        if (d && to && part && reach(PARTS[part], now.current.moment())?.free) h.to(to[0], to[1], Math.hypot(d[0], d[1]))
        else if (d) h.pull(d[0], d[1], now.current.moment())
        if (h.held && !reach(PARTS[h.held], now.current.moment())?.free && now.current.onPull?.(PARTS[h.held], h.pulled)) up(e)
      } else if (e.pointerType === 'mouse') h.over = find(e)
      const spot = reel.current?.inside(x, y)
      if (spot && e.pointerType === 'mouse') h.point(spot[0], spot[1])
      el.style.cursor = h.held ? 'grabbing' : h.over ? 'grab' : ''
    }
    const down = (e: PointerEvent) => {
      if (e.button || finger >= 0) return
      const part = find(e)
      if (!part) return
      if (e.pointerType === 'mouse') e.preventDefault() // no text selection while pulling
      finger = e.pointerId; start = place(e); take(part, start); el.setPointerCapture(finger); el.style.cursor = 'grabbing'
    }
    const up = (e: PointerEvent) => {
      if (e.pointerId !== finger) return
      if (el.hasPointerCapture(finger)) el.releasePointerCapture(finger)
      finger = -1
      const part = PARTS[h.held], m = now.current.moment()
      if (e.type === 'pointerup' && h.held && reach(part, m)?.free && now.current.onPull?.(part, h.pulled)) h.send(m); else h.drop()
      el.style.cursor = h.over ? 'grab' : ''
    }
    const leave = () => h.away()
    const all = { pointermove: move, pointerdown: down, pointerup: up, pointercancel: up, pointerleave: leave }
    for (const [k, f] of Object.entries(all)) el.addEventListener(k, f as EventListener)
    return () => { for (const [k, f] of Object.entries(all)) el.removeEventListener(k, f as EventListener); h.drop(); h.away(); el.style.cursor = '' }
  }, [box, reel, on])
  return hands.current
}
