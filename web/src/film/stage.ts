import { at, type Pose } from './moves'

// The film's own three-dimensional scene, as numbers. It has to agree with tools/film/scene.py to the pixel: stage.test.ts checks that it does.

/** One matrix for each thing that moves on its own, in this order. */
export const PARTS = ['room', 'A', 'lidA', 'B', 'lidB', 'tray', 'floor', 'key'] as const
/** The space each part takes up, from its lowest corner to its highest. The key's tag is left out: it hangs down inside the tray. */
export const BOXES: Partial<Record<(typeof PARTS)[number], [number[], number[]]>> = { A: [[-0.95, 0, -0.625], [0.95, 1.065, 0.625]], B: [[-0.95, 0, -0.625], [0.95, 1.065, 0.625]], lidA: [[-0.95, -0.026, 0], [0.95, 0.13, 1.256]], lidB: [[-0.95, -0.026, 0], [0.95, 0.13, 1.256]], tray: [[-0.894, 0.09, -0.569], [0.894, 0.405, 0.569]], floor: [[-0.889, 0, -0.564], [0.889, 0.03, 0.564]], key: [[-0.732, -0.015, -0.207], [0.57, 0.056, 0.21]] }
export const NEAR = 0.1, FAR = 60
type M = Float32Array

export function times(a: M, b: M, out = new Float32Array(16)) {
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) out[c * 4 + r] = a[r] * b[c * 4] + a[r + 4] * b[c * 4 + 1] + a[r + 8] * b[c * 4 + 2] + a[r + 12] * b[c * 4 + 3]
  return out
}
/** Moved to x, y, z after turning about each axis: z first, then y, then x. */
function put(x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) {
  const a = Math.cos(rx), b = Math.sin(rx), c = Math.cos(ry), d = Math.sin(ry), e = Math.cos(rz), f = Math.sin(rz)
  return Float32Array.of(c * e, a * f + b * e * d, b * f - a * e * d, 0, -c * f, a * e - b * f * d, b * e + a * f * d, 0, d, -b * c, a * c, 0, x, y, z, 1)
}
const unit = (v: number[]) => { const l = Math.hypot(...v); return v.map((x) => x / l) }
const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

const A = put(0, 0, -0.35, 0, 0.17), B = put(2.25, 0, 0, 0, -0.13)
/** The hinge line of a lid, and how high the hidden plate and the key start. */
const LID = [1.074, -0.631], PLATE = 0.405, KEY = 0.13

/** Something small laid over the film as it's shown: a lean of the camera, a slow bob for what floats, and what a hand is doing to each part (see hands.ts). */
export interface Nudge { x: number; y: number; bob: number; hands?: Float32Array }
/** Turns something about its own middle and moves it: `by` is across, up, towards you, and a turn about each of those. */
function handle(m: M, box: [number[], number[]], by: Float32Array) {
  const mid = box[0].map((v, i) => (v + box[1][i]) / 2), c = [0, 1, 2].map((r) => m[r] * mid[0] + m[r + 4] * mid[1] + m[r + 8] * mid[2] + m[r + 12])
  return times(put(c[0] + by[0], c[1] + by[1], c[2] + by[2], by[3], by[4], by[5]), times(put(-c[0], -c[1], -c[2]), m))
}

/** What a point of each part is multiplied by to land on the picture. Every picture is 16 by 9. */
export function matrices(s: Pose, nudge?: Nudge) {
  let from = s.from
  const back = unit(from.map((v, i) => v - s.look[i])), side = unit(cross([0, 1, 0], back))
  if (nudge) { const far = Math.hypot(...from.map((v, i) => v - s.look[i])); from = from.map((v, i) => v + side[i] * nudge.x * far * 0.045 - (i === 1 ? nudge.y * far * 0.022 : 0)) }
  const z = unit(from.map((v, i) => v - s.look[i])), x = unit(cross([0, 1, 0], z)), y = cross(z, x), t = Math.tan((s.fov * Math.PI) / 360)
  const view = Float32Array.of(x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, from), -dot(y, from), -dot(z, from), 1)
  const lens = Float32Array.of(9 / 16 / t, 0, 0, 0, 0, 1 / t, 0, 0, 0, 0, (FAR + NEAR) / (NEAR - FAR), -1, 0, 0, (2 * FAR * NEAR) / (NEAR - FAR), 0)
  const eye = times(lens, view)
  // Things bob out of step with each other, and only once they are well clear of the case
  const bob = (up: number, phase: number) => nudge ? Math.min(1, Math.max(0, up - 0.6)) * 0.014 * Math.sin(nudge.bob * 0.9 + phase) : 0
  const inA = (m: M) => times(A, m), inB = (m: M) => times(B, m)
  const homes = [
    put(0, 0, 0), A, inA(put(0, LID[0] + s.liftA + bob(s.liftA, 0), LID[1])), B, inB(put(0, LID[0] + s.liftB + bob(s.liftB, 0.7), LID[1])),
    inB(put(0, s.trayUp + bob(s.trayUp, 2.6), 0)),
    inB(put(s.floorX, PLATE + s.floorUp + bob(s.floorUp, 1.4), s.floorZ, s.tilt, s.spin, s.yaw)),
    inB(put(0.02 + s.keyX, KEY + s.keyUp + bob(s.keyUp, 2), s.keyZ, s.keyTilt, s.keySpin)),
  ]
  if (nudge?.hands) homes.forEach((m, n) => { const box = BOXES[PARTS[n]], by = nudge.hands!.subarray(n * 6, n * 6 + 6); if (box && by.some((v) => v)) homes[n] = handle(m, box, by) })
  const out = new Float32Array(16 * PARTS.length), high = new Float32Array(4 * PARTS.length), home = new Float32Array(16 * PARTS.length)
  homes.forEach((m, n) => { home.set(m, n * 16); out.set(times(eye, m), n * 16); high.set([m[1], m[5], m[9], m[13]], n * 4) })
  /** `eye` is where the camera stands, `side` and `rise` are its right and its up, and `half` is how much it sees of what is one step away, up from the middle. */
  return { out, high, home, eye: from, side: x, rise: y, back: z, half: t }
}
/** The matrices at a moment, and beside them what gives the height of any point above the table. */
export const stand = (moment: number, nudge?: Nudge) => matrices(at(moment), nudge)
export const stage = (moment: number, nudge?: Nudge) => stand(moment, nudge).out

