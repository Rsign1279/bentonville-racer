import * as T from 'three'
import {showroomDepth} from './shopDepth'
import {buildings, type Footprint} from './mapData'

type Item = {m: Float32Array; color: T.Color; cell: number}
type Batch = {geometry: T.BufferGeometry; material: T.Material; cells: boolean; items: Item[]}

const painted = [0xd6c9ad, 0x778a74, 0xe1dccd, 0x6d3a30, 0x35544b, 0x3b403c, 0xb7a98c]
const stone = 0xc9c2ae
const iron = 0x2b2d2b
const goods = [0xc9a15e, 0xa5553f, 0x5f7f6d, 0xbdb5a0, 0x8f6f92, 0xc47f4d, 0x6f7f93]
const floors = [0x6c4a33, 0x7c5539, 0x5d4433, 0x84634a]
const shelves = [0x8a6a4c, 0x9a7a58, 0x745840, 0xa88963]
const reveals = 0x2c2723
const retail = new Set(['shop', 'cafe', 'dime', 'hotel', 'mercantile', 'retail'])

const yawOf = (face: Footprint['face']) => face === 'E' ? Math.PI / 2 : face === 'W' ? -Math.PI / 2 : face === 'N' ? Math.PI : 0
const clamp01 = (v: number) => Math.max(0, Math.min(1, v))
const hash = (seed: number) => {
  let v = seed >>> 0
  return () => { v = (Math.imul(v, 1664525) + 1013904223) >>> 0; return v / 4294967296 }
}
const pick = <A>(a: A[], r: () => number) => a[Math.floor(r() * a.length)]
const shade = (hex: number, k: number) => new T.Color(hex).multiplyScalar(k)

