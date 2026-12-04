// The picture read as signals, the way a TV engineer would see it:
//   scan  – one horizontal line of brightness, left to right (an oscilloscope trace)
//   levels – how much of the picture sits at each brightness, dark to light (a waveform monitor)
//   detail – how much fine vs coarse detail there is across the picture (a spectrum)
// Each comes out as 64 values between 0 and 1, plus 8 bands for EQ and
// 16 harmonics for using it as an instrument's wave shape.
import { W, H, masked } from './analysis.js';

const N = 64;
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

// Harmonic strengths of one cycle of a waveform: lets any trace become a sound.
// A spectrum (coarse → fine) as 16 harmonics: the 64 values in groups of 4, loudest = 1.
// The fundamental is kept at least half strength so the note stays audible.
export function harmonicsOf(spec, count = 16) {
  const per = spec.length / count;
  const p = Array.from({ length: count }, (_, k) => {
    let s = 0;
    for (let i = Math.floor(k * per); i < Math.floor((k + 1) * per); i++) s += spec[i];
    return s / per;
  });
  const top = Math.max(...p, 1e-6);
  const out = p.map((v) => v / top);
  out[0] = Math.max(out[0], 0.5);
  return out;
}

export function partialsOf(wave, count = 16) {
  const mean = wave.reduce((s, v) => s + v, 0) / wave.length;
  const out = [];
  for (let k = 1; k <= count; k++) {
    let re = 0, im = 0;
    for (let i = 0; i < wave.length; i++) {
      const a = (2 * Math.PI * k * i) / wave.length;
      re += (wave[i] - mean) * Math.cos(a);
      im -= (wave[i] - mean) * Math.sin(a);
    }
    out.push(Math.hypot(re, im));
  }
  const max = Math.max(...out, 1e-6);
  const p = out.map((v) => +(v / max).toFixed(3));
  return p[0] > 0.02 ? p : [1, ...p.slice(1)];
}

function bands(arr, n = 8) {
  const out = [];
  const step = arr.length / n;
  for (let b = 0; b < n; b++) {
    let s = 0;
    for (let i = Math.floor(b * step); i < Math.floor((b + 1) * step); i++) s += arr[i];
    out.push(s / step);
  }
  const max = Math.max(...out, 1e-6);
  return out.map((v) => v / max);
}

const lum = (px, o) => (0.2126 * px[o] + 0.7152 * px[o + 1] + 0.0722 * px[o + 2]) / 255;

