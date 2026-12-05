import * as THREE from 'three'
import { clamp } from '../core/time'
import { greenwayPoints } from '../world/mapData'
import { placard } from '../world/interiors'

// Selectable race modes beside the three contracts. The module owns its markers,
// timers and results; it never touches the mission state machine, the save slot,
// or the vehicle pool beyond the temporary vehicle it spawns for a mode.
//
//   const races = new Races(scene, { teleport, offerVehicle, releaseVehicle, toast, result })
//   races.start('circuit')                        // spawns markers + Sprint, places the player
//   races.tick(dt, player.x, player.z, speed, lateral)   // every simulation step
//   hud.objective = races.objective || 'Explore Bentonville'
//   if (races.target) marker.position.set(races.target.x, 0, races.target.z)
//   races.abort()                                 // leave without a result card

export type RaceMode = 'sprint' | 'circuit' | 'drift'
export type RaceStatus = 'idle' | 'running' | 'finished'
export type RacePoint = { x: number; z: number; r?: number }

export interface RaceModeInfo { id: RaceMode; name: string; tagline: string; vehicle: string; color: string }
export interface RaceRoute {
  name: string
  kind: 'gates' | 'drift'
  points: RacePoint[]
  start: { x: number; z: number; yaw: number }
  laps: number
  seconds: number
  target: number
  vehicle: string | null
  color: string
}
export interface RaceHost {
  teleport?(x: number, z: number, yaw?: number): void
  offerVehicle?(kind: string, x: number, z: number, yaw: number): unknown
  releaseVehicle?(vehicle: unknown): void
  toast?(text: string): void
  result?(title: string, body: string, success: boolean): void
  changeCash?(delta: number): void
}
export interface RaceOptions { teleport?: boolean; vehicles?: boolean; payout?: number }
export interface RaceHud {
  mode: RaceMode | null; name: string; status: RaceStatus; objective: string
  gate: number; gates: number; lap: number; laps: number
  time: number; remaining: number; score: number; combo: number
  target: RacePoint | null; best: number | null; progress: number; success: boolean
}

export const raceModes: readonly RaceModeInfo[] = [
  { id: 'sprint', name: 'Greenway Trail Sprint', tagline: 'Eight gates down the Razorback Greenway', vehicle: 'Bike', color: '#80e3ac' },
  { id: 'circuit', name: 'Downtown Circuit', tagline: 'Two laps around the square on city streets', vehicle: 'Sprint', color: '#ffbc6d' },
  { id: 'drift', name: 'Square Drift', tagline: 'Forty-five seconds of sliding · 900 point target', vehicle: 'GT', color: '#8fb8ff' },
]
export const modeName = (mode: RaceMode) => raceModes.find(m => m.id === mode)?.name ?? mode

const info = (id: RaceMode) => raceModes.find(m => m.id === id)!
const trailGate = 7.5, streetGate = 8.5, driftZone = 26
const box = new THREE.BoxGeometry(1, 1, 1)
const ringGeo = new THREE.RingGeometry(.87, 1, 40)
const coneGeo = new THREE.ConeGeometry(.42, 1.4, 6)
const pointerGeo = new THREE.OctahedronGeometry(.46)

export function defaultRoutes(): Record<RaceMode, RaceRoute> {
  const sprint = info('sprint'), circuit = info('circuit'), drift = info('drift')
  return {
    sprint: {
      name: sprint.name, kind: 'gates', color: sprint.color, vehicle: sprint.vehicle,
      points: greenwayPoints.slice(7, 15).map(p => ({ x: p.x, z: p.z, r: trailGate })),
      start: { x: greenwayPoints[6].x, z: greenwayPoints[6].z, yaw: Math.PI },
      laps: 1, seconds: 0, target: 0,
    },
    circuit: {
      name: circuit.name, kind: 'gates', color: circuit.color, vehicle: circuit.vehicle,
      points: [[-119, 103], [-36, 103], [36, 103], [175, 103], [175, 36], [175, -83], [36, -83], [-36, -83], [-119, -83], [-119, 36]]
        .map(([x, z]) => ({ x, z, r: streetGate })),
      start: { x: -119, z: 60, yaw: 0 },
      laps: 2, seconds: 0, target: 0,
    },
    drift: {
      name: drift.name, kind: 'drift', color: drift.color, vehicle: drift.vehicle,
      points: [[36, 36], [-36, 36], [36, -36], [-36, -36]].map(([x, z]) => ({ x, z, r: driftZone })),
      start: { x: 0, z: 103, yaw: Math.PI / 2 },
      laps: 1, seconds: 45, target: 900,
    },
  }
}

