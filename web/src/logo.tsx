import { useId } from 'react'

/** The team's logo, traced from the original 1536 x 1536 artwork and kept in its coordinates. */
const MARK = { outer: [[335, 664], [633, 664], [633, 871], [522, 871], [522, 801], [471, 871], [186, 871]], hole: [[408, 736], [522, 736], [522, 800], [361, 800]] }
const path = (points: number[][]) => `M${points.map((p) => p.join(' ')).join('L')}Z`
const A = path(MARK.outer) + path(MARK.hole)
const EGIS = 'M841.5 721.5H706A31.5 31.5 0 0 0 674.5 753V817A31.5 31.5 0 0 0 706 848.5H841.5M674.5 785H841.5M1047.5 721.5H913A31.5 31.5 0 0 0 881.5 753V817A31.5 31.5 0 0 0 913 848.5H1004A31.5 31.5 0 0 0 1035.5 817A31.5 31.5 0 0 0 1004 785H912.5M1091.2 707V862.5M1318.5 721.5H1181A31.5 31.5 0 0 0 1149.5 753A31.5 31.5 0 0 0 1181 784.5H1272A31.5 31.5 0 0 1 1303.5 816.5A31.5 31.5 0 0 1 1272 848.5H1134.5'

/** `ink` colors the letters. The red is a step brighter than the artwork, which is too dark to see at this size on navy. */
export function Wordmark({ ink = '#d9d9d9' }: { ink?: string }) {
  const id = useId()
  return (
    <svg className="logo" viewBox="186 664 1133 207" role="img" aria-label="Aegis">
      <linearGradient id={id}><stop offset="0.15" stopColor="#b52f30" /><stop offset="0.6" stopColor="#8f2122" /><stop offset="1" stopColor="#b52f30" /></linearGradient>
      <path className="logo-a" d={A} fill={`url(#${id})`} fillRule="evenodd" />
      <path className="logo-egis" d={EGIS} pathLength="1" fill="none" stroke={ink} strokeWidth="28.5" />
    </svg>
  )
}
