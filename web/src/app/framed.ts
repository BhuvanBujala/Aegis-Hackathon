/** Whether the app is shown inside the landing page. There the wheel belongs to the page around it. */
export const framed = typeof window !== 'undefined' && window.parent !== window

/** Links that lead out of the app open outside its window, not inside it. */
export function keepInside() {
  if (!framed) return
  document.documentElement.classList.add('framed')
  addEventListener('click', (e) => {
    const a = (e.target as Element | null)?.closest?.('a')
    if (!a?.href || a.target) return
    const to = new URL(a.href)
    if (to.origin !== location.origin) { a.target = '_blank'; a.rel = 'noreferrer' } else if (to.pathname !== location.pathname) a.target = '_top'
  }, true)
}
