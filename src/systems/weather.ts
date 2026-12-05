import * as THREE from 'three';

const TAU = Math.PI * 2;
const smooth = THREE.MathUtils.smoothstep;
const wrapHour = (hour: number) => ((hour % 24) + 24) % 24;

function generator(seed: number) {
  return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
}

function horizonArt() {
  const w = 1024, h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, w, h);
  const rng = generator(2481);

  for (let i = 0; i < 17; i++) {
    const x = i * w / 17 + rng() * 27;
    const y = 76 + rng() * 43;
    const width = 19 + rng() * 52;
    const height = 1.4 + rng() * 3.4;
    const alpha = 85 + Math.round(rng() * 105);
    ctx.fillStyle = `rgb(0,0,${alpha})`;
    for (const offset of [-w, 0, w]) {
      const p = x + offset;
      ctx.beginPath();
      ctx.moveTo(p - width * .55, y);
      ctx.bezierCurveTo(p - width * .33, y - .2 * height, p - width * .36, y - 1.1 * height, p - width * .13, y - .63 * height);
      ctx.bezierCurveTo(p + width * .01, y - 1.6 * height, p + width * .19, y - height, p + width * .25, y - .42 * height);
      ctx.quadraticCurveTo(p + width * .35, y - .5 * height, p + width * .51, y);
      ctx.quadraticCurveTo(p + width * .17, y + .52 * height, p - width * .55, y);
      ctx.fill();
    }
  }

  ctx.globalCompositeOperation = 'lighter';
  for (let layer = 0; layer < 2; layer++) {
    ctx.fillStyle = layer ? '#00ff00' : '#ff0000';
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let i = 0; i <= 256; i++) {
      const a = i / 256 * TAU;
      const profile = layer
        ? 2.6 * Math.sin(a * 6 + .5) + 2.4 * Math.cos(a * 3 - 1) + 1.0 * Math.cos(a * 13)
        : 3.8 * Math.cos(a * 4 + .6) + 2.1 * Math.sin(a * 9) + 1.1 * Math.cos(a * 15);
      ctx.lineTo(i / 256 * w, 127 + layer * 2.4 + profile);
    }
    ctx.lineTo(w, h);
    ctx.fill();
  }
  const art = new THREE.CanvasTexture(canvas);
  art.wrapS = THREE.RepeatWrapping;
  art.colorSpace = THREE.NoColorSpace;
  return art;
}

