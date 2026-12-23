import type { ReactNode } from 'react'

export function Header({ home, children }: { home: string; children?: ReactNode }) {
  return (
    <header className="site-header wrap">
      <a className="wordmark" href={home}>
        <svg viewBox="0 0 22 20" width="22" height="20" aria-hidden="true">
          <path fill="currentColor" d="M0 0h9v4H0zM13 0h9v4h-9zM0 8h9v4H0zM13 8h9v4h-9z" />
          <path className="wordmark-new" d="M13 16h9v4h-9z" />
        </svg>
        Aegis
      </a>
      {children}
    </header>
  )
}
