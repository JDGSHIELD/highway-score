import * as Tone from 'tone';

// Every instrument has the same small interface so a layer can swap them freely:
//   play(midi, vel, dur, time)  – one note (struck instruments)
//   hold(midis)                 – keep exactly these notes sounding (sustained instruments)
//   releaseAll()
// Sampled instruments load from /public/samples (CC-BY 3.0, see public/samples/CREDITS.md).

const SAMPLE_SETS = {
  piano: ['C2', 'Fs2', 'C3', 'Fs3', 'C4', 'Fs4', 'C5', 'Fs5', 'C6'],
  harp: ['A2', 'C3', 'G3', 'D4', 'A4', 'E5', 'B5'],
  'guitar-nylon': ['E2', 'A2', 'D3', 'G3', 'B3', 'E4', 'A4', 'E5'],
  xylophone: ['G4', 'C5', 'G5', 'C6', 'G6', 'C7'],
  cello: ['C2', 'A2', 'D3', 'G3', 'C4', 'E4'],
  flute: ['C4', 'E4', 'A4', 'C5', 'E5', 'A5', 'C6'],
};

export const INSTRUMENTS = [
  { id: 'piano', label: 'Piano', kind: 'struck', group: 'Real instruments', sample: 'piano', dur: 2.5 },
  { id: 'harp', label: 'Harp', kind: 'struck', group: 'Real instruments', sample: 'harp', dur: 3 },
  { id: 'guitar', label: 'Guitar', kind: 'struck', group: 'Real instruments', sample: 'guitar-nylon', dur: 2.5 },
  { id: 'xylophone', label: 'Xylophone', kind: 'struck', group: 'Real instruments', sample: 'xylophone', dur: 1.5, shift: 12 },
  { id: 'cello', label: 'Cello', kind: 'struck', group: 'Real instruments', sample: 'cello', dur: 4, shift: -12 },
  { id: 'flute', label: 'Flute', kind: 'struck', group: 'Real instruments', sample: 'flute', dur: 3, shift: 12 },
  { id: 'keys', label: 'Synth keys', kind: 'struck', group: 'Synths', wave: 'triangle' },
  { id: 'bass', label: 'Synth bass', kind: 'struck', group: 'Synths', wave: 'sawtooth', shift: -12, dur: 1.2 },
  { id: 'lead', label: 'Lead', kind: 'struck', group: 'Synths', wave: 'square', dur: 0.8 },
  { id: 'chip', label: '8-bit', kind: 'struck', group: 'Synths', wave: 'pulse', dur: 0.4, shift: 12 },
  { id: 'glass', label: 'Glass', kind: 'struck', group: 'Synths', wave: 'sine', shift: 12 },
  { id: 'bell', label: 'Bell', kind: 'struck', group: 'Synths' },
  { id: 'epiano', label: 'Electric piano', kind: 'struck', group: 'Synths', dur: 2 },
  { id: 'pluck', label: 'Pluck', kind: 'struck', group: 'Synths' },
  { id: 'drums', label: 'Drum kit (by strength)', kind: 'struck', group: 'Drums', drum: true },
  { id: 'kick', label: 'Kick (bass drum)', kind: 'struck', group: 'Drums', drum: true },
  { id: 'snare', label: 'Snare', kind: 'struck', group: 'Drums', drum: true },
  { id: 'clap', label: 'Clap', kind: 'struck', group: 'Drums', drum: true },
  { id: 'hat', label: 'Closed hi-hat', kind: 'struck', group: 'Drums', drum: true },
  { id: 'openhat', label: 'Open hi-hat', kind: 'struck', group: 'Drums', drum: true },
  { id: 'tom', label: 'Tom (follows the note)', kind: 'struck', group: 'Drums', drum: true },
  { id: 'rim', label: 'Rim click', kind: 'struck', group: 'Drums', drum: true },
  { id: 'metal', label: 'Metal hits (follows the note)', kind: 'struck', group: 'Drums', drum: true },
  { id: 'pad', label: 'Pad', kind: 'sustain', group: 'Held sounds', wave: 'fattriangle' },
  { id: 'strings', label: 'Strings', kind: 'sustain', group: 'Held sounds', wave: 'fatsawtooth' },
  { id: 'drone', label: 'Drone', kind: 'sustain', group: 'Held sounds', wave: 'sine', shift: -12 },
  { id: 'organ', label: 'Organ', kind: 'sustain', group: 'Held sounds', wave: 'organ' },
  { id: 'noise', label: 'Wind', kind: 'sustain', group: 'Held sounds' },
];