function makeSky() {
  const uniforms = {
    art: { value: horizonArt() }, upper: { value: new THREE.Color() },
    lower: { value: new THREE.Color() }, distant: { value: new THREE.Color() },
    ridge: { value: new THREE.Color() }, cloud: { value: new THREE.Color() },
    solar: { value: new THREE.Vector3() }, sunlight: { value: new THREE.Color() },
    moonlight: { value: new THREE.Color('#ddebf3') },
    day: { value: 1 }, drift: { value: 0 }, wetness: { value: 0 },
  };
  const material = new THREE.ShaderMaterial({
    uniforms, side: THREE.BackSide, depthWrite: false, toneMapped: false,
    vertexShader: `
      varying vec3 ray;
      varying vec2 st;
      void main() {
        ray = position;
        st = uv;
        vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.);
        gl_Position = clip.xyww;
      }`,
    fragmentShader: `
      uniform sampler2D art;
      uniform vec3 upper, lower, distant, ridge, cloud, solar, sunlight, moonlight;
      uniform float day, drift, wetness;
      varying vec3 ray;
      varying vec2 st;
      void main() {
        vec3 dir = normalize(ray);
        float height = max(0., dir.y);
        float sunlightDot = dot(dir, solar);
        float fade = 1.-wetness*.76;
        vec3 ink = mix(lower, upper, smoothstep(-.045,.52,height));
        float glow = max(0.,sunlightDot);
        glow *= glow; glow *= glow; glow *= glow;
        ink = mix(ink, sunlight, glow*.27*fade*day);
        float disc = smoothstep(.99984, .99990, sunlightDot);
        ink = mix(ink, sunlight, disc * fade);
        float moon = smoothstep(.99989,.99994,-sunlightDot);
        ink = mix(ink,moonlight,moon*(1.-day)*fade);
        vec3 marks = texture2D(art,st).rgb;
        float cloudInk = texture2D(art,vec2(st.x+drift,st.y)).b;
        ink = mix(ink,cloud,cloudInk*(.43+wetness*.23));
        ink = mix(ink,distant,marks.r);
        ink = mix(ink,ridge,marks.g);
        gl_FragColor = vec4(ink, 1.);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 9000;
  return { mesh, uniforms };
}

function makeRain() {
  const rng = generator(169);
  const count = 240;
  const coords = new Float32Array(count * 6), tips = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const x = rng() * 44, y = rng() * 28, z = rng() * 44;
    coords.set([x, y, z, x, y, z], i * 6);
    tips[i * 2 + 1] = .36 + rng() * .38;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(coords, 3));
  geo.setAttribute('tip', new THREE.BufferAttribute(tips, 1));
  const uniforms = { time: { value: 0 }, focus: { value: new THREE.Vector2() }, alpha: { value: 0 } };
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms, toneMapped: false,
    vertexShader: `
      uniform float time;
      uniform vec2 focus;
      attribute float tip;
      void main() {
        vec2 xz = mod(position.xz + vec2(time*2., 0.) - focus, 44.) - 22. + focus;
        float y = mod(position.y - time*16., 28.);
        gl_Position = projectionMatrix * viewMatrix * vec4(xz.x - tip*.125, y+tip, xz.y, 1.);
      }`,
    fragmentShader: `
      uniform float alpha;
      void main() {
        gl_FragColor = vec4(.56, .71, .76, alpha);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.LineSegments(geo, material);
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { mesh, uniforms };
}

function swatches(day: string, dusk: string, night: string, rain: string) {
  return [day, dusk, night, rain].map(s => new THREE.Color(s));
}

const top = swatches('#609ea9', '#3c5eb0', '#17346d', '#718b96');
const bottom = swatches('#f5dbad', '#f2b395', '#657da4', '#b9c6c7');
const far = swatches('#bdbea4', '#a59bb2', '#496486', '#a2afad');
const near = swatches('#9dab94', '#8a8ca3', '#384e72', '#899c99');
const vapor = swatches('#fff0d5', '#f2c5ae', '#8899b8', '#cbcecd');
const direct = swatches('#ffe5b9', '#ffbd9c', '#a5c6ff', '#d1d9dc');
const dome = swatches('#fff1d8', '#cbdcff', '#a0bdfd', '#dce5ea');
const ground = swatches('#d6a67a', '#d49a90', '#6276a2', '#99a6aa');

export class Weather {
  hour = 16.15;
  wet = 0;
  night = 0;
  readonly groundLight = new THREE.Color();
  private elapsed = 0;
  private readonly sky = makeSky();
  private readonly rain = makeRain();
  private readonly sun = new THREE.DirectionalLight(0xffffff, 2);
  private readonly hemi = new THREE.HemisphereLight();
  private readonly fog = new THREE.Fog(0xe6d2b2, 175, 1350);
  private readonly solar = new THREE.Vector3();
  private readonly daySun = new THREE.Color('#fff3cf');
  private readonly duskSun = new THREE.Color('#ffe1ae');
  private twilight = 0;
  private daylight = 1;

  constructor(scene: THREE.Scene) {
    scene.add(this.sky.mesh, this.rain.mesh, this.hemi, this.sun, this.sun.target);
    scene.fog = this.fog;
    this.sun.shadow.mapSize.set(1024, 1024);
    Object.assign(this.sun.shadow.camera, { left: -55, right: 55, top: 55, bottom: -55, near: 1, far: 275 });
    this.sun.shadow.camera.updateProjectionMatrix();
    this.sun.shadow.bias = -.00045;
    this.sun.shadow.normalBias = .065;
    this.shadows(true);
    this.update(0, 0, 0);
  }

  shadows(enabled: boolean) {
    this.sun.castShadow = enabled;
  }

  captureRain(x:number,z:number) {
    this.elapsed=150;
    this.update(0,x,z);
  }

  private tint(target: THREE.Color, palette: THREE.Color[]) {
    target.copy(palette[0]).lerp(palette[1], this.twilight).lerp(palette[2], this.night)
      .lerp(palette[3], this.wet * (.65 * this.daylight + .065));
  }

  update(dt: number, x: number, z: number) {
    this.elapsed += dt;
    this.hour = wrapHour(this.hour + dt / 33);
    const az = (this.hour - 6) * TAU / 24, altitude = Math.sin(az);
    this.solar.set(Math.cos(az) * .92 + altitude * .1, altitude * .87, Math.cos(az) * .27 - altitude * .46).normalize();
    this.night = 1 - smooth(altitude, -.26, .08);
    this.twilight = 1 - smooth(altitude, .04, .48);
    this.daylight = 1 - this.night;
    const front = Math.sin(this.elapsed / 61 - 1.2) * .73 + Math.sin(this.elapsed / 42 - 1.8) * .27;
    this.wet = smooth(front, .46, .77);

    const s = this.sky.uniforms;
    this.tint(s.upper.value, top);
    this.tint(s.lower.value, bottom);
    this.tint(s.distant.value, far);
    this.tint(s.ridge.value, near);
    this.tint(s.cloud.value, vapor);
    s.solar.value.copy(this.solar);
    s.sunlight.value.copy(this.daySun).lerp(this.duskSun, this.twilight);
    s.day.value = this.daylight;
    s.drift.value = (this.elapsed * .00036) % 1;
    s.wetness.value = this.wet;

    this.fog.color.copy(s.lower.value).lerp(s.distant.value, .40);
    this.fog.near = 175 - this.wet * 90;
    this.fog.far = 1350 - this.wet * 720;
    this.tint(this.hemi.color, dome);
    this.tint(this.hemi.groundColor, ground);
    this.hemi.intensity = 1.32 + this.night * .19 + this.wet * .12;
    this.tint(this.sun.color, direct);
    const horizonFade = smooth(Math.abs(altitude + .16), .012, .14);
    this.sun.intensity = (1.72 - this.night * .83) * (1 - this.wet * .61) * horizonFade;
    this.sun.target.position.set(Math.round(x * .5) * 2, 0, Math.round(z * .5) * 2);
    const side = altitude < -.16 ? -1 : 1;
    this.sun.position.copy(this.solar).multiplyScalar(side * 123);
    this.sun.position.y = Math.max(this.sun.position.y, 17);
    const directWeight=this.sun.intensity*this.sun.position.y/this.sun.position.length();
    this.groundLight.setRGB(
      (this.hemi.color.r*this.hemi.intensity+this.sun.color.r*directWeight)/Math.PI,
      (this.hemi.color.g*this.hemi.intensity+this.sun.color.g*directWeight)/Math.PI,
      (this.hemi.color.b*this.hemi.intensity+this.sun.color.b*directWeight)/Math.PI
    );
    this.sun.position.add(this.sun.target.position);

    this.rain.mesh.visible = this.wet > .035;
    if (this.rain.mesh.visible) {
      this.rain.uniforms.time.value = this.elapsed % 308;
      this.rain.uniforms.focus.value.set(x, z);
      this.rain.uniforms.alpha.value = this.wet * .30;
    }
  }
}
