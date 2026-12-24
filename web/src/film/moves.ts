// Every moving thing in the film. Blender and the page both read this file: Blender draws the pictures with it, and the page moves them with it.
// A moment is a number from 0 to LAST. Each list holds [moment, value] keys.
export const LAST = 300
type Value = number | number[]
type Keys = [moment: number, value: Value][]
/** The camera never stops dead: it flows through its keys, so there is always some movement to scroll. */
const FLOW: Record<string, Keys> = {
  from: [[0, [-.95, 1.5, 7.9]], [38, [.3, 1.3, 6.95]], [56, [.95, 1.3, 6.7]], [112, [-1.7, 2.2, 9.3]], [138, [.5, 2.7, 9.1]], [178, [.5, 2.46, 5.45]], [194, [.72, 2.42, 5.2]], [224, [1.89, 4.5, .84]], [240, [1.95, 4.2, .8]], [282, [.0, 2.65, 7.8]], [300, [-.35, 2.35, 7.45]]],
  look: [[0, [-.5, 1.42, 0]], [38, [.5, 1.02, 0]], [56, [.72, .98, 0]], [112, [.2, 1.82, 0]], [138, [.24, 1.82, 0]], [178, [.42, 1.76, 2.1]], [194, [.44, 1.72, 2.1]], [224, [1.86, 1.45, .06]], [240, [1.88, 1.45, .05]], [282, [-.38, 1.02, .4]], [300, [-.42, .98, .4]]],
  fov: [[0, 32], [38, 30], [56, 30], [112, 31], [138, 31], [178, 30], [240, 30], [282, 33], [300, 33]],
}
/** Everything else moves, arrives and waits. */
const MOVE: Record<string, Keys> = {
  az: [[0, .62], [120, .74]], el: [[0, .37], [272, .37], [300, .3]], sun: [[0, 44000], [272, 44000], [300, 26000]], sunC: [[0, [1, .74, .47]], [272, [1, .74, .47]], [300, [1, .6, .33]]], sky: [[0, 2.2], [272, 2.2], [300, 1.2]], env: [[0, 1], [272, 1], [300, .72]],
  lamp: [[0, 0], [66, 0], [108, 16], [178, 22], [222, 38], [240, 38], [276, 9], [300, 13]], card: [[0, 0], [62, 0], [108, 30], [144, 30], [176, 26], [206, 0]], cardTo: [[0, [2.1, 1.9, 0]], [140, [2.1, 1.9, 0]], [172, [.8, 1.6, 2.05]]], open: [[0, .055], [60, .05], [108, .035], [142, .035], [178, .075], [194, .075], [222, .07], [240, .07], [278, .06]],
  liftA: [[54, 0], [100, 2.35], [196, 2.35], [220, 8.6], [240, 8.6], [276, 0]], liftB: [[59, 0], [105, 2.35], [194, 2.35], [217, 8.6], [243, 8.6], [282, 0]],
  floorUp: [[64, 0], [108, 1.78], [140, 1.78], [178, 1.24], [196, 1.24], [220, 3.6], [240, 3.2], [270, -.37]], floorX: [[140, 0], [178, -1.42], [196, -1.42], [220, -3.0], [238, -3.0], [264, -1.75]], floorZ: [[140, 0], [178, 2.05], [196, 2.05], [218, .6], [238, .6], [262, 1.5]], tilt: [[70, 0], [110, -.98], [140, -.98], [176, -1.64], [236, -1.64], [268, -3.1416]], spin: [[140, 0], [178, .012], [236, .012], [268, .32]], yaw: [[70, 0], [110, .1], [140, .1], [178, .16], [236, .16], [264, 0]],
  trayUp: [[78, 0], [116, 1.12], [242, 1.12], [266, 0]],
  keyUp: [[70, 0], [112, 1.5], [196, 1.5], [222, 1.3], [240, 1.3], [252, 1.8], [272, -.118]], keyZ: [[0, -.16], [242, -.16], [264, 1.55]], keyX: [[0, -.04], [242, -.04], [264, .1]], keySpin: [[70, .3], [112, .12], [196, .12], [222, .3], [240, .34], [268, .42]], keyTilt: [[70, 0], [112, .8], [196, .8], [222, .17], [242, .13], [268, 0]],
}
const list = (v: Value) => Array.isArray(v) ? v : [v], back = (v: number[], like: Value) => Array.isArray(like) ? v : v[0]
const mix = (a: Value, b: Value, k: number) => back(list(a).map((v, i) => v + (list(b)[i] - v) * k), a)
function ease(keys: Keys, f: number) {
  let i = 0; while (i < keys.length - 1 && f >= keys[i + 1][0]) i++
  const a = keys[i], b = keys[i + 1]; if (!b || f <= a[0]) return a[1]
  const k = (f - a[0]) / (b[0] - a[0]); return mix(a[1], b[1], k * k * k * (k * (6 * k - 15) + 10))
}
function flow(keys: Keys, f: number) {
  const n = keys.length - 1; let i = 0; while (i < n - 1 && f >= keys[i + 1][0]) i++
  const [x0, a] = keys[i], [x1, b] = keys[i + 1], h = x1 - x0, k = Math.min(1, Math.max(0, (f - x0) / h))
  const slope = (j: number, c: number) => { // no overshoot: a turn in one direction stays between its keys
    if (j <= 0 || j >= n) return 0
    const [p, u] = keys[j - 1], [q, v] = keys[j], [r, w] = keys[j + 1], s = (list(v)[c] - list(u)[c]) / (q - p), t = (list(w)[c] - list(v)[c]) / (r - q)
    if (s * t <= 0) return 0
    const w1 = 2 * (r - q) + (q - p), w2 = (r - q) + 2 * (q - p); return (w1 + w2) / (w1 / s + w2 / t)
  }
  return back(list(a).map((v, c) => { const w = list(b)[c], m0 = slope(i, c) * h, m1 = slope(i + 1, c) * h, k2 = k * k, k3 = k2 * k; return (2 * k3 - 3 * k2 + 1) * v + (k3 - 2 * k2 + k) * m0 + (3 * k2 - 2 * k3) * w + (k3 - k2) * m1 }), a)
}
type Points = 'from' | 'look' | 'sunC' | 'cardTo'
export type Pose = Record<Points, number[]> & Record<'fov' | 'az' | 'el' | 'sun' | 'sky' | 'env' | 'lamp' | 'card' | 'open' | 'liftA' | 'liftB' | 'floorUp' | 'floorX' | 'floorZ' | 'tilt' | 'spin' | 'yaw' | 'trayUp' | 'keyUp' | 'keyZ' | 'keyX' | 'keySpin' | 'keyTilt', number>
/** Where everything is at a moment. */
export function at(f: number) {
  const o: Record<string, Value> = {}
  for (const n in FLOW) o[n] = flow(FLOW[n], f)
  for (const n in MOVE) o[n] = ease(MOVE[n], f)
  return o as Pose
}
