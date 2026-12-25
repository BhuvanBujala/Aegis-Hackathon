import pdfMake from 'pdfmake/build/pdfmake'
import courier from 'pdfmake/build/standard-fonts/Courier'
import fonts from 'pdfmake/build/vfs_fonts'
import type { Content, ContentText, TableCell, TDocumentDefinitions } from 'pdfmake/interfaces'
import { wordmarkSvg } from './logo'
import { finishedRuns, isNew, safeUrl, tally, VARIANTS, type Report } from './report'

const GREEN = '#10211a'
const INK = '#101814'
const MUTED = '#52605a'
const RED = '#a3121b'
const PANEL = '#f4f6f3'
const MARGIN = 44
const VERDICT_COLOR = { PASS: '#1d3f32', REVIEW: '#795700', BLOCK: RED, INCONCLUSIVE: MUTED }
const RUN_LABEL = { baseline: 'Trusted', candidate: 'Candidate', ablated: 'Change removed' }
const CAUSE_TITLE = {
  isolated: 'What caused it',
  inconclusive: 'The cause is unknown',
  not_run: 'The cause was not tested',
}
const PATCH_MARK = { add: '+', remove: '-', context: ' ' }
const PATCH_BACKGROUND = { add: '#fcf0f0', remove: '#edf0ee', context: PANEL }

const date = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' })
const utc = (iso: string) => `${date.format(new Date(iso))} UTC`
const heading = (text: string): ContentText => ({ text, style: 'section', headlineLevel: 1 })

pdfMake.addVirtualFileSystem(fonts)
pdfMake.addFontContainer(courier)
pdfMake.setUrlAccessPolicy(() => false)

