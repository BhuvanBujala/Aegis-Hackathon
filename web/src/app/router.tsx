import { createContext, useCallback, useContext, useEffect, useState, type AnchorHTMLAttributes, type MouseEvent } from 'react'
import { grow } from './grow'

// Pages live in the query string, so the app works on any static host and
// "#section" links inside a report keep working.
export type Query = Record<string, string>
export const href = (query: Query = {}) => {
  const q = new URLSearchParams(query).toString()
  return q ? `?${q}` : './'
}
const read = (): Query => Object.fromEntries(new URLSearchParams(location.search))
function withMode(query: Query): Query {
  const { mode = new URLSearchParams(location.search).get('mode'), ...route } = query
  return mode === 'samples' ? { ...route, mode } : route
}

const Navigate = createContext<(query: Query, replace?: boolean) => void>(() => {})
export const useNavigate = () => useContext(Navigate)
export const RouterProvider = Navigate.Provider

export function useRouter() {
  const [query, setQuery] = useState(read)
  useEffect(() => {
    const sync = () => setQuery((old) => (new URLSearchParams(old).toString() === new URLSearchParams(read()).toString() ? old : read()))
    addEventListener('popstate', sync)
    return () => removeEventListener('popstate', sync)
  }, [])
  const navigate = useCallback((next: Query, replace = false) => {
    const route = withMode(next)
    history[replace ? 'replaceState' : 'pushState'](null, '', Object.keys(route).length ? href(route) : location.pathname)
    setQuery(route)
    scrollTo(0, 0)
  }, [])
  return { query, navigate }
}

/** With `from`, the nearest element that matches it grows into the next page. Only for the mouse and touch: keys should be instant. */
export function Link({ to, from, ...rest }: { to: Query; from?: string } & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'>) {
  const navigate = useNavigate()
  const go = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
    e.preventDefault()
    if (from && e.detail > 0) grow(e.currentTarget.closest('tr')?.querySelector<HTMLElement>(from) ?? null, () => navigate(to))
    else navigate(to)
  }
  return <a {...rest} href={href(withMode(to))} onClick={go} />
}