// The shape of each sound wave, for the synth instruments.
export const WAVES = [
  { id: 'sine', label: 'Sine' },
  { id: 'triangle', label: 'Triangle' },
  { id: 'sawtooth', label: 'Sawtooth' },
  { id: 'square', label: 'Square' },
  { id: 'pulse', label: 'Pulse' },
  { id: 'fattriangle', label: 'Thick triangle' },
  { id: 'fatsawtooth', label: 'Thick saw' },
  { id: 'fatsquare', label: 'Thick square' },
  { id: 'organ', label: 'Organ' },
  { id: 'picture', label: 'From the oscilloscope' },
];

function oscFor(wave) {
  if (wave === 'organ') return { type: 'custom', partials: [1, 0.5, 0.33, 0.25, 0.12] };
  if (wave === 'picture') return { type: 'custom', partials: [1, 0.3, 0.1] };
  if (wave === 'pulse') return { type: 'pulse', width: 0.25 };
  if (wave.startsWith('fat')) return { type: wave, count: 3, spread: 22 };
  return { type: wave };
}
export const instrumentInfo = (id) => INSTRUMENTS.find((i) => i.id === id) || INSTRUMENTS[0];

const toNote = (m) => Tone.Frequency(m, 'midi').toNote();

function sampler(set, out) {
  const urls = {};
  for (const n of SAMPLE_SETS[set]) urls[n.replace('s', '#')] = `${n}.mp3`;
  const s = new Tone.Sampler({ urls, baseUrl: `/samples/${set}/`, release: 1.2 }).connect(out);
  return {
    play(m, vel, dur, time) { if (s.loaded) s.triggerAttackRelease(toNote(m), dur, time, vel); },
    releaseAll() { s.releaseAll(); },
    dispose() { s.dispose(); },
  };
}

function poly(Voice, opts, out) {
  const s = new Tone.PolySynth(Voice, { maxPolyphony: 12, ...opts }).connect(out);
  return {
    play(m, vel, dur, time) { s.triggerAttackRelease(toNote(m), dur, time, vel); },
    setPartials(p) { s.set({ oscillator: { partials: p } }); },
    releaseAll() { s.releaseAll(); },
    dispose() { s.dispose(); },
    synth: s,
  };
}

function held(Voice, opts, out) {
  const s = new Tone.PolySynth(Voice, { maxPolyphony: 8, ...opts }).connect(out);
  let current = new Set();
  return {
    hold(midis) {
      const next = new Set(midis.map(toNote));
      for (const n of current) if (!next.has(n)) s.triggerRelease(n);
      for (const n of next) if (!current.has(n)) s.triggerAttack(n, Tone.now(), 0.6);
      current = next;
    },
    play(m, vel, dur, time) { s.triggerAttackRelease(toNote(m), Math.max(dur, 2), time, vel); },
    setPartials(p) { s.set({ oscillator: { partials: p } }); },
    releaseAll() { s.releaseAll(); current = new Set(); },
    dispose() { s.dispose(); },
  };
}

