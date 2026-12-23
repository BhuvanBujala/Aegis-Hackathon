// A cardboard box that turns, opens and shows what is inside. Drawn live, so there is no video to load.
import * as THREE from 'three'
import { ease } from '../motion'

export interface Item { name: string; detail: string; hot: boolean }
export interface Label { name: string; from: string; to: string; note: string; command: string }
export interface View { q: number; seconds: number; width: number; height: number; tilt: { x: number; y: number }; side?: 1 | -1 }

const W = 2.5, H = 1.55, D = 1.75, T = 0.045
const TEXT = '"Special Gothic Variable", Arial, sans-serif', HEAD = '"Anybody Variable", Arial, sans-serif'
/** Sets the wide headline face where the browser can, and the plain one everywhere. */
const set = (c: CanvasRenderingContext2D, weight: number, size: number, face = TEXT) => {
  c.fontStretch = face === HEAD ? 'expanded' : 'normal'
  c.font = `${weight} ${size}px ${face}`
}
const mix = THREE.MathUtils.lerp

function picture(width: number, height: number, paint: (c: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  paint(canvas.getContext('2d')!)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  return texture
}
/** Pale card stock: fibres, flecks, and the faint ridges of the corrugation underneath. */
const card = () => picture(512, 512, (c) => {
  c.fillStyle = '#b9bfc8'
  c.fillRect(0, 0, 512, 512)
  let seed = 7
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let x = 0; x < 512; x += 8) { c.fillStyle = `rgb(40 48 60 / ${0.03 + random() * 0.04})`; c.fillRect(x, 0, 3, 512) }
  for (let n = 0; n < 5200; n++) {
    c.fillStyle = random() > 0.5 ? 'rgb(255 255 255 / 0.14)' : 'rgb(40 48 60 / 0.09)'
    c.fillRect(random() * 512, random() * 512, 1 + random() * 9, 1)
  }
})
const shipping = (l: Label) => picture(1024, 720, (c) => {
  c.fillStyle = '#f4f5f7'; c.fillRect(0, 0, 1024, 720)
  c.fillStyle = '#7a1f20'; c.fillRect(0, 0, 1024, 112)
  c.fillStyle = '#fff'; set(c, 600, 46); c.fillText('Package update', 52, 73)
  c.fillStyle = '#12151c'
  set(c, 750, 118, HEAD); c.fillText(l.name, 46, 252, 930)
  set(c, 600, 74); c.fillText(`${l.from} to ${l.to}`, 52, 352)
  set(c, 450, 52); c.fillText(`“${l.note}”`, 52, 442)
  c.fillRect(52, 488, 920, 5)
  c.font = '500 40px ui-monospace, Menlo, monospace'; c.fillText(l.command, 52, 556, 920)
  for (let x = 52, n = 0; x < 962; n++) { const w = 4 + ((n * 37) % 5) * 3; c.fillRect(x, 592, w, 88); x += w + 5 + ((n * 23) % 4) * 3 }
})
/** What it did, as slips of paper. New behavior is the pale slip, so it is the first thing you read. */
const note = (item: Item, alarm: boolean) => picture(860, item.hot ? 400 : 250, (c) => {
  const { width, height } = c.canvas
  c.fillStyle = item.hot ? '#f4f5f7' : alarm ? '#12151c' : '#323d4d'
  c.fillRect(0, 0, width, height)
  if (item.hot) {
    c.fillStyle = '#a32425'; c.fillRect(0, 0, 22, height)
    set(c, 600, 44); c.fillText('New in this version', 66, 84)
    c.fillStyle = '#12151c'; set(c, 700, 80); c.fillText(item.name, 64, 206, 750)
    c.font = '500 42px ui-monospace, Menlo, monospace'; c.fillText(item.detail, 66, 320, 750)
  } else {
    c.fillStyle = '#fff'; set(c, 600, 64); c.fillText(item.name, 50, 112, 764)
    c.fillStyle = '#c3ccd9'; set(c, 450, 46); c.fillText(item.detail, 51, 190, 760)
  }
})

/** Where each finding floats once the box is open: x, y, z. All of them clear the open flaps. */
const COOL = [[-0.84, 2.42, 1.7], [0.84, 2.42, 1.7], [-0.84, 1.86, 1.75], [0.84, 1.86, 1.75]], WARM = [[-0.86, 1.1, 1.9], [0.86, 1.1, 1.9]]

