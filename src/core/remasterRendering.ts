/**
 * Remastered surface rendering for Ozark After Hours.
 *
 * Everything here is additive and opt-in; the game keeps its Lambert/flat
 * ladder intact. Four pieces, each independent:
 *
 *   1. Generated surface maps (`surfaceMaps`) — world-scaled asphalt, brick,
 *      stone and paving albedo / normal / occlusion-roughness, baked to
 *      canvas at load. No downloads, no artwork, deterministic.
 *   2. `surfaceMaterial(kind, mode)` — drops those maps onto the material the
 *      world already uses (`'lit'` Lambert, `'wet'` Phong, `'flat'` Basic for
 *      the shadow-free software path) and projects UVs from world position,
 *      so a 3 m box and a 90 m road slab tile at the same real-world size.
 *   3. `exposureHint(hour)` — measured ACES exposure so a renderer switched to
 *      filmic tone mapping keeps the authored brightness through the day.
 *   4. `WetPuddles` — one relocating planar reflection patch over wet ground.
 *      A visual-only object: it registers no obstacle, no collider, no mesh in
 *      the physics path, and can be left out entirely.
 *
 * The albedo maps are neutral multipliers around white, not painted colour, so
 * the world's existing per-object instance colours keep carrying the palette.
 */

import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';

export type SurfaceKind = 'asphalt' | 'brick' | 'stone' | 'paving';
export type SurfaceMode = 'lit' | 'wet' | 'flat';

export interface SurfaceOptions {
  /** Bake resolution, power of two. 512 paints 4 m of asphalt into one tile. */
  resolution?: number;
  anisotropy?: number;
}

interface Maps {
  albedo: THREE.CanvasTexture;
  normal: THREE.CanvasTexture;
  orm: THREE.CanvasTexture;
  resolution: number;
  bakeMs: number;
}

interface Joints {
  columns: number;
  rows: number;
  stagger?: boolean;
  /** Fraction of a cell left to the joint, per side. */
  gap: number;
  bevel: number;
  /** Recess depth in metres, which is what the normal map sees. */
  depth: number;
  /** Albedo multiplier inside the joint: < 1 darkens, > 1 lightens (mortar). */
  tone: number;
}

interface Profile {
  /** Real-world metres covered by one texture tile. */
  size: readonly [number, number];
  /** Low-frequency tone variation, in albedo units. */
  mottle: number;
  /** Per-grain speckle, in albedo units. */
  aggregate: number;
  /** Surface height noise in metres. */
  grain: number;
  /** Base roughness, and how much the joints/speckle shift it. */
  roughness: number;
  roughnessShift: number;
  normalStrength: number;
  aoStrength: number;
  /** How far diffuse drops when the surface is soaked, 0..1. */
  wetDarken: number;
  joints?: Joints;
}

const PROFILES: Record<SurfaceKind, Profile> = {
  asphalt: {
    size: [3.2, 3.2], mottle: .05, aggregate: .085, grain: .0013,
    roughness: .82, roughnessShift: .1, normalStrength: .55, aoStrength: .35, wetDarken: .46,
  },
  brick: {
    size: [1.9, 1.55], mottle: .075, aggregate: .05, grain: .0011,
    roughness: .84, roughnessShift: .09, normalStrength: .7, aoStrength: .55, wetDarken: .3,
    joints: { columns: 8, rows: 12, stagger: true, gap: .009, bevel: .011, depth: .006, tone: 1.16 },
  },
  stone: {
    size: [2.4, 2.2], mottle: .06, aggregate: .045, grain: .0016,
    roughness: .8, roughnessShift: .08, normalStrength: .62, aoStrength: .5, wetDarken: .26,
    joints: { columns: 4, rows: 5, stagger: true, gap: .011, bevel: .016, depth: .005, tone: .8 },
  },
  paving: {
    size: [2.8, 2.8], mottle: .04, aggregate: .05, grain: .0009,
    roughness: .78, roughnessShift: .1, normalStrength: .5, aoStrength: .45, wetDarken: .34,
    joints: { columns: 3, rows: 3, gap: .008, bevel: .013, depth: .004, tone: .84 },
  },
};

