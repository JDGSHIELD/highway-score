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
  { id: 'bell', label: 'Bell', kind: 'struck', group: 'Synths' },
  { id: 'pluck', label: 'Pluck', kind: 'struck', group: 'Synths' },
  { id: 'glass', label: 'Glass', kind: 'struck', group: 'Synths', shift: 12 },
  { id: 'drums', label: 'Drums', kind: 'struck', group: 'Synths' },
  { id: 'pad', label: 'Pad (held)', kind: 'sustain', group: 'Held sounds' },
  { id: 'drone', label: 'Drone (held)', kind: 'sustain', group: 'Held sounds', shift: -12 },
  { id: 'organ', label: 'Organ (held)', kind: 'sustain', group: 'Held sounds' },
  { id: 'noise', label: 'Wind (held)', kind: 'sustain', group: 'Held sounds' },
];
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
    releaseAll() { s.releaseAll(); current = new Set(); },
    dispose() { s.dispose(); },
  };
}

export function makeInstrument(id, out) {
  const info = instrumentInfo(id);
  if (info.sample) return sampler(info.sample, out);
  switch (id) {
    case 'bell':
      return poly(Tone.FMSynth, {
        harmonicity: 3.01, modulationIndex: 7, volume: -10,
        envelope: { attack: 0.004, decay: 2.4, sustain: 0, release: 2.4 },
        modulationEnvelope: { attack: 0.004, decay: 0.9, sustain: 0, release: 0.8 },
      }, out);
    case 'glass':
      return poly(Tone.Synth, { oscillator: { type: 'sine' }, volume: -8, envelope: { attack: 0.02, decay: 1.6, sustain: 0, release: 2 } }, out);
    case 'pluck': {
      const voices = [0, 1, 2, 3].map(() => new Tone.PluckSynth({ attackNoise: 1.2, dampening: 3800, resonance: 0.95 }).connect(out));
      let i = 0;
      return {
        play(m, vel, dur, time) { const v = voices[i++ % voices.length]; v.volume.value = -14 + vel * 14; v.triggerAttack(toNote(m), time); },
        releaseAll() {},
        dispose() { voices.forEach((v) => v.dispose()); },
      };
    }
    case 'drums': {
      const kick = new Tone.MembraneSynth({ volume: -4 }).connect(out);
      const hat = new Tone.NoiseSynth({ volume: -18, envelope: { attack: 0.001, decay: 0.06, sustain: 0 } }).connect(new Tone.Filter(7000, 'highpass').connect(out));
      const snare = new Tone.NoiseSynth({ volume: -12, envelope: { attack: 0.001, decay: 0.18, sustain: 0 } }).connect(new Tone.Filter(1800, 'bandpass').connect(out));
      return {
        // Strong hits are kicks, middle ones snares, light ones hats.
        play(m, vel, dur, time) {
          if (vel > 0.7) kick.triggerAttackRelease(toNote(Math.min(m, 45)), 0.3, time, vel);
          else if (vel > 0.4) snare.triggerAttackRelease(0.15, time, vel);
          else hat.triggerAttackRelease(0.05, time, vel + 0.3);
        },
        releaseAll() {},
        dispose() { kick.dispose(); hat.dispose(); snare.dispose(); },
      };
    }
    case 'pad':
      return held(Tone.Synth, { oscillator: { type: 'fattriangle', count: 3, spread: 24 }, volume: -12, envelope: { attack: 2.5, decay: 1, sustain: 0.9, release: 4 } }, out);
    case 'drone':
      return held(Tone.Synth, { oscillator: { type: 'sine' }, volume: -6, envelope: { attack: 3, decay: 1, sustain: 1, release: 5 } }, out);
    case 'organ':
      return held(Tone.Synth, { oscillator: { type: 'custom', partials: [1, 0.5, 0.33, 0.25, 0.12] }, volume: -16, envelope: { attack: 0.4, decay: 0.5, sustain: 0.9, release: 1.5 } }, out);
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
