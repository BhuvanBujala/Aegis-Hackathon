/** Everything `npm install express` puts on a computer: the name, the version, and which one in this list asked for it. Read from the npm registry on December 24, 2026, nearest first. */
export const DATE = 'December 24, 2026'
export const PACKAGES: [name: string, version: string, by: number][] = [
  ['express', '5.3.0', -1], ['accepts', '2.0.0', 0], ['body-parser', '2.4.0', 0], ['content-disposition', '2.0.1', 0], ['content-type', '2.1.0', 0],
  ['cookie', '0.7.2', 0], ['cookie-signature', '1.2.2', 0], ['debug', '4.4.3', 0], ['depd', '2.0.0', 0], ['encodeurl', '2.0.3', 0],
  ['escape-html', '1.0.3', 0], ['etag', '1.8.1', 0], ['finalhandler', '2.1.1', 0], ['fresh', '2.0.0', 0], ['http-errors', '2.0.1', 0],
  ['merge-descriptors', '2.0.0', 0], ['mime-types', '3.0.2', 0], ['on-finished', '2.4.2', 0], ['once', '1.4.0', 0], ['parseurl', '1.3.3', 0],
  ['proxy-addr', '2.0.8', 0], ['qs', '6.17.2', 0], ['range-parser', '1.3.0', 0], ['router', '2.3.0', 0], ['send', '1.2.1', 0],
  ['serve-static', '2.2.1', 0], ['statuses', '2.0.2', 0], ['type-is', '2.1.0', 0], ['vary', '1.1.2', 0], ['negotiator', '1.1.0', 1],
  ['bytes', '3.1.2', 2], ['iconv-lite', '0.7.3', 2], ['raw-body', '3.0.2', 2], ['ms', '2.1.3', 7], ['inherits', '2.0.4', 14],
  ['setprototypeof', '1.2.0', 14], ['toidentifier', '1.0.1', 14], ['mime-db', '1.54.0', 16], ['ee-first', '1.1.1', 17], ['wrappy', '1.0.2', 18],
  ['forwarded', '0.2.0', 20], ['ipaddr.js', '1.9.1', 20], ['es-define-property', '1.0.1', 21], ['side-channel', '1.1.1', 21],
  ['is-promise', '4.0.0', 23], ['path-to-regexp', '8.4.2', 23], ['media-typer', '1.1.1', 27], ['safer-buffer', '2.1.2', 31], ['unpipe', '1.0.0', 32],
  ['es-errors', '1.3.0', 43], ['object-inspect', '1.14.0', 43], ['side-channel-list', '1.0.1', 43], ['side-channel-map', '1.0.1', 43],
  ['side-channel-weakmap', '1.0.2', 43], ['call-bound', '1.0.4', 52], ['get-intrinsic', '1.3.0', 52], ['call-bind-apply-helpers', '1.0.2', 54],
  ['es-object-atoms', '1.1.2', 55], ['function-bind', '1.1.2', 55], ['get-proto', '1.0.1', 55], ['gopd', '1.2.0', 55], ['has-symbols', '1.1.0', 55],
  ['hasown', '2.0.4', 55], ['math-intrinsics', '1.1.0', 55], ['dunder-proto', '1.0.1', 59],
]
/** The way from a package back to the one that was asked for. */
export function chain(n: number) { const way = [n]; while (PACKAGES[way.at(-1)!][2] >= 0) way.push(PACKAGES[way.at(-1)!][2]); return way }
export function why(n: number) {
  const [last, ...way] = chain(n).map((i) => PACKAGES[i][0])
  if (!way.length) return `${last} is the one you asked for.`
  return `${last} is here because ${way.map((name, i) => (i ? `${name} needs ${way[i - 1]}` : `${name} needs it`)).join(', and ')}.`
}
