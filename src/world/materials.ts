import * as THREE from 'three';

type Surface = 'brick' | 'stone' | 'asphalt' | 'paving' | 'roof' | 'grass';
type Surfaces = { [K in Surface]: THREE.MeshStandardMaterial };
type RGB = readonly [number, number, number];
type Joints = {
  columns: number;
  rows: number;
  stagger?: boolean;
  gap: number;
  bevel: number;
  depth: number;
  pigment: RGB;
};
type Profile = {
  size: readonly [number, number];
  pigment: RGB;
  mottle: number;
  aggregate: number;
  grainHeight: number;
  roughness: number;
  normalStrength: number;
  joints?: Joints;
};

const resolution = 512;
const mask = resolution - 1;
const wall = [2, 1.35] as const;
const floor = [3, 3] as const;
const profiles = {
  brick: {
    size: wall, pigment: [147, 84, 63], mottle: 5, aggregate: 11, grainHeight: .0014,
    roughness: .91, normalStrength: .63,
    joints: { columns: 8, rows: 18, stagger: true, gap: .008, bevel: .009, depth: .004, pigment: [176, 158, 135] },
  },
  stone: {
    size: wall, pigment: [196, 179, 153], mottle: 8, aggregate: 8, grainHeight: .0018,
    roughness: .89, normalStrength: .52,
    joints: { columns: 4, rows: 6, stagger: true, gap: .012, bevel: .018, depth: .005, pigment: [157, 144, 126] },
  },
  asphalt: {
    size: floor, pigment: [78, 79, 78], mottle: 3, aggregate: 14, grainHeight: .0011,
    roughness: .87, normalStrength: .40,
  },
  paving: {
    size: floor, pigment: [169, 159, 144], mottle: 4, aggregate: 8, grainHeight: .0008,
    roughness: .91, normalStrength: .42,
    joints: { columns: 3, rows: 3, gap: .008, bevel: .013, depth: .0035, pigment: [130, 121, 110] },
  },
  roof: {
    size: floor, pigment: [79, 77, 74], mottle: 3, aggregate: 6, grainHeight: .0007,
    roughness: .84, normalStrength: .36,
    joints: { columns: 3, rows: 2, gap: .009, bevel: .012, depth: .0024, pigment: [63, 61, 59] },
  },
  grass: {
    size: floor, pigment: [128, 140, 85], mottle: 9, aggregate: 15, grainHeight: .0017,
    roughness: .96, normalStrength: .35,
  },
} satisfies Record<Surface, Profile>;

type Maps = {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  aoMap: THREE.CanvasTexture;
};
let mapCache: Record<Surface, Maps> | undefined;

function hash(x: number, y: number, seed: number) {
  let n = Math.imul(x ^ seed, 0x27d4eb2d) ^ Math.imul(y + seed, 0x165667b1);
  n = Math.imul(n ^ (n >>> 15), 0x45d9f3b);
  return ((n ^ (n >>> 16)) >>> 0) / 0xffffffff * 2 - 1;
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => t * t * (3 - 2 * t);

function noise(fieldWidth: number, seed: number) {
  const knots = Float32Array.from({ length: fieldWidth * fieldWidth }, (_, i) =>
    hash(i % fieldWidth, Math.floor(i / fieldWidth), seed));
  const field = new Float32Array(resolution * resolution);
  for (let y = 0, i = 0; y < resolution; y++) {
    const py = y * fieldWidth / resolution, y0 = Math.floor(py), ty = smooth(py - y0);
    const top = y0 * fieldWidth, bottom = ((y0 + 1) % fieldWidth) * fieldWidth;
    for (let x = 0; x < resolution; x++, i++) {
      const px = x * fieldWidth / resolution, x0 = Math.floor(px), tx = smooth(px - x0);
      const x1 = (x0 + 1) % fieldWidth;
      field[i] = mix(mix(knots[top + x0], knots[top + x1], tx), mix(knots[bottom + x0], knots[bottom + x1], tx), ty);
    }
  }
  return field;
}

function canvasMap(colorSpace: THREE.ColorSpace = THREE.NoColorSpace) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = resolution;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Surface textures require a 2D canvas context');
  const image = context.createImageData(resolution, resolution);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = colorSpace;
  return { context, image, texture };
}

