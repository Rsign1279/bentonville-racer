#!/usr/bin/env node
// Closed-loop event verification: drives the real game through browser input.
// Reads only window.__racer.debug() (plus the HUD status text); never warps or mutates game state.
import {readFileSync, mkdirSync, writeFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {launch, observe, url as defaultUrl} from './browser.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const prefix = `--${name}=`;
  const inline = args.find((a) => a.startsWith(prefix));
  if (inline) return inline.slice(prefix.length) || fallback;
  const at = args.indexOf(`--${name}`);
  return at >= 0 && args[at + 1] && !args[at + 1].startsWith('--') ? args[at + 1] : fallback;
};
const flag = (name) => args.includes(`--${name}`);
const list = (name, fallback) => {
  const value = option(name, null);
  return value ? value.split(',').map((s) => s.trim()).filter(Boolean) : fallback;
};

const baseUrl = option('url', process.env.VERIFY_URL || defaultUrl);
const inputs = list('input', ['gamepad', 'keyboard']);
const events = list('events', ['sprint', 'circuit', 'drift']);
const outPath = resolve(option('out', 'artifacts/races.json'));
const shotDir = resolve(option('shots', 'artifacts/races'));
const tickMs = Number(option('tick', '0')) || 0;
const verbose = flag('verbose');
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const clamp = (n, lo = -1, hi = 1) => Math.max(lo, Math.min(hi, n));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// Route comes from the game source so the harness cannot drift from the shipped course.
export function readRoute(raceSource = readFileSync(resolve(here, '../src/race.ts'), 'utf8')) {
  const route = JSON.parse(raceSource.match(/const route=(\[.*?\]);/s)[1]);
  const tail = raceSource.match(/const sprint=\[\.\.\.route\.slice\(1,9\),(.+?)\];/)[1];
  return {route, sprint: [...route.slice(1, 9), ...JSON.parse(`[${tail}]`)]};
}

const TURN = (a, b, c) => {
  const ax = b[0] - a[0], az = b[1] - a[1], bx = c[0] - b[0], bz = c[1] - b[1];
  const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
  if (!la || !lb) return 0;
  return Math.acos(clamp((ax * bx + az * bz) / (la * lb), -1, 1));
};

// One pilot shared by both input paths. It estimates heading from motion because the
// shipped debug pose has no yaw yet; it adopts debug.yaw automatically if a build adds it.
class Pilot {
  constructor({nodes, mode, start, top, keyboard}) {
    this.nodes = nodes;
    this.mode = mode;
    this.start = start;
    this.top = top;
    this.keyboard = keyboard;
    this.heading = Math.PI / 2;
    this.px = null;
    this.pz = null;
    this.pwmPhase = 0;
    this.lastSteer = 0;
    this.yawTrust = 0;
    this.stuckSince = null;
    this.reverseUntil = -1;
    this.stuckEvents = [];
    this.driftBox = [-2, 34, -14, 26];
  }

  prevOf(i) {
    if (i > 0) return this.nodes[i - 1];
    return this.mode === 'circuit' ? this.nodes[this.nodes.length - 1] : this.start;
  }

  nextOf(i) {
    if (i + 1 < this.nodes.length) return this.nodes[i + 1];
    return this.mode === 'circuit' ? this.nodes[0] : null;
  }

  updateHeading(d) {
    if (d.yaw !== undefined && Number.isFinite(d.yaw)) {
      const motion = Math.atan2(d.x - (this.px ?? d.x - Math.sin(this.heading)), d.z - (this.pz ?? d.z - Math.cos(this.heading)));
      this.yawTrust = Math.abs(wrap(d.yaw - motion)) < 0.6 ? Math.min(1, this.yawTrust + 0.05) : 0;
      if (this.yawTrust > 0.4) this.heading = d.yaw;
    }
    if (this.px === null) { this.px = d.x; this.pz = d.z; return; }
    const dx = d.x - this.px, dz = d.z - this.pz, moved = Math.hypot(dx, dz);
    this.px = d.x; this.pz = d.z;
    if (moved > 0.02 && d.speed > 0.9) {
      const raw = Math.atan2(dx, dz);
      if (this.yawTrust < 0.4) this.heading = wrap(this.heading + wrap(raw - this.heading) * 0.34);
    }
  }

