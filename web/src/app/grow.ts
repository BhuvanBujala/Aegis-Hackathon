import { flushSync } from 'react-dom'

/** How long the page may wait for a report before it moves on without the effect. */
const PATIENCE = 240

/** Opens a check so that its verdict in the list grows into the banner at the top of the report. */
export function grow(cell: HTMLElement | null, go: () => void) {
  if (!cell || !document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return go()
  cell.style.viewTransitionName = 'verdict'
  // Between the two words there is only the color of the verdict
  document.documentElement.style.setProperty('--grown', getComputedStyle(cell).backgroundColor)
  document.startViewTransition(async () => {
    flushSync(go)
    cell.style.viewTransitionName = ''
    for (let waited = 0; waited < PATIENCE && !document.querySelector('.case-head'); waited += 20) await new Promise((r) => setTimeout(r, 20))
  }).finished.catch(() => {})
}
