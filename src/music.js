import * as Tone from 'tone';

// Modes from darkest to brightest. The weather picks one.
const MODES = [
  { name: 'aeolian', steps: [0, 2, 3, 5, 7, 8, 10] },
  { name: 'dorian', steps: [0, 2, 3, 5, 7, 9, 10] },
  { name: 'mixolydian', steps: [0, 2, 4, 5, 7, 9, 10] },
  { name: 'ionian', steps: [0, 2, 4, 5, 7, 9, 11] },
  { name: 'lydian', steps: [0, 2, 4, 6, 7, 9, 11] },
];
const NOTE_NAMES = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
// Chords move through a fixed cycle above whatever root the sky gives.
const PROGRESSION = [0, 3, 5, 4];

const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const lerp = (a, b, t) => a + (b - a) * t;
const midiHz = (m) => 440 * 2 ** ((m - 69) / 12);
const noteName = (m) => Tone.Frequency(m, 'midi').toNote();

// How quickly each global feature is allowed to move (seconds). Weather stays slow.
const TAU = {
  brightness: 20, saturation: 12, warmth: 20, contrast: 15,
  sky: 20, snow: 15, green: 25, change: 3,
  traffic: 20, speed: 10,
};

// Turn a color into a scale degree: hue when there's color, lightness when gray.
export function colorDegree({ h, colorful, l }) {
  return colorful > 0.06 ? Math.floor((h / 360) * 7) % 7 : Math.min(6, Math.floor(l * 7));
}

export class Score {
  constructor() {
    this.f = { brightness: 0.5, saturation: 0.15, warmth: 0.5, contrast: 0.5, sky: 0.5, snow: 0, green: 0.2, change: 0, traffic: 0, speed: 0 };
    this.tonic = 40;
    this.modeIndex = 1;
    this.chordStep = 0;
    this.skyDegree = 0;
    this.zones = [];       // latest zoneStats
    this.order = [];       // ping-pong order of zone ids
    this.cursor = 0;
    this.playing = false;
    this.built = false;
    this.lastChord = 0;
    this.onNote = null;    // ({ x, y, note, rgb, source, zone }) => void
  }

  get night() { return this.f.brightness < 0.15; }
  get mode() { return MODES[this.modeIndex]; }
  get keyName() { return `${NOTE_NAMES[this.tonic % 12]} ${this.mode.name}`; }

  setCamera(cam) {
    // Elevation sets the tonic: the higher the pass, the higher the key.
    this.tonic = 36 + Math.round(clamp((cam.elevation - 3000) / 4500) * 11);
    if (this.built) {
      this.droneRoot.frequency.rampTo(midiHz(this.tonic), 8);
      this.droneFifth.frequency.rampTo(midiHz(this.tonic + 7), 8);
    }
  }

  async build() {
    const master = new Tone.Limiter(-1).toDestination();
    this.reverb = new Tone.Reverb({ decay: 11, preDelay: 0.08, wet: 0.45 }).connect(master);
    await this.reverb.generate();
    this.lowpass = new Tone.Filter({ type: 'lowpass', frequency: 1200, rolloff: -24, Q: 0.3 }).connect(this.reverb);

    // Drone: tonic and fifth, breathing slowly.
    const breath = new Tone.Gain(1).connect(this.lowpass);
    new Tone.LFO({ frequency: 0.04, min: 0.55, max: 1 }).connect(breath.gain).start();
    this.droneGain = new Tone.Gain(0.9).connect(breath);
    this.fifthGain = new Tone.Gain(0.4).connect(breath);
    this.droneRoot = new Tone.Oscillator({ frequency: midiHz(this.tonic), type: 'sine', volume: -12 }).connect(this.droneGain).start();
    this.droneFifth = new Tone.Oscillator({ frequency: midiHz(this.tonic + 7), type: 'triangle', volume: -24 }).connect(this.fifthGain).start();

    // Sky: the chord pad, plus a high glass voice when the pulse reaches it.
    this.padGain = new Tone.Gain(0.6).connect(this.lowpass);
    this.pad = new Tone.PolySynth(Tone.Synth, {
      maxPolyphony: 16,
      oscillator: { type: 'fattriangle', count: 3, spread: 22 },
      envelope: { attack: 3, decay: 2, sustain: 0.8, release: 7 },
      volume: -20,
    }).connect(this.padGain);
    this.glassPan = new Tone.Panner(0).connect(this.reverb);
    this.glass = new Tone.PolySynth(Tone.Synth, {
      maxPolyphony: 8,
      oscillator: { type: 'sine' },
      envelope: { attack: 0.02, decay: 1.6, sustain: 0, release: 2 },
      volume: -19,
    }).connect(this.glassPan);

    // Ridge: a low, soft voice.
    this.lowPan = new Tone.Panner(0).connect(this.lowpass);
    this.low = new Tone.PolySynth(Tone.Synth, {
      maxPolyphony: 6,
      oscillator: { type: 'triangle' },
      envelope: { attack: 0.25, decay: 2.2, sustain: 0.25, release: 3 },
      volume: -12,
    }).connect(this.lowPan);

    // Median: a plucked string.
    this.pluckPan = new Tone.Panner(0).connect(this.reverb);
    this.plucks = [0, 1, 2].map(() =>
      new Tone.PluckSynth({ attackNoise: 1.2, dampening: 3800, resonance: 0.95, volume: -6 }).connect(this.pluckPan));
    this.pluckNext = 0;

    // Road: bells, for the pulse and for every vehicle.
    const bellDelay = new Tone.FeedbackDelay({ delayTime: 0.66, feedback: 0.28, wet: 0.25 }).connect(this.reverb);
    this.bellPan = new Tone.Panner(0).connect(bellDelay);
    this.bells = new Tone.PolySynth(Tone.FMSynth, {
      maxPolyphony: 12,
      harmonicity: 3.01,
      modulationIndex: 6,
      oscillator: { type: 'sine' },
      modulation: { type: 'sine' },
      envelope: { attack: 0.004, decay: 2.4, sustain: 0, release: 2.4 },
      modulationEnvelope: { attack: 0.004, decay: 0.9, sustain: 0, release: 0.8 },
      volume: -18,
    }).connect(this.bellPan);

    // Trucks and other big vehicles.
    this.bass = new Tone.PolySynth(Tone.Synth, {
      maxPolyphony: 6,
      oscillator: { type: 'triangle' },
      envelope: { attack: 0.08, decay: 3, sustain: 0.2, release: 4 },
      volume: -14,
    }).connect(this.lowpass);

    // Air: wind for haze, fog and snow.
    this.airGain = new Tone.Gain(0).connect(this.reverb);
    const airFilter = new Tone.AutoFilter({ frequency: 0.05, baseFrequency: 300, octaves: 4, filter: { type: 'bandpass', Q: 1.2 } })
      .connect(this.airGain)
      .start();
    new Tone.Noise('pink').connect(airFilter).start();

    this.built = true;
  }