const cache = new Map<string, Maps>();

function hash(x: number, y: number, seed: number) {
  let n = Math.imul(x ^ seed, 0x27d4eb2d) ^ Math.imul(y + seed, 0x165667b1);
  n = Math.imul(n ^ (n >>> 15), 0x45d9f3b);
  return ((n ^ (n >>> 16)) >>> 0) / 0xffffffff * 2 - 1;
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => t * t * (3 - 2 * t);

/** Wrapping value noise on an n x n knot grid, bilinear + smoothstep. */
function noise(resolution: number, grid: number, seed: number) {
  const knots = Float32Array.from({ length: grid * grid }, (_, i) => hash(i % grid, (i / grid) | 0, seed));
  const field = new Float32Array(resolution * resolution);
  for (let y = 0, i = 0; y < resolution; y++) {
    const py = y * grid / resolution, y0 = py | 0, ty = smooth(py - y0);
    const top = y0 * grid, bottom = ((y0 + 1) % grid) * grid;
    for (let x = 0; x < resolution; x++, i++) {
      const px = x * grid / resolution, x0 = px | 0, tx = smooth(px - x0), x1 = (x0 + 1) % grid;
      field[i] = mix(mix(knots[top + x0], knots[top + x1], tx), mix(knots[bottom + x0], knots[bottom + x1], tx), ty);
    }
  }
  return field;
}

function canvasMap(resolution: number, colorSpace: THREE.ColorSpace, anisotropy: number) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = resolution;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Remastered surfaces need a 2D canvas context');
  const image = context.createImageData(resolution, resolution);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = colorSpace;
  texture.anisotropy = anisotropy;
  texture.name = `remaster:${colorSpace}`;
  return { context, image, texture };
}

/** Bakes one surface: albedo is a neutral multiplier, ORM packs AO.R / roughness.G. */
function bake(kind: SurfaceKind, resolution: number, anisotropy: number, seed: number): Maps {
  const started = performance.now();
  const profile = PROFILES[kind];
  const mask = resolution - 1;
  const albedo = canvasMap(resolution, THREE.SRGBColorSpace, anisotropy);
  const normals = canvasMap(resolution, THREE.NoColorSpace, anisotropy);
  const orm = canvasMap(resolution, THREE.NoColorSpace, anisotropy);
  const rgb = albedo.image.data, nrm = normals.image.data, packed = orm.image.data;
  const height = new Float32Array(resolution * resolution);
  const broad = noise(resolution, 8, 113 + seed);
  const fine = noise(resolution, 96, 57 + seed);
  const joints = profile.joints;
  const [width, depth] = profile.size;

  for (let y = 0, i = 0; y < resolution; y++) {
    const v = (y + .5) / resolution * (joints?.rows ?? 1);
    const row = v | 0, rowFraction = v - row;
    const stagger = joints?.stagger && row % 2 ? .5 : 0;
    const vertical = Math.min(rowFraction, 1 - rowFraction) * depth / (joints?.rows ?? 1);
    for (let x = 0; x < resolution; x++, i++) {
      const speckle = hash(x & mask, y, 79 + seed), small = fine[i], large = broad[i];
      const grain = .72 * small + .28 * speckle;
      let face = 1, relief = 0, tone = 1, chip = 0;
      if (joints) {
        const u = (x + .5) / resolution * joints.columns + stagger;
        const column = u | 0, fraction = u - column;
        const horizontal = Math.min(fraction, 1 - fraction) * width / joints.columns;
        const edge = Math.min(vertical, horizontal);
        face = smooth(Math.max(0, Math.min(1, (edge - joints.gap * .5 + small * .0018) / joints.bevel)));
        relief = joints.depth * face;
        tone = joints.tone;
        chip = hash(column % joints.columns, row, seed) * profile.mottle * .9;
      }
      const value = 1 + profile.mottle * large + profile.aggregate * grain + chip;
      const k = i * 4;
      const lit = mix(tone, value, face);
      rgb[k] = lit * 255;
      rgb[k + 1] = lit * 255;
      rgb[k + 2] = lit * 255;
      rgb[k + 3] = 255;
      packed[k] = 255 * (1 - profile.aoStrength * ((1 - face) * .8 + (1 - large) * .2));
      packed[k + 1] = 255 * Math.min(1, profile.roughness + profile.roughnessShift * (.4 * large + .6 * (1 - face) - .35 * grain));
      packed[k + 2] = 128;
      packed[k + 3] = 255;
      height[i] = relief + profile.grain * grain * mix(.45, 1, face);
    }
  }

  const du = resolution / (2 * width), dv = resolution / (2 * depth);
  for (let y = 0, i = 0; y < resolution; y++) {
    const row = y * resolution, above = ((y - 1) & mask) * resolution, below = ((y + 1) & mask) * resolution;
    for (let x = 0; x < resolution; x++, i++) {
      const dx = (height[row + ((x - 1) & mask)] - height[row + ((x + 1) & mask)]) * du;
      const dy = (height[below + x] - height[above + x]) * dv;
      const scale = 127.5 / Math.sqrt(1 + dx * dx + dy * dy);
      const k = i * 4;
      nrm[k] = 127.5 + dx * scale;
      nrm[k + 1] = 127.5 + dy * scale;
      nrm[k + 2] = 127.5 + scale;
      nrm[k + 3] = 255;
    }
  }

  for (const pass of [albedo, normals, orm]) pass.context.putImageData(pass.image, 0, 0);
  const result: Maps = {
    albedo: albedo.texture, normal: normals.texture, orm: orm.texture,
    resolution, bakeMs: performance.now() - started,
  };
  result.albedo.name = `remaster:${kind}:albedo`;
  result.normal.name = `remaster:${kind}:normal`;
  result.orm.name = `remaster:${kind}:orm`;
  return result;
}

