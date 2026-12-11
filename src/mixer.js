import * as Tone from 'tone';
import { makeInstrument, instrumentInfo } from './instruments.js';

// The mixer starts silent. Every sound is a layer: it listens to one thing in
// the picture, plays one instrument, and runs through its own on/off effects.

export const SCALES = {
  'Major pentatonic': [0, 2, 4, 7, 9],
  'Minor pentatonic': [0, 3, 5, 7, 10],
  Major: [0, 2, 4, 5, 7, 9, 11],
  Minor: [0, 2, 3, 5, 7, 8, 10],
  Dorian: [0, 2, 3, 5, 7, 9, 10],
  Lydian: [0, 2, 4, 6, 7, 9, 11],
  'Whole tone': [0, 2, 4, 6, 8, 10],
};
export const NOTE_NAMES = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
export const FX = [
  { id: 'echo', label: 'Echo' },
  { id: 'reverb', label: 'Reverb' },
  { id: 'drive', label: 'Drive' },
  { id: 'filter', label: 'Muffle' },
];

export const SOURCES = {
  color: { label: 'A color', hint: 'Plays when this color is in the picture. More color, louder.' },
  zone: { label: 'A zone', hint: 'Plays when the pulse reaches this part of the picture.' },
  vehicles: { label: 'Every vehicle', hint: 'One note per vehicle on the road. Color picks the note, size the octave.' },
  wire: { label: 'A tripwire', hint: 'A string across the road: plucked whenever a vehicle crosses it.' },
  motion: { label: 'Motion', hint: 'Follows how things move inside a box you draw: a hit when something strikes, stops or turns sharply, or a steady level of movement on the beat.' },
  light: { label: 'Light', hint: 'A held chord. Brighter picture, brighter sound.' },
  signal: { label: 'A monitor', hint: 'The oscilloscope, waveform monitor, vectorscope or spectrum waterfall, used as a wave shape, a chord, an EQ or a volume.' },
  score: { label: 'The original piece', hint: 'The full Sierra score (weather, zones, pulse) as one layer.' },
};

const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

// Sources that give a steady level the beat can sample, as opposed to events (vehicles, tripwires).
export const RHYTHMIC = ['color', 'motion', 'light', 'signal'];
// Motion layers set to hits play when the picture hits, not on the beat.
export const motionHits = (l) => l.source.type === 'motion' && l.source.mode === 'hits';
export const STEP_COUNTS = [3, 4, 5, 6, 7, 8, 12, 16];

// A sensible first pattern for an instrument, as 0/1 steps of a 16th note each.
export function defaultPattern(inst, steps) {
  const on = {
    kick: (i) => i % 4 === 0,
    snare: (i) => i % 8 === 4,
    clap: (i) => i % 8 === 4,
    hat: (i) => i % 2 === 0,
    openhat: (i) => i % 4 === 2,
    rim: (i) => i % 8 === 3 || i % 8 === 6,
  }[inst] || ((i) => i % 4 === 0);
  return Array.from({ length: steps }, (_, i) => (on(i) ? 1 : 0));
}
let nextId = Date.now() % 100000;

export function newLayer(source, extra = {}) {
  const defaults = {
    color: { inst: 'pad', name: 'Color' },
    zone: { inst: 'pluck', name: 'Zone' },
    vehicles: { inst: 'bell', name: 'Vehicles' },
    wire: { inst: 'harp', name: 'Tripwire' },
    motion: { inst: 'drums', name: 'Motion' },
    light: { inst: 'drone', name: 'Light' },
    signal: { inst: 'drone', name: 'Oscilloscope', wave: 'picture' },
    score: { inst: 'none', name: 'Original piece' },
  }[source.type];
  return {
    id: `L${nextId++}`,
    on: true,
    vol: 0.7,
    chance: 1,
    octave: 0,
    every: 1,
    rhythm: 'beat',   // beat: every N beats · pattern: a step pattern the picture gates
    steps: 8,
    pattern: null,
    lock: false,      // vehicles and tripwires: wait for the next 16th note
    fx: { echo: { on: false, amt: 0.35 }, reverb: { on: true, amt: 0.35 }, drive: { on: false, amt: 0.3 }, filter: { on: false, amt: 0.5 } },
    ...defaults,
    source,
    ...extra,
  };
}

// A copy of a layer with every setting (source, sound, pattern, effects) but its own id.
export function copyLayer(l, extra = {}) {
  return { ...structuredClone(l), id: `L${nextId++}`, ...extra };
}

