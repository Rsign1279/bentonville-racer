import * as THREE from 'three'

export type Room = 'shop' | 'garage' | 'museum'
export type Point = { x: number; z: number }

export const spaces = {
  shop: { x: 6200, z: 6200, w: 14, d: 16, counter: { x: 0, z: -4 } },
  garage: { x: 6280, z: 6200, w: 20, d: 20, counter: { x: -4, z: -5 } },
  museum: { x: 6380, z: 6200, w: 24, d: 32, counter: { x: 0, z: -12 } },
} as const

const box = new THREE.BoxGeometry(1, 1, 1)
const standard = new THREE.MeshLambertMaterial({ emissive: 0x272526 })
const quad = new THREE.PlaneGeometry(1, 1)
const mats = new Map<number, THREE.MeshLambertMaterial>()
const mat = (color: number) => {
  let m = mats.get(color)
  if (!m) { m = new THREE.MeshLambertMaterial({ color, emissive: 0x232022 }); mats.set(color, m) }
  return m
}
type Part = [number, number, number, number, number, number, number]
function batch(parent: THREE.Group, parts: Part[]) {
  const m = new THREE.InstancedMesh(box, standard, parts.length)
  const transform = new THREE.Object3D(), color = new THREE.Color()
  for (let i = 0; i < parts.length; i++) {
    const [x, y, z, w, h, d, c] = parts[i]
    transform.position.set(x, y, z); transform.scale.set(w, h, d); transform.updateMatrix()
    m.setMatrixAt(i, transform.matrix); m.setColorAt(i, color.setHex(c))
  }
  m.receiveShadow = true
  parent.add(m)
}
function surface(parent: THREE.Group, color: number, x: number, y: number, z: number, w: number, h: number, theta = 0) {
  const p = new THREE.Mesh(quad, mat(color))
  p.position.set(x, y, z); p.scale.set(w, h, 1); p.rotation.y = theta
  parent.add(p)
}
function graphic(w: number, h: number, paint: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  const g = c.getContext('2d')!
  paint(g)
  const tx = new THREE.CanvasTexture(c)
  tx.colorSpace = THREE.SRGBColorSpace
  return new THREE.MeshBasicMaterial({ map: tx, toneMapped: false })
}
export function placard(overline: string, title: string, color: string, width: number, height: number) {
  const p = new THREE.Mesh(quad, graphic(768, 256, g => {
    g.fillStyle = '#182d32'; g.fillRect(0, 0, 768, 256)
    g.fillStyle = color; g.fillRect(0, 0, 14, 256)
    g.font = '600 35px monospace'; g.fillText(overline, 44, 80, 685)
    g.fillStyle = '#fff3d8'; g.font = 'bold 76px sans-serif'; g.fillText(title, 40, 192, 690)
  }))
  p.scale.set(width, height, 1)
  return p
}
function poster(title: string, index: number) {
  return new THREE.Mesh(quad, graphic(384, 480, g => {
    const colors = [
      ['#f0dfbd', '#f6a55e', '#aa594d', '#4b7773', '#263e45'],
      ['#d3dcd0', '#fbd17b', '#73a5a3', '#427984', '#204555'],
      ['#f4dfc4', '#ffbb76', '#cb825e', '#7d756b', '#445f65'],
    ][index % 3]
    g.fillStyle = colors[0]; g.fillRect(0, 0, 384, 480)
    g.save(); g.beginPath(); g.rect(22, 20, 340, 365); g.clip()
    g.fillStyle = colors[1]; g.beginPath(); g.arc(105 + index * 40, 103, 54, 0, Math.PI * 2); g.fill()
    for (let j = 0; j < 3; j++) {
      g.fillStyle = colors[2 + j]; g.beginPath(); g.moveTo(10, 220 + j * 45)
      g.bezierCurveTo(155, 60 + j * 95, 240, 270 - j * 2, 380, 105 + j * 67)
      g.lineTo(380, 410); g.lineTo(10, 410); g.fill()
    }
    g.fillStyle = colors[0]
    for (let j = 0; j < 6; j++) g.fillRect(72 + (j % 3) * 37, 294 + j * 12, 140 - j * 14, 2)
    g.restore(); g.fillStyle = colors[4]; g.font = 'bold 26px Georgia'; g.fillText(title, 23, 426, 335)
    g.font = '14px monospace'; g.fillText(`OZARK STUDIES  /  NO. 0${index + 1}`, 24, 456)
  }))
}

