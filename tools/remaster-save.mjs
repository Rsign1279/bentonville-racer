#!/usr/bin/env node
/**
 * Prove an ORIGINAL (pre-remaster) Ozark After Hours save survives a normal
 * in-app resume, without ever touching the player's real browser profile.
 *
 * How: a throwaway Playwright context (fresh temp profile, no user data dir)
 * gets one synthetic fixture written to the game's own localStorage key BEFORE
 * any app script runs. The test then opens the fallback "Continue game" path,
 * the same way a player would, and asserts the running game restored every
 * field: pre-remaster cash, owned cars (economy bitmask), an actively
 * mid-contract phase, wanted stars, and the saved location/vehicle.
 *
 * Usage:
 *   node tools/remaster-save.mjs                     # baseline on 4173
 *   VERIFY_URL=http://127.0.0.1:5180 node tools/remaster-save.mjs
 *   FIXTURE=tools/fixtures/other.json node tools/remaster-save.mjs
 *   VERIFY_RENDERER=swiftshader node tools/remaster-save.mjs
 *
 * Results land in artifacts/remaster-save/ (JSON + screenshot), keyed by the
 * VERIFY_URL host so a baseline run and a remaster run never overwrite
 * each other.
 */

import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, basename } from 'node:path';
import { launch, observe, state, frames, url } from './browser.mjs';

const here = import.meta.dirname;
const fixturePath = resolve(process.env.FIXTURE || resolve(here, 'fixtures/pre-remaster-save.json'));
const out = resolve(process.env.OUTPUT_DIR || resolve(here, '..', 'artifacts', 'remaster-save'));
const mode = process.env.VERIFY_RENDERER || 'hardware';
const SAVE_KEY = 'ozark-after-hours.slot.1';

const fixture = JSON.parse(await readFile(fixturePath, 'utf8'));
const near = (a, b, tol) => Number.isFinite(a) && Math.abs(a - b) <= tol;
const wrap = x => Math.atan2(Math.sin(x), Math.cos(x));
const slug = (() => {
  const u = new URL(url);
  return `${u.hostname}-${u.port || (u.protocol === 'https:' ? '443' : '80')}`;
})();

const report = {
  target: url,
  fixture: basename(fixturePath),
  renderer: mode,
  startedAt: new Date().toISOString(),
  checks: [],
  failure: null,
};

function ok(condition, label, detail) {
  const pass = Boolean(condition);
  report.checks.push({ label, pass, ...(detail === undefined ? {} : { detail }) });
  console.log(pass ? 'PASS' : 'FAIL', label, detail === undefined ? '' : JSON.stringify(detail));
  assert.ok(pass, `${label}${detail === undefined ? '' : ` :: ${JSON.stringify(detail)}`}`);
}

// Guardrails: only ever run against a loopback preview by default, so a typo
// in VERIFY_URL cannot point the synthetic save at a public/local profile.
const host = new URL(url).hostname;
if (!['127.0.0.1', 'localhost', '::1'].includes(host) && process.env.ALLOW_NONLOCAL_VERIFY !== '1') {
  throw new Error(`Refusing non-local VERIFY_URL host "${host}" (set ALLOW_NONLOCAL_VERIFY=1 to override)`);
}

await mkdir(out, { recursive: true });

async function boot(context, page) {
  await page.goto(url + '/', { waitUntil: 'networkidle' });
  const resume = page.getByRole('button', { name: /continue game/i });
  const canResume = (await resume.count()) > 0;
  ok(canResume, 'menu offered Continue game for the synthetic save', { button: 'Continue game' });
  await resume.first().click();
  await page.waitForFunction(() => window.__game?.debug().screen === 'playing', null, { timeout: 15000 });
  await frames(page, 3);
  return state(page);
}