export class Mixer {
  constructor() {
    this.layers = [];
    this.voices = new Map();   // layer id -> audio chain
    this.root = 2;             // D
    this.scale = 'Major pentatonic';
    this.bpm = 76;
    this.started = false;
    this.playing = false;
    this.inputs = { presence: new Map(), zones: [], motion: 0, brightness: 0.5, signals: null };
    this.motionLevels = new Map(); // motion layer id -> how much moves in its box, 0..1
    this.eqGains = new Array(8).fill(0);
    this.beat = 0;
    this.stepCount = 0;
    this.playheads = new Map(); // layer id -> the step it is on, for the pattern grid
    this.zoneCursor = 0;
    this.onNote = null;        // ({ layerId, x, y, note, rgb }) => void
    this.score = null;         // the original Score, created on demand
    this.makeScore = null;
  }

  /* ---------- pitch ---------- */

  degreeToMidi(deg, base = 48) {
    const steps = SCALES[this.scale];
    const n = steps.length;
    const oct = Math.floor(deg / n);
    return base + this.root + oct * 12 + steps[((deg % n) + n) % n];
  }

  // Hue picks the scale degree; gray colors play from their lightness.
  colorToMidi({ h = 0, s = 0, l = 0.5 }, octave = 0) {
    const n = SCALES[this.scale].length;
    const deg = s > 0.2 ? Math.floor((h / 360) * n) % n : Math.min(n - 1, Math.floor(l * n));
    return this.degreeToMidi(deg + (l > 0.65 ? n : 0), 48 + 12 * octave);
  }

  /* ---------- audio graph ---------- */

  async start() {
    await Tone.start();
    if (!this.started) {
      this.master = new Tone.Limiter(-1).toDestination();
      // The whole mix runs through an 8-band EQ and a volume that signal layers can drive.
      this.eqFreqs = [60, 120, 250, 500, 1000, 2000, 4000, 8000];
      this.eq = this.eqFreqs.map((f, i) => new Tone.Filter({ frequency: f, type: i === 0 ? 'lowshelf' : i === 7 ? 'highshelf' : 'peaking', Q: 1.1, gain: 0 }));
      this.mixVol = new Tone.Gain(1);
      this.out = new Tone.Gain(0);
      this.out.chain(...this.eq, this.mixVol, this.master);
      this.reverb = new Tone.Reverb({ decay: 7, preDelay: 0.05, wet: 1 }).connect(this.out);
      await this.reverb.generate();
      Tone.Transport.bpm.value = this.bpm;
      Tone.Transport.scheduleRepeat((time) => this.tick(time), '4n');
      Tone.Transport.scheduleRepeat((time) => this.step(time), '16n');
      this.started = true;
      for (const l of this.layers) this.ensureVoice(l);
    }
    Tone.Transport.start();
    this.out.gain.rampTo(0.9, 1.5);
    this.playing = true;
    if (this.layers.some((l) => l.source.type === 'score' && l.on)) await this.startScore();
  }

  stop() {
    this.playing = false;
    this.out?.gain.rampTo(0, 1);
    Tone.Transport.stop();
    for (const v of this.voices.values()) v.inst?.releaseAll();
    this.score?.stop();
  }

  setBpm(bpm) {
    this.bpm = bpm;
    if (this.started) Tone.Transport.bpm.rampTo(bpm, 0.5);
    for (const l of this.layers) this.applyFx(l);
  }

  ensureVoice(layer) {
    if (!this.started) return null;
    let v = this.voices.get(layer.id);
    const instKey = `${layer.inst}:${layer.wave || ''}:${layer.source.apply || ''}`;
    if (v && v.instId === instKey) return v;
    if (!v) {
      const gain = new Tone.Gain(0);
      const drive = new Tone.Distortion({ distortion: 0.4, wet: 0 });
      const filter = new Tone.Filter({ type: 'lowpass', frequency: 18000, rolloff: -24 });
      const echo = new Tone.FeedbackDelay({ delayTime: 0.4, feedback: 0.35, wet: 0 });
      const pan = new Tone.Panner(0);
      const send = new Tone.Gain(0).connect(this.reverb);
      gain.chain(drive, filter, echo, pan, this.out);
      pan.connect(send);
      // Taps so each layer can show the signal passing through it.
      const meter = new Tone.Meter({ normalRange: true, smoothing: 0.7 });
      const wave = new Tone.Waveform(256);
      pan.connect(meter);
      pan.connect(wave);
      v = { gain, drive, filter, echo, pan, send, meter, wave, inst: null, instId: null, level: 0, flash: 0 };
      this.voices.set(layer.id, v);
    }
    v.inst?.releaseAll();
    v.inst?.dispose();
    const noInst = layer.inst === 'none' || (layer.source.type === 'signal' && !['shape', 'chord'].includes(layer.source.apply));
    const shapeFromSignal = layer.source.type === 'signal' && layer.source.apply === 'shape';
    v.inst = noInst ? null : makeInstrument(layer.inst, v.gain, shapeFromSignal ? 'picture' : layer.wave);
    v.instId = instKey;
    v.lastWave = 0;
    this.applyFx(layer);
    return v;
  }

