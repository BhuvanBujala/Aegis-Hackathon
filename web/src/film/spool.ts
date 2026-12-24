import type { Tape } from './tape'

/** Unpacks the pictures of a tape as they are asked for, and lets go of the ones that aren't needed any more. */
export class Spool {
  /** Set when there is something new to draw. */
  stale = true
  private ready = new Map<number, WebGLTexture>()
  private spare: WebGLTexture[] = []
  private asked: number[] = []
  private decoder: VideoDecoder | null = null
  private busy = false
  private gone = false
  private faults = 0
  private unlisten: () => void

  constructor(private gl: WebGL2RenderingContext, private tape: Tape, private keep: number, private broken: () => void) {
    this.unlisten = tape.listen(() => { this.stale = true; if (tape.failed) this.fail(); else void this.unpack() })
    if (tape.failed) queueMicrotask(() => this.fail())
  }
  get(n: number) { return this.ready.get(n) }
  /** The closest picture there is between two numbers. */
  nearest(n: number, low: number, high: number) {
    let best: number | undefined
    for (const k of this.ready.keys()) if (k >= low && k <= high && (best === undefined || Math.abs(k - n) < Math.abs(best - n))) best = k
    return best
  }
  /** Which pictures are needed now, the most urgent first. */
  ask(list: number[]) {
    const { start } = this.tape
    if (!start.length || this.gone) return
    const runs = new Set(list.map((n) => start[n]))
    if (this.ready.size > this.keep) for (const [n, t] of [...this.ready]) if (!runs.has(start[n])) { this.spare.push(t); this.ready.delete(n) }
    this.asked = list; void this.unpack()
  }
  free() {
    this.gone = true; this.unlisten()
    if (this.decoder && this.decoder.state !== 'closed') this.decoder.close()
    for (const t of [...this.ready.values(), ...this.spare]) this.gl.deleteTexture(t)
    this.ready.clear(); this.spare = []
  }

  private fail() { if (!this.gone) { this.gone = true; this.broken() } }
  private put(n: number, image: TexImageSource) {
    if (this.gone || this.ready.has(n)) return
    const { gl } = this, old = this.spare.pop(), t = old ?? gl.createTexture()!
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t)
    if (!old) for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image)
    this.ready.set(n, t); this.stale = true
  }
  private begin() {
    const d = new VideoDecoder({ output: (f) => { try { this.put(Math.round(f.timestamp / 1000), f) } finally { f.close() } }, error: () => {} }), { codec, width, height, setup } = this.tape.index!
    d.configure({ codec, codedWidth: width, codedHeight: height, description: Uint8Array.from(atob(setup), (c) => c.charCodeAt(0)), optimizeForLatency: true, colorSpace: { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false } })
    return d
  }
  /** Pictures that have to be unpacked together, as far as they have been downloaded. */
  private run(n: number) {
    const { start, pieces } = this.tape, list: number[] = []
    for (let k = start[n]; k < start.length && start[k] === start[n] && pieces[k]; k++) list.push(k)
    return list
  }
  private async unpack() {
    if (this.busy || this.gone || !this.tape.index) return
    const list = this.asked.map((n) => this.run(n)).find((l) => l.some((n) => !this.ready.has(n)))
    if (!list) return
    this.busy = true
    try {
      if (!this.decoder || this.decoder.state !== 'configured') this.decoder = this.begin()
      list.forEach((n, k) => this.decoder!.decode(new EncodedVideoChunk({ type: k ? 'delta' : 'key', timestamp: n * 1000, data: this.tape.pieces[n]! })))
      await this.decoder.flush()
      if (!this.gone && !list.every((n) => this.ready.has(n))) throw new Error('Some pictures did not come out')
      this.faults = 0
    } catch {
      if (this.decoder && this.decoder.state !== 'closed') this.decoder.close()
      this.decoder = null
      if (!this.gone && ++this.faults > 2) this.fail()
    }
    this.busy = false
    void this.unpack()
  }
}

/** Puts together a program that fills the canvas, and gives the places of its settings. */
export function painter(gl: WebGL2RenderingContext, code: string, names: string[]) {
  const p = gl.createProgram()!, spot: Record<string, WebGLUniformLocation | null> = {}
  for (const [kind, text] of [[gl.VERTEX_SHADER, '#version 300 es\nin vec2 at; out vec2 u; void main() { u = vec2(at.x, 1. - at.y); gl_Position = vec4(at * 2. - 1., 0, 1); }'], [gl.FRAGMENT_SHADER, `#version 300 es\nprecision highp float; in vec2 u; out vec4 color;\n${code}`]] as const) {
    const s = gl.createShader(kind)!; gl.shaderSource(s, text); gl.compileShader(s); gl.attachShader(p, s)
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s) ?? 'The picture could not be drawn')
  }
  gl.bindAttribLocation(p, 0, 'at'); gl.linkProgram(p); gl.useProgram(p)
  for (const n of names) spot[n] = gl.getUniformLocation(p, n)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
  return spot
}
