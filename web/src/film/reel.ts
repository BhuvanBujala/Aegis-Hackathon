import { clamp, ease } from '../motion'
import { PRINTS } from './shots'
import type { Hands } from './hands'
import { pick } from './hands'
import { at as poseAt } from './moves'
import cuts from './loose.json'
import { BOXES, carry, FAR, grip, into, land, matrices, NEAR, PARTS, stage, stand } from './stage'
import { openShape, picture, place, type Tape } from './tape'

/** Old browsers, and pages opened without https, can't unpack the film. They get the photographs instead. */
export const canPlay = () => typeof VideoDecoder !== 'undefined' && typeof WebGL2RenderingContext !== 'undefined' && !(navigator as { connection?: { saveData?: boolean } }).connection?.saveData

/** One turn of the moving leaves, in seconds. */
const TURN = 9
/** Unpacked pictures are big, so this many at most are kept. */
const KEEP = 24
/** Drawing more dots across than this only costs time: the pictures don't hold more than that. */
const WIDEST = 2240
/** How far away, in pictures, one can still stand in for the one that's wanted. */
const REACH = 26

// Between two pictures the page doesn't fade from one to the other. It knows the shape of the scene, so it draws the
// shapes where they are right now, and for each spot looks up where that same spot was in the pictures on either side.
const VERTEX = `#version 300 es
layout(location = 0) in vec4 p; layout(location = 1) in vec4 face;
uniform mat4 now[8], was[24], home[8], back[8]; uniform vec4 fit, high[8], cut[8]; uniform float slot[8], off[8];
out vec4 a, b, c, d; out vec3 local, place, front; out float height; flat out int kind; flat out vec4 mine; flat out vec2 row;
void main() {
  int k = int(p.w + .5); vec4 q = vec4(p.xyz / (k == 0 ? 1000. : 25000.), 1);
  kind = k; local = q.xyz; height = dot(high[k], q); a = was[k] * q; b = was[k + 8] * q; c = was[k + 16] * q; d = back[k] * q;
  place = (home[k] * q).xyz; front = mat3(home[k]) * face.xyz; mine = cut[k]; row = vec2(slot[k], off[k]);
  vec4 o = now[k] * q; o.xy = o.xy * fit.xy + fit.zw * o.w; gl_Position = o;
}`
const FRAGMENT = `#version 300 es
precision highp float;
in vec4 a, b, c, d; in vec3 local, place, front; in float height; flat in int kind; flat in vec4 mine; flat in vec2 row; out vec4 ink;
uniform sampler2D from, to, print, base, live, next, grit, behind, within, own, lit, dim; uniform mat4 inward[4]; uniform float apart, stir; uniform vec2 keyless; uniform highp sampler2D farA, farB, farC, farD;
uniform vec2 pixel, shake; uniform float part, sharp, idle, turn, read, mark, scan, bad, rim, aid; uniform vec3 eye; uniform vec4 torch, glass, pen;
vec2 spot(vec4 q) { return q.xy / q.w * .5 + .5; }
vec2 flip(vec2 u) { return vec2(u.x, 1. - u.y); }
/** Whether this spot could be seen in that picture, or something was in front of it, or it was out of the frame. */
float open(highp sampler2D map, vec2 u, float w) {
  vec2 e = smoothstep(vec2(-.001), vec2(.001), u) * smoothstep(vec2(-.001), vec2(.001), 1. - u);
  float d = texture(map, u).r * 2. - 1., there = ${(2 * FAR * NEAR).toFixed(4)} / (${(FAR + NEAR).toFixed(4)} - d * ${(FAR - NEAR).toFixed(4)}), slack = .03 + .008 * w;
  return e.x * e.y * step(0., w) * (1. - smoothstep(slack, slack * 2., w - there));
}
float seen(highp sampler2D map, vec4 q) { return open(map, spot(q), q.w); }
/** The same, a little way in from any outline: the last dots of an outline hold a bit of what is in front. */
float clean(highp sampler2D map, vec2 u, float w) {
  vec2 r = vec2(.0024, .0042) * (aid > 0. ? kind == 0 ? 3. : 2. : 1.);
  w -= .004 * w * w; // the table comes closer quickly toward the camera, and that isn't an outline
  return min(min(open(map, u + vec2(r.x, 0), w), open(map, u - vec2(r.x, 0), w)), min(open(map, u + vec2(0, r.y), w), open(map, u - vec2(0, r.y), w)));
}
/** How far to trust a picture about a spot. Less close to an outline, where what's in front and what's behind run into each other, so the other picture takes over gradually. */
float trust(highp sampler2D map, vec4 q, float clear) {
  vec2 u = spot(q), r = vec2(.0045, .008); float w = q.w - .004 * q.w * q.w;
  float near = open(map, u + r * vec2(1, .6), w) + open(map, u + r * vec2(-.6, 1), w) + open(map, u - r * vec2(1, .6), w) + open(map, u - r * vec2(-.6, 1), w);
  near += open(map, u + r * vec2(.3, .45), w) + open(map, u - r * vec2(.3, .45), w);
  near /= 6.;
  return clear * near * near * near + .004;
}
/** Where to look a spot up. Wall and table that were hidden behind something are filled in from the clear part right beside or above it. */
float found;
vec2 look(highp sampler2D map, vec4 q, float clear) {
  vec2 u = spot(q); found = 1.;
  if (kind > 0) return u;
  if (rim > 0. && clear > .5) clear = clean(map, u, q.w);
  if (clear > .5) return u;
  // While something is pulled, there is a photograph of what is behind it
  if (aid > 0. && seen(farD, d) > .9 && clean(farD, spot(d), d.w) > .9) { found = 0.; return u; }
  for (int i = 1; i <= 12; i++) for (int k = 0; k < 3; k++) { vec2 v = u + (k == 0 ? vec2(1, 0) : k == 1 ? vec2(-1, 0) : vec2(0, 1.6)) * float(i) * .004; if (clean(map, v, q.w) > .9) return v; }
  return u;
}
/** The film is smaller than most screens, so its edges get a little help. */
vec3 crisp(sampler2D t, vec2 u) {
  vec3 m = texture(t, u).rgb, s = (texture(t, u + vec2(pixel.x, 0)).rgb + texture(t, u - vec2(pixel.x, 0)).rgb + texture(t, u + vec2(0, pixel.y)).rgb + texture(t, u - vec2(0, pixel.y)).rgb) * .25;
  return m + clamp((m - s) * .5, -.06, .06);
}
/** How much of the sun a flat piece with round corners lets through, on its way to a spot. Seen from its own place, \`o\` is the spot and \`l\` the way to the sun. The farther away, the softer. */
float gap(vec3 o, vec3 l, float t, vec2 mid, vec2 size, float bend) { vec2 q = abs(o.xz + l.xz * t - mid) - size + bend; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - bend; }
float past(vec3 o, vec3 l, float low, float high, vec2 mid, vec2 size, float bend) {
  vec2 t = max((vec2(low, high) - o.y) / l.y, 0.); float a = min(t.x, t.y), b = max(t.x, t.y); if (b <= 0.) return 1.;
  // The way through the thickness is a straight line, so there is one place where it comes closest to the middle. Halving finds it.
  for (int i = 0; i < 5; i++) { float m = (a + b) * .5, e = (b - a) * .02 + 1e-4; if (gap(o, l, m - e, mid, size, bend) < gap(o, l, m + e, mid, size, bend)) b = m; else a = m; }
  float at = (a + b) * .5, soft = .008 + .0075 * at; return smoothstep(-soft, soft, gap(o, l, at, mid, size, bend));
}
/** How much sun gets to a spot past the two lids, the tray and the plate, wherever they are right now. */
float sunlit(vec3 at) {
  vec3 way = normalize(vec3(-20.654, 10.848, 18.862) - at); float most = 1.;
  for (int n = 0; n < 4; n++) {
    vec3 o = (inward[n] * vec4(at, 1)).xyz, l = mat3(inward[n]) * way; if (abs(l.y) < .002) l.y = .002;
    if (n < 2) most = min(most, past(o, l, -.026, .13, vec2(0, .628), vec2(.95, .628), .2));
    else if (n == 2) most = min(most, past(o, l, .09, .405, vec2(0), vec2(.894, .569), .17));
    else most = min(most, past(o, l, 0., .03, vec2(0), vec2(.889, .564), .15));
  }
  return most;
}
/** The film and the photographs at this spot. */
vec3 filmed() {
  float sa = seen(farA, a), sb = seen(farB, b), wa = (1. - part) * trust(farA, a, sa), wb = part * trust(farB, b, sb);
  vec3 col = crisp(from, flip(look(farA, a, sa))) * wa; float known = found; col += crisp(to, flip(look(farB, b, sb))) * wb; col /= wa + wb; if (part > .5) known = found;
  // Near a large photograph, that takes over
  if (sharp > 0.) col = mix(col, texture(print, flip(spot(c))).rgb, sharp * seen(farC, c) * (kind == 0 && rim > 0. || aid > 0. ? clean(farC, spot(c), c.w) : 1.));
  // A lid that is lifted in the opening uncovers things neither picture saw. A photograph taken with both lids up knows what is under them.
  if (aid > 0.) {
    bool first = part < .5; vec2 at = first ? spot(a) : spot(b); float w = first ? a.w : b.w;
    if (kind == 2 || kind == 4) known = smoothstep(0., .3, first ? sa : sb); // seen nearly edge-on, so looking around would find too much
    else if (kind > 0) known = (first ? sa : sb) > 0. ? smoothstep(.1, .9, first ? clean(farA, at, w) : clean(farB, at, w)) : 0.;
    if (known < 1.) col = mix(texture(behind, flip(spot(d))).rgb, col, known);
  }
  return col;
}
void main() {
  vec2 u = flip(spot(c)); vec3 col = vec3(0), solo = vec3(0); float whole = apart;
  // Once a hanging part is pulled, the scene is put together from its parts. Each was photographed by itself, so nothing of another part sticks to it, and there are no holes.
  if (apart > 0.) {
    vec2 v = flip(spot(d));
    if (kind == 0) {
      vec2 e = smoothstep(vec2(0), vec2(.012), v) * smoothstep(vec2(0), vec2(.012), 1. - v); whole *= e.x * e.y * step(0., d.w);
      // As long as everything hangs in its place, the wall comes from a photograph too. After that it is the wall without anything, and the shadows where they belong now.
      float still = (1. - stir) * seen(farD, d) * clean(farD, spot(d), d.w); solo = texture(behind, v).rgb;
      if (still < 1.) solo = mix(texture(lit, v).rgb * mix(texture(dim, v).rgb, vec3(1), sunlit(place)), solo, still);
    } else if (kind == 1 || kind == 3) solo = mix(texture(behind, v).rgb, texture(within, v).rgb, row.y);
    else { vec2 w = (v - mine.xy) * mine.zw; solo = texture(own, w + vec2(0, row.x)).rgb; if (kind == 6) solo = mix(solo, texture(own, w + vec2(0, keyless.x)).rgb, keyless.y); solo = mix(solo, texture(own, w + vec2(.5, row.x)).rgb, row.y); }
  }
  if (whole < 1.) col = filmed();
  col = mix(col, solo, whole);
  // The leaves outside keep moving: only the change in the light is laid over the picture
  if (idle > 0.) col += (mix(texture(live, u).rgb, texture(next, u).rgb, turn) - texture(base, u).rgb) * idle;
  // In the opening a round window goes over the metal with the pointer, and shows the same cases with their fronts cut away
  float bare = 0.;
  if (glass.w > 0. && kind > 0 && kind < 5) {
    vec2 way = gl_FragCoord.xy - glass.xy; float r = length(way), hole = smoothstep(glass.z + 1., glass.z - 1., r) * glass.w; vec2 n = way / max(r, 1.);
    vec3 see = texture(within, u).rgb; float wall = glass.z * .055;
    see *= 1. - .62 * smoothstep(glass.z - wall * 2.6, glass.z, r) * max(dot(n, vec2(-.55, .83)), 0.);         // the metal has a thickness, so the hole has a shadow
    see += vec3(.55, .54, .5) * smoothstep(glass.z - wall, glass.z - wall * .55, r) * max(dot(n, vec2(.55, -.83)), 0.); // and a lit lip
    col = mix(col, see, hole); bare = hole;
    col += vec3(.34, .335, .32) * (1. - smoothstep(0., 1.6, abs(r - glass.z - 1.))) * glass.w * (.35 + .65 * max(dot(n, vec2(-.55, .83)), 0.));
  }
  // The pointer carries a small lamp. It is a real light in the scene: it knows where every surface is and which way it faces.
  if (torch.w > 0.) {
    vec3 way = torch.xyz - place, n = normalize(front), v = normalize(eye - place); float d = length(way); vec3 l = way / d;
    if (dot(n, v) < 0.) n = -n;
    float fall = torch.w / (1. + d * d * .55), lam = max(dot(n, l), 0.), shine = max(dot(n, normalize(l + v)), 0.);
    vec3 warm = vec3(1, .9, .74);
    vec3 more = kind == 0 ? (col * 1.5 + vec3(.035, .06, .045)) * warm * lam * fall : (col * (.7 * lam) + vec3(.42) * pow(shine, 26.) + vec3(.08) * pow(shine, 5.)) * warm * fall * (kind == 5 ? vec3(1, .3, .3) : vec3(1));
    col += more * (1. - .75 * bare) * (1. - smoothstep(.35, 1., max(col.r, max(col.g, col.b)))); // what the sun has already lit takes little more
  }
  // One line of light goes down through both versions at once, and leaves a little of itself on what it has passed
  if (kind > 0 && scan > -.5) {
    float up = height - scan, thin = max(fwidth(height) * 1.4, .007);
    col += vec3(.93, 1, .95) * ((1. - smoothstep(0., thin, abs(up))) * .62 + exp(-up * 7.) * step(0., up) * .13) * smoothstep(-.3, .1, scan) * (.35 + dot(col, vec3(.7)));
  }
  // The verdict: red comes down over the update's own case, the way a colored light would, and the old version stays as it was
  if ((kind == 3 || kind == 4) && bad > 0.) {
    float edge = mix(1.35, -.12, bad), on = smoothstep(edge - .015, edge + .05, height), light = dot(col, vec3(.2126, .7152, .0722));
    col = mix(col, vec3(.84, .075, .1) * pow(light, .92) * 1.08 + vec3(.55) * pow(max(light - .62, 0.), 1.4), on * .93);
  }
  // On the side of the plate with the code: a light reads down the lines, then a marker goes over the one that gives it away
  if (kind == 6 && local.y < .004) {
    vec2 s = vec2(local.x / 1.678 + .5, .5 - local.z / 1.0269), f = max(fwidth(s), vec2(.0005));
    float line = (s.y - mix(-.2, 1.2, read)) / .075, end = mix(.228, .934, mark) + (s.y - .574) * .12;
    col *= 1. + .2 * exp(-line * line) * step(.0001, read) * step(read, .9999);
    float over = smoothstep(-f.x, f.x, s.x - .228) * smoothstep(-f.x, f.x, end - s.x) * smoothstep(-f.y, f.y, s.y - .541) * smoothstep(-f.y, f.y, .607 - s.y);
    col *= mix(vec3(1), vec3(1.04, .86, .36), over * step(.0001, mark));
    // The line being pointed at gets the same marker: where it is down the plate, where it starts and ends, and how strongly
    over = smoothstep(-f.x, f.x, s.x - pen.y) * smoothstep(-f.x, f.x, pen.z - s.x) * smoothstep(-f.y, f.y, .034 - abs(s.y - pen.x - (s.x - .5) * .006));
    col *= mix(vec3(1), vec3(1.04, .86, .36), over * pen.w);
  }
  // Film grain, strongest in the middle tones, so soft shadows don't band
  float light = dot(col, vec3(.2126, .7152, .0722));
  col += (texture(grit, gl_FragCoord.xy / 256. + shake).r - .5) * mix(.03, .062, smoothstep(0., .4, light) * (1. - smoothstep(.55, 1., light)));
  ink = vec4(col, 1);
}`
const FAR_VERTEX = `#version 300 es
layout(location = 0) in vec4 p; uniform mat4 now[8];
void main() { int k = int(p.w + .5); gl_Position = now[k] * vec4(p.xyz / (k == 0 ? 1000. : 25000.), 1); }`
const FAR_FRAGMENT = `#version 300 es
void main() {}`

