// Saving and sharing what you built.
//   A sound = one layer's instrument and settings, without what it listens to.
//   A mix   = every layer (what each listens to and how it sounds) + key, scale, tempo, camera.
// Mixes travel as a link (?mix=…, compressed into the address) or as a .json file.
// Anything loaded from a link or a file is untrusted, so it is rebuilt field by field.
import { INSTRUMENTS, WAVES } from './instruments.js';
import { SIGNALS, APPLY } from './signals.js';
import { SCALES, FX, SOURCES, STEP_COUNTS, newLayer } from './mixer.js';
import { W, H } from './analysis.js';

export const FORMAT = 'highway-score/mix';
export const VERSION = 1;
const MAX_LAYERS = 24;
const SOUNDS_KEY = 'hs:sounds';
const MIXES_KEY = 'hs:mixes';

const num = (v, lo, hi, d) => (Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : d);
const int = (v, lo, hi, d) => Math.round(num(v, lo, hi, d));
const str = (v, max = 40, d = '') => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, '').trim().slice(0, max) : d) || d;
const oneOf = (v, list, d) => (list.includes(v) ? v : d);
const INST_IDS = INSTRUMENTS.map((i) => i.id);
const WAVE_IDS = WAVES.map((w) => w.id);

function cleanSource(s) {
  if (!s || typeof s !== 'object' || !(s.type in SOURCES)) return null;
  const t = s.type;
  if (t === 'color') {
    if (!Array.isArray(s.rgb) || s.rgb.length !== 3) return null;
    const hsv = s.hsv || {};
    return { type: t, rgb: s.rgb.map((c) => int(c, 0, 255, 0)), tol: num(s.tol, 0.04, 0.4, 0.14), hsv: { h: num(hsv.h, 0, 360, 0), s: num(hsv.s, 0, 1, 0), l: num(hsv.l, 0, 1, 0.5) } };
  }
  if (t === 'zone') return { type: t, zone: int(s.zone, 1, 4, 1) };
  if (t === 'wire') return { type: t, x0: num(s.x0, 0, W, 0), y0: num(s.y0, 0, H, 0), x1: num(s.x1, 0, W, W), y1: num(s.y1, 0, H, H), degree: int(s.degree, 0, 15, 0) };
  if (t === 'motion') {
    const b = s.box && typeof s.box === 'object' ? { x0: num(s.box.x0, 0, W, 0), y0: num(s.box.y0, 0, H, 0), x1: num(s.box.x1, 0, W, W), y1: num(s.box.y1, 0, H, H) } : null;
    return { type: t, mode: oneOf(s.mode, ['hits', 'beat'], 'beat'), sens: num(s.sens, 0, 1, 0.5), ...(b && b.x1 > b.x0 && b.y1 > b.y0 ? { box: b } : {}) };
  }
  if (t === 'signal') return { type: t, signal: oneOf(s.signal, Object.keys(SIGNALS), 'scan'), apply: oneOf(s.apply, Object.keys(APPLY), 'shape'), y: num(s.y, 0.02, 0.98, 0.6) };
  return { type: t };
}

// The sound settings of a layer, shared by sounds and mixes.
function cleanSound(raw, into) {
  const allowNone = into.source?.type === 'score' || into.source?.type === 'signal';
  into.inst = raw.inst === 'none' && allowNone ? 'none' : oneOf(raw.inst, INST_IDS, into.inst);
  into.wave = raw.wave == null ? undefined : oneOf(raw.wave, WAVE_IDS, undefined);
  into.vol = num(raw.vol, 0, 1, into.vol);
  into.chance = num(raw.chance, 0, 1, into.chance);
  into.octave = int(raw.octave, -2, 2, into.octave);
  into.every = oneOf(+raw.every, [1, 2, 4, 8], into.every);
  into.rhythm = oneOf(raw.rhythm, ['beat', 'pattern'], 'beat');
  into.steps = oneOf(+raw.steps, STEP_COUNTS, 8);
  into.pattern = Array.isArray(raw.pattern) ? raw.pattern.slice(0, 16).map((v) => (v ? 1 : 0)) : null;
  if (into.pattern && into.pattern.length !== into.steps) into.pattern = Array.from({ length: into.steps }, (_, i) => into.pattern[i] || 0);
  into.lock = raw.lock === true;
  if (raw.scanY != null) into.scanY = num(raw.scanY, 0.02, 0.98, 0.6);
  const fx = raw.fx && typeof raw.fx === 'object' ? raw.fx : {};
  for (const f of FX) {
    const r = fx[f.id] && typeof fx[f.id] === 'object' ? fx[f.id] : null;
    into.fx[f.id] = { on: r ? r.on === true : into.fx[f.id].on, amt: num(r?.amt, 0, 1, into.fx[f.id].amt) };
  }
  return into;
}

