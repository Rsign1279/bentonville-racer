import * as THREE from 'three'
import { doors, greenwayPoints } from '../world/mapData'
import { Interiors, placard, spaces, type Room, type Point } from '../world/interiors'
import { Economy } from './economy'

export interface ActivityAPI {
  readonly x: number; readonly z: number; readonly yaw: number; readonly vehicle: string
  readonly speed: number; readonly stars: number; readonly cash: number; readonly sneaking: boolean
  teleport(x: number, z: number, yaw?: number): void
  offerVehicle(kind: string, x: number, z: number, yaw: number): void
  changeCash(delta: number): void
  wanted(stars: number): void
  toast(text: string): void
  result(title: string, body: string, success: boolean): void
  garage(): void
  autosave(): void
}

type Job = 'delivery' | 'race' | 'heist'
type Phase = 'mount' | 'route' | 'enter' | 'collect' | 'leave' | 'escape'
const jobs: Job[] = ['delivery', 'race', 'heist']
const rooms: Room[] = ['shop', 'garage', 'museum']
const color = { delivery: '#ffbc6d', race: '#80e3ac', heist: '#d89de2' }
const names = { delivery: 'Market Express', race: 'Greenway Sprint', heist: 'After the Closing Bell' }
const starts: Record<Job, Point> = {
  delivery: { x: 8, z: 27 },
  race: { x: greenwayPoints[6].x + 1.7, z: greenwayPoints[6].z + 1.5 },
  heist: { x: doors.museum.x - 8, z: doors.museum.z + 7 },
}
export const missionPins = jobs.map(k => ({ name: names[k], ...starts[k], color: color[k] }))
const anchors: Record<Room, Point> = {
  shop: { x: doors.shop.x + 1.5, z: doors.shop.z },
  garage: { x: doors.garage.x, z: doors.garage.z - 1.5 },
  museum: { x: doors.museum.x, z: doors.museum.z + 1.5 },
}
const roomName = { shop: 'Square mercantile', garage: 'Motor Works', museum: 'Crystal Bridges' }
const board = { x: -3, z: 26 }
const carPark = { x: 12, z: 32.8 }, bikePark = { x: greenwayPoints[6].x, z: greenwayPoints[6].z - 2 }
const market = { x: 447, z: 555.5 }, receiver = { x: 147, z: 169 }
const gates = greenwayPoints.slice(7, 11)
const total = { delivery: 180, race: 100, heist: 300 }
const reward = { delivery: 360, race: 460, heist: 920 }
const exits = {} as Record<Room, Point>, counters = {} as Record<Room, Point>
for (const k of rooms) {
  const r = spaces[k]
  exits[k] = { x: r.x, z: r.z + r.d / 2 - .6 }
  counters[k] = { x: r.x + r.counter.x, z: r.z + (k === 'museum' ? -14.5 : r.counter.z) }
}
const xyDistance = (a: Point, b: Point) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2
const validJob = (s: unknown): s is Job => s === 'delivery' || s === 'race' || s === 'heist'
const finite = (n: unknown, fallback: number, lo: number, hi: number) =>
  typeof n === 'number' && Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : fallback
const box = new THREE.BoxGeometry(1, 1, 1)
const ring = new THREE.RingGeometry(.84, 1, 32)
const basic = (color: string | number) => new THREE.MeshBasicMaterial({ color, toneMapped: false })
function station(scene: THREE.Scene, p: Point, head: string, title: string, ink: string) {
  const g = new THREE.Group()
  const stake = new THREE.Mesh(box, basic(0x304642)); stake.scale.set(.12, 1.8, .12); stake.position.y = .9
  const sign = placard(head, title, ink, 1.95, .71); sign.position.y = 1.68; sign.material.side = THREE.DoubleSide
  const base = new THREE.Mesh(ring, basic(ink)); base.rotation.x = -Math.PI / 2; base.position.y = .07; base.scale.setScalar(1.15)
  g.add(stake, sign, base); g.position.set(p.x, 0, p.z); scene.add(g); return g
}