function bake(profile: Profile, broad: Float32Array, fine: Float32Array, speckle: Float32Array, seed: number): Maps {
  const albedo = canvasMap(THREE.SRGBColorSpace), normals = canvasMap(), occlusionRoughness = canvasMap();
  const rgb = albedo.image.data, nrm = normals.image.data, packed = occlusionRoughness.image.data;
  const height = new Float32Array(resolution * resolution);
  const [width, heightMeters] = profile.size;
  const [r, g, b] = profile.pigment;
  const joint = profile.joints;

  for (let y = 0, i = 0; y < resolution; y++) {
    const v = (y + .5) / resolution * (joint?.rows ?? 1);
    const row = Math.floor(v), rowFraction = v - row;
    const stagger = joint?.stagger && row % 2 ? .5 : 0;
    const vertical = Math.min(rowFraction, 1 - rowFraction) * heightMeters / (joint?.rows ?? 1);
    for (let x = 0; x < resolution; x++, i++) {
      const flicker = speckle[i], small = fine[i], large = broad[i];
      const grain = .73 * small + .27 * flicker;
      let face = 1, chip = 0, r0 = r, g0 = g, b0 = b, relief = 0;
      if (joint) {
        const u = (x + .5) / resolution * joint.columns + stagger;
        const col = Math.floor(u), fraction = u - col;
        const horizontal = Math.min(fraction, 1 - fraction) * width / joint.columns;
        const edge = Math.min(vertical, horizontal);
        face = smooth(Math.max(0, Math.min(1, (edge - joint.gap * .5 + small * .0017) / joint.bevel)));
        relief = joint.depth * face;
        chip = hash(col % joint.columns, row, seed) * profile.mottle;
        [r0, g0, b0] = joint.pigment;
      }
      const mottle = profile.mottle * large + chip;
      const shift = mottle + profile.aggregate * grain;
      const k = i * 4;
      rgb[k] = mix(r0, r + shift, face) + grain * (1 - face) * 6;
      rgb[k + 1] = mix(g0, g + shift, face) + grain * (1 - face) * 6;
      rgb[k + 2] = mix(b0, b + shift * .85, face) + grain * (1 - face) * 5;
      rgb[k + 3] = 255;
      packed[k] = 248 + 5 * large + 3 * small - 50 * (1 - face);
      packed[k + 1] = 244 + 9 * grain - 7 * large + 6 * (1 - face);
      packed[k + 2] = packed[k + 3] = 255;
      height[i] = relief + profile.grainHeight * grain * mix(.45, 1, face);
    }
  }

  const du = resolution / (2 * width), dv = resolution / (2 * heightMeters);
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

  for (const { context, image } of [albedo, normals, occlusionRoughness]) context.putImageData(image, 0, 0);
  return {
    map: albedo.texture,
    normalMap: normals.texture,
    roughnessMap: occlusionRoughness.texture,
    aoMap: occlusionRoughness.texture,
  };
}

export function makeSurfaces(): Surfaces {
  const keys = Object.keys(profiles) as Surface[];
  if (!mapCache) {
    const broad = noise(8, 113), fine = noise(128, 57);
    const speckle = Float32Array.from({ length: resolution * resolution }, (_, i) =>
      hash(i & mask, Math.floor(i / resolution), 79));
    const baked = {} as Record<Surface, Maps>;
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      baked[key] = bake(profiles[key], broad, fine, speckle, 83 + 11 * i);
    }
    mapCache = baked;
  }

  const result = {} as Surfaces;
  for (const key of keys) {
    const profile: Profile = profiles[key];
    result[key] = new THREE.MeshStandardMaterial({
      ...mapCache[key],
      name: key,
      vertexColors: true,
      side: THREE.DoubleSide,
      roughness: profile.roughness,
      metalness: key === 'asphalt' ? .04 : 0,
      normalScale: new THREE.Vector2(profile.normalStrength, profile.normalStrength),
      aoMapIntensity: profile.joints ? .55 : .28,
    });
  }
  return result;
}
