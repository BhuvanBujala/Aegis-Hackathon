import type { Attribution } from './report'

const SIGN = { add: '+', remove: '-', context: ' ' }

export function Patch({ cause, removed = false }: { cause: Attribution; removed?: boolean }) {
  return (
    <figure className={removed ? 'patch taken-out' : 'patch'}>
      <figcaption>{cause.file ?? 'Changed lines'}</figcaption>
      <pre tabIndex={0}>
        {cause.patch.map((l, i) => (
          <code key={i} className={l.type}>
            <span className="line-no">{l.line}</span>
            <span className="sign">{SIGN[l.type]}</span>
            <span className="line-text">{l.text}</span>{'\n'}
          </code>
        ))}
      </pre>
    </figure>
  )
}
