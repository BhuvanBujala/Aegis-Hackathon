import { expect, test } from 'vitest'
import { adviceFor, summaryOf } from './advice'
import { SAMPLES } from './backend/samples'

const sample = (id: string) => SAMPLES.find((s) => s.id === id)!.report

test('a blocked update says how to go back and which keys to replace', () => {
  const a = adviceFor(sample('colorkit'))
  expect(a.command).toBe('pip install "colorkit-demo==1.4.2"')
  expect(a.exposed).toEqual(['AWS keys'])
  expect(a.installed.join(' ')).toMatch(/Go back to 1\.4\.2.*AWS keys.*network logs/)
})

test('it only raises an alarm when the verdict does', () => {
  for (const id of ['csvtools', 'netping', 'tablefmt']) expect(adviceFor(sample(id)).installed).toEqual([])
  expect(adviceFor(sample('tablefmt')).command).toBeUndefined()
})

test('a strange package name never ends up in a command to copy', () => {
  const report = structuredClone(sample('colorkit'))
  for (const name of ['x"; rm -rf ~; "', '$(whoami)', '-r evil.txt', 'a b']) {
    report.subject.name = name
    expect(adviceFor(report).command).toBeUndefined()
  }
})

test('the summary carries the counts, the cause and the limits, and never calls a package safe', () => {
  const text = summaryOf(sample('colorkit'))
  expect(text).toContain('(10 of 10 runs)')
  expect(text).toContain('(9 of 10 runs)')
  expect(text).toContain('setup.py lines 41 to 48')
  expect(text).toContain('Sample data')
  expect(text).toContain('Not covered:')
  expect(summaryOf(sample('tablefmt'))).toContain('does not mean it is safe')
})
