import { clamp } from '../motion'

// A small world of boxes that fall, stack, topple and can be thrown. Everything happens in flat layers, one behind the other: a box only meets the ones in its own layer.
// It solves contacts the way Erin Catto's box2d-lite does: a few quick rounds of small pushes, starting from the pushes of the moment before.

export interface Body {
  x: number; y: number; turn: number; vx: number; vy: number; spin: number
  /** Half as wide and half as high. */
  w: number; h: number
  layer: number
  /** Small moves that only take boxes out of each other. They never turn into speed, or a stack would hop. */
  mx: number; my: number; mturn: number
}
interface Touch { a: Body; b: Body | null; id: string; x: number; y: number; nx: number; ny: number; deep: number; push: number; rub: number; mn: number; mt: number; bounce: number; out: number }
interface Grip { body: Body; lx: number; ly: number; x: number; y: number }

const STEP = 1 / 120, ROUNDS = 10, RUB = 0.42, SLOP = 0.006, NEAR = 0.012, FALL = -13
const weight = (b: Body) => 1 / (4 * b.w * b.h)
const inertia = (b: Body) => (3 * weight(b)) / (b.w * b.w + b.h * b.h)

/** Where two boxes touch, or nearly do: up to two points, how deep, and which way pushes them apart (from a to b). */
export function meet(a: Body, b: Body) {
  const ca = Math.cos(a.turn), sa = Math.sin(a.turn), cb = Math.cos(b.turn), sb = Math.sin(b.turn), dx = b.x - a.x, dy = b.y - a.y
  // The four directions that could separate them: the two sides of each box
  let best = { deep: Infinity, nx: 0, ny: 0, mine: true }
  for (let k = 0; k < 4; k++) {
    const mine = k < 2, c = mine ? ca : cb, s = mine ? sa : sb, ax = k % 2 ? -s : c, ay = k % 2 ? c : s, far = dx * ax + dy * ay
    const reach = (o: Body, co: number, si: number) => o.w * Math.abs(co * ax + si * ay) + o.h * Math.abs(-si * ax + co * ay)
    const deep = reach(a, ca, sa) + reach(b, cb, sb) - Math.abs(far)
    if (deep <= -NEAR) return null
    // A small lead for the first box keeps the answer from flipping back and forth
    if (deep < best.deep * (mine ? 1 : 0.96) - (mine ? 0 : 0.002)) best = { deep, nx: far < 0 ? -ax : ax, ny: far < 0 ? -ay : ay, mine }
  }
  // The side that gives the direction, and the side of the other box that faces it
  const { nx, ny, mine } = best, r = mine ? a : b, o = mine ? b : a, sign = mine ? 1 : -1, fx = nx * sign, fy = ny * sign
  const cr = Math.cos(r.turn), sr = Math.sin(r.turn), co = Math.cos(o.turn), so = Math.sin(o.turn)
  const lx = -(fx * co + fy * so), ly = -(-fx * so + fy * co), flat = Math.abs(lx) * 1 > Math.abs(ly)
  const ends = flat ? [[Math.sign(lx) * o.w, -o.h], [Math.sign(lx) * o.w, o.h]] : [[-o.w, Math.sign(ly) * o.h], [o.w, Math.sign(ly) * o.h]]
  let p = ends.map(([x, y], n) => ({ x: o.x + x * co - y * so, y: o.y + x * so + y * co, id: `${flat ? 'x' : 'y'}${n}` }))
  // Cut that side to the width of the first one
  const wide = Math.abs(fx * cr + fy * sr) > 0.5 ? r.h : r.w, tx = -fy, ty = fx
  for (const way of [1, -1]) {
    const over = p.map((q) => ((q.x - r.x) * tx + (q.y - r.y) * ty) * way - wide)
    if (over[0] > 0 && over[1] > 0) return null
    if (over[0] > 0 || over[1] > 0) {
      const n = over[0] > 0 ? 0 : 1, k = over[n] / (over[n] - over[1 - n]), out = p[n], stay = p[1 - n], cut = { x: out.x + (stay.x - out.x) * k, y: out.y + (stay.y - out.y) * k, id: `${out.id}c${way}` }
      p = n ? [stay, cut] : [cut, stay]
    }
  }
  const front = Math.abs(fx * cr + fy * sr) > 0.5 ? r.w : r.h
  const points = p.map((q) => ({ ...q, deep: front - ((q.x - r.x) * fx + (q.y - r.y) * fy) })).filter((q) => q.deep > -NEAR).map((q) => ({ x: q.x + fx * q.deep / 2, y: q.y + fy * q.deep / 2, deep: q.deep, id: `${mine ? 'a' : 'b'}${q.id}` }))
  return points.length ? { nx, ny, points } : null
}

