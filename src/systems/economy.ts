import * as THREE from 'three'
import type { ActivityAPI } from './missions'

export const garageStock = [
  { kind: 'Courier', price: 450 },
  { kind: 'Wagon', price: 700 },
  { kind: 'Sprint', price: 1100 },
  { kind: 'GT', price: 1600 },
] as const

const stashes = [
  [-16, 25, 35], [29, -14, 30], [-43, 12, 45], [142, 171, 45],
  [73, 178, 40], [451, 537, 65], [427, -641, 65], [150, -333, 50],
  [-559, 368, 85], [-956, 965, 75],
]
const box = new THREE.BoxGeometry(1, 1, 1)
const shapes: [number, number, number, number, number, number, number][] = [
  [0, 0, 0, 1, .25, .55, 0x71b98b], [0, .006, 0, .27, .267, .58, 0xffe7aa],
]

export class Economy {
  insured = false
  private owned = 0
  private collected = 0
  private mesh: THREE.InstancedMesh
  private temp = new THREE.Object3D()
  private lastTick = -1
  constructor(scene: THREE.Scene, private api: ActivityAPI) {
    this.mesh = new THREE.InstancedMesh(box, new THREE.MeshBasicMaterial({ toneMapped: false }), stashes.length * shapes.length)
    const c = new THREE.Color()
    for (let i = 0; i < this.mesh.count; i++) this.mesh.setColorAt(i, c.setHex(shapes[i % shapes.length][6]))
    this.mesh.frustumCulled = false
    this.place(0); scene.add(this.mesh)
  }
  private place(t: number) {
    for (let i = 0; i < stashes.length; i++) {
      const [x, z] = stashes[i], a = t + i * .9
      for (let j = 0; j < shapes.length; j++) {
        const s = shapes[j], o = this.temp
        o.position.set(x + s[0], .85 + .12 * Math.sin(a * 2) + s[1], z + s[2]); o.rotation.y = a
        if (this.collected & (1 << i)) o.scale.setScalar(0)
        else o.scale.set(s[3], s[4], s[5])
        o.updateMatrix(); this.mesh.setMatrixAt(i * shapes.length + j, o.matrix)
      }
    }
    this.mesh.instanceMatrix.needsUpdate = true
  }
  update(t: number, inside: boolean) {
    this.mesh.visible = !inside
    if (inside) return
    const tick = Math.floor(t * 12)
    if (tick !== this.lastTick) { this.place(t); this.lastTick = tick }
    for (let i = 0; i < stashes.length; i++) {
      if (this.collected & (1 << i)) continue
      const [x, z, amount] = stashes[i]
      if ((x - this.api.x) ** 2 + (z - this.api.z) ** 2 > 2.3 ** 2) continue
      this.collected |= 1 << i
      this.api.changeCash(amount); this.api.toast(`Found cash roll  +$${amount}`); this.api.autosave()
    }
  }
  order(index: number) {
    if (!Number.isInteger(index) || !garageStock[index]) return null
    const item = garageStock[index], owned = (this.owned & (1 << index)) !== 0
    if (!owned && this.api.cash < item.price) {
      this.api.toast(`Short $${item.price - this.api.cash} for the ${item.kind}.`); return null
    }
    if (!owned) { this.api.changeCash(-item.price); this.owned |= 1 << index }
    this.api.toast(owned ? `${item.kind} recalled to Motor Works.` : `${item.kind} purchased. Future recalls are free.`)
    return item.kind
  }
  policy() {
    if (this.insured) { this.api.toast('Your next contract is already covered.'); return }
    if (this.api.cash < 40) { this.api.toast('Contract cover costs $40.'); return }
    this.api.changeCash(-40); this.insured = true; this.api.toast('Covered: your next failed contract fee is waived.'); this.api.autosave()
  }
  claim() {
    if (this.insured) { this.insured = false; return 'Your policy covered the dispatch fee.' }
    const charge = Math.min(90, Math.max(0, this.api.cash)); this.api.changeCash(-charge)
    return `Dispatch fee: −$${charge}.`
  }
  save() { return { owned: this.owned, collected: this.collected, insured: this.insured } }
  load(v?: unknown) {
    const d = v as Partial<ReturnType<Economy['save']>> | undefined
    this.owned = (Number(d?.owned) | 0) & 15; this.collected = (Number(d?.collected) | 0) & ((1 << stashes.length) - 1)
    this.insured = d?.insured === true; this.place(0)
  }
}
