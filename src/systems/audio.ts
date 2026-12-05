const radios = ['91.3  HOLLOW FM', '98.6  GLASSHOUSE', '104.7  BLUE HOUR'];
const tempo = [103, 116, 75];
const country = [[48, 55, 60, 64], [45, 52, 57, 60], [41, 48, 57, 60], [43, 50, 59, 62]];
const glass = [[45, 52, 55, 60], [41, 48, 52, 57], [48, 55, 59, 64], [43, 50, 53, 59]];
const blue = [[38, 53, 57, 60, 64], [43, 53, 57, 59, 64], [36, 52, 55, 59, 62], [45, 52, 55, 58, 61]];
const picking = [1, 2, 3, 2, 0, 2, 3, 1];
const intervals = [7, 12, 19, 12, 10, 7, 3, 7];
const hz = (note: number) => 440 * 2 ** ((note - 69) / 12);

export class AudioSystem {
  private ctx?: AudioContext;
  private master!: GainNode;
  private radio!: GainNode;
  private engine!: GainNode;
  private exhaust!: OscillatorNode;
  private firing!: OscillatorNode;
  private muffler!: BiquadFilterNode;
  private air!: GainNode;
  private siren!: OscillatorNode;
  private sirenGain!: GainNode;
  private noise!: AudioBuffer;
  private channel = 0;
  private stopped = false;
  private step = 0;
  private next = 0;
  private driving = false;
  private controlTick = 0;
  private previousSpeed = 0;
  private load = 0;

  get station() { return radios[this.channel]; }

  unlock() {
    if (!this.ctx) {
      const Constructor = window.AudioContext ??
        (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Constructor) return;
      let ctx: AudioContext;
      try { ctx = new Constructor({ latencyHint: 'interactive' }); } catch { return; }
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = this.stopped ? 0 : .41;
      this.master.connect(ctx.destination);
      this.radio = this.bus(this.master, 0);
      this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      let seed = 1609;
      for (let i = 0; i < data.length; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        data[i] = seed / 2147483648 - 1;
      }
      this.engine = this.bus(this.master, 0);
      this.muffler = ctx.createBiquadFilter();
      this.muffler.type = 'lowpass';
      this.muffler.frequency.value = 200;
      this.muffler.Q.value = .55;
      this.muffler.connect(this.engine);
      this.exhaust = this.wave('sawtooth', 39, this.muffler);
      this.firing = this.wave('triangle', 19.5, this.bus(this.muffler, .47));
      this.air = this.bus(this.master, 0);
      const tire = ctx.createBiquadFilter();
      tire.type = 'bandpass';
      tire.frequency.value = 840;
      tire.Q.value = .52;
      tire.connect(this.air);
      const rolling = ctx.createBufferSource();
      rolling.buffer = this.noise;
      rolling.loop = true;
      rolling.connect(tire);
      rolling.start();
      this.sirenGain = this.bus(this.master, 0);
      this.siren = this.wave('triangle', 480, this.sirenGain);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {});
  }

  private bus(output: AudioNode, volume: number) {
    const node = this.ctx!.createGain();
    node.gain.value = volume;
    node.connect(output);
    return node;
  }

  private wave(type: OscillatorType, frequency: number, output: AudioNode) {
    const oscillator = this.ctx!.createOscillator();
    oscillator.type = type;
    oscillator.frequency.value = frequency;
    oscillator.connect(output);
    oscillator.start();
    return oscillator;
  }

  cycle() {
    this.channel = (this.channel + 1) % radios.length;
    this.step = 0;
    if (this.ctx) {
      const t = this.ctx.currentTime;
      this.radio.gain.cancelScheduledValues(t);
      this.radio.gain.setTargetAtTime(.001, t, .018);
      this.next = t + .13;
      if (this.driving) this.radio.gain.setTargetAtTime(.73, this.next, .075);
    }
  }

  pause(paused: boolean) {
    this.stopped = paused;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(paused ? 0 : .41, t, .035);
    this.next = t + .06;
  }

  private note(note: number, type: OscillatorType, time: number, length: number, level: number, attack = .007) {
    const ctx = this.ctx!;
    const amp = ctx.createGain(), osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = hz(note);
    amp.gain.setValueAtTime(.0001, time);
    amp.gain.exponentialRampToValueAtTime(level, time + attack);
    amp.gain.exponentialRampToValueAtTime(.0001, time + length);
    osc.connect(amp);
    amp.connect(this.radio);
    osc.start(time);
    osc.stop(time + length + .015);
    osc.onended = () => { osc.disconnect(); amp.disconnect(); };
  }

