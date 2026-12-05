// Ozark remaster races — headless harness for src/systems/remasterRaces.ts
// Serves the module through the project's Vite dev server, drives all three modes
// with a stub host, and renders one checkpoint screenshot per mode.
//
//   node tools/ozark-races.mjs            (starts vite on 127.0.0.1:5173 if idle)
//   DEV_URL=http://127.0.0.1:5173 node tools/ozark-races.mjs
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const root = resolve(import.meta.dirname, '..');
const out = resolve(root, 'artifacts/ozark-races');
const dev = process.env.DEV_URL || 'http://127.0.0.1:5173';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ready = async url => { try { return (await fetch(url, { signal: AbortSignal.timeout(800) })).ok } catch { return false } };

await mkdir(out, { recursive: true });
const pageUrl = `${dev}/artifacts/ozark-races/races.html`;
await writeFile(resolve(out, 'races.html'), `<!doctype html><html><head><meta charset="utf-8"><title>races harness</title>
<style>html,body{margin:0;height:100%;background:#0b1418;overflow:hidden}canvas{display:block;width:100%;height:100%}</style></head>
<body><script type="module">
import * as THREE from 'three';
import { Races, raceModes, defaultRoutes, modeName, clock } from '/src/systems/remasterRaces.ts';
window.__racesTest = { THREE, Races, raceModes, defaultRoutes, modeName, clock };
window.__racesReady = true;
</script></body></html>`);

let server;
if (!await ready(dev)) {
  server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', new URL(dev).port, '--strictPort'], { cwd: root, stdio: 'ignore', windowsHide: true });
  for (let i = 0; i < 80 && !await ready(dev); i++) await sleep(250);
  assert(await ready(dev), `Vite dev server did not start at ${dev}`);
}

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) });
page.on('pageerror', e => errors.push(String(e)));
const summary = { url: pageUrl, checks: [], shots: [], modes: [] };

