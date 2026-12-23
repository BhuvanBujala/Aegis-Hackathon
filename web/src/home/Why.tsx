import { ArrowUpRight } from 'lucide-react'
import { useState } from 'react'

/** Real incidents reported by others. Each one links to the report it is taken from. */
const CASES = [
  { name: 'ctx', year: '2022', looked: 'New versions of a small Python package that had been quiet for years.', did: 'It sent people’s AWS keys to someone else’s server.', source: 'GitHub’s advisory', href: 'https://github.com/advisories/GHSA-4g82-3jcr-q52w' },
  { name: 'ultralytics', year: '2024', looked: 'A routine release of a popular Python library for AI vision.', did: 'It downloaded a program that mines cryptocurrency on your machine.', source: 'the OSV advisory', href: 'https://osv.dev/vulnerability/PYSEC-2024-154' },
  { name: 'chalk', year: '2025', looked: 'A small update to a tool that colors text, used across JavaScript.', did: 'It tried to steal cryptocurrency from people’s browsers.', source: 'Semgrep’s report', href: 'https://semgrep.dev/blog/2025/chalk-debug-and-color-on-npm-compromised-in-new-supply-chain-attack' },
]

export function Why() {
  const [open, setOpen] = useState(0)
  return (
    <section className="why" id="why">
      <div className="wrap why-head">
        <h2>One bad update is all it takes. These three really happened.</h2>
        <p>Apps are built from free packages that other people write. Installing an update can run its code right away, with access to your files and passwords.</p>
      </div>
      <ul className="wrap incidents">
        {CASES.map((c, n) => (
          <li key={c.name} className={n === open ? 'open' : undefined}>
            <button type="button" aria-expanded={n === open} aria-controls={`case-${c.name}`} onClick={() => setOpen(n)}><b>{c.name}</b><span>{c.year}</span></button>
            <div id={`case-${c.name}`} inert={n !== open}>
              <dl><div><dt>What it looked like</dt><dd>{c.looked}</dd></div><div className="did"><dt>What it really did</dt><dd>{c.did}</dd></div></dl>
              <a href={c.href} target="_blank" rel="noreferrer">Read {c.source}<ArrowUpRight aria-hidden /></a>
            </div>
          </li>
        ))}
      </ul>
      <p className="wrap why-note">Other people caught these. Aegis is built to catch this kind of change before you install it.</p>
    </section>
  )
}
