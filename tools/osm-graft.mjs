#!/usr/bin/env node
/**
 * Builds src/world/osmGraft.ts from the public, OSM-derived extract already in
 * this repository: data/osm/square.json (raw OpenStreetMap
 * main-API read, © OpenStreetMap contributors, ODbL 1.0).
 *
 * The projection is the one published with the former Bentonville Square Racer
 * (see CREDITS.md):
 *   origin 36.372605 N, 94.208448 W, spherical Mercator R = 6378137 m,
 *   x = (lon - lon0) * east, z = (lat0 - lat) * rad      [x east, z south]
 *
 * The racer world is shifted into Ozark: the racer's Square fountain sits at
 * (-1.75, -4.8) and Ozark's fountain sits at (0, 2), so every projected point is
 * translated by (+1.75, +6.8). No rotation, no scale, no mirror.
 *
 * Usage:
 *   node tools/osm-graft.mjs            # print the fit table and connector list
 *   node tools/osm-graft.mjs --write    # regenerate src/world/osmGraft.ts
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const ORIGIN = [36.372605, -94.208448]
const TRANSLATE = [1.75, 6.8]
const HALF = 186
const WINDOW = [-HALF, 2 - HALF, HALF, 2 + HALF]
const MOTOR = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'service'])
const ALIGNED_MAX = 1.25
const DRIFTED_MAX = 5.5
const CORRIDOR = 6
const CONNECT_MAX = 12
const REGISTER_MIN = 0.5
const JUNCTION = 0.6

const rad = (6378137 * Math.PI) / 180
const east = rad * Math.cos((ORIGIN[0] * Math.PI) / 180)
const round2 = (v) => Math.round(v * 100) / 100
const project = (lat, lon) => [round2((lon - ORIGIN[1]) * east + TRANSLATE[0]), round2((ORIGIN[0] - lat) * rad + TRANSLATE[1])]

function metres(tag) {
  const m = String(tag ?? '').match(/^(\d+(?:\.\d+)?)\s*(ft|m|')?$/)
  if (!m) return 0
  return +m[1] * (m[2] === 'ft' || m[2] === "'" ? 0.3048 : 1)
}

function isPromenade(way) {
  const t = way.tags ?? {}
  return t.highway === 'pedestrian' && way.nodes.length > 1
}

function isMotor(way) {
  const t = way.tags ?? {}
  if (!MOTOR.has(t.highway)) return false
  if (t.area === 'yes' || t.tunnel === 'building_passage' || Number(t.layer) < 0) return false
  if (t.motor_vehicle === 'no' || t.access === 'private' || t.access === 'no') return false
  if (t.highway === 'service' && !t.name) return false
  return way.nodes.length > 1
}

/** Liang-Barsky clip of one segment against the window rectangle. */
function clipSegment(a, b) {
  const [xmin, zmin, xmax, zmax] = WINDOW
  const dx = b[0] - a[0]
  const dz = b[1] - a[1]
  let t0 = 0
  let t1 = 1
  for (const [p, q] of [[-dx, a[0] - xmin], [dx, xmax - a[0]], [-dz, a[1] - zmin], [dz, zmax - a[1]]]) {
    if (p === 0) {
      if (q < 0) return null
      continue
    }
    const r = q / p
    if (p < 0) {
      if (r > t1) return null
      if (r > t0) t0 = r
    } else {
      if (r < t0) return null
      if (r < t1) t1 = r
    }
  }
  return [
    [round2(a[0] + t0 * dx), round2(a[1] + t0 * dz)],
    [round2(a[0] + t1 * dx), round2(a[1] + t1 * dz)],
  ]
}

const inside = (p) => p[0] > WINDOW[0] + 1e-6 && p[0] < WINDOW[2] - 1e-6 && p[1] > WINDOW[1] + 1e-6 && p[1] < WINDOW[3] - 1e-6
const span = (pts) => pts.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0)

