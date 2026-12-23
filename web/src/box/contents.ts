import { isNew, type Report } from '../report'
import type { Item, Label } from './box'

const PLAIN: Record<string, [string, string]> = {
  'read-package': ['Reads its own files', 'Normal'], build: ['Starts a build', 'Normal'],
  'install-files': ['Writes the package', 'Normal'], cache: ['Writes a cache', 'Normal'],
  'read-credentials': ['Reads your AWS keys', '~/.aws/credentials'], 'connect-out': ['Calls a stranger’s server', 'collect.example'],
  compiler: ['Starts a C compiler', 'gcc'],
}
/** What was in the box: everything the new version was recorded doing. */
export const contents = (report: Report): Item[] => report.behaviors.map((b) => ({ name: PLAIN[b.id]?.[0] ?? b.label, detail: PLAIN[b.id]?.[1] ?? '', hot: isNew(report, b.id) }))
export const shippingLabel = ({ subject: s }: Report, note: string): Label => ({ name: s.name, from: s.baseline, to: s.candidate, note, command: `pip install ${s.name}==${s.candidate}` })