  drift(d) {
    // The start street runs east into open ground past downtown; drift there in a loose loop.
    const inField = d.x >= this.driftBox[0] && d.x <= this.driftBox[1] && d.z >= this.driftBox[2] && d.z <= this.driftBox[3];
    let steer = 0, throttle = 1, brake = 0, handbrake = false, nitro = false;
    if (d.x < 2) {
      steer = 0.02; // launch straight east out of the start line
    } else if (!inField) {
      const err = wrap(Math.atan2(16 - d.x, 8 - d.z) - this.heading);
      steer = clamp(err * 1.4);
      if (d.speed > 12) throttle = 0.2;
    } else {
      steer = 1; // right-hand donut
      handbrake = d.speed > 8;
      if (d.speed < 6) { handbrake = false; throttle = 1; }
      if (d.speed > 18) throttle = 0.15;
      if (d.speed > 24) { throttle = 0; brake = 0.35; }
    }
    this.lastSteer = steer;
    return {steer, throttle, brake, handbrake, nitro};
  }

  update(d) {
    this.updateHeading(d);
    if (d.race.countdown === 0 && d.race.elapsed > 1 && d.speed < 0.4 && this.reverseUntil < d.race.elapsed) {
      this.stuckSince = this.stuckSince ?? d.race.elapsed;
      if (d.race.elapsed - this.stuckSince > 0.9) {
        this.reverseUntil = d.race.elapsed + 1.4;
        this.stuckSince = null;
        this.stuckEvents.push({t: +d.race.elapsed.toFixed(2), x: +d.x.toFixed(1), z: +d.z.toFixed(1), index: d.race.index, lap: d.race.lap});
      }
    } else if (d.speed > 1) this.stuckSince = null;
    if (this.reverseUntil > d.race.elapsed) return {steer: -Math.sign(this.lastSteer || 1) * 0.5, throttle: 0, brake: 1, handbrake: false, nitro: false};
    if (this.mode === 'drift') return this.drift(d);

    const i = Math.max(0, Math.min(this.nodes.length - 1, d.race.index));
    const target = this.nodes[i];
    const dx = target[0] - d.x, dz = target[1] - d.z;
    const dist = Math.hypot(dx, dz);
    const desired = Math.atan2(dx, dz);
    const err = wrap(desired - this.heading);
    let steer = clamp(err * (this.keyboard ? 2.0 : 2.6));
    const angle = TURN(this.prevOf(i), target, this.nextOf(i) ?? target);
    // Corner speed from the turn the target demands; brake distance solves v^2 = vc^2 + 2ad.
    const vc = Math.max(this.keyboard ? 7.5 : 9, (this.keyboard ? 30 : 34) - 13 * angle);
    let vGoal = Math.min(this.top, Math.sqrt(vc * vc + 2 * 7.2 * Math.max(0, dist - 1.5)));
    // Look through to the corner after the target when it sits close behind it.
    const after = this.nextOf(i);
    if (after) {
      const next2 = this.nextOf((i + 1) % this.nodes.length);
      const angle2 = TURN(target, after, next2 ?? after);
      const vc2 = Math.max(this.keyboard ? 7.5 : 9, (this.keyboard ? 30 : 34) - 13 * angle2);
      const dist2 = dist + Math.hypot(after[0] - target[0], after[1] - target[1]);
      vGoal = Math.min(vGoal, Math.sqrt(vc2 * vc2 + 2 * 7.2 * Math.max(0, dist2 - 1.5)));
    }
    if (Math.abs(err) > 0.55) vGoal = Math.min(vGoal, Math.max(7.5, vc + 3));
    let throttle = 0, brake = 0, nitro = false;
    if (d.speed < vGoal - 0.6) throttle = 1;
    else if (d.speed > vGoal + 1.4) brake = 1;
    else throttle = 0.12;
    if (Math.abs(err) > 0.9 && d.speed > 8) { throttle = 0; brake = Math.min(1, brake + 0.5); }
    if (throttle > 0.7 && Math.abs(err) < 0.09 && dist > 70 && d.speed > 11) nitro = true;
    this.lastSteer = steer;
    return {steer, throttle, brake, handbrake: false, nitro};
  }
}