export function cleanLayer(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const source = cleanSource(raw.source);
  if (!source) return null;
  const l = newLayer(source); // fresh id and defaults
  if (raw.name) l.name = str(raw.name, 40, l.name);
  l.on = raw.on !== false;
  return cleanSound(raw, l);
}

export function cleanLayers(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const raw of list.slice(0, MAX_LAYERS)) {
    const l = cleanLayer(raw);
    if (!l || (l.source.type === 'score' && out.some((x) => x.source.type === 'score'))) continue;
    out.push(l);
  }
  return out;
}

export function cleanMix(raw) {
  if (!raw || typeof raw !== 'object' || (raw.format && raw.format !== FORMAT)) return null;
  const layers = cleanLayers(raw.layers);
  if (!layers.length) return null;
  const g = raw.globals || {};
  return {
    format: FORMAT, version: VERSION,
    name: str(raw.name, 60, 'Shared mix'),
    globals: { root: int(g.root, 0, 11, 2), scale: oneOf(g.scale, Object.keys(SCALES), 'Major pentatonic'), bpm: int(g.bpm, 40, 160, 76) },
    camera: typeof raw.camera === 'string' && /^[\w-]{1,40}$/.test(raw.camera) ? raw.camera : null,
    layers,
  };
}

/* ---------- sounds ---------- */

const SOUND_FIELDS = ['inst', 'wave', 'vol', 'chance', 'octave', 'every', 'rhythm', 'steps', 'pattern', 'lock', 'fx'];
export function soundOf(layer, name) {
  const s = { name: str(name, 40, layer.name) };
  for (const k of SOUND_FIELDS) if (layer[k] !== undefined) s[k] = structuredClone(layer[k]);
  return s;
}
export function applySound(layer, sound) {
  cleanSound(sound, layer);
}

/* ---------- this browser's shelf ---------- */

