// Small checks for data that comes from outside the site.

export class ReportError extends Error {}
export type Obj = Record<string, unknown>

export const fail = (path: string, expected: string): never => {
  throw new ReportError(`${path} should be ${expected}.`)
}
export const obj = (v: unknown, path: string): Obj =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : fail(path, 'an object')
export const list = (v: unknown, path: string): unknown[] => (Array.isArray(v) ? v : fail(path, 'a list'))
export const strings = (o: Obj, keys: string[], path: string) => {
  for (const k of keys) if (typeof o[k] !== 'string') fail(`${path}.${k}`, 'text')
}
export const oneOf = (v: unknown, options: readonly string[], path: string) => {
  if (!options.includes(v as string)) fail(path, `one of ${options.join(', ')}`)
}
export const stringList = (v: unknown, path: string) =>
  list(v, path).forEach((s, i) => typeof s === 'string' || fail(`${path}[${i}]`, 'text'))
export const count = (v: unknown, path: string) => {
  if (!Number.isInteger(v) || (v as number) < 0) fail(path, 'a whole number')
}
export const date = (v: unknown, path: string) => {
  if (typeof v !== 'string' || Number.isNaN(Date.parse(v))) fail(path, 'a date')
}