type Guard = { rig: THREE.Group; cone: THREE.Mesh; legs: THREE.Mesh[]; x: number; z: number; yaw: number }
function guard(parent: THREE.Group): Guard {
  const rig = new THREE.Group()
  parent.add(rig)
  batch(rig, [
    [0, 1.19, 0, .53, .68, .34, 0x314e59], [0, .94, 0, .54, .08, .36, 0x19282b],
    [0, 1.73, 0, .35, .37, .34, 0xb47e65], [0, 1.91, 0, .41, .12, .39, 0x19353b],
    [0, 1.86, .19, .4, .05, .19, 0x19353b], [-.11, 1.35, .174, .08, .1, .015, 0xf4c96f],
    [-.33, 1.16, .02, .17, .54, .18, 0x314e59], [.33, 1.16, .02, .17, .54, .18, 0x314e59],
  ])
  const legs = [-1, 1].map(k => {
    const m = new THREE.Mesh(box, mat(0x26373f)); m.position.set(k * .14, .43, 0); m.scale.set(.24, .83, .28); rig.add(m); return m
  })
  const wedge = new THREE.BufferGeometry()
  wedge.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, -3.04, 0, 6, 3.04, 0, 6], 3))
  const cone = new THREE.Mesh(wedge, new THREE.MeshBasicMaterial({ color: 0xffba42, transparent: true, opacity: .48, depthWrite: false, side: THREE.DoubleSide }))
  rig.add(cone); cone.position.y = .038
  return { rig, cone, legs, x: 0, z: 0, yaw: 0 }
}