try {
  await page.goto(pageUrl, { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForFunction(() => window.__racesReady === true, null, { timeout: 60000 });
  assert.deepEqual(errors, [], 'no browser errors while loading remasterRaces');
  summary.checks.push('module loads through Vite with no browser errors');

  const result = await page.evaluate(() => {
    const { Races, raceModes, defaultRoutes, modeName, clock } = window.__racesTest;
    const THREE = window.__racesTest.THREE;
    const log = [];
    const host = {
      teleport: (...a) => log.push(['teleport', ...a]),
      offerVehicle: (...a) => { log.push(['offerVehicle', ...a]); return { temp: true } },
      releaseVehicle: v => log.push(['releaseVehicle', v]),
      toast: s => log.push(['toast', s]),
      result: (a, b, c) => log.push(['result', a, b, c]),
      changeCash: n => log.push(['changeCash', n]),
    };
    const storageBefore = JSON.stringify(Object.keys(localStorage).sort());
    const scene = new THREE.Scene();
    const races = new Races(scene, host);
    const step = 1 / 60;
    const out = {};

    out.modes = raceModes.map(m => ({ id: m.id, name: m.name, vehicle: m.vehicle }));
    out.routes = Object.fromEntries(['sprint', 'circuit', 'drift'].map(k => {
      const r = defaultRoutes()[k];
      return [k, { name: r.name, gates: r.points.length, laps: r.laps, seconds: r.seconds, target: r.target, vehicle: r.vehicle, kind: r.kind }];
    }));

    // Sprint — eight trail gates, one temp bike, result + release on finish.
    const sprint = races.routeFor('sprint');
    const offersBefore = log.filter(l => l[0] === 'offerVehicle').length;
    const releasesBefore = log.filter(l => l[0] === 'releaseVehicle').length;
    races.start('sprint');
    out.sprintStart = {
      objective: races.objective, status: races.status, active: races.active,
      vehicle: log.filter(l => l[0] === 'offerVehicle')[offersBefore][1],
      spawned: log.filter(l => l[0] === 'offerVehicle').length - offersBefore,
      markerRoots: scene.getObjectByName('ozark-races').children.length,
      hudTarget: races.hud.target,
    };
    for (const p of sprint.points) for (const dx of [-7, 0, 7]) races.tick(step, p.x + dx, p.z, 13, 0);
    out.sprint = {
      status: races.status, success: races.success, gates: races.splits.length,
      time: races.time, objective: races.objective, hud: races.hud,
      result: log.filter(l => l[0] === 'result').at(-1),
      released: log.filter(l => l[0] === 'releaseVehicle').length - releasesBefore,
      savedBest: races.hud.best,
    };

    // Circuit — two laps of ten gates, lap counter and 20 splits.
    const circuit = races.routeFor('circuit');
    const circuitReleased = log.filter(l => l[0] === 'releaseVehicle').length;
    races.start('circuit');
    out.circuitStart = { objective: races.objective, laps: circuit.laps, gates: circuit.points.length };
    const lapTwo = [];
    for (let lap = 0; lap < circuit.laps; lap++) for (const p of circuit.points) {
      for (const dx of [-7, 0, 7]) races.tick(step, p.x + dx, p.z, 18, 0);
      if (lap === 0 && p === circuit.points[circuit.points.length - 1]) lapTwo.push(races.objective);
    }
    out.circuit = {
      status: races.status, success: races.success, splits: races.splits.length,
      laps: circuit.laps, lapObjective: lapTwo.at(0), objective: races.objective,
      result: log.filter(l => l[0] === 'result').at(-1),
      released: log.filter(l => l[0] === 'releaseVehicle').length - circuitReleased,
    };

    // Drift — 45 s session, zone multiplier and combo, target 900.
    const drift = races.routeFor('drift');
    const driftReleased = log.filter(l => l[0] === 'releaseVehicle').length;
    races.start('drift');
    const zone = drift.points[0];
    let peakCombo = 1, inZoneObjective = '';
    for (let i = 0; i < Math.ceil((drift.seconds + .5) * 60); i++) {
      const orbit = i * .05;
      races.tick(step, zone.x + Math.sin(orbit) * 6, zone.z + Math.cos(orbit) * 6, 22, 8);
      peakCombo = Math.max(peakCombo, races.hud.combo);
      if (!inZoneObjective && races.hud.combo > 2) inZoneObjective = races.objective;
    }
    out.drift = {
      status: races.status, success: races.success, score: Math.round(races.hud.score),
      target: drift.target, combo: peakCombo, objective: races.objective, inZoneObjective,
      result: log.filter(l => l[0] === 'result').at(-1),
      released: log.filter(l => l[0] === 'releaseVehicle').length - driftReleased,
      bestKey: races.hud.best,
    };

    // Restart and abort must clear markers and the temp vehicle without a result card.
    const resultsBefore = log.filter(l => l[0] === 'result').length;
    races.start('circuit');
    const runningMarkers = scene.getObjectByName('ozark-races').children.length;
    races.restart();
    const restarted = races.status;
    races.abort(true);
    out.lifecycle = {
      runningMarkers, restarted, aborted: races.status, objective: races.objective,
      markersAfter: scene.getObjectByName('ozark-races').children.filter(c => c.type === 'Group').length,
      resultCards: log.filter(l => l[0] === 'result').length - resultsBefore,
      hostCalls: [...new Set(log.map(l => l[0]))].sort(),
    };

    // setRoute flexibility for parent-authored lanes.
    races.setRoute('sprint', { name: 'Custom Lane', points: [{ x: 0, z: 0, r: 6 }, { x: 40, z: 0, r: 6 }, { x: 80, z: 0, r: 6 }], laps: 1, seconds: 0, target: 0 });
    races.start('sprint');
    out.custom = { gates: races.hud.gates, objective: races.objective, name: modeName('sprint') };
    races.abort(true);
    out.clock = [clock(0), clock(59.96), clock(125.05)];
    out.storage = { before: storageBefore, after: JSON.stringify(Object.keys(localStorage).sort()) };
    return out;
  });

  const ok = (value, message) => { assert.ok(value, message); summary.checks.push(message); };
  summary.modes = result.modes;
  summary.routes = result.routes;

  ok(result.modes.length === 3 && result.modes.map(m => m.vehicle).join() === 'Bike,Sprint,GT', 'three selectable modes with per-mode temporary vehicles: Bike, Sprint, GT');
  ok(result.routes.sprint.gates === 8 && result.routes.sprint.laps === 1, 'sprint route nests eight greenway trail gates in one run');
  ok(result.routes.circuit.gates === 10 && result.routes.circuit.laps === 2, 'circuit route is ten downtown nodes over two laps');
  ok(result.routes.drift.kind === 'drift' && result.routes.drift.seconds === 45 && result.routes.drift.target === 900, 'drift session runs 45 s toward a 900 point target');

  ok(result.sprintStart.status === 'running' && /Gate 1\/8 · 0:00\.0/.test(result.sprintStart.objective), `sprint HUD objective starts on gate 1: ${result.sprintStart.objective}`);
  ok(result.sprintStart.vehicle === 'Bike' && result.sprintStart.spawned === 1, 'sprint spawns exactly one temporary Bike');
  ok(result.sprintStart.markerRoots === 9, 'sprint builds eight checkpoint markers plus the guidance pointer');
  ok(result.sprintStart.hudTarget?.x === 76 && result.sprintStart.hudTarget?.z === -55, 'HUD target publishes the first greenway gate');
  ok(result.sprint.status === 'finished' && result.sprint.success && result.sprint.gates === 8, 'sprint registers all eight gates and completes');
  ok(result.sprint.released === 1 && result.sprint.result[1] === 'Greenway Trail Sprint complete', `sprint releases the bike and reports "${result.sprint.result[1]}"`);
  ok(/Finish 0:0[0-9]\.[0-9]/.test(result.sprint.objective), `sprint timer renders in the finished objective: ${result.sprint.objective}`);
  ok(typeof result.sprint.savedBest === 'number' && result.sprint.hud.best === result.sprint.time, 'sprint records the session best');

  ok(result.circuitStart.gates === 10 && /Lap 1\/2 · Gate 1\/10/.test(result.circuitStart.objective), `circuit HUD objective tracks lap and gate: ${result.circuitStart.objective}`);
  ok(/Lap 2\/2/.test(result.circuit.lapObjective), `circuit rolls into lap 2 after ten gates: ${result.circuit.lapObjective}`);
  ok(result.circuit.status === 'finished' && result.circuit.success && result.circuit.splits === 20, 'circuit completes twenty gates over two laps');
  ok(result.circuit.result[1] === 'Downtown Circuit complete' && /over 2 laps/.test(result.circuit.result[2]), `circuit result: ${result.circuit.result[1]}`);
  ok(result.circuit.released === 1, 'circuit releases its temporary Sprint');

  ok(result.drift.status === 'finished' && result.drift.success, 'drift session finishes above target');
  ok(result.drift.score >= 900 && result.drift.combo >= 3, `drift banks ${result.drift.score} points at ×${result.drift.combo} combo`);
  ok(/pts · ×\d/.test(result.drift.inZoneObjective), `drift HUD shows live score and multiplier: ${result.drift.inZoneObjective}`);
  ok(/\d+\/900 pts · \d+:\d{2}\.\d/.test(result.drift.objective), `drift HUD closes with score and time: ${result.drift.objective}`);
  ok(result.drift.released === 1 && result.drift.result[1] === 'Square Drift complete', `drift result: ${result.drift.result[2]}`);

  ok(result.lifecycle.restarted === 'running' && result.lifecycle.aborted === 'idle' && result.lifecycle.objective === '', 'restart keeps racing and abort clears the mode');
  ok(result.lifecycle.markersAfter === 0, `abort removes every checkpoint group: ${result.lifecycle.markersAfter} left`);
  ok(result.lifecycle.resultCards === 0, 'restart and abort never open a result card');
  ok(result.lifecycle.hostCalls.every(k => ['teleport', 'offerVehicle', 'releaseVehicle', 'toast', 'result', 'changeCash'].includes(k)), `only host effects used: ${result.lifecycle.hostCalls.join(', ')}`);
  ok(result.storage.before === result.storage.after, 'race sessions write no new storage keys (mission save slot untouched)');
  ok(result.custom.gates === 3 && /^Custom Lane · Gate 1\/3/.test(result.custom.objective), `setRoute accepts parent-authored lanes: ${result.custom.objective}`);
  ok(result.clock.join(' ') === '0:00.0 1:00.0 2:05.1', `timer formatter: ${result.clock.join(' | ')}`);

  // One rendered frame per mode for the eye check.
  await page.addStyleTag({ content: 'body{margin:0;background:#0b1418}canvas{display:block}' });
  for (const [mode, camera, name] of [
    ['sprint', { pos: [76, 3.6, -28], look: [76, 1.4, -55] }, 'sprint-gates'],
    ['circuit', { pos: [-119, 3.5, 82], look: [-119, 1.5, 103] }, 'circuit-gates'],
    ['drift', { pos: [0, 34, 78], look: [0, 0, 0] }, 'drift-zones'],
  ]) {
    const shot = await page.evaluate(({ mode, camera }) => {
      const { Races, THREE } = window.__racesTest;
      if (window.__shot) window.__shot.dispose();
      const holder = document.createElement('div');
      holder.id = 'shot';
      const renderer = new THREE.WebGLRenderer({ antialias: true });
      renderer.setSize(1280, 720, false);
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      document.body.replaceChildren(renderer.domElement);
      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0x0b1418);
      const races = new Races(scene, {}, { teleport: false, vehicles: false });
      races.start(mode);
      const cam = new THREE.PerspectiveCamera(58, 1280 / 720, .3, 1600);
      cam.position.fromArray(camera.pos);
      cam.lookAt(new THREE.Vector3().fromArray(camera.look));
      renderer.render(scene, cam);
      window.__shot = { dispose: () => { renderer.dispose(); races.dispose(); holder.remove() } };
      return { markers: scene.getObjectByName('ozark-races').children.length, calls: renderer.info.render.calls };
    }, { mode, camera });
    await page.locator('canvas').screenshot({ path: resolve(out, `${name}.png`), timeout: 30000 });
    summary.shots.push(name);
    summary.checks.push(`${name}: ${shot.markers} marker groups, ${shot.calls} draw calls`);
    console.log('SHOT', name, JSON.stringify(shot));
  }

  assert.deepEqual(errors, [], 'no browser errors during race sessions');
  summary.checks.push('no browser errors during race sessions');
  summary.ok = true;
  console.log(`\n${summary.checks.length} checks passed`);
  for (const c of summary.checks) console.log('PASS', c);
} catch (error) {
  summary.ok = false;
  summary.error = String(error?.stack || error);
  process.exitCode = 1;
  console.error('FAIL', summary.error);
} finally {
  await writeFile(resolve(out, 'races.json'), JSON.stringify(summary, null, 2));
  await browser.close();
  if (server) server.kill();
}
