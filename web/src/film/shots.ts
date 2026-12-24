import { clamp, ease } from '../motion'
import { LAST } from './moves'

/** The film as plain numbers. Scrolling, playing and the slider all just pick a time. */
export const LENGTH = 46
/** Played, the film runs a little faster than its own clock: about 40 seconds. */
export const PACE = 1.15

/** Which moment of the film shows at which time. It slows down for the opening and where there is something to read, and never stops. */
const PATH: [at: number, moment: number][] = [[0, 0], [2.4, 8], [6, 38], [10, 56], [16.8, 112], [21.6, 138], [25, 178], [29.2, 194], [32.6, 224], [36.6, 240], [41.4, 283], [LENGTH, LAST]]
export function momentAt(t: number) {
  const n = Math.max(0, PATH.findIndex((_, i) => t < (PATH[i + 1]?.[0] ?? Infinity))), [x0, a] = PATH[n], [x1, b] = PATH[n + 1] ?? PATH[n]
  if (x1 === x0) return a
  // Speeds blend into each other at every turn, so the scroll never feels like changing gear
  const rate = (i: number) => (PATH[i + 1][1] - PATH[i][1]) / (PATH[i + 1][0] - PATH[i][0]), own = rate(n), meet = (p: number, q: number) => (2 * p * q) / (p + q)
  const h = x1 - x0, k = clamp((t - x0) / h), m0 = (n ? meet(rate(n - 1), own) : own) * h, m1 = (n < PATH.length - 2 ? meet(own, rate(n + 1)) : own) * h, k2 = k * k, k3 = k2 * k
  return (2 * k3 - 3 * k2 + 1) * a + (k3 - 2 * k2 + k) * m0 + (3 * k2 - 2 * k3) * b + (k3 - k2) * m1
}

/** The pictures worth stopping on. Each one also exists as a larger, sharper photograph. */
export const PRINTS: Record<number, string> = { 0: 'hold-0', 47: 'hold-1', 125: 'hold-3', 186: 'hold-4', 232: 'hold-5', 283: 'hold-6', 300: 'hold-7' }

/** What part of the picture matters most, from its left edge (0) to its right (1), for screens too tall to show all of it. */
const FOCUS: [moment: number, x: number][] = [[0, 0.7], [47, 0.62], [112, 0.6], [138, 0.6], [178, 0.54], [194, 0.53], [224, 0.6], [240, 0.62], [283, 0.72], [300, 0.72]]
export function focusAt(moment: number) {
  const n = Math.max(0, FOCUS.findIndex((_, i) => moment < (FOCUS[i + 1]?.[0] ?? Infinity))), [from, a] = FOCUS[n], [to, b] = FOCUS[n + 1] ?? FOCUS[n]
  return to > from ? a + (b - a) * ease(from, to, moment) : a
}

/** The story in words. `print` is the picture that goes with them. */
export const LINES = [
  { at: 4.4, end: 10.8, print: 'hold-1', text: 'A bad update can look just like the last good one.' },
  { at: 15.4, end: 21.8, print: 'hold-3', text: 'Aegis runs both versions and compares them.' },
  { at: 24.2, end: 29.6, print: 'hold-4', text: 'It finds eight new lines of code.' },
  { at: 31.6, end: 36.8, print: 'hold-5', text: 'They go for your cloud keys.' },
  { at: 38.6, end: 42.6, print: 'hold-6', text: 'Take them out, and it stops.' },
]
/** Names for the parts while they hang in the air. Each one is tied to a point of its part: across, up and towards you. */
export const PINS = [
  { part: 'A', point: [0, 1.95, 0], at: 19, end: 22.2, text: 'Nothing added' },
  { part: 'floor', point: [0.9, 0.015, 0.1], at: 18, end: 22.2, text: 'Eight new lines' },
  { part: 'key', point: [0.66, 0.02, 0], at: 18.6, end: 22.2, text: 'Your cloud keys' },
] as const
/** A line of light goes down through both versions, side by side. Each label comes up as it gets there. */
export const scanAt = (t: number) => t > 16.2 && t < 20.4 ? 3.9 - ((t - 16.2) / 4.2) * 4.2 : -1
/** A light reads down the code, then a marker goes over the line that opens the keys. It stays marked from then on. */
export const readAt = (t: number) => clamp((t - 24.4) / 2.6)
export const markAt = (t: number) => ease(27, 28.6, t)
/** With the verdict, red comes down over the update. */
export const badAt = (t: number) => ease(42.6, 44.6, t)
export const lineAt = (t: number) => LINES.find((l) => t >= l.at && t < l.end)
/** How strongly a line shows: it comes up over the first moment and goes down over the last. */
export const strength = (t: number, at: number, end: number) => Math.min(ease(at, at + 0.7, t), 1 - ease(end - 0.6, end, t))
export const VERDICT = 43