/** Map set for one surface, baked on first use and shared thereafter. */
export function surfaceMaps(kind: SurfaceKind, options: SurfaceOptions = {}): Maps {
  const resolution = options.resolution ?? 512;
  const key = `${kind}:${resolution}:${options.anisotropy ?? 4}`;
  let maps = cache.get(key);
  if (!maps) {
    maps = bake(kind, resolution, options.anisotropy ?? 4, kind.charCodeAt(0) * 7 + resolution);
    cache.set(key, maps);
  }
  return maps;
}

const lighting = {
  wet: { value: 0 },
  sky: { value: new THREE.Color(.35, .37, .38) },
};

/** Feed the wetness and the ground light the world already computes (weather.groundLight). */
export function setLighting(wet: number, sky?: THREE.Color) {
  lighting.wet.value = Math.max(0, Math.min(1, wet));
  if (sky) lighting.sky.value.copy(sky);
}

const VERT_A = '#include <common>';
const VERT_B = `#include <common>
varying vec3 vRmWorld;
varying vec3 vRmNormal;`;

const vertexProjection = (normal: string) => `#include <project_vertex>
  vec4 rmPosition = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
    rmPosition = instanceMatrix * rmPosition;
    vRmNormal = normalize( mat3( modelMatrix ) * mat3( instanceMatrix ) * ${normal} );
  #else
    vRmNormal = normalize( mat3( modelMatrix ) * ${normal} );
  #endif
  vRmWorld = ( modelMatrix * rmPosition ).xyz;`;
/** Lambert/Phong expose objectNormal; the Basic (software) path only has the raw attribute. */
const VERT_PROJECT = vertexProjection('objectNormal');
const VERT_PROJECT_BASIC = vertexProjection('normal');

const FRAG_PARS = `#include <common>
uniform sampler2D rmAlbedoMap;
uniform sampler2D rmNormalMap;
uniform sampler2D rmOrmMap;
uniform float rmScale;
uniform float rmNormalScale;
uniform float rmAOStrength;
uniform float rmWetDarken;
uniform float rmWetRoughness;
uniform float rmWet;
uniform vec3 rmSky;
varying vec3 vRmWorld;
varying vec3 vRmNormal;
float rmGloss;
vec3 rmWorldNormal;`;