  applyFx(layer) {
    const v = this.voices.get(layer.id);
    if (!v) return;
    const fx = layer.fx;
    v.drive.wet.rampTo(fx.drive.on ? 1 : 0, 0.1);
    v.drive.distortion = 0.1 + fx.drive.amt * 0.9;
    v.filter.frequency.rampTo(fx.filter.on ? 200 * 2 ** ((1 - fx.filter.amt) * 6) : 18000, 0.2);
    v.echo.wet.rampTo(fx.echo.on ? 0.25 + fx.echo.amt * 0.45 : 0, 0.1);
    v.echo.feedback.rampTo(fx.echo.on ? 0.2 + fx.echo.amt * 0.6 : 0, 0.1);
    v.echo.delayTime.rampTo((60 / this.bpm) * 0.75, 0.2); // a dotted eighth, in time with the beat
    v.send.gain.rampTo(fx.reverb.on ? fx.reverb.amt * 1.4 : 0, 0.2);
  }

  setLayers(layers) {
    this.layers = layers;
    for (const [id, v] of this.voices) {
      if (!layers.find((l) => l.id === id)) {
        v.inst?.releaseAll();
        setTimeout(() => { v.inst?.dispose(); v.gain.dispose(); v.drive.dispose(); v.filter.dispose(); v.echo.dispose(); v.pan.dispose(); v.send.dispose(); v.meter.dispose(); v.wave.dispose(); }, 3000);
        this.voices.delete(id);
      }
    }
    for (const l of layers) { if (this.ensureVoice(l)) this.applyFx(l); }
    const wantScore = layers.some((l) => l.source.type === 'score' && l.on);
    if (wantScore && this.playing) this.startScore();
    if (!wantScore) this.score?.stop();
  }

  async startScore() {
    const layer = this.layers.find((l) => l.source.type === 'score');
    if (!layer || !this.makeScore) return;
    if (!this.score) this.score = this.makeScore();
    if (!this.score.built) await this.score.build();
    const v = this.ensureVoice(layer);
    if (!v.scoreWired) { this.score.output.connect(v.gain); v.scoreWired = true; }
    if (!this.score.playing) await this.score.start();
  }

  /* ---------- listening ---------- */

  // Called every ~150 ms with what the picture looks like right now.
  // The signal a layer reads: its own (signal layers) or a scan line (picture waves).
  signalFor(l) {
    const s = this.inputs.signals;
    if (!s) return null;
    if (l.source.type === 'signal' && l.source.signal !== 'scan') return s[l.source.signal];
    const y = l.source.type === 'signal' ? l.source.y : l.scanY ?? 0.6;
    return s.scan.get(Math.round(y * 100) / 100) || null;
  }

  // The signal's strongest peaks as notes. On the color wheel each hue is a note of the scale;
  // on other signals, where a peak sits (left to right) picks the note.
  chordNotes(l) {
    const sig = this.signalFor(l);
    if (!sig) return [];
    const info = instrumentInfo(l.inst);
    const n = SCALES[this.scale].length;
    const base = 48 + 12 * l.octave + (info.shift || 0);
    const w = sig.wave;
    if (l.source.signal === 'vector') return this.vectorChord(l).map((c) => c.midi).filter((m, i, a) => a.indexOf(m) === i);
    const peaks = [];
    for (let i = 1; i < w.length - 1; i++) if (w[i] >= w[i - 1] && w[i] > w[i + 1] && w[i] > 0.3) peaks.push(i);
    return peaks.sort((a, b) => w[b] - w[a]).slice(0, 3)
      .map((i) => this.degreeToMidi(Math.floor((i / w.length) * n * 2), base)).filter((m, i, a) => a.indexOf(m) === i);
  }

