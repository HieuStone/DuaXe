import { MAX_SPEED, type Car } from './car';

/** Tỉ lệ tốc độ (so với MAX_SPEED) tại đó xe lên số. Vượt số cuối = đang tăng tốc. */
const GEARS = [0.16, 0.3, 0.45, 0.6, 0.76, 0.92, 1.45];
/** Khoảng cách (đơn vị game) mà tiếng xe khác còn nghe rõ / tắt hẳn */
const HEAR_NEAR = 14;
const HEAR_FAR = 90;
const MUTE_KEY = 'duaxe.muted';

export type SfxKind =
  | 'pickup' | 'ready' | 'throw' | 'spin' | 'bubble' | 'chicken' | 'reverse' | 'magnet' | 'shield' | 'block'
  | 'fall' | 'splash' | 'boom' | 'tick' | 'pass';

function rpmFromSpeed(speed: number): number {
  const f = Math.abs(speed) / MAX_SPEED;
  let lo = 0;
  for (const hi of GEARS) {
    if (f < hi) return 0.28 + 0.72 * ((f - lo) / (hi - lo));
    lo = hi;
  }
  return 1;
}

/** Âm thanh tổng hợp bằng Web Audio — không cần file âm thanh nào. */
export class GameAudio {
  ctx: AudioContext | null = null;
  master!: GainNode;
  noise!: AudioBuffer;
  muted = false;
  readonly hrtf: boolean;
  private listenerVel = { x: 0, z: 0 };
  private listenerPos = { x: 0, z: 0 };

  constructor(isTouch: boolean) {
    this.hrtf = !isTouch;
    try {
      this.muted = localStorage.getItem(MUTE_KEY) === '1';
    } catch {
      /* bỏ qua */
    }
  }

  /** Trình duyệt chỉ cho phát âm thanh sau một thao tác của người dùng → gọi trong click/keydown. */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      if (!AC) return;
      const ctx: AudioContext = new AC();
      this.ctx = ctx;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 4;
      comp.connect(ctx.destination);
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.9;
      this.master.connect(comp);