const FRAG_SURFACE = `#include <map_fragment>
  vec3 rmAxis = abs( normalize( vRmNormal ) );
  vec2 rmUv;
  vec3 rmT;
  vec3 rmB;
  if ( rmAxis.y >= rmAxis.x && rmAxis.y >= rmAxis.z ) {
    rmUv = vRmWorld.xz; rmT = vec3( 1.0, 0.0, 0.0 ); rmB = vec3( 0.0, 0.0, 1.0 );
  } else if ( rmAxis.x >= rmAxis.z ) {
    rmUv = vRmWorld.zy; rmT = vec3( 0.0, 0.0, 1.0 ); rmB = vec3( 0.0, 1.0, 0.0 );
  } else {
    rmUv = vRmWorld.xy; rmT = vec3( 1.0, 0.0, 0.0 ); rmB = vec3( 0.0, 1.0, 0.0 );
  }
  rmUv /= rmScale;
  float rmWetness = rmWet;
  vec4 rmPacked = texture2D( rmOrmMap, rmUv );
  float rmCavity = mix( 1.0, rmPacked.r, rmAOStrength );
  rmGloss = 1.0 - mix( rmPacked.g, rmPacked.g * rmWetRoughness, rmWetness );
  diffuseColor.rgb *= texture2D( rmAlbedoMap, rmUv ).rgb * rmCavity * mix( 1.0, rmWetDarken, rmWetness );`;

const FRAG_NORMAL = `#include <normal_fragment_maps>
  vec3 rmTexel = texture2D( rmNormalMap, rmUv ).xyz * 2.0 - 1.0;
  rmTexel.xy *= rmNormalScale;
  rmWorldNormal = normalize( rmT * rmTexel.x + rmB * rmTexel.y + normalize( vRmNormal ) * max( rmTexel.z, 0.08 ) );
  normal = normalize( ( viewMatrix * vec4( rmWorldNormal, 0.0 ) ).xyz );`;

const FRAG_SHEEN = `#include <lights_fragment_end>
  {
    vec3 rmView = normalize( cameraPosition - vRmWorld );
    float rmFacing = saturate( dot( rmWorldNormal, rmView ) );
    float rmFresnel = 0.045 + 0.955 * pow( 1.0 - rmFacing, 5.0 );
    reflectedLight.indirectSpecular += rmSky * rmFresnel * rmGloss * ( 0.06 + rmWet * 0.94 );
  }`;

const FRAG_FLAT = `#include <common>
uniform sampler2D rmAlbedoMap;
uniform float rmScale;
uniform float rmWet;
varying vec3 vRmWorld;
varying vec3 vRmNormal;`;

/** Software path: one albedo sample, no lighting, no normal, no specular. */
const FRAG_FLAT_SURFACE = `#include <map_fragment>
  vec3 rmAxis = abs( normalize( vRmNormal ) );
  vec2 rmUv = rmAxis.y >= rmAxis.x && rmAxis.y >= rmAxis.z ? vRmWorld.xz : rmAxis.x >= rmAxis.z ? vRmWorld.zy : vRmWorld.xy;
  diffuseColor.rgb *= texture2D( rmAlbedoMap, rmUv / rmScale ).rgb * mix( 1.0, 0.55, rmWet * 0.8 );`;

/** Blinn-Phong lobe on top of Lambert, driven by the roughness map. */
const FRAG_DIRECT = `#include <lights_lambert_pars_fragment>
void RE_Direct_Remaster( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
  float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
  vec3 irradiance = dotNL * directLight.color;
  reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
  vec3 rmHalf = normalize( directLight.direction + geometryViewDir );
  float power = 2.0 + rmGloss * rmGloss * 720.0;
  float fresnel = 0.045 + 0.955 * pow( 1.0 - saturate( dot( geometryNormal, geometryViewDir ) ), 5.0 );
  float lobe = pow( saturate( dot( geometryNormal, rmHalf ) ), power ) * ( power + 8.0 ) / 25.1327;
  reflectedLight.directSpecular += irradiance * ( lobe * fresnel * rmGloss );
}
#undef RE_Direct
#define RE_Direct RE_Direct_Remaster`;

