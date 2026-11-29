// What colors are in the picture right now, how much of each layer's color is
// present, and how much the picture is moving.
import { W, H, masked, hsv } from './analysis.js';

const NB = 40; // 12 hues x 3 lightness levels + 4 grays
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

export function binOf(r, g, b) {
  const c = hsv(r, g, b);
  if (c.v < 0.1) return -1; // near-black never ranks
  if (c.s >= 0.25) return (Math.round(c.h / 30) % 12) * 3 + Math.min(2, Math.floor(((c.v - 0.1) / 0.9) * 3));
  return 36 + Math.min(3, Math.floor(((c.v - 0.1) / 0.9) * 4));
}

export class Palette {
  constructor() {
    this.share = new Float32Array(NB);
    this.rgb = Array.from({ length: NB }, () => [0, 0, 0]);
    this.prevL = null;
    this.motion = 0;
    this.motionAvg = 0;
  }

  // colorLayers: [{ id, rgb, tol }]
  read(data, colorLayers, dt) {
    const px = data.data;
    const cnt = new Float32Array(NB);
    const sums = Array.from({ length: NB }, () => [0, 0, 0]);
    const L = new Float32Array(W * H);
    const lay = colorLayers.map((c) => ({ ...c, n: 0, sx: 0, sy: 0, r: 0, g: 0, b: 0, t2: (c.tol * 255) ** 2 * 3 }));
    let n = 0, diff = 0;

    for (let y = 0; y < H; y += 2) {
      for (let x = 0; x < W; x += 2) {
        const i = y * W + x;
        if (masked[i]) continue;
        const o = i * 4;
        const r = px[o], g = px[o + 1], b = px[o + 2];
        n++;
        const l = (r + g + b) / 765;
        L[i] = l;
        if (this.prevL) diff += Math.abs(l - this.prevL[i]);
        const k = binOf(r, g, b);
        if (k >= 0) {
          const w = 0.4 + l; // brighter pixels count a little more
          cnt[k] += w; sums[k][0] += r * w; sums[k][1] += g * w; sums[k][2] += b * w;
        }
        for (const c of lay) {
          const d = (r - c.rgb[0]) ** 2 + (g - c.rgb[1]) ** 2 + (b - c.rgb[2]) ** 2;
          if (d <= c.t2) { c.n++; c.sx += x; c.sy += y; c.r += r; c.g += g; c.b += b; }
        }
      }
    }
    this.prevL = L;

    const a = 1 - Math.exp(-dt / 0.8);
    const total = cnt.reduce((s, v) => s + v, 0) || 1;
    for (let k = 0; k < NB; k++) {
      this.share[k] += (cnt[k] / total - this.share[k]) * a;
      if (cnt[k] > 0) for (let c = 0; c < 3; c++) this.rgb[k][c] += (sums[k][c] / cnt[k] - this.rgb[k][c]) * Math.max(a, 0.3);
    }

    const m = clamp((diff / Math.max(n, 1)) * 14);
    const onset = m > 0.3 && m > this.motionAvg * 2.5 + 0.12;
    this.motion += (m - this.motion) * 0.5;
    this.motionAvg += (m - this.motionAvg) * 0.05;

    const presence = new Map();
    for (const c of lay) {
      const frac = c.n / Math.max(n, 1);
      const rgb = c.n ? [c.r / c.n, c.g / c.n, c.b / c.n] : c.rgb;
      presence.set(c.id, {
        frac,
        level: clamp(Math.sqrt(frac / 0.25)),
        x: c.n ? c.sx / c.n / W : 0.5,
        y: c.n ? c.sy / c.n / H : 0.5,
        rgb,
        hsv: (() => { const h = hsv(...rgb); return { h: h.h, s: h.s, l: h.v }; })(),
      });
    }
    return { presence, motion: this.motion, onset };
  }

  top(count = 8) {
    return [...this.share.keys()]
      .sort((x, y) => this.share[y] - this.share[x])
      .slice(0, count)
      .filter((k) => this.share[k] > 0.004)
      .map((k) => ({ k, share: this.share[k], rgb: this.rgb[k].map(Math.round) }));
  }
}
