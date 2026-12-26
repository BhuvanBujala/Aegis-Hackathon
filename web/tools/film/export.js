// Hands the boxes, key and room to Blender: raw triangles in a binary file, plus the words etched into the metal.
import * as T from 'three'
import { cut, makeBox, makeRoom } from './set.js'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { at, LAST } from '../../src/film/moves.ts'
import CODE from './code.json'
await document.fonts.load('500 40px Label'); await document.fonts.load('600 40px Label')
const A = makeBox('1.4.2', false), B = makeBox('1.4.3', true), room = makeRoom()
A.name = 'A'; B.name = 'B'; room.name = 'room'; A.userData.lid.name = 'lidA'; B.userData.lid.name = 'lidB'; B.userData.floor.name = 'floor'; B.userData.tray.name = 'tray'; B.userData.key.name = 'key'; B.userData.key.userData.tag.name = 'tag'
A.position.set(0, 0, -.35); A.rotation.y = .17; B.position.set(2.25, 0, 0); B.rotation.y = -.13
const nodes = [], bufs = []; let off = 0
const add = (a) => { const b = new Uint8Array(a.buffer, a.byteOffset, a.byteLength), o = off; bufs.push(b); off += b.length; return [o, a.length] }
const walk = (o, parent) => { o.updateMatrix(); const name = o.name || `n${nodes.length}`, me = { name, parent, m: o.matrix.toArray() }; nodes.push(me)
  if (o.isMesh) { let g = o.geometry; if (g.index) g = g.toNonIndexed(); me.mat = o.material.name || 'none'; me.p = add(new Float32Array(g.attributes.position.array)); me.n = add(new Float32Array(g.attributes.normal.array)); me.u = add(new Float32Array(g.attributes.uv ? g.attributes.uv.array : g.attributes.position.count * 2)) }
  o.children.forEach((c) => walk(c, name)) }
;[A, B, room].forEach((o) => walk(o, null))
// ---- the same shapes, cut coarsely, for the page: whole numbers for each corner (x, y, z, which part it moves with), then the triangles
const SCALE = 25000, PARTS = ['room', 'A', 'lidA', 'B', 'lidB', 'tray', 'floor', 'key']
function shape() {
  Object.assign(cut, { corner: 10, curve: 10, bevel: 1, tube: 6, turn: 40 })
  const a = makeBox('', false), b = makeBox('', true), v = [], t = []; b.userData.key.rotation.set(0, 0, 0)
  const add = (group, part, skip = []) => { group.updateMatrixWorld(true); const home = group.matrixWorld.clone().invert(); const go = (o) => {
    if (skip.includes(o)) return
    if (o.isMesh && !/^(front|code|tag)/.test(o.material.name)) { const g = new T.BufferGeometry(); g.setAttribute('position', (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry).attributes.position.clone()); g.applyMatrix4(home.clone().multiply(o.matrixWorld)); const m = mergeVertices(g, 1e-4), base = v.length / 4, p = m.attributes.position; for (let i = 0; i < p.count; i++) v.push(Math.round(p.getX(i) * SCALE), Math.round(p.getY(i) * SCALE), Math.round(p.getZ(i) * SCALE), PARTS.indexOf(part)); for (let i = 0; i < m.index.count; i += 3) { const q = [0, 1, 2].map((k) => m.index.getX(i + k)); if (new Set(q).size === 3) t.push(...q.map((k) => k + base)) } }
    o.children.forEach(go) }; go(group) }
  const u = b.userData; add(a, 'A', [a.userData.lid]); add(a.userData.lid, 'lidA'); add(b, 'B', [u.lid, u.tray, u.floor, u.key]); add(u.lid, 'lidB'); add(u.tray, 'tray'); add(u.floor, 'floor'); add(u.key, 'key')
  if (Math.max(...v.map(Math.abs)) > 32767 || v.length / 4 > 65535) throw new Error('Too big for the page')
  const all = new Uint8Array(8 + v.length * 2 + t.length * 2); new Uint32Array(all.buffer, 0, 2).set([v.length / 4, t.length]); new Int16Array(all.buffer, 8, v.length).set(v); new Uint16Array(all.buffer, 8 + v.length * 2, t.length).set(t)
  let s = ''; for (const n of all) s += String.fromCharCode(n); return btoa(s)
}
const cv = (w, h, f) => { const c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d'), w, h); return c }
// ---- what is etched into the metal and printed on the label. Black is ink.
const blank = (g, W, H) => { g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.fillStyle = '#000'; g.textBaseline = 'alphabetic' }
const front = (name, below) => cv(4096, 2060, (g, W, H) => { blank(g, W, H); g.font = '500 470px Label'; g.letterSpacing = '-10px'; g.fillText(name, 120, H - 720); g.fillText(below, 120, H - 230) })
const code = cv(4096, 2507, (g, W, H) => { blank(g, W, H); g.font = '600 108px "SF Mono", Menlo'; CODE.forEach((l, i) => g.fillText(l, 210, 420 + i * 262)) })
const tag = cv(2000, 800, (g, w, h) => { blank(g, w, h); g.font = '600 350px Label'; g.letterSpacing = '-7px'; g.fillText('Your cloud', 40, 350); g.fillText('account', 40, 700) })
window.out = { shape, maps: { 'front-1.4.2': front('colorkit', '1.4.2'), 'front-1.4.3': front('colorkit', '1.4.3'), 'front-ctx': front('ctx', '2022'), 'front-ultralytics': front('ultralytics', '2024'), 'front-chalk': front('chalk', '2025'), code, tag }, json: () => JSON.stringify({ nodes, shots: Array.from({ length: LAST * 2 + 1 }, (_, i) => at(i / 2)) }), bytes: () => off, part: (i, n) => { const all = new Uint8Array(off); let o = 0; for (const b of bufs) { all.set(b, o); o += b.length } const c = all.subarray(i, i + n); let s = ''; for (let k = 0; k < c.length; k += 32768) s += String.fromCharCode(...c.subarray(k, k + 32768)); return btoa(s) } }
document.title = 'ready'