export class Activities {
  objective = ''
  prompt = ''
  target: Point | null = null
  interior: Room | '' = ''
  private api: ActivityAPI
  private rooms: Interiors
  private economy: Economy
  private job: Job | null = null
  private phase: Phase = 'mount'
  private previous: Job | null = null
  private pending = false
  private step = 0
  private left = 0
  private offRide = 0
  private exposure = 0
  private time = 0
  private tracked = 0
  private taken = false
  private markers: THREE.Group[]
  private pin = new THREE.Group()
  private pinMat = basic('#ffe286')
  private pointer: THREE.Mesh
  private posts: THREE.Group
  private displayTick = -1
  private action = ''
  constructor(scene: THREE.Scene, api: ActivityAPI) {
    this.api = api; this.rooms = new Interiors(scene); this.economy = new Economy(scene, api)
    this.markers = jobs.map((k, i) => station(scene, starts[k], `DISPATCH   /   0${i + 1}`, ['Market Express', 'Greenway Sprint', 'Closing Bell'][i], color[k]))
    this.markers.push(station(scene, board, 'SQUARE   /   JOB BOARD', 'Dispatch routes', '#cee3d8'))
    const landing = new THREE.Mesh(ring, this.pinMat)
    landing.rotation.x = -Math.PI / 2; landing.position.y = .12
    this.pointer = new THREE.Mesh(new THREE.OctahedronGeometry(.37), this.pinMat)
    this.pointer.scale.y = 1.4
    this.posts = new THREE.Group()
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(box, this.pinMat)
      post.scale.set(.21, 2.5, .21); post.position.set(s * 2.9, 1.25, 0); this.posts.add(post)
      const flag = new THREE.Mesh(box, basic('#173e39'))
      flag.position.set(s * 2.62, 2.25, 0); flag.scale.set(.45, .42, .07); this.posts.add(flag)
    }
    this.pin.add(landing, this.pointer, this.posts); scene.add(this.pin); this.reset()
  }
  private in(p: Point, r: number) { return xyDistance(this.api, p) <= r * r }
  clampInterior(x: number, z: number) { return this.rooms.clamp(x, z) }
  private setInterior(k: Room | '') { this.interior = k; this.rooms.show(k) }
  private goIn(k: Room) {
    this.setInterior(k)
    this.api.teleport(spaces[k].x, exits[k].z - 2.9, Math.PI)
    if (this.job === 'heist' && k === 'museum' && this.phase === 'enter') {
      this.phase = 'collect'; this.api.toast('Stay outside amber sightlines. Hold Ctrl to sneak.')
    } else this.api.toast(roomName[k])
    this.displayTick = -1
  }
  private goOut() {
    const k = this.interior
    if (!k) return
    this.setInterior('')
    const p = anchors[k]
    this.api.teleport(p.x, p.z, k === 'shop' ? Math.PI / 2 : k === 'garage' ? Math.PI : 0)
    if (k === 'museum' && this.job === 'heist') {
      if (this.phase === 'collect') this.phase = 'enter'
      else if (this.phase === 'leave') {
        this.phase = 'escape'; this.api.wanted(2)
        this.api.offerVehicle('Wagon', doors.museum.x + 1.5, doors.museum.z + 7, 0)
        this.api.toast('Gallery alarm • Lose two stars and meet your receiver at Motor Works.')
      }
    }
    this.displayTick = -1
  }
  private begin(k: Job, retry: boolean) {
    if (retry) {
      this.setInterior(''); this.api.teleport(starts[k].x, starts[k].z, k === 'delivery' ? Math.PI / 2 : Math.PI)
    }
    this.job = k; this.previous = k; this.pending = false; this.phase = k === 'heist' ? 'enter' : 'mount'
    this.left = total[k]; this.step = 0; this.offRide = 0; this.exposure = 0; this.taken = false
    if (k === 'delivery') { this.api.offerVehicle('Courier', carPark.x, carPark.z, Math.PI / 2); this.api.toast('Dispatch 01 • Take the Courier to the 8th Street Market loading zone.') }
    if (k === 'race') { this.api.offerVehicle('Bike', bikePark.x, bikePark.z, Math.PI); this.api.toast('Dispatch 02 • Four trail gates. Follow the green marker north.') }
    if (k === 'heist') this.api.toast('Dispatch 03 • Find Pond at Dusk in Gallery 02. Stay out of sight.')
    this.displayTick = -1; this.refresh(); this.api.autosave()
  }
  private finish(won: boolean, reason: string) {
    const k = this.job
    if (!k) return
    this.job = null; this.previous = k; this.pending = true; this.taken = false; this.target = null
    if (!won && this.interior) this.goOut()
    let body: string
    if (won) {
      this.api.changeCash(reward[k]); body = `${reason}  +$${reward[k]}  ·  ${Math.ceil(total[k] - this.left)}s elapsed.`
      this.tracked = (jobs.indexOf(k) + 1) % jobs.length
    } else body = `${reason} ${this.economy.claim()}`
    this.refresh(); this.api.autosave(); this.api.result(won ? `${names[k]} complete` : `${names[k]} failed`, body, won)
  }
  fail(reason: string) { if (this.job) this.finish(false, reason) }
  retry() { if (this.pending && this.previous) this.begin(this.previous, true) }
  dismiss() { if (this.pending) { this.pending = false; this.refresh() } }
  buy(index: number) {
    if (this.interior !== 'garage' || !this.in(counters.garage, 3.5)) { this.api.toast('Visit the counter inside Motor Works.'); return }
    const kind = this.economy.order(index)
    if (!kind) return
    this.goOut(); this.api.offerVehicle(kind, doors.garage.x + 3, 169, Math.PI / 2); this.api.autosave(); this.refresh()
  }
  interact() {
    if (this.pending) return false
    this.getAction()
    const a = this.action
    if (!a) return false
    if (a === 'exit') this.goOut()
    else if (a === 'policy') this.economy.policy()
    else if (a === 'garage-desk') this.api.garage()
    else if (a === 'art') {
      if (!this.api.sneaking) this.api.toast('Hold Ctrl to sneak, then carefully lift the print.')
      else if (this.rooms.spotted(this.api.x, this.api.z, true)) this.api.toast('Wait for the patrol to look away.')
      else {
        this.phase = 'leave'; this.taken = true; this.api.toast('Print secured • Reach the street exit.'); this.api.autosave()
      }
    } else if (a === 'exhibit') this.api.toast('Pond at Dusk • No. 02, Ozark Studies. A screen print of the North Forest.')
    else if (a === 'board') {
      this.tracked = (this.tracked + 1) % jobs.length; this.api.toast(`Route marked: ${names[jobs[this.tracked]]}`)
    } else if (a === 'shop' || a === 'garage' || a === 'museum') this.goIn(a)
    else if (validJob(a)) {
      if (this.api.stars > 0) this.api.toast('Lose your wanted level before taking a contract.')
      else this.begin(a, false)
    }
    this.refresh(); return true
  }
  private getAction() {
    this.action = ''; this.prompt = ''
    if (this.pending || this.api.vehicle) return
    const k = this.interior
    if (k) {
      if (this.in(exits[k], 2.15)) { this.action = 'exit'; this.prompt = 'Return to the street' }
      else if (this.in(counters[k], k === 'museum' ? 3 : 2.8)) {
        if (k === 'shop') { this.action = 'policy'; this.prompt = this.economy.insured ? 'Contract cover active' : 'Buy contract cover · $40' }
        if (k === 'garage') { this.action = 'garage-desk'; this.prompt = 'Browse the motor pool' }
        if (k === 'museum' && !this.taken) {
          this.action = this.job === 'heist' && this.phase === 'collect' ? 'art' : 'exhibit'
          this.prompt = this.action === 'art' ? 'Lift Pond at Dusk · hold Ctrl' : 'Read the exhibit label'
        }
      }
      return
    }
    for (const r of rooms) if (this.in(doors[r], 3.25)) { this.action = r; this.prompt = `Enter ${roomName[r]}`; return }
    if (!this.job) {
      for (const id of jobs) if (this.in(starts[id], 3.25)) { this.action = id; this.prompt = `Start ${names[id]}`; return }
      if (this.in(board, 3.25)) { this.action = 'board'; this.prompt = `Mark ${names[jobs[(this.tracked + 1) % jobs.length]]}` }
    }
  }
  private refresh() {
    this.getAction()
    const k = this.job, p = this.phase
    let text = '', target: Point | null = null
    if (this.pending) text = ''
    else if (!k) {
      if (this.interior) {
        target = counters[this.interior]; text = this.interior === 'shop' ? 'Trail Supply · Ask about contract cover' : this.interior === 'garage' ? 'Motor Works · Visit the sales desk' : 'Gallery 02 · View the Ozark Studies'
      } else { target = starts[jobs[this.tracked]]; text = `${names[jobs[this.tracked]]} · Visit the dispatch marker` }
    } else {
      if (k === 'delivery') {
        if (p === 'mount') { target = carPark; text = 'Collect the marked Courier' }
        else { target = market; text = this.api.vehicle !== 'Courier' ? 'Return to a Courier' : this.in(market, 9) ? 'Brake to unload the delivery' : 'Deliver to 8th Street Market' }
      } else if (k === 'race') {
        if (p === 'mount') { target = bikePark; text = 'Mount the trail bike' }
        else { target = gates[this.step]; text = this.api.vehicle !== 'Bike' ? 'Remount your bike' : this.step===0 ? `Greenway · Follow the marked trail past the courthouse · Gate 1/${gates.length}` : `Greenway · Gate ${this.step + 1}/${gates.length}` }
      } else if (p === 'enter') { target = doors.museum; text = 'Enter Crystal Bridges on foot' }
      else if (p === 'collect') {
        target = counters.museum; text = this.exposure > .1 ? 'You are in sight! Move out of the amber cone' : 'Sneak to Pond at Dusk · Avoid amber sightlines'
      } else if (p === 'leave') { target = exits.museum; text = 'Carry the print to the street exit' }
      else { target = receiver; text = this.api.stars > 0 ? 'Lose the police before meeting the receiver' : 'Meet the receiver at Motor Works' }
      if (this.interior && !(k === 'heist' && this.interior === 'museum' && (p === 'collect' || p === 'leave'))) {
        target = exits[this.interior]; text = 'Return to the street to resume your contract'
      }
      const time = Math.ceil(this.left), seconds = time % 60
      text += `  ·  ${Math.floor(time / 60)}:${seconds < 10 ? '0' : ''}${seconds}`
    }
    this.target = target; this.objective = text
    this.pin.visible = Boolean(target && (k || this.interior))
    if (target && this.pin.visible) {
      this.pin.position.set(target.x, 0, target.z)
      this.pinMat.color.set(k ? color[k] : '#f3cf88')
      this.posts.visible = k === 'race' && p === 'route' && !this.interior
      const radius = this.posts.visible ? 2.75 : k === 'delivery' && p === 'route' ? 3.4 : 1.25
      this.pin.children[0].scale.setScalar(radius)
    }
  }
  update(dt: number) {
    this.time += dt
    const k = this.job, p = this.phase
    this.rooms.update(this.time, this.api.sneaking, this.taken)
    this.economy.update(this.time, !!this.interior)
    if (k && !this.pending) {
      this.left = Math.max(0, this.left - dt)
      if (!this.left) this.fail('Time ran out.')
      else if (k === 'race' || k === 'delivery') {
        const kind = k === 'race' ? 'Bike' : 'Courier'
        const correct = this.api.vehicle === kind
        if (p === 'mount' && correct) {
          this.phase = 'route'; this.api.toast(k === 'race' ? 'Clock running • Follow the four trail gates.' : 'Load secured • Follow the amber delivery marker.')
        } else if (p === 'route') {
          this.offRide = correct ? 0 : this.offRide + dt
          if (this.offRide >= 18) this.fail(`The ${kind} was abandoned.`)
          else if (correct && !this.interior) {
            if (k === 'race' && this.in(gates[this.step], 6.5)) {
              this.step++
              if (this.step === gates.length) this.finish(true, 'All four trail gates cleared.')
              else this.api.toast(`Gate ${this.step}/${gates.length} • Keep north.`)
            } else if (k === 'delivery' && this.in(market, 7) && Math.abs(this.api.speed) < 2) this.finish(true, 'Market order delivered intact.')
          }
        }
      } else if ((p === 'collect' || p === 'leave') && this.interior === 'museum') {
        this.exposure = this.rooms.spotted(this.api.x, this.api.z, this.api.sneaking) ? this.exposure + dt : Math.max(0, this.exposure - dt * 2)
        if (this.exposure >= .85) this.fail('The gallery patrol identified you.')
      } else if (p === 'escape' && !this.interior && this.api.stars === 0 && this.in(receiver, 7) && Math.abs(this.api.speed) < 2)
        this.finish(true, 'The receiver signed for the print.')
    }
    const tick = Math.floor(this.time * 8)
    if (tick !== this.displayTick || k !== this.job || p !== this.phase) {
      this.displayTick = tick; this.refresh()
      for (let i = 0; i < this.markers.length; i++) {
        const m = this.markers[i], pos = i === 3 ? board : starts[jobs[i]]
        m.visible = !this.interior && !this.job && this.in(pos, 120)
        if (m.visible) m.rotation.y = Math.atan2(this.api.x - pos.x, this.api.z - pos.z)
      }
    }
    if (this.pin.visible) {
      this.pointer.position.y = (this.posts.visible ? 3.2 : 2.5) + Math.sin(this.time * 2.8) * .16
      this.pointer.rotation.y = this.time * 1.2
    }
  }
  reset() {
    this.job = this.previous = null; this.phase = 'mount'; this.pending = this.taken = false
    this.step = this.time = this.exposure = this.left = this.offRide = this.tracked = 0
    this.displayTick = -1; this.setInterior(''); this.economy.load(); this.refresh()
  }
  save(): unknown {
    return { job: this.job, phase: this.phase, step: this.step, left: this.left, interior: this.interior, taken: this.taken,
      tracked: this.tracked, offRide: this.offRide, exposure: this.exposure, time: this.time, economy: this.economy.save() }
  }
  load(v: unknown) {
    this.reset()
    if (!v || typeof v !== 'object') return
    const d = v as Record<string, unknown>, k = d.job
    this.economy.load(d.economy); this.tracked = Math.floor(finite(d.tracked, 0, 0, jobs.length - 1))
    this.time = finite(d.time, 0, 0, 1e9)
    if (d.interior === 'shop' || d.interior === 'garage' || d.interior === 'museum') this.setInterior(d.interior)
    if (validJob(k)) {
      this.previous = this.job = k
      this.phase = k === 'heist' ? (d.phase === 'escape' || d.phase === 'collect' || d.phase === 'leave' ? d.phase : 'enter') : d.phase === 'route' ? 'route' : 'mount'
      this.left = finite(d.left, total[k], 0, total[k]); this.step = Math.floor(finite(d.step, 0, 0, gates.length - 1))
      this.offRide = finite(d.offRide, 0, 0, 18); this.exposure = finite(d.exposure, 0, 0, .85)
      this.taken = k === 'heist' && (this.phase === 'leave' || this.phase === 'escape')
      if (this.phase === 'mount') {
        const point = k === 'race' ? bikePark : carPark
        this.api.offerVehicle(k === 'race' ? 'Bike' : 'Courier', point.x, point.z, k === 'race' ? Math.PI : Math.PI / 2)
      }
    }
    this.rooms.update(this.time, this.api.sneaking, this.taken); this.refresh()
  }
}
