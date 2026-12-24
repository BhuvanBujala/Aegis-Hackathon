import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { useCalm } from '../motion'
import { id, linkTo } from './parts'

const WIDE = 1440, QUIET = 260
/** The app only loads on a screen wide enough to use it here. Phones get its picture, and the link. */
const roomy = () => matchMedia('(min-width: 1000px)').matches

/** The product itself, and it works: this is the real app in a window. Until it has loaded, its picture stands in. tools/product.mjs takes that picture. */
export function Report() {
  const calm = useCalm(), box = useRef<HTMLDivElement>(null), frame = useRef<HTMLIFrameElement>(null)
  const [near, setNear] = useState(false), [ready, setReady] = useState(false)

  // Loading an app takes a moment, so it waits until the window is close and the page isn't being scrolled
  useEffect(() => {
    if (!roomy()) return
    let close = false, timer = 0
    const soon = () => { clearTimeout(timer); if (close) timer = window.setTimeout(() => { setNear(true); stop() }, QUIET) }
    const watch = new IntersectionObserver(([e]) => { close = e.isIntersecting; soon() }, { rootMargin: '50% 0px' })
    const stop = () => { clearTimeout(timer); watch.disconnect(); removeEventListener('scroll', soon) }
    watch.observe(box.current!); addEventListener('scroll', soon, { passive: true })
    return stop
  }, [])
  // It is laid out like a laptop screen and then made to fit
  useEffect(() => {
    const el = box.current!, watch = new ResizeObserver(() => el.style.setProperty('--fit', String(el.clientWidth / WIDE)))
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  useEffect(() => {
    if (!near) return
    let pending = 0
    const look = () => { if (frame.current?.contentDocument?.querySelector('.canvas svg, .graph-main svg')) setReady(true); else pending = window.setTimeout(look, 120) }
    look()
    return () => clearTimeout(pending)
  }, [near])

  // Opening it makes the window grow until it is the page
  const open = (e: MouseEvent<HTMLAnchorElement>) => {
    const el = box.current!
    if (calm || !roomy() || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !el.animate) return
    e.preventDefault()
    const to = e.currentTarget.href, r = el.getBoundingClientRect(), k = Math.max(innerWidth / r.width, innerHeight / r.height)
    el.classList.add('growing')
    el.animate([{ transform: 'none' }, { transform: `translate(${-r.left}px, ${-r.top}px) scale(${k})`, borderRadius: '0px' }], { duration: 460, easing: 'cubic-bezier(0.77, 0, 0.175, 1)', fill: 'forwards' }).finished.then(() => { location.href = to }, () => { location.href = to })
  }
  // Coming back with the browser's button finds the window in its place again
  useEffect(() => {
    const back = (e: PageTransitionEvent) => { if (e.persisted) { const el = box.current!; el.classList.remove('growing'); el.getAnimations().forEach((a) => a.cancel()) } }
    addEventListener('pageshow', back)
    return () => removeEventListener('pageshow', back)
  }, [])

  return (
    <section className="report" id="report">
      <div className="report-head"><h2>One page tells you what changed and what to do</h2><p>{ready && 'This one works. Click around in it. '}<a href={linkTo(id)} onClick={open}>Open this report</a></p></div>
      <div ref={box} className={ready ? 'window live' : 'window'}>
        <picture><source media="(max-width: 760px)" srcSet="./product-phone.webp" /><img src="./product.webp" width="2880" height="1800" alt="The report for colorkit-demo 1.4.3: Block, with a graph from the account behind the change to the server it contacts" loading="lazy" /></picture>
        {near && <iframe ref={frame} src={linkTo(id)} title="The Aegis app, showing this report" tabIndex={-1} />}
      </div>
    </section>
  )
}
