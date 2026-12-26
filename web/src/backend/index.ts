import { createHttpBackend } from './http'
import { createSampleBackend } from './sample'
import type { Backend } from './types'

export * from './types'

export type Connection = { kind: 'sample' } | { kind: 'http'; url: string }
const KEY = 'aegis.connection'

/** Returns a clean http(s) address, or undefined. */
export function parseBackendUrl(input: string) {
  try {
    const url = new URL(input.trim())
    const ok = ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && !url.search && !url.hash
    return ok ? url.href.replace(/\/+$/, '') : undefined
  } catch {
    return undefined
  }
}

function connectionStorage() {
  const session = import.meta.env.VITE_AEGIS_LOCAL_SESSION || undefined
  const key = import.meta.env.VITE_API_URL === '/api' ? `${KEY}.hosted` : KEY
  return { key: session ? `${key}.local` : key, session }
}

/** Use the saved choice for this launch, then the configured API address. */
export function loadConnection(): Connection {
  try {
    const { key, session } = connectionStorage()
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (!session || saved?.session === session) {
      if (saved?.kind === 'sample') return { kind: 'sample' }
      const url = saved?.kind === 'http' && parseBackendUrl(String(saved.url))
      if (url) return { kind: 'http', url }
    }
  } catch {
    // Storage is blocked or damaged: use the default.
  }
  const configured = import.meta.env.VITE_API_URL ?? ''
  const built = parseBackendUrl(configured === '/api' ? `${location.origin}/api` : configured)
  return built ? { kind: 'http', url: built } : { kind: 'sample' }
}

export function saveConnection(connection: Connection) {
  try {
    const { key, session } = connectionStorage()
    localStorage.setItem(key, JSON.stringify({ ...connection, session }))
  } catch {
    // Storage is blocked: the choice lasts until the page is closed.
  }
}

export const createBackend = (c: Connection): Backend =>
  c.kind === 'http' ? createHttpBackend(c.url) : createSampleBackend()
