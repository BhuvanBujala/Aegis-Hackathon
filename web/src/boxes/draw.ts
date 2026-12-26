import type { Body } from './world'

/** A case as it is drawn: where it is comes from the physics, how it looks from here. */
export interface Case {
  body: Body
  label: string
  /** 0 bare metal, 1 painted green. */
  paint: number
  /** How much it is lit up, from 0 to 1. */
  glow: number
  deep: number
}
export interface Sight { width: number; height: number; unit: number; floor: number; layers: number[]; dark?: boolean }

const ROUND = 0.055, K = 4, MAX = 128, SHADE = 1024, SHEET = 2048, ROW = 64
const DRAW = `#version 300 es
layout(location=0) in vec3 corner; layout(location=1) in vec3 way; layout(location=2) in vec4 at; layout(location=3) in vec4 size; layout(location=4) in vec4 tag; layout(location=5) in vec4 look;
uniform mat4 view, sun; uniform float flat_;
out vec3 place, front, local, half_; out vec4 shade, words, how;
void main() {
  local = corner * (size.xyz - size.w) + way * size.w; half_ = size.xyz; words = tag; how = look;
  float c = cos(at.w), s = sin(at.w), y = look.w, cy = cos(y), sy = sin(y);
  mat3 m = mat3(c, s, 0, -s, c, 0, 0, 0, 1) * mat3(cy, 0, -sy, 0, 1, 0, sy, 0, cy);
  place = m * local + at.xyz; front = m * way; shade = sun * vec4(place, 1);
  gl_Position = flat_ > 0. ? shade : view * vec4(place, 1);
}`
const METAL = `#version 300 es
precision highp float; precision highp sampler2DShadow;
in vec3 place, front, local, half_; in vec4 shade, words, how; out vec4 color;
uniform sampler2DShadow dim; uniform sampler2D text; uniform vec3 eye, light; uniform float night;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
/** The room the metal mirrors: a wide bright window high on the left, a pale ceiling, a green floor and a dark strip that gives the edges their line. */
vec3 room(vec3 r, float soft) {
  vec3 c = mix(mix(vec3(.40, .405, .385), vec3(.10, .16, .13), night), mix(vec3(1.0, .99, .965), vec3(.34, .40, .36), night), smoothstep(-.62 - soft, .5 + soft, r.y));
  float w = smoothstep(-.02 - soft, .30 + soft, -r.x + r.y * .35) * smoothstep(-.35 - soft, .15 + soft, r.y + .25);
  c += vec3(.30, .285, .25) * w;
  c *= 1. - .55 * exp(-pow((r.x - .62) / (.20 + soft), 2.)) * smoothstep(1., .2, abs(r.y));
  return c;
}
float sunlight(vec3 n) {
  vec3 p = shade.xyz / shade.w * .5 + .5; float a = hash(gl_FragCoord.xy) * 6.283, sum = 0.; mat2 m = mat2(cos(a), sin(a), -sin(a), cos(a)); p.z -= .0035;
  for (int i = 0; i < 10; i++) { float k = (float(i) + .5) / 10., t = float(i) * 2.39996; sum += texture(dim, vec3(p.xy + m * vec2(cos(t), sin(t)) * sqrt(k) * .0055, p.z)); }
  return sum / 10.;
}
void main() {
  vec3 n = normalize(front), v = normalize(eye - place), a = abs(local) / half_;
  // Brushed lengthwise, so the light smears across it
  bool top = abs(local.y) > half_.y - ${ROUND} * .5; vec2 q = top ? local.xz : abs(local.x) > half_.x - ${ROUND} * .5 ? local.zy : local.xy;
  float thin = clamp(1.4 - fwidth(q.y) * 210., 0., 1.), grain = noise(vec2(q.x * 2.2, q.y * 190.) + how.z * 71.) * .6 + noise(vec2(q.x * 6., q.y * 420.) + how.z * 13.) * .4; grain = mix(.5, grain, thin);
  vec3 m = normalize(n + vec3(0, (grain - .5) * .085, 0));
  float lit = max(dot(n, light), 0.), sun = lit > 0. ? sunlight(n) : 0., fres = pow(1. - max(dot(n, v), 0.), 5.);
  vec3 steel = vec3(.80, .795, .775), paint = vec3(.058, .165, .118), base = mix(steel, paint, how.x);
  // The window is near, so each spot of a face mirrors a slightly different part of the room
  vec3 r = normalize(reflect(-v, m) + vec3(local.x / half_.x * .30, local.y / half_.y * .34, 0) * (1. - abs(n.y)));
  vec3 seen = room(r, .2), col = mix(base * seen, base * (.55 + .5 * room(n, .9)) * 1.5 + seen * (.05 + .5 * fres), how.x);
  vec3 h = normalize(light + v); float spec = pow(max(dot(m, h), 0.), 34.);
  col += (base * .34 * lit + mix(vec3(.5, .47, .41), vec3(.16), how.x) * spec) * sun;
  col *= mix(.72, 1., sun * .5 + .5) * mix(.62, 1., smoothstep(-.02, .5, place.y + n.y * .3)) * (.95 + .10 * grain);
  // Where the lid meets the case
  float seam = local.y - half_.y * .52, fine = fwidth(seam);
  if (!top) { col *= 1. - .62 * (1. - smoothstep(.007, .007 + fine * 1.5, abs(seam))); col += .10 * (1. - smoothstep(.0, fine * 1.6 + .006, abs(seam + .018))) * (1. - how.x * .6); }
  // The name, printed on the front
  vec2 s = vec2(local.x + half_.x - .15, local.y + half_.y * .24 + words.w * .5) / max(words.zw, .001);
  vec2 spot = vec2(words.x + s.x * words.z * ${(ROW / SHEET).toFixed(6)} / words.w, words.y + (1. - s.y) * ${(ROW / SHEET).toFixed(6)}), dx = dFdx(spot), dy = dFdy(spot);
  if (n.z > .5 && words.z > 0.) {
    if (s.x > 0. && s.x < 1. && s.y > 0. && s.y < 1.) { float ink = textureGrad(text, spot, dx, dy).a; col = mix(col, how.x > .5 ? vec3(.93, .95, .92) : vec3(.045, .06, .05), ink * .93); }
  }
  col = mix(col, col * vec3(1.06, .86, .34) + vec3(.05, .035, 0.), how.y * .85 * (1. - how.x));
  color = vec4(min(col, 1.), 1);
}`
const GROUND = `#version 300 es
layout(location=0) in vec3 corner; uniform mat4 view, sun; uniform vec3 wide; out vec4 shade; out vec3 place;
void main() { place = vec3(corner.x * wide.x, 0, corner.z * wide.y + wide.z); shade = sun * vec4(place, 1); gl_Position = view * vec4(place, 1); }`
const SHADOW = `#version 300 es
precision highp float; precision highp sampler2DShadow; in vec4 shade; in vec3 place; out vec4 color; uniform sampler2DShadow dim; uniform vec3 wide; uniform float night;
uniform vec4 feet[${MAX}]; uniform int many;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
void main() {
  vec3 p = shade.xyz / shade.w * .5 + .5; float a = hash(gl_FragCoord.xy) * 6.283, sum = 0.; mat2 m = mat2(cos(a), sin(a), -sin(a), cos(a));
  for (int i = 0; i < 16; i++) { float k = (float(i) + .5) / 16., t = float(i) * 2.39996; sum += texture(dim, vec3(p.xy + m * vec2(cos(t), sin(t)) * sqrt(k) * .014, p.z - .003)); }
  // Close to a case, hardly any light gets under it
  float near = 0.; for (int i = 0; i < many; i++) { vec4 f = feet[i]; vec2 d = max(abs(place.xz - f.xy) - vec2(f.z, .32), 0.); near = max(near, exp(-dot(d, d) * 26.) * f.w); }
  float fade = smoothstep(1., .55, abs(place.x) / wide.x) * smoothstep(-1., -.35, (place.z - wide.z) / wide.y) * smoothstep(1., .6, (place.z - wide.z) / wide.y);
  color = vec4(vec3(.03, .07, .05) , 1) * clamp((1. - sum / 16.) * mix(.27, .5, night) + near * .4, 0., .8) * fade; color.rgb *= 1.;
}`