export function readSignals(data, scanYs = []) {
  const px = data.data;

  // Scan lines: brightness along a row (averaged over 3 rows), 64 points.
  const scan = new Map();
  for (const yf of scanYs) {
    const key = Math.round(yf * 100) / 100;
    if (scan.has(key)) continue;
    const yc = Math.round(clamp(key) * (H - 3)) + 1;
    const arr = new Array(N).fill(0);
    for (let i = 0; i < N; i++) {
      const x = Math.floor((i / N) * W);
      let s = 0;
      for (let dy = -1; dy <= 1; dy++) s += lum(px, ((yc + dy) * W + x) * 4);
      arr[i] = s / 3;
    }
    scan.set(key, { wave: arr, bands: bands(arr), partials: partialsOf(arr) });
  }

  // Levels: a brightness histogram, dark (left) to light (right).
  const hist = new Array(N).fill(0);
  let n = 0, lsum = 0;
  for (let i = 0; i < W * H; i += 3) {
    if (masked[i]) continue;
    const L = lum(px, i * 4);
    hist[Math.min(N - 1, Math.floor(L * N))]++;
    lsum += L;
    n++;
  }
  const hmax = Math.max(...hist, 1);
  const levels = hist.map((v) => Math.sqrt(v / hmax));

  // Detail: average spectrum of rows (coarse shapes on the left, fine detail on the right).
  const spec = new Array(N).fill(0);
  const rows = 12;
  const row = new Float32Array(128);
  for (let r = 0; r < rows; r++) {
    const y = Math.floor(((r + 0.5) / rows) * H);
    for (let i = 0; i < 128; i++) row[i] = lum(px, (y * W + Math.floor((i / 128) * W)) * 4);
    const mean = row.reduce((s, v) => s + v, 0) / 128;
    for (let k = 1; k <= N; k++) {
      let re = 0, im = 0;
      for (let i = 0; i < 128; i += 2) {
        const a = (2 * Math.PI * k * i) / 128;
        re += (row[i] - mean) * Math.cos(a);
        im -= (row[i] - mean) * Math.sin(a);
      }
      spec[k - 1] += Math.hypot(re, im) * k ** 0.25; // a slight tilt so fine detail still shows
    }
  }
  const smax = Math.max(...spec, 1e-6);
  const detail = spec.map((v) => v / smax);

  // Color wheel (vectorscope): how much of each hue there is, weighted by saturation.
  const wheel = new Array(12).fill(0);
  let sat = 0, cnt = 0;
  for (let i = 0; i < W * H; i += 3) {
    if (masked[i]) continue;
    const o = i * 4;
    const r = px[o] / 255, g = px[o + 1] / 255, b = px[o + 2] / 255;
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    const u = 0.492 * (b - y), v = 0.877 * (r - y);
    const m = Math.hypot(u, v);
    cnt++; sat += m;
    if (m < 0.02) continue;
    // Angle measured the way hue is (red at 0°), so bins line up with the color names.
    let deg = (Math.atan2(v, u) * 180) / Math.PI;            // vectorscope angle (red ≈ 103°)
    deg = (deg - 103 + 720) % 360;                            // rotate so red sits at 0 (yellow ≈ 64, blue ≈ 244)
    wheel[Math.round(deg / 30) % 12] += m;
  }
  const wmax = Math.max(...wheel, 1e-6);
  const vector = { wave: wheel.map((w) => w / wmax), strength: clamp((sat / Math.max(cnt, 1)) * 8) };
  vector.bands = bands(vector.wave);
  vector.partials = partialsOf(vector.wave);

  return {
    scan,
    vector,
    // Levels' "level" is the picture's average brightness, which is what Volume should follow.
    levels: { wave: levels, bands: bands(levels), partials: partialsOf(levels), level: n ? lsum / n : 0 },
    // Detail is already a spectrum, so it is used as the harmonics directly, not analyzed again.
    detail: { wave: detail, bands: bands(detail), partials: harmonicsOf(detail) },
  };
}

// One name per signal, everywhere: the monitor rack, the Reads menu, layer names, the wiki.
// Ordered as the monitors sit under the picture.
export const SIGNALS = {
  scan: {
    label: 'Oscilloscope', sub: 'one scan line as a video signal',
    hint: 'One line of the picture as a video signal. The layer hears the brightness along the bright part of the line (after the sync pulse and color burst).',
  },
  levels: {
    label: 'Waveform monitor', sub: 'brightness across the frame',
    hint: 'How bright every part of the picture is. The layer hears how much of the picture sits at each brightness: the monitor squashed sideways, shown on its right edge.',
  },
  vector: {
    label: 'Vectorscope', sub: 'color as angle and strength',
    hint: 'Which colors are in the picture and how strong: angle is hue, distance from the middle is saturation. The layer hears how much there is of each hue.',
  },
  detail: {
    label: 'Spectrum waterfall', sub: 'coarse to fine detail, over time',
    hint: 'How much coarse shape and fine texture the picture has, scrolling down over time. The layer hears the newest row, at the top.',
  },
};
export const SIGNAL_LABELS = Object.values(SIGNALS).map((s) => s.label);
// The use each signal is best suited to. Others still work and are listed as experimental.
export const BEST = { scan: ['shape'], levels: ['eq'], detail: ['shape', 'eq'], vector: ['chord'] };

export const APPLY = {
  shape: { label: 'Wave shape', hint: 'The signal becomes the shape of this layer’s sound.' },
  chord: { label: 'Chord', hint: 'The signal’s strongest peaks become notes, held together.' },
  eq: { label: 'EQ (whole mix)', hint: 'The signal’s 8 bands lift or cut bass to treble across every layer.' },
  volume: { label: 'Volume (whole mix)', hint: 'The signal’s overall height turns the whole mix up and down (for Levels: the picture’s average brightness).' },
};