export class World {
  readonly bodies: Body[] = []
  /** Half the width of the floor. */
  side = 6
  grip: Grip | null = null
  /** Nothing has moved for a while. */
  calm = true
  private touches: Touch[] = []
  private still = 0
  private left = 0

  add(body: Partial<Body> & { w: number; h: number }) { const b: Body = { x: 0, y: 0, turn: 0, vx: 0, vy: 0, spin: 0, layer: 0, mx: 0, my: 0, mturn: 0, ...body }; this.bodies.push(b); this.wake(); return b }
  clear() { this.bodies.length = 0; this.touches = []; this.grip = null; this.wake() }
  wake() { this.calm = false; this.still = 0 }

  /** The box at a point of a layer. */
  at(x: number, y: number, layer: number, room = 0) { return this.bodies.findLast((b) => { const c = Math.cos(b.turn), s = Math.sin(b.turn), dx = x - b.x, dy = y - b.y; return b.layer === layer && Math.abs(dx * c + dy * s) <= b.w + room && Math.abs(-dx * s + dy * c) <= b.h + room }) }
  grab(body: Body, x: number, y: number) { const c = Math.cos(body.turn), s = Math.sin(body.turn), dx = x - body.x, dy = y - body.y; this.grip = { body, lx: dx * c + dy * s, ly: -dx * s + dy * c, x, y }; this.wake() }
  drag(x: number, y: number) { if (this.grip) { this.grip.x = x; this.grip.y = y; this.wake() } }
  drop() { this.grip = null; this.wake() }

  /** Lets time pass without anyone watching. */
  skip(seconds: number) { for (let n = Math.round(seconds / STEP); n > 0 && !this.calm; n--) this.once() }
  step(gap: number) {
    if (this.calm) return
    this.left = Math.min(this.left + gap, 0.05)
    while (this.left >= STEP) { this.once(); this.left -= STEP }
  }

