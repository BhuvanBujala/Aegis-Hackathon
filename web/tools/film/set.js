// The two cases, the key and the room. Everything is a plain shape with a small machined edge.
import * as T from 'three'
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

/** Width, depth, corner and height of a case, how high its floor is, and how far it stands off the table. */
export const W = 1.9, D = 1.25, R = .19, H = 1.02, FLOOR = .36, BASE = .045
const metal = (name) => Object.assign(new T.MeshPhysicalMaterial(), { name })
const [aluminium, inside, red, steel, white, wall, table] = ['aluminium', 'inside', 'red', 'steel', 'white', 'wall', 'table'].map(metal)

/** How finely round things are cut. Blender gets the fine ones, the page gets the coarse ones. */
export const cut = { corner: 40, curve: 40, bevel: 4, tube: 20, turn: 120 }
/** a rounded rectangle ring, counter-clockwise from above */
const ring = (w, d, r, n = cut.corner) => { const p = []; r = Math.max(r, .002); for (const [cx, cz, a] of [[w / 2 - r, d / 2 - r, 0], [-w / 2 + r, d / 2 - r, 1], [-w / 2 + r, -d / 2 + r, 2], [w / 2 - r, -d / 2 + r, 3]]) for (let i = 0; i <= n; i++) { const t = (a + i / n) * Math.PI / 2; p.push([cx + Math.cos(t) * r, cz + Math.sin(t) * r]) } return p }
/** sweep a list of [outward offset, height] around a rounded rectangle */
const loft = (prof, w = W, d = D, r = R, cap = false, crease = .5) => {
  const pos = [], idx = [], n = ring(w, d, r).length
  for (const [o, y] of prof) for (const [x, z] of ring(w + 2 * o, d + 2 * o, r + o)) pos.push(x, y, z)
  for (let i = 0; i < prof.length - 1; i++) for (let j = 0; j < n; j++) { const a = i * n + j, b = i * n + (j + 1) % n, c = a + n, e = b + n; idx.push(a, c, b, b, c, e) }
  if (cap) { const c = pos.length / 3; pos.push(0, prof.at(-1)[1], 0); const s = (prof.length - 1) * n; for (let j = 0; j < n; j++) idx.push(s + j, c, s + (j + 1) % n) }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx)
  const q = toCreasedNormals(g, crease); q.setAttribute('uv', new T.Float32BufferAttribute(new Float32Array(q.attributes.position.count * 2), 2)); return q }
const place = (g, x, y, z, rx = 0, ry = 0, rz = 0) => { g = g.index ? g.toNonIndexed() : g.clone(); g.applyMatrix4(new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz)), new T.Vector3(1, 1, 1))); return g }
const mesh = (g, m) => new T.Mesh(g, m)
/** a small rounded edge, from flat to upright */
const edge = (r, x, y, up, n = 5) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n * Math.PI / 2; return up ? [x - r + Math.cos(t) * r, y - r + Math.sin(t) * r] : [x - r + Math.sin(t) * r, y + r - Math.cos(t) * r] })

