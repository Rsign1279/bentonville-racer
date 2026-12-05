#!/usr/bin/env node
import { chromium } from 'playwright';
import { mkdir, writeFile, rename } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 && args[at + 1] && !args[at + 1].startsWith('--') ? args[at + 1] : fallback;
};

const check = args.includes('--check');
const headless = check || args.includes('--headless');
const url = option('url', process.env.XBOX_URL || process.env.VERIFY_URL || 'http://127.0.0.1:4175');
const outPath = path.resolve(option('out', process.env.XBOX_OUT || 'artifacts/xbox-capture.json'));
const connectMs = check ? 4000 : Number(option('connect-timeout', process.env.XBOX_CONNECT_TIMEOUT_MS || 90000));
const stepMs = check ? 2000 : Number(option('step-timeout', process.env.XBOX_STEP_TIMEOUT_MS || 25000));
const totalMs = check ? 15000 : Number(option('total-timeout', process.env.XBOX_TOTAL_TIMEOUT_MS || 480000));
const baselineMs = check ? 2000 : Number(option('baseline-timeout', process.env.XBOX_BASELINE_TIMEOUT_MS || 8000));

const PRESSED = 0.5;
const RELEASED = 0.25;
const AXIS_MOVED = 0.5;
const REST_BUTTON = 0.15;
const REST_AXIS = 0.35;

export const STEPS = [
  { key: 'a', label: 'A', instruction: 'Press A (bottom face button) and release', expected: 'standard button 0', expect: { button: 0 }, test: (o) => o.buttons.includes(0) },
  { key: 'rt', label: 'RT', instruction: 'Squeeze the right trigger (RT) fully and release', expected: 'standard button 7 (analog)', expect: { button: 7 }, test: (o) => o.buttons.includes(7) },
  { key: 'lt', label: 'LT', instruction: 'Squeeze the left trigger (LT) fully and release', expected: 'standard button 6 (analog)', expect: { button: 6 }, test: (o) => o.buttons.includes(6) },
  { key: 'stickUp', label: 'Left stick up', instruction: 'Push the left stick fully up, hold a beat, release', expected: 'axis 1 negative', expect: { axis: 1, sign: -1 }, test: (o) => o.axes.some((a) => a.index === 1 && a.delta < -AXIS_MOVED) },
  { key: 'dpadLeft', label: 'D-pad left', instruction: 'Press D-pad left and release', expected: 'standard button 14', expect: { button: 14 }, test: (o) => o.buttons.includes(14) },
  { key: 'y', label: 'Y', instruction: 'Press Y (top face button) and release', expected: 'standard button 3', expect: { button: 3 }, test: (o) => o.buttons.includes(3) },
  { key: 'b', label: 'B', instruction: 'Press B (right face button) and release', expected: 'standard button 1', expect: { button: 1 }, test: (o) => o.buttons.includes(1) },
  { key: 'x', label: 'X', instruction: 'Press X (left face button) and release', expected: 'standard button 2', expect: { button: 2 }, test: (o) => o.buttons.includes(2) },
  { key: 'start', label: 'Start', instruction: 'Press Start / Menu (the right-hand centre button) and release', expected: 'standard button 9', expect: { button: 9 }, test: (o) => o.buttons.includes(9) },
];

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const say = (line = '') => process.stdout.write(`${line}\n`);

export const idle = (live) => !live
  || (live.buttons.every((value) => value < REST_BUTTON) && live.axes.every((value) => Math.abs(value) < REST_AXIS));

export const observedFrom = (raw) => {
  const lift = (button) => Math.round((button.peak - (button.base ?? 0)) * 1000) / 1000;
  return {
    buttons: raw.buttons.filter((b) => lift(b) >= PRESSED).map((b) => b.index),
    partial: raw.buttons.filter((b) => lift(b) >= REST_BUTTON && lift(b) < PRESSED).map((b) => ({ index: b.index, peak: b.peak })),
    axes: raw.axes.filter((a) => Math.abs(a.delta) >= AXIS_MOVED).map((a) => ({ index: a.index, delta: a.delta, peak: a.peak })),
  };
};

export const describeObserved = (observed, raw) => {
  const peakOf = (index) => raw.buttons.find((b) => b.index === index)?.peak ?? '?';
  const buttons = observed.buttons.length ? observed.buttons.map((index) => `${index}=${peakOf(index)}`).join(' ') : 'none';
  const partial = observed.partial.length ? ` (partial ${observed.partial.map((p) => `${p.index}=${p.peak}`).join(' ')})` : '';
  const axes = observed.axes.length ? observed.axes.map((a) => `${a.index}=${a.delta}`).join(' ') : 'none';
  return `buttons ${buttons}${partial} · axes ${axes}`;
};

