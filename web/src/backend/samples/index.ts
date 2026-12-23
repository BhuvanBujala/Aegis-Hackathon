// Made-up investigations. No package was run to produce any of this.

import { parseReport, type Attribution, type Behavior, type Report, type Run, type Variant, type Verdict } from '../../report'
import type { Benchmark } from '../types'
import colorkit from './colorkit.json'

const all = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]

interface Spec {
  name: string
  baseline: string
  candidate: string
  verdict: { status: Verdict; headline: string; reasons: string[] }
  /** Run numbers in which each behavior was seen, per variant. */
  behaviors: (Omit<Behavior, 'evidenceId'> & { old: number[]; new: number[]; without?: number[]; suspicious?: boolean })[]
  unfinishedOld?: number[]
  commit: { sha: string; title: string; account: string; file: string; at: string }
  releases: { old: string; new: string }
  attribution: Omit<Attribution, 'evidenceId'>
  signals?: { title: string; usual: string; observed: string }[]
  explanation?: string
  remediation: { action: string; why: string }[]
  limits: string[]
}

function build(s: Spec): Report {
  const tested = s.attribution.status !== 'not_run'
  const runs = (variant: Variant, key: 'old' | 'new' | 'without'): Run[] =>
    all.map((n) => ({
      id: `${variant}-${n}`,
      variant,
      completed: !(variant === 'baseline' && s.unfinishedOld?.includes(n)),
      behaviorIds: s.behaviors.filter((b) => (b[key] ?? []).includes(n)).map((b) => b.id),
    }))
  const suspicious = s.behaviors.some((b) => b.suspicious)
  const shared = s.behaviors.find((b) => !b.suspicious)!
  return parseReport({
    schemaVersion: '0.1',
    provenance: 'sample',
    generatedAt: s.releases.new,
    subject: { name: s.name, ecosystem: 'Python', baseline: s.baseline, candidate: s.candidate },
    verdict: s.verdict,
    behaviors: s.behaviors.map(({ id, kind, label, detail, old }) => ({ id, kind, label, detail, evidenceId: old.length ? 'runs-old' : 'runs-new' })),
    runs: [...runs('baseline', 'old'), ...runs('candidate', 'new'), ...(tested ? runs('ablated', 'without') : [])],
    attribution: { ...s.attribution, ...(tested ? { evidenceId: 'runs-ablated' } : {}) },
    evidence: [
      { id: 'runs-old', title: `Ten runs of ${s.baseline}`, detail: 'Events recorded while installing the old version.', source: 'runs/baseline.jsonl' },
      { id: 'runs-new', title: `Ten runs of ${s.candidate}`, detail: 'The same recording for the new version.', source: 'runs/candidate.jsonl' },
      ...(tested ? [{ id: 'runs-ablated', title: `Ten runs of ${s.candidate} without the suspect lines`, detail: 'Everything else unchanged.', source: 'runs/ablated.jsonl' }] : []),
      { id: 'commit', title: `Commit ${s.commit.sha}`, detail: `"${s.commit.title}". Changes ${s.commit.file}.`, source: `git show ${s.commit.sha}` },
      { id: 'release-old', title: `Release ${s.baseline}`, detail: 'Package metadata for the old version.', source: `metadata/${s.baseline}.json` },
      { id: 'release-new', title: `Release ${s.candidate}`, detail: 'Package metadata for the new version.', source: `metadata/${s.candidate}.json` },
    ],
    timeline: [
      { at: s.releases.old, title: `${s.baseline} is released`, detail: 'Used here as the trusted version.', evidenceId: 'release-old' },
      { at: s.commit.at, title: `${s.commit.account} commits "${s.commit.title}"`, detail: `Changes ${s.commit.file}.`, evidenceId: 'commit' },
      { at: s.releases.new, title: `${s.candidate} is released`, detail: 'The version being checked.', evidenceId: 'release-new', firstSuspicious: suspicious },
    ],
    graph: {
      nodes: [
        { id: 'account', type: 'account', label: s.commit.account, evidenceId: 'commit' },
        { id: 'commit', type: 'commit', label: s.commit.sha, evidenceId: 'commit' },
        { id: 'file', type: 'file', label: s.commit.file, evidenceId: 'commit' },
        { id: 'old', type: 'version', label: s.baseline, evidenceId: 'release-old' },
        { id: 'new', type: 'version', label: s.candidate, evidenceId: 'release-new' },
        { id: 'normal', type: 'behavior', label: 'Normal install', evidenceId: 'runs-old' },
        ...s.behaviors.filter((b) => b.suspicious).map((b) => ({ id: b.id, type: 'behavior', label: b.label, evidenceId: 'runs-new', suspicious: true })),
      ],
      edges: [
        { from: 'account', to: 'commit', label: 'wrote', evidenceId: 'commit' },
        { from: 'commit', to: 'file', label: 'changed', evidenceId: 'commit' },
        { from: 'file', to: 'new', label: 'shipped in', evidenceId: 'release-new' },
        { from: 'old', to: 'normal', label: `showed (${shared.label.toLowerCase()})`, evidenceId: 'runs-old' },
        { from: 'new', to: 'normal', label: `showed (${shared.label.toLowerCase()})`, evidenceId: 'runs-new' },
        ...s.behaviors.filter((b) => b.suspicious).map((b) => ({ from: 'new', to: b.id, label: 'showed', evidenceId: 'runs-new' })),
      ],
    },
    contributorSignals: (s.signals ?? []).map((x) => ({ ...x, evidenceId: 'commit' })),
    narrative: s.explanation ? { text: s.explanation, model: 'Sample text, no model was run', evidenceIds: ['commit', 'runs-new'] } : null,
    remediation: s.remediation,
    limits: s.limits,
  })
}