/** Clip a projected polyline, returning the longest surviving run. */
function clipPolyline(points) {
  const runs = []
  let run = []
  for (let i = 1; i < points.length; i++) {
    const seg = clipSegment(points[i - 1], points[i])
    if (!seg) {
      if (run.length > 1) runs.push(run)
      run = []
      continue
    }
    const [s, e] = seg
    if (!run.length) run = inside(s) ? [s, e] : [e]
    else run.push(e)
    if (!inside(e)) {
      if (run.length > 1) runs.push(run)
      run = []
    }
  }
  if (run.length > 1) runs.push(run)
  if (!runs.length) return null
  return runs.reduce((best, r) => (span(r) > span(best) ? r : best))
}

function nearestOnSeg(p, a, b) {
  const dx = b[0] - a[0]
  const dz = b[1] - a[1]
  const L = dx * dx + dz * dz || 1
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / L))
  return { d: Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dz)), q: [a[0] + t * dx, a[1] + t * dz], t }
}

const { nodes: authoredNodes, edges: authoredEdges } = await import(pathToFileURL(path.join(root, 'src/world/mapData.ts')).href)
const authoredById = new Map(authoredNodes.map((n) => [n.id, n]))
const keyOf = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`)
const streets = authoredEdges
  .filter((e) => e.kind !== 'trail')
  .map((e) => ({ a: [authoredById.get(e.a).x, authoredById.get(e.a).z], b: [authoredById.get(e.b).x, authoredById.get(e.b).z], key: keyOf(e.a, e.b), name: e.name }))

function nearestStreet(p) {
  let best = { d: Infinity }
  for (const s of streets) {
    const n = nearestOnSeg(p, s.a, s.b)
    if (n.d < best.d) best = { d: n.d, q: n.q, key: s.key }
  }
  return best
}

const osm = JSON.parse(fs.readFileSync(path.join(root, 'data/osm/square.json'), 'utf8'))
const osmNodes = new Map()
for (const el of osm.elements) if (el.type === 'node') osmNodes.set(el.id, el)

const ways = []
for (const el of osm.elements) {
  if (el.type !== 'way') continue
  const pedestrian = !isMotor(el) && isPromenade(el)
  if (!pedestrian && !isMotor(el)) continue
  const projected = el.nodes.map((id) => {
    const n = osmNodes.get(id)
    return n ? project(n.lat, n.lon) : null
  })
  if (projected.some((p) => !p)) continue
  const clipped = clipPolyline(projected)
  if (!clipped || clipped.length < 2) continue
  const byCoord = new Map(el.nodes.map((id, k) => [`${projected[k][0]},${projected[k][1]}`, id]))
  const nodeIds = clipped.map((p) => {
    const id = byCoord.get(`${p[0]},${p[1]}`)
    return id === undefined ? `osm:clip:${el.id}:${p[0]}:${p[1]}` : `osm:${id}`
  })
  ways.push({ el, projected, clipped, nodeIds, pedestrian, tags: el.tags ?? {} })
}

// Merge nodes that sit on top of each other so the graft graph really joins at
// intersections even when two OSM ways were split with separate nodes.
const cluster = []
const clusterOf = new Map()
for (const w of ways) {
  w.nodeIds.forEach((id, j) => {
    const p = w.clipped[j]
    let c = cluster.find((c) => Math.hypot(c.x - p[0], c.z - p[1]) <= JUNCTION)
    if (!c) {
      c = { x: p[0], z: p[1], ids: [], ways: new Set() }
      cluster.push(c)
    }
    c.ids.push(id)
    c.ways.add(w.el.id)
    clusterOf.set(id, c)
  })
}
for (const c of cluster) c.rep = [...c.ids].sort()[0]
for (const w of ways) w.nodeIds = w.nodeIds.map((id) => clusterOf.get(id).rep)

/** Resample a polyline every `step` metres (fit statistics use these, not vertices). */
function resample(pts, step = 3) {
  const out = [pts[0]]
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]
    const b = pts[i]
    const len = Math.hypot(b[0] - a[0], b[1] - a[1])
    const n = Math.max(1, Math.round(len / step))
    for (let k = 1; k <= n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n])
  }
  return out
}

/** Distance from p to a polyline. */
function distanceToPolyline(p, pts) {
  let best = Infinity
  for (let i = 1; i < pts.length; i++) best = Math.min(best, nearestOnSeg(p, pts[i - 1], pts[i]).d)
  return best
}

const motorWays = ways.filter((w) => !w.pedestrian)

/** Share of an authored block within CORRIDOR of the clipped OSM motor network. */
const blockCoverage = new Map()
for (const s of streets) {
  const len = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1])
  const steps = Math.max(2, Math.ceil(len / 4))
  let hit = 0
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const p = [s.a[0] + t * (s.b[0] - s.a[0]), s.a[1] + t * (s.b[1] - s.a[1])]
    if (motorWays.some((w) => distanceToPolyline(p, w.clipped) <= CORRIDOR)) hit++
  }
  blockCoverage.set(s.key, hit / (steps + 1))
}

const owner = new Map()
for (const s of streets) {
  if (blockCoverage.get(s.key) < REGISTER_MIN) continue
  let best = null
  for (const w of motorWays) {
    const len = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1])
    const steps = Math.max(2, Math.ceil(len / 4))
    let hit = 0
    for (let i = 0; i <= steps; i++) {
      const t = i / steps
      if (distanceToPolyline([s.a[0] + t * (s.b[0] - s.a[0]), s.a[1] + t * (s.b[1] - s.a[1])], w.clipped) <= CORRIDOR) hit++
    }
    const cov = hit / (steps + 1)
    if (!best || cov > best.cov) best = { way: w, cov }
  }
  if (best) owner.set(s.key, { ...best, block: blockCoverage.get(s.key) })
}

const fits = ways.map((w) => {
  const registers = []
  for (const [key, o] of owner) if (o.way === w) registers.push({ key, coverage: Math.round(o.block * 100) / 100 })
  registers.sort((a, b) => b.coverage - a.coverage)

  const dense = resample(w.clipped)
  let sum = 0
  let near = 0
  for (const p of dense) {
    const n = nearestStreet(p)
    sum += n.d
    if (n.d <= CORRIDOR) near++
  }
  const mean = sum / dense.length
  const share = near / dense.length

  const shift = [0, 0]
  let n = 0
  const anchor = registers.length ? streets.find((x) => x.key === registers[0].key) : null
  for (const p of dense) {
    const q = anchor ? { ...nearestOnSeg(p, anchor.a, anchor.b), d: nearestOnSeg(p, anchor.a, anchor.b).d } : null
    const best = q ? { d: q.d, q: q.q, t: q.t } : { d: Infinity, q: [0, 0], t: 0 }
    if (best.d <= CORRIDOR * 6 && best.t > 0.02 && best.t < 0.98) {
      shift[0] += best.q[0] - p[0]
      shift[1] += best.q[1] - p[1]
      n++
    }
  }
  if (n) {
    shift[0] /= n
    shift[1] /= n
    const m = Math.hypot(shift[0], shift[1])
    if (m > CORRIDOR) {
      shift[0] *= CORRIDOR / m
      shift[1] *= CORRIDOR / m
    }
  }
  const align = [round2(shift[0]), round2(shift[1])]
  const after = dense.map((p) => nearestStreet([p[0] + align[0], p[1] + align[1]]).d)
  const hugs = share >= 0.5 && mean <= DRIFTED_MAX
  const fit = w.pedestrian || !hugs ? 'overlay' : share >= 0.7 && mean <= ALIGNED_MAX && Math.hypot(...align) <= 1.5 ? 'aligned' : 'drifted'
  return {
    keys: fit === 'overlay' ? [] : registers,
    fit,
    align,
    mean: round2(mean),
    max: round2(Math.max(...dense.map((p) => nearestStreet(p).d))),
    after: round2(after.reduce((a, b) => a + b, 0) / after.length),
    share: round2(share),
  }
})

const coordOf = new Map()
ways.forEach((w) => w.clipped.forEach((p, j) => coordOf.set(w.nodeIds[j], p)))

const connectors = []
for (const c of cluster) {
  if (c.ways.size < 2) continue
  let best = null
  for (const n of authoredNodes) {
    const d = Math.hypot(n.x - c.x, n.z - c.z)
    if (!best || d < best.d) best = { id: n.id, d }
  }
  if (best && best.d <= CONNECT_MAX + 1e-9) connectors.push({ a: c.rep, b: best.id, length: round2(best.d), width: 6, limit: 8 })
}
connectors.sort((a, b) => a.length - b.length)

const totalSpan = ways.reduce((s, w) => s + span(w.clipped), 0)
const counts = { aligned: 0, drifted: 0, overlay: 0 }
fits.forEach((f) => counts[f.fit]++)

const table = ways
  .map((w, i) => ({ w, f: fits[i] }))
  .sort((a, b) => a.f.mean - b.f.mean)
  .map(({ w, f }) => ({
    way: w.el.id,
    name: w.tags.name ?? '',
    highway: w.tags.highway,
    pts: w.clipped.length,
    mean: f.mean,
    max: f.max,
    after: f.after,
    shift: f.align.join(','),
    fit: f.fit,
    registers: f.keys.map((r) => `${r.key}@${r.coverage}`).join(' '),
  }))

const inWindow = (p) => p[0] > WINDOW[0] && p[0] < WINDOW[2] && p[1] > WINDOW[1] && p[1] < WINDOW[3]
const unmatched = streets
  .filter((s) => (blockCoverage.get(s.key) ?? 0) < 0.5)
  .filter((s) => inWindow(s.a) || inWindow(s.b) || inWindow([(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2]))
  .map((s) => ({ key: s.key, name: s.name, coverage: round2(blockCoverage.get(s.key) ?? 0) }))
const unmatchedByStreet = [...unmatched.reduce((m, u) => m.set(u.name, [...(m.get(u.name) ?? []), u]), new Map())]
  .map(([name, blocks]) => ({ name, blocks: blocks.length, best: Math.max(...blocks.map((b) => b.coverage)), sample: blocks[0].key }))
  .sort((a, b) => b.blocks - a.blocks)

if (!process.argv.includes('--write')) {
  console.log(`window ±${HALF} m around (0, 2)`)
  console.table(table)
  console.log(`ways ${ways.length}  nodes ${coordOf.size}  connectors ${connectors.length}  span ${round2(totalSpan)} m`)
  for (const c of connectors) console.log(`  ${c.a} -> ${c.b}  ${c.length} m`)
  console.log(`unmatched authored blocks in window: ${unmatched.length} across ${unmatchedByStreet.length} streets`)
  for (const u of unmatchedByStreet) console.log(`  ${String(u.blocks).padStart(2)} blocks  ${u.name.padEnd(34)} best coverage ${u.best}  e.g. ${u.sample}`)
  process.exit(0)
}

const addedEdges = ways.reduce((s, w, i) => s + (fits[i].fit === 'overlay' ? 0 : Math.max(0, w.nodeIds.length - 1)), 0) + connectors.length
const doc = `/**
 * OSM-derived street graft for Ozark After Hours.
 *
 * Data: © OpenStreetMap contributors, ODbL 1.0
 *   https://www.openstreetmap.org/copyright · https://opendatacommons.org/licenses/odbl/1-0/
 * Extract: data/osm/square.json — the raw OSM main-API read retained from
 * the former Bentonville Square Racer. Projection (see CREDITS.md):
 * origin ${ORIGIN[0]} N, ${ORIGIN[1]} W,
 * spherical Mercator R = 6378137 m, x = (lon - lon0) * east, z = (lat0 - lat) * rad.
 * Racer fountain (-1.75, -4.8) -> Ozark fountain (0, 2): translate +${TRANSLATE[0]}, +${TRANSLATE[1]}.
 * No rotation, no scale, no mirror.
 *
 * The graft is additive. It never edits mapData.nodes or mapData.edges, so node
 * ids ('36:36' -> '175:36', ...), named mission routes, road distances, target
 * markers and every old travel path stay byte-identical. What it adds:
 *   • nodes and carriageways following the real OSM centre lines within ±${HALF} m of the Square,
 *   • ${connectors.length} connector edges from real junctions to the nearest existing node,
 *   • registered block centre lines that replace *rendering* only, always ending on authored nodes.
 *
 * fit is the honesty flag:
 *   aligned  real and authored centre lines agree (<= ${ALIGNED_MAX} m mean);
 *   drifted  the authored block is a few metres larger than the real one, so the
 *            OSM line is rigidly aligned and still ends on the authored nodes (partial);
 *   overlay  no authored corridor inside tolerance — reference geometry only,
 *            drawn but never routed, and never connected.
 * A block is registered only when the OSM motor network covers at least ${REGISTER_MIN * 100}% of it within ${CORRIDOR} m.
 * \`GRAFT.unmatched\` lists the authored streets inside the window that do not reach
 * that bar; they keep authored geometry. The east frontage of the Square is the
 * clearest case: OSM maps it as the pedestrian A Street Promenade, so Ozark's
 * motor Main Street there has no real centre line to graft.
 *
 * Wire it in (pure data, nothing in the game imports this yet):
 *   1. render — for each authored street edge e, draw
 *      \`registeredCenterline(e.a, e.b) ?? authored geometry\`. Same endpoints, so
 *      intersections, lane ids and the stress harness never move.
 *   2. reference — \`graftWays\` with fit 'overlay' are real streets Ozark's 72 m
 *      grid does not contain (A and B Street, 2nd Street, Legion Lane, the
 *      promenade). Draw them as a ghost layer only, never as traffic lanes.
 *   3. routing — \`graftEdges()\` returns the authored graph plus ${addedEdges} graft edges and
 *      connectors. Feed it to RoadGraph only behind a flag; the default graph is
 *      untouched, so missions, spawn, traffic and roadDistance stay as shipped.
 *   4. proof — \`verifyGraft()\` runs the 12 contract checks below.
 *
 * Generated by \`node tools/osm-graft.mjs --write\`. Do not hand-edit.
 */
