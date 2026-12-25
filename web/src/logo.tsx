/** The team's logo, traced from the original 1536 x 1536 artwork and kept in its coordinates. */
const MARK = { outer: [[335, 664], [633, 664], [633, 871], [522, 871], [522, 801], [471, 871], [186, 871]], hole: [[408, 736], [522, 736], [522, 800], [361, 800]] }
const path = (points: number[][]) => `M${points.map((p) => p.join(' ')).join('L')}Z`
const A = path(MARK.outer) + path(MARK.hole)
const EGIS = 'M841.5 721.5H706A31.5 31.5 0 0 0 674.5 753V817A31.5 31.5 0 0 0 706 848.5H841.5M674.5 785H841.5M1047.5 721.5H913A31.5 31.5 0 0 0 881.5 753V817A31.5 31.5 0 0 0 913 848.5H1004A31.5 31.5 0 0 0 1035.5 817A31.5 31.5 0 0 0 1004 785H912.5M1091.2 707V862.5M1318.5 721.5H1181A31.5 31.5 0 0 0 1149.5 753A31.5 31.5 0 0 0 1181 784.5H1272A31.5 31.5 0 0 1 1303.5 816.5A31.5 31.5 0 0 1 1272 848.5H1134.5'
const VIEW_BOX = '186 664 1133 207'
const STROKE = 28.5

export function wordmarkSvg(color: string) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1133" height="207" viewBox="${VIEW_BOX}">
    <path d="${A}" fill="${color}" fill-rule="evenodd"/>
    <path d="${EGIS}" fill="none" stroke="${color}" stroke-width="${STROKE}"/>
  </svg>`
}

/** Printed in one color, whatever the text around it is. */
export function Wordmark() {
  return (
    <svg className="logo" viewBox={VIEW_BOX} role="img" aria-label="Aegis">
      <path d={A} fill="currentColor" fillRule="evenodd" />
      <path d={EGIS} pathLength="1" fill="none" stroke="currentColor" strokeWidth={STROKE} />
    </svg>
  )
}