function interiorAtlas() {
  const cell = 512, cols = 4
  const c = document.createElement('canvas')
  c.width = c.height = cell * cols
  const g = c.getContext('2d')!
  for (let n = 0; n < cols * cols; n++) {
    const r = hash(9109 + n * 7919), ox = n % cols * cell, oy = Math.floor(n / cols) * cell
    g.save(); g.translate(ox, oy); g.beginPath(); g.rect(0, 0, cell, cell); g.clip()
    const dark = n >= 12
    const warm = dark ? .10 : .62 + r() * .26
    const wall = dark ? [42, 36, 32] : [Math.round(96 + r() * 34), Math.round(72 + r() * 26), Math.round(54 + r() * 20)]
    const floor = dark ? [30, 25, 22] : [Math.round(82 + r() * 30), Math.round(57 + r() * 22), Math.round(38 + r() * 16)]
    g.fillStyle = `rgb(${wall[0]},${wall[1]},${wall[2]})`; g.fillRect(0, 0, cell, cell)
    const vx = cell * (.42 + r() * .16), vy = cell * .44
    const floorGrad = g.createLinearGradient(0, cell, 0, vy)
    floorGrad.addColorStop(0, `rgb(${floor[0]},${floor[1]},${floor[2]})`)
    floorGrad.addColorStop(1, `rgb(${Math.round(floor[0] * .56)},${Math.round(floor[1] * .56)},${Math.round(floor[2] * .56)})`)
    g.fillStyle = floorGrad
    g.beginPath(); g.moveTo(0, cell); g.lineTo(cell, cell); g.lineTo(vx + cell * .30, vy); g.lineTo(vx - cell * .30, vy); g.closePath(); g.fill()
    g.strokeStyle = `rgba(${Math.round(floor[0] * .55)},${Math.round(floor[1] * .55)},${Math.round(floor[2] * .55)},.55)`
    g.lineWidth = 2
    for (let i = 1; i < 7; i++) {
      const t = i / 7, y = cell - (cell - vy) * t
      g.beginPath(); g.moveTo(vx - cell * .30 - (vx - cell * .30) * (1 - t) * .9, y); g.lineTo(vx + cell * .30 + (cell - vx - cell * .30) * (1 - t) * .9, y); g.stroke()
    }
    for (let i = -4; i <= 4; i++) {
      g.beginPath(); g.moveTo(vx + i * cell * .035, vy); g.lineTo(vx + i * cell * .35, cell); g.stroke()
    }
    const back = g.createLinearGradient(0, 0, 0, cell * .62)
    back.addColorStop(0, `rgba(${Math.round(wall[0] * 1.18)},${Math.round(wall[1] * 1.18)},${Math.round(wall[2] * 1.18)},1)`)
    back.addColorStop(1, `rgba(${wall[0]},${wall[1]},${wall[2]},1)`)
    g.fillStyle = back; g.fillRect(vx - cell * .30, 0, cell * .60, vy)
    const shelfTone = `rgb(${Math.round(wall[0] * .58)},${Math.round(wall[1] * .58)},${Math.round(wall[2] * .58)})`
    for (let i = 0; i < 4; i++) {
      const y = vy - 18 - i * 52
      g.fillStyle = shelfTone; g.fillRect(vx - cell * .29, y, cell * .57, 7)
      if (i === 3) continue
      const count = 3 + Math.floor(r() * 4)
      for (let j = 0; j < count; j++) {
        const w = 13 + r() * 25, h = 14 + r() * 25
        const tone = pick(goods, r)
        const cc = new T.Color(tone).multiplyScalar(dark ? .32 : .72 + r() * .4)
        g.fillStyle = `rgb(${Math.round(cc.r * 255)},${Math.round(cc.g * 255)},${Math.round(cc.b * 255)})`
        g.fillRect(vx - cell * .27 + j * (cell * .53 / count) + r() * 9, y - h, w, h)
      }
    }
    if (r() > .52) {
      const cx = vx + (r() - .5) * cell * .42
      g.fillStyle = shelfTone; g.fillRect(cx - cell * .18, vy - 92, cell * .36, cell * .16)
      g.fillStyle = `rgba(${Math.round(wall[0] * .45)},${Math.round(wall[1] * .45)},${Math.round(wall[2] * .45)},1)`
      g.fillRect(cx - cell * .18, vy - 84, cell * .36, 5)
    }
    if (!dark) {
      for (let i = 0; i < 2 + Math.floor(r() * 2); i++) {
        const px = vx + (r() - .5) * cell * .44, py = cell * (.10 + r() * .12)
        const halo = g.createRadialGradient(px, py, 2, px, py, 40 + r() * 34)
        halo.addColorStop(0, 'rgba(255,222,168,.95)')
        halo.addColorStop(.18, 'rgba(255,203,132,.55)')
        halo.addColorStop(1, 'rgba(255,186,110,0)')
        g.fillStyle = halo; g.beginPath(); g.arc(px, py, 74, 0, Math.PI * 2); g.fill()
        g.strokeStyle = 'rgba(38,30,24,.75)'; g.lineWidth = 2
        g.beginPath(); g.moveTo(px, 0); g.lineTo(px, py - 8); g.stroke()
      }
    }
    const vignette = g.createRadialGradient(cell * .5, cell * .48, cell * .2, cell * .5, cell * .5, cell * .74)
    vignette.addColorStop(0, 'rgba(0,0,0,0)'); vignette.addColorStop(1, dark ? 'rgba(0,0,0,.55)' : 'rgba(0,0,0,.34)')
    g.fillStyle = vignette; g.fillRect(0, 0, cell, cell)
    g.globalAlpha = .08 + warm * .05; g.fillStyle = '#ffd9a0'; g.fillRect(0, 0, cell, cell); g.globalAlpha = 1
    g.restore()
  }
  const map = new T.CanvasTexture(c)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  return map
}

function reflectionMap() {
  const c = document.createElement('canvas')
  c.width = 256; c.height = 256
  const g = c.getContext('2d')!
  g.clearRect(0, 0, 256, 256)
  const sky = g.createLinearGradient(0, 0, 0, 256)
  sky.addColorStop(0, 'rgba(196,224,230,.52)')
  sky.addColorStop(.45, 'rgba(150,182,186,.16)')
  sky.addColorStop(1, 'rgba(255,214,164,.05)')
  g.fillStyle = sky; g.fillRect(0, 0, 256, 256)
  for (const [x, w, a] of [[38, 22, .20], [104, 13, .13], [176, 30, .17]]) {
    const s = g.createLinearGradient(x, 0, x + w, 256)
    s.addColorStop(0, `rgba(232,244,244,${a})`)
    s.addColorStop(.65, `rgba(208,226,228,${a * .4})`)
    s.addColorStop(1, 'rgba(208,226,228,0)')
    g.fillStyle = s; g.fillRect(x, 0, w, 256)
  }
  const map = new T.CanvasTexture(c)
  map.colorSpace = T.SRGBColorSpace
  return map
}