import { edges as authoredEdges, nodes as authoredNodes, roadDistance, type MapEdge, type MapNode, type Point } from './mapData'
`

const q = (s) => `'${String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`
const wayRows = ways
  .map((w, i) => {
    const f = fits[i]
    const t = w.tags
    const width = round2(metres(t.width) || (Number(t.lanes) || (t.highway === 'service' ? 1 : 2)) * 3.25) || 5
    const oneway = t.oneway === 'yes' || t.oneway === '1' || t.junction === 'roundabout' ? 1 : t.oneway === '-1' ? -1 : 0
    const points = w.clipped.map(([x, z]) => `[${x},${z}]`).join(',')
    const regs = f.keys.map((r) => `{key:${q(r.key)},coverage:${r.coverage}}`).join(',')
    return `  {id:'osm:${w.el.id}',source:${q(t.name ?? '')},highway:${q(t.highway)},width:${width},oneway:${oneway},fit:'${f.fit}',align:[${f.align[0]},${f.align[1]}],residual:{mean:${f.mean},max:${f.max},share:${f.share}},after:${f.after},registers:[${regs}],nodes:[${w.nodeIds.map(q).join(',')}],points:[${points}]},`
  })
  .join('\n')
const nodeRows = [...coordOf.entries()]
  .sort((a, b) => a[0].localeCompare(b[0]))
  .map(([id, p]) => `  {id:${q(id)},x:${p[0]},z:${p[1]}},`)
  .join('\n')