const EVENT_CONFIG = (route, sprint) => ({
  sprint: {nodes: sprint, start: route[0], top: 37, limit: 110, gates: 10, kind: 'time'},
  circuit: {nodes: route.slice(1), start: route[0], top: 35, limit: 180, gates: 20, kind: 'time'},
  drift: {nodes: [], start: route[0], top: 24, limit: 95, gates: 0, kind: 'drift'},
});

async function selectEvent(page, mode) {
  await page.keyboard.press('p');
  await page.waitForSelector('[data-ui="pause"]:not([hidden])', {timeout: 5000});
  await page.selectOption('[data-ui="event"]', mode);
  await page.click('[data-ui="resume"]');
}

async function installPad(page) {
  await page.addInitScript(() => {
    const pad = {index: 0, id: 'Xbox Wireless Controller (standard gamepad mock)', mapping: 'standard', connected: true, timestamp: 0, axes: [0, 0, 0, 0], buttons: []};
    for (let i = 0; i < 17; i += 1) pad.buttons.push({pressed: false, touched: false, value: 0});
    window.__padMock = pad;
    navigator.getGamepads = () => { pad.timestamp = performance.now(); return [pad]; };
  });
}

const applyPad = (page, c) => page.evaluate((c) => {
  const p = window.__padMock;
  p.axes[0] = c.steer;
  p.buttons[7].value = c.throttle; p.buttons[7].pressed = c.throttle > 0.5;
  p.buttons[6].value = c.brake; p.buttons[6].pressed = c.brake > 0.5;
  p.buttons[0].value = c.handbrake ? 1 : 0; p.buttons[0].pressed = !!c.handbrake;
  p.buttons[2].value = c.nitro ? 1 : 0; p.buttons[2].pressed = !!c.nitro;
  p.timestamp = performance.now();
}, c);

const KEY = {left: 'ArrowLeft', right: 'ArrowRight', throttle: 'ArrowUp', brake: 'ArrowDown', handbrake: 'Space', nitro: 'Shift'};

class Keys {
  constructor(page) { this.page = page; this.down = new Set(); }
  async set(name, on) {
    if (on === this.down.has(name)) return;
    if (on) { this.down.add(name); await this.page.keyboard.down(KEY[name]); }
    else { this.down.delete(name); await this.page.keyboard.up(KEY[name]); }
  }
  async apply(c) {
    await this.set('throttle', c.throttle > 0.45);
    await this.set('brake', c.brake > 0.45);
    await this.set('handbrake', !!c.handbrake);
    await this.set('nitro', !!c.nitro);
    // Pulse-width steering turns the digital keys into something close to the analog axis.
    const duty = clamp(c.steer);
    this.pwmPhase = (this.pwmPhase + 0.25) % 1;
    const on = Math.abs(duty) > 0.05 && this.pwmPhase < Math.abs(duty);
    await this.set('right', on && duty > 0);
    await this.set('left', on && duty < 0);
  }
  async release() {
    for (const name of [...this.down]) await this.set(name, false);
  }
}

