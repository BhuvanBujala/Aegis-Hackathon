// @vitest-environment node
import { expect, test } from 'vitest'
import colorkit from './backend/samples/colorkit.json'
import { parseReport } from './report'
import { createReportPdf, reportPdfDefinition } from './reportPdf'

test('exports a branded PDF with provenance, run counts and evidence references', async () => {
  const report = parseReport(structuredClone(colorkit))
  report.evidence[0].url = 'javascript:alert(1)'
  report.evidence.push({
    id: 'osint-artifact', title: 'Registry artifact', detail: 'Attestation verified.',
    source: 'metadata/osint-artifact.json', url: 'https://pypi.org/project/example/',
  })
  const original = structuredClone(report)

  const definition = reportPdfDefinition(report)
  const header = JSON.stringify(definition.header)
  expect(header).toContain('Sample investigation report')
  expect(header).toContain('viewBox=\\"186 664 1133 207\\"')
  const content = JSON.stringify(definition.content)
  expect(content).toContain('9 / 10')
  expect(content).toContain('"linkToDestination":"evidence-1"')
  expect(content).toContain('Public release evidence')
  expect(content).toContain('"link":"https://pypi.org/project/example/"')
  expect(content).not.toContain('javascript:')

  const pdf = await createReportPdf(report)
  expect(pdf.type).toBe('application/pdf')
  expect(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString()).toBe('%PDF-')
  expect(report).toEqual(original)
})
