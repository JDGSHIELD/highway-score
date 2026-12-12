// AudioWorklet for the voice: a noise gate, then autotune that snaps your pitch to the song's key.
// Mono in, mono out. Settings arrive on the port: { gate, tune, root, scale }.
//   gate  — threshold in dB; at or below -80 the gate is off
//   tune  — 0 = off; up to 1 = instant snap (the hard "robot" sound); in between = slower, more natural
//   root  — 0..11 (C = 0); scale — semitone offsets, e.g. [0, 2, 4, 7, 9]

const DET_N = 1024;       // detection window, at half rate (≈ 43 ms of audio)
const MAX_LAG = 343;      // half-rate lag for ~70 Hz
const MIN_LAG = 24;       // half-rate lag for ~1000 Hz
const HOP = 512;          // run detection every ~10.7 ms
const SHIFT_W = 1536;     // pitch shifter window (32 ms)
const BUF = 8192;         // ring buffer, power of two

class VoiceFx extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.gateDb = -80;
    this.tune = 0;
    this.shift = 0;
    this.root = 2;
    this.scale = [0, 2, 4, 7, 9];
    const set = (m) => {
      if ('gate' in m) this.gateDb = m.gate;
      if ('tune' in m) this.tune = m.tune;
      if ('shift' in m) this.shift = m.shift;
      if ('root' in m) this.root = m.root;
      if ('scale' in m) this.scale = m.scale;
    };
    set(options?.processorOptions || {});
    this.port.onmessage = (e) => set(e.data);
    // gate
    this.env = 0;
    this.gain = 1;
    this.hold = 0;
    // pitch
    this.ring = new Float32Array(BUF);
    this.w = 0;
    this.sinceHop = 0;
    this.half = new Float32Array(DET_N);
    this.diff = new Float32Array(MAX_LAG + 2);
    this.ratio = 1;
    this.target = 1;
    this.phase = 0;
    this.reported = 0;
  }

  // YIN on the newest DET_N*2 samples, downsampled by 2. Returns Hz or 0 if unvoiced.
  detect() {
    const r = this.ring;
    let p = (this.w - DET_N * 2 + BUF) & (BUF - 1);
    let energy = 0;
    for (let i = 0; i < DET_N; i++) {
      const v = 0.5 * (r[p] + r[(p + 1) & (BUF - 1)]);
      this.half[i] = v;
      energy += v * v;
      p = (p + 2) & (BUF - 1);
    }
    if (energy / DET_N < 1e-5) return 0; // too quiet to be a voice
    const x = this.half;
    const d = this.diff;
    const W = DET_N - MAX_LAG - 1;
    d[0] = 1;
    let running = 0;
    for (let tau = 1; tau <= MAX_LAG; tau++) {
      let s = 0;
      for (let i = 0; i < W; i++) { const t = x[i] - x[i + tau]; s += t * t; }
      running += s;
      d[tau] = running ? (s * tau) / running : 1;
    }
    let tau = -1;
    for (let t = MIN_LAG; t <= MAX_LAG; t++) {
      if (d[t] < 0.15) {
        while (t + 1 <= MAX_LAG && d[t + 1] < d[t]) t++;
        tau = t;
        break;
      }
    }
    if (tau < 0) return 0;
    // parabolic interpolation
    const a = d[tau - 1], b = d[tau], c = d[tau + 1] ?? b;
    const den = a + c - 2 * b;
    const better = den ? tau + (a - c) / (2 * den) : tau;
    return sampleRate / 2 / better;
  }

  // Ratio that moves this frequency onto the nearest note of the key.
  snap(hz) {
    const midi = 69 + 12 * Math.log2(hz / 440);
    const rel = midi - this.root;
    const oct = Math.floor(rel / 12);
    let best = 0, bestDist = Infinity;
    for (const st of this.scale) {
      for (const o of [-1, 0, 1]) {
        const n = (oct + o) * 12 + st;
        const dist = Math.abs(n - rel);
        if (dist < bestDist) { bestDist = dist; best = n; }
      }
    }
    return 2 ** ((best - rel) / 12);
  }

  process(inputs, outputs) {
    const input = inputs[0][0];
    const out = outputs[0][0];
    if (!out) return true;
    if (!input) { out.fill(0); return true; }
    const r = this.ring;
    const gateOn = this.gateDb > -80;
    const open = 10 ** (this.gateDb / 20);
    const close = open * 0.6;
    const tuneOn = this.tune > 0;
    const base = 2 ** (this.shift / 12);
    const pitchOn = tuneOn || this.shift !== 0;
    // Retune speed per sample: ~400 ms glide at the low end, ~2 ms (a hard snap) at the top.
    const alpha = tuneOn ? 0.00004 * 300 ** this.tune : 0;

    for (let i = 0; i < input.length; i++) {
      const v = input[i];
      r[this.w] = v;
      this.w = (this.w + 1) & (BUF - 1);

      // ---- autotune ----
      let y = v;
      if (pitchOn) {
        if (tuneOn && ++this.sinceHop >= HOP) {
          this.sinceHop = 0;
          const hz = this.detect();
          // Snap where the voice ends up after the shift, so a deeper voice still lands in key.
          this.target = hz ? base * this.snap(hz * base) : base;
          // Report what it hears ~6 times a second, for the panel's note readout.
          if (currentTime - this.reported > 0.16) { this.reported = currentTime; this.port.postMessage({ hz, ratio: this.target }); }
        }
        if (!tuneOn) this.target = base;
        this.ratio += (this.target - this.ratio) * (tuneOn ? alpha : 0.002);
        // Two read heads sweeping a delay line, crossfaded: pitch up when the delay shrinks.
        this.phase += (1 - this.ratio) / SHIFT_W;
        this.phase -= Math.floor(this.phase);
        const p2 = (this.phase + 0.5) % 1;
        const g1 = Math.sin(Math.PI * this.phase);
        const g2 = Math.sin(Math.PI * p2);
        y = this.tap(this.phase * SHIFT_W + 2) * g1 * g1 + this.tap(p2 * SHIFT_W + 2) * g2 * g2;
      }

      // ---- gate (after the tune, so it gates what you hear) ----
      if (gateOn) {
        const a = Math.abs(v);
        this.env = a > this.env ? this.env + (a - this.env) * 0.2 : this.env * 0.9995;
        if (this.env > open) this.hold = sampleRate * 0.15;
        else if (this.env < close && this.hold > 0) this.hold--;
        const want = this.env > open || this.hold > 0 ? 1 : 0.03;
        this.gain += (want - this.gain) * (want > this.gain ? 0.02 : 0.0015);
        y *= this.gain;
      }
      out[i] = y;
    }
    return true;
  }

  // Read the ring buffer `delay` samples back, linearly interpolated.
  tap(delay) {
    const pos = this.w - 1 - delay;
    const i = Math.floor(pos);
    const f = pos - i;
    const a = this.ring[i & (BUF - 1)];
    const b = this.ring[(i + 1) & (BUF - 1)];
    return a + (b - a) * f;
  }
}

registerProcessor('voice-fx', VoiceFx);