/** Which two pictures to work from at a moment, and how far between them it is. Falls back to the closest one there is. */
export function pair(n: number, has: (n: number) => boolean, last: number) {
  const a = Math.min(last, Math.floor(n)), b = Math.min(last, a + 1)
  if (has(a) && has(b)) return { from: a, to: b, part: n - a }
  for (let d = 0; d <= last; d++) for (const m of [a - d, a + d]) if (m >= 0 && m <= last && has(m)) return { from: m, to: m, part: 0 }
  return null
}

/** Which picture to unpack first. Unpacking takes a moment, so on a fast scroll it aims for where the page will be by then. `speed` is in pictures per screen refresh. */
export const ahead = (n: number, speed: number, last: number) => clamp(Math.floor(n + (Math.abs(speed) < 1 ? 0 : clamp(speed * 1.5, -24, 24))), 0, last)

/** The large photograph closest to a moment, and how much of it to show: all of it close by, then less and less. */
export function nearest(moment: number) {
  const at = Object.keys(PRINTS).map(Number).reduce((a, b) => Math.abs(b - moment) < Math.abs(a - moment) ? b : a), away = Math.abs(at - moment)
  return { at, name: PRINTS[at], away, share: 1 - ease(2, 7, away) }
}

/** One wall and one table, both far bigger than the frame. */
const ROOM = [[-20, -2, -2.7], [20, -2, -2.7], [20, 18, -2.7], [-20, 18, -2.7], [-20, 0, 19.3], [20, 0, 19.3], [20, 0, -2.7], [-20, 0, -2.7]]
/** The shapes of the scene, ready to draw. The room goes last, since most of it is behind something. */
export function unwrap(file: ArrayBuffer) {
  const [corners, count] = new Uint32Array(file, 0, 2), points = new Int16Array(corners * 4 + ROOM.length * 4), faces = new Uint16Array(count + 12)
  points.set(new Int16Array(file, 8, corners * 4)); ROOM.forEach((p, n) => points.set([...p.map((v) => v * 1000), 0], (corners + n) * 4))
  faces.set(new Uint16Array(file, 8 + corners * 8, count)); faces.set([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7].map((k) => k + corners), count)
  // Which faces belong to which part. They are stored one part after the other.
  const spans: [number, number][] = PARTS.map(() => [0, 0])
  for (let i = 0; i < faces.length; i += 3) { const s = spans[points[faces[i] * 4 + 3]]; if (!s[1]) s[0] = i; s[1] += 3 }
  return { points, faces, fronts: fronts(points, faces), spans }
}
type Mesh = Pick<ReturnType<typeof unwrap>, 'points' | 'faces' | 'spans'>
/** Which part is really under a point of the picture, going by its own faces. The key is thin, so right beside it counts too. Something that can't be taken hides what is behind it. */
export function touch({ points, faces, spans }: Mesh, all: Float32Array, u: number, v: number, takes: Parameters<typeof pick>[3], above?: Float32Array) {
  const seen = new Float32Array(points.length / 4 * 3); let best = 0, near = Infinity
  PARTS.forEach((name, n) => {
    const [first, count] = spans[n]
    if (!n || !count) return
    const m = all.subarray(n * 16, n * 16 + 16)
    for (let i = first; i < first + count; i++) {
      const c = faces[i], k = c * 3; if (seen[k + 2]) continue
      const px = points[c * 4] / 25000, py = points[c * 4 + 1] / 25000, pz = points[c * 4 + 2] / 25000, w = m[3] * px + m[7] * py + m[11] * pz + m[15]
      seen[k] = ((m[0] * px + m[4] * py + m[8] * pz + m[12]) / w + 1) / 2; seen[k + 1] = (1 - (m[1] * px + m[5] * py + m[9] * pz + m[13]) / w) / 2; seen[k + 2] = w
    }
    const spots = [[0, 0]]
    if (name === 'key') for (let a = 0; a < 8; a++) spots.push([Math.cos(a * Math.PI / 4) * 0.0045, Math.sin(a * Math.PI / 4) * 0.008])
    for (const [du, dv] of spots) {
      const x = u + du, y = v + dv; let far = Infinity
      for (let i = first; i < first + count; i += 3) {
        const a = faces[i] * 3, b = faces[i + 1] * 3, c = faces[i + 2] * 3, ax = seen[a] - x, ay = seen[a + 1] - y, bx = seen[b] - x, by = seen[b + 1] - y, cx = seen[c] - x, cy = seen[c + 1] - y
        const p = bx * cy - by * cx, q = cx * ay - cy * ax, r = ax * by - ay * bx
        if ((p < 0 || q < 0 || r < 0) && (p > 0 || q > 0 || r > 0)) continue
        const all3 = p + q + r; if (all3) far = Math.min(far, (p * seen[a + 2] + q * seen[b + 2] + r * seen[c + 2]) / all3)
      }
      if (far === Infinity) continue
      if (above && above[n] > 0) far -= FAR // drawn over the others
      if (far < near) { near = far; const to = takes(name); best = to ? PARTS.indexOf(to) : 0 }
      break
    }
  })
  return best
}
/** Which way every corner faces. Corners that share a spot share a direction, unless there is a sharp edge between their sides. */
function fronts(points: Int16Array, faces: Uint16Array) {
  const count = points.length / 4, sides: number[][] = [], at = new Map<string, number[]>(), out = new Int8Array(count * 4)
  for (let i = 0; i < faces.length; i += 3) {
    const [p, q, r] = [0, 1, 2].map((k) => { const n = faces[i + k] * 4; return [points[n], points[n + 1], points[n + 2]] }), u = q.map((v, k) => v - p[k]), w = r.map((v, k) => v - p[k])
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]
    sides.push(n)
    for (let k = 0; k < 3; k++) { const c = faces[i + k] * 4, key = `${points[c]} ${points[c + 1]} ${points[c + 2]} ${points[c + 3]}`; const l = at.get(key); if (l) l.push(i / 3); else at.set(key, [i / 3]) }
  }
  const unit = (v: number[]) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l) }, units = sides.map(unit), own = new Array<number>(count).fill(-1)
  faces.forEach((c, i) => { if (own[c] < 0) own[c] = Math.floor(i / 3) })
  for (let c = 0; c < count; c++) {
    if (own[c] < 0) continue
    const mine = units[own[c]], sum = [0, 0, 0]
    for (const s of at.get(`${points[c * 4]} ${points[c * 4 + 1]} ${points[c * 4 + 2]} ${points[c * 4 + 3]}`)!) if (units[s][0] * mine[0] + units[s][1] * mine[1] + units[s][2] * mine[2] > 0.6) sides[s].forEach((v, k) => { sum[k] += v })
    out.set(unit(sum).map((v) => Math.round(v * 127)), c * 4)
  }
  return out
}