const connRows = connectors.map((c) => `  {a:${q(c.a)},b:${q(c.b)},length:${c.length},width:${c.width},limit:${c.limit}},`).join('\n')
const worst = Math.max(...fits.filter((f) => f.fit !== 'overlay').map((f) => f.after))
const unmatchedRows = unmatchedByStreet
  .map((u) => `    { name: ${JSON.stringify(u.name)}, blocks: ${u.blocks}, bestCoverage: ${u.best} },`)
  .join(String.fromCharCode(10))

const data = `
export type GraftFit = 'aligned' | 'drifted' | 'overlay'
export type Point2 = readonly [number, number]

export interface GraftRegistration { readonly key: string; readonly coverage: number }

export interface GraftWay {
  readonly id: string
  readonly source: string
  readonly highway: string
  readonly width: number
  readonly oneway: -1 | 0 | 1
  readonly fit: GraftFit
  readonly align: Point2
  readonly residual: { readonly mean: number; readonly max: number; readonly share: number }
  readonly after: number
  readonly registers: readonly GraftRegistration[]
  readonly nodes: readonly string[]
  readonly points: readonly Point2[]
}

export interface GraftNode { readonly id: string; readonly x: number; readonly z: number }
export interface GraftConnector { readonly a: string; readonly b: string; readonly length: number; readonly width: number; readonly limit: number }

export const GRAFT = {
  attribution: '© OpenStreetMap contributors, ODbL 1.0',
  extract: 'data/osm/square.json',
  originLatLon: [${ORIGIN[0]}, ${ORIGIN[1]}] as Point2,
  translate: [${TRANSLATE[0]}, ${TRANSLATE[1]}] as Point2,
  window: [${WINDOW.join(', ')}] as readonly [number, number, number, number],
  metres: ${round2(totalSpan)},
  ways: { aligned: ${counts.aligned}, drifted: ${counts.drifted}, overlay: ${counts.overlay} },
  worstRegisteredResidual: ${round2(worst)},
  unmatched: [
${unmatchedRows}
  ] as const,
} as const

export const graftWays: readonly GraftWay[] = [
${wayRows}
]

export const graftNodes: readonly GraftNode[] = [
${nodeRows}
]

export const graftConnectors: readonly GraftConnector[] = [
${connRows}
]
`