      this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setMuted(m: boolean) {
    this.muted = m;
    try {
      localStorage.setItem(MUTE_KEY, m ? '1' : '0');
    } catch {
      /* bỏ qua */
    }
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.9, this.ctx.currentTime, 0.05);
  }

  /** Người nghe = xe của mình, hướng theo camera */
  setListener(car: Car, fx: number, fz: number) {
    this.listenerPos.x = car.pos.x;
    this.listenerPos.z = car.pos.z;
    this.listenerVel.x = car.vel.x;
    this.listenerVel.z = car.vel.z;
    if (!this.ctx) return;
    const l = this.ctx.listener;
    if (l.positionX) {
      l.positionX.value = car.pos.x;
      l.positionY.value = 1;
      l.positionZ.value = car.pos.z;
      l.forwardX.value = fx;
      l.forwardY.value = 0;
      l.forwardZ.value = fz;
      l.upX.value = 0;
      l.upY.value = 1;
      l.upZ.value = 0;
    } else {
      l.setPosition(car.pos.x, 1, car.pos.z);
      l.setOrientation(fx, 0, fz, 0, 1, 0);
    }
  }

  /** Khoảng cách và tốc độ tiến lại gần người nghe (cho hiệu ứng Doppler) */
  relativeTo(car: Car): { dist: number; approach: number } {
    const dx = this.listenerPos.x - car.pos.x;
    const dz = this.listenerPos.z - car.pos.z;
    const dist = Math.hypot(dx, dz) || 1;
    const rvx = car.vel.x - this.listenerVel.x;
    const rvz = car.vel.z - this.listenerVel.z;
    return { dist, approach: (rvx * dx + rvz * dz) / dist };
  }

  private now() {
    return this.ctx!.currentTime;
  }

  beep(freq: number, dur: number, vol = 0.25, type: OscillatorType = 'square') {
    if (!this.ctx) return;
    const t = this.now();
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  fanfare() {
    [523, 659, 784, 1047].forEach((f, i) =>
      setTimeout(() => this.beep(f, i === 3 ? 0.6 : 0.18, 0.2, 'triangle'), i * 140),
    );
  }

  /** Tiếng va chạm: tiếng "bụp" trầm + nhiễu */
  thud(strength: number, volume = 1) {
    if (!this.ctx || volume < 0.02) return;
    const t = this.now();
    const v = Math.min(1, strength) * 0.6 * volume;
    const o = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.18);
    og.gain.setValueAtTime(v, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    o.connect(og).connect(this.master);
    o.start(t);
    o.stop(t + 0.3);

    const n = this.ctx.createBufferSource();
    n.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 900;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(v * 0.7, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
    n.connect(f).connect(ng).connect(this.master);
    n.start(t, Math.random());
    n.stop(t + 0.2);
  }

  /** Phát chuỗi nốt ngắn nối tiếp. Mỗi nốt: [tần số đầu, tần số cuối, độ dài (s), dạng sóng] */
  private tones(notes: [number, number, number, OscillatorType][], vol: number, gap = 0) {
    if (!this.ctx || vol < 0.01) return;
    const ctx = this.ctx;
    let t = this.now();
    for (const [f0, f1, dur, type] of notes) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(f0, t);
      if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g).connect(this.master);
      o.start(t);
      o.stop(t + dur + 0.02);
      t += dur + gap;
    }
  }

  /** Hiệu ứng âm thanh vật phẩm. `volume` < 1 cho sự kiện của xe ở xa. */
  sfx(kind: SfxKind, volume = 1) {
    const v = 0.22 * volume;
    switch (kind) {
      case 'pickup':
        this.tones([[660, 660, 0.05, 'square'], [880, 880, 0.05, 'square'], [1320, 1320, 0.08, 'square']], v * 0.6);
        break;
      case 'ready':
        this.tones([[1046, 1046, 0.07, 'triangle'], [1568, 1568, 0.16, 'triangle']], v);
        break;
      case 'throw':
        this.tones([[500, 1200, 0.15, 'triangle']], v);
        break;
      case 'spin':
        this.tones([[900, 180, 0.6, 'sawtooth']], v * 0.6);
        this.thud(0.5, volume);
        break;
      case 'bubble':
        this.tones([[200, 900, 0.3, 'sine'], [300, 1200, 0.25, 'sine']], v * 1.6);
        break;
      case 'chicken':
        this.tones([[900, 1300, 0.07, 'square'], [900, 1300, 0.07, 'square'], [1000, 1700, 0.22, 'square']], v * 0.5, 0.05);
        break;
      case 'reverse':
        this.tones([[400, 800, 0.12, 'triangle'], [800, 400, 0.12, 'triangle'], [400, 800, 0.12, 'triangle'], [800, 300, 0.2, 'triangle']], v);
        break;
      case 'magnet':
        this.tones([[150, 700, 0.45, 'sawtooth']], v * 0.5);
        break;
      case 'shield':
        this.tones([[523, 523, 0.08, 'triangle'], [659, 659, 0.08, 'triangle'], [1046, 1046, 0.25, 'triangle']], v);
        break;
      case 'block':
        this.tones([[1800, 1600, 0.3, 'square']], v * 0.5);
        break;
      case 'fall':
        this.tones([[1200, 180, 1.0, 'triangle']], v * 0.9);
        break;
      case 'splash':
        this.thud(0.8, volume);
        if (volume > 0.5) this.whoosh(1);
        break;
      case 'boom':
        this.thud(1, volume);
        this.thud(1, volume);
        this.tones([[120, 30, 0.8, 'sawtooth']], v * 1.5);
        break;
      case 'tick':
        this.tones([[1600, 1600, 0.04, 'square']], v * 0.5);
        break;
      case 'pass':
        this.tones([[300, 900, 0.12, 'square'], [900, 1400, 0.1, 'square']], v * 0.7);
        break;
    }
  }

  /** Còi "bíp bíp" — mỗi nhân vật một cao độ */
  horn(pitch: number, volume = 1) {
    const v = 0.16 * volume;
    for (const f of [pitch, pitch * 1.26]) {
      this.tones([[f, f, 0.16, 'square'], [f, f * 0.98, 0.28, 'square']], v, 0.07);
    }
  }

  /** Tiếng "vút" khi tăng tốc */
  whoosh(level: number) {
    if (!this.ctx) return;
    const t = this.now();
    const dur = 0.4 + level * 0.2;
    const n = this.ctx.createBufferSource();
    n.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 1.5;
    f.frequency.setValueAtTime(400, t);
    f.frequency.exponentialRampToValueAtTime(3500, t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(0.35, t + 0.06);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    n.connect(f).connect(g).connect(this.master);
    n.start(t, Math.random());
    n.stop(t + dur + 0.05);
  }
}

/** Tiếng động cơ + tiếng rít lốp của MỘT xe. `spatial` = xe người khác (âm thanh 3D theo vị trí). */
export class EngineVoice {
  private built = false;
  private oscA!: OscillatorNode;
  private oscB!: OscillatorNode;
  private oscSub!: OscillatorNode;
  private filter!: BiquadFilterNode;
  private engineGain!: GainNode;
  private screechFilter!: BiquadFilterNode;
  private screechGain!: GainNode;
  private panner: PannerNode | null = null;
  private sources: AudioScheduledSourceNode[] = [];
  private bus!: GainNode;
  enabled = true;
  /** Âm lượng mặc định của tiếng xe (xe mình to hơn) */
  private readonly baseVol: number;

  constructor(private audio: GameAudio, private spatial: boolean) {
    this.baseVol = spatial ? 0.9 : 0.55;
  }

