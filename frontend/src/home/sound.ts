// Home's soundtrack, made live: a basement drone, the light's buzz, and things moving out of sight.
type Rand = () => number;
type Kind = "whisper" | "murmur" | "rustle" | "metal" | "ball" | "swell";

// When each sound first plays after start, then the range of gaps between, in seconds.
const TIMING: Record<Kind, [number, number, number]> = {
  whisper: [2.5, 8, 18],
  rustle: [6, 8, 18],
  murmur: [11, 18, 34],
  metal: [20, 22, 40],
  ball: [32, 40, 75],
  swell: [50, 55, 95],
};

// First two formants of a few vowels, so filtered noise reads as speech without words.
const VOWELS: [number, number][] = [
  [730, 1090],
  [530, 1840],
  [270, 2290],
  [570, 840],
  [300, 870],
  [500, 1500],
];

const LEVEL = {
  drone: 0.05,
  room: 0.016,
  hum: 0.006,
  whisper: 2.5,
  murmur: 0.7,
  rustle: 3,
  clank: 0.09,
  drag: 4,
  ball: 1.5,
  swell: 1.2,
  thud: 0.5,
  click: 0.45,
};

const VOLUME = 1.4;

export class Composer {
  private readonly noise: AudioBuffer;
  private readonly dry: AudioNode;
  private readonly wet: AudioNode;
  private readonly hum: GainNode;
  private next = {} as Record<Kind, number>;

  constructor(
    private readonly ctx: BaseAudioContext,
    out: AudioNode,
    private readonly rand: Rand,
    bed = true,
  ) {
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = rand() * 2 - 1;

    const verb = ctx.createConvolver();
    verb.buffer = this.impulse(4);
    const wet = this.gain(0.7);
    verb.connect(wet).connect(out);
    this.dry = out;
    this.wet = verb;

    this.hum = this.gain(LEVEL.hum);
    this.reset(ctx.currentTime);
    if (!bed) return;

    // Drone: beating fifths a tritone apart under a slowly breathing lowpass.
    const lp = this.filter("lowpass", 240, 4);
    const drone = this.gain(LEVEL.drone);
    lp.connect(drone);
    drone.connect(this.dry);
    drone.connect(this.gain(0.3)).connect(this.wet);
    const sweep = this.gain(110);
    sweep.connect(lp.frequency);
    this.osc("sine", 0.045).connect(sweep);
    for (const [hz, type, level] of [
      [55, "sine", 0.5],
      [55.35, "sine", 0.5],
      [77.78, "triangle", 0.22],
      [27.5, "sawtooth", 0.35],
      [116.54, "sine", 0.05],
    ] as const) {
      this.osc(type, hz).connect(this.gain(level)).connect(lp);
    }

    const room = this.loop();
    room
      .connect(this.filter("lowpass", 300))
      .connect(this.gain(LEVEL.room))
      .connect(this.dry);

    this.osc("sawtooth", 120)
      .connect(this.filter("lowpass", 1400))
      .connect(this.hum)
      .connect(this.dry);
  }

  reset(now: number): void {
    for (const kind of Object.keys(TIMING) as Kind[])
      this.next[kind] = now + TIMING[kind][0];
  }

  /** Schedule every sound due before `until`. */
  plan(until: number): void {
    for (const kind of Object.keys(TIMING) as Kind[]) {
      while (this.next[kind] < until) {
        const t = Math.max(this.next[kind], this.ctx.currentTime + 0.05);
        this[kind](t);
        const [, min, max] = TIMING[kind];
        this.next[kind] = t + min + this.rand() * (max - min);
      }
    }
  }

  /** The light stutters: the buzz jumps and the bulb crackles. */
  flicker(t: number): void {
    const r = this.rand;
    const out = this.place(0, 0.8, 0.2);
    const n = 6 + Math.floor(r() * 9);
    for (let i = 0; i < n; i++) {
      const ti = t + r() * 0.45;
      const g = this.gain(0);
      this.grain(ti, 0.004 + r() * 0.006)
        .connect(this.filter("highpass", 1800))
        .connect(g)
        .connect(out);
      g.gain.setValueAtTime(LEVEL.click * r(), ti);
      g.gain.exponentialRampToValueAtTime(0.0001, ti + 0.01);
    }
    this.hum.gain.setValueAtTime(LEVEL.hum * 5, t);
    this.hum.gain.setValueAtTime(LEVEL.hum * 0.3, t + 0.17);
    this.hum.gain.setValueAtTime(LEVEL.hum * 4, t + 0.33);
    this.hum.gain.setTargetAtTime(LEVEL.hum, t + 0.5, 0.05);
  }