export function reportPdfDefinition(report: Report): TDocumentDefinitions {
  const { subject, verdict, attribution: cause, narrative } = report
  const sample = report.provenance === 'sample'
  const variants = report.runs.some(run => run.variant === 'ablated') ? VARIANTS : VARIANTS.slice(0, 2)
  const evidenceNumber = new Map(report.evidence.map((entry, index) => [entry.id, index + 1]))
  const cite = (id: string): ContentText => {
    const number = evidenceNumber.get(id)
    return number === undefined ? { text: '' } : {
      text: ` [${number}]`, color: GREEN, decoration: 'underline', linkToDestination: `evidence-${number}`,
    }
  }
  const finished = variants.map(variant => {
    const completed = finishedRuns(report, variant).length
    const attempted = report.runs.filter(run => run.variant === variant).length
    return `${RUN_LABEL[variant]} ${completed}/${attempted}`
  })
  const tableHead = ['Behavior', ...variants.map(variant => RUN_LABEL[variant])]
  const behaviorRows: TableCell[][] = [
    tableHead.map(text => ({ text, bold: true, fontSize: 9, fillColor: PANEL })),
    ...report.behaviors.map(behavior => {
      const fresh = isNew(report, behavior.id)
      const observation: Content = {
        stack: [
          { text: [{ text: fresh ? `${behavior.label} (new)` : behavior.label, bold: true, color: fresh ? RED : INK }, cite(behavior.evidenceId)] },
          { text: behavior.detail, color: MUTED, fontSize: 9, margin: [0, 3, 0, 0] },
        ],
      }
      const counts: ContentText[] = variants.map(variant => {
        const { seen, total } = tally(report, behavior.id, variant)
        return { text: total ? `${seen} / ${total}` : '—', alignment: 'center' }
      })
      return [observation, ...counts]
    }),
  ]
  const content: Content[] = [
    { text: verdict.status, bold: true, color: VERDICT_COLOR[verdict.status], fontSize: 12, characterSpacing: 0.8 },
    { text: verdict.headline, style: 'title' },
    { text: [{ text: subject.name, bold: true }, `  (${subject.ecosystem})`], fontSize: 13 },
    { text: `${subject.baseline} to ${subject.candidate}  ·  ${utc(report.generatedAt)}`, style: 'secondary', margin: [0, 5, 0, 12] },
  ]
  if (verdict.reasons.length) content.push({ ul: [...verdict.reasons], margin: [0, 0, 0, 4] })
  if (report.remediation.length) {
    content.push(heading('What to do'), ...report.remediation.map<Content>(item => ({
      stack: [{ text: item.action, bold: true }, { text: item.why, style: 'secondary' }],
      margin: [0, 0, 0, 6],
    })))
  }
  content.push(
    heading('What changed'),
    { text: `Finished runs  ·  ${finished.join('    ·    ')}`, style: 'secondary', margin: [0, 0, 0, 8] },
    report.behaviors.length ? {
      layout: 'lightHorizontalLines',
      table: { headerRows: 1, widths: ['*', ...variants.map(() => 56)], body: behaviorRows },
    } : { text: 'No behaviors were recorded.' },
  )
  content.push(
    heading(CAUSE_TITLE[cause.status]),
    { text: [cause.summary, ...(cause.evidenceId ? [cite(cause.evidenceId)] : [])] },
  )
  if (cause.file || cause.patch.length) {
    const range = cause.startLine !== undefined && cause.endLine !== undefined
      ? `  ·  Lines ${cause.startLine}–${cause.endLine}`
      : ''
    content.push({ text: `${cause.file ?? 'Changed lines'}${range}`, bold: true, margin: [0, 8, 0, 5] })
  }
  if (cause.patch.length) {
    content.push({
      layout: 'noBorders',
      table: {
        widths: [29, '*'],
        body: cause.patch.map(line => [
          { text: String(line.line), alignment: 'right', color: MUTED, fillColor: PATCH_BACKGROUND[line.type] },
          {
            text: `${PATCH_MARK[line.type]} ${line.text.replaceAll('\t', '    ')}`, wordBreak: 'break-all',
            font: /^[\x00-\x7F]*$/.test(line.text) ? 'Courier' : 'Roboto',
            preserveLeadingSpaces: true, fillColor: PATCH_BACKGROUND[line.type], color: line.type === 'add' ? RED : INK,
          },
        ]),
      },
      font: 'Courier',
      fontSize: 8.5,
    })
  }
  if (report.timeline.length) {
    content.push(heading('History'))
    for (const event of report.timeline) {
      content.push({
        stack: [
          { text: utc(event.at), style: 'secondary' },
          { text: [{ text: event.title, bold: true }, cite(event.evidenceId)] },
          { text: event.detail },
          ...(event.firstSuspicious ? [{ text: 'Earliest tested version with the new behavior', color: RED, fontSize: 9 }] : []),
        ],
        margin: [0, 0, 0, 8],
      })
    }
  }
  if (report.contributorSignals.length) {
    content.push(heading('Contributor activity'), { text: 'Project context', style: 'secondary', margin: [0, 0, 0, 6] })
    for (const signal of report.contributorSignals) {
      content.push({
        stack: [
          { text: [{ text: signal.title, bold: true }, cite(signal.evidenceId)] },
          { text: `Observed  ${signal.observed}` },
          { text: `Previously  ${signal.usual}`, style: 'secondary' },
        ],
        margin: [0, 0, 0, 6],
      })
    }
  }
  if (narrative) {
    content.push(
      heading('Possible explanation'),
      { text: `AI-generated hypothesis  ·  ${narrative.model}`, style: 'secondary', margin: [0, 0, 0, 4] },
      { text: [narrative.text, ...narrative.evidenceIds.map(cite)] },
    )
  }
  if (report.limits.length) content.push(heading('Limits'), { ul: [...report.limits] })
  const evidenceSections = [
    { title: 'Public release evidence', entries: report.evidence.filter(item => item.id.startsWith('osint-')) },
    { title: 'Evidence', entries: report.evidence.filter(item => !item.id.startsWith('osint-')) },
  ]
  for (const section of evidenceSections) {
    if (!section.entries.length) continue
    content.push(heading(section.title))
    for (const item of section.entries) {
      const url = safeUrl(item.url)
      const number = evidenceNumber.get(item.id)
      content.push({
        stack: [
          { text: `[${number}] ${item.title}`, id: `evidence-${number}`, bold: true },
          { text: item.detail },
          { text: item.source, link: url, decoration: url ? 'underline' : undefined, style: 'secondary', wordBreak: 'break-all' },
        ],
        margin: [0, 0, 0, 8],
      })
    }
  }

  return {
    info: { title: `${subject.name} ${subject.candidate} · Aegis investigation`, author: 'Aegis', subject: verdict.headline },
    pageSize: 'LETTER',
    pageMargins: [MARGIN, 62, MARGIN, 42],
    header: {
      margin: [MARGIN, 25, MARGIN, 0],
      columns: [
        { text: sample ? 'Sample investigation report' : 'Recorded investigation report', color: MUTED, fontSize: 10, width: '*' },
        { svg: wordmarkSvg(GREEN), width: 90, alignment: 'right' },
      ],
    },
    footer: (page, total) => ({
      text: `Page ${page} of ${total}`, alignment: 'right', style: 'secondary', margin: [MARGIN, 12, MARGIN, 0],
    }),
    defaultStyle: { color: INK, fontSize: 10, lineHeight: 1.14 },
    styles: {
      title: { fontSize: 24, bold: true, color: GREEN, margin: [0, 6, 0, 10] },
      section: { fontSize: 15, bold: true, color: GREEN, margin: [0, 15, 0, 6] },
      secondary: { fontSize: 9, color: MUTED },
    },
    pageBreakBefore: (node, queries) => node.headlineLevel === 1 && queries.getFollowingNodesOnPage().length === 0,
    content,
  }
}

export function createReportPdf(report: Report) {
  return pdfMake.createPdf(reportPdfDefinition(report)).getBlob()
}