  private build() {
    const ctx = this.audio.ctx!;
    const mix = ctx.createGain();
    mix.gain.value = 0.33;

    // 2 răng cưa lệch nhau một chút → tiếng "rè" của động cơ F1; thêm sóng vuông thấp cho dày tiếng
    this.oscA = ctx.createOscillator();
    this.oscA.type = 'sawtooth';
    this.oscB = ctx.createOscillator();
    this.oscB.type = 'sawtooth';
    this.oscB.detune.value = 14;
    this.oscSub = ctx.createOscillator();
    this.oscSub.type = 'square';
    const subGain = ctx.createGain();
    subGain.gain.value = 0.5;
    this.oscA.connect(mix);
    this.oscB.connect(mix);
    this.oscSub.connect(subGain).connect(mix);

    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.Q.value = 3;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    mix.connect(this.filter).connect(this.engineGain);

    // Tiếng rít lốp = nhiễu trắng lọc dải cao
    const noise = ctx.createBufferSource();
    noise.buffer = this.audio.noise;
    noise.loop = true;
    this.screechFilter = ctx.createBiquadFilter();
    this.screechFilter.type = 'bandpass';
    this.screechFilter.Q.value = 4;
    this.screechFilter.frequency.value = 2300;
    this.screechGain = ctx.createGain();
    this.screechGain.gain.value = 0;
    noise.connect(this.screechFilter).connect(this.screechGain);

    const bus = ctx.createGain();
    this.bus = bus;
    this.engineGain.connect(bus);
    this.screechGain.connect(bus);
    if (this.spatial) {
      this.panner = ctx.createPanner();
      this.panner.panningModel = this.audio.hrtf ? 'HRTF' : 'equalpower';
      this.panner.distanceModel = 'inverse';
      this.panner.rolloffFactor = 0; // tự tính độ nhỏ dần theo khoảng cách (dễ chỉnh hơn)
      bus.connect(this.panner).connect(this.audio.master);
    } else {
      bus.connect(this.audio.master);
    }

    const t = ctx.currentTime;
    for (const o of [this.oscA, this.oscB, this.oscSub]) o.start(t);
    noise.start(t, Math.random());
    this.sources = [this.oscA, this.oscB, this.oscSub, noise];
    this.built = true;
  }

  update(car: Car, throttle: number) {
    if (!this.audio.ctx) return;
    if (!this.built && !this.enabled) return;
    if (!this.built) this.build();
    const t = this.audio.ctx.currentTime;
    const tau = 0.04;

    let vol = this.enabled ? this.baseVol : 0;
    let doppler = 1;
    if (this.spatial && this.panner) {
      const { dist, approach } = this.audio.relativeTo(car);
      // Gần thì to, xa dần nhỏ, quá HEAR_FAR thì tắt
      const fade = Math.max(0, 1 - dist / HEAR_FAR);
      vol *= (fade * fade) / (1 + (dist / HEAR_NEAR) ** 2);
      // Doppler (phóng đại cho vui): xe lao tới → cao giọng, chạy xa → trầm xuống
      doppler = Math.max(0.75, Math.min(1.3, 1 + approach / 110));
      const p = this.panner;
      if (p.positionX) {
        p.positionX.value = car.pos.x;
        p.positionY.value = 1;
        p.positionZ.value = car.pos.z;
      } else {
        p.setPosition(car.pos.x, 1, car.pos.z);
      }
    }

    const rpm = rpmFromSpeed(car.forwardSpeed);
    const boosting = car.boostTime > 0;
    const load = Math.max(0, throttle);
    const freq = (70 + rpm * 330 + (boosting ? 40 : 0)) * (0.93 + 0.07 * load) * doppler;
    this.oscA.frequency.setTargetAtTime(freq, t, tau);
    this.oscB.frequency.setTargetAtTime(freq * 2.002, t, tau);
    this.oscSub.frequency.setTargetAtTime(freq * 0.5, t, tau);
    this.filter.frequency.setTargetAtTime(500 + rpm * 1800 + load * 1400 + (boosting ? 1500 : 0), t, tau);
    this.engineGain.gain.setTargetAtTime(vol * (0.18 + 0.12 * load + 0.1 * rpm + (boosting ? 0.1 : 0)), t, tau);

    // Lốp rít khi drift / trượt ngang, rền khi chạy trên cỏ
    const slip = Math.abs(car.lateralSpeed);
    const speed = Math.abs(car.forwardSpeed);
    let screech = 0;
    let sf = 2300;
    if (car.drifting) {
      screech = 0.22;
      sf = 2000 + car.driftLevel * 350;
    } else if (slip > 5 && speed > 10) {
      screech = Math.min(0.18, (slip - 5) * 0.03);
    } else if (car.offroad && speed > 5) {
      screech = 0.12;
      sf = 350;
    }
    this.screechFilter.frequency.setTargetAtTime(sf * doppler, t, 0.05);
    this.screechGain.gain.setTargetAtTime(vol * screech, t, 0.05);
  }

  /** Tắt hẳn (khi người chơi rời phòng) */
  dispose() {
    if (!this.built) return;
    for (const src of this.sources) src.stop();
    this.bus.disconnect();
    this.built = false;
    this.enabled = false;
  }

  /** Độ to hiện tại theo khoảng cách (để chỉnh tiếng va chạm của xe khác) */
  loudnessFor(car: Car): number {
    if (!this.spatial) return 1;
    const { dist } = this.audio.relativeTo(car);
    const fade = Math.max(0, 1 - dist / HEAR_FAR);
    return (fade * fade) / (1 + (dist / HEAR_NEAR) ** 2);
  }
}