  private hit(time: number, bright: boolean, length: number, level: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), amp = ctx.createGain();
    src.buffer = this.noise;
    filter.type = bright ? 'highpass' : 'bandpass';
    filter.frequency.value = bright ? 6200 : 1650;
    filter.Q.value = .67;
    amp.gain.setValueAtTime(level, time);
    amp.gain.exponentialRampToValueAtTime(.0001, time + length);
    src.connect(filter);
    filter.connect(amp);
    amp.connect(this.radio);
    src.start(time, (this.step % 8) * .075);
    src.stop(time + length + .01);
    src.onended = () => { src.disconnect(); filter.disconnect(); amp.disconnect(); };
  }

  private kick(time: number) {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator(), env = ctx.createGain();
    osc.frequency.setValueAtTime(131, time);
    osc.frequency.exponentialRampToValueAtTime(43, time + .13);
    env.gain.setValueAtTime(.22, time);
    env.gain.exponentialRampToValueAtTime(.0001, time + .19);
    osc.connect(env);
    env.connect(this.radio);
    osc.start(time);
    osc.stop(time + .2);
    osc.onended = () => { osc.disconnect(); env.disconnect(); };
  }

  private sequence(time: number, beat: number) {
    const i = this.step % 8, bar = Math.floor(this.step / 8) % 4;
    if (this.channel === 0) {
      const chord = country[bar];
      const n = chord[picking[i]] + 12;
      this.note(n, 'triangle', time, beat * .78, i % 2 ? .095 : .135);
      this.note(n + 12, 'sine', time + .004, .105, .043);
      if (i === 0 || i === 4) this.note(chord[0] - 12 + (i ? 7 : 0), 'sine', time, beat * 1.18, .21);
      if (i === 2 || i === 6) this.hit(time, false, .084, .085);
      if (i % 2) this.hit(time + .014, true, .051, .078);
    } else if (this.channel === 1) {
      const chord = glass[bar];
      if (!(i % 2)) this.kick(time);
      if (i === 2 || i === 6) this.hit(time + .012, false, .12, .22);
      if (i % 2) {
        this.hit(time, true, .095, .145);
        this.note(chord[0] - 12, 'triangle', time, beat * .36, .21);
      }
      if (i === 1 || i === 5) {
        for (let k = 1; k < 4; k++) this.note(chord[k] + 12, 'triangle', time, beat * .70, .072, .022);
      }
      if (i % 2 === bar % 2) this.note(chord[0] + 12 + intervals[i], 'sine', time, beat * .48, .095);
    } else {
      const chord = blue[bar];
      if (i === 0 || i === 5) {
        for (let k = 1; k < chord.length; k++) {
          this.note(chord[k], 'sine', time + k * .006, beat * (i ? .96 : 2.45), .095, .019);
          this.note(chord[k] + 12, 'sine', time + k * .006, .19, .024);
        }
      }
      if (!(i % 2)) {
        this.note(chord[0] + (i === 4 ? 7 : i === 6 ? 10 : 0), 'triangle', time + .012, beat * .72, .17);
        this.hit(time, true, .17, .068);
      }
      if (i === 3 || i === 7) this.hit(time + beat * .14, true, .09, .055);
      if (i === 2 || i === 6) this.hit(time, false, .12, .090);
    }
    this.step = (this.step + 1) % 32;
  }

  update(dt: number, speed: number, inCar: boolean, stars: number) {
    const ctx = this.ctx;
    if (!ctx || this.stopped || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    if (inCar !== this.driving) {
      this.radio.gain.cancelScheduledValues(t);
      this.radio.gain.setTargetAtTime(inCar ? .73 : 0, t, inCar ? .19 : .07);
      this.next = t + .035;
      this.driving = inCar;
      this.controlTick = 0;
    }
    this.controlTick -= dt;
    if (this.controlTick <= 0) {
      const seconds = Math.max(.025, .05 - this.controlTick);
      this.controlTick = .05;
      const v = Math.min(Math.abs(speed), 88);
      const acceleration = Math.max(-1, Math.min(1, (v - this.previousSpeed) / (seconds * 6)));
      this.previousSpeed = v;
      this.load += (acceleration - this.load) * .19;
      const gear = Math.min(4, Math.floor(v / 9));
      const rpm = 35 + v * 2.05 - gear * 12 + this.load * 6 + Math.sin(t * 11.4) * .58;
      this.exhaust.frequency.setTargetAtTime(rpm, t, .08);
      this.firing.frequency.setTargetAtTime(rpm * .507, t, .10);
      this.muffler.frequency.setTargetAtTime(125 + v * 9 + Math.max(0, this.load) * 110, t, .12);
      this.engine.gain.setTargetAtTime(inCar ? .085 + Math.min(v * .0021, .062) : 0, t, .095);
      this.air.gain.setTargetAtTime(inCar ? Math.min(.096, v * .0024) : 0, t, .16);
      const phase = t * (stars >= 3 ? 4.2 : 2.9);
      this.siren.frequency.setTargetAtTime(560 + Math.sin(phase) * 179, t, .05);
      this.sirenGain.gain.setTargetAtTime(stars > 0 ? .018 + Math.min(3, stars) * .009 : 0, t, .27);
    }
    if (inCar) {
      const beat = 60 / tempo[this.channel];
      if (this.next < t) this.next = t + .018;
      while (this.next < t + .13) {
        this.sequence(this.next, beat);
        this.next += beat * .5;
      }
    }
  }
}
