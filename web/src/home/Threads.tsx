import { Volume2, VolumeX } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ROWS } from '../film/story'
import { sizes } from '../film/tape'
import { clamp, useCalm, useTicker } from '../motion'
import { pluck, useSound } from '../sound'
import { baseline, candidate, report } from './parts'
import { DONE, layout, starts, tuning, threads, Twang } from './strings'

/** What each pin stands for, in everyday words. */
export const PLACES: Record<string, string> = { 'read-package': 'Its own files', build: 'The build step', 'install-files': 'Your Python folder', cache: 'The download cache', 'read-credentials': 'Your cloud keys', 'connect-out': 'An outside server' }
const LIST = threads(report), WHEN = starts(LIST), RUNS = Math.max(...LIST.map((t) => t.run)) + 1
const total = (from: 'A' | 'B', to: string, landed = LIST) => landed.filter((t) => t.from === from && t.to === to).length
const NARROW = '(max-width: 760px)'
const useNarrow = () => { const [on, set] = useState(() => matchMedia(NARROW).matches); useEffect(() => { const q = matchMedia(NARROW), f = () => set(q.matches); q.addEventListener('change', f); return () => q.removeEventListener('change', f) }, []); return on }

/** Both versions, installed ten times each. Every recorded run throws a thread to whatever it touched, and the threads can be plucked. */
export function Threads() {
  const calm = useCalm(), view = useNarrow() ? 'tall' : 'wide', plan = useMemo(() => layout(view, LIST), [view])
  const box = useRef<HTMLElement>(null), sheet = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), tones = useRef<Float32Array>(null)
  const [only, setOnly] = useState<string | null>(null), [landed, setLanded] = useState(calm ? LIST.length : 0)
  const s = useRef({ clock: calm ? 99 : 0, strings: LIST.map((_, n) => new Twang(n)), shown: LIST.map(() => 1), down: LIST.map(() => calm), stale: true, last: null as [number, number] | null, count: -1 })
  const tune = useMemo(() => tuning(LIST, (to) => plan.pins[to][0]), [plan]), sound = useSound()
  /** Lets go of a thread, and it rings. */
  const ring = (n: number, loud: number) => { s.current.strings[n].let(); pluck(tune[n], loud, plan.lines[n].b[0] * 2 - 1) }
  /** Runs a finger over every thread on one pin. */
  const strum = (id: string) => { if (calm) return; LIST.map((_, n) => n).filter((n) => LIST[n].to === id && s.current.down[n]).forEach((n, k) => setTimeout(() => { const t = s.current.strings[n]; t.pull(0.45 + (k % 5) * 0.04, t.slip * 0.42 * (k % 2 ? 1 : -1)); ring(n, 0.75) }, k * 42)) }
  const order = useMemo(() => [...WHEN.keys()].sort((a, b) => WHEN[a] - WHEN[b]), [])
  const again = () => { Object.assign(s.current, { clock: 0, down: LIST.map(() => false), stale: true }); setLanded(0) }

  // How bright the picture is along the way, so a thread is lit like the wall behind it
  useEffect(() => {
    const image = new Image()
    image.onload = () => {
      const c = document.createElement('canvas'); c.width = 96; c.height = Math.round(96 * plan.ratio)
      const g = c.getContext('2d', { willReadFrequently: true })
      if (!g) return
      g.drawImage(image, 0, 0, c.width, c.height)
      const d = g.getImageData(0, 0, c.width, c.height).data
      tones.current = Float32Array.from({ length: c.width * c.height }, (_, i) => (d[i * 4] * 0.3 + d[i * 4 + 1] * 0.6 + d[i * 4 + 2] * 0.1) / 255); s.current.stale = true
    }
    image.src = sizes(`board-${view}`).src.replace('.webp', '-small.webp')
    return () => { image.onload = null }
  }, [plan, view])

  // Moving across the threads catches them one by one. Each slips off when it has been pulled too far.
  const feel = (e: React.PointerEvent) => {
    const r = sheet.current!.getBoundingClientRect(), now: [number, number] = [e.clientX - r.left, e.clientY - r.top], m = s.current, was = m.last ?? now
    m.last = now
    if (calm) return
    let caught = m.strings.filter((t) => t.held).length
    plan.lines.forEach((l, n) => {
      if (!m.down[n] || (only && LIST[n].to !== only && LIST[n].from !== only)) return
      const ax = l.a[0] * r.width, ay = l.a[1] * r.height, dx = l.b[0] * r.width - ax, dy = l.b[1] * r.height - ay, long = Math.hypot(dx, dy)
      const side = (p: number[]) => ((p[0] - ax) * -dy + (p[1] - ay) * dx) / long, along = clamp(((now[0] - ax) * dx + (now[1] - ay) * dy) / (long * long))
      const t = m.strings[n], by = side(now), before = side(was)
      if (t.held) { if (Math.abs(by) > t.slip || along < 0.05 || along > 0.95) ring(n, 0.35 + Math.abs(t.held.by) / 90); else t.pull(along, by) }
      else if (along > 0.16 && along < 0.94 && before * by < 0) { if (caught < 24 && Math.abs(by) < t.slip) { t.pull(along, by); caught++ } else { t.pull(along, Math.sign(by) * t.slip * 0.5); ring(n, 0.8) } }
    })
  }
  const loose = () => { s.current.last = null; s.current.strings.forEach((t, n) => { if (t.held) ring(n, 0.5) }) }

  useTicker(box, (gap) => {
    const m = s.current, el = canvas.current, g = el?.getContext('2d'), w = el?.clientWidth ?? 0, h = el?.clientHeight ?? 0
    if (!el || !g || !w || !h) return
    // The runs start once most of the wall is on screen
    const r = el.getBoundingClientRect(), seen = Math.min(innerHeight, r.bottom) - Math.max(0, r.top)
    if (m.clock > 0 || seen > Math.min(innerHeight, r.height) * 0.62) m.clock += gap
    const k = Math.min(devicePixelRatio, 2, 2240 / w), W = Math.round(w * k), H = Math.round(h * k)
    if (el.width !== W || el.height !== H) { el.width = W; el.height = H; m.stale = true }
    let busy = m.stale || m.clock < DONE + 0.2
    m.strings.forEach((t) => { if (!t.quiet) { busy = true; if (!t.held) t.step(gap) } })
    LIST.forEach((t, n) => { const to = !only || t.to === only || t.from === only ? 1 : 0.13; if (Math.abs(m.shown[n] - to) > 0.004) { m.shown[n] += (to - m.shown[n]) * (1 - Math.exp(-gap * 11)); busy = true } else m.shown[n] = to })
    if (!busy) return
    m.stale = false
    const far = (n: number) => { const x = clamp((m.clock - WHEN[n]) / 0.55); return 1 - (1 - x) ** 3 }
    order.forEach((n) => { if (!m.down[n] && far(n) >= 0.985) { m.down[n] = true; m.strings[n].knock(3.2 + (n % 3)); pluck(tune[n], LIST[n].bad ? 0.4 : 0.22, plan.lines[n].b[0] * 2 - 1) } })
    const count = m.down.filter(Boolean).length
    if (count !== m.count) { m.count = count; setLanded(count) }

    g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, w, h); g.lineCap = 'round'; g.lineJoin = 'round'
    const thick = Math.max(1.15, w / 1250)
    // Soft shadows on the wall first, in one go
    g.save(); g.beginPath(); g.rect(0, 0, w, plan.floor * h); g.clip(); g.beginPath()
    plan.lines.forEach((l, n) => { const p = far(n); if (p <= 0) return; g.moveTo(l.shadeA[0] * w, l.shadeA[1] * h); g.lineTo((l.shadeA[0] + (l.shadeB[0] - l.shadeA[0]) * p) * w, (l.shadeA[1] + (l.shadeB[1] - l.shadeA[1]) * p) * h) })
    g.strokeStyle = 'rgb(3 10 7 / 0.075)'; g.lineWidth = thick * 3.4; g.stroke(); g.restore()
    // Then the threads, one bundle at a time: they share their light
    for (const id of new Set(LIST.map((t) => `${t.from} ${t.to}`))) {
      const some = [...LIST.keys()].filter((n) => `${LIST[n].from} ${LIST[n].to}` === id && far(n) > 0)
      if (!some.length) continue
      const first = plan.lines[some[0]], bad = LIST[some[0]].bad, light = g.createLinearGradient(first.a[0] * w, first.a[1] * h, first.b[0] * w, first.b[1] * h)
      for (let i = 0; i <= 5; i++) {
        const x = first.a[0] + (first.b[0] - first.a[0]) * i / 5, y = first.a[1] + (first.b[1] - first.a[1]) * i / 5, map = tones.current, tone = map ? map[Math.min(map.length - 1, Math.floor(y * 96 * plan.ratio) * 96 + Math.floor(x * 96))] : 0.25, lit = clamp(0.5 + tone * 1.5, 0.5, 1)
        light.addColorStop(i / 5, bad ? `rgb(${Math.round(250 * lit)} ${Math.round(40 * lit)} ${Math.round(42 * lit)})` : `rgb(${Math.round(240 * lit)} ${Math.round(235 * lit)} ${Math.round(218 * lit)})`)
      }
      g.strokeStyle = light; g.lineWidth = thick * (bad ? 1.5 : 1); g.globalAlpha = m.shown[some[0]] * (bad ? 1 : 0.86); g.beginPath()
      for (const n of some) {
        const l = plan.lines[n], t = m.strings[n], p = far(n), ax = l.a[0] * w, ay = l.a[1] * h, dx = l.b[0] * w - ax, dy = l.b[1] * h - ay, long = Math.hypot(dx, dy), nx = -dy / long, ny = dx / long, whip = (1 - p) * 26 * (n % 2 ? 1 : -1), steps = p < 1 || !t.quiet ? 22 : 8, sag = 1.5 + (n % 5)
        for (let i = 0; i <= steps; i++) { const x = (i / steps) * p, off = t.at(x) + (p < 1 ? Math.sin(x * 9 - m.clock * 22) * whip * x : 0), drop = Math.sin(x * Math.PI) * sag; const px = ax + dx * x + nx * off, py = ay + dy * x + ny * off + drop; if (i) g.lineTo(px, py); else g.moveTo(px, py) }
      }
      g.stroke()
    }
    // What stands in front of the threads is cut out again: the near side of each case, and the heads of the pins
    g.globalAlpha = 1; g.globalCompositeOperation = 'destination-out'; g.beginPath()
    for (const e of Object.values(plan.edges)) { g.moveTo(e[0][0] * w, h); e.forEach((p) => g.lineTo(p[0] * w, p[1] * h)); g.lineTo(e[e.length - 1][0] * w, h); g.closePath() }
    for (const c of plan.heads) { g.moveTo((c.at[0] + c.wide) * w, c.at[1] * h); g.arc(c.at[0] * w, c.at[1] * h, c.wide * w, 0, Math.PI * 2) }
    g.fill(); g.globalCompositeOperation = 'source-over'
  }, true)

  const down = order.slice(0, landed).map((n) => LIST[n]), run = Math.min(RUNS, landed ? Math.max(...down.map((t) => t.run)) + 1 : 0), over = landed === LIST.length
  const [keys, server] = ROWS.map((r) => r.kept.filter(Boolean).length)
  const on = (id: string) => ({ onPointerEnter: () => setOnly(id), onPointerLeave: () => setOnly(null), onFocus: () => setOnly(id), onBlur: () => setOnly(null) })
  return (
    <section ref={box} className="threads" id="runs">
      <div className="threads-head"><h2>Watch both versions install</h2><p>Each thread is one run from this sample, tied to what it touched.{!calm && ' Go ahead, pluck them.'}</p></div>
      <div className="wall"><div ref={sheet} className="board" onPointerMove={feel} onPointerDown={feel} onPointerLeave={loose} onPointerUp={(e) => { if (e.pointerType !== 'mouse') loose() }} onPointerCancel={loose}>
        <img key={view} {...sizes(`board-${view}`, view === 'tall' ? 1200 : 2560)} sizes={view === 'tall' ? '100vw' : 'max(100vw, 150vh)'} alt={`Two open cases, ${baseline} and ${candidate}, under a wall of six pins`} loading="lazy" />
        <canvas ref={canvas} aria-hidden="true" />
        {Object.entries(plan.pins).map(([id, [x, y]]) => (
          <button key={id} type="button" className={[only && only !== id && !(only === 'A' || only === 'B') ? 'dim' : '', LIST.some((t) => t.bad && t.to === id) ? 'bad' : ''].join(' ').trim() || undefined} style={{ left: `${x * 100}%`, top: `${y * 100}%` }} {...on(id)} onClick={() => strum(id)}>
            <strong>{PLACES[id]}</strong><span>{baseline}<b>{total('A', id, down)} of {RUNS}</b></span><span>{candidate}<b>{total('B', id, down)} of {RUNS}</b></span>
          </button>
        ))}
        {(['A', 'B'] as const).map((id) => <i key={id} className="hit" style={{ left: `${plan.edges[id][0][0] * 100}%`, right: `${100 - plan.edges[id].at(-1)![0] * 100}%`, top: `${plan.edges[id][0][1] * 100}%` }} {...on(id)} />)}
      </div></div>
      <div className="threads-foot"><p role="status">{over ? `Both do the usual work. Only ${candidate} goes for your cloud keys, in ${keys} of ${RUNS} runs, and contacts an outside server in ${server}.` : `Run ${Math.max(1, run)} of ${RUNS}`}</p>{!calm && <div className="board-do"><button type="button" className="again" onClick={sound.toggle} aria-pressed={sound.playing}>{sound.playing ? <Volume2 /> : <VolumeX />}{sound.playing ? 'Sound is on' : 'Play it with sound'}</button><button type="button" className="again" onClick={again} disabled={!over}>Run them again</button></div>}</div>
    </section>
  )
}
