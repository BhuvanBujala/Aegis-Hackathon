import { useEffect, useRef, useState } from 'react'
import { at, LAST } from '../film/moves'
import { matrices, PARTS } from '../film/stage'
import { sizes } from '../film/tape'
import { useCalm } from '../motion'
import { Checker } from './Checker'
import { HIGH, Label, WIDE } from './Label'
import { Lamp } from './Lamp'
import { repository } from './parts'

/** Where the camera stands in the last picture. It has to match `evening` in tools/film/stills.json. */
export const VIEW = { from: [3.68, 1.55, 9.4], look: [3.08, 1.42, 0], fov: 32 }
/** Lays a flat label on the front of a case in the picture, the way the film's own labels lie there. Lengths are in picture widths. */
export function lay(part: 'A' | 'B') {
  const m = matrices({ ...at(LAST), ...VIEW }).out.subarray(PARTS.indexOf(part) * 16), across = 1.52, k = across / WIDE
  // A point u across and v down the label is a point of the case, and that lands on the picture
  const row = (r: number) => [m[r] * k, -m[r + 4] * k, m[r] * (-across / 2) + m[r + 4] * (0.545 + (HIGH * k) / 2) + m[r + 8] * 0.626 + m[r + 12]]
  const x = row(0), y = row(1), w = row(3), u = x.map((v, i) => (v + w[i]) / 2), v = y.map((n, i) => ((w[i] - n) / 2) * (9 / 16))
  return `matrix3d(${[u[0], v[0], 0, w[0], u[1], v[1], 0, w[1], 0, 0, 1, 0, u[2], v[2], 0, w[2]].map((n) => (n / w[2]).toFixed(9)).join()})`
}
/** What a package is called for short. */
export const short = (text: string) => text.trim().replace(/\/+$/, '').replace(/\.git$/, '').split('/').pop()!.slice(0, 40) || 'your package'

export function Finish() {
  const [name, setName] = useState(repository), calm = useCalm(), sheet = useRef<HTMLDivElement>(null), floor = useRef<HTMLElement>(null)
  useEffect(() => {
    const el = sheet.current!, watch = new ResizeObserver(() => el.style.setProperty('--wide', String(el.clientWidth)))
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  return (
    <footer className="finish" ref={floor}>
      {/* The same room twice. A lamp comes on as the page ends, and from then on it hangs above the pointer. The cases carry whatever name is typed in the form. */}
      <div className="room" aria-hidden="true"><div ref={sheet}>
        <img {...sizes('dusk')} sizes="100vw" alt="" loading="lazy" /><img className="lit" {...sizes('evening')} sizes="100vw" alt="" loading="lazy" />
        {!calm && <div className="lit held"><Lamp floor={floor} /></div>}
        <Label at={lay('A')} name={short(name)} below="installed" /><Label at={lay('B')} name={short(name)} below="next update" />
      </div></div>
      <div className="last"><h2>Check your next update</h2><Checker onName={setName} />{!calm && <p className="try look hold">Move your pointer. The lamp follows it.</p>}</div>
      <p>A hackathon prototype. Every package and result here is made-up sample data. Real incidents link to their sources. <a href="#main">Back to the top</a></p>
    </footer>
  )
}