export const clock = (t: number) => {
  const tenths = Math.round(Math.max(0, t) * 10), m = Math.floor(tenths / 600), rest = (tenths % 600) / 10
  return `${m}:${rest < 10 ? '0' : ''}${rest.toFixed(1)}`
}

type GateView = { root: THREE.Group; floor: THREE.Mesh; mat: THREE.MeshBasicMaterial; radius: number; boards: THREE.Material[] }

export class Races {
  mode: RaceMode | null = null
  status: RaceStatus = 'idle'
  objective = ''
  target: RacePoint | null = null
  success = false
  splits: number[] = []
  private host: RaceHost
  private options: Required<RaceOptions>
  private payout = 0
  private routes = defaultRoutes()
  private route: RaceRoute | null = null
  private group = new THREE.Group()
  private pointer = new THREE.Mesh(pointerGeo, new THREE.MeshBasicMaterial({ color: 0xffe286, toneMapped: false }))
  private views: GateView[] = []
  private temp: unknown = null
  private time = 0
  private gate = 0
  private lap = 1
  private score = 0
  private combo = 1
  private slip = 0
  private idle = 0
  private best: Partial<Record<RaceMode, number>> = {}
  constructor(scene: THREE.Scene, host: RaceHost = {}, options: RaceOptions = {}) {
    this.host = host
    this.options = { teleport: options.teleport ?? true, vehicles: options.vehicles ?? true, payout: options.payout ?? 0 }
    this.group.name = 'ozark-races'
    this.group.visible = false
    this.pointer.visible = false
    this.group.add(this.pointer)
    scene.add(this.group)
  }
  get active() { return this.status === 'running' }
  get hud(): RaceHud {
    const route = this.route, mode = this.mode, gates = route?.points.length ?? 0
    const drift = route?.kind === 'drift'
    return {
      mode, name: route?.name ?? '', status: this.status, objective: this.objective,
      gate: this.gate, gates, lap: Math.min(this.lap, route?.laps ?? 1), laps: route?.laps ?? 1,
      time: this.time, remaining: drift ? Math.max(0, (route?.seconds ?? 0) - this.time) : 0,
      score: Math.round(this.score), combo: this.combo, target: this.target,
      best: mode ? this.best[mode] ?? null : null,
      progress: !route ? 0 : drift ? clamp(this.score / Math.max(1, route.target), 0, 1)
        : clamp((this.lap - 1 + this.gate / gates) / route.laps, 0, 1),
      success: this.success,
    }
  }
  routeFor(mode: RaceMode) { return this.routes[mode] }
  setRoute(mode: RaceMode, route: Partial<RaceRoute>) {
    this.routes[mode] = { ...this.routes[mode], ...route }
    return this.routes[mode]
  }
  start(mode: RaceMode, overrides?: Partial<RaceRoute>, options: RaceOptions = {}): RaceRoute | null {
    const base = this.routes[mode]
    if (!base || !base.points.length) return null
    const opts = { ...this.options, ...options }
    this.abort(true)
    this.payout = opts.payout ?? 0
    const route: RaceRoute = { ...base, ...overrides }
    this.mode = mode; this.route = route
    this.status = 'running'; this.success = false
    this.time = this.gate = this.score = 0
    this.lap = 1; this.combo = 1; this.slip = this.idle = 0; this.splits = []
    this.build(route)
    if (opts.teleport) this.host.teleport?.(route.start.x, route.start.z, route.start.yaw)
    if (opts.vehicles && route.vehicle) {
      this.temp = this.host.offerVehicle?.(route.vehicle,
        route.start.x + Math.sin(route.start.yaw) * 3, route.start.z + Math.cos(route.start.yaw) * 3,
        route.start.yaw) ?? null
    }
    this.host.toast?.(route.kind === 'drift'
      ? `${route.name} · ${route.seconds} s to bank ${route.target} points`
      : `${route.name} · ${route.points.length} gates${route.laps > 1 ? ` · ${route.laps} laps` : ''}`)
    this.refresh()
    return route
  }
  restart(options: RaceOptions = {}) { const mode = this.mode; return mode ? this.start(mode, undefined, options) : null }
  abort(quiet = false) {
    if (this.status === 'running' && !quiet) this.host.toast?.(`${this.route?.name ?? 'Race'} abandoned`)
    this.status = 'idle'; this.mode = null; this.route = null
    this.objective = ''; this.target = null
    this.releaseVehicle(); this.clearVisuals()
  }
  dispose() { this.abort(true); this.group.removeFromParent(); this.views.length = 0 }
  // lateral is sideways velocity in m/s (vx*cos(yaw) - vz*sin(yaw)); speed is m/s.
  tick(dt: number, x: number, z: number, speed: number, lateral = 0) {
    if (this.status !== 'running' || !this.route) return
    const step = clamp(dt, 0, .2)
    this.time += step
    if (this.route.kind === 'drift') this.drift(step, x, z, speed, lateral)
    else this.cross(x, z)
    if (this.status === 'running') this.animate()
    this.refresh()
  }
  private cross(x: number, z: number) {
    const route = this.route!, p = route.points[this.gate]
    if (Math.hypot(x - p.x, z - p.z) > (p.r ?? streetGate)) return
    this.splits.push(this.time); this.gate++
    if (this.gate < route.points.length) return
    this.lap++; this.gate = 0
    if (this.lap > route.laps) { this.finish(); return }
    this.host.toast?.(`Lap ${this.lap} of ${route.laps} · ${clock(this.time)}`)
  }
  private drift(dt: number, x: number, z: number, speed: number, lateral: number) {
    const route = this.route!, v = Math.abs(speed), lat = Math.abs(lateral)
    let nearest = 0, span = Infinity
    for (let i = 0; i < route.points.length; i++) {
      const p = route.points[i], d = (x - p.x) ** 2 + (z - p.z) ** 2
      if (d < span) { span = d; nearest = i }
    }
    this.gate = nearest
    const zone = span <= (route.points[nearest].r ?? driftZone) ** 2
    if (v >= 6 && lat >= 2.2) {
      this.slip += dt; this.idle = 0
      this.combo = 1 + Math.min(4, Math.floor(this.slip / 2.4))
      this.score += lat * v * .15 * this.combo * (zone ? 1.5 : 1) * dt
    } else if ((this.idle += dt) > 1.2) { this.slip = 0; this.combo = 1 }
    if (this.time >= route.seconds) this.finish()
  }
  private finish() {
    const route = this.route!, mode = this.mode
    if (!route || !mode) return
    this.status = 'finished'
    this.success = route.kind === 'drift' ? this.score >= route.target : true
    const score = Math.round(this.score)
    const best = this.best[mode]
    if (this.success && (best === undefined || (route.kind === 'drift' ? score > best : this.time < best)))
      this.best[mode] = route.kind === 'drift' ? score : this.time
    this.releaseVehicle()
    const body = route.kind === 'drift'
      ? `${score} points in ${clock(this.time)} · target ${route.target}${this.success ? '' : ' missed'}`
      : `${this.splits.length} gates${route.laps > 1 ? ` over ${route.laps} laps` : ''} in ${clock(this.time)} · best ${clock(this.best[mode] ?? this.time)}`
    if (this.success && this.payout > 0) this.host.changeCash?.(this.payout)
    this.host.result?.(`${route.name} ${this.success ? 'complete' : 'ended'}`, body, this.success)
    this.refresh()
  }
  private refresh() {
    const route = this.route
    if (!route) { this.objective = ''; this.target = null; return }
    if (this.status === 'finished') {
      this.objective = route.kind === 'drift'
        ? `${route.name} · ${Math.round(this.score)}/${route.target} pts · ${clock(this.time)}`
        : `${route.name} · Finish ${clock(this.time)}`
      this.target = null
      return
    }
    if (route.kind === 'drift') {
      this.objective = `${route.name} · ${clock(Math.max(0, route.seconds - this.time))} left · ${Math.round(this.score)}/${route.target} pts · ×${this.combo}`
    } else {
      const lap = route.laps > 1 ? `Lap ${Math.min(this.lap, route.laps)}/${route.laps} · ` : ''
      this.objective = `${route.name} · ${lap}Gate ${this.gate + 1}/${route.points.length} · ${clock(this.time)}`
    }
    this.target = route.points[this.gate] ?? null
  }
  private releaseVehicle() {
    if (this.temp !== null && this.host.releaseVehicle) this.host.releaseVehicle(this.temp)
    this.temp = null
  }
  private build(route: RaceRoute) {
    this.clearVisuals()
    const color = new THREE.Color(route.color)
    this.group.visible = true
    route.points.forEach((p, i) => {
      const root = new THREE.Group()
      root.position.set(p.x, 0, p.z)
      const next = route.points[i + 1], prev = route.points[i - 1]
      root.rotation.y = next ? Math.atan2(next.x - p.x, next.z - p.z)
        : prev ? Math.atan2(p.x - prev.x, p.z - prev.z) : 0
      const boards: THREE.Material[] = []
      const mat = new THREE.MeshBasicMaterial({ color, toneMapped: false, transparent: true, opacity: .32 })
      const radius = p.r ?? (route.kind === 'drift' ? driftZone : streetGate)
      const floor = new THREE.Mesh(ringGeo, mat)
      floor.rotation.x = -Math.PI / 2; floor.position.y = .09; floor.scale.setScalar(radius)
      root.add(floor)
      if (route.kind === 'gates') {
        const half = Math.max(3.2, radius * .62), height = 3.3
        for (const s of [-1, 1]) {
          const post = new THREE.Mesh(box, mat)
          post.position.set(s * half, height / 2, 0); post.scale.set(.22, height, .22)
          root.add(post)
        }
        const beam = new THREE.Mesh(box, mat)
        beam.position.y = height; beam.scale.set(half * 2 + .45, .18, .18)
        root.add(beam)
        const board = placard(route.name.toUpperCase(),
          i === 0 ? (route.laps > 1 ? 'START / FINISH' : 'GATE 01') : i === route.points.length - 1 ? 'FINISH' : `GATE ${String(i + 1).padStart(2, '0')}`,
          route.color, 4.6, 1.55)
        board.position.y = height + .82; board.material.side = THREE.DoubleSide
        boards.push(board.material)
        root.add(board)
      } else {
        for (let k = 0; k < 6; k++) {
          const a = k / 6 * Math.PI * 2
          const cone = new THREE.Mesh(coneGeo, mat)
          cone.position.set(Math.sin(a) * radius, .7, Math.cos(a) * radius)
          root.add(cone)
        }
      }
      this.group.add(root)
      this.views.push({ root, floor, mat, radius, boards })
    })
    this.animate()
  }
  private animate() {
    const route = this.route
    if (!route) return
    const t = this.time
    for (let i = 0; i < this.views.length; i++) {
      const v = this.views[i], active = i === this.gate
      v.root.visible = active || i === (this.gate + 1) % route.points.length
      v.mat.opacity = active ? .95 : .3
      v.floor.scale.setScalar(v.radius * (active ? 1 + Math.sin(t * 4) * .05 : 1))
    }
    const p = route.points[this.gate]
    if (p) {
      this.pointer.visible = true
      this.pointer.position.set(p.x, 4.3 + Math.sin(t * 3) * .18, p.z)
      this.pointer.rotation.y = t * 1.6
    } else this.pointer.visible = false
  }
  private clearVisuals() {
    this.group.visible = false
    this.pointer.visible = false
    for (const v of this.views) {
      v.mat.dispose()
      for (const m of v.boards) { if (m instanceof THREE.MeshBasicMaterial) m.map?.dispose(); m.dispose() }
      v.root.removeFromParent()
    }
    this.views.length = 0
  }
}