const fn = `
const osmNodeIndex = new Map(graftNodes.map((n) => [n.id, n]))
const authoredNodeIndex = new Map(authoredNodes.map((n) => [n.id, n]))
const authoredEdgeKeys = new Set(authoredEdges.map((e) => keyOf(e.a, e.b)))

/** Stable key for an undirected authored edge, the form used by \`registers\`. */
export function keyOf(a: string, b: string): string {
  return a < b ? \`\${a}|\${b}\` : \`\${b}|\${a}\`
}

export function osmNode(id: string): GraftNode | undefined {
  return osmNodeIndex.get(id)
}

/**
 * Additive graph: every authored node and edge first, then graft carriageways
 * and connectors. Graft ids are 'osm:…', so nothing collides and nothing is
 * removed; append this to RoadGraph input only if OSM lanes should be drivable.
 */
export function graftEdges(): { nodes: MapNode[]; edges: MapEdge[] } {
  const nodes: MapNode[] = authoredNodes.map((n) => ({ ...n }))
  const edges: MapEdge[] = authoredEdges.map((e) => ({ ...e }))
  const used = new Set<string>()
  for (const w of graftWays) if (w.fit !== 'overlay') for (const id of w.nodes) used.add(id)
  for (const c of graftConnectors) used.add(c.a)
  for (const n of graftNodes) if (used.has(n.id)) nodes.push({ id: n.id, x: n.x, z: n.z })
  for (const w of graftWays) {
    if (w.fit === 'overlay') continue
    for (let i = 1; i < w.nodes.length; i++) {
      const a = osmNodeIndex.get(w.nodes[i - 1])
      const b = osmNodeIndex.get(w.nodes[i])
      if (!a || !b || Math.hypot(b.x - a.x, b.z - a.z) < 0.01) continue
      edges.push({ a: a.id, b: b.id, width: w.width, speed: w.oneway === 0 ? 11 : 13, name: w.source || w.highway, kind: 'street' })
    }
  }
  for (const c of graftConnectors) edges.push({ a: c.a, b: c.b, width: c.width, speed: c.limit, name: 'OSM connector', kind: 'street' })
  return { nodes, edges }
}

export function connectorAt(nodeId: string): GraftConnector | undefined {
  return graftConnectors.find((c) => c.a === nodeId)
}

const cumulative = (pts: readonly Point[]): number[] => {
  const out = [0]
  for (let i = 1; i < pts.length; i++) out.push(out[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z))
  return out
}

function projectOn(pts: readonly Point[], p: { x: number; z: number }) {
  let best = { d: Infinity, t: 0 }
  const total = cumulative(pts)
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]
    const b = pts[i]
    const dx = b.x - a.x
    const dz = b.z - a.z
    const L = dx * dx + dz * dz || 1
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / L))
    const d = Math.hypot(p.x - (a.x + t * dx), p.z - (a.z + t * dz))
    if (d < best.d) best = { d, t: total[i - 1] + t * (total[i] - total[i - 1]) }
  }
  return best
}

/**
 * The real centre line of one authored block, rigidly aligned to the authored
 * grid and terminated exactly on the two authored nodes. Returns null when no OSM
 * way covers at least half the block — notably the east side of the Square,
 * which OSM maps as the pedestrian A Street Promenade while Ozark drives it as
 * Main Street. Null means: keep the authored geometry.
 */
export function registeredCenterline(a: string, b: string): Point[] | null {
  const key = keyOf(a, b)
  const way = graftWays.find((w) => w.fit !== 'overlay' && w.registers.some((r) => r.key === key && r.coverage >= 0.5))
  const from = authoredNodeIndex.get(a)
  const to = authoredNodeIndex.get(b)
  if (!way || !from || !to) return null
  let moved: Point[] = way.points.map(([x, z]) => ({ x: x + way.align[0], z: z + way.align[1] }))
  if (projectOn(moved, to).t < projectOn(moved, from).t) moved = moved.slice().reverse()
  const total = cumulative(moved)
  const lo = projectOn(moved, from).t
  const hi = projectOn(moved, to).t
  const out: Point[] = [{ x: from.x, z: from.z }]
  for (let i = 1; i < moved.length - 1; i++) if (total[i] > lo + 1e-6 && total[i] < hi - 1e-6) out.push(moved[i])
  out.push({ x: to.x, z: to.z })
  return out
}

/** Roadway-edge distance including graft carriageways (mapData.roadDistance rule). */
export function graftRoadDistance(x: number, z: number): number {
  let v = roadDistance(x, z)
  for (const w of graftWays) {
    if (w.fit === 'overlay') continue
    const r = w.width / 2
    for (let i = 1; i < w.points.length; i++) {
      const [ax, az] = w.points[i - 1]
      const [bx, bz] = w.points[i]
      const dx = bx - ax
      const dz = bz - az
      const L = dx * dx + dz * dz || 1
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L))
      v = Math.min(v, Math.hypot(x - ax - t * dx, z - az - t * dz) - r)
    }
  }
  return v
}

export interface GraftCheck { readonly name: string; readonly ok: boolean; readonly detail: string }

/**
 * Contract check for the graft. Run after any mapData edit, because every
 * registration is anchored to authored node ids.
 */
export function verifyGraft(): GraftCheck[] {
  const checks: GraftCheck[] = []
  const add = (name: string, ok: boolean, detail: string) => checks.push({ name, ok, detail })
  const authoredIds = new Set(authoredNodes.map((n) => n.id))

  const stress = authoredEdges.find((e) => e.a === '36:36' && e.b === '175:36')
  add('stress lane 36:36 -> 175:36', !!stress, stress ? \`\${stress.name}, \${stress.width} m, \${stress.speed} m/s\` : 'missing')

  const collisions = graftNodes.filter((n) => authoredIds.has(n.id) || !n.id.startsWith('osm:'))
  add('no graft id collides with authored ids', collisions.length === 0, \`\${graftNodes.length} graft nodes\`)

  const detached = graftConnectors.filter((c) => !authoredIds.has(c.b) || !c.a.startsWith('osm:'))
  const longest = Math.max(0, ...graftConnectors.map((c) => c.length))
  add('connectors land on existing nodes only', detached.length === 0, \`\${graftConnectors.length} connectors\`)
  add('connector length within cap', longest <= 12, \`longest \${longest.toFixed(2)} m <= 12 m\`)

  const targets: [string, number, number][] = [
    ['spawn', 7, 33],
    ['car park', 12, 32.8],
    ['job board', -3, 26],
    ['market', 447, 555.5],
    ['receiver', 147, 169],
    ['shop door', -45.4, 5],
    ['garage door', 147, 175.3],
    ['museum door', 429, -651],
  ]
  const worse = targets.filter(([, x, z]) => graftRoadDistance(x, z) > roadDistance(x, z) + 1e-9)
  add('road distances not made worse', worse.length === 0, \`\${targets.length} targets; spawn \${roadDistance(7, 33).toFixed(2)} m\`)

  const registered = graftWays.filter((w) => w.fit !== 'overlay' && w.registers.length > 0)
  const orphan = registered.filter((w) => w.registers.some((r) => !authoredEdgeKeys.has(r.key)))
  add('registrations name authored edges', orphan.length === 0, \`\${registered.length} registered ways\`)

  const keys = registered.flatMap((w) => w.registers.map((r) => r.key)).filter((k, i, a) => a.indexOf(k) === i)
  const snapped = keys.every((k) => {
    const [a, b] = k.split('|')
    const line = registeredCenterline(a, b)
    if (!line) return false
    const na = authoredNodeIndex.get(a)
    const nb = authoredNodeIndex.get(b)
    return !!na && !!nb && Math.hypot(line[0].x - na.x, line[0].z - na.z) < 1e-9 && Math.hypot(line[line.length - 1].x - nb.x, line[line.length - 1].z - nb.z) < 1e-9
  })
  add('registered centre lines end on authored nodes', snapped, \`\${keys.length} block lines\`)

  const stressLine = registeredCenterline('36:36', '175:36')
  add('stress block has an OSM centre line', !!stressLine, stressLine ? \`\${stressLine.length} points, ends on 36:36 and 175:36\` : 'falls back to authored geometry')

  const merged = graftEdges()
  const keptNodes = authoredNodes.every((n, i) => merged.nodes[i].id === n.id && merged.nodes[i].x === n.x && merged.nodes[i].z === n.z)
  const keptEdges = authoredEdges.every((e, i) => {
    const g = merged.edges[i]
    return g.a === e.a && g.b === e.b && g.name === e.name && g.width === e.width && g.speed === e.speed && g.kind === e.kind
  })
  add('authored nodes preserved in graph', keptNodes, \`\${authoredNodes.length} nodes in original order\`)
  add('authored edges preserved in graph', keptEdges, \`\${authoredEdges.length} edges in original order\`)
  add('trail edges still present', authoredEdges.filter((e) => e.kind === 'trail').length > 0, \`\${authoredEdges.filter((e) => e.kind === 'trail').length} trail edges\`)

  const expected = graftWays.filter((w) => w.fit !== 'overlay').reduce((s, w) => s + Math.max(0, w.nodes.length - 1), 0) + graftConnectors.length
  const added = merged.edges.length - authoredEdges.length
  add('graph growth matches the table', added === expected, \`+\${added} edges, authored \${authoredEdges.length} kept\`)

  return checks
}
`

fs.writeFileSync(path.join(root, 'src/world/osmGraft.ts'), doc + data + fn)
console.log(`wrote src/world/osmGraft.ts — ${ways.length} ways, ${coordOf.size} nodes, ${connectors.length} connectors, ${round2(totalSpan)} m`)
