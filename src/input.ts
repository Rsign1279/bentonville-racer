import './touch.css';

type Mode = 'auto' | 'keyboard' | 'touch' | 'tilt' | 'controller';
type Scheme = Exclude<Mode, 'auto'>;
type Action = 'camera' | 'reset' | 'pause' | 'map';
type TouchControl = 'steer' | 'pedals' | 'handbrake' | 'nitro';

const left = ['KeyA', 'ArrowLeft'];
const right = ['KeyD', 'ArrowRight'];
const forward = ['KeyW', 'ArrowUp'];
const backward = ['KeyS', 'ArrowDown'];
const boost = ['ShiftLeft', 'ShiftRight'];
const movement = new Set([...left, ...right, ...forward, ...backward, ...boost, 'Space']);
const keyActions: Record<string, Action> = {
  KeyC: 'camera',
  KeyR: 'reset',
  KeyP: 'pause',
  KeyM: 'map',
  Escape: 'pause',
};
const padActions: [number, Action][] = [[3, 'camera'], [1, 'reset'], [9, 'pause'], [8, 'map']];
const clamp = (n: number, min = 0, max = 1) => Math.max(min, Math.min(max, n));
const deadzone = (n: number, zone: number) => Math.sign(n) * clamp((Math.abs(n) - zone) / (1 - zone));
const padValue = (pad: Gamepad, index: number) => pad.buttons[index]?.value ?? 0;
const padPressed = (pad: Gamepad, index: number) => !!pad.buttons[index]?.pressed || padValue(pad, index) > 0.5;
const radial=(x:number,y:number,zone:number,curve:number)=>{
  const size=Math.hypot(x,y),rate=clamp((size-zone)/(1-zone))**curve;
  return size>zone?[x*rate/size,y*rate/size]:[0,0];
};
const padSteer=(pad:Gamepad)=>radial(pad.axes[0]??0,pad.axes[1]??0,.12,1.5)[0]||Number(padPressed(pad,15))-Number(padPressed(pad,14));

export class Controls {
  steer = 0;
  throttle = 0;
  brake = 0;
  handbrake = false;
  nitro = false;
  lookX=0;
  lookY=0;
  scheme: Scheme = 'keyboard';

  private selection: Mode = 'auto';
  private recent: Scheme = 'keyboard';
  private readonly keys = new Set<string>();
  private readonly layer: HTMLElement;
  private readonly steerZone: HTMLElement;
  private readonly pedals: HTMLElement;
  private readonly coarse = matchMedia('(any-pointer: coarse)');
  private readonly touches = new Map<TouchControl, { id: number; x: number; y: number }>();
  private touchSeen = navigator.maxTouchPoints > 0;
  private readonly pads = new Map<number, { active: boolean; buttons: boolean[] }>();
  private padIndex: number | undefined;
  private lastRumble = -Infinity;
  private listeningForTilt = false;
  private tiltAngle: number | undefined;
  private tiltZero: number | undefined;
  private tiltTarget = 0;
  private tiltSteer = 0;
  private tiltRequest: Promise<boolean> | undefined;
  private tiltSample: (() => void) | undefined;
  private readonly onAction: (action: string) => void;
  private readonly notify: (text: string) => void;

