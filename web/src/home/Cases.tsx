import { useEffect, useRef, useState } from 'react'
import { clip, sizes } from '../film/tape'
import { useCalm } from '../motion'
import { back, forth, OPEN, REST } from './lids'

/** Real incidents reported by others. Each one links to the report it is taken from. */
export const CASES = [
  { name: 'ctx', year: '2022', inside: 'a key to your cloud account', looked: 'A new version of a small Python package that had been quiet for years.', did: 'It sent people’s AWS keys to someone else’s server.', source: 'GitHub’s advisory', href: 'https://github.com/advisories/GHSA-4g82-3jcr-q52w' },
  { name: 'ultralytics', year: '2024', inside: 'a miner’s pick', looked: 'A routine release of a popular Python library for AI vision.', did: 'It downloaded a program that mines cryptocurrency on your machine.', source: 'the OSV advisory', href: 'https://osv.dev/vulnerability/PYSEC-2024-154' },
  { name: 'chalk', year: '2025', inside: 'a pile of coins', looked: 'A small update to a tool that colors text, used across JavaScript.', did: 'It tried to steal cryptocurrency from people’s browsers.', source: 'Semgrep’s report', href: 'https://semgrep.dev/blog/2025/chalk-debug-and-color-on-npm-compromised-in-new-supply-chain-attack' },
]

/** One case. Point at it, tap it or press Enter, and its lid opens on what was inside. */
function Case({ n, inside }: { n: number; inside: string }) {
  const calm = useCalm(), video = useRef<HTMLVideoElement>(null), button = useRef<HTMLButtonElement>(null), mouse = useRef(false)
  const [open, setOpen] = useState(false), [near, setNear] = useState(false), [showing, setShowing] = useState(false)

  // The clip is fetched when the section is almost on screen
  useEffect(() => {
    const watch = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setNear(true); watch.disconnect() } }, { rootMargin: '100% 0px' })
    watch.observe(button.current!)
    return () => watch.disconnect()
  }, [])
  useEffect(() => {
    const v = video.current
    if (!v || (!open && !showing)) return
    if (calm) { v.pause(); v.currentTime = open ? OPEN : 0; setShowing(open); return }
    // One clip holds both ways. Turning around halfway goes on from the same height of the lid.
    v.currentTime = open ? forth(v.currentTime) : back(v.currentTime)
    if (open) setShowing(true)
    let pending = 0
    const stop = open ? OPEN : REST
    const watch = () => { if (v.currentTime >= stop || v.ended) { v.pause(); if (!open) { v.currentTime = 0; setShowing(false) } } else pending = requestAnimationFrame(watch) }
    v.play().then(() => { pending = requestAnimationFrame(watch) }, () => {})
    return () => cancelAnimationFrame(pending)
    // `showing` only says whether there is anything to close
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, calm, near])

  return (
    <button ref={button} type="button" className={showing ? 'case open' : 'case'} aria-expanded={open} aria-label={open ? `Close the case. Inside is ${inside}.` : 'Open the case'}
      onPointerEnter={(e) => { mouse.current = e.pointerType === 'mouse'; if (mouse.current) setOpen(true) }} onPointerLeave={(e) => { if (e.pointerType === 'mouse') setOpen(false) }}
      onClick={(e) => { if (!mouse.current || !e.detail) setOpen(!open) }}>
      <span className="shut"><img {...sizes('looked')} sizes="(max-width: 760px) 300vw, 100vw" alt="" loading="lazy" /><span className="tint"><img {...sizes('were')} sizes="(max-width: 760px) 300vw, 100vw" alt="" loading="lazy" /></span></span>
      {near && <video ref={video} src={clip(`open-${n + 1}`)} muted playsInline preload="auto" disablePictureInPicture tabIndex={-1} aria-hidden="true" />}
    </button>
  )
}

export function Cases() {
  return (
    <section className="real" id="why">
      <div className="real-head"><h2>It has happened to packages people trust</h2><p>Open a case to see what was inside.</p></div>
      {/* One picture, cut in three so each part can stand above its own story. Red comes down over each case as it scrolls by. */}
      <ul>{CASES.map((c, n) => (
        <li key={c.name}>
          <Case n={n} inside={c.inside} />
          <h3>{c.name}, {c.year}</h3>
          <p>{c.looked} <strong>{c.did}</strong></p>
          <a href={c.href} target="_blank" rel="noreferrer">Read {c.source}</a>
        </li>
      ))}</ul>
      <p>Other people caught these after release. Aegis is built to look for this kind of change before you install it.</p>
    </section>
  )
}