function summarise({mode, input, cfg, debug, samples, gates, startedAt, finishedAt, statusText, wallMs}) {
  const last = samples[samples.length - 1] ?? {};
  const race = debug?.race ?? {};
  const passed = gates.filter((g) => g.pass).length;
  return {
    mode, input,
    finished: !!race.finished,
    elapsedSeconds: race.finished && cfg.kind === 'time' ? Number(race.elapsed.toFixed(3)) : null,
    points: cfg.kind === 'drift' ? Math.floor(race.points ?? 0) : null,
    lap: race.lap ?? null,
    index: race.index ?? null,
    gatesPassed: passed,
    gatesExpected: cfg.gates,
    allGates: passed === cfg.gates && !!race.finished,
    checks: mode === 'circuit' ? `${Math.max(0, passed - 10)}/10 on lap 2` : undefined,
    statusText,
    wallSeconds: Number(((finishedAt ?? Date.now()) - startedAt) / 1000),
    durationMs: wallMs,
    topSpeedMs: samples.reduce((m, s) => Math.max(m, s.speed ?? 0), 0),
    pathLengthM: samples.reduce((sum, s, i) => i ? sum + Math.hypot(s.x - samples[i - 1].x, s.z - samples[i - 1].z) : 0, 0),
    samples: samples.length,
    maxChain: samples.reduce((m, s) => Math.max(m, s.chain ?? 0), 0),
    last: last ? {x: +last.x.toFixed(1), z: +last.z.toFixed(1), speed: +last.speed.toFixed(1)} : null
  };
}

async function runEvent(page, mode, input, cfg, route, counters) {
  const startedAt = Date.now();
  if (input === 'gamepad') await page.evaluate(() => { const p = window.__padMock; if (p) { p.axes[0] = 0; for (const b of p.buttons) { b.pressed = false; b.value = 0; } } });
  await selectEvent(page, mode);
  const pilot = new Pilot({...cfg, mode, keyboard: input === 'keyboard'});
  const keys = input === 'keyboard' ? new Keys(page) : null;
  const samples = [], gates = [];
  let prevIndex = 0, prevLap = 1, debug = null, finishedAt = null, statusText = '';
  const deadline = Date.now() + cfg.limit * 1000;
  let nextSample = 0;
  while (Date.now() < deadline) {
    let d, hud = '';
    try { ({d, hud} = await page.evaluate(() => ({d: window.__racer.debug(), hud: document.querySelector('[data-ui="run"]')?.textContent ?? ''}))); }
    catch (error) { counters.error = String(error); break; }
    debug = d;
    if (d.race.index !== prevIndex || d.race.lap !== prevLap) {
      const advance = d.race.index === prevIndex + 1 || (d.race.index === 0 && d.race.lap === prevLap + 1);
      gates.push({t: +d.race.elapsed.toFixed(2), index: d.race.index, lap: d.race.lap, pass: !!advance, x: +d.x.toFixed(1), z: +d.z.toFixed(1)});
      prevIndex = d.race.index; prevLap = d.race.lap;
    }
    if (Date.now() >= nextSample) {
      nextSample = Date.now() + 100;
      const chain = Number((hud.match(/\+ (\d+) pts/) || [])[1] || 0);
      samples.push({t: +d.race.elapsed.toFixed(2), x: d.x, z: d.z, speed: +d.speed.toFixed(2), index: d.race.index, lap: d.race.lap, points: +d.race.points.toFixed(1), chain, hud});
    }
    if (d.race.finished) { finishedAt = Date.now(); break; }
    const cmd = pilot.update(d);
    if (keys) await keys.apply(cmd); else await applyPad(page, cmd);
    if (verbose && samples.length % 20 === 0) process.stderr.write(`\r${mode} ${input} ${d.race.elapsed.toFixed(1)}s ${d.speed.toFixed(1)}m/s i${d.race.index} L${d.race.lap}   `);
    await sleep(tickMs || (input === 'keyboard' ? 30 : 18));
  }
  if (keys) await keys.release();
  if (input === 'gamepad') await applyPad(page, {steer: 0, throttle: 0, brake: 0, handbrake: false, nitro: false});
  if (verbose) process.stderr.write('\n');
  statusText = await page.evaluate(() => document.querySelector('[data-ui="run"]')?.textContent ?? '').catch(() => '');
  const wallMs = Date.now() - startedAt;
  let shot = null;
  if (debug?.race.finished) {
    mkdirSync(shotDir, {recursive: true});
    shot = resolve(shotDir, `${mode}-${input}.png`);
    await page.screenshot({path: shot}).catch(() => { shot = null; });
  }
  return {...summarise({mode, input, cfg, debug, samples, gates, startedAt, finishedAt, statusText, wallMs}), gates, stuckEvents: pilot.stuckEvents, screenshot: shot};
}