  constructor(root: HTMLElement, onAction: (action: string) => void, notify: (text: string) => void) {
    this.onAction = onAction;
    this.notify = notify;
    root.classList.add('racer-control-root');
    if (getComputedStyle(root).position === 'static') root.classList.add('racer-control-root-position');
    this.layer = document.createElement('div');
    this.layer.className = 'racer-touch';
    this.layer.setAttribute('role', 'group');
    this.layer.setAttribute('aria-label', 'Touch driving controls');
    this.layer.innerHTML = `
      <div class="racer-touch-zone racer-touch-steer" data-drive="steer" aria-label="Drag to steer">
        <span>‹</span><span>STEER</span><span>›</span>
      </div>
      <div class="racer-touch-aux">
        <button type="button" data-drive="handbrake">DRIFT</button>
        <button type="button" data-drive="nitro">NITRO</button>
      </div>
      <div class="racer-touch-zone racer-touch-pedals" data-drive="pedals" aria-label="Touch higher to accelerate or lower to brake">
        <span>THROTTLE</span><span>BRAKE</span>
      </div>`;
    this.steerZone = this.layer.querySelector<HTMLElement>('[data-drive="steer"]')!;
    this.pedals = this.layer.querySelector<HTMLElement>('[data-drive="pedals"]')!;
    root.append(this.layer);
    if (this.touchSeen || this.coarse.matches) this.recent = this.scheme = 'touch';
    this.showTouch();
    this.coarse.addEventListener('change', () => this.showTouch());
    window.addEventListener('keydown', this.keyDown);
    window.addEventListener('keyup', this.keyUp);
    window.addEventListener('blur', () => this.clear());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.clear();
    });
    root.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch' && !this.touchSeen) {
        this.touchSeen = true;
        this.showTouch();
      }
    }, { passive: true });
    this.layer.addEventListener('contextmenu', (e) => e.preventDefault());
    for (const zone of this.layer.querySelectorAll<HTMLElement>('[data-drive]')) {
      const control = zone.dataset.drive as TouchControl;
      zone.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || this.touches.has(control)) return;
        e.preventDefault();
        this.touches.set(control, { id: e.pointerId, x: e.clientX, y: e.clientY });
        zone.setPointerCapture(e.pointerId);
        zone.dataset.active = '';
        if (this.mode === 'auto') this.recent = 'touch';
      });
      zone.addEventListener('pointermove', (e) => {
        const touch = this.touches.get(control);
        if (touch?.id !== e.pointerId) return;
        touch.x = e.clientX;
        touch.y = e.clientY;
        if (this.mode === 'auto') this.recent = 'touch';
      });
      const release = (e: PointerEvent) => {
        if (this.touches.get(control)?.id !== e.pointerId) return;
        this.touches.delete(control);
        delete zone.dataset.active;
      };
      zone.addEventListener('pointerup', release);
      zone.addEventListener('pointercancel', release);
      zone.addEventListener('lostpointercapture', release);
    }
    window.addEventListener('gamepadconnected', (e) => {
      if (e.gamepad.mapping === 'standard') this.notify('Controller connected');
    });
    window.addEventListener('gamepaddisconnected', (e) => {
      if (e.gamepad.mapping !== 'standard') return;
      this.removePad(e.gamepad.index);
      this.notify('Controller disconnected');
    });
  }

  get mode(): Mode {
    return this.selection;
  }

  set mode(value: Mode) {
    if (this.selection === value) return;
    this.selection = value;
    this.clear();
    this.scheme = value === 'auto' ? this.recent : value;
    this.showTouch();
  }

  update(dt: number): void {
    this.resetOutputs();
    if (document.hidden) return;

    const pad = this.pollPads();
    this.scheme = this.selection === 'auto' ? this.recent : this.selection;
    if (this.scheme === 'controller') {
      if (!pad) return;
      this.steer = padSteer(pad);
      [this.lookX,this.lookY]=radial(pad.axes[2]??0,pad.axes[3]??0,.15,1.35);
      this.throttle = clamp(padValue(pad, 7));
      this.brake = clamp(padValue(pad, 6));
      this.handbrake = padPressed(pad, 0);
      this.nitro = padPressed(pad, 2);
      return;
    }
    if (this.scheme === 'keyboard') {
      const any = (codes: string[]) => codes.some((code) => this.keys.has(code));
      this.steer = Number(any(right)) - Number(any(left));
      this.throttle = Number(any(forward));
      this.brake = Number(any(backward));
      this.handbrake = this.keys.has('Space');
      this.nitro = any(boost);
      return;
    }

    if (this.scheme === 'tilt') {
      this.tiltSteer += (this.tiltTarget - this.tiltSteer) * (1 - Math.exp(-14 * clamp(dt, 0, 0.1)));
      this.steer = this.tiltSteer;
    } else {
      const thumb = this.touches.get('steer');
      if (thumb) {
        const { left, width } = this.steerZone.getBoundingClientRect();
        if (width > 0) this.steer = deadzone((thumb.x - left - width / 2) / (width * 0.43), 0.09);
      }
    }
    const pedal = this.touches.get('pedals');
    if (pedal) {
      const { top, height } = this.pedals.getBoundingClientRect();
      const amount = height > 0 ? deadzone((top + height / 2 - pedal.y) / (height * 0.43), 0.08) : 0;
      this.throttle = Math.max(0, amount);
      this.brake = Math.max(0, -amount);
    }
    this.handbrake = this.touches.has('handbrake');
    this.nitro = this.touches.has('nitro');
  }

  requestTilt(): Promise<boolean> {
    if (this.tiltRequest) return this.tiltRequest;
    this.tiltRequest = this.enableTilt().finally(() => { this.tiltRequest = undefined; });
    return this.tiltRequest;
  }

  rumble(amount: number): void {
    if (!Number.isFinite(amount) || amount <= 0) return;
    const now = performance.now();
    if (now - this.lastRumble < 85) return;
    const strength = clamp(amount);
    if (this.scheme === 'touch' || this.scheme === 'tilt') {
      if (navigator.vibrate) {
        this.lastRumble = now;
        navigator.vibrate(Math.round(10 + strength * 35));
      }
      return;
    }
    if (this.scheme !== 'controller' || this.padIndex === undefined) return;
    const pad = this.getPads().find(({ index }) => index === this.padIndex);
    if (!pad) return;
    this.lastRumble = now;
    try {
      if (pad.vibrationActuator?.playEffect) {
        void pad.vibrationActuator.playEffect('dual-rumble', {
          duration: 100,
          strongMagnitude: strength,
          weakMagnitude: strength * 0.65,
        }).catch(() => {});
      } else {
        const legacy = (pad as Gamepad & { hapticActuators?: { pulse(value: number, duration: number): Promise<boolean> }[] })
          .hapticActuators?.[0];
        if (legacy?.pulse) void legacy.pulse(strength, 100).catch(() => {});
      }
    } catch {}
  }

  clear(): void {
    this.keys.clear();
    for (const [control, touch] of this.touches) {
      const zone = this.layer.querySelector<HTMLElement>(`[data-drive="${control}"]`)!;
      if (zone.hasPointerCapture(touch.id)) zone.releasePointerCapture(touch.id);
      delete zone.dataset.active;
    }
    this.touches.clear();
    this.tiltSteer = 0;
    this.tiltTarget = 0;
    this.resetOutputs();
  }

  private resetOutputs(): void {
    this.steer = this.throttle = this.brake = 0;
    this.lookX=this.lookY=0;
    this.handbrake = this.nitro = false;
  }

  private showTouch(): void {
    this.layer.hidden = this.mode === 'auto'
      ? !(this.touchSeen || this.coarse.matches)
      : this.mode !== 'touch' && this.mode !== 'tilt';
    this.steerZone.hidden = this.mode === 'tilt';
  }

  private readonly keyDown = (e: KeyboardEvent): void => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    const target = e.target;
    if (target instanceof HTMLElement && (target.isContentEditable
      || target.closest('input, textarea, select, [role="textbox"]')
      || (e.code === 'Space' && target.closest('button, summary, a[href]')))) return;
    if (movement.has(e.code)) {
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
      if (this.mode === 'auto' || this.mode === 'keyboard') {
        this.keys.add(e.code);
        if (!e.repeat) this.recent = 'keyboard';
      }
    } else if (!e.repeat && Object.hasOwn(keyActions, e.code)) {
      this.onAction(keyActions[e.code]);
    }
  };

  private readonly keyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private getPads(): Gamepad[] {
    try {
      return Array.from(navigator.getGamepads?.() ?? []).filter((pad): pad is Gamepad =>
        !!pad && pad.connected && pad.mapping === 'standard');
    } catch {
      return [];
    }
  }

  private removePad(index: number): void {
    this.pads.delete(index);
    if (this.padIndex !== index) return;
    this.padIndex = undefined;
    if (this.recent === 'controller') this.recent = this.touchSeen || this.coarse.matches ? 'touch' : 'keyboard';
  }

  private pollPads(): Gamepad | undefined {
    const pads = this.getPads();
    for (const index of this.pads.keys()) {
      if (!pads.some((pad) => pad.index === index)) this.removePad(index);
    }
    let preferred: Gamepad | undefined;
    const actions = new Map<number, Action[]>();
    for (const pad of pads) {
      const prev = this.pads.get(pad.index);
      const buttons = pad.buttons.map((_, i) => padPressed(pad, i));
      const active = Math.abs(padSteer(pad)) > 0 || padValue(pad, 6) > 0.08 || padValue(pad, 7) > 0.08;
      this.pads.set(pad.index, { active, buttons });
      if ((active && !prev?.active) || buttons.some((pressed, i) => pressed && !prev?.buttons[i])) preferred = pad;
      actions.set(pad.index, padActions.filter(([i]) => buttons[i] && !prev?.buttons[i]).map(([, action]) => action));
    }
    const pad = preferred ?? pads.find(({ index }) => index === this.padIndex) ?? pads[0];
    if (!pad) return;
    this.padIndex = pad.index;
    if (preferred && this.mode === 'auto') this.recent = 'controller';
    if (this.mode === 'auto' || this.mode === 'controller') {
      for (const action of actions.get(pad.index) ?? []) this.onAction(action);
    }
    return pad;
  }

  private async enableTilt(): Promise<boolean> {
    const Orientation = window.DeviceOrientationEvent as (typeof DeviceOrientationEvent & {
      requestPermission?: () => Promise<PermissionState>;
    }) | undefined;
    if (!Orientation) {
      if (this.mode === 'tilt') this.mode = 'touch';
      this.notify('Tilt sensors are not available on this device');
      return false;
    }
    try {
      if (Orientation.requestPermission && await Orientation.requestPermission() !== 'granted') {
        if (this.mode === 'tilt') this.mode = 'touch';
        this.notify('Tilt permission was denied');
        return false;
      }
    } catch {
      if (this.mode === 'tilt') this.mode = 'touch';
      this.notify('Tilt could not start. Tap the tilt control to try again.');
      return false;
    }
    if (!this.listeningForTilt) window.addEventListener('deviceorientation', this.onOrientation);
    this.listeningForTilt = true;
    this.tiltZero = undefined;
    this.tiltTarget = this.tiltSteer = 0;
    this.notify('Hold the device level to calibrate tilt');
    const calibrated = await new Promise<boolean>((resolve) => {
      const timer = window.setTimeout(() => {
        this.tiltSample = undefined;
        resolve(false);
      }, 1800);
      this.tiltSample = () => {
        window.clearTimeout(timer);
        this.tiltSample = undefined;
        resolve(true);
      };
    });
    if (!calibrated) {
      if (this.mode === 'tilt') this.mode = 'touch';
      this.notify('No tilt readings received. Use touch or keyboard controls.');
      return false;
    }
    this.mode = 'tilt';
    this.notify('Tilt calibrated');
    return true;
  }

  private readonly onOrientation = (e: DeviceOrientationEvent): void => {
    if (e.beta === null || e.gamma === null || !Number.isFinite(e.beta) || !Number.isFinite(e.gamma)) return;
    const angle = screen.orientation?.angle ?? (window as Window & { orientation?: number }).orientation ?? 0;
    const radians = Math.PI / 180;
    const pitch = e.beta * radians;
    const roll = e.gamma * radians;
    const gravityAlongRight = Math.cos(pitch) * Math.sin(roll) * Math.cos(angle * radians)
      + Math.sin(pitch) * Math.sin(angle * radians);
    if (this.tiltZero === undefined || this.tiltAngle !== angle) {
      this.tiltAngle = angle;
      this.tiltZero = gravityAlongRight;
      this.tiltTarget = this.tiltSteer = 0;
      this.tiltSample?.();
    } else {
      this.tiltTarget = deadzone((gravityAlongRight - this.tiltZero) / 0.46, 0.08);
    }
  };
}