// One drum voice, or the whole kit choosing by how hard it is hit.
// Kick, snare, hats, clap and rim keep their own pitch; tom and metal follow the note.
const DRUM_BUILDERS = {
  kick: (out) => {
    const k = new Tone.MembraneSynth({ volume: -2, pitchDecay: 0.05, octaves: 6, envelope: { attack: 0.001, decay: 0.45, sustain: 0, release: 0.2 } }).connect(out);
    return { hit: (m, vel, time) => k.triggerAttackRelease('C1', 0.3, time, vel), dispose: () => k.dispose() };
  },
  tom: (out) => {
    const t = new Tone.MembraneSynth({ volume: -6, pitchDecay: 0.08, octaves: 2.5, envelope: { attack: 0.001, decay: 0.5, sustain: 0, release: 0.3 } }).connect(out);
    return { hit: (m, vel, time) => t.triggerAttackRelease(toNote(Math.max(36, Math.min(m, 60))), 0.4, time, vel), dispose: () => t.dispose() };
  },
  snare: (out) => {
    const f = new Tone.Filter(1800, 'bandpass').connect(out);
    const n = new Tone.NoiseSynth({ volume: -8, envelope: { attack: 0.001, decay: 0.18, sustain: 0 } }).connect(f);
    const body = new Tone.MembraneSynth({ volume: -14, octaves: 1.5, envelope: { attack: 0.001, decay: 0.12, sustain: 0 } }).connect(out);
    return { hit: (m, vel, time) => { n.triggerAttackRelease(0.15, time, vel); body.triggerAttackRelease('G2', 0.1, time, vel); }, dispose: () => { n.dispose(); f.dispose(); body.dispose(); } };
  },
  clap: (out) => {
    const f = new Tone.Filter(1200, 'bandpass').connect(out);
    const n = new Tone.NoiseSynth({ volume: -6, envelope: { attack: 0.001, decay: 0.09, sustain: 0 } }).connect(f);
    // Three quick bursts read as a clap.
    return { hit: (m, vel, time) => [0, 0.012, 0.026].forEach((d, i) => n.triggerAttackRelease(i < 2 ? 0.01 : 0.12, time + d, vel)), dispose: () => { n.dispose(); f.dispose(); } };
  },
  hat: (out) => {
    const f = new Tone.Filter(7000, 'highpass').connect(out);
    const n = new Tone.NoiseSynth({ volume: -14, envelope: { attack: 0.001, decay: 0.05, sustain: 0 } }).connect(f);
    return { hit: (m, vel, time) => n.triggerAttackRelease(0.04, time, Math.min(1, vel + 0.2)), dispose: () => { n.dispose(); f.dispose(); } };
  },
  openhat: (out) => {
    const f = new Tone.Filter(6000, 'highpass').connect(out);
    const n = new Tone.NoiseSynth({ volume: -16, envelope: { attack: 0.001, decay: 0.45, sustain: 0 } }).connect(f);
    return { hit: (m, vel, time) => n.triggerAttackRelease(0.4, time, Math.min(1, vel + 0.2)), dispose: () => { n.dispose(); f.dispose(); } };
  },
  rim: (out) => {
    const s = new Tone.Synth({ volume: -10, oscillator: { type: 'square' }, envelope: { attack: 0.001, decay: 0.03, sustain: 0, release: 0.02 } }).connect(new Tone.Filter(2500, 'highpass').connect(out));
    return { hit: (m, vel, time) => s.triggerAttackRelease(1700, 0.02, time, vel), dispose: () => s.dispose() };
  },
};
export const DRUM_VOICES = Object.keys(DRUM_BUILDERS);

function drumKit(id, out) {
  const want = id === 'drums' ? ['kick', 'snare', 'hat'] : [id];
  const v = Object.fromEntries(want.map((k) => [k, DRUM_BUILDERS[k](out)]));
  return {
    play(m, vel, dur, time) {
      // The kit: strong hits are kicks, middle ones snares, light ones hats.
      const k = id !== 'drums' ? id : vel > 0.7 ? 'kick' : vel > 0.4 ? 'snare' : 'hat';
      v[k].hit(m, vel, time);
    },
    releaseAll() {},
    dispose() { Object.values(v).forEach((d) => d.dispose()); },
  };
}