  // Breathy syllables from nowhere in particular.
  private whisper(t: number): void {
    const r = this.rand;
    const dur = 1.2 + r() * 2.4,
      rate = 4 + r() * 3.5,
      shift = 0.9 + r() * 0.35;
    const src = this.grain(t, dur + 0.3);
    const f1 = this.filter("bandpass", 500, 7),
      f2 = this.filter("bandpass", 1500, 9);
    const amp = this.gain(0),
      hiss = this.gain(0);
    src.connect(f1).connect(amp);
    src.connect(f2).connect(amp);
    src
      .connect(this.filter("highpass", 4500))
      .connect(this.filter("lowpass", 7000))
      .connect(hiss);
    const out = this.place(r() * 1.8 - 0.9, 0.35, 0.9);
    amp.connect(out);
    hiss.connect(out);
    const level = (0.6 + r() * 0.6) * LEVEL.whisper;
    this.syllables(t, dur, rate, shift, f1, f2, (ts, len) => {
      const peak = level * (0.4 + r() * 0.6);
      amp.gain.setTargetAtTime(peak, ts, 0.012);
      amp.gain.setTargetAtTime(0, ts + len, 0.025);
      if (r() < 0.3) {
        hiss.gain.setTargetAtTime(peak * 0.25, ts, 0.008);
        hiss.gain.setTargetAtTime(0, ts + 0.06, 0.02);
      }
    });
  }

  // A low voice, slowing like a dying tape, through a wall.
  private murmur(t: number): void {
    const r = this.rand;
    const dur = 2 + r() * 2.5,
      rate = 2.2 + r() * 1.5,
      base = 70 + r() * 40;
    const voice = this.ctx.createOscillator();
    voice.type = "sawtooth";
    voice.frequency.setValueAtTime(base * 1.15, t);
    voice.frequency.exponentialRampToValueAtTime(base * 0.8, t + dur);
    const wobble = this.gain(2);
    const vib = this.ctx.createOscillator();
    vib.frequency.value = 5;
    vib.connect(wobble).connect(voice.frequency);
    for (const o of [voice, vib]) {
      o.start(t);
      o.stop(t + dur + 0.3);
    }
    const f1 = this.filter("bandpass", 500, 6),
      f2 = this.filter("bandpass", 1500, 8);
    const amp = this.gain(0);
    const grit = this.ctx.createWaveShaper();
    grit.curve = this.saturation(3);
    voice.connect(f1).connect(amp);
    voice.connect(f2).connect(amp);
    amp
      .connect(grit)
      .connect(this.filter("lowpass", 1100))
      .connect(this.place(r() * 1.6 - 0.8, 0.15, 1));
    this.syllables(t, dur, rate, 0.75, f1, f2, (ts, len) => {
      amp.gain.setTargetAtTime(LEVEL.murmur * (0.5 + r() * 0.5), ts, 0.03);
      amp.gain.setTargetAtTime(0, ts + len, 0.05);
    });
  }

  // Something shifting in the dark, off to one side.
  private rustle(t: number): void {
    const r = this.rand;
    const dur = 0.8 + r() * 2.2,
      n = Math.round(dur * (15 + r() * 25));
    const side = (r() < 0.5 ? -1 : 1) * (0.5 + r() * 0.5);
    const band = this.filter("bandpass", 2000 + r() * 1500, 0.8);
    band
      .connect(this.filter("lowpass", 2200))
      .connect(this.place(side, 0.25, 0.9));
    for (let i = 0; i < n; i++) {
      const ti = t + dur * r() ** 1.3,
        len = 0.01 + r() * 0.05;
      const g = this.gain(0);
      this.grain(ti, len).connect(g).connect(band);
      g.gain.setValueAtTime(LEVEL.rustle * r(), ti);
      g.gain.exponentialRampToValueAtTime(0.0001, ti + len);
    }
  }