const OFF = [0, 0, 0, 0]
export interface View {
  moment: number
  /** What part of the picture matters most, from its left edge (0) to its right (1). */
  focus: number
  /** Leans the camera a little with the mouse, from -0.5 to 0.5 each way. */
  lean: { x: number; y: number }
  /** Seconds, for the leaves and for whatever floats. */
  clock: number
  /** How far the light has read down the plate, and how much of the telling line is marked, both 0 to 1. */
  read?: number
  mark?: number
  /** How high above the table the scanning light is. Nothing when it's off. */
  scan?: number
  /** How far down the red has come over the update, 0 to 1. */
  bad?: number
  /** What is being picked up, and where the pointer's light is. */
  hands?: Hands
  /** The line of the plate that is pointed at: how far down it is, where it starts and ends across, and how strongly it is marked. */
  line?: number[]
}

/** The photograph with both lids held up, for a hand on the lids at the start. It isn't a moment of the film. See `peek` in tools/film/stills.json. */
export const PEEK = -1, LIFTED = 0.42
/** The photograph of the two cases alone, with everything loose left out. See `behind` there. */
const BARE = -2
/** The moment at which the hanging parts were photographed one by one. */
const HUNG = 125
/** The photographs for when a hanging part is pulled: everything loose cut out one by one, the empty cases, the empty room, and how dark that gets where the sun can't reach. See tools/film/loose.py. */
const KIT = ['loose', 'bare', 'lit', 'dim', 'behind']
/** How big the window into the cases is, as a part of the picture's height. */
const HOLE = 0.135
/** Where the pointer's lamp hangs: under the pointer, some way in front of the cases. */
function torchAt(here: ReturnType<typeof stand>, hands?: Hands) {
  if (!hands?.light.on) return [0, 0, 0, 0]
  const { u, v, on } = hands.light, x = (u * 2 - 1) * here.half * (16 / 9), y = (1 - v * 2) * here.half
  const way = here.back.map((b, i) => -b + here.side[i] * x + here.rise[i] * y), far = Math.max(1.4, (here.eye[2] - 1.35) / Math.max(0.35, -way[2]))
  return [...here.eye.map((e, i) => e + way[i] * Math.min(far, 7)), on]
}