export function makeBox(version, hidden) {
  const box = new T.Group(), y0 = BASE
  box.add(mesh(loft([[-.05, 0], [-.05, y0 + .01]]), table))                                                              // it stands on a small dark foot, so there is a line of shadow under it
  box.add(mesh(place(loft([[-.3, 0], ...edge(.014, 0, 0, false), ...edge(.009, 0, H, true), [-.05, H]], W, D, R, false, .7), 0, y0, 0), aluminium))
  box.add(mesh(place(loft([[-.05, H], [-.056, H - .006], [-.056, FLOOR]]), 0, y0, 0), inside))
  const tray = new T.Group(); box.add(tray)
  if (hidden) tray.add(mesh(place(loft([[-.056, FLOOR], [-.056, .075], ...edge(.03, -.026, .045, false).reverse().map(([x, y]) => [x - .03, y])], W, D, R, true), 0, y0, 0), red))
  else box.add(mesh(place(loft([[-.056, FLOOR], [-.0561, FLOOR]], W, D, R, true), 0, y0, 0), inside))
  const plate = new T.PlaneGeometry(W - 2 * R, (W - 2 * R) * 1030 / 2048); box.add(mesh(place(plate, 0, y0 + .5, D / 2 + .0008), metal(`front-${version}`)))
  // the lid is one flat slab, turning on the back edge
  const lid = new T.Group(); lid.position.set(0, y0 + H + .009, -D / 2 - .006); const parts = new T.Group(); parts.position.set(0, 0, D / 2 + .006); lid.add(parts)
  parts.add(mesh(loft([...edge(.009, 0, 0, false), ...edge(.014, 0, .13, true)], W, D, R, true, .7), aluminium))
  parts.add(mesh(loft([[0 - .009, 0], [-.06, 0], [-.062, -.02], [-.068, -.026]], W, D, R, true, .7), inside))
  box.add(lid); box.userData = { lid, tray, floor: null, key: null }

  if (hidden) {
    const floor = new T.Group(), t = .03, fw = W - .122, fd = D - .122, r = R - .056
    floor.add(mesh(loft([...edge(.005, 0, 0, false, 3), ...edge(.005, 0, t, true, 3)], fw, fd, r, true, .7), inside))
    floor.add(mesh(place(loft([[-.005, 0], [-.3, 0]], fw, fd, r, true), 0, 0, 0, Math.PI), inside))
    floor.add(mesh(place(new T.PlaneGeometry(fw - .1, (fw - .1) * 940 / 1536), 0, -.0015, 0, Math.PI / 2), metal('code')))
    floor.position.y = y0 + FLOOR; box.add(floor); box.userData.floor = floor
    // a plain steel key on a ring with a white label
    const key = new T.Group(), s = new T.Shape(), hw = .2
    s.moveTo(-.68 + .09, -hw); s.lineTo(-.3 - .06, -hw); s.quadraticCurveTo(-.3, -hw, -.3, -hw + .06); s.lineTo(-.3, -.075); s.lineTo(.47, -.075); s.lineTo(.56, .012)
    for (const [x, y] of [[.5, .075], [.42, .075], [.375, .03], [.33, .075], [.25, .075], [.2, .018], [.15, .075], [.06, .075], [.02, .04], [-.02, .075]]) s.lineTo(x, y)
    s.lineTo(-.3, .075); s.lineTo(-.3, hw - .06); s.quadraticCurveTo(-.3, hw, -.36, hw); s.lineTo(-.59, hw); s.quadraticCurveTo(-.68, hw, -.68, hw - .09); s.lineTo(-.68, -hw + .09); s.quadraticCurveTo(-.68, -hw, -.59, -hw)
    const hole = new T.Path(); hole.absarc(-.58, 0, .055, 0, Math.PI * 2, true); s.holes.push(hole)
    key.add(mesh(place(new T.ExtrudeGeometry(s, { depth: .034, bevelEnabled: true, bevelSize: .007, bevelThickness: .007, bevelSegments: cut.bevel, curveSegments: cut.curve }), 0, .035, 0, Math.PI / 2), steel))
    const tag = new T.Group(), q = new T.Shape(), tw = .68, th = .25, c = .035; q.moveTo(c, -th / 2); q.lineTo(tw - c, -th / 2); q.quadraticCurveTo(tw, -th / 2, tw, -th / 2 + c); q.lineTo(tw, th / 2 - c); q.quadraticCurveTo(tw, th / 2, tw - c, th / 2); q.lineTo(c, th / 2); q.quadraticCurveTo(0, th / 2, 0, th / 2 - c); q.lineTo(0, -th / 2 + c); q.quadraticCurveTo(0, -th / 2, c, -th / 2)
    const eye = new T.Path(); eye.absarc(.062, 0, .026, 0, Math.PI * 2, true); q.holes.push(eye)
    tag.add(mesh(place(new T.ExtrudeGeometry(q, { depth: .014, bevelEnabled: true, bevelSize: .003, bevelThickness: .003, bevelSegments: 3, curveSegments: 24 }), 0, .014, 0, Math.PI / 2), white))
    tag.add(mesh(place(new T.PlaneGeometry(.5, .2), .155 + .25, .0178, 0, -Math.PI / 2), metal('tag')))
    tag.position.set(-.625, -.012, .292); tag.rotation.set(0, -.3, 0); key.add(tag); key.userData.tag = tag
    key.add(mesh(place(new T.TorusGeometry(.152, .0085, cut.tube, cut.turn), -.572, .03, .15, Math.PI / 2 - .12, 0, .02), steel))
    key.position.set(.02, y0 + .085, 0); key.rotation.y = .3; box.add(key); box.userData.key = key }
  return box }

/** One wall and one table, both without an end in sight. */
export function makeRoom() { const room = new T.Group(); room.add(mesh(place(new T.PlaneGeometry(40, 20), 0, 8, -2.7), wall)); room.add(mesh(place(new T.PlaneGeometry(40, 22), 0, 0, 8.3, -Math.PI / 2), table)); return room }
