import { useEffect, useRef, useState, type RefObject } from 'react'
import { canPlay } from '../film/reel'
import { painter, Spool } from '../film/spool'
import { picture, Tape } from '../film/tape'
import { clamp, useTicker } from '../motion'

/** The same room with the lamp in 24 places, from left to right: see `lamp` in tools/film/play.py. */
const COUNT = 24
/** Where the lamp has to be, from 0 to 1, to hang above a point of the picture, also from 0 to 1. */
export const above = (x: number) => clamp((1.5 + 9.5 * x) / 9.6)
// The pictures with the lamp are smaller than the photograph. What they lack is only the fine detail, and that comes from the photograph.
const CODE = `
uniform sampler2D a, b, fine; uniform float k; const vec3 eye = vec3(.3, .6, .1);
void main() { vec3 c = mix(texture(a, u).rgb, texture(b, u).rgb, k), low = textureLod(fine, u, 1.5).rgb; color = vec4(c + (texture(fine, u).rgb - low) * clamp((dot(c, eye) + .02) / (dot(low, eye) + .02), .15, 1.8), 1); }`
let tape: Tape | undefined

/** A lamp that hangs above wherever the pointer is. `floor` is what the pointer moves over. */
export function Lamp({ floor }: { floor: RefObject<HTMLElement | null> }) {
  const canvas = useRef<HTMLCanvasElement>(null), [near, setNear] = useState(false), [held, setHeld] = useState(false), [gone, setGone] = useState(() => !canPlay())
  const m = useRef({ gl: null as WebGL2RenderingContext | null, spool: null as Spool | null, spot: {} as ReturnType<typeof painter>, fine: false, at: 0.42, speed: 0, to: 0.42, asked: false, drawn: '' })

  useEffect(() => {
    if (gone) return
    const el = canvas.current!, s = m.current
    const watch = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setNear(true); watch.disconnect() } }, { rootMargin: '60% 0px' })
    watch.observe(el)
    const point = (e: PointerEvent) => { const r = el.getBoundingClientRect(); s.to = above((e.clientX - r.left) / r.width); if (!s.asked) s.at = s.to; s.asked = true }, area = floor.current!
    area.addEventListener('pointermove', point); area.addEventListener('pointerdown', point)
    return () => { watch.disconnect(); area.removeEventListener('pointermove', point); area.removeEventListener('pointerdown', point) }
  }, [floor, gone])
  useEffect(() => {
    if (gone || !near) return
    const el = canvas.current!, s = m.current, lost = () => setGone(true), gl = el.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'low-power' })
    if (!gl) return lost()
    tape ??= new Tape('lamp'); void tape.load(0).then(() => tape!.load(1))
    try { s.spot = painter(gl, CODE, ['a', 'b', 'fine', 'k']) } catch { return lost() }
    s.gl = gl; s.spool = new Spool(gl, tape, 12, lost); gl.uniform1i(s.spot.a, 1); gl.uniform1i(s.spot.b, 2); gl.uniform1i(s.spot.fine, 3)
    const image = new Image(); image.src = picture(el.clientWidth * devicePixelRatio > 1400 ? 'evening' : 'evening-small')
    image.decode().then(() => {
      gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image); gl.generateMipmap(gl.TEXTURE_2D); s.fine = true
    }).catch(lost)
    el.addEventListener('webglcontextlost', lost)
    return () => { el.removeEventListener('webglcontextlost', lost); s.spool?.free(); s.spool = null; s.fine = false }
  }, [near, gone])

  useTicker(canvas, (gap) => {
    const s = m.current, { gl, spool, spot } = s, el = canvas.current
    if (!gl || !spool || !el || !s.fine || !s.asked) return
    // It hangs on a cable, so it follows the hand a moment later and swings out a little
    for (let left = gap; left > 0; left -= 1 / 120) { const h = Math.min(left, 1 / 120); s.speed += ((s.to - s.at) * 60 - s.speed * 11) * h; s.at = clamp(s.at + s.speed * h) }
    const n = s.at * (COUNT - 1), a = Math.min(COUNT - 2, Math.floor(n)), scale = Math.min(devicePixelRatio, 2, 2560 / Math.max(1, el.clientWidth)), w = Math.round(el.clientWidth * scale), h = Math.round(el.clientHeight * scale), now = `${n.toFixed(3)} ${w} ${h}`
    spool.ask([a, a + 1, clamp(a + (s.speed > 0 ? 6 : -5), 0, COUNT - 1)])
    if ((now === s.drawn && !spool.stale) || !w || !h) return
    const i = spool.get(a) ? a : spool.nearest(a, 0, COUNT - 1), j = spool.get(a + 1) ? a + 1 : i
    if (i === undefined || j === undefined) return
    if (el.width !== w || el.height !== h) { el.width = w; el.height = h; gl.viewport(0, 0, w, h) }
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, spool.get(i)!); gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, spool.get(j)!)
    gl.uniform1f(spot.k, i === j ? 0 : n - a); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); s.drawn = now; spool.stale = false
    if (!held) setHeld(true)
  }, near && !gone)
  return gone ? null : <canvas ref={canvas} className={held ? 'on' : undefined} />
}