  async start() {
    await Tone.start();
    if (!this.built) await this.build();
    Tone.Destination.volume.cancelScheduledValues(Tone.now());
    Tone.Destination.volume.value = -60;
    Tone.Destination.volume.rampTo(0, 3);
    this.playing = true;
    this.chordLoop();
    this.pulseLoop();
  }

  stop() {
    this.playing = false;
    clearTimeout(this.chordTimer);
    clearTimeout(this.pulseTimer);
    Tone.Destination.volume.rampTo(-60, 2);
    this.pad?.releaseAll(Tone.now() + 2);
  }

  /* ---------- slow layer: weather ---------- */

  update(raw, dt) {
    for (const k of Object.keys(this.f)) {
      const a = 1 - Math.exp(-dt / TAU[k]);
      this.f[k] += ((raw[k] ?? 0) - this.f[k]) * a;
    }
    if (!this.built) return;
    const f = this.f;

    // Light opens the filter: noon is open, night closes down.
    this.lowpass.frequency.rampTo(220 * 2 ** (f.brightness * 4.5 + f.sky * 0.8), 1);
    // Haze and fog wash everything in reverb and wind.
    const haze = 1 - f.contrast;
    this.reverb.wet.rampTo(lerp(0.3, 0.75, haze), 2);
    this.airGain.gain.rampTo(haze * 0.05 + f.snow * 0.12, 2);
    // Traffic lifts the pad; forest thickens the drone's fifth.
    this.padGain.gain.rampTo(lerp(0.4, 0.95, f.traffic), 2);
    this.fifthGain.gain.rampTo(lerp(0.2, 0.9, f.green), 3);
    this.droneGain.gain.rampTo(this.night ? 1.1 : 0.85, 4);
    // Snow makes the bells glassier.
    this.bells.set({ modulationIndex: lerp(5, 14, f.snow), harmonicity: f.snow > 0.4 ? 5.01 : 3.01 });
  }

  /* ---------- zones: fast, and answer paint right away ---------- */

  setZones(stats) {
    this.zones = stats;
    const order = stats.filter((z) => z.n > 40).map((z) => z.id);
    // Ping-pong: 1 2 3 4 3 2, 1 2 3 4 3 2 …
    const pingpong = order.length > 2 ? [...order, ...order.slice(1, -1).reverse()] : order;
    if (pingpong.join() !== this.order.join()) { this.order = pingpong; this.cursor = 0; }

    // The sky's color is the root of the harmony. Repaint the sky and the chord follows.
    const sky = stats[0];
    if (sky?.n) {
      const deg = colorDegree(sky);
      if (deg !== this.skyDegree) {
        this.skyDegree = deg;
        if (this.playing && performance.now() - this.lastChord > 1500) {
          clearTimeout(this.chordTimer);
          this.chordLoop(true);
        }
      }
    }
  }

  targetMode() {
    const f = this.f;
    const score = 0.35 * f.brightness + 0.25 * f.warmth + 0.4 * clamp(f.saturation * 3.5) - 0.1;
    return Math.round(clamp(score) * (MODES.length - 1));
  }

  degreeToMidi(deg, base) {
    const steps = this.mode.steps;
    const n = steps.length;
    const oct = Math.floor(deg / n);
    return base + oct * 12 + steps[((deg % n) + n) % n];
  }