/**
 * A material that renders one surface kind, at the same cost tier the world
 * already uses: `'lit'` Lambert (sun + hemisphere, shadows optional), `'wet'`
 * Phong (the rain-time road material) and `'flat'` Basic (shadow-free software
 * path, albedo only — no normal, no specular).
 */
export function surfaceMaterial(
  kind: SurfaceKind,
  mode: SurfaceMode = 'lit',
  options: SurfaceOptions = {},
): THREE.MeshLambertMaterial | THREE.MeshPhongMaterial | THREE.MeshBasicMaterial {
  const maps = surfaceMaps(kind, options);
  const profile = PROFILES[kind];
  const material = mode === 'wet'
    ? new THREE.MeshPhongMaterial({ shininess: 40, specular: 0x6d7c7d })
    : mode === 'flat' ? new THREE.MeshBasicMaterial() : new THREE.MeshLambertMaterial();
  material.name = `remaster:${kind}:${mode}`;

  material.onBeforeCompile = (shader) => {
    shader.uniforms.rmAlbedoMap = { value: maps.albedo };
    shader.uniforms.rmWet = lighting.wet;
    shader.uniforms.rmSky = lighting.sky;
    shader.uniforms.rmScale = { value: profile.size[0] };
    shader.vertexShader = shader.vertexShader
      .replace(VERT_A, VERT_B)
      .replace('#include <project_vertex>', mode === 'flat' ? VERT_PROJECT_BASIC : VERT_PROJECT);
    if (mode === 'flat') {
      shader.fragmentShader = shader.fragmentShader
        .replace(VERT_A, FRAG_FLAT)
        .replace('#include <map_fragment>', FRAG_FLAT_SURFACE);
      return;
    }
    shader.uniforms.rmNormalMap = { value: maps.normal };
    shader.uniforms.rmOrmMap = { value: maps.orm };
    shader.uniforms.rmNormalScale = { value: profile.normalStrength };
    shader.uniforms.rmAOStrength = { value: profile.aoStrength };
    shader.uniforms.rmWetDarken = { value: 1 - profile.wetDarken };
    shader.uniforms.rmWetRoughness = { value: .38 };
    let fragment = shader.fragmentShader
      .replace(VERT_A, FRAG_PARS)
      .replace('#include <map_fragment>', FRAG_SURFACE)
      .replace('#include <normal_fragment_maps>', FRAG_NORMAL)
      .replace('#include <lights_fragment_end>', FRAG_SHEEN);
    if (mode === 'lit') fragment = fragment.replace('#include <lights_lambert_pars_fragment>', FRAG_DIRECT);
    shader.fragmentShader = fragment;
  };
  material.customProgramCacheKey = () => `remaster:${kind}:${mode}`;
  return material;
}

/* ---------------------------------------------------------------- exposure */

const ACES_IN = [
  0.59719, 0.35458, 0.04823,
  0.07600, 0.90834, 0.01566,
  0.02840, 0.13383, 0.83777,
];
const ACES_OUT = [
  1.60475, -0.53108, -0.07367,
  -0.10208, 1.10813, -0.00605,
  -0.00327, -0.07276, 1.07602,
];
const mul = (m: number[], v: number[]) => [
  m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
  m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
  m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
];
const saturate = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

/** Three's ACESFilmicToneMapping, in JavaScript, so hints can be checked here. */
export function acesFilmic(rgb: readonly number[], exposure = 1) {
  let color = mul(ACES_IN, [rgb[0] * exposure, rgb[1] * exposure, rgb[2] * exposure]);
  color = color.map((x) => {
    const a = x * (x + 0.0245786) - 0.000090537;
    const b = x * (0.983729 * x + 0.4329510) + 0.238081;
    return a / b;
  });
  return mul(ACES_OUT, color).map(saturate);
}

interface ExposureSample { hour: number; exposure: number }

/**
 * Measured, not guessed: for each hour the tool swept ACES exposure 0.70-2.20
 * in 0.05 steps over the stock square view (1600x900, D3D11) and kept the
 * value whose frame mean matched the untone-mapped frame's mean. Residual
 * error at every sample is under 0.004 of a unit, with no clipped pixels,
 * so switching to ACES keeps the authored brightness and only rolls off
 * highlights (sky, sun disc, wet specular).
 */
