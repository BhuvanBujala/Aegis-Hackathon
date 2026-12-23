import { useEffect, useRef } from 'react'
import { Wordmark } from '../logo'
import { ease, useCalm } from '../motion'

/** The page ends on the logo at full width. Its letters draw themselves as you reach them. */
export function Finish() {
  const calm = useCalm()
  const footer = useRef<HTMLElement>(null)
  useEffect(() => {
    if (calm) return
    const el = footer.current!
    const move = () => el.style.setProperty('--drawn', String(ease(0.75, 0.02, (el.getBoundingClientRect().bottom - innerHeight) / innerHeight)))
    move()
    addEventListener('scroll', move, { passive: true })
    addEventListener('resize', move)
    return () => { removeEventListener('scroll', move); removeEventListener('resize', move); el.style.removeProperty('--drawn') }
  }, [calm])
  return (
    <footer ref={footer}>
      <div className="wrap">
        <h2>Check before you install</h2>
        <a className="button primary" href="./app/?page=new">Start an investigation</a>
      </div>
      <div className="wrap finish-logo" aria-hidden="true"><Wordmark /></div>
      <p className="wrap">A hackathon prototype. All investigations shown are sample data. <a href="#main">Back to top</a></p>
    </footer>
  )
}