  // The vectorscope's chord: the strongest hues (up to 4), each with the note it plays,
  // so the layer card can mark them on the wheel.
  vectorChord(l) {
    const sig = this.signalFor(l);
    if (!sig || (sig.strength ?? 1) < 0.04) return []; // a gray picture has no chord
    const n = SCALES[this.scale].length;
    const base = 48 + 12 * l.octave + (instrumentInfo(l.inst).shift || 0);
    const w = sig.wave;
    return [...w.keys()].sort((a, b) => w[b] - w[a]).slice(0, 4).filter((k) => w[k] > 0.25)
      .map((bin) => ({ bin, midi: this.degreeToMidi(Math.round((bin / 12) * n) % n, base) }));
  }

  update(inputs) {
    Object.assign(this.inputs, inputs);
    if (!this.started) return;
    const eqBands = [];
    let mixLevel = 1;
    const now = performance.now();
    for (const l of this.layers) {
      const v = this.voices.get(l.id);
      if (!v) continue;
      const info = instrumentInfo(l.inst);
      let level = l.on ? 1 : 0;

      // Picture-shaped waves: the signal's harmonics become the instrument's timbre.
      const usesPicture = l.wave === 'picture' || (l.source.type === 'signal' && l.source.apply === 'shape');
      if (usesPicture && v.inst?.setPartials && now - v.lastWave > 250) {
        const sig = this.signalFor(l);
        if (sig) { v.inst.setPartials(sig.partials); v.lastWave = now; }
      }

      if (l.source.type === 'signal') {
        const sig = this.signalFor(l);
        const mean = !sig ? 0 : sig.level ?? sig.wave.reduce((a, b) => a + b, 0) / sig.wave.length;
        v.level = mean;
        if (l.on && sig && l.source.apply === 'eq') eqBands.push(sig.bands.map((b) => (b - 0.5) * 2 * l.vol));
        if (l.on && sig && l.source.apply === 'volume') mixLevel *= 1 - l.vol + l.vol * Math.min(1, mean * 1.6);
        if (l.source.apply === 'shape' && v.inst?.hold) v.inst.hold(l.on ? [this.degreeToMidi(0, 48 + 12 * l.octave + (info.shift || 0))] : []);
        if (l.source.apply === 'chord' && v.inst?.hold) {
          const notes = l.on ? this.chordNotes(l) : [];
          const key = notes.join();
          if (key !== v.chordKey) { v.chordKey = key; v.inst.hold(notes); if (notes.length) { v.flash = now; this.onNote?.({ layerId: l.id, x: 160, y: 90, note: notes.map((m) => Tone.Frequency(m, 'midi').toNote()).join(' '), vel: 0.5 }); } }
        }
      }

      if (l.source.type === 'color') {
        const p = this.inputs.presence.get(l.id);
        v.level = p ? p.level : 0;
        if (info.kind === 'sustain') level *= v.level;
        if (info.kind === 'sustain' && v.inst?.hold) {
          v.inst.hold(l.on && v.level > 0.02 ? [this.colorToMidi(l.source.hsv, l.octave + (info.shift || 0) / 12)] : []);
        }
        v.pan.pan.rampTo(p ? p.x * 1.6 - 0.8 : 0, 0.3);
      } else if (l.source.type === 'light') {
        const b = this.inputs.brightness;
        v.level = b;
        if (v.inst?.hold) {
          const base = 36 + 12 * l.octave + (info.shift || 0);
          v.inst.hold(l.on ? [this.degreeToMidi(0, base), this.degreeToMidi(SCALES[this.scale].includes(7) ? SCALES[this.scale].indexOf(7) : 2, base)] : []);
        }
        if (!l.fx.filter.on) v.filter.frequency.rampTo(250 * 2 ** (b * 5), 1);
      } else if (l.source.type === 'zone' && info.kind === 'sustain') {
        const z = this.inputs.zones[l.source.zone - 1];
        v.level = z?.n ? 1 : 0;
        v.inst?.hold(l.on && z?.n ? [this.colorToMidi(zoneHsv(z), l.octave)] : []);
      } else if (l.source.type === 'motion') {
        const m = this.motionLevel(l);
        v.level = m;
        if (info.kind === 'sustain') { level *= m; v.inst?.hold?.(l.on && m > 0.05 ? [this.degreeToMidi(0, 48 + 12 * l.octave)] : []); }
      }
      v.gain.gain.rampTo(level * l.vol * (this.playing ? 1 : 0), 0.25);
    }
    // Signal layers set as EQ shape the whole mix: each band lifts or cuts up to 15 dB.
    this.eqGains = this.eqFreqs.map((_, b) => eqBands.length ? Math.max(-15, Math.min(15, (eqBands.reduce((s, e) => s + e[b], 0) / eqBands.length) * 15)) : 0);
    this.eq.forEach((f, b) => f.gain.linearRampTo(this.eqGains[b], 0.3)); // dB can cross zero, so ramp linearly
    this.mixVol.gain.rampTo(mixLevel, 0.3);
    // A sudden big change in the picture (a cut, a flash) hits motion layers at once.
    if (this.playing && inputs.onset) {
      for (const l of this.layers) if (l.on && l.source.type === 'motion' && !motionHits(l) && Math.random() < l.chance) this.strike(l, 0.95, 36, Tone.now() + 0.01, 160, 90);
    }
  }

