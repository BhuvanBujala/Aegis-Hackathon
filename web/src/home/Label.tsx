import { useLayoutEffect, useRef } from 'react'

export const WIDE = 1024, HIGH = 515
const ROOM = 964, SIZE = 117.5
/** A package's name and version, printed on the front of a case. `at` lays it there. */
export function Label({ at, name, below }: { at: string; name: string; below: string }) {
  const top = useRef<SVGTextElement>(null)
  // Long names get smaller until they fit
  useLayoutEffect(() => { const el = top.current!; el.style.fontSize = `${SIZE}px`; el.style.fontSize = `${Math.min(1, ROOM / Math.max(1, el.getComputedTextLength?.() ?? 1)) * SIZE}px` }, [name])
  return <svg className="print" viewBox={`0 0 ${WIDE} ${HIGH}`} style={{ transform: `scale(var(--wide, 0)) ${at}` }}><text ref={top} x="30" y="335">{name}</text><text x="30" y="457.5">{below}</text></svg>
}
