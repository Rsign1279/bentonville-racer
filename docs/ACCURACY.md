# Accuracy and scope

| Classification | What is in the build |
| --- | --- |
| **Measured** | Latitude/longitude converted into local meters from an OSM map extract centered on 36.372605° N, 94.208448° W. The Square polygon, named intersection centerlines, mapped building footprints, trails and tagged directions come from that extract. `node tools/audit-map.mjs` checks 20 independent named intersection samples against the raw centerlines; max computed offset 0.006175 m. This tests the transform, not survey accuracy. Eight logged USGS elevation point queries seed the terrain. |
| **Reference-photo-matched** | The courthouse is east of the Square with a flat stepped parapet, arched bays and pale masonry. The museum is on North Main with the brick Terry Block beside the pale Five & Dime facade. Square paths, lamp styling, the fountain and planting are authored against supplied daylight images. “Matched” describes form and palette, not individual brick, survey height or photogrammetric fidelity. |
| **Approximate** | Road widths where untagged, crossings, curbs, heights, storefront details, grades between elevation samples, weather and daylight (modeled for winter declination), car silhouette/interiors, arcade acceleration and grip. Geometry streams out to a wider downtown extent; hero detail is concentrated near the Square. North Main / Northwest 2nd / Northwest A / Central form the race loop; the A Street *Promenade* east of the park is not a race through-lane. Event gates and traffic conditions are fictional. |
| **Placeholder** | Distant buildings, limited animated pedestrians and ambient traffic (no collision model for ambient actors), interiors behind most windows, planted species beyond hero silhouettes, generic roof details, and simple park fountain water. Optional seasonal night lights are a procedural interpretation, not the photographed installation or crowd. The Crystal Bridges pond is outside the release area. |

## Vehicle decisions

“Toyota Spider” is interpreted as the Toyota MR2 Spyder W30. “DS Servolt” is interpreted as the DS 3 E-Tense; the source reports 0–100 km/h rather than 0–60 mph. The fifth car is the 2022 Subaru WRX Limited manual, chosen to add a different AWD class. The Chevrolet Camaro and Tesla Cybertruck are also playable. Research values and URLs are pinned in `src/cars/specs.ts`; results from `tools/physics.mjs` are game physics only.

## Graphics and device caveats

Performance limits stream radius and lighting. Balanced enables higher-resolution shadows and sky environment lighting. Cinematic raises shadow and draw distances and weather detail. On desktop Cinematic enables a planar puddle patch near the southwest corner of the Square; phones omit the extra render pass and cap internal DPR at 1.15. Other wet asphalt uses local lights, material response and skyline environment, not scene-wide SSR.

Procedural geometry and locally generated PBR textures are used in place of a glTF or KTX2 asset pipeline. Tilt permissions, runtime memory budgets and physical GPU performance vary by phone. The sim does not fetch live weather or track real-world traffic.
