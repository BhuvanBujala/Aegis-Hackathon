import { report } from './parts'

/** What each line of the suspect code does, in everyday words. */
const MEANS: Record<number, string> = {
  41: 'It hooks into the install, so it runs on its own.',
  42: 'A note that says it only counts installs.',
  43: 'Everything below happens while you install.',
  44: 'First it does the normal install, so nothing looks wrong.',
  45: 'It finds the file with your cloud keys.',
  46: 'It checks that you have one.',
  47: 'It reads your keys and tries to send them out.',
  48: 'A blank line.',
}
/** Where each line is etched on the plate: how far down, where it starts and where it ends, from 0 to 1. Measured on the picture of the code. */
const PLACE = [[0.1528, 0.117, 0.537], [0.2589, 0.181, 0.81], [0.3628, 0.179, 0.395], [0.4663, 0.244, 0.507], [0.5724, 0.244, 0.921], [0.6769, 0.244, 0.506], [0.7814, 0.309, 0.808], [0.8831, 0.05, 0.082]]
export const CODE = report.attribution.patch.filter((l) => l.type === 'add').map((l, n) => ({ line: l.line, text: l.text.trim(), means: MEANS[l.line], place: PLACE[n] }))

/** The plate's flat side, across and down, in the scene's own measure. */
const WIDE = 1.678, DEEP = 1.0269
/** Which line is at a point of the plate. Nothing beside the plate, or above and below the code. */
export function lineAt(p: number[] | null) {
  if (!p) return null
  const across = p[0] / WIDE + 0.5, down = 0.5 - p[1] / DEEP
  if (across < 0 || across > 1) return null
  const n = CODE.findIndex((l) => Math.abs(l.place[0] - down) < 0.0525)
  return n < 0 ? null : n
}