  private once() {
    const h = STEP, was = new Map(this.touches.map((t) => [`${this.name(t.a)}|${this.name(t.b)}|${t.id}`, t])), all = this.bodies
    this.touches = []
    const touch = (a: Body, b: Body | null, id: string, x: number, y: number, nx: number, ny: number, deep: number) => {
      const old = was.get(`${this.name(a)}|${this.name(b)}|${id}`), rn = (o: Body) => (x - o.x) * ny - (y - o.y) * nx, rt = (o: Body) => (x - o.x) * nx + (y - o.y) * ny
      const sum = (r: (o: Body) => number) => weight(a) + inertia(a) * r(a) ** 2 + (b ? weight(b) + inertia(b) * r(b) ** 2 : 0)
      const t: Touch = { a, b, id, x, y, nx, ny, deep, push: old?.push ?? 0, rub: old?.rub ?? 0, mn: 1 / sum(rn), mt: 1 / sum(rt), bounce: 0, out: 0 }
      const [vn] = this.speed(t)
      t.bounce = deep < 0 ? deep / h : vn < -1.6 ? -0.16 * vn : 0
      this.touches.push(t)
    }
    for (let i = 0; i < all.length; i++) {
      const a = all[i], c = Math.cos(a.turn), s = Math.sin(a.turn), ex = Math.abs(c) * a.w + Math.abs(s) * a.h, ey = Math.abs(s) * a.w + Math.abs(c) * a.h
      if (a.y - ey < NEAR || Math.abs(a.x) + ex > this.side - NEAR) [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([u, v], n) => {
        const x = a.x + u * a.w * c - v * a.h * s, y = a.y + u * a.w * s + v * a.h * c
        if (y < NEAR) touch(a, null, `f${n}`, x, y, 0, -1, -y)
        if (x < NEAR - this.side) touch(a, null, `l${n}`, x, y, -1, 0, -this.side - x)
        if (x > this.side - NEAR) touch(a, null, `r${n}`, x, y, 1, 0, x - this.side)
      })
      for (let j = i + 1; j < all.length; j++) {
        const b = all[j], far = Math.hypot(a.w, a.h) + Math.hypot(b.w, b.h)
        if (a.layer !== b.layer || Math.abs(a.x - b.x) > far || Math.abs(a.y - b.y) > far) continue
        const m = meet(a, b)
        m?.points.forEach((p) => touch(a, b, p.id, p.x, p.y, m.nx, m.ny, p.deep))
      }
    }
    // How hard things hit is read above, before anything is pushed. A tall stack would hop otherwise.
    for (const b of all) b.vy += FALL * h
    for (const t of this.touches) this.shove(t, t.push, t.rub)
    for (let n = 0; n < ROUNDS; n++) {
      if (this.grip) this.hold(this.grip)
      for (const t of this.touches) {
        const [vn, vt] = this.speed(t), more = t.mn * (t.bounce - vn), push = Math.max(0, t.push + more), limit = RUB * push, rub = clamp(t.rub - t.mt * vt, -limit, limit)
        this.shove(t, push - t.push, rub - t.rub); t.push = push; t.rub = rub
        // The same again, for how far they are inside each other
        const out = Math.max(0, t.out + t.mn * ((0.18 / h) * Math.max(0, t.deep - SLOP) - this.speed(t, true)[0]))
        if (out !== t.out) { this.shove(t, out - t.out, 0, true); t.out = out }
      }
    }
    let most = 0
    for (const b of all) {
      const slow = Math.hypot(b.vx, b.vy) < 0.12 && Math.abs(b.spin) < 0.2 ? 0.96 : 0.9995
      b.vx = clamp(b.vx * slow, -26, 26); b.vy = clamp(b.vy * slow, -26, 26); b.spin = clamp(b.spin * slow * 0.999, -14, 14)
      b.x += (b.vx + b.mx) * h; b.y += (b.vy + b.my) * h; b.turn += (b.spin + b.mturn) * h; b.mx = b.my = b.mturn = 0
      most = Math.max(most, Math.hypot(b.vx, b.vy), Math.abs(b.spin) * 0.6)
    }
    this.still = most < 0.06 && !this.grip ? this.still + h : 0
    if (this.still > 0.4) { this.calm = true; for (const b of all) b.vx = b.vy = b.spin = 0 }
  }
  private names = new WeakMap<Body, number>()
  private last = 0
  private name(b: Body | null) { if (!b) return 0; let n = this.names.get(b); if (!n) this.names.set(b, n = ++this.last); return n }
  /** How fast two boxes come together, and slide along each other, where they touch. */
  private speed({ a, b, x, y, nx, ny }: Touch, move = false) {
    const ax = move ? a.mx : a.vx, ay = move ? a.my : a.vy, as = move ? a.mturn : a.spin, bx = b ? (move ? b.mx : b.vx) : 0, by = b ? (move ? b.my : b.vy) : 0, bs = b ? (move ? b.mturn : b.spin) : 0
    const vx = bx - (b ? bs * (y - b.y) : 0) - (ax - as * (y - a.y)), vy = by + (b ? bs * (x - b.x) : 0) - (ay + as * (x - a.x))
    return [vx * nx + vy * ny, vx * -ny + vy * nx]
  }
  private shove({ a, b, x, y, nx, ny }: Touch, push: number, rub: number, move = false) {
    const px = nx * push - ny * rub, py = ny * push + nx * rub
    const one = (o: Body, k: number) => {
      const w = weight(o) * k, s = inertia(o) * k * ((x - o.x) * py - (y - o.y) * px)
      if (move) { o.mx += px * w; o.my += py * w; o.mturn += s } else { o.vx += px * w; o.vy += py * w; o.spin += s }
    }
    one(a, -1); if (b) one(b, 1)
  }
  /** The hand: a stiff, well damped spring between the pointer and the spot that was taken hold of. */
  private hold({ body: b, lx, ly, x, y }: Grip) {
    const c = Math.cos(b.turn), s = Math.sin(b.turn), rx = lx * c - ly * s, ry = lx * s + ly * c, want = 14
    const dx = clamp((x - b.x - rx) * want, -22, 22), dy = clamp((y - b.y - ry) * want, -22, 22), vx = b.vx - b.spin * ry, vy = b.vy + b.spin * rx, m = 1 / (weight(b) + inertia(b) * (rx * rx + ry * ry))
    const px = (dx - vx) * m * 0.35, py = (dy - vy) * m * 0.35
    b.vx += px * weight(b); b.vy += py * weight(b); b.spin = (b.spin + inertia(b) * (rx * py - ry * px)) * 0.985
  }
}
