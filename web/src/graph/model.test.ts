import { expect, test } from 'vitest'
import { wrap } from './model'

test('a short name stays on one line', () => {
  expect(wrap('colorkit')).toEqual(['colorkit'])
})
test('a long name breaks between words, about evenly', () => {
  expect(wrap('Reads its own package files')).toEqual(['Reads its own', 'package files'])
})
test('a long path breaks after a slash, and nothing is lost', () => {
  const lines = wrap('/usr/lib/python3/site-packages/colorkit')
  expect(lines).toHaveLength(2)
  expect(lines.join('')).toBe('/usr/lib/python3/site-packages/colorkit')
})
test('only a name too long for two lines is cut, and it says so', () => {
  const lines = wrap('a'.repeat(90))
  expect(lines).toHaveLength(2)
  expect(lines[1].endsWith('…')).toBe(true)
  expect(Math.max(...lines.map((l) => l.length))).toBeLessThanOrEqual(24)
})