const read = (k) => { try { const v = JSON.parse(localStorage.getItem(k)); return Array.isArray(v) ? v : []; } catch { return []; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };

export const sounds = {
  list: () => read(SOUNDS_KEY),
  save(sound) { const all = read(SOUNDS_KEY).filter((s) => s.name !== sound.name); all.unshift(sound); return write(SOUNDS_KEY, all.slice(0, 60)); },
  remove(name) { write(SOUNDS_KEY, read(SOUNDS_KEY).filter((s) => s.name !== name)); },
};
export const mixes = {
  list: () => read(MIXES_KEY),
  save(mix) { const all = read(MIXES_KEY).filter((m) => m.name !== mix.name); all.unshift(mix); return write(MIXES_KEY, all.slice(0, 40)); },
  remove(name) { write(MIXES_KEY, read(MIXES_KEY).filter((m) => m.name !== name)); },
};

// The current state as a mix. Ids are runtime-only, so they are left out.
export function mixOf({ name, layers, root, scale, bpm, camera }) {
  return {
    format: FORMAT, version: VERSION, name: str(name, 60, 'My mix'),
    globals: { root, scale, bpm },
    camera: camera && camera !== 'upload' ? camera : null,
    layers: layers.map(({ id, ...rest }) => structuredClone(rest)),
  };
}

/* ---------- links and files ---------- */

const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const canZip = typeof CompressionStream === 'function';

async function pipe(bytes, stream) {
  const out = await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer();
  return new Uint8Array(out);
}

// "z…" is deflated JSON, "j…" plain JSON for browsers without CompressionStream.
export async function encodeMix(mix) {
  const json = new TextEncoder().encode(JSON.stringify(mix));
  if (canZip) return `z${b64url(await pipe(json, new CompressionStream('deflate-raw')))}`;
  return `j${b64url(json)}`;
}

export async function decodeMix(code) {
  if (typeof code !== 'string' || code.length > 20000) return null;
  try {
    let bytes = unb64url(code.slice(1));
    if (code[0] === 'z') {
      if (!canZip) return null;
      bytes = await pipe(bytes, new DecompressionStream('deflate-raw'));
    } else if (code[0] !== 'j') return null;
    if (bytes.length > 200000) return null;
    return cleanMix(JSON.parse(new TextDecoder().decode(bytes)));
  } catch { return null; }
}

// base: where the link opens. The page's own address by default; the keep passes the public page's.
export async function shareLink(mix, base = location.href) {
  const url = new URL(base);
  url.hash = mix.camera ? mix.camera : '';
  url.search = '';
  url.searchParams.set('mix', await encodeMix(mix));
  return url.toString();
}

export function downloadMix(mix) {
  const blob = new Blob([JSON.stringify(mix, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${mix.name.replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '') || 'mix'}.highway-score.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export async function readMixFile(file) {
  if (!file || file.size > 500000) return null;
  try { return cleanMix(JSON.parse(await file.text())); } catch { return null; }
}

/* ---------- a few to start from ---------- */

const L = (source, extra) => ({ source, ...extra });
const fx = (on = []) => Object.fromEntries(FX.map((f) => [f.id, { on: on.includes(f.id), amt: f.id === 'filter' ? 0.5 : 0.35 }]));
export const EXAMPLES = [
  {
    format: FORMAT, version: VERSION, name: 'Highway drum machine',
    globals: { root: 9, scale: 'Minor pentatonic', bpm: 96 }, camera: null,
    layers: [
      L({ type: 'motion' }, { name: 'Kick', inst: 'kick', vol: 0.8, rhythm: 'pattern', steps: 16, pattern: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 0], fx: fx() }),
      L({ type: 'motion' }, { name: 'Snare', inst: 'snare', vol: 0.55, rhythm: 'pattern', steps: 8, pattern: [0, 0, 0, 0, 1, 0, 0, 0], fx: fx(['reverb']) }),
      L({ type: 'motion' }, { name: 'Hats', inst: 'hat', vol: 0.45, chance: 0.8, rhythm: 'pattern', steps: 6, pattern: [1, 0, 1, 1, 0, 1], fx: fx() }),
      L({ type: 'vehicles' }, { name: 'Vehicles', inst: 'bass', vol: 0.6, lock: true, fx: fx(['echo']) }),
      L({ type: 'light' }, { name: 'Light', inst: 'pad', vol: 0.35, fx: fx(['reverb']) }),
    ],
  },
  {
    format: FORMAT, version: VERSION, name: 'Airport ambient',
    globals: { root: 2, scale: 'Lydian', bpm: 60 }, camera: null,
    layers: [
      L({ type: 'signal', signal: 'vector', apply: 'chord', y: 0.6 }, { name: 'Vectorscope', inst: 'pad', vol: 0.5, fx: fx(['reverb']) }),
      L({ type: 'light' }, { name: 'Light', inst: 'drone', vol: 0.45, fx: fx(['reverb']) }),
      L({ type: 'vehicles' }, { name: 'Vehicles', inst: 'piano', vol: 0.6, chance: 0.5, fx: fx(['echo', 'reverb']) }),
      L({ type: 'signal', signal: 'levels', apply: 'eq', y: 0.6 }, { name: 'Waveform monitor', inst: 'none', vol: 0.4, fx: fx() }),
    ],
  },
  {
    format: FORMAT, version: VERSION, name: 'Polyrhythm glass',
    globals: { root: 4, scale: 'Whole tone', bpm: 84 }, camera: null,
    layers: [
      L({ type: 'signal', signal: 'detail', apply: 'chord', y: 0.6 }, { name: 'Spectrum waterfall', inst: 'glass', vol: 0.5, rhythm: 'pattern', steps: 5, pattern: [1, 0, 1, 0, 0], fx: fx(['echo', 'reverb']) }),
      L({ type: 'motion' }, { name: 'Metal', inst: 'metal', vol: 0.5, rhythm: 'pattern', steps: 7, pattern: [1, 0, 0, 1, 0, 1, 0], fx: fx(['reverb']) }),
      L({ type: 'motion' }, { name: 'Rim', inst: 'rim', vol: 0.5, rhythm: 'pattern', steps: 4, pattern: [0, 0, 1, 0], fx: fx() }),
      L({ type: 'light' }, { name: 'Light', inst: 'strings', vol: 0.35, fx: fx(['reverb', 'filter']) }),
    ],
  },
];