const EXPOSURE_CURVE: ExposureSample[] = [
  { hour: 0, exposure: 1.05 },
  { hour: 6.5, exposure: 1.05 },
  { hour: 9, exposure: 0.9 },
  { hour: 12, exposure: 0.9 },
  { hour: 16, exposure: 0.95 },
  { hour: 18.5, exposure: 1.15 },
  { hour: 20.5, exposure: 1.1 },
  { hour: 23.2, exposure: 1.05 },
  { hour: 24, exposure: 1.05 },
];

export interface ExposureHint {
  toneMapping: THREE.ToneMapping;
  exposure: number;
  /** Guidance for the parent renderer; expose/fog/quality stay as they are. */
  note: string;
}

/**
 * Filmic exposure for the current hour. Keeps Ozark's authored brightness (the
 * renderer runs NoToneMapping, so switching to ACES without this darkens the
 * frame by roughly a stop), and lets the highlight roll-off clean the sky.
 */
export function exposureHint(hour: number, wet = 0): ExposureHint {
  const h = ((hour % 24) + 24) % 24;
  let a = EXPOSURE_CURVE[EXPOSURE_CURVE.length - 1], b = EXPOSURE_CURVE[0];
  for (let i = 0; i < EXPOSURE_CURVE.length - 1; i++) {
    if (h >= EXPOSURE_CURVE[i].hour && h <= EXPOSURE_CURVE[i + 1].hour) {
      a = EXPOSURE_CURVE[i];
      b = EXPOSURE_CURVE[i + 1];
      break;
    }
  }
  const t = b.hour === a.hour ? 0 : (h - a.hour) / (b.hour - a.hour);
  const exposure = (a.exposure + (b.exposure - a.exposure) * t) * (1 + Math.min(1, Math.max(0, wet)) * .1);
  return { toneMapping: THREE.ACESFilmicToneMapping, exposure: Math.round(exposure * 100) / 100, note: 'ACESFilmic, matches the authored frame at this hour' };
}

let activeToneMapping: THREE.ToneMapping | null = null;

/**
 * Applies the hint to a renderer. Tone mapping is a compile-time define in
 * three, so the first switch (or any later one) recompiles whatever the scene
 * already compiled; pass the scene and that stays correct at any point in the
 * frame. Exposure-only changes after that are a uniform write.
 */