  // One beat of the pulse.
  tick(time) {
    if (!this.playing) return;
    this.beat++;
    const zoneLayers = this.layers.filter((l) => l.on && l.source.type === 'zone' && instrumentInfo(l.inst).kind === 'struck');
    // The pulse swings through the zone layers in order, then back (1 2 3 4 3 2 …).
    if (zoneLayers.length) {
      const order = [...zoneLayers].sort((a, b) => a.source.zone - b.source.zone);
      const pp = order.length > 2 ? [...order, ...order.slice(1, -1).reverse()] : order;
      const l = pp[this.zoneCursor++ % pp.length];
      const z = this.inputs.zones[l.source.zone - 1];
      if (z?.n && Math.random() < l.chance) this.strike(l, 0.35 + 0.4 * clamp((z.colorful || 0) * 4) + 0.2 * (z.l || 0), this.colorToMidi(zoneHsv(z), l.octave), time, z.x, z.y, z.rgb);
    }
    for (const l of this.layers) {
      if (!l.on || this.beat % l.every || this.usesPattern(l) || motionHits(l)) continue;
      if (instrumentInfo(l.inst).kind !== 'struck' || Math.random() >= l.chance) continue;
      if (l.source.type === 'light' && this.beat % 4 !== 0) continue; // light is slow
      this.play(l, this.hitsFor(l), time);
    }
  }

  usesPattern(l) {
    return l.rhythm === 'pattern' && RHYTHMIC.includes(l.source.type) && !motionHits(l) && Array.isArray(l.pattern) && l.pattern.length > 0;
  }

  // One 16th note. Layers with a pattern play their lit steps, if the picture lets them.
  step(time) {
    if (!this.playing) return;
    const n = this.stepCount++;
    for (const l of this.layers) {
      if (!l.on || !this.usesPattern(l)) continue;
      const i = n % l.pattern.length;
      this.playheads.set(l.id, { i, at: performance.now() + Math.max(0, (time - Tone.now()) * 1000) });
      if (!l.pattern[i] || instrumentInfo(l.inst).kind !== 'struck' || Math.random() >= l.chance) continue;
      this.play(l, this.hitsFor(l), time);
    }
  }

  play(l, hits, time) {
    hits.forEach((h, i) => this.strike(l, h.vel, h.midi, time + i * 0.02, h.x, h.y, h.rgb));
  }

  // What a level-type layer would play right now: [] when the picture is quiet for it.
  hitsFor(l) {
    const t = l.source.type;
    if (t === 'color') {
      const p = this.inputs.presence.get(l.id);
      if (!p || p.level < 0.03) return [];
      return [{ vel: 0.25 + 0.7 * p.level, midi: this.colorToMidi(p.hsv, l.octave), x: p.x * 320, y: p.y * 180, rgb: p.rgb }];
    }
    if (t === 'motion') {
      const m = this.motionLevel(l);
      if (m < 0.06) return [];
      return [{ vel: clamp(0.2 + m), midi: this.degreeToMidi(Math.floor(m * 5), 36 + 12 * l.octave), x: 160, y: 90 }];
    }
    if (t === 'light') {
      const b = this.inputs.brightness;
      return [{ vel: 0.3 + 0.5 * b, midi: this.degreeToMidi(Math.floor(b * 7), 48 + 12 * l.octave), x: 160, y: 30 }];
    }
    if (t === 'signal' && l.source.apply === 'chord') {
      return this.chordNotes(l).map((m, i) => ({ vel: 0.55 - i * 0.08, midi: m, x: 160, y: 90 }));
    }
    if (t === 'signal' && l.source.apply === 'shape') {
      // Struck instruments play the signal's peak: where along the trace it is highest.
      const sig = this.signalFor(l);
      if (!sig) return [];
      const top = Math.max(...sig.wave);
      const peak = sig.wave.indexOf(top) / sig.wave.length;
      return [{ vel: 0.3 + 0.5 * top, midi: this.degreeToMidi(Math.floor(peak * SCALES[this.scale].length * 2), 48 + 12 * l.octave), x: peak * 320, y: 90 }];
    }
    return [];
  }