export const expectedMet = (peak, step) => {
  if (!peak) return false;
  if (step.expect.button !== undefined) {
    return peak.buttons.some((b) => b.index === step.expect.button && b.peak - (b.base ?? 0) >= PRESSED);
  }
  return peak.axes.some((a) => a.index === step.expect.axis && Math.abs(a.delta) >= AXIS_MOVED && Math.sign(a.delta) === step.expect.sign);
};

const expectedLive = (live, base, step) => {
  if (!live) return false;
  if (step.expect.button !== undefined) return (live.buttons[step.expect.button] ?? 0) - (base.buttons[step.expect.button] ?? 0) >= PRESSED;
  return Math.abs((live.axes[step.expect.axis] ?? 0) - (base.axes[step.expect.axis] ?? 0)) >= AXIS_MOVED;
};

const released = (live, base, step) => {
  if (!live) return true;
  if (step.expect.button !== undefined) return (live.buttons[step.expect.button] ?? 0) - (base.buttons[step.expect.button] ?? 0) < RELEASED;
  return Math.abs((live.axes[step.expect.axis] ?? 0) - (base.axes[step.expect.axis] ?? 0)) < AXIS_MOVED * 0.8;
};

const unexpectedInputs = (raw, step) => {
  const items = [];
  for (const button of raw.buttons) {
    if (button.index === step.expect.button || button.peak - (button.base ?? 0) < PRESSED) continue;
    items.push({ kind: 'button', index: button.index, value: button.peak });
  }
  for (const axis of raw.axes) {
    if (axis.index === step.expect.axis || Math.abs(axis.delta) < AXIS_MOVED) continue;
    items.push({ kind: 'axis', index: axis.index, delta: axis.delta });
  }
  return items;
};

const describeUnexpected = (items) => items
  .map((item) => (item.kind === 'button' ? `button ${item.index}=${item.value}` : `axis ${item.index}=${item.delta}`))
  .join(' ');

const install = () => {
  const cap = (window.__xboxCapture = {
    active: false,
    device: null,
    latest: null,
    peak: null,
    base: null,
    frames: 0,
    started: 0,
    ended: 0,
  });
  const pads = () => {
    try {
      return Array.from(navigator.getGamepads?.() ?? []).filter(Boolean);
    } catch {
      return [];
    }
  };
  cap.record = (base) => {
    cap.active = true;
    cap.frames = 0;
    cap.base = base ? { buttons: base.buttons.slice(), axes: base.axes.slice() } : null;
    cap.peak = { buttons: {}, axes: {} };
    cap.started = performance.now();
  };
  cap.stop = () => {
    cap.active = false;
    cap.ended = performance.now();
    const peak = cap.peak;
    const base = cap.base;
    return {
      frames: cap.frames,
      durationMs: Math.round(cap.ended - cap.started),
      baseline: base,
      buttons: Object.entries(peak.buttons).map(([index, value]) => ({ index: Number(index), peak: value, base: base?.buttons[Number(index)] ?? 0 })),
      axes: Object.entries(peak.axes).map(([index, entry]) => ({ index: Number(index), peak: entry.value, delta: entry.delta, base: base?.axes[Number(index)] ?? 0 })),
    };
  };
  cap.status = () => {
    const pad = pads()[0];
    return {
      active: cap.active,
      frames: cap.frames,
      device: cap.device,
      latest: cap.latest,
      live: pad ? {
        buttons: pad.buttons.map((b) => Math.round(b.value * 1000) / 1000),
        axes: pad.axes.map((a) => Math.round(a * 1000) / 1000),
      } : null,
      peak: cap.peak ? {
        buttons: Object.entries(cap.peak.buttons).map(([index, value]) => ({ index: Number(index), peak: value, base: cap.base?.buttons[Number(index)] ?? 0 })),
        axes: Object.entries(cap.peak.axes).map(([index, entry]) => ({ index: Number(index), delta: entry.delta })),
      } : null,
    };
  };
  const sample = () => {
    const list = pads();
    if (list.length) {
      const pad = list[0];
      cap.device = cap.device ?? {
        index: pad.index,
        id: pad.id,
        mapping: pad.mapping,
        connected: pad.connected,
        buttons: pad.buttons.length,
        axes: pad.axes.length,
        vibration: !!pad.vibrationActuator,
      };
      cap.latest = {
        index: pad.index,
        id: pad.id,
        mapping: pad.mapping,
        timestamp: pad.timestamp,
        buttons: pad.buttons.map((b) => Math.round(b.value * 1000) / 1000),
        axes: pad.axes.map((a) => Math.round(a * 1000) / 1000),
      };
      if (cap.active && cap.peak) {
        cap.base = cap.base ?? { buttons: pad.buttons.map((b) => b.value), axes: pad.axes.slice() };
        pad.buttons.forEach((button, index) => {
          const value = Math.round(button.value * 1000) / 1000;
          if (cap.peak.buttons[index] === undefined || value > cap.peak.buttons[index]) cap.peak.buttons[index] = value;
        });
        pad.axes.forEach((value, index) => {
          const delta = Math.round((value - (cap.base.axes[index] ?? 0)) * 1000) / 1000;
          const seen = cap.peak.axes[index];
          if (!seen || Math.abs(delta) > Math.abs(seen.delta)) cap.peak.axes[index] = { value: Math.round(value * 1000) / 1000, delta };
        });
        cap.frames += 1;
      }
    }
    setTimeout(sample, 16);
  };
  sample();
};

