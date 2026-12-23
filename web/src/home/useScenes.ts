import { useEffect, useRef, useState, type RefObject } from 'react'
import { clamp } from '../motion'
import { sceneAt } from './scenes'

/** Splits a tall section into equal scenes by scroll. `target` moves smoothly; `now` is the nearest scene. */
export function useScenes(section: RefObject<HTMLElement | null>, clock: RefObject<HTMLElement | null>, count: number, calm: boolean) {
  const target = useRef(0)
  const [now, setNow] = useState(0)
  useEffect(() => {
    if (calm) return
    const move = () => {
      const box = section.current!.getBoundingClientRect()
      target.current = sceneAt(clamp(-box.top / (box.height - innerHeight)), count - 1)
      setNow(Math.round(target.current))
      clock.current?.querySelectorAll('i').forEach((bar, n) => bar.style.setProperty('--full', String(clamp(target.current - n + 0.5))))
    }
    move()
    addEventListener('scroll', move, { passive: true })
    addEventListener('resize', move)
    return () => { removeEventListener('scroll', move); removeEventListener('resize', move) }
  }, [section, clock, count, calm])
  const jump = (n: number) => {
    const el = section.current!
    scrollTo({ top: el.offsetTop + ((n + 0.5) / count) * (el.offsetHeight - innerHeight), behavior: 'smooth' })
  }
  return { target, now, jump }
}
