/** How the pictures of the game were taken: see `gate` in tools/film/play.py. Sizes are in pixels of the full picture. */
export const WIDE = 2560, HIGH = 1240, LEFT = 780, PART = 1000
const FROM = [0, 2, 9.4], LOOK = [0, 1.18, 0], HALF = 24.5

/** How large the picture is shown. It fills its box, but in a tall narrow one the case still has to fit, and the wall just goes on above it. */
export const fit = (width: number, height: number) => Math.min(Math.max(width / WIDE, height / HIGH), width / (0.4 * WIDE))

/** Lays a flat label on the front of the case. It answers in picture widths, like `lay` in Finish.tsx. */
export function front(wide: number, high: number) {
  const unit = (v: number[]) => { const l = Math.hypot(...v); return v.map((n) => n / l) }
  const z = unit(FROM.map((v, i) => v - LOOK[i])), x = unit([z[2], 0, -z[0]]), y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]], f = 1 / Math.tan((HALF * Math.PI) / 180) / 2
  const across = 1.52, k = across / wide, corner = [-across / 2 - FROM[0], 0.545 + (high * k) / 2 - FROM[1], 0.626 - FROM[2]], dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  // One row each for across, down and depth: how it changes along the label, down the label, and where it starts
  const row = (axis: number[]) => [axis[0] * k, -axis[1] * k, dot(axis, corner)], sx = row(x), sy = row(y), d = row(z).map((n) => -n)
  const u = sx.map((n, i) => n * f + d[i] * 0.5), v = sy.map((n, i) => -n * f + d[i] * (HIGH / WIDE / 2))
  return `matrix3d(${[u[0], v[0], 0, d[0], u[1], v[1], 0, d[1], 0, 0, 1, 0, u[2], v[2], 0, d[2]].map((n) => (n / d[2]).toFixed(9)).join()})`
}

const POINT = `#version 300 es
in vec2 at; uniform vec4 part; out vec2 u; out vec2 own; void main() { own = at; u = part.xy + at * part.zw; gl_Position = vec4(u * 2. - 1., 0, 1); }`
const COLOR = `#version 300 es
precision highp float; in vec2 u, own; out vec4 color; uniform sampler2D table, one; uniform vec4 crop; uniform float slid, only, light[33];
float lit(float x) { float n = clamp(x, 0., 1.) * 31.999; int i = int(n); return mix(light[i], light[i + 1], fract(n)); }
void main() {
  vec2 p = crop.xy + u * crop.zw; vec2 w = vec2(p.x, 1. - p.y); float over = smoothstep(.98, 1.04, p.y);
  // Above the picture the wall just goes on, without the grain of its last row, which would turn into stripes
  vec3 bare = over > 0. ? mix(texture(table, w).rgb, textureLod(table, vec2(p.x, .03), 6.).rgb, over) : texture(table, w).rgb;
  bare += over * (fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233))) * 43758.5453) - .5) / 128.;
  if (only > 0.) { color = vec4(bare, 1); return; }
  // The case was photographed in the middle. Anywhere else it takes on the light of the table there.
  vec2 was = vec2(p.x - slid, p.y);
  vec2 q = vec2((was.x * ${WIDE}. - ${LEFT}.) / ${PART}., 1. - was.y); vec3 c = texture(one, q).rgb * clamp(lit(p.x) / lit(was.x), .5, 1.12);
  float k = smoothstep(0., .07, q.x) * smoothstep(1., .82, q.x); color = vec4(c * k, k);
}`

/** How bright the empty table is from left to right, as 33 steady numbers. Dividing two dark pictures by each other would only give their rounding errors, in color. */
function along(table: HTMLImageElement) {
  const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true }); c.width = 33 * 4; c.height = 64
  if (!g) return new Float32Array(33).fill(1)
  g.drawImage(table, 0, 0, c.width, c.height)
  const d = g.getImageData(0, 0, c.width, c.height).data, raw = Array.from({ length: 33 }, (_, n) => { let sum = 0; for (let y = 0; y < 64; y++) for (let x = n * 4; x < n * 4 + 4; x++) { const i = (y * c.width + x) * 4; sum += d[i] + d[i + 1] + d[i + 2] } return sum / (64 * 4 * 3) + 4 })
  const at = (n: number) => raw[Math.min(32, Math.max(0, n))]
  return Float32Array.from(raw, (_, n) => [-3, -2, -1, 0, 1, 2, 3].reduce((s, k) => s + at(n + k) * (4 - Math.abs(k)), 0) / 16)
}

export interface Slide { picture: TexImageSource; /** How far from the middle, in picture widths. */ x: number }
/** Draws the table and the cases on it. */
export class Bench {
  private gl: WebGL2RenderingContext
  private spot: Record<string, WebGLUniformLocation | null> = {}
  private table: WebGLTexture; private one: WebGLTexture
  constructor(readonly canvas: HTMLCanvasElement, table: HTMLImageElement) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'low-power' })
    if (!gl) throw new Error('No WebGL')
    this.gl = gl
    const p = gl.createProgram()!
    for (const [kind, text] of [[gl.VERTEX_SHADER, POINT], [gl.FRAGMENT_SHADER, COLOR]] as const) { const s = gl.createShader(kind)!; gl.shaderSource(s, text); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) console.error(gl.getShaderInfoLog(s)); gl.attachShader(p, s) }
    gl.bindAttribLocation(p, 0, 'at'); gl.linkProgram(p); gl.useProgram(p)
    for (const n of ['part', 'table', 'one', 'crop', 'slid', 'only']) this.spot[n] = gl.getUniformLocation(p, n)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    const make = (min: number) => { const t = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, t); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, min); for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE); return t }
    this.table = make(gl.LINEAR_MIPMAP_LINEAR); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, table); gl.generateMipmap(gl.TEXTURE_2D); this.one = make(gl.LINEAR)
    gl.uniform1fv(gl.getUniformLocation(p, 'light'), along(table)); gl.uniform1i(this.spot.table, 0); gl.uniform1i(this.spot.one, 1); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  }
  draw(width: number, height: number, slides: Slide[]) {
    const { gl, spot, canvas } = this, k = Math.min(devicePixelRatio || 1, 2, WIDE / width), W = Math.round(width * k), H = Math.round(height * k)
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H }
    gl.viewport(0, 0, W, H); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.table)
    const s = fit(width, height), cw = width / s / WIDE, ch = height / s / HIGH; gl.uniform4f(spot.crop, (1 - cw) / 2, 0, cw, ch)
    gl.uniform4f(spot.part, 0, 0, 1, 1); gl.uniform1f(spot.only, 1); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    gl.uniform1f(spot.only, 0); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.one)
    for (const { picture, x } of slides) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, picture)
      const a = (LEFT / WIDE + x - (1 - cw) / 2) / cw
      gl.uniform4f(spot.part, a, 0, PART / WIDE / cw, 1); gl.uniform1f(spot.slid, x); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }
  }
}
