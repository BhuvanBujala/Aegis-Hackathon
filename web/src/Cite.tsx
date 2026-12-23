import type { Report } from './report'

export function Cite({ report, id }: { report: Report; id: string }) {
  return <a className="cite" href={`#evidence-${id}`}>{report.evidence.find((e) => e.id === id)?.title ?? id}</a>
}