class PageLost extends Error {}

let nullStatuses = 0;

const status = async (page) => {
  if (page.isClosed()) throw new PageLost('page closed');
  let value = null;
  try {
    value = await page.evaluate(() => window.__xboxCapture?.status() ?? null);
  } catch (error) {
    throw new PageLost(error instanceof Error ? error.message : String(error));
  }
  if (value) {
    nullStatuses = 0;
    return value;
  }
  nullStatuses += 1;
  if (nullStatuses >= 3) throw new PageLost('capture agent disappeared (page closed or navigated away)');
  return null;
};
const evaluateOrLose = async (page, fn, arg) => {
  if (page.isClosed()) throw new PageLost('page closed');
  try {
    return await page.evaluate(fn, arg);
  } catch (error) {
    throw new PageLost(error instanceof Error ? error.message : String(error));
  }
};

const record = (page, baseline) => evaluateOrLose(page, (base) => window.__xboxCapture.record(base), baseline);
const stop = (page) => evaluateOrLose(page, () => window.__xboxCapture.stop());

let skipRequested = false;

const steady = (now, before) => now.axes.every((value, index) => Math.abs(value - (before.axes[index] ?? 0)) < 0.08)
  && now.buttons.every((value) => value < REST_BUTTON);

const stableBaseline = async (page) => {
  const deadline = Date.now() + baselineMs;
  let streak = 0;
  let last = null;
  while (Date.now() < deadline) {
    const s = await status(page);
    if (!s?.live) {
      streak = 0;
      await sleep(120);
      continue;
    }
    if (last) streak = steady(s.live, last) ? streak + 1 : 0;
    last = s.live;
    if (streak >= 6) return { buttons: last.buttons.slice(), axes: last.axes.slice() };
    await sleep(60);
  }
  return null;
};

async function runStep(page, step, index) {
  say();
  say(`[${index + 1}/${STEPS.length}] ${step.label} — ${step.instruction}`);
  const baseline = await stableBaseline(page);
  if (!baseline) {
    say('      no stable released/centred baseline — step not recorded');
    return {
      key: step.key,
      label: step.label,
      instruction: step.instruction,
      expected: step.expected,
      match: null,
      timedOut: true,
      reason: 'no-stable-baseline',
      observed: { buttons: [], axes: [] },
      observedIndexes: [],
      observedAxes: [],
      unexpected: [],
      frames: 0,
      durationMs: 0,
    };
  }
  const offsets = baseline.axes
    .map((value, index) => ({ index, value }))
    .filter(({ value }) => Math.abs(value) > REST_AXIS)
    .map(({ index, value }) => `${index}:${value}`);
  if (offsets.length) say(`      resting axis offsets baked into this baseline: ${offsets.join(' ')}`);
  await record(page, baseline);
  skipRequested = false;
  const started = Date.now();
  let met = false;
  let lastMet = 0;
  let skipped = false;
  while (Date.now() - started < stepMs) {
    if (skipRequested) {
      skipped = true;
      break;
    }
    const s = await status(page);
    if (!s) {
      await sleep(80);
      continue;
    }
    if (expectedMet(s.peak, step)) {
      met = true;
      if (expectedLive(s.live, baseline, step)) lastMet = Date.now();
    }
    if (met && (released(s.live, baseline, step) || Date.now() - lastMet > 1500)) break;
    await sleep(80);
  }
  const raw = await stop(page);
  const observed = observedFrom(raw);
  const unexpected = unexpectedInputs(raw, step);
  const match = skipped ? null : met;
  say(`      observed ${describeObserved(observed, raw)}`);
  if (unexpected.length) say(`      ignored stray input: ${describeUnexpected(unexpected)}`);
  say(`      expected ${step.expected} — ${match ? 'match' : skipped ? 'skipped' : met ? 'MISMATCH' : 'NO EXPECTED INPUT'}`);
  return {
    key: step.key,
    label: step.label,
    instruction: step.instruction,
    expected: step.expected,
    match,
    timedOut: !met && !skipped,
    skipped: skipped ? 'operator' : undefined,
    baseline,
    frames: raw.frames,
    durationMs: raw.durationMs,
    observed: { buttons: raw.buttons, axes: raw.axes },
    observedIndexes: observed.buttons,
    observedAxes: observed.axes,
    unexpected,
  };
}