  // A chain against a pipe, or something heavy dragged across concrete.
  private metal(t: number): void {
    const r = this.rand;
    const out = this.place(r() * 1.6 - 0.8, 0.15, 1);
    if (r() < 0.55) {
      const hits = r() < 0.4 ? 2 : 1;
      for (let h = 0; h < hits; h++) {
        const th = t + h * (0.2 + r() * 0.3),
          base = 140 + r() * 160,
          a = LEVEL.clank * (h ? 0.5 : 1);
        const lp = this.filter("lowpass", 3500);
        lp.connect(out);
        [1, 2.76, 5.4, 8.93, 13.34].forEach((p, i) => {
          const g = this.gain(0);
          const o = this.osc("sine", base * p, th, th + 3);
          o.connect(g).connect(lp);
          g.gain.setValueAtTime(a / (i + 1), th);
          g.gain.exponentialRampToValueAtTime(0.0001, th + 2.5 / (i * 0.6 + 1));
        });
      }
      return;
    }
    const dur = 1.5 + r() * 2;
    const band = this.filter("bandpass", 600, 3);
    const amp = this.gain(0);
    this.grain(t, dur)
      .connect(band)
      .connect(amp)
      .connect(this.filter("lowpass", 2000))
      .connect(out);
    for (let ts = t; ts < t + dur; ts += 0.05) {
      band.frequency.setValueAtTime(450 + r() * 400, ts);
      amp.gain.setTargetAtTime(LEVEL.drag * (0.2 + r() * 0.8), ts, 0.02);
    }
    amp.gain.setTargetAtTime(0, t + dur, 0.1);
  }

  // A ball upstairs: a slow dribble that stops, or one dropped and left to die.
  private ball(t: number): void {
    const r = this.rand;
    const lp = this.filter("lowpass", 600);
    lp.connect(this.place(r() * 1.4 - 0.7, 0.2, 1));
    const dribble = r() < 0.5;
    let gap = dribble ? 0.5 + r() * 0.15 : 0.6,
      a = LEVEL.ball,
      ti = t;
    const n = dribble ? 4 + Math.floor(r() * 5) : 7 + Math.floor(r() * 4);
    for (let i = 0; i < n; i++) {
      const thump = this.osc("sine", 110, ti, ti + 0.3);
      thump.frequency.exponentialRampToValueAtTime(50, ti + 0.1);
      const g = this.gain(0);
      thump.connect(g).connect(lp);
      g.gain.setValueAtTime(0, ti);
      g.gain.linearRampToValueAtTime(a, ti + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, ti + 0.25);
      const c = this.gain(0);
      this.grain(ti, 0.03)
        .connect(this.filter("bandpass", 1200, 1))
        .connect(c)
        .connect(lp);
      c.gain.setValueAtTime(a * 0.6, ti);
      c.gain.exponentialRampToValueAtTime(0.0001, ti + 0.025);
      ti += gap;
      if (!dribble) {
        gap *= 0.7;
        a *= 0.72;
      }
    }
  }

  // Rising pressure that cuts dead into a low hit.
  private swell(t: number): void {
    const r = this.rand;
    const dur = 4 + r() * 3,
      end = t + dur;
    const out = this.place(0, 0.7, 0.6);
    const env = this.gain(0);
    env.connect(out);
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(1, end);
    env.gain.setValueAtTime(0, end);
    const band = this.filter("bandpass", 150, 1.5);
    band.frequency.setValueAtTime(150, t);
    band.frequency.exponentialRampToValueAtTime(2400, end);
    this.grain(t, dur)
      .connect(band)
      .connect(this.gain(LEVEL.swell))
      .connect(env);
    for (const hz of [220, 233.08, 311.13]) {
      const o = this.osc("sine", hz, t, end);
      o.frequency.exponentialRampToValueAtTime(hz * 1.12, end);
      o.connect(this.gain(0.05)).connect(env);
    }
    const thud = this.osc("sine", 48, end, end + 1.4);
    thud.frequency.exponentialRampToValueAtTime(32, end + 1);
    const g = this.gain(0);
    thud.connect(g).connect(this.place(0, 0.9, 0.4));
    g.gain.setValueAtTime(0, end);
    g.gain.linearRampToValueAtTime(LEVEL.thud, end + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, end + 1.3);
  }

  private syllables(
    t: number,
    dur: number,
    rate: number,
    shift: number,
    f1: BiquadFilterNode,
    f2: BiquadFilterNode,
    voice: (ts: number, len: number) => void,
  ): void {
    const r = this.rand;
    for (let k = 0; k < dur * rate; k++) {
      const ts = t + k / rate + (r() - 0.5) * 0.03;
      if (r() < 0.15) continue;
      const [a, b] = VOWELS[Math.floor(r() * VOWELS.length)];
      f1.frequency.setTargetAtTime(a * shift, ts, 0.02);
      f2.frequency.setTargetAtTime(b * shift, ts, 0.02);
      voice(ts, (0.5 + r() * 0.4) / rate);
    }
  }

