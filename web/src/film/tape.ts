// The film is real footage, drawn ahead of time and turned by hand, so it can run at any speed and backwards.
// Each tape comes in two parts: enough to begin with, then everything in between. See tools/film for how they are made.
const file = (name: string) => `${import.meta.env.BASE_URL}film/${name}`
/** A photograph. Narrow screens get the small one. */
export const picture = (name: string) => file(`${name}.webp`)
export const sizes = (name: string, wide = 2560) => ({ src: picture(name), srcSet: `${picture(`${name}-small`)} ${wide / 2}w, ${picture(name)} ${wide}w` })
/** A short clip. */
export const clip = (name: string) => file(`${name}.mp4`)

export interface Index {
  codec: string; width: number; height: number; setup: string
  /** The first `film` pictures are the film. The `loop` ones after them are its opening, with the leaves outside moving. */
  film: number; loop: number
  /** Which moment of the film each picture shows. They are closer together where more moves. */
  at: number[]
  parts: [picture: number, bytes: number, full: 0 | 1][][]
}

/** Where a moment falls between two pictures. */
export function place(at: number[], moment: number) {
  let a = 0, b = at.length - 1
  if (moment <= at[0]) return 0
  if (moment >= at[b]) return b
  while (b - a > 1) { const m = (a + b) >> 1; if (at[m] <= moment) a = m; else b = m }
  return a + (moment - at[a]) / (at[b] - at[a])
}

/** A picture can only be drawn after the full one before it and all between. This says which full one that is, for each. */
export function starts(index: Index) {
  const full = new Set(index.parts.flat().filter((p) => p[2]).map((p) => p[0]))
  let last = 0
  return Array.from({ length: index.film + index.loop }, (_, n) => { if (full.has(n)) last = n; return last })
}

export class Tape {
  index?: Index
  start: number[] = []
  /** Compressed pictures, filled in as they arrive. */
  readonly pieces: (Uint8Array<ArrayBuffer> | undefined)[] = []
  failed = false
  private asked = new Set<number>()
  private heard = new Set<() => void>()
  private opened?: Promise<void>

  constructor(readonly name: string) {}
  listen(f: () => void) { this.heard.add(f); return () => { this.heard.delete(f) } }
  private tell() { this.heard.forEach((f) => f()) }

  private async tries(work: () => Promise<void>) {
    for (let n = 0; n < 3; n++) try { return await work() } catch { await new Promise((r) => setTimeout(r, 300 * n)) }
    // The first part is all the film needs to be watchable. Without the second it is only less smooth.
    throw new Error(`Could not load ${this.name}`)
  }
  private open() {
    return this.opened ??= this.tries(async () => {
      const r = await fetch(file(`${this.name}.json`))
      if (!r.ok) throw new Error(`${r.status}`)
      const index: Index = await r.json()
      this.start = starts(index); this.index = index
    })
  }
  async load(part: 0 | 1) {
    if (this.asked.has(part)) return
    this.asked.add(part)
    try {
      await this.open()
      const list = this.index!.parts[part], all = new Uint8Array(list.reduce((n, p) => n + p[1], 0))
      await this.tries(async () => {
        const r = await fetch(file(`${this.name}-${part}.bin`), { priority: 'low' })
        if (!r.ok || !r.body) throw new Error(`${r.status}`)
        const reader = r.body.getReader()
        for (let got = 0, n = 0, end = 0; ;) {
          const { done, value } = await reader.read()
          if (done) { if (n < list.length) throw new Error('Cut short'); break }
          all.set(value, got); got += value.length
          for (; n < list.length && got >= end + list[n][1]; n++) this.pieces[list[n][0]] = all.subarray(end, end += list[n][1])
          this.tell()
        }
      })
    } catch { if (part === 0) { this.failed = true; this.tell() } }
  }
}

let shape: Promise<ArrayBuffer> | undefined
/** The shapes in the film, which the pictures are laid over. */
export const openShape = () => shape ??= fetch(file('shape.bin')).then((r) => r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${r.status}`))).catch((e) => { shape = undefined; throw e })

const tapes = new Map<string, Tape>()
/** One copy of the film for the whole page. */
export function openTape() {
  const name = innerWidth < 760 ? 'small' : 'large'
  if (!tapes.has(name)) tapes.set(name, new Tape(name))
  return tapes.get(name)!
}
