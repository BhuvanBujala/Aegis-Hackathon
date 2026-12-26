import { expect, test } from 'vitest'
import { SAMPLES } from '../backend/samples'
import { beats, delays, stay } from './story'

const all = SAMPLES.filter((s) => s.report).map((s) => s.report!)

test('every part of the graph appears exactly once', () => {
  for (const r of all) {
    const story = beats(r), ids = story.flatMap((b) => b.nodes)
    expect(ids.toSorted()).toEqual(r.graph.nodes.map((n) => n.id).toSorted())
    expect([...delays(r, story).keys()].toSorted()).toEqual(ids.toSorted())
  }
})

test('nothing is looked at before it has appeared', () => {
  for (const r of all) { const seen = new Set<string>(); for (const b of beats(r)) { b.nodes.forEach((id) => seen.add(id)); for (const id of b.focus) expect(seen.has(id), `${r.subject.name}: ${b.title}`).toBe(true) } }
})

test('the sample is told in order, and new behavior says how often it was seen', () => {
  const story = beats(all[0])
  expect(story.map((b) => b.title)).toEqual(['maintainer-a commits a rounding fix', '1.4.2 is released', 'contributor-b commits "Add install metrics"', '1.4.3 is released', 'Aegis runs 1.4.2', 'Aegis runs 1.4.3', 'Reads ~/.aws/credentials', 'Connects to an outside server', all[0].verdict.headline])
  expect(story[6].detail).toBe('In 10 of 10 runs of 1.4.3, and never in 1.4.2.')
  expect(story[7].detail).toBe('In 9 of 10 runs of 1.4.3, and never in 1.4.2.')
  for (const b of story) expect(stay(b)).toBeGreaterThan(1500)
})