type M = Float32Array
const times = (a: M, b: M) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o }
const unit = (v: number[]) => { const l = Math.hypot(...v); return v.map((x) => x / l) }
const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
function aim(from: number[], to: number[]) {
  const z = unit(from.map((v, i) => v - to[i])), x = unit(cross([0, 1, 0], z)), y = cross(z, x), d = (a: number[]) => -(a[0] * from[0] + a[1] * from[1] + a[2] * from[2])
  return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, d(x), d(y), d(z), 1])
}

/** The camera stands far away and a little above, so a length on the front layer is that many pixels on the page. */
export function camera({ width, height, unit: u, floor }: Sight) {
  const far = 26, high = height / u, down = 0.13, tall = 2 * Math.atan(high / 2 / far), f = 1 / Math.tan(tall / 2), n = 4, z = 70
  // Tilting it moves the floor, so it is lifted until the floor is where it should be
  const middle = high / 2 - floor / u, from = [0, middle + Math.sin(down) * far, Math.cos(down) * far], look = aim(from, [0, middle, 0])
  const flat = new Float32Array([f / (width / height), 0, 0, 0, 0, f, 0, 0, 0, 0, (z + n) / (n - z), -1, 0, 0, (2 * z * n) / (n - z), 0])
  return { view: times(flat, look), from, look, tan: 1 / f, wide: width / height }
}
/** Where a point of the canvas is, on the upright layer at depth `z`. */
export function under(sight: Sight, px: number, py: number, z: number) {
  const { from, look, tan, wide } = camera(sight), a = ((px / sight.width) * 2 - 1) * tan * wide, b = (1 - (py / sight.height) * 2) * tan
  const d = [0, 1, 2].map((i) => look[i * 4] * a + look[i * 4 + 1] * b - look[i * 4 + 2]), t = (z - from[2]) / d[2]
  return { x: from[0] + d[0] * t, y: from[1] + d[1] * t }
}

