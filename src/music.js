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

const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const lerp = (a, b, t) => a + (b - a) * t;
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const midiHz = (m) => 440 * 2 ** ((m - 69) / 12);

// How quickly each feature is allowed to move (seconds). Slow layers stay slow.
const TAU = {
  brightness: 20, saturation: 12, warmth: 20, contrast: 15,
  sky: 20, snow: 15, green: 25, change: 3,
  traffic: 20, speed: 10,
};

export class Score {
  constructor() {
    this.f = { brightness: 0.5, saturation: 0.15, warmth: 0.5, contrast: 0.5, sky: 0.5, snow: 0, green: 0.2, change: 0, traffic: 0, speed: 0 };
    this.tonic = 40;
    this.modeIndex = 1;
    this.degree = 0;
    this.playing = false;
    this.built = false;
    this.sampler = null; // () => { x, y, h, s, l, r, g, b }
    this.onNote = null;
  }

  get night() { return this.f.brightness < 0.15; }
  get mode() { return MODES[this.modeIndex]; }
  get keyName() { return `${NOTE_NAMES[this.tonic % 12]} ${this.mode.name}`; }

  setCamera(cam) {
    // Elevation sets the tonic: driving up the pass raises the key.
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

    // Pad: slow chords that drift on their own.
    this.padGain = new Tone.Gain(0.6).connect(this.lowpass);
    this.pad = new Tone.PolySynth(Tone.Synth, {
      maxPolyphony: 16,
      oscillator: { type: 'fattriangle', count: 3, spread: 22 },
      envelope: { attack: 5, decay: 2, sustain: 0.8, release: 9 },
      volume: -20,
    }).connect(this.padGain);

    // Bells: single notes read from the pixels under the wandering reader.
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

    // Low voice for trucks and other big vehicles.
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
    Tone.Destination.volume.rampTo(0, 4);
    this.playing = true;
    this.chordLoop();
    this.bellLoop();
  }

  stop() {
    this.playing = false;
    clearTimeout(this.chordTimer);
    clearTimeout(this.bellTimer);
    Tone.Destination.volume.rampTo(-60, 2);
    this.pad?.releaseAll(Tone.now() + 2);
  }

  // Called a few times a second with raw image features.
  update(raw, dt) {
    for (const k of Object.keys(this.f)) {
      const a = 1 - Math.exp(-dt / TAU[k]);
      this.f[k] += (raw[k] - this.f[k]) * a;
    }
    if (!this.built) return;
    const f = this.f;

    // Light opens the filter: noon is open, night closes down.
    const cutoff = 220 * 2 ** (f.brightness * 4.5 + f.sky * 0.8);
    this.lowpass.frequency.rampTo(cutoff, 1);

    // Haze and fog (low clarity) wash everything in reverb and wind.
    const haze = 1 - f.contrast;
    this.reverb.wet.rampTo(lerp(0.3, 0.75, haze), 2);
    this.airGain.gain.rampTo(haze * 0.05 + f.snow * 0.12, 2);

    // Sky and traffic lift the pad; forest thickens the drone's fifth.
    this.padGain.gain.rampTo(lerp(0.35, 0.95, 0.5 * f.sky + 0.5 * f.traffic), 2);
    this.fifthGain.gain.rampTo(lerp(0.2, 0.9, f.green), 3);
    this.droneGain.gain.rampTo(this.night ? 1.1 : 0.85, 4);

    // Snow makes the bells glassier.
    this.bells.set({ modulationIndex: lerp(5, 14, f.snow), harmonicity: f.snow > 0.4 ? 5.01 : 3.01 });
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

  chordLoop() {
    if (!this.playing) return;
    this.modeIndex = this.targetMode(); // the mode only shifts on a chord change
    this.degree = (this.degree + pick([3, 4, -3, 2, -2, 5]) + 7) % 7;

    const f = this.f;
    const d = this.degree;
    let degrees = [d, d + 2, d + 4];
    if (f.saturation < 0.09) degrees = [d, d + 4, d + 7]; // gray: open fifths, no third
    else if (f.warmth > 0.58) degrees.push(d + 6); // warm: add the seventh

    const base = this.tonic + 12;
    const notes = degrees.map((x) => Tone.Frequency(this.degreeToMidi(x, base), 'midi').toNote());
    // Faster traffic moves the harmony along faster.
    const next = lerp(26, 9, f.speed) * (0.7 + Math.random() * 0.6) * (this.night ? 1.4 : 1);
    this.pad.triggerAttackRelease(notes, next + 2, Tone.now() + 0.05, 0.5);
    this.chordTimer = setTimeout(() => this.chordLoop(), next * 1000);
  }

  bellLoop() {
    if (!this.playing) return;
    const f = this.f;
    const activity = clamp(0.3 * clamp(f.saturation * 2.5) + 0.2 * f.contrast + 0.35 * f.change + 0.15 * f.brightness);
    // When cars are playing the melody, the reader steps back.
    const wait = lerp(7, 0.9, activity) * (0.5 + Math.random()) * lerp(1, 2.5, f.traffic);

    const px = this.sampler?.();
    if (px) this.ring(px);
    this.bellTimer = setTimeout(() => this.bellLoop(), wait * 1000);
  }

  ring(px) {
    // Color picks the scale degree; gray pixels play softly from their lightness.
    const colorful = px.s >= 0.14;
    let deg = colorful ? Math.floor((px.h / 360) * 7) : Math.floor(px.l * 6.99);
    let octave = Math.min(2, Math.floor(px.l * 3));
    if (this.night) octave = Math.min(octave, 1);
    deg += octave * 7;

    let vel = colorful ? 0.3 + 0.5 * px.s : 0.2;
    if (this.night) vel *= 0.7;

    const midi = this.degreeToMidi(deg, this.tonic + 24);
    const t = Tone.now() + 0.03;
    this.bellPan.pan.rampTo((px.x / 320) * 1.6 - 0.8, 0.05);
    this.bells.triggerAttackRelease(Tone.Frequency(midi, 'midi').toNote(), 2, t, vel);

    // Snow: a high grace note now and then.
    if (Math.random() < this.f.snow * 0.5) {
      this.bells.triggerAttackRelease(Tone.Frequency(midi + 12, 'midi').toNote(), 1.5, t + 0.18, vel * 0.5);
    }
    this.onNote?.({ ...px, vel, midi, source: 'reader' });
  }

  // One note per vehicle, the moment it's recognized.
  vehicle(v) {
    if (!this.playing) return;
    const colorful = v.s >= 0.22;
    // Color picks the degree; white, gray and black cars play from lightness.
    let deg = colorful ? Math.floor((v.h / 360) * 7) : Math.floor(v.l * 6.99);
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
    const note = Tone.Frequency(midi, 'midi').toNote();
    if (octave === 0 && size > 0.85) {
      this.bass.triggerAttackRelease(Tone.Frequency(midi - 12, 'midi').toNote(), dur + 1, t, vel);
    } else {
      this.bellPan.pan.rampTo((v.x / 320) * 1.6 - 0.8, 0.05);
      this.bells.triggerAttackRelease(note, dur, t, vel);
    }
    this.onNote?.({ ...v, vel, midi, note, source: 'vehicle' });
  }
}