function spillMap() {
  const c = document.createElement('canvas')
  c.width = 128; c.height = 128
  const g = c.getContext('2d')!
  const grad = g.createRadialGradient(64, 78, 2, 64, 78, 82)
  grad.addColorStop(0, 'rgba(255,220,164,.72)')
  grad.addColorStop(.45, 'rgba(255,206,144,.28)')
  grad.addColorStop(1, 'rgba(255,196,128,0)')
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128)
  const map = new T.CanvasTexture(c)
  map.colorSpace = T.SRGBColorSpace
  return map
}

const dummy = new T.Object3D()
const boxGeo = new T.BoxGeometry(1, 1, 1)
const planeGeo = new T.PlaneGeometry(1, 1)
const tileGeo = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
const bulbGeo = new T.IcosahedronGeometry(.5, 0)

export interface StorefrontOptions {
  include?: (footprint: Footprint) => boolean
}

export class Storefronts {
  readonly group = new T.Group()
  readonly count: number
  private readonly batches: Batch[] = []
  private readonly backMat: T.MeshLambertMaterial
  private readonly glassMat: T.MeshPhongMaterial
  private readonly reflectMat: T.MeshBasicMaterial
  private readonly glowMat: T.MeshLambertMaterial
  private readonly spillMat: T.MeshBasicMaterial

