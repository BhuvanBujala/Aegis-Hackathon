// What to do about a report, worked out from what was recorded. No AI, and it never changes the verdict.

import { isNew, tally, type Report } from './report'

/** Files that hold keys, how to spot one in a recorded behavior, and what to do if it was read. */
const KEYS: { spot: RegExp; what: string; replace: string }[] = [
  { spot: /\.aws\b/i, what: 'AWS keys', replace: 'Turn off the AWS keys on that machine and create new ones.' },
  { spot: /\.ssh\b|id_(rsa|ed25519|ecdsa)/i, what: 'SSH keys', replace: 'Remove that machine’s SSH key everywhere it signs in, then make a new one.' },
  { spot: /\.npmrc|\.pypirc/i, what: 'publishing tokens', replace: 'Cancel your package publishing tokens, then check for releases you didn’t make.' },
  { spot: /(^|[\s/])\.env\b/i, what: 'app secrets', replace: 'Change every password and key kept in that .env file.' },
]

/** Names and versions come from a report file, so nothing unusual is ever put in a command to copy. */
const PLAIN = /^[A-Za-z0-9][A-Za-z0-9._+!-]*$/

export interface Advice {
  /** A command that puts the trusted version back, when we can write one safely. */
  command?: string
  /** Steps for someone who already has the new version. Empty when nothing calls for it. */
  installed: string[]
  /** What could have been read, in a few words. */
  exposed: string[]
}

export function adviceFor(report: Report): Advice {
  const { subject, verdict } = report
  const fresh = report.behaviors.filter((b) => isNew(report, b.id))
  const hold = verdict.status !== 'PASS'
  const python = /python|pypi/i.test(subject.ecosystem)
  const command = hold && python && PLAIN.test(subject.name) && PLAIN.test(subject.baseline) ? `pip install "${subject.name}==${subject.baseline}"` : undefined
  if (verdict.status !== 'BLOCK') return { command, installed: [], exposed: [] }

  const read = KEYS.filter((k) => fresh.some((b) => b.kind === 'file' && k.spot.test(`${b.label} ${b.detail}`)))
  return {
    command,
    exposed: read.map((k) => k.what),
    installed: [
      `Go back to ${subject.baseline} on every machine that has ${subject.candidate}, build servers included.`,
      ...read.map((k) => k.replace),
      ...(fresh.some((b) => b.kind === 'network') ? ['Look in your network logs for connections made during the install.'] : []),
    ],
  }
}

const ASK = { BLOCK: 'Don’t install this version', REVIEW: 'Needs a person to review it', INCONCLUSIVE: 'No clear answer', PASS: 'No rule was triggered. This does not mean it is safe' }

/** A short plain-text summary to paste into a pull request or a chat. */
export function summaryOf(report: Report): string {
  const { subject, verdict, attribution: cause } = report
  // One line each, so text from a report can't pretend to be another part of the summary
  const flat = (s: string) => s.replace(/\s+/g, ' ').trim()
  const fresh = report.behaviors.filter((b) => isNew(report, b.id))
  return [
    `Aegis: ${flat(subject.name)} ${flat(subject.baseline)} to ${flat(subject.candidate)}`,
    `${verdict.status}. ${ASK[verdict.status]}.`,
    ...(report.provenance === 'sample' ? ['Sample data, not a real package.'] : []),
    '',
    fresh.length ? `New in ${flat(subject.candidate)}:` : `Nothing was seen only in ${flat(subject.candidate)}.`,
    ...fresh.map((b) => { const { seen, total } = tally(report, b.id, 'candidate'); return `- ${flat(b.label)} (${seen} of ${total} runs)` }),
    ...(cause.status === 'isolated' ? ['', `Cause: ${flat(cause.file ?? '')} lines ${cause.startLine} to ${cause.endLine}. ${flat(cause.summary)}`] : []),
    '', 'Not covered:', ...report.limits.map((l) => `- ${flat(l)}`),
  ].join('\n')
}