/** Where a point of a part lands: 0 to 1 across, 0 to 1 down, and how far away it is. */
export function land(all: Float32Array, part: number, p: number[]) {
  const m = all.subarray(part * 16, part * 16 + 16), [x, y, , w] = [0, 1, 2, 3].map((r) => m[r] * p[0] + m[r + 4] * p[1] + m[r + 8] * p[2] + m[r + 12])
  return [(x / w + 1) / 2, (1 - y / w) / 2, w]
}

/** The other way round: from the scene back into a part's own measure. Parts are only ever moved and turned, never stretched. */
export function into(home: Float32Array, part: number, out = new Float32Array(16), at = 0) {
  const m = home.subarray(part * 16, part * 16 + 16)
  for (let r = 0; r < 3; r++) { for (let c = 0; c < 3; c++) out[at + c * 4 + r] = m[r * 4 + c]; out[at + 12 + r] = -(m[r * 4] * m[12] + m[r * 4 + 1] * m[13] + m[r * 4 + 2] * m[14]); out[at + r * 4 + 3] = 0 }
  out[at + 15] = 1
  return out
}
const middle = (part: number) => { const [low, high] = BOXES[PARTS[part]]!; return low.map((v, i) => (v + high[i]) / 2) }
const through = (m: Float32Array, part: number, p: number[]) => [0, 1, 2].map((r) => m[part * 16 + r] * p[0] + m[part * 16 + r + 4] * p[1] + m[part * 16 + r + 8] * p[2] + m[part * 16 + r + 12])
/** Which point of a part is under a point of the picture, as deep in the scene as the part's own middle. */
export function grip(s: ReturnType<typeof matrices>, part: number, u: number, v: number) {
  const far = land(s.out, part, middle(part))[2], x = (u * 2 - 1) * s.half * (16 / 9), y = (1 - v * 2) * s.half
  const spot = s.eye.map((e, i) => e + (-s.back[i] + s.side[i] * x + s.rise[i] * y) * far)
  return through(into(s.home, part), 0, spot)
}
/**
 * What a hand has to do to a part so that the point it is held by stays exactly under a point of the picture. The part comes `near`er
 * by that much, and it keeps turning the side toward the camera that was photographed. `lean` is a little extra turn on top.
 */
export function carry(moment: number, nudge: Nudge, part: number, held: number[], u: number, v: number, near: number, lean: number[] = [0, 0]) {
  const by = new Float32Array(6 * PARTS.length), own = by.subarray(part * 6, part * 6 + 6), rest = stand(moment, { ...nudge, hands: undefined }), mid = through(rest.home, part, middle(part)).map((c, i) => c - rest.eye[i])
  own[2] = near
  for (let i = 0; i < 4; i++) {
    const [x, y, z] = [0, 1, 2].map((k) => mid[k] + own[k])
    own[3] = Math.atan2(y, -z) - Math.atan2(mid[1], -mid[2]) + lean[0]; own[4] = Math.atan2(mid[0], -mid[2]) - Math.atan2(x, -z) + lean[1]
    const s = stand(moment, { ...nudge, hands: by }), [a, b, far] = land(s.out, part, held), tall = 2 * far * s.half
    own[0] += (u - a) * tall * (16 / 9); own[1] += (b - v) * tall
  }
  return own
}
