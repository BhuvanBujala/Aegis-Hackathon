import { report } from '../home/parts'
import { isNew, type Variant } from '../report'

const NAMES: Record<string, string> = { 'read-credentials': 'Reads your cloud keys', 'connect-out': 'Contacts an outside server' }
const marks = (behavior: string, variant: Variant) => report.runs.filter((r) => r.variant === variant && r.completed).map((r) => r.behaviorIds.includes(behavior))

/** Each new thing in everyday words, and which runs did it: before the update, with it, and with the suspect lines out. */
export const ROWS = report.behaviors.filter((b) => isNew(report, b.id)).map((b) => ({ id: b.id, name: NAMES[b.id] ?? b.label, before: marks(b.id, 'baseline'), kept: marks(b.id, 'candidate'), cut: marks(b.id, 'ablated') }))