let browser;
try {
  browser = await launch(mode);
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const pristine = await context.storageState();
  ok(pristine.origins.length === 0, 'isolated context starts with no origin storage (browser save untouched)');

  // Synthetic save only. This init script runs before the app bundle on every
  // navigation, so the app's readSave() sees exactly the fixture.
  await context.addInitScript(({ key, value }) => {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* about:blank has no storage */ }
  }, { key: SAVE_KEY, value: fixture });

  const page = await context.newPage();
  const observer = observe(page);

  const first = await boot(context, page);
  const firstMission = first.mission ?? {};

  ok(first.cash === fixture.cash, 'cash restored from pre-remaster save', { expected: fixture.cash, actual: first.cash });
  ok(near(first.hour, fixture.hour, 0.15), 'clock hour restored', { expected: fixture.hour, actual: first.hour });
  ok(first.stars === fixture.stars, 'wanted stars restored', { expected: fixture.stars, actual: first.stars });
  ok(first.health === fixture.health, 'health restored', { expected: fixture.health, actual: first.health });
  ok(near(first.x, fixture.x, 1.5) && near(first.z, fixture.z, 1.5), 'location restored', { expected: { x: fixture.x, z: fixture.z }, actual: { x: first.x, z: first.z } });
  ok(near(wrap(first.yaw - fixture.yaw), 0, 0.02), 'heading restored', { expected: fixture.yaw, actual: first.yaw });

  ok(firstMission.job === fixture.activities.job, 'mid-contract job restored', { expected: fixture.activities.job, actual: firstMission.job });
  ok(firstMission.phase === fixture.activities.phase, 'mid-contract phase restored', { expected: fixture.activities.phase, actual: firstMission.phase });
  ok(firstMission.left > 120 && firstMission.left <= fixture.activities.left + 0.01, 'contract time remaining restored', { expected: fixture.activities.left, actual: firstMission.left });
  ok(firstMission.step === fixture.activities.step, 'contract step restored', { expected: fixture.activities.step, actual: firstMission.step });
  ok(firstMission.tracked === fixture.activities.tracked, 'tracked contract restored', { expected: fixture.activities.tracked, actual: firstMission.tracked });
  ok(String(first.objective || '').includes('8th Street'), 'objective reflects the live contract', { objective: first.objective });

  const economy = firstMission.economy ?? {};
  ok(economy.owned === fixture.activities.economy.owned, 'owned cars restored (garage bitmask)', { expected: fixture.activities.economy.owned, actual: economy.owned });
  ok(economy.insured === fixture.activities.economy.insured, 'contract cover restored', { expected: fixture.activities.economy.insured, actual: economy.insured });
  ok(economy.collected === fixture.activities.economy.collected, 'collected stash bitmask restored', { expected: fixture.activities.economy.collected, actual: economy.collected });

  ok(first.inVehicle === true && first.vehicle === fixture.vehicle.kind, 'saved vehicle resumed', { expected: fixture.vehicle.kind, actual: first.vehicle });
  ok(near(first.odometer, fixture.vehicle.odometer, 1), 'odometer restored', { expected: fixture.vehicle.odometer, actual: first.odometer });
  ok(first.damage === fixture.vehicle.damage, 'vehicle damage restored', { expected: fixture.vehicle.damage, actual: first.damage });

  const stored = await page.evaluate(key => JSON.parse(localStorage.getItem(key) || 'null'), SAVE_KEY);
  ok(stored?.version === 1 && stored.cash === fixture.cash && stored.activities?.job === fixture.activities.job, 'app re-persisted the resumed session under the same key', { key: SAVE_KEY, cash: stored?.cash, job: stored?.activities?.job });

  await page.screenshot({ path: resolve(out, `${slug}-resumed.png`) });
  observer.assertClean();
  ok(observer.errors.length === 0 && observer.externalRequests.length === 0, 'no browser errors or external requests', { errors: observer.errors, externalRequests: observer.externalRequests });
  report.firstLoad = {
    cash: first.cash, hour: first.hour, stars: first.stars, health: first.health,
    x: first.x, z: first.z, yaw: first.yaw,
    job: firstMission.job, phase: firstMission.phase, left: firstMission.left,
    owned: economy.owned, insured: economy.insured, collected: economy.collected,
    vehicle: first.vehicle, odometer: first.odometer, damage: first.damage,
    objective: first.objective,
  };

  // Second cycle: the app's own written save must load again through the same
  // Continue path. Asserts the durable fields only (wanted legitimately decays
  // while the session runs, and the contract clock counts down).
  await page.reload({ waitUntil: 'networkidle' });
  const second = await boot(context, page);
  const secondMission = second.mission ?? {};
  ok(second.cash === fixture.cash, 'reload: cash survives the app round-trip', { expected: fixture.cash, actual: second.cash });
  ok(secondMission.job === fixture.activities.job && secondMission.phase === fixture.activities.phase, 'reload: mid-contract state survives the app round-trip', { job: secondMission.job, phase: secondMission.phase });
  ok(secondMission.economy?.owned === fixture.activities.economy.owned, 'reload: owned cars survive the app round-trip', { expected: fixture.activities.economy.owned, actual: secondMission.economy?.owned });
  ok(near(second.x, fixture.x, 2.5) && near(second.z, fixture.z, 2.5), 'reload: location survives the app round-trip', { actual: { x: second.x, z: second.z } });
  report.secondLoad = {
    cash: second.cash, job: secondMission.job, phase: secondMission.phase,
    owned: secondMission.economy?.owned, x: second.x, z: second.z,
  };

  await page.close();
  await context.close();
} catch (error) {
  report.failure = String(error?.stack || error);
  process.exitCode = 1;
} finally {
  report.finishedAt = new Date().toISOString();
  report.passed = report.failure === null;
  await writeFile(resolve(out, `${slug}.json`), JSON.stringify(report, null, 2));
  if (browser) await browser.close();
  console.log(`\n${report.passed ? 'RESUME OK' : 'RESUME FAILED'} — ${url} (${mode}) -> ${resolve(out, `${slug}.json`)}`);
}