  chordLoop(fromSky = false) {
    if (!this.playing) return;
    this.lastChord = performance.now();
    this.modeIndex = this.targetMode(); // the mode only shifts on a chord change
    if (!fromSky) this.chordStep = (this.chordStep + 1) % PROGRESSION.length;
    const d = this.skyDegree + PROGRESSION[this.chordStep];

    const f = this.f;
    let degrees = [d, d + 2, d + 4];
    if (f.saturation < 0.09) degrees = [d, d + 4, d + 7]; // gray: open fifths, no third
    else if (f.warmth > 0.58) degrees.push(d + 6); // warm: add the seventh

    const notes = degrees.map((x) => noteName(this.degreeToMidi(x, this.tonic + 12)));
    // Faster traffic moves the harmony along faster.
    const next = lerp(24, 10, f.speed) * (this.night ? 1.4 : 1);
    this.pad.releaseAll(Tone.now());
    this.pad.triggerAttackRelease(notes, next + 1, Tone.now() + 0.05, 0.5);
    this.chordTimer = setTimeout(() => this.chordLoop(), next * 1000);
  }

  // The pulse swings back and forth through the zones, one zone per beat.
  pulseLoop() {
    if (!this.playing) return;
    if (this.order.length) {
      const id = this.order[this.cursor % this.order.length];
      this.cursor = (this.cursor + 1) % this.order.length;
      const z = this.zones[id - 1];
      if (z?.n) this.playZone(id, z, z.x, z.y);
    }
    const beat = lerp(1.3, 0.55, this.f.speed) * (this.night ? 1.3 : 1);
    this.pulseTimer = setTimeout(() => this.pulseLoop(), beat * 1000);
  }

  // Play a zone's instrument with a color: the zone's own, or fresh paint.
  playZone(id, color, x, y, { source = 'pulse', strength = 1 } = {}) {
    if (!this.playing || !this.built) return;
    // Zone notes move with the chord progression, so the ostinato follows the harmony.
    const deg = colorDegree(color) + PROGRESSION[this.chordStep];
    const bright = clamp((color.colorful ?? 0) * 4);
    const vel = clamp((0.3 + 0.45 * bright + 0.15 * (color.l ?? 0.5)) * strength * (this.night ? 0.8 : 1));
    const pan = (x / 320) * 1.6 - 0.8;
    const t = Tone.now() + 0.02;
    let midi;

    if (id === 1) {
      midi = this.degreeToMidi(deg + (color.l > 0.6 ? 7 : 0), this.tonic + 24);
      this.glassPan.pan.rampTo(pan, 0.03);
      this.glass.triggerAttackRelease(noteName(midi), 1.6, t, vel * 0.8);
    } else if (id === 2) {
      midi = this.degreeToMidi(deg, this.tonic + 12);
      this.lowPan.pan.rampTo(pan, 0.03);
      this.low.triggerAttackRelease(noteName(midi), 2, t, vel);
    } else if (id === 3) {
      midi = this.degreeToMidi(deg, this.tonic + 24);
      this.pluckPan.pan.rampTo(pan, 0.03);
      const p = this.plucks[this.pluckNext++ % this.plucks.length];
      p.triggerAttack(noteName(midi), t);
    } else {
      midi = this.degreeToMidi(deg + 7, this.tonic + 24);
      this.bellPan.pan.rampTo(pan, 0.03);
      this.bells.triggerAttackRelease(noteName(midi), 2, t, vel);
    }
    this.onNote?.({ zone: id, x, y, note: noteName(midi), rgb: color.rgb, vel, source });
  }

  // One note per vehicle on the road, the moment it's recognized.
  vehicle(v) {
    if (!this.playing) return;
    const colorful = v.s >= 0.22;
    let deg = colorDegree({ h: v.h, colorful: colorful ? 1 : 0, l: v.l });
    // Bigger (or closer) vehicles sit lower.
    const size = clamp(Math.log2(v.area / 16) / 6);
    const octave = size > 0.75 ? 0 : size > 0.4 ? 1 : 2;
    deg += octave * 7;
    // Speed: fast is short and bright, slow is long and soft.
    const speed = clamp(v.speed / 60);
    const dur = lerp(3, 0.5, speed);
    let vel = lerp(0.25, 0.7, speed) * (colorful ? 1 : 0.75);
    if (this.night) vel *= 0.8;

    const t = Tone.now() + 0.03;
    const midi = this.degreeToMidi(deg, this.tonic + 12);
    if (octave === 0 && size > 0.85) {
      this.bass.triggerAttackRelease(noteName(midi - 12), dur + 1, t, vel);
    } else {
      this.bellPan.pan.rampTo((v.x / 320) * 1.6 - 0.8, 0.05);
      this.bells.triggerAttackRelease(noteName(midi), dur, t, vel);
    }
    this.onNote?.({ zone: 4, x: v.x, y: v.y, note: noteName(midi), rgb: colorful ? [v.r, v.g, v.b] : null, vel, source: 'vehicle' });
  }
}
