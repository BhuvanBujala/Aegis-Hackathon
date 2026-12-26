import { painter, Spool } from '../film/spool'
import { picture, type Tape } from '../film/tape'

/** How the turning objects were photographed: see `asks` in tools/film/play.py. Five objects, 33 pictures of each, from 24 degrees one way to 24 the other. */
export const COUNT = 33, MOST = 24, STEP = (MOST * 2) / (COUNT - 1)
const WIDE = 900, HIGH = 1008

/** The two pictures on either side of an angle, and how far it is from the first to the second. */
export function between(angle: number) {
  const at = Math.min(COUNT - 1, Math.max(0, (angle + MOST) / STEP)), a = Math.min(COUNT - 2, Math.floor(at))
  return { a, b: a + 1, k: at - a }
}

// Every spot of the object turns around the middle of the table. Knowing how far away it is, one can tell where it was in the
// picture before and where it will be in the one after. So the steps in between are real positions, not two pictures shown at once.
const CODE = `
uniform sampler2D a, b, deep; uniform vec4 crop; uniform vec3 turn; uniform ivec3 cell; uniform float k, solid;
const vec3 from = vec3(0, 2.55, 7.6), up = vec3(0, .978028, -.208474), back = vec3(0, .208474, .978028); const vec2 half_ = vec2(.258508, .289530);
float far(vec2 p, int n) {
  ivec2 q = ivec2(clamp(p, 0., .9999) * vec2(150, 168)); float d = texelFetch(deep, q + ivec2((n % 11) * 150, (cell.x * 3 + n / 11) * 168), 0).r;
  return d <= 0. ? 0. : 5.5 + (d * 255. - 1.) / 254. * 3.5;
}
vec2 moved(vec2 p, float d, float by) {
  vec2 n = vec2(p.x * 2. - 1., 1. - p.y * 2.) * half_; vec3 w = from + d * (vec3(n.x, 0, 0) + n.y * up - back);
  float c = cos(by), s = sin(by); w = vec3(w.x * c + w.z * s, w.y, w.z * c - w.x * s) - from;
  vec2 o = vec2(w.x, dot(w, up)) / -dot(w, back) / half_; return vec2(o.x + 1., 1. - o.y) * .5;
}
vec2 source(vec2 p, int n, float by) { vec2 s = p; for (int i = 0; i < 3; i++) { float d = far(s, n); if (d == 0.) break; s += p - moved(s, d, by); } return s; }
void main() {
  vec2 p = crop.xy + u * crop.zw;
  vec3 c = mix(texture(a, source(p, cell.y, turn.x - turn.y)).rgb, texture(b, source(p, cell.z, turn.x - turn.z)).rgb, smoothstep(.15, .85, k));
  color = vec4(c, 1) * solid;
}`

export interface Pose { set: number; angle: number }
/** Draws an object at any angle, and one fading into another. */
export class Turntable {
  readonly spool: Spool
  private gl: WebGL2RenderingContext
  private spot: Record<string, WebGLUniformLocation | null>
  private deep: WebGLTexture | null = null
  constructor(readonly canvas: HTMLCanvasElement, tape: Tape, broken: () => void) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'low-power' })
    if (!gl) throw new Error('No WebGL')
    this.gl = gl; this.spot = painter(gl, CODE, ['a', 'b', 'deep', 'crop', 'turn', 'cell', 'k', 'solid']); this.spool = new Spool(gl, tape, 16, broken)
    gl.uniform1i(this.spot.a, 1); gl.uniform1i(this.spot.b, 2); gl.uniform1i(this.spot.deep, 3); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    const image = new Image(); image.src = picture('asks-deep')
    image.decode().then(() => {
      const t = gl.createTexture()!; gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, t)
      for (const n of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, n, gl.NEAREST)
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, image); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.BROWSER_DEFAULT_WEBGL)
      this.deep = t; this.spool.stale = true
    }).catch(broken)
  }
  /** Answers whether there was anything to show yet. */
  draw(now: Pose, was: Pose | null, mix: number, heading: number) {
    const { gl, spot, spool, canvas: el } = this, first = (p: Pose) => p.set * COUNT, one = between(now.angle), list = [first(now) + one.a, first(now) + one.b]
    if (was) { const o = between(was.angle); list.push(first(was) + o.a, first(was) + o.b) }
    list.push(first(now) + Math.min(COUNT - 1, Math.max(0, one.a + (heading > 0 ? 5 : -4)))); spool.ask(list)
    const scale = Math.min(devicePixelRatio, 2, 1500 / Math.max(1, el.clientHeight)), w = Math.round(el.clientWidth * scale), h = Math.round(el.clientHeight * scale)
    if (!w || !h || !this.deep) return false
    if (el.width !== w || el.height !== h) { el.width = w; el.height = h; gl.viewport(0, 0, w, h) }
    const s = Math.max(w / WIDE, h / HIGH), cw = w / WIDE / s, ch = h / HIGH / s
    // The object stands a little below the middle of its picture
    gl.uniform4f(spot.crop, (1 - cw) / 2, (1 - ch) * 0.56, cw, ch)
    const paint = (p: Pose, solid: number) => {
      const { a, b, k } = between(p.angle), f = first(p), i = spool.get(f + a) ? f + a : spool.nearest(f + a, f, f + COUNT - 1), j = spool.get(f + b) ? f + b : i
      if (i === undefined || j === undefined) return false
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, spool.get(i)!); gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, spool.get(j)!)
      const rad = (n: number) => ((n - f) * STEP - MOST) * (Math.PI / 180); gl.uniform3f(spot.turn, (p.angle * Math.PI) / 180, rad(i), rad(j)); gl.uniform3i(spot.cell, p.set, i - f, j - f)
      gl.uniform1f(spot.k, i === j ? 0 : k); gl.uniform1f(spot.solid, solid); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); return true
    }
    const under = was ? paint(was, 1) : false
    return paint(now, under ? mix : 1) || under
  }
}