async function main() {
  const {route, sprint} = readRoute();
  const configs = EVENT_CONFIG(route, sprint);
  for (const event of events) if (!configs[event]) throw new Error(`unknown event ${event}`);
  for (const input of inputs) if (!['gamepad', 'keyboard'].includes(input)) throw new Error(`unknown input ${input}`);

  const browser = await launch();
  const report = {url: baseUrl, startedAt: new Date().toISOString(), route: route.map(([x, z]) => [x, z]), inputs: {}, results: [], errors: [], externalRequests: [], httpErrors: [], requests: {total: 0}, routePoints: route.length, sprintPoints: sprint.length};
  try {
    for (const input of inputs) {
      const page = await browser.newPage({viewport: {width: 1280, height: 800}});
      const obs = observe(page);
      const requests = [];
      page.on('request', (request) => { requests.push(request.url()); });
      if (input === 'gamepad') await installPad(page);
      await page.goto(`${baseUrl}/`, {waitUntil: 'domcontentloaded'});
      await page.getByRole('button', {name: 'Start driving'}).click();
      await page.waitForFunction(() => window.__racer?.debug().ticks > 25, null, {timeout: 30000});
      const check = await page.evaluate(() => ({race: window.__racer.debug().race, scheme: window.__racer.debug().input.scheme}));
      if (!check.race) throw new Error('debug().race missing from the served build; rebuild the preview before running');
      report.build = {raceDebug: true, schemeAtLoad: check.scheme};
      for (const mode of events) {
        const result = await runEvent(page, mode, input, configs[mode], route, report);
        report.results.push(result);
        console.log(`${input.padEnd(8)} ${mode.padEnd(8)} finished=${String(result.finished).padEnd(5)} ${result.elapsedSeconds !== null ? `${result.elapsedSeconds.toFixed(2)}s` : `${result.points ?? 0} pts`} gates=${result.gatesPassed}/${result.gatesExpected} wall=${result.wallSeconds.toFixed(1)}s`);
      }
      report.inputs[input] = {scheme: await page.evaluate(() => window.__racer.debug().input.scheme).catch(() => null), requests: requests.length};
      report.errors.push(...obs.errors);
      report.externalRequests.push(...obs.external);
      report.httpErrors.push(...obs.httpErrors);
      report.requests.total += requests.length;
      await page.close();
    }
  } finally {
    await Promise.race([browser.close(), sleep(8000)]).catch(() => {});
  }
  report.finishedAt = new Date().toISOString();
  mkdirSync(dirname(outPath), {recursive: true});
  writeFileSync(outPath, JSON.stringify(report, null, 2));
  const bad = report.results.filter((r) => !r.finished || (r.gatesExpected && !r.allGates));
  console.log(`\n${bad.length ? 'INCOMPLETE' : 'ALL EVENTS FINISHED'} · ${report.results.length} runs · errors ${report.errors.length} · http>=400 ${report.httpErrors.length} · external ${report.externalRequests.length}`);
  console.log(`Wrote ${outPath}`);
  process.exit(bad.length ? 1 : 0);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(error); process.exit(1); });
}