const install = [
  { id: 'read-package', kind: 'file' as const, label: 'Reads its own package files', detail: 'Expected during any install.', old: all, new: all, without: all },
  { id: 'install-files', kind: 'file' as const, label: 'Writes to site-packages', detail: 'Expected during any install.', old: all, new: all, without: all },
]
const limits = ['Only installation was tested. Importing and using the package was not.', 'Code that waits, or that detects a test container, could stay hidden.']

export const SAMPLES: { id: string; repository: string; createdAt: string; report: Report }[] = [
  { id: 'colorkit', repository: 'aegis-sample/colorkit-demo', createdAt: '2026-12-22T14:46:00Z', report: parseReport(colorkit) },
  {
    id: 'csvtools', repository: 'aegis-sample/csvtools-demo', createdAt: '2026-12-21T17:20:00Z',
    report: build({
      name: 'csvtools-demo', baseline: '3.0.1', candidate: '3.1.0',
      verdict: { status: 'REVIEW', headline: 'Installing 3.1.0 now starts a C compiler.', reasons: ['The compiler started in 10 of 10 runs of 3.1.0 and in none of 3.0.1.', 'It read only the package’s own source files and made no connections.', 'It stopped in all 10 runs with setup.py lines 12 to 15 removed.'] },
      behaviors: [...install, { id: 'compiler', kind: 'process', label: 'Starts a C compiler', detail: 'Common when a package adds a faster native version.', old: [], new: all, without: [], suspicious: true }],
      commit: { sha: 'c40be19', title: 'Add native parser', account: 'maintainer-c', file: 'setup.py', at: '2026-12-10T13:05:00Z' },
      releases: { old: '2026-10-02T09:00:00Z', new: '2026-12-18T15:30:00Z' },
      attribution: { status: 'isolated', file: 'setup.py', startLine: 12, endLine: 15, summary: 'With these lines removed, the compiler did not start in any of 10 runs.', patch: [
        { type: 'context', line: 11, text: '    packages=["csvtools"],' }, { type: 'add', line: 12, text: '    ext_modules=[' }, { type: 'add', line: 13, text: '        Extension("csvtools._parser",' }, { type: 'add', line: 14, text: '                  ["src/parser.c"]),' }, { type: 'add', line: 15, text: '    ],' }, { type: 'context', line: 16, text: ')' }] },
      explanation: 'The commit adds a native parser, and starting a compiler is the usual way to build one. This looks like an intended feature, but it does add C code that a Python-only review would miss.',
      remediation: [{ action: 'Read src/parser.c before updating', why: 'It is new code that runs outside Python.' }, { action: 'Check for prebuilt wheels', why: 'Installing one avoids running the compiler.' }], limits,
    }),
  },
  {
    id: 'tablefmt', repository: 'aegis-sample/tablefmt-demo', createdAt: '2026-12-20T11:08:00Z',
    report: build({
      name: 'tablefmt-demo', baseline: '2.1.0', candidate: '2.2.0',
      verdict: { status: 'PASS', headline: 'Nothing new was seen when installing 2.2.0.', reasons: ['Every behavior in 2.2.0 was also seen in 2.1.0.'] },
      behaviors: [...install, { id: 'cache', kind: 'file', label: 'Writes a pip cache file', detail: 'Comes and goes in both versions.', old: [1, 4, 8], new: [2, 3, 9] }],
      commit: { sha: '7d2e6fa', title: 'Rewrite column alignment', account: 'contributor-d', file: 'align.py', at: '2026-12-15T10:40:00Z' },
      releases: { old: '2026-09-14T08:00:00Z', new: '2026-12-19T12:00:00Z' },
      attribution: { status: 'not_run', summary: 'No new behavior was seen, so there was nothing to trace.', patch: [] },
      signals: [{ title: 'Size of change', usual: 'Under 50 lines', observed: '640 lines, a rewrite by a new contributor' }],
      remediation: [{ action: 'Review the update as you normally would', why: 'This check covers installation only.' }], limits,
    }),
  },
  {
    id: 'netping', repository: 'aegis-sample/netping-demo', createdAt: '2026-12-19T19:32:00Z',
    report: build({
      name: 'netping-demo', baseline: '0.8.4', candidate: '0.9.0',
      verdict: { status: 'INCONCLUSIVE', headline: 'Installing 0.9.0 sometimes looks up a server name. The cause is unclear.', reasons: ['The lookup appeared in 3 of 10 runs of 0.9.0.', '3 of the 10 runs of 0.8.4 did not finish, so the comparison is weak.', 'The lookup still happened with the suspect lines removed.'] },
      behaviors: [...install, { id: 'lookup', kind: 'network', label: 'Looks up a server name', detail: 'Answered by the simulated network. Nothing left the machine.', old: [], new: [2, 5, 9], without: [4, 7], suspicious: true }],
      unfinishedOld: [3, 6, 10],
      commit: { sha: 'e19a03c', title: 'Update build settings', account: 'maintainer-e', file: 'pyproject.toml', at: '2026-12-12T16:22:00Z' },
      releases: { old: '2026-08-21T14:00:00Z', new: '2026-12-17T09:45:00Z' },
      attribution: { status: 'inconclusive', summary: 'Removing the most likely change did not stop the lookup, so it is not the cause, or not the only one.', patch: [] },
      remediation: [{ action: 'Stay on 0.8.4 for now', why: 'The new behavior has no confirmed explanation.' }, { action: 'Run it again', why: 'More finished runs of 0.8.4 would make the comparison stronger.' }], limits,
    }),
  },
]