  // Event notes play at once, or on the next 16th when the layer is locked to the beat.
  eventTime(l) {
    return l.lock && Tone.Transport.state === 'started' ? Tone.Transport.nextSubdivision('16n') : Tone.now() + 0.02;
  }

  // How much moves in a motion layer's box (or the whole picture, for older layers without flow yet).
  motionLevel(l) {
    return this.motionLevels.get(l.id) ?? this.inputs.motion;
  }

  // Motion flow for each motion layer, every new video frame: levels, and hits for layers set to hits.
  motionFrame(results) {
    for (const [id, r] of results) {
      this.motionLevels.set(id, r.level);
      if (!r.hit || !this.playing) continue;
      const l = this.layers.find((x) => x.id === id);
      if (!l?.on || !motionHits(l) || Math.random() >= l.chance) continue;
      const info = instrumentInfo(l.inst);
      if (info.kind !== 'struck') continue;
      // The direction it was moving picks the note: eight directions, eight steps of the scale
      // (straight down is the root). Harder hits play louder.
      const turn = (((Math.PI / 2 - r.hit.angle) / (2 * Math.PI)) * 8 + 16) % 8;
      const midi = this.degreeToMidi(Math.round(turn) % 8, 48 + 12 * l.octave);
      const b = l.source.box || { x0: 0, x1: 320, y0: 0, y1: 180 };
      this.strike(l, clamp(0.3 + 0.7 * r.hit.strength), midi, this.eventTime(l), (b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2);
    }
  }

  // A vehicle was recognized on the road.
  vehicle(v) {
    if (!this.playing) return;
    const size = clamp(Math.log2(v.area / 16) / 6);
    const oct = size > 0.75 ? -1 : size > 0.4 ? 0 : 1;
    for (const l of this.layers) {
      if (!l.on || l.source.type !== 'vehicles' || Math.random() >= l.chance) continue;
      const vel = clamp(0.35 + clamp(v.speed / 60) * 0.5);
      this.strike(l, vel, this.colorToMidi({ h: v.h, s: v.s, l: v.l }, oct + l.octave), this.eventTime(l), v.x, v.y, v.s > 0.22 ? [v.r, v.g, v.b] : null);
    }
  }

  // A vehicle crossed a tripwire.
  wire(layer, speed, x, y) {
    if (!this.playing || !layer.on || Math.random() >= layer.chance) return;
    const midi = this.degreeToMidi(layer.source.degree ?? 0, 60 + 12 * layer.octave);
    this.strike(layer, clamp(0.45 + clamp(speed / 60) * 0.5), midi, this.eventTime(layer), x, y);
  }

  strike(l, vel, midi, time, x = 160, y = 90, rgb = null) {
    const v = this.voices.get(l.id);
    if (!v?.inst) return;
    const info = instrumentInfo(l.inst);
    const m = midi + (info.shift || 0);
    v.pan.pan.rampTo((x / 320) * 1.6 - 0.8, 0.03, time);
    v.inst.play(m, vel, info.dur || 2, time);
    // The card and picture light up when the note sounds, not when it was scheduled.
    const delay = Math.max(0, (time - Tone.now()) * 1000);
    v.flash = performance.now() + delay;
    if (delay > 5) { setTimeout(() => this.onNote?.({ layerId: l.id, x, y, note: Tone.Frequency(m, 'midi').toNote(), rgb, vel }), delay); return; }
    this.onNote?.({ layerId: l.id, x, y, note: Tone.Frequency(m, 'midi').toNote(), rgb, vel });
  }

  // Note name a layer would play right now (for the cards).
  previewNote(l) {
    if (l.source.type === 'wire') return Tone.Frequency(this.degreeToMidi(l.source.degree ?? 0, 60 + 12 * l.octave), 'midi').toNote();
    if (l.source.type === 'color') return Tone.Frequency(this.colorToMidi(l.source.hsv, l.octave), 'midi').toNote();
    return '';
  }
}

export function zoneHsv(z) {
  return { h: z.h || 0, s: (z.colorful || 0) > 0.06 ? 0.5 : 0, l: z.l ?? 0.5 };
}