export class Interiors {
  private groups = {} as Record<Room, THREE.Group>
  private guards: Guard[] = []
  private art!: THREE.Mesh
  private current: Room | '' = ''
  private bounded: Point = { x: 0, z: 0 }
  constructor(scene: THREE.Scene) {
    for (const k of Object.keys(spaces) as Room[]) {
      const r = spaces[k], g = new THREE.Group()
      this.groups[k] = g; scene.add(g); g.position.set(r.x, 0, r.z); g.visible = false
      const h = k === 'museum' ? 6 : 4.8
      const parts: Part[] = [[0, -.13, 0, r.w + 1, .25, r.d + 1, k === 'museum' ? 0xc7baa2 : k === 'shop' ? 0xbc8d6e : 0x81898a]]
      const wall = k === 'museum' ? 0xece5d4 : k === 'shop' ? 0xa6b6a0 : 0x81999a
      surface(g, wall, 0, h / 2, -r.d / 2, r.w, h)
      surface(g, wall, 0, h / 2, r.d / 2, r.w, h, Math.PI)
      surface(g, wall, -r.w / 2, h / 2, 0, r.d, h, Math.PI / 2)
      surface(g, wall, r.w / 2, h / 2, 0, r.d, h, -Math.PI / 2)
      const ceiling = new THREE.Mesh(quad, mat(k === 'museum' ? 0xe0d8c5 : 0xadd0c6))
      ceiling.rotation.x = Math.PI / 2; ceiling.position.y = h; ceiling.scale.set(r.w, r.d, 1)
      g.add(ceiling, new THREE.HemisphereLight(0xffefd3, 0x8c9c98, .9))
      for (let z = -r.d / 2 + 2.8; z < r.d / 2; z += k === 'museum' ? 4.6 : 4) {
        parts.push([0, h - .13, z, r.w - .05, .24, .25, k === 'museum' ? 0x8b684e : 0x4e6765])
      }
      for (const side of [-1, 1]) {
        parts.push([side * r.w * .22, h - .28, 0, .2, .11, r.d - 1, 0xfff2d8])
      }
      const exit = placard('STREET ACCESS', 'EXIT   →', '#92d7a5', 1.8, .6)
      exit.position.set(0, 2.7, r.d / 2 - .02); exit.rotation.y = Math.PI; g.add(exit)
      surface(g, 0x455f5d, 0, 1.25, r.d / 2 - .01, 2, 2.5, Math.PI)
      const title = k === 'shop' ? ['SQUARE   /   MERCANTILE', 'Trail Supply'] : k === 'garage' ? ['BAY  02   /   MOTOR POOL', 'Motor Works'] : ['CRYSTAL BRIDGES    /    GALLERY 02', 'The Waterline']
      const sign = placard(title[0], title[1], '#f5bf70', k === 'museum' ? 5 : 4, k === 'museum' ? 1.4 : 1.15)
      sign.position.set(k === 'museum' ? -6.9 : 0, h - 1.1, -r.d / 2 + .07); g.add(sign)
      if (k === 'shop') {
        parts.push([0, .57, -5.5, 5.1, 1.1, 1.45, 0x446b62], [0, 1.15, -5.5, 5.5, .15, 1.6, 0xe3b583],
          [1.55, 1.42, -5.45, .6, .42, .4, 0x324a48])
        for (const side of [-1, 1]) for (let level = 0; level < 3; level++) {
          parts.push([side * 6.2, .58 + level * .7, 0, .9, .1, 9.8, 0x755442])
          for (let j = 0; j < 14; j++)
            parts.push([side * 6.2, .85 + level * .7, -4.4 + j * .66, .5, .43, .4, [0xc77b5a, 0xe7bf78, 0x739c8f, 0xa9b990][(j + level) % 4]])
        }
        for (let i = -3; i <= 3; i++) parts.push([i * 1.75, .006, 0, .017, .012, r.d, 0x8b6c55])
      } else if (k === 'garage') {
        parts.push([-4.3, .56, -6.5, 4.3, 1.12, 1.6, 0x38666b], [-4.3, 1.17, -6.5, 4.6, .12, 1.7, 0xdcba84],
          [4.7, .11, -.8, 4.2, .2, 7.8, 0x48575c], [4.7, .95, -.8, 2.3, .72, 4.65, 0xbc6d43],
          [4.7, 1.54, -1, 1.88, .55, 2.36, 0x537785], [4.7, 1.85, -1, 1.9, .12, 2.2, 0xc88c5b])
        for (const xx of [3.56, 5.84]) for (const zz of [-2.25, .65])
          parts.push([xx, .68, zz, .36, .76, .8, 0x263239])
        for (let i = 0; i < 14; i++) parts.push([1.75, .014, -5.4 + i * .72, .3, .024, .38, 0xf0c063])
        for (let i = 0; i < 4; i++) parts.push([-7.9, .38 + i * .46, -5.9, 1.25, .42, 1.8, 0x313c40])
      } else {
        for (let i = -3; i <= 3; i++) {
          parts.push([i * 3.3, .008, 0, .015, .012, r.d, 0x978f7f])
          parts.push([0, .009, i * 4, r.w, .012, .015, 0x978f7f])
        }
        for (let i = -1; i <= 1; i++) {
          const p = poster(['High Water', 'Pond at Dusk', 'Autumn Ridge'][i + 1], i + 1)
          p.position.set(i * 7.1, 2.5, -15.79); p.scale.set(2.55, 3.1, 1); g.add(p)
          parts.push([i * 7.1, 2.5, -15.91, 2.7, 3.25, .13, 0x674c3a])
          if (!i) this.art = p
        }
        for (const side of [-1, 1]) {
          parts.push([side * 7.8, .35, 1.5, 2.8, .65, 1.15, 0x7b5f47], [side * 7.8, .74, 1.5, 3.3, .15, 1.3, 0xbe9165])
          for (let i = 0; i < 7; i++)
            parts.push([side * 11.85, 2.7, -11 + i * 3.8, .19, 5.4, .17, 0xa37a55])
          for (let i = 0; i < 3; i++) {
            const p = poster(['Still River', 'Night Orchard', 'West Ridge'][i], (i + 1 + side) % 3)
            p.position.set(side * 11.83, 2.65, -9.1 + i * 7.6); p.scale.set(2.4, 2.95, 1)
            p.rotation.y = -side * Math.PI / 2; g.add(p)
            parts.push([side * 11.92, 2.65, -9.1 + i * 7.6, .12, 3.07, 2.52, 0x674c3a])
          }
        }
        this.guards = [guard(g), guard(g)]
      }
      batch(g, parts)
    }
  }
  show(room: Room | '') {
    if (this.current) this.groups[this.current].visible = false
    this.current = room
    if (room) this.groups[room].visible = true
  }
  update(t: number, sneaking: boolean, taken: boolean) {
    if (this.current !== 'museum') return
    this.art.visible = !taken
    for (let i = 0; i < 2; i++) {
      const p = this.guards[i], a = t * (i ? .26 : .32) + i * 2.4
      p.x = Math.sin(a) * (i ? 6.5 : 7.5)
      p.z = (i ? -7.3 : 4.1) + Math.cos(a) * 1.9
      p.yaw = Math.atan2(Math.cos(a) * (i ? 6.5 : 7.5), -Math.sin(a) * 1.9)
      p.rig.position.set(p.x, 0, p.z); p.rig.rotation.y = p.yaw
      p.legs[0].rotation.x = .22 * Math.sin(t * 7 + i); p.legs[1].rotation.x = -p.legs[0].rotation.x
      p.cone.scale.setScalar(sneaking ? .72 : 1)
    }
  }
  spotted(x: number, z: number, sneaking: boolean) {
    for (const p of this.guards) {
      const dx = x - spaces.museum.x - p.x, dz = z - spaces.museum.z - p.z
      const sin = Math.sin(p.yaw), cos = Math.cos(p.yaw), depth = dx * sin + dz * cos
      if (depth > 0 && depth < (sneaking ? 4.32 : 6) && Math.abs(dx * cos - dz * sin) < depth * .506) return true
    }
    return false
  }
  clamp(x: number, z: number): Point {
    const p = this.bounded
    if (!this.current) { p.x = x; p.z = z; return p }
    const r = spaces[this.current], edge = .48
    p.x = Math.max(-r.w / 2 + edge, Math.min(r.w / 2 - edge, x - r.x))
    p.z = Math.max(-r.d / 2 + edge, Math.min(r.d / 2 - edge, z - r.z))
    if (this.current === 'shop') {
      if (Math.abs(p.z) < 5.45) p.x = Math.max(-5.28, Math.min(5.28, p.x))
      avoid(p, -3.2, 3.2, -6.7, -4.25)
    } else if (this.current === 'garage') {
      avoid(p, -6.95, -1.65, -7.8, -5.25); avoid(p, 2.1, 7.3, -5.2, 3.6)
    } else {
      avoid(p, -9.9, -5.7, .4, 2.6); avoid(p, 5.7, 9.9, .4, 2.6)
    }
    p.x += r.x; p.z += r.z; return p
  }
}
function avoid(p: Point, x0: number, x1: number, z0: number, z1: number) {
  if (p.x <= x0 || p.x >= x1 || p.z <= z0 || p.z >= z1) return
  const closest = Math.min(p.x - x0, x1 - p.x, p.z - z0, z1 - p.z)
  if (closest === p.x - x0) p.x = x0
  else if (closest === x1 - p.x) p.x = x1
  else if (closest === p.z - z0) p.z = z0
  else p.z = z1
}