export function makeBox(canvas: HTMLCanvasElement, label: Label, items: Item[]) {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' })
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.15
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(30, 1, 1, 40)
  camera.position.z = 10

  scene.add(new THREE.HemisphereLight('#c9d8ee', '#1a2230', 1.5))
  const key = new THREE.DirectionalLight('#fff6ee', 3)
  key.castShadow = true
  key.shadow.mapSize.set(1024, 1024)
  key.shadow.radius = 5
  key.shadow.bias = -0.002
  Object.assign(key.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4 })
  const rim = new THREE.DirectionalLight('#9db4d8', 1.6)
  scene.add(key, key.target, rim, rim.target)

  const root = new THREE.Group(), box = new THREE.Group()
  scene.add(root)
  root.add(box)
  const skin = card()
  const outside = new THREE.MeshStandardMaterial({ map: skin, bumpMap: skin, bumpScale: 0.6, roughness: 0.86 })
  const tape = new THREE.MeshStandardMaterial({ color: '#a3201f', roughness: 0.42 })
  const slab = (w: number, h: number, d: number, x: number, y: number, z: number, material: THREE.Material, parent: THREE.Object3D = box) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material)
    mesh.position.set(x, y, z)
    mesh.castShadow = mesh.receiveShadow = true
    parent.add(mesh)
    return mesh
  }
  slab(W, T, D, 0, -H / 2, 0, outside)
  for (const s of [-1, 1]) {
    slab(W, H, T, 0, 0, s * D / 2, outside)
    slab(T, H, D, s * W / 2, 0, 0, outside)
    slab(0.012, 0.42, 0.3, s * (W / 2 + T / 2 + 0.004), H / 2 - 0.2, 0, tape)
  }
  // Each flap hangs on a hinge at the top edge, so opening it is one rotation
  const flap = (w: number, d: number, place: (hinge: THREE.Group) => void) => {
    const hinge = new THREE.Group()
    place(hinge)
    box.add(hinge)
    slab(w, T, d, 0, 0, d / 2, outside, hinge)
    return hinge
  }
  const inner = [-1, 1].map((s) => flap(D - 0.06, W * 0.34, (h) => { h.position.set(s * W / 2, H / 2, 0); h.rotation.y = -s * Math.PI / 2 }))
  const outer = [-1, 1].map((s) => {
    const hinge = flap(W, D / 2 - 0.004, (h) => { h.position.set(0, H / 2 + T, s * D / 2); if (s > 0) h.rotation.y = Math.PI })
    slab(W + 0.05, 0.012, 0.15, 0, T / 2 + 0.006, D / 2 - 0.075, tape, hinge)
    return hinge
  })
  const paper = new THREE.Mesh(new THREE.PlaneGeometry(1.72, 1.21), new THREE.MeshStandardMaterial({ map: shipping(label), roughness: 0.6, transparent: true }))
  paper.position.set(-0.12, -0.02, D / 2 + T / 2 + 0.006)
  box.add(paper)

  const inside = new THREE.PointLight('#ff3b36', 0, 7, 1.6)
  box.add(inside)
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), new THREE.ShadowMaterial({ opacity: 0.42 }))
  floor.rotation.x = -Math.PI / 2
  floor.receiveShadow = true
  root.add(floor)

  const alarm = items.some((i) => i.hot), alone = items.filter((i) => i.hot).length === 1
  if (!alarm) inside.color.set('#a9c4ee')
  let cool = 0, warm = 0
  const notes = items.map((item) => {
    const w = item.hot ? 1.66 : 1.6, map = note(item, alarm), { width, height } = map.image as HTMLCanvasElement
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, (w * height) / width), new THREE.MeshBasicMaterial({ map, transparent: true, toneMapped: false }))
    root.add(mesh)
    return { mesh, to: item.hot ? (alone ? [0, 1.1, 1.9] : WARM[warm++]) : COOL[cool++] }
  })

  let started: number | undefined
  const draw = ({ q, seconds, width, height, tilt, side = 1 }: View) => {
    started ??= seconds
    const wide = width > 860, aspect = width / height, tall = 2 * 10 * Math.tan(Math.PI / 12)
    renderer.setSize(width, height, false)
    camera.aspect = aspect
    camera.updateProjectionMatrix()

    const read = ease(0.15, 0.85, q) * (1 - ease(1.15, 1.7, q)), open = ease(1.25, 1.95, q) * (1 - ease(3.1, 3.6, q))
    const rise = ease(2.15, 2.6, q) * (1 - ease(3.05, 3.45, q)), end = ease(3.1, 3.8, q)
    const land = Math.min(1, (seconds - started) / 0.9), drop = (1 - land) ** 3

    // On the opening screen it sits low and large, under the headline
    const rest = wide ? 1 - ease(0.1, 0.85, q) : 0
    const size = (wide ? 1.12 + 0.12 * rest : Math.min(0.8, aspect * 1.35)) * (1 + 0.3 * read - 0.16 * rise - 0.3 * end)
    root.scale.setScalar(size)
    root.position.set(side * tall * aspect * (wide ? 0.232 - 0.135 * end : 0), (wide ? -0.15 - 0.98 * rest : -1.15 - (aspect < 0.6 ? 0.16 : -0.14) * (1 - read) * (1 - open)) - (wide ? 1.35 : 0.72) * rise - (wide ? 1.35 : 0) * end + drop * 4, 0)
    box.rotation.x = 0.36 - 0.26 * read + 0.2 * open - 0.12 * rise - tilt.y * 0.14
    box.rotation.y = -0.62 + 0.56 * read + 0.34 * open + end * 0.25 + tilt.x * 0.3 + Math.sin(seconds * 0.6) * 0.025
    box.rotation.z = drop * 0.3
    box.position.y = Math.sin(seconds * 0.9) * 0.025
    floor.position.y = -H / 2 - 0.36

    outer.forEach((h) => { h.rotation.x = -open * 2.25 })
    inner.forEach((h) => { h.rotation.x = -ease(0.3, 1, open) * 2.05 })
    inside.intensity = open * 26

    notes.forEach(({ mesh, to }, n) => {
      const t = ease(n * 0.07, 0.6 + n * 0.07, rise)
      mesh.visible = t > 0.01
      mesh.position.set(to[0] * t * t, mix(-0.2, to[1], t) + Math.sin(seconds * 0.8 + n * 1.7) * 0.018, mix(0, to[2], t * t))
      mesh.scale.setScalar(mix(0.35, 1, t))
      mesh.rotation.set(-tilt.y * 0.12, tilt.x * 0.22, 0)
    })
    const at = root.position
    key.position.set(at.x - 3.4, at.y + 5.2, 5); key.target.position.copy(at)
    rim.position.set(at.x + 5, at.y + 1.2, -2.5); rim.target.position.copy(at)
    renderer.render(scene, camera)
  }
  const stop = () => {
    scene.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose() })
    renderer.dispose()
  }
  return { draw, stop, detail: (ratio: number) => renderer.setPixelRatio(ratio) }
}