  private place(pan: number, dry: number, wet: number): AudioNode {
    const p = this.ctx.createStereoPanner();
    p.pan.value = pan;
    p.connect(this.gain(dry)).connect(this.dry);
    p.connect(this.gain(wet)).connect(this.wet);
    return p;
  }

  private grain(t: number, dur: number): AudioBufferSourceNode {
    const s = this.loop();
    s.start(t, this.rand() * 1.5);
    s.stop(t + dur);
    return s;
  }

  private loop(): AudioBufferSourceNode {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    return s;
  }

  private osc(
    type: OscillatorType,
    hz: number,
    start?: number,
    stop?: number,
  ): OscillatorNode {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = hz;
    o.start(start ?? 0);
    if (stop !== undefined) o.stop(stop);
    return o;
  }

  private gain(value: number): GainNode {
    const g = this.ctx.createGain();
    g.gain.value = value;
    return g;
  }

  private filter(
    type: BiquadFilterType,
    hz: number,
    q = 0.7,
  ): BiquadFilterNode {
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = hz;
    f.Q.value = q;
    return f;
  }

  private impulse(seconds: number): AudioBuffer {
    const len = Math.floor(this.ctx.sampleRate * seconds);
    const b = this.ctx.createBuffer(2, len, this.ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      for (let i = 0; i < len; i++)
        d[i] = (this.rand() * 2 - 1) * (1 - i / len) ** 2.5;
    }
    return b;
  }

  private saturation(k: number): Float32Array<ArrayBuffer> {
    const c = new Float32Array(1024);
    for (let i = 0; i < c.length; i++) {
      const x = (i / (c.length - 1)) * 2 - 1;
      c[i] = Math.tanh(k * x) / Math.tanh(k);
    }
    return c;
  }
}

/** Plays the Composer live, scheduling a little ahead of the clock. */
export class Ambience {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private composer: Composer | null = null;
  private out: AudioNode | null = null;
  private timer: number | undefined;
  private sleep: number | undefined;
  private boot: number | undefined;
  private on = false;

  start(): boolean {
    if (typeof window.AudioContext !== "function") {
      return false;
    }
    if (!this.ctx) {
      const ctx = new AudioContext();
      const master = ctx.createGain();
      master.gain.value = 0;
      const squash = ctx.createDynamicsCompressor();
      squash.threshold.value = -18;
      squash.ratio.value = 4;
      squash.connect(master).connect(ctx.destination);
      this.ctx = ctx;
      this.master = master;
      this.out = squash;
    }
    const ctx = this.ctx;
    window.clearTimeout(this.sleep);
    void ctx.resume();
    this.on = true;
    // The context must start in the click; the composer's buffers are built after it paints.
    window.clearTimeout(this.boot);
    this.boot = window.setTimeout(() => {
      if (!this.on) return;
      const composer = (this.composer ??= new Composer(
        ctx,
        this.out!,
        Math.random,
      ));
      composer.reset(ctx.currentTime);
      this.master!.gain.cancelScheduledValues(ctx.currentTime);
      this.master!.gain.setTargetAtTime(VOLUME, ctx.currentTime, 0.8);
      const plan = () => composer.plan(ctx.currentTime + 1.5);
      plan();
      window.clearInterval(this.timer);
      this.timer = window.setInterval(plan, 300);
    }, 50);
    return true;
  }

  stop(): void {
    this.on = false;
    window.clearTimeout(this.boot);
    window.clearInterval(this.timer);
    const ctx = this.ctx;
    if (!ctx) return;
    this.master!.gain.cancelScheduledValues(ctx.currentTime);
    this.master!.gain.setTargetAtTime(0, ctx.currentTime, 0.12);
    this.sleep = window.setTimeout(() => void ctx.suspend(), 900);
  }

  flicker(): void {
    if (this.on && this.ctx && this.composer)
      this.composer.flicker(this.ctx.currentTime + 0.02);
  }

  close(): void {
    this.stop();
    window.clearTimeout(this.sleep);
    void this.ctx?.close();
    this.ctx = null;
  }
}
