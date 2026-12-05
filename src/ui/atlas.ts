import { nodes, edges, buildings, landmarks, districts, trailCenterline } from '../world/mapData'
import { registeredCenterline } from '../world/osmGraft'

type Point = { x: number; z: number }
type Person = Point & { yaw: number; target: Point | null; missions?: (Point & { name?: string })[] }
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))

export class Atlas {
  private sheet = document.createElement('canvas')
  private left = 0
  private top = 0
  private span = 1
  private zoom = 1
  private center = { x: 0, z: 0 }
  private px = 1
  private waypoint: Point | null = null
  private drag: { x: number; y: number; cx: number; cz: number; moved: boolean } | null = null
  private state?: Person
  private miniX = Infinity
  private miniZ = Infinity
  private miniYaw = Infinity
  private miniTX = Infinity
  private miniTZ = Infinity
  private miniWaypoint: Point | null = null
  constructor(private mini: HTMLCanvasElement, private full: HTMLCanvasElement, private notify: (text: string) => void) {
    const pts = [...nodes, ...landmarks]
    const xs = pts.map(p => p.x), zs = pts.map(p => p.z)
    const l = Math.min(-50, ...xs), r = Math.max(50, ...xs), t = Math.min(-50, ...zs), b = Math.max(50, ...zs)
    this.span = Math.max(r - l, b - t) + 140
    this.left = (l + r - this.span) / 2; this.top = (t + b - this.span) / 2
    this.reset(); this.build()
    full.addEventListener('pointerdown', e => {
      if (e.button !== 0) return
      full.setPointerCapture(e.pointerId)
      this.drag = { x: e.clientX, y: e.clientY, cx: this.center.x, cz: this.center.z, moved: false }
    })
    full.addEventListener('pointermove', e => {
      const d = this.drag
      if (!d) return
      const dx = e.clientX - d.x, dy = e.clientY - d.y
      if (Math.hypot(dx, dy) < 4 && !d.moved) return
      d.moved = true
      this.center = { x: clamp(d.cx - dx / this.px, this.left, this.left + this.span), z: clamp(d.cz - dy / this.px, this.top, this.top + this.span) }
      this.render(true)
    })
    full.addEventListener('pointerup', e => {
      const d = this.drag; this.drag = null
      if (!d || d.moved) return
      const box = full.getBoundingClientRect()
      const p = { x: this.center.x + (e.clientX - box.left - box.width / 2) / this.px, z: this.center.z + (e.clientY - box.top - box.height / 2) / this.px }
      if (p.x < this.left || p.x > this.left + this.span || p.z < this.top || p.z > this.top + this.span) return
      const clear = this.waypoint && Math.hypot(this.waypoint.x - p.x, this.waypoint.z - p.z) * this.px < 16
      this.waypoint = clear ? null : p; this.notify(clear ? 'Waypoint cleared.' : 'Waypoint marked on your map.'); this.render(true)
    })
    full.addEventListener('pointercancel', () => { this.drag = null })
    full.addEventListener('wheel', e => { e.preventDefault(); this.scale(e.deltaY < 0 ? 1.25 : .8) }, { passive: false })
    new ResizeObserver(() => { if (full.clientWidth) this.render(true) }).observe(full)
  }
  private build() {
    const size = 2304
    this.sheet.width = this.sheet.height = size
    const c = this.sheet.getContext('2d')!
    const k = size / this.span
    c.fillStyle = '#2c4239'; c.fillRect(0, 0, size, size)
    c.setTransform(k, 0, 0, k, -this.left * k, -this.top * k)
    c.strokeStyle = '#384d41'; c.lineWidth = 1.5 / k;c.beginPath()
    for (let i = Math.floor(this.left / 150) * 150; i <= this.left + this.span; i += 150) { c.moveTo(i, this.top); c.lineTo(i, this.top + this.span) }
    for (let i = Math.floor(this.top / 150) * 150; i <= this.top + this.span; i += 150) { c.moveTo(this.left, i); c.lineTo(this.left + this.span, i) }
    c.stroke()
    for (const region of districts.filter(d => /preserve|gardens|crystal bridges/i.test(d.name))) {
      c.beginPath(); region.poly.forEach((p, i) => i ? c.lineTo(p.x, p.z) : c.moveTo(p.x, p.z)); c.closePath()
      c.fillStyle = '#344e3d'; c.fill(); c.strokeStyle = '#4a634c'; c.lineWidth = 2; c.stroke()
    }
    for (const [wx, wz, rx, rz] of [[329,-751,156.5,108.5],[-416,-1490,198.5,175],[0,2,3.73,3.73]]) {
      c.beginPath(); c.ellipse(wx, wz, rx, rz, 0, 0, Math.PI * 2); c.fillStyle = '#38605e'; c.fill(); c.strokeStyle = '#75908a'; c.lineWidth = 2; c.stroke()
    }
    for (const b of buildings) {
      c.fillStyle = b.h >= 8 ? '#637464' : '#465b4d'; c.fillRect(b.x - b.w / 2, b.z - b.d / 2, b.w, b.d)
    }
    const byId = new Map(nodes.map(n => [n.id, n]))
    c.lineCap = c.lineJoin = 'round'
    for (const kind of ['street', 'trail', 'highway'] as const) {
      c.strokeStyle = { street: '#a7aa90', trail: '#8bb778', highway: '#ddaa73' }[kind]
      c.setLineDash(kind === 'trail' ? [10, 5] : [])
      for (const e of edges) {
        if (e.kind !== kind) continue
        const a = byId.get(e.a), b = byId.get(e.b)
        if (!a || !b) continue
        const line=(kind==='street'?registeredCenterline(e.a,e.b):kind==='trail'?trailCenterline(e):null)??[a,b]
        c.lineWidth = Math.max(kind === 'trail' ? 3 : 5, e.width * .8); c.beginPath(); c.moveTo(line[0].x,line[0].z)
        for(const p of line.slice(1))c.lineTo(p.x,p.z)
        c.stroke()
      }
    }
  }
  reset() { this.zoom = 1; this.center = { x: this.left + this.span / 2, z: this.top + this.span / 2 } }
  scale(v: number) { this.zoom = clamp(this.zoom * v, .85, 12); this.render(true) }
  locate() { if (this.state) { this.center = { x: this.state.x, z: this.state.z }; this.zoom = 4; this.render(true) } }
  markContract(p: Point & {name: string}) {
    this.center = { x: p.x, z: p.z }; this.waypoint = { ...this.center }; this.zoom = 4
    this.notify(`${p.name} marked on your map.`); this.render(true)
  }
  update(s: Person, full: boolean) { this.state = s; this.render(full) }
  render(full: boolean) {
    const el = full ? this.full : this.mini, w = el.clientWidth, h = el.clientHeight
    if (!w || !h) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const resized = el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)
    if (resized) { el.width = Math.round(w * dpr); el.height = Math.round(h * dpr) }
    const c = el.getContext('2d')!, s = this.state, cx = full ? this.center.x : s?.x ?? 0, cz = full ? this.center.z : s?.z ?? 0
    const yaw = s?.yaw ?? 0
    if (!full) {
      const tx = s?.target?.x ?? Infinity, tz = s?.target?.z ?? Infinity
      if (!resized && Math.abs(cx-this.miniX)<.45 && Math.abs(cz-this.miniZ)<.45 && Math.abs(yaw-this.miniYaw)<.018 && tx===this.miniTX && tz===this.miniTZ && this.miniWaypoint===this.waypoint) return
      this.miniX=cx; this.miniZ=cz; this.miniYaw=yaw; this.miniTX=tx; this.miniTZ=tz; this.miniWaypoint=this.waypoint
    }
    const k = full ? (Math.min(w, h) / this.span) * this.zoom : w / 240
    if (full) this.px = k
    const bearing=full?0:-Math.PI+yaw, cb=Math.cos(bearing), sb=Math.sin(bearing)
    const x = (a: number,b: number) => w / 2 + ((a - cx)*cb-(b - cz)*sb) * k
    const y = (a: number,b: number) => h / 2 + ((a - cx)*sb+(b - cz)*cb) * k
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.fillStyle = '#273d34'; c.fillRect(0, 0, w, h)
    c.save(); c.translate(w/2,h/2); c.rotate(bearing)
    c.drawImage(this.sheet, (this.left-cx)*k, (this.top-cz)*k, this.span * k, this.span * k)
    c.restore()
    const used: { l: number; t: number; r: number; b: number }[] = []
    if (full) {
      c.font = '600 11px Arial'; c.textBaseline = 'middle'
      for (const p of landmarks) {
        const ax = x(p.x,p.z), ay = y(p.x,p.z), tw = c.measureText(p.name).width
        if (ax < 0 || ax > w || ay < 0 || ay > h) continue
        c.fillStyle = '#ddd9b6'; c.fillRect(ax - 1.5, ay - 1.5, 3, 3)
        const tx = ax + tw + 12 < w ? ax + 6 : ax - tw - 8
        if (used.some(r => tx < r.r && tx + tw > r.l && ay - 7 < r.b && ay + 7 > r.t)) continue
        c.fillStyle = '#233a31e8'; c.fillRect(tx - 3, ay - 8, tw + 6, 16)
        c.fillStyle = '#f1edcf'; c.fillText(p.name, tx, ay); used.push({ l: tx - 5, r: tx + tw + 6, t: ay - 10, b: ay + 10 })
      }
    }
    const mark = (p: Point, color: string, r: number, anchor: boolean) => {
      let ax = x(p.x,p.z), ay = y(p.x,p.z)
      if (anchor && !full) { const dx = ax - w / 2, dy = ay - h / 2, t = Math.min(1, (w / 2 - 7) / Math.max(1, Math.abs(dx)), (h / 2 - 7) / Math.max(1, Math.abs(dy))); ax = w / 2 + dx * t; ay = h / 2 + dy * t }
      c.save(); c.translate(ax, ay); c.rotate(Math.PI / 4); c.fillStyle = color; c.strokeStyle = '#172f28'; c.lineWidth = 2; c.fillRect(-r, -r, r * 2, r * 2); c.strokeRect(-r, -r, r * 2, r * 2); c.restore()
    }
    for (const p of s?.missions ?? []) mark(p, '#ffad68', 3.5, false)
    if (this.waypoint) mark(this.waypoint, '#85dfd5', 4, true)
    if (s?.target) mark(s.target, '#ffad68', 5, true)
    if (s) {
      c.save(); c.translate(x(s.x,s.z), y(s.x,s.z)); c.rotate(full ? Math.PI - s.yaw : 0)
      c.fillStyle = '#fff5ce'; c.strokeStyle = '#1b302a'; c.lineWidth = 2; c.beginPath(); c.moveTo(0, -9); c.lineTo(6, 7); c.lineTo(0, 4); c.lineTo(-6, 7); c.closePath(); c.fill(); c.stroke(); c.restore()
    }
    if (full) {
      c.fillStyle = '#e1dfc1'; c.textAlign = 'right'; c.font = '11px Consolas, monospace'; c.fillText('↑ N', w - 13, 19)
      const meters = 100 * k < w / 10 ? 250 : 100, len = meters * k, right = w - 13
      c.fillRect(right - len, h - 11, len, 2); c.fillText(`${meters} m`, right, h - 21); c.textAlign = 'left'
    } else {
      c.fillStyle='#fff5ce'; c.font='600 10px Consolas, monospace'; c.textAlign='center'
      c.fillText('N',w/2+sb*(w/2-13),h/2-cb*(h/2-13))
    }
  }
}