/** Draws the film on a canvas. `broken` is called when this computer can't. */
export function makeReel(el: HTMLCanvasElement, tape: Tape, broken: () => void) {
  const gl = el.getContext('webgl2', { alpha: false, antialias: true, powerPreference: 'high-performance' })
  if (!gl) { queueMicrotask(broken); return null }
  // The photograph underneath shows until there is something to draw
  el.style.visibility = 'hidden'
  let gone = false, stale = true, count = 0, spans: [number, number][] = [], mesh: Mesh | null = null, top: Float32Array | undefined
  const fail = () => { if (!gone) { gone = true; broken() } }

  const build = (vertex: string, fragment: string, names: string[]) => {
    const program = gl.createProgram()!
    for (const [type, text] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) { const s = gl.createShader(type)!; gl.shaderSource(s, text); gl.compileShader(s); gl.attachShader(program, s); if (import.meta.env.DEV && !gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s)) }
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) queueMicrotask(fail)
    return { program, spot: Object.fromEntries(names.map((k) => [k, gl.getUniformLocation(program, k)])) }
  }
  const UNITS = ['from', 'to', 'print', 'base', 'live', 'next', 'grit', 'behind', 'within', 'own', 'lit', 'dim', 'farA', 'farB', 'farC', 'farD'], FREE = gl.TEXTURE0 + UNITS.length
  const main = build(VERTEX, FRAGMENT, [...UNITS, 'now', 'was', 'fit', 'pixel', 'shake', 'part', 'sharp', 'idle', 'turn', 'read', 'mark', 'scan', 'bad', 'rim', 'high', 'home', 'back', 'aid', 'eye', 'torch', 'glass', 'pen', 'cut', 'slot', 'off', 'inward', 'apart', 'stir', 'keyless']), depth = build(FAR_VERTEX, FAR_FRAGMENT, ['now'])
  gl.useProgram(main.program); UNITS.forEach((k, n) => gl.uniform1i(main.spot[k], n))
  const { keyless, ...parts } = cuts
  for (const [k, c] of Object.entries(parts)) { const n = PARTS.indexOf(k as keyof typeof parts); gl.uniform4f(gl.getUniformLocation(main.program, `cut[${n}]`), c.from[0], c.from[1], c.size[0], c.size[1]); gl.uniform1f(gl.getUniformLocation(main.program, `slot[${n}]`), c.at[1]) }
  gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL)
  const room = gl.createVertexArray(); gl.bindVertexArray(room)
  openShape().then((file) => {
    if (gone) return
    const { points, faces, fronts, spans: own } = unwrap(file); spans = own; mesh = { points, faces, spans }
    gl.bindVertexArray(room)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, points, gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.SHORT, false, 0, 0)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, fronts, gl.STATIC_DRAW)
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.BYTE, true, 0, 0)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, faces, gl.STATIC_DRAW)
    count = faces.length; stale = true
  }).catch(fail)

  const texture = (wrap: number = gl.CLAMP_TO_EDGE, filter: number = gl.LINEAR) => {
    const t = gl.createTexture()
    gl.activeTexture(FREE); gl.bindTexture(gl.TEXTURE_2D, t)
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, wrap], [gl.TEXTURE_WRAP_T, wrap]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
    return t
  }
  const fill = (t: WebGLTexture, image: TexImageSource) => { gl.activeTexture(FREE); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image) }
  const grit = texture(gl.REPEAT), dots = new Uint8Array(256 * 256)
  for (let i = 0; i < dots.length; i++) dots[i] = 128 + (Math.random() + Math.random() + Math.random() - 1.5) * 150
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 256, 256, 0, gl.RED, gl.UNSIGNED_BYTE, dots)
  const lost = (e: Event) => { e.preventDefault(); fail() }
  el.addEventListener('webglcontextlost', lost)

  // How far away everything was in a picture, so what was hidden then isn't looked up now
  const fars = new Map<number, WebGLTexture>(), buffer = gl.createFramebuffer(), WIDE = 960, HIGH = 540
  const farAt = (moment: number, where: Float32Array) => {
    let t = fars.get(moment)
    if (t) { fars.delete(moment); fars.set(moment, t); return t }
    if (fars.size >= 10) { const [old, spare] = fars.entries().next().value!; fars.delete(old); t = spare } else { t = texture(gl.CLAMP_TO_EDGE, gl.NEAREST)!; gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, WIDE, HIGH, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null) }
    gl.bindFramebuffer(gl.FRAMEBUFFER, buffer); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, t, 0); gl.drawBuffers([gl.NONE])
    gl.viewport(0, 0, WIDE, HIGH); gl.clear(gl.DEPTH_BUFFER_BIT); gl.useProgram(depth.program); gl.uniformMatrix4fv(depth.spot.now, false, where)
    gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, el.width, el.height)
    fars.set(moment, t); return t
  }
  const places = new Map<number, Float32Array>(); let peeked: Float32Array | undefined, bared: Float32Array | undefined
  /** Where everything stands in a photograph. In `peek` it is the opening, with both lids held up. */
  const placeAt = (moment: number) => {
    if (moment === BARE) return bared ??= stage(HUNG).map((v, i) => /^(room|A|B)$/.test(PARTS[i >> 4]) ? v : 0)
    if (moment === PEEK) return peeked ??= matrices({ ...poseAt(0), liftA: LIFTED, liftB: LIFTED }).out; let m = places.get(moment); if (!m) { if (places.size > 400) places.clear(); places.set(moment, m = stage(moment)) } return m }

  // Unpacked pictures, by number, and the empty frames they leave behind
  const ready = new Map<number, WebGLTexture>(), spare: WebGLTexture[] = []
  const prints = new Map<string, WebGLTexture | null>()
  const keep = (n: number, image: TexImageSource) => { if (gone || ready.has(n)) return; const t = spare.pop() ?? texture()!; fill(t, image); ready.set(n, t); stale = true }
  const drop = (n: number) => { spare.push(ready.get(n)!); ready.delete(n) }

  let decoder: VideoDecoder | null = null, busy = false, faults = 0, asked: number[] = [], done = -1
  const begin = () => {
    const d = new VideoDecoder({ output: (f) => { try { keep(Math.round(f.timestamp / 1000), f) } finally { f.close() } }, error: () => {} })
    const { codec, width, height, setup } = tape.index!
    d.configure({ codec, codedWidth: width, codedHeight: height, description: Uint8Array.from(atob(setup), (c) => c.charCodeAt(0)), optimizeForLatency: true, colorSpace: { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false } })
    return d
  }
  /** A run of pictures that has to be unpacked together, as far as it has been downloaded. */
  const run = (n: number) => {
    const { start, pieces } = tape, from = start[n], list: number[] = []
    for (let k = from; k < start.length && start[k] === from && pieces[k]; k++) list.push(k)
    return list
  }
  async function unpack() {
    if (busy || gone || !tape.index) return
    const list = asked.map(run).find((l) => l.some((n) => !ready.has(n)))
    if (!list) return
    busy = true
    try {
      if (!decoder || decoder.state !== 'configured') decoder = begin()
      list.forEach((n, k) => decoder!.decode(new EncodedVideoChunk({ type: k ? 'delta' : 'key', timestamp: n * 1000, data: tape.pieces[n]! })))
      await decoder.flush()
      if (!gone && !list.some((n) => ready.has(n))) throw new Error('Nothing came out')
      faults = 0
    } catch {
      if (!gone && ++faults > 2) fail()
      if (decoder && decoder.state !== 'closed') decoder.close()
      decoder = null
    }
    busy = false; stale = true
    // Straight on to the next, without waiting for the screen, unless this one is what's still missing
    if (done !== list[0]) { done = list[0]; unpack() }
  }
  const load = (name: string) => {
    if (prints.has(name)) return
    // The last few are kept, in case someone scrolls back
    for (const [old, t] of [...prints].slice(0, Math.max(0, prints.size - 4))) { if (t) gl.deleteTexture(t); prints.delete(old) }
    prints.set(name, null)
    fetch(picture(name)).then((r) => r.ok ? r.blob() : Promise.reject()).then((b) => createImageBitmap(b)).then((b) => { if (!gone && prints.has(name)) { const t = texture()!; fill(t, b); prints.set(name, t); stale = true } b.close() }).catch(() => {})
  }

  const kit = new Map<string, WebGLTexture | null>(), whole = () => KIT.every((k) => kit.get(k))
  const pack = () => { for (const name of KIT) if (!kit.has(name)) {
    kit.set(name, null)
    fetch(picture(name)).then((r) => r.ok ? r.blob() : Promise.reject()).then((b) => createImageBitmap(b)).then((b) => { if (!gone && kit.has(name) && !kit.get(name)) { const t = texture()!; fill(t, b); kit.set(name, t); stale = true } b.close() }).catch(() => {})
  } }

  const unlisten = tape.listen(() => { stale = true; if (tape.failed) fail() })
  if (tape.failed) queueMicrotask(fail)
  let seen = '', faded = 0, before = 0, speed = 0, heading = 1, resting = '', last = 0, late = 0, scale = 1
  let pause = 0, shown: Float32Array | null = null, frame = [0, 0, 1, 1], stood: ReturnType<typeof stand> | null = null, was = { moment: 0, x: 0, y: 0, bob: 0 }

  return {
    draw({ moment, focus, lean, clock, read = 0, mark = 0, scan = -1, bad = 0, hands, line = OFF }: View) {
      const { index, start } = tape, time = performance.now(), gap = time - last
      clearTimeout(pause)
      last = time
      // On a computer that can't keep up, a slightly softer picture is better than a slower one
      late = gap > 21 && gap < 90 ? late + 2 : Math.max(0, late - 1)
      if (late > 24 && scale > 0.6) { scale *= 0.8; late = 0 }
      const ratio = Math.min(devicePixelRatio, 2, WIDEST / Math.max(1, el.clientWidth)) * scale, w = Math.round(el.clientWidth * ratio), h = Math.round(el.clientHeight * ratio)
      if (gone || !index || !count || !w || !h) return
      if (el.width !== w || el.height !== h) { el.width = w; el.height = h; gl.viewport(0, 0, w, h); stale = true }
      const end = index.film - 1, n = place(index.at, moment), a = Math.floor(n)
      if (Math.abs(n - before) > 0.001) heading = Math.sign(n - before)
      speed += (n - before - speed) * 0.5; before = n

      const close = nearest(moment)
      if (close.away < 16) load(close.name)
      // For a hand: what is behind the lids at the start, and behind everything that hangs in the air later on
      const loose = !!hands && moment > 96 && moment < 162, under = hands && moment < 46 ? 'peek' : null, back = under && prints.get(under), full = loose && whole()
      if (under && ready.size > 8) load(under)
      if (loose && ready.size > 8) pack()
      const apart = full ? hands!.apart : 0; top = apart ? hands!.above : undefined
      // The window into the cases needs its own photograph, and is only there while they are shut
      const open = hands && moment < 12 ? hands.glass.on * (1 - ease(3, 11, moment)) : 0, within = open > 0 && close.at === 0 ? prints.get('inside') : null
      if (hands && moment < 12 && ready.size > 8) load('inside')
      const print = prints.get(close.name) ?? null
      if (close.name !== resting) { resting = close.name; faded = 0 }
      faded = print ? Math.min(1, faded + 0.07) : 0

      // The leaves move while the film is at its start, and settle as it gets going
      const idle = 1 - ease(0, 9, moment), turn = (clock / TURN % 1) * index.loop
      const l0 = index.film + Math.floor(turn), l1 = index.film + (Math.floor(turn) + 1) % index.loop
      const near = [ahead(n, speed, end), a, Math.min(end, a + 1), clamp(a + heading * 8, 0, end)]
      const wanted = idle > 0 ? [near[0], near[1], near[2], 0, l0, l1, near[3]] : near
      const runs = new Set(wanted.map((k) => start[k]))
      if (ready.size > KEEP) for (const k of [...ready.keys()]) if (!runs.has(start[k])) drop(k)
      asked = wanted; done = -1; unpack()

      let p = pair(n, (k) => ready.has(k), end)
      if (p && Math.abs(p.from - n) > REACH) p = null
      // After a big jump the last picture stays until there's one from nearby. On a slow connection a photograph may be here first.
      if (!p && !(print && close.away < 30)) { stale = true; return }
      const live = idle > 0 && close.at === 0 && ready.has(l0) && ready.has(l1) && ready.has(0) ? idle : 0
      const bob = moment > 60 && moment < 285 ? Math.round(clock * 60) / 60 : 0
      const now = `${moment.toFixed(3)} ${lean.x.toFixed(3)} ${lean.y.toFixed(3)} ${focus.toFixed(3)} ${faded.toFixed(2)} ${bob} ${live ? turn.toFixed(1) : ''} ${read.toFixed(3)} ${mark.toFixed(3)} ${scan.toFixed(3)} ${bad.toFixed(3)} ${hands?.moving ? clock : ''} ${hands ? `${hands.light.on.toFixed(3)} ${(hands.light.u * hands.light.on).toFixed(4)} ${(hands.light.v * hands.light.on).toFixed(4)}` : ''} ${within ? `${open.toFixed(3)} ${hands!.glass.u.toFixed(4)} ${hands!.glass.v.toFixed(4)}` : ''} ${line[3] ? line.map((v) => v.toFixed(3)) : ''}`
      if (now === seen && !stale) return
      seen = now; stale = false

      const k = Math.max(w / index.width, h / index.height) * 1.03, pw = index.width * k, ph = index.height * k
      const x = clamp(w / 2 - focus * pw, w - pw, 0), y = (h - ph) / 2
      const atA = p ? index.at[p.from] : close.at, atB = p ? index.at[p.to] : close.at, mats = [atA, atB, close.at].map(placeAt)
      const then = new Float32Array(16 * PARTS.length * 3); mats.forEach((m, i) => then.set(m, i * 16 * PARTS.length))
      const maps = [atA, atB, close.at].map((m, i) => farAt(m, mats[i])), far = apart ? BARE : PEEK; maps.push(back || apart ? farAt(far, placeAt(far)) : maps[2])
      gl.useProgram(main.program)
      const from = p ? ready.get(p.from)! : print!, to = p ? ready.get(p.to)! : print!
      const use = [from, to, print ?? from, live ? ready.get(0)! : from, live ? ready.get(l0)! : from, live ? ready.get(l1)! : from, grit, apart ? kit.get('behind')! : back || from, apart ? kit.get('bare')! : within || from, ...['loose', 'lit', 'dim'].map((k) => apart ? kit.get(k)! : from), ...maps]
      use.forEach((t, unit) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t) })
      was = { moment, x: lean.x, y: lean.y, bob }
      const here = stood = stand(moment, { ...was, hands: hands?.moving ? hands.at : undefined }); shown = here.out; frame = [x / w, y / h, pw / w, ph / h]
      gl.uniformMatrix4fv(main.spot.now, false, shown); gl.uniformMatrix4fv(main.spot.was, false, then)
      gl.uniform4f(main.spot.fit, pw / w, ph / h, (2 * x + pw) / w - 1, 1 - (2 * y + ph) / h)
      gl.uniform2f(main.spot.pixel, 1 / index.width, 1 / index.height); gl.uniform2f(main.spot.shake, Math.random(), Math.random())
      gl.uniform1f(main.spot.part, p?.part ?? 0); gl.uniform1f(main.spot.sharp, p ? ease(0, 1, faded) * close.share : 1); gl.uniform1f(main.spot.idle, live); gl.uniform1f(main.spot.turn, turn % 1); gl.uniform1f(main.spot.read, read); gl.uniform1f(main.spot.mark, mark); gl.uniform1f(main.spot.scan, scan); gl.uniform1f(main.spot.bad, bad); gl.uniform1f(main.spot.aid, hands?.moving && back ? 2 : 0); if (back || apart) gl.uniformMatrix4fv(main.spot.back, false, placeAt(apart ? HUNG : far)); gl.uniform3fv(main.spot.eye, here.eye); gl.uniform4fv(main.spot.torch, torchAt(here, hands)); gl.uniform4fv(main.spot.pen, line); gl.uniform4f(main.spot.glass, x + (hands?.glass.u ?? 0) * pw, h - y - (hands?.glass.v ?? 0) * ph, HOLE * ph, within ? open : 0); gl.uniformMatrix4fv(main.spot.home, false, here.home); gl.uniform1f(main.spot.rim, hands?.moving || bob || Math.abs(lean.x) + Math.abs(lean.y) > 0.01 ? 1 : 0); gl.uniform4fv(main.spot.high, here.high)
      gl.uniform1f(main.spot.apart, apart)
      if (apart) {
        const inward = new Float32Array(64), off = hands!.off; ['lidA', 'lidB', 'tray', 'floor'].forEach((k, i) => into(here.home, PARTS.indexOf(k as 'tray'), inward, i * 16)); gl.uniformMatrix4fv(main.spot.inward, false, inward)
        // What one part gave another goes with it: the shadow of a lid or of the tray inside a case, the red of the tray on the plate and on the key, the key on the plate
        const [, , lidA, , lidB, tray, floor, key] = off
        gl.uniform1fv(main.spot.off, [0, lidA, lidA, tray, lidB, Math.max(tray, floor), Math.max(floor, tray), Math.max(key, tray)]); gl.uniform2f(main.spot.keyless, keyless, key); gl.uniform1f(main.spot.stir, Math.max(off[2], off[4], off[5], off[6]))
      }
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      const part = (n: number) => gl.drawElements(gl.TRIANGLES, spans[n][1], gl.UNSIGNED_SHORT, spans[n][0] * 2)
      const above = apart ? [...hands!.above.keys()].filter((n) => hands!.above[n] > 0) : []
      if (!above.length) gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0)
      else {
        // A part that is held goes over everything else, so it never cuts into another one. On its way there and back it is drawn in both places, more and more in the new one.
        for (let n = 1; n <= PARTS.length; n++) if (!(hands!.above[n % PARTS.length] >= 1)) part(n % PARTS.length)
        for (const n of above.sort((a, b) => Number(a === hands!.held) - Number(b === hands!.held) || hands!.above[a] - hands!.above[b])) {
          gl.clear(gl.DEPTH_BUFFER_BIT); gl.colorMask(false, false, false, false); part(n); gl.colorMask(true, true, true, true)
          const share = hands!.above[n]; if (share < 1) { gl.enable(gl.BLEND); gl.blendColor(0, 0, 0, share); gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA) }
          part(n); gl.disable(gl.BLEND)
        }
      }
      el.style.visibility = ''
      el.dataset.ready = String(Math.round(n))
      if (import.meta.env.DEV) Object.assign(window, { shown: { moment, away: p ? Math.max(Math.abs(p.from - n), Math.abs(p.to - n)) : -1, ready: ready.size, scale } })
    },
    /** Where a point of a part is on the canvas right now, 0 to 1 across and down. Nothing until something has been drawn. */
    spot(part: number, p: number[]) { if (!shown) return null; const [u, v] = land(shown, part, p); return [frame[0] + u * frame[2], frame[1] + v * frame[3]] },
    /** The same the other way round: where a point of the canvas is on the film's own picture. */
    inside(x: number, y: number) { return [(x - frame[0]) / frame[2], (y - frame[1]) / frame[3]] },
    /** Which part is at a point of the canvas. */
    pick(x: number, y: number, can: Parameters<typeof pick>[3]) {
      if (!shown) return 0
      const u = (x - frame[0]) / frame[2], v = (y - frame[1]) / frame[3]
      return was.moment < 96 || was.moment > 150 ? pick(shown, u, v, can) : mesh && whole() ? touch(mesh, shown, u, v, can, top) : 0
    },
    /** Where a point of the canvas is on the flat underside of a part, in the part's own measure. */
    flat(part: number, x: number, y: number) {
      if (!shown) return null
      const m = shown.subarray(part * 16), u = ((x - frame[0]) / frame[2]) * 2 - 1, v = 1 - ((y - frame[1]) / frame[3]) * 2
      // The point is where two planes through the eye meet the part
      const a = m[0] - u * m[3], b = m[8] - u * m[11], c = m[1] - v * m[3], d = m[9] - v * m[11], e = u * m[15] - m[12], f = v * m[15] - m[13], k = a * d - b * c
      return Math.abs(k) < 1e-9 ? null : [(e * d - b * f) / k, (a * f - e * c) / k]
    },
    /** How far a part has to move in the scene to go this far across and down the canvas. */
    drag(part: number, dx: number, dy: number) {
      if (!stood) return null
      const m = stood.out.subarray(part * 16), far = m[15], tall = 2 * far * stood.half
      return [(dx / frame[2]) * tall * (16 / 9), -(dy / frame[3]) * tall]
    },
    /** Which point of a part is at a point of the canvas, in the part's own measure. */
    grip(part: number, x: number, y: number) { return stood && BOXES[PARTS[part]] ? grip(stood, part, (x - frame[0]) / frame[2], (y - frame[1]) / frame[3]) : null },
    /** What it takes to bring the held point of a part to a point of the film's picture. */
    carry(part: number, held: number[], u: number, v: number, near: number, lean: number[]) { return stood ? carry(was.moment, was, part, held, u, v, near, lean) : null },
    /** Lets go of the unpacked pictures once nobody has looked for a while. Not straight away, because that would make the scroll out of the film stutter. What was drawn last stays on the canvas. */
    rest() { clearTimeout(pause); pause = window.setTimeout(() => { for (const n of [...ready.keys()]) drop(n); spare.splice(0).forEach((t) => gl.deleteTexture(t)); prints.forEach((t) => t && gl.deleteTexture(t)); prints.clear(); kit.forEach((t) => t && gl.deleteTexture(t)); kit.clear(); resting = ''; stale = true }, 2500) },
    stop() {
      gone = true; clearTimeout(pause); unlisten(); el.removeEventListener('webglcontextlost', lost)
      if (decoder && decoder.state !== 'closed') decoder.close()
      for (const t of [...ready.values(), ...spare, ...prints.values(), ...kit.values(), ...fars.values()]) if (t) gl.deleteTexture(t)
      ready.clear(); prints.clear(); kit.clear(); fars.clear()
    },
  }
}
export type Reel = NonNullable<ReturnType<typeof makeReel>>