const persist = async (report) => {
  await mkdir(path.dirname(outPath), { recursive: true });
  const temp = `${outPath}.${process.pid}.tmp`;
  await writeFile(temp, `${JSON.stringify(report, null, 2)}\n`);
  await rename(temp, outPath);
  return outPath;
};

const summarize = (step) => {
  if (step.skipped === 'total-timeout') return `skipped (${step.skipped})`;
  if (step.reason) return step.timedOut ? `not recorded (${step.reason})` : 'recorded';
  const detail = `buttons [${step.observedIndexes.join(',')}] axes [${step.observedAxes.map((a) => `${a.index}:${a.delta}`).join(',')}]`;
  const verdict = step.match ? 'match' : step.timedOut ? 'no expected input' : step.skipped ? 'skipped' : 'MISMATCH';
  const stray = step.unexpected?.length ? ` (stray ${describeUnexpected(step.unexpected)})` : '';
  return `${verdict}  ${detail}${stray}`;
};

let activeReport = null;

async function main() {
  const browser = await chromium.launch({ headless, channel: 'chromium', args: ['--enable-gpu'] }).catch(() =>
    chromium.launch({ headless }));
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  let closedEarly = false;
  page.on('close', () => { closedEarly = true; });
  browser.on('disconnected', () => { closedEarly = true; });
  const report = {
    status: 'starting',
    generatedAt: new Date().toISOString(),
    url,
    browser: `chromium ${browser.version()}`,
    platform: `${process.platform} ${process.arch}`,
    page: null,
    device: null,
    steps: [],
    deviations: [],
    unexpected: [],
    interruption: null,
    notes: [],
  };
  activeReport = report;

  const finish = async (code) => {
    report.finishedAt = new Date().toISOString();
    const missed = report.steps.filter((step) => step.match === false);
    const silent = report.steps.filter((step) => step.timedOut || step.reason);
    report.deviations = missed.map((step) => `${step.label}: expected ${step.expected}, saw buttons [${step.observedIndexes.join(',')}] axes [${step.observedAxes.map((a) => `${a.index}:${a.delta}`).join(',')}]`);
    report.unexpected = report.steps.flatMap((step) => (step.unexpected ?? []).map((item) => ({ step: step.label, ...item })));
    if (!report.interruption) report.status = silent.length ? 'incomplete' : missed.length ? 'captured-deviations' : 'captured';
    else report.status = 'interrupted';
    const wrote = await persist(report).catch((error) => String(error));
    say();
    say('Summary');
    for (const step of report.steps) say(`  ${step.label.padEnd(14)} ${summarize(step)}`);
    if (report.device) {
      say();
      say(`Device id: ${report.device.id}`);
      say(`Device mapping: ${report.device.mapping}`);
    }
    say(`Wrote ${wrote}`);
    try { await context.close(); } catch {}
    try { await browser.close(); } catch {}
    process.exit(code);
  };

  const fatal = async (code, statusName, extra = {}) => {
    Object.assign(report, extra, { status: statusName });
    report.finishedAt = new Date().toISOString();
    const target = outPath.replace(/\.json$/, '.failed.json');
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, `${JSON.stringify(report, null, 2)}\n`).catch(() => {});
    say();
    say(`Wrote ${target}`);
    try { await context.close(); } catch {}
    try { await browser.close(); } catch {}
    process.exit(code);
  };

  say(`Opening ${url} in ${headless ? 'headless' : 'headed'} Chromium…`);
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 });
  } catch (error) {
    say(`Could not load ${url}: ${error instanceof Error ? error.message : error}`);
    say('Start the app first (npm run preview, or npm run dev), then pass --url if it listens elsewhere.');
    return fatal(1, 'page-unreachable', { error: String(error) });
  }
  report.page = await page.evaluate(() => ({
    title: document.title,
    hasRacerLauncher: !!document.querySelector('#launch, .cover button'),
    hasPauseOverlay: !!document.querySelector('.overlay[data-ui="pause"], [data-ui="pause"]'),
    gamepadsApi: typeof navigator.getGamepads === 'function',
    gamepads: (navigator.getGamepads?.() ?? []).filter(Boolean).length,
  }));
  say(`Page "${report.page.title}" · racer launcher ${report.page.hasRacerLauncher ? 'yes' : 'no'} · Gamepad API ${report.page.gamepadsApi ? 'yes' : 'no'}`);
  if (!report.page.gamepadsApi) return fatal(1, 'no-gamepad-api', { notes: ['This browser build does not expose navigator.getGamepads.'] });
  await page.bringToFront().catch(() => {});
  await page.evaluate(install);

  if (process.stdin.isTTY) {
    createInterface({ input: process.stdin, terminal: false })
      .on('line', (line) => {
        if (/^(s|skip|next)$/i.test(line.trim())) {
          skipRequested = true;
          say('      skip requested');
        }
      });
  }

  say();
  say('Wake the controller now: press and release A. Keep the browser window focused —');
  say('each step ends by itself when it sees its own control. Type s then Enter here only to');
  say('skip a stuck step, then click back into the browser.');
  const connectStart = Date.now();
  let seen = null;
  while (Date.now() - connectStart < connectMs) {
    const s = await status(page).catch(() => null);
    if (s?.device) {
      seen = s.device;
      break;
    }
    await sleep(250);
  }
  if (!seen) {
    say();
    say(`No standard-mapped controller appeared within ${Math.round(connectMs / 1000)}s.`);
    return fatal(2, 'no-device', { notes: ['No non-null entry in navigator.getGamepads() before the connect timeout.'] });
  }
  report.device = seen;
  report.status = 'capturing';
  say();
  say(`Controller index ${seen.index} · mapping "${seen.mapping}" · ${seen.buttons} buttons · ${seen.axes} axes`);
  say(`Raw id: ${seen.id}`);
  if (seen.mapping !== 'standard') {
    report.notes.push('The browser reports a non-standard mapping; the racer reads standard-mapped pads only.');
    say('WARNING: mapping is not "standard" — the racer will ignore this pad.');
  }
  await persist(report);
  say(`Capturing. Partial results are already on disk at ${outPath} and update after every step.`);

  const deadline = Date.now() + totalMs;
  try {
    for (let index = 0; index < STEPS.length; index += 1) {
      if (Date.now() > deadline) {
        report.steps.push({ key: STEPS[index].key, label: STEPS[index].label, instruction: STEPS[index].instruction, expected: STEPS[index].expected, skipped: 'total-timeout', match: null, observedIndexes: [], observedAxes: [], unexpected: [] });
        continue;
      }
      report.steps.push(await runStep(page, STEPS[index], index));
      await persist(report);
    }
  } catch (error) {
    report.interruption = {
      reason: error instanceof PageLost ? 'browser-closed-or-page-lost' : 'unexpected-error',
      detail: error instanceof Error ? error.message : String(error),
      atStep: STEPS[report.steps.length]?.label ?? null,
      closedEarly,
    };
    report.notes.push('The capture stopped before every step ran; the steps above are what the browser actually saw.');
    await finish(5);
  }

  const missed = report.steps.filter((step) => step.match === false);
  const silent = report.steps.filter((step) => step.timedOut || step.reason);
  await finish(silent.length ? 4 : missed.length ? 3 : 0);
}

const watchdog = setTimeout(() => {
  if (!activeReport) {
    say('Capture exceeded its hard time limit before a page was opened.');
    process.exit(4);
  }
  activeReport.status = 'interrupted';
  activeReport.interruption = { reason: 'hard-timeout', closedEarly: false };
  activeReport.finishedAt = new Date().toISOString();
  persist(activeReport)
    .then(() => say(`Wrote ${outPath}`))
    .catch(() => {})
    .finally(() => process.exit(4));
}, totalMs + 20000);
watchdog.unref();

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(async (error) => {
    say(`Capture failed: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
    if (activeReport?.device) {
      activeReport.status = 'interrupted';
      activeReport.interruption = { reason: 'uncaught-error', detail: String(error) };
      await persist(activeReport).catch(() => {});
    }
    process.exit(1);
  });
}
