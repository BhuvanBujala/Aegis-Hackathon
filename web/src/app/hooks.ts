import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { BackendError, isActive, type Backend, type Investigation } from '../backend'

const BackendContext = createContext<Backend | null>(null)
export const BackendProvider = BackendContext.Provider
export function useBackend() {
  const backend = useContext(BackendContext)
  if (!backend) throw new Error('useBackend needs a BackendProvider')
  return backend
}

export const messageOf = (e: unknown) => (e instanceof BackendError ? e.message : 'Something went wrong in this page. Reload it to try again.')

/** Loads once per backend, and again on retry. `load` must be a stable function. */
export function useLoad<T>(load: (backend: Backend, signal: AbortSignal) => Promise<T>) {
  const backend = useBackend()
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<{ data?: T; error?: string }>({})
  useEffect(() => {
    const stop = new AbortController()
    setState({})
    load(backend, stop.signal).then(
      (data) => stop.signal.aborted || setState({ data }),
      (e) => stop.signal.aborted || setState({ error: messageOf(e) }),
    )
    return () => stop.abort()
  }, [backend, load, attempt])
  return { ...state, retry: useCallback(() => setAttempt((n) => n + 1), []) }
}

export const POLL_MS = 1500

/** Follows one investigation until it ends. A failed update keeps the last known
 *  state on screen and keeps trying. */
export function useInvestigation(id: string) {
  const backend = useBackend()
  const [investigation, set] = useState<Investigation>()
  const [error, setError] = useState<string>()
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const stop = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    let last: Investigation | undefined
    set(undefined)
    setError(undefined)
    const poll = async () => {
      try {
        last = await backend.getInvestigation(id, stop.signal)
        if (stop.signal.aborted) return
        set(last)
        setError(undefined)
      } catch (e) {
        if (stop.signal.aborted) return
        setError(messageOf(e))
      }
      if (last && isActive(last.status)) timer = setTimeout(poll, POLL_MS)
    }
    poll()
    return () => {
      stop.abort()
      clearTimeout(timer)
    }
  }, [backend, id, attempt])
  return { investigation, error, retry: useCallback(() => setAttempt((n) => n + 1), []) }
}
