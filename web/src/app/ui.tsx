import type { Status } from '../backend'
import type { Verdict } from '../report'

export const Failure = ({ message, onRetry }: { message: string; onRetry?: () => void }) => (
  <div className="error" role="alert">
    <p>{message}</p>
    {onRetry && <button type="button" className="button" onClick={onRetry}>Try again</button>}
  </div>
)
export const Loading = ({ what }: { what: string }) => <p className="loading" role="status">Loading {what}</p>

const STATUS_TEXT: Record<Status, string> = { queued: 'Waiting to start', running: 'Running', done: 'Done', failed: 'Failed', cancelled: 'Cancelled' }
export const Outcome = ({ status, verdict }: { status: Status; verdict: Verdict | null }) =>
  verdict ? <strong className={`stamp ${verdict.toLowerCase()}`}>{verdict}</strong> : <span className="status">{STATUS_TEXT[status]}</span>

export const shortDate = (iso: string) => new Date(iso).toLocaleDateString('en-US', { dateStyle: 'medium', timeZone: 'UTC' })