  constructor(private readonly scene: T.Scene, options: StorefrontOptions = {}) {
    const atlas = interiorAtlas(), reflections = reflectionMap(), spillTexture = spillMap()
    this.backMat = new T.MeshLambertMaterial({map: atlas, emissive: 0xffffff, emissiveMap: atlas, emissiveIntensity: .2})
    this.backMat.onBeforeCompile = s => {
      s.vertexShader = 'attribute float interiorCell;\n' + s.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
        vMapUv = vec2((mod(interiorCell,4.)+.006+.988*uv.x)/4.,(3.-floor(interiorCell/4.)+.006+.988*uv.y)/4.);
        vEmissiveMapUv = vMapUv;`)
    }
    this.backMat.customProgramCacheKey = () => 'storefront-back'
    this.glassMat = new T.MeshPhongMaterial({color: 0xa9bcb8, specular: 0xdfeeea, shininess: 120, transparent: true, opacity: .20, depthWrite: false})
    this.reflectMat = new T.MeshBasicMaterial({map: reflections, transparent: true, opacity: .10, depthWrite: false, blending: T.AdditiveBlending, color: 0xc2d9da})
    this.glowMat = new T.MeshLambertMaterial({emissive: 0xffffff, emissiveIntensity: .1})
    this.glowMat.onBeforeCompile = s => {
      s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance *= diffuseColor.rgb;')
    }
    this.glowMat.customProgramCacheKey = () => 'storefront-glow'
    this.spillMat = new T.MeshBasicMaterial({map: spillTexture, transparent: true, opacity: .04, depthWrite: false, blending: T.AdditiveBlending})

    const batches = this.batches
    const batch = (geometry: T.BufferGeometry, material: T.Material, cells = false) => {
      const b: Batch = {geometry, material, cells, items: []}
      batches.push(b)
      return b
    }
    const paint = batch(boxGeo, new T.MeshLambertMaterial())
    const back = batch(planeGeo, this.backMat, true)
    const glass = batch(planeGeo, this.glassMat)
    const reflect = batch(planeGeo, this.reflectMat)
    const glow = batch(bulbGeo, this.glowMat)
    const strip = batch(boxGeo, this.glowMat)
    const spill = batch(tileGeo, this.spillMat)

    const put = (b: Batch, x: number, y: number, z: number, w: number, h: number, d: number, yaw: number, color: number, cell = -1) => {
      dummy.position.set(x, y, z); dummy.rotation.set(0, yaw, 0, 'YXZ'); dummy.scale.set(w, h, d); dummy.updateMatrix()
      b.items.push({m: new Float32Array(dummy.matrix.elements), color: new T.Color(color), cell})
    }

    let count = 0
    for (const b of buildings) {
      if (!retail.has(b.style) || options.include && !options.include(b)) continue
      const yaw = yawOf(b.face)
      const c = Math.cos(yaw), s = Math.sin(yaw)
      const W = Math.abs(c) > .5 ? b.w : b.d, D = Math.abs(c) > .5 ? b.d : b.w
      const front = D / 2
      const point = (u: number, n: number): [number, number] => [b.x + u * c + n * s, b.z - u * s + n * c]
      const r = hash((b.x * 2438 + b.z * 3671) | 0)
      const bayCount = Math.max(3, Math.floor(W / 4))
      const span = W - .44
      const origin = -span / 2
      const bay = span / bayCount
      const door = Math.floor(bayCount / 2)
      const frame = pick(painted, r)
      const trim = r() < .42 ? stone : shade(frame, 1.22).getHex()
      const kick = r() < .5 ? shade(trim, .62).getHex() : stone
      const floor = pick(floors, r)
      const shelf = pick(shelves, r)
      const inner = bay - .30
      const frameDepth = .46
      const glassDepth = front + .36
      const depth=showroomDepth(b),backdrop=front+.19-depth,roomMid=front+.265-depth/2

      for (let i = 0; i <= bayCount; i++) {
        const [x, z] = point(origin + i * bay, front + frameDepth / 2)
        put(paint, x, 1.36, z, .40, 2.72, frameDepth, yaw, frame)
        const [cx, cz] = point(origin + i * bay, front + .31)
        put(paint, cx, .14, cz, .52, .28, .62, yaw, shade(frame, .72).getHex())
      }

      for (let i = 0; i < bayCount; i++) {
        const u = origin + (i + .5) * bay
        const entry = i === door
        const [hx, hz] = point(u, front + .24)
        put(paint, hx, 2.70, hz, bay + .02, .12, .44, yaw, frame)
        if (!entry) {
          const [bx, bz] = point(u, front + .28)
          put(paint, bx, .28, bz, inner, .56, .34, yaw, kick)
          const [sx, sz] = point(u, front + .23)
          put(paint, sx, .585, sz, inner + .06, .10, .38, yaw, trim)
          const [gx, gz] = point(u, glassDepth)
          put(glass, gx, 1.445, gz, inner - .02, 1.72, 1, yaw, 0xffffff)
          const [tx, tz] = point(u, glassDepth)
          put(glass, tx, 2.485, tz, inner - .02, .30, 1, yaw, 0xffffff)
          const [mx, mz] = point(u, front + .40)
          put(paint, mx, 1.445, mz, .055, 1.72, .045, yaw, iron)
          const [rx, rz] = point(u, front + .405)
          put(paint, rx, 2.32, rz, inner, .06, .05, yaw, frame)
          const [vx, vz] = point(u, front + .375)
          put(reflect, vx, 1.445, vz, inner - .02, 1.72, 1, yaw, 0xffffff)
          const [px, pz] = point(u, backdrop)
          put(back, px, 1.50, pz, inner - .02, 2.32, 1, yaw, 0xffffff, Math.floor(r() * 16))
          const [fx, fz] = point(u, roomMid)
          put(paint, fx, .565, fz, inner - .04, .04, .19+depth, yaw, floor)
          for (const side of [-1, 1]) {
            const [jx, jz] = point(u + side * (bay / 2 - .135), roomMid)
            put(paint, jx, 1.445, jz, .07, 1.72, .20+depth, yaw, reveals)
          }
          const [ox, oz] = point(u, roomMid)
          put(paint, ox, 2.315, oz, inner - .02, .06, .20+depth, yaw, reveals)
          for (let k = 0; k < 3; k++) {
            const y = .95 + k * .45
            const [shx, shz] = point(u, depth?backdrop+.41:front+.255)
            put(paint, shx, y, shz, inner - .12, .035,depth?.49:.115, yaw, shelf)
            for (let j = 0; j < 2; j++) {
              const [gxx, gzz] = point(u - inner * .22 + j * inner * .30 + (r() - .5) * .08,depth?backdrop+.45:front+.275)
              put(paint, gxx, y + .085, gzz, .13 + r() * .11, .13 + r() * .10, .085, yaw, pick(goods, r))
            }
          }
          const [bxx, bzz] = point(u + (r() - .5) * .35, front + .27)
          put(glow, bxx, 2.24, bzz, .145, .13, .145, yaw, 0xffd7a0)
          const [cxx, czz] = point(u + (r() - .5) * .35, front + .27)
          put(strip, cxx, 2.40, czz, .018, .22, .018, yaw, 0x4a4138)
          const [lsx, lsz] = point(u, front + .285)
          put(strip, lsx, 2.305, lsz, inner - .34, .025, .05, yaw, 0xffe0b0)
          const [spx, spz] = point(u, front + 1.02)
          put(spill, spx, .045, spz, inner + .16, 1, 1.65, yaw, 0xffd2a2)
        } else {
          const [dx, dz] = point(u, front + .35)
          put(glass, dx, 1.36, dz, .98, 2.12, 1, yaw, 0xffffff)
          for (const side of [-1, 1]) {
            const [jx, jz] = point(u + side * .52, front + .39)
            put(paint, jx, 1.36, jz, .07, 2.12, .05, yaw, trim)
            const [rx, rz] = point(u + side * (bay / 2 - .135), front + .265)
            put(paint, rx, 1.36, rz, .08, 2.20, .24, yaw, reveals)
          }
          const [tx, tz] = point(u, front + .37)
          put(paint, tx, 2.44, tz, 1.06, .07, .05, yaw, trim)
          const [kx, kz] = point(u, front + .375)
          put(paint, kx, .22, kz, .92, .18, .03, yaw, shade(trim, .85).getHex())
          const [gx, gz] = point(u + .34, front + .395)
          put(paint, gx, 1.04, gz, .05, .24, .05, yaw, iron)
          const [hx2, hz2] = point(u, front + .26)
          put(paint, hx2, 2.315, hz2, inner - .02, .06, .20, yaw, reveals)
          const [bx2, bz2] = point(u, front + .29)
          put(strip, bx2, 2.50, bz2, inner - .30, .26, .035, yaw, 0xffe0b0)
          const [sx2, sz2] = point(u, front + .72)
          put(spill, sx2, .045, sz2, 1.5, 1, 1.1, yaw, 0xffd2a2)
        }
      }
      count++
    }

    for (const b of this.batches) {
      if (!b.items.length) continue
      const geometry = b.cells ? b.geometry.clone() : b.geometry
      if (b.cells) geometry.setAttribute('interiorCell', new T.InstancedBufferAttribute(new Float32Array(b.items.length), 1))
      const mesh = new T.InstancedMesh(geometry, b.material, b.items.length)
      mesh.name = 'Ozark storefronts'
      mesh.instanceColor = new T.InstancedBufferAttribute(new Float32Array(b.items.length * 3), 3)
      mesh.castShadow = false
      mesh.receiveShadow = false
      for (let i = 0; i < b.items.length; i++) {
        const it = b.items[i]
        ;(mesh.instanceMatrix.array as Float32Array).set(it.m, i * 16)
        mesh.setColorAt(i, it.color)
        if (b.cells) (geometry.attributes.interiorCell as T.InstancedBufferAttribute).setX(i, it.cell)
      }
      mesh.instanceMatrix.needsUpdate = true
      mesh.instanceColor.needsUpdate = true
      if (b.cells) geometry.attributes.interiorCell.needsUpdate = true
      mesh.computeBoundingSphere()
      this.group.add(mesh)
      b.items.length = 0
    }
    this.count = count
    this.group.name = 'Ozark after-hours storefronts'
    scene.add(this.group)
  }

  update(night: number, wet: number) {
    const n = clamp01(night), w = clamp01(wet)
    this.backMat.emissiveIntensity = .34 + 1.86 * n
    this.glowMat.emissiveIntensity = .30 + 2.6 * n
    this.glassMat.opacity = .23 - .09 * n
    this.glassMat.specular.setRGB(.78 + .12 * w, .85 + .08 * w, .84 + .08 * w)
    this.reflectMat.opacity = .07 + .05 * n + .16 * w
    this.spillMat.opacity = .025 + .34 * n + .12 * w
  }

  dispose() {
    this.scene.remove(this.group)
    for (const b of this.batches) {
      if (b.cells) b.geometry.dispose()
      b.material.dispose()
    }
    this.backMat.map?.dispose()
    this.reflectMat.map?.dispose()
    this.spillMat.map?.dispose()
  }
}

export function addStorefronts(scene: T.Scene, options?: StorefrontOptions) {
  return new Storefronts(scene, options)
}
