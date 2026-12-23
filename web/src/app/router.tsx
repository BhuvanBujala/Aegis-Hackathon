import { createContext, useCallback, useContext, useEffect, useState, type AnchorHTMLAttributes, type MouseEvent } from 'react'

// Pages live in the query string, so the app works on any static host and
// "#section" links inside a report keep working.
export type Query = Record<string, string>
export const href = (query: Query = {}) => {
  const q = new URLSearchParams(query).toString()
  return q ? `?${q}` : './'
}
const read = (): Query => Object.fromEntries(new URLSearchParams(location.search))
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
    history[replace ? 'replaceState' : 'pushState'](null, '', next && Object.keys(next).length ? href(next) : location.pathname)
    setQuery(next)
    scrollTo(0, 0)
  }, [])
  return { query, navigate }
}

export function Link({ to, ...rest }: { to: Query } & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'>) {
  const navigate = useNavigate()
  const go = (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
    e.preventDefault()
    navigate(to)
  }
  return <a {...rest} href={href(to)} onClick={go} />
}
