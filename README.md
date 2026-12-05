# Bentonville Square Racer

A standalone, browser arcade racer around the real street grid of downtown Bentonville, Arkansas. Free drive, a checkpoint sprint, a two-lap time trial and a 45-second drift session share the same world. This is a procedural game, not photogrammetry, a driving simulator, or a map of all of Bentonville.

**Play:** [bentonville-racer.vercel.app](https://bentonville-racer.vercel.app/)

## Play

Select **Start driving**. Open **Pause** to choose a car, event, weather, time of day or graphics preset. Event times and drift records are stored on this browser only. Landscape is recommended on phones.

| Control | Keyboard | Xbox standard Web Gamepad | Touch |
| --- | --- | --- | --- |
| Steer | WASD / arrows | Left stick / D-pad | Left drag zone, or calibrate tilt in Pause |
| Throttle / brake / reverse | W / S or ↑ / ↓ | RT / LT | Upper / lower right pedal zone |
| Drift / nitro | Space / Shift | A / X | DRIFT / NITRO |
| Camera / reset | C / R | Y / B | Pause actions |
| Pause / minimap | P or Esc / M | Menu / View | Pause button / always-visible map |

Press a controller button to let the browser expose the pad. A activates a focused menu control, B resumes, and the D-pad or left stick navigates. Enable tilt from a tap inside the game; browsers may require motion permission, and touch remains available.

The service worker caches the playable build after the initial online visit. Loading the site for the first time still requires a network connection. No login, analytics, backend, map tiles, fonts or live weather service is required. Time and weather are fictional scene controls.

## Run locally

```sh
npm ci
npm run dev
npm run build
npm run preview -- --port 4175
```

With the preview listening:

```sh
node tools/audit-map.mjs
node tools/physics.mjs
node tools/release-smoke.mjs
node tools/races.mjs --input=gamepad
node tools/performance.mjs
node tools/performance.mjs --weather=rain --hour=22 --out=artifacts/rain
node tools/shots.mjs
```

Browser probes require a Playwright Chromium installation (`npx playwright install chromium`). The performance gate assumes a hardware adapter. The phone and Chromebook profiles are desktop Chromium emulations, not target hardware measurements.

The race replay uses a mocked standard Gamepad API to drive through the actual controls; it does not substitute for a physical Xbox check.

## Accuracy and credits

[Spatial accuracy and limits](docs/ACCURACY.md) · [Assets and map attribution](CREDITS.md) · [Source register](docs/research/SOURCES.md).

Not affiliated with or endorsed by any automaker. Vehicle names identify reference trims; all meshes, sounds and visual identities in the game are independently authored and tuned for arcade play.