function mesh() {
  const points: number[] = [], index: number[] = [], n = 2 * K + 2, turn = (i: number) => (i <= K ? [-1, ((i - K) / K) * (Math.PI / 4)] : [1, ((i - K - 1) / K) * (Math.PI / 4)])
  for (const [f, u, v] of [[[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]], [[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]]]) {
    const first = points.length / 6
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const [cu, a] = turn(i), [cv, b] = turn(j), way = unit(f.map((x, k) => x + u[k] * Math.tan(a) + v[k] * Math.tan(b)))
      points.push(...f.map((x, k) => x + u[k] * cu + v[k] * cv), ...way)
      if (i && j) { const p = first + j * n + i; index.push(p - n - 1, p - n, p, p - n - 1, p, p - 1) }
    }
  }
  return { points: new Float32Array(points), index: new Uint16Array(index) }
}

export class Cases {
  private gl: WebGL2RenderingContext
  private made: ReturnType<Cases['make']>
  private words = new Map<string, [number, number, number]>()
  private data = new Float32Array(MAX * 16)
  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: 'low-power' })
    if (!gl) throw new Error('No WebGL')
    this.gl = gl; this.made = this.make()
  }
  private make() {
    const gl = this.gl
    const program = (v: string, f: string) => {
      const p = gl.createProgram()!
      for (const [kind, text] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]] as const) { const s = gl.createShader(kind)!; gl.shaderSource(s, text); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) console.error(gl.getShaderInfoLog(s)); gl.attachShader(p, s) }
      gl.linkProgram(p); return { p, spot: (name: string) => gl.getUniformLocation(p, name) }
    }
    const { points, index } = mesh(), box = gl.createVertexArray()!, floor = gl.createVertexArray()!, moving = gl.createBuffer()!
    gl.bindVertexArray(box); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, points, gl.STATIC_DRAW)
    ;[0, 1].forEach((i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 24, i * 12) })
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW)
    gl.bindBuffer(gl.ARRAY_BUFFER, moving); gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW)
    ;[2, 3, 4, 5].forEach((i, n) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 64, n * 16); gl.vertexAttribDivisor(i, 1) })
    gl.bindVertexArray(floor); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, 0, -1, 1, 0, -1, -1, 0, 1, 1, 0, 1]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0)
    const depth = gl.createTexture()!, frame = gl.createFramebuffer()!, text = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, depth); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SHADE, SHADE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR); for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE)
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0); gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    return { metal: program(DRAW, METAL), ground: program(GROUND, SHADOW), box, floor, moving, count: index.length, depth, frame, text }
  }
  /** Prints all names on one sheet, and says how wide each case has to be for its name, in sizes of the letters. */
  print(labels: string[]) {
    const c = document.createElement('canvas'), g = c.getContext('2d')!, gl = this.gl; c.width = c.height = SHEET
    g.font = `500 ${ROW * 0.62}px 'Schibsted Grotesk', sans-serif`; g.letterSpacing = '-0.4px'; g.textBaseline = 'middle'; g.fillStyle = '#fff'
    let x = 0, y = 0; this.words.clear()
    for (const l of new Set(labels)) { const w = Math.ceil(g.measureText(l).width) + 6; if (x + w > SHEET) { x = 0; y += ROW } g.fillText(l, x + 3, y + ROW / 2); this.words.set(l, [x / SHEET, y / SHEET, w / ROW]); x += w + 8 }
    gl.bindTexture(gl.TEXTURE_2D, this.made.text); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c); gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); const sharp = gl.getExtension('EXT_texture_filter_anisotropic'); if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 8)
    return (label: string) => this.words.get(label)![2]
  }
  draw(sight: Sight, list: Case[], letters = 0.3) {
    const gl = this.gl, { metal, ground, box, floor, moving, count, depth, frame, text } = this.made, { width, height, layers } = sight, k = Math.min(devicePixelRatio || 1, 2, 2600 / width), W = Math.round(width * k), H = Math.round(height * k), many = Math.min(MAX, list.length), feet = new Float32Array(MAX * 4)
    if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H }
    list.slice(0, MAX).forEach(({ body: b, label, paint, glow, deep }, n) => {
      const w = this.words.get(label), z = layers[b.layer], ex = Math.abs(Math.cos(b.turn)) * b.w + Math.abs(Math.sin(b.turn)) * b.h, ey = Math.abs(Math.sin(b.turn)) * b.w + Math.abs(Math.cos(b.turn)) * b.h, size = Math.min(letters, w ? (b.w * 2 - 0.26) / w[2] : letters)
      this.data.set([b.x, b.y, z, b.turn, b.w, b.h, deep, ROUND, w?.[0] ?? 0, w?.[1] ?? 0, (w?.[2] ?? 0) * size, size, paint, glow, (n * 0.618) % 1, (((n * 0.381) % 1) - 0.5) * 0.07], n * 16)
      feet.set([b.x, z, ex * 0.92, Math.max(0, 1 - (b.y - ey) * 2.6)], n * 4)
    })
    const { view, from } = camera(sight), light = unit([-0.42, 1, 0.62]), side = width / sight.unit / 2 + 1.5, high = Math.min(9, height / sight.unit), mid = [0, high * 0.32, 0]
    const look = aim(light.map((v, i) => v * 20 + mid[i]), mid), sw = side + 1, sh = high * 0.62 + 2, sun = times(new Float32Array([1 / sw, 0, 0, 0, 0, 1 / sh, 0, 0, 0, 0, -2 / 40, 0, 0, 0, -1, 1]), look)
    gl.bindBuffer(gl.ARRAY_BUFFER, moving); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data, 0, many * 16)
    gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); gl.useProgram(metal.p); gl.bindVertexArray(box)
    gl.uniformMatrix4fv(metal.spot('view'), false, view); gl.uniformMatrix4fv(metal.spot('sun'), false, sun)
    // Once from the sun, to know what is in the shade. The sheet it draws on can't be read at the same time.
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, null); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, text); gl.uniform1i(metal.spot('dim'), 0); gl.uniform1i(metal.spot('text'), 1)
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame); gl.viewport(0, 0, SHADE, SHADE); gl.clear(gl.DEPTH_BUFFER_BIT); gl.uniform1f(metal.spot('flat_'), 1); gl.drawElementsInstanced(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0, many)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, depth)
    gl.uniform1f(metal.spot('flat_'), 0); gl.uniform3fv(metal.spot('eye'), from); gl.uniform3fv(metal.spot('light'), light); gl.uniform1f(metal.spot('night'), sight.dark ? 1 : 0); gl.drawElementsInstanced(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0, many)
    gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.useProgram(ground.p); gl.bindVertexArray(floor)
    gl.uniformMatrix4fv(ground.spot('view'), false, view); gl.uniformMatrix4fv(ground.spot('sun'), false, sun); gl.uniform1i(ground.spot('dim'), 0); gl.uniform3f(ground.spot('wide'), side + 1, 4.5, 0); gl.uniform1f(ground.spot('night'), sight.dark ? 1 : 0); gl.uniform4fv(ground.spot('feet'), feet); gl.uniform1i(ground.spot('many'), many)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.disable(gl.BLEND)
  }
  free() { this.gl.getExtension('WEBGL_lose_context')?.loseContext() }
}