export function makeInstrument(id, out, wave) {
  const info = instrumentInfo(id);
  if (info.sample) return sampler(info.sample, out);
  const osc = oscFor(wave && info.wave ? wave : info.wave || 'sine');
  switch (id) {
    case 'bell':
      return poly(Tone.FMSynth, {
        harmonicity: 3.01, modulationIndex: 7, volume: -10,
        envelope: { attack: 0.004, decay: 2.4, sustain: 0, release: 2.4 },
        modulationEnvelope: { attack: 0.004, decay: 0.9, sustain: 0, release: 0.8 },
      }, out);
    case 'epiano':
      return poly(Tone.FMSynth, {
        harmonicity: 1, modulationIndex: 3.5, volume: -10,
        envelope: { attack: 0.005, decay: 1.6, sustain: 0.15, release: 1.2 },
        modulationEnvelope: { attack: 0.005, decay: 0.6, sustain: 0.1, release: 0.8 },
      }, out);
    case 'glass':
      return poly(Tone.Synth, { oscillator: osc, volume: -8, envelope: { attack: 0.02, decay: 1.6, sustain: 0, release: 2 } }, out);
    case 'keys':
      return poly(Tone.Synth, { oscillator: osc, volume: -12, envelope: { attack: 0.01, decay: 0.8, sustain: 0.3, release: 1.2 } }, out);
    case 'bass':
      return poly(Tone.MonoSynth, {
        oscillator: osc, volume: -10, filter: { Q: 2, type: 'lowpass', rolloff: -24 },
        envelope: { attack: 0.01, decay: 0.4, sustain: 0.5, release: 0.6 },
        filterEnvelope: { attack: 0.01, decay: 0.3, sustain: 0.3, release: 0.6, baseFrequency: 120, octaves: 3 },
      }, out);
    case 'lead':
      return poly(Tone.MonoSynth, {
        oscillator: osc, volume: -16, filter: { Q: 1, type: 'lowpass' },
        envelope: { attack: 0.02, decay: 0.3, sustain: 0.6, release: 0.5 },
        filterEnvelope: { attack: 0.02, decay: 0.4, sustain: 0.5, release: 0.6, baseFrequency: 400, octaves: 3 },
      }, out);
    case 'chip':
      return poly(Tone.Synth, { oscillator: osc, volume: -20, envelope: { attack: 0.001, decay: 0.15, sustain: 0.2, release: 0.1 } }, out);
    case 'metal': {
      // Tone 15's MetalSynth takes (note, duration, time, velocity). The old v14 call
      // (duration, time, velocity) played a 0.3 Hz "note", which is silent.
      const m = new Tone.MetalSynth({ volume: -14, envelope: { attack: 0.001, decay: 0.6, release: 0.3 }, harmonicity: 5.1, modulationIndex: 24, resonance: 4000, octaves: 1.5 }).connect(out);
      return {
        play(n, vel, dur, time) { m.triggerAttackRelease(Tone.Frequency(n, 'midi').toFrequency() / 2, 0.3, time, vel); },
        releaseAll() {},
        dispose() { m.dispose(); },
      };
    }
    case 'pluck': {
      const voices = [0, 1, 2, 3].map(() => new Tone.PluckSynth({ attackNoise: 1.2, dampening: 3800, resonance: 0.95 }).connect(out));
      let i = 0;
      return {
        play(m, vel, dur, time) { const v = voices[i++ % voices.length]; v.volume.value = -14 + vel * 14; v.triggerAttack(toNote(m), time); },
        releaseAll() {},
        dispose() { voices.forEach((v) => v.dispose()); },
      };
    }
    case 'drums': case 'kick': case 'snare': case 'clap': case 'hat': case 'openhat': case 'tom': case 'rim':
      return drumKit(id, out);
    case 'pad':
      return held(Tone.Synth, { oscillator: osc, volume: -12, envelope: { attack: 2.5, decay: 1, sustain: 0.9, release: 4 } }, out);
    case 'strings':
      return held(Tone.MonoSynth, {
        oscillator: osc, volume: -16, filter: { type: 'lowpass', Q: 0.5 },
        envelope: { attack: 1.2, decay: 0.5, sustain: 0.9, release: 3 },
        filterEnvelope: { attack: 1.5, decay: 1, sustain: 0.7, release: 3, baseFrequency: 500, octaves: 2.5 },
      }, out);
    case 'drone':
      return held(Tone.Synth, { oscillator: osc, volume: -8, envelope: { attack: 3, decay: 1, sustain: 1, release: 5 } }, out);
    case 'organ':
      return held(Tone.Synth, { oscillator: osc, volume: -16, envelope: { attack: 0.4, decay: 0.5, sustain: 0.9, release: 1.5 } }, out);
    case 'noise': {
      const gain = new Tone.Gain(0).connect(out);
      const filt = new Tone.AutoFilter({ frequency: 0.07, baseFrequency: 300, octaves: 4, filter: { type: 'bandpass', Q: 1.4 } }).connect(gain).start();
      const noise = new Tone.Noise('pink').connect(filt).start();
      return {
        hold(midis) { gain.gain.rampTo(midis.length ? 0.5 : 0, 1.5); if (midis.length) filt.baseFrequency = Tone.Frequency(midis[0], 'midi').toFrequency(); },
        play(m, vel, dur) { gain.gain.rampTo(vel * 0.6, 0.2); gain.gain.rampTo(0, dur + 1, Tone.now() + 0.3); },
        releaseAll() { gain.gain.rampTo(0, 1); },
        dispose() { noise.dispose(); filt.dispose(); gain.dispose(); },
      };
    }
    default:
      return poly(Tone.Synth, {}, out);
  }
}
