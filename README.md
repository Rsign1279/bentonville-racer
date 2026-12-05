# Ozark After Hours

A browser sandbox set in a stylized Bentonville, Arkansas. Explore on foot, take a car or bike, and pick up replayable jobs from the field map. The map is a playable interpretation, not a navigation aid. Vehicles, businesses, and the gallery scenario are fictional.

**Play on the Windows host:** [Bentonville sandbox](http://127.0.0.1:4173). The loopback URL opens on the machine running the preview, not on other devices.

```sh
npm install
npm run dev
npm run build
npm run preview -- --port 4173 --strictPort
```

Node.js 22 is supported. The built game loads only its own JavaScript and CSS. All world geometry, textures, and music are generated locally. No login or runtime services.

## Controls

| Input | Action |
| --- | --- |
| W / A / S / D | Move; accelerate, steer, or reverse in a vehicle |
| Mouse | Orbit the camera; click the game to lock the pointer. Right-drag is the fallback. |
| Alt / Shift | Walk / sprint on foot |
| Ctrl | Sneak in the gallery |
| Space / Shift | Space jumps on foot; either handbrakes in a vehicle |
| E | Mount or exit a nearby vehicle. Slow down to exit. |
| F | Use a door, start a job, or interact with a counter |
| C / R | Switch chase/driver camera; cycle radio stations |
| M | Open the field map, mark a contract, or click to place a waypoint |
| Esc / P | Pause. Use P if the browser consumes Esc to release the pointer. |

The teal Courier is parked near the spawn on Central Avenue. Start **Market Express** from the dispatch marker at the square, **Greenway Sprint** from the trailhead, or **After the Closing Bell** from the museum approach. The field map's Contract Index marks each start. For Greenway Sprint, follow the trail markings around the courthouse to the first gate. Enter the Five & Dime or Motor Works with **F**. The garage sells four cars, and purchased models can be recalled at the counter.

Open **Exhibition races** from the title or pause menu for Greenway Trail Sprint, Downtown Circuit, or Square Drift. These modes provide a loaner and do not advance or overwrite your contract save. Use **Leave race** in the pause menu or at the finish to return.

Xbox layout: left stick moves and steers, RT accelerates, LT brakes and reverses, right stick looks, LB mounts or exits, A jumps or handbrakes, B interacts, and Menu pauses. Use the [standalone controller checker](/pad-check.html) to track live inputs, confirm rumble you can actually feel, and export the locally saved results.

Continue restores the original v1 save slot. If a new building blocks an old position, Continue places you just outside the obstruction instead of wrecking the saved vehicle. Jobs autosave on completion; the running game also autosaves every 60 seconds, on pause, and when leaving the page. Saves belong to the exact browser origin: a hosted build cannot read saves from `127.0.0.1`, and private browsing or another browser has separate storage.

**Balanced** defaults to fixed 100% internal resolution, shadows, and a 265 m view distance on hardware. **Performance** runs at fixed 70%, without shadows, at 180 m. **Cinematic** runs at fixed 100%, with shadows, a 385 m view distance and local wet-road reflections. A recognized software renderer starts at fixed 40% without shadows. The HUD stays at display resolution. Settings allow explicit overrides, including opt-in auto scaling.

Player-controlled cars run a 60 Hz Rapier suspension and collision model. The bike and ambient traffic retain their lighter movement models. The procedural map is a gameplay adaptation; see [Credits](CREDITS.md) for OpenStreetMap coverage and licensing.

## Verification

```sh
npm run typecheck
npm run build
npx playwright install chromium
npm run verify
npm run preview -- --port 4173 --strictPort
# With preview running, in another shell:
npm run verify:contracts
npm run verify:gpu
```

The Windows smoke suite uses 1920×1080 headless Chromium with the D3D11 hardware adapter. It exercises walking and driving via keyboard, checks NPC pools, and records screenshots and `artifacts/verification.json`. It also checks four three-minute traffic simulations at the normal 12-car density for queues of three or more cars stopped for over ten seconds. The contract suite uses keyboard and UI clicks from a fresh session, with read-only telemetry for steering and assertions. The GPU probe pins native resolution with shadows on and captures separate quiet and rainy night-pursuit workloads. `VERIFY_RENDERER=headed` is available if headless hardware WebGL is unavailable.

`VERIFY_RENDERER=swiftshader npm run verify` checks the software path (PowerShell: `$env:VERIFY_RENDERER='swiftshader'; npm run verify`). Both modes reject gameplay failures, browser errors, and external requests. The 33 ms mean frame-time gate applies only when the game detects a hardware adapter. The software run must select and hold Low; its actual 120-frame mean is recorded as informational. `OUTPUT_DIR` and `VERIFY_URL` can redirect artifacts and the preview origin.

City layout is authored in `src/world/mapData.ts`. `src/world/roadGraph.ts` converts the map into lanes; chunk rendering is in `src/world/city.ts` and `src/world/props.ts`. The fixed 60 Hz simulation and render loop are separate.