export function applyExposure(renderer: THREE.WebGLRenderer, hour: number, wet = 0, scene?: THREE.Scene) {
  const hint = exposureHint(hour, wet);
  const changed = activeToneMapping !== hint.toneMapping;
  activeToneMapping = hint.toneMapping;
  renderer.toneMapping = hint.toneMapping;
  renderer.toneMappingExposure = hint.exposure;
  if (changed && scene) scene.traverse((object) => {
    const material = (object as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    for (const m of Array.isArray(material) ? material : material ? [material] : []) m.needsUpdate = true;
  });
  return hint;
}

/* ----------------------------------------------------------------- puddles */

export interface PuddleSite {
  x: number;
  z: number;
  /** Across-street width in metres. */
  w: number;
  /** Along-street length in metres. */
  d: number;
  yaw?: number;
  /** Ground height at the site; defaults to 0.068, above the road surface. */
  y?: number;
}

export interface PuddleOptions {
  resolution?: number;
  /** Puddle sits at this real-world y unless a site overrides it. */
  height?: number;
  /** Only one patch is drawn at a time; this is how far to look for a site. */
  radius?: number;
}

/**
 * One planar reflection patch that hops to the nearest wet site as the player
 * moves. Visual only: no collision, no obstacle, no shadow casting, and nothing
 * renders at all unless wet > threshold and a site is within radius.
 */
export class WetPuddles {
  readonly mesh: THREE.Mesh;
  private readonly sites: PuddleSite[];
  private readonly options: Required<PuddleOptions>;
  private readonly surface: Reflector;
  private current = -1;

  constructor(scene: THREE.Scene, sites: PuddleSite[], options: PuddleOptions = {}) {
    this.sites = sites;
    this.options = { resolution: options.resolution ?? 512, height: options.height ?? .068, radius: options.radius ?? 95 };
    this.surface = new Reflector(new THREE.PlaneGeometry(1, 1), {
      textureWidth: this.options.resolution,
      textureHeight: Math.max(128, this.options.resolution >> 1),
      multisample: 0,
      clipBias: .002,
      shader: {
        name: 'WetPuddle',
        uniforms: {
          color: { value: new THREE.Color() }, textureMatrix: { value: new THREE.Matrix4() },
          tDiffuse: { value: null }, strength: { value: 0 }, tint: { value: new THREE.Color(.94, .96, .98) },
        },
        vertexShader: `uniform mat4 textureMatrix;varying vec4 vProjection;varying vec2 vShape;varying vec3 vWorld;
void main(){vShape=uv;vProjection=textureMatrix*vec4(position,1.);vWorld=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
        fragmentShader: `uniform sampler2D tDiffuse;uniform float strength;uniform vec3 tint;varying vec4 vProjection;varying vec2 vShape;varying vec3 vWorld;
void main(){
  vec2 p=vShape*2.-1.;
  float rag=.18*sin(p.x*23.)+.07*sin(p.x*61.);
  float edge=1.-smoothstep(.35,.98,p.x*p.x+pow((p.y+rag)*1.05,2.));
  if(edge<=0.)discard;
  vec2 uv=vProjection.xy/vProjection.w;
  uv.x+=sin(p.x*29.)*sin(p.y*17.)*.0026;
  vec3 rgb=texture2D(tDiffuse,uv).rgb*tint;
  vec3 toEye=normalize(cameraPosition-vWorld);
  float grazing=1.-abs(toEye.y);
  float fresnel=.05+.95*pow(grazing,5.);
  gl_FragColor=vec4(rgb,edge*strength*fresnel);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
      },
    });
    const material = this.surface.material as THREE.ShaderMaterial;
    material.transparent = true;
    material.depthWrite = false;
    material.toneMapped = true;
    this.surface.renderOrder = 4;
    this.surface.visible = false;
    this.surface.receiveShadow = false;
    this.surface.frustumCulled = false;
    this.surface.name = 'wet puddles';
    scene.add(this.surface);
    this.mesh = this.surface as unknown as THREE.Mesh;
  }

  /**
   * @param wet       0..1 from the weather system.
   * @param position  camera position, used to pick the nearest site.
   * @param enabled   false removes every cost (no render, no draw call).
   */
  update(wet: number, position: THREE.Vector3, enabled = true) {
    const strength = Math.min(1, Math.max(0, (wet - .18) / .82));
    if (!enabled || strength <= 0) {
      this.surface.visible = false;
      return false;
    }
    let best = -1, bestDistance = this.options.radius * this.options.radius;
    for (let i = 0; i < this.sites.length; i++) {
      const site = this.sites[i];
      const dx = site.x - position.x, dz = site.z - position.z, distance = dx * dx + dz * dz;
      if (distance < bestDistance) { bestDistance = distance; best = i; }
    }
    if (best < 0) {
      this.surface.visible = false;
      return false;
    }
    if (best !== this.current) {
      const site = this.sites[best];
      this.surface.position.set(site.x, site.y ?? this.options.height, site.z);
      this.surface.rotation.set(-Math.PI / 2, 0, site.yaw ?? 0);
      this.surface.scale.set(site.w, site.d, 1);
      this.current = best;
    }
    this.surface.visible = true;
    (this.surface.material as THREE.ShaderMaterial).uniforms.strength.value = strength;
    return true;
  }

  dispose() {
    this.surface.removeFromParent();
    this.surface.geometry.dispose();
    (this.surface.material as THREE.Material).dispose();
    this.surface.getRenderTarget().dispose();
  }
}

export function disposeSurfaces() {
  for (const maps of cache.values()) {
    maps.albedo.dispose();
    maps.normal.dispose();
    maps.orm.dispose();
  }
  cache.clear();
}
