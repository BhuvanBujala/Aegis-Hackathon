import { useEffect, useRef, useState, type RefObject } from 'react'

export const clamp = (x: number, low = 0, high = 1) => Math.min(high, Math.max(low, x))
export const ease = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t) }

const CALM = '(prefers-reduced-motion: reduce)'
export function useCalm() {
  const [calm, setCalm] = useState(() => matchMedia(CALM).matches)
  useEffect(() => {
    const query = matchMedia(CALM), update = () => setCalm(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  return calm
}

/** Where the mouse is, from -0.5 to 0.5 each way, eased so the picture leans and doesn't jump. */
export const tilt = { x: 0, y: 0 }
const aim = { x: 0, y: 0 }
if (typeof window !== 'undefined') addEventListener('pointermove', (e) => {
  if (e.pointerType === 'mouse') { aim.x = e.clientX / innerWidth - 0.5; aim.y = e.clientY / innerHeight - 0.5 }
})

/** Runs `frame` on every screen refresh while the element is in view, and `leave` when it goes out. `gap` is the time since the last one, in seconds. */
export function useTicker(box: RefObject<HTMLElement | null>, frame: (gap: number) => void, on = true, leave?: () => void) {
  const latest = useRef(frame), left = useRef(leave)
  latest.current = frame; left.current = leave
  useEffect(() => {
    const el = box.current
    if (!on || !el) return
    let seen = false, pending = 0, last = 0
    const run = (ms: number) => {
      pending = 0
      if (!seen) return
      const gap = Math.min(0.1, (ms - last) / 1000)
      last = ms
      tilt.x += (aim.x - tilt.x) * (1 - Math.exp(-gap * 4))
      tilt.y += (aim.y - tilt.y) * (1 - Math.exp(-gap * 4))
      latest.current(gap)
      pending = requestAnimationFrame(run)
    }
    const watch = new IntersectionObserver(([entry]) => { seen = entry.isIntersecting; if (!seen) left.current?.(); else if (!pending) pending = requestAnimationFrame(run) })
    watch.observe(el)
    return () => { seen = false; watch.disconnect(); cancelAnimationFrame(pending) }
  }, [box, on])
}