const r = (keywords: string, llm: string, aegis: string) => ({ keywords, llm, aegis }) as Benchmark['cases'][number]['results']
export const SAMPLE_BENCHMARK: Benchmark = {
  provenance: 'sample',
  methods: [
    { id: 'keywords', name: 'Keyword scan', description: 'Searches the changed lines for risky words.' },
    { id: 'llm', name: 'AI reads the diff', description: 'A language model reads the changed lines once.' },
    { id: 'aegis', name: 'Aegis', description: 'Runs both versions and compares behavior.' },
  ],
  cases: [
    { id: 'c1', name: 'Credentials read on install', description: 'Described as metrics in the commit.', kind: 'harmful', results: r('flagged', 'flagged', 'flagged') },
    { id: 'c2', name: 'Hidden file name', description: 'The path is put together while running.', kind: 'harmful', results: r('clear', 'flagged', 'flagged') },
    { id: 'c3', name: 'Changed dependency', description: 'The behavior comes from a package it pulls in.', kind: 'harmful', results: r('clear', 'clear', 'flagged') },
    { id: 'c4', name: 'Delayed behavior', description: 'Waits a week before doing anything.', kind: 'harmful', results: r('clear', 'flagged', 'clear') },
    { id: 'c5', name: 'New native parser', description: 'Starts a compiler for a real feature.', kind: 'harmless', results: r('flagged', 'clear', 'flagged') },
    { id: 'c6', name: 'Large rewrite', description: 'Many changed lines, same behavior.', kind: 'harmless', results: r('flagged', 'flagged', 'clear') },
    { id: 'c7', name: 'Documentation about secrets', description: 'Mentions credentials in text only.', kind: 'harmless', results: r('flagged', 'clear', 'clear') },
    { id: 'c8', name: 'Unreliable build', description: 'Install fails about a third of the time.', kind: 'harmless', results: r('clear', 'clear', 'inconclusive') },
  ],
}
