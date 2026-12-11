// Zones: regions of the picture that each own an instrument. Visitors can
// repaint them to fit each camera (where the sky is, where the median runs).
import { W, H, masked, hsv, luma } from './analysis.js';

export const ZONES = [
  { id: 1, name: 'Sky', rgb: [110, 170, 255], voice: 'sets the chord · high glass' },
  { id: 2, name: 'Ridge', rgb: [90, 200, 130], voice: 'low voice' },
  { id: 3, name: 'Median', rgb: [255, 196, 80], voice: 'plucked string' },
  { id: 4, name: 'Road', rgb: [240, 100, 140], voice: 'bells · every vehicle' },
];
export const ROAD = 4;
export const SKY = 1;

export class ZoneMap {
  constructor() {
    this.map = new Uint8Array(W * H);
    this.camId = null;
    this.version = 0;
    this.custom = false; // true once zones were painted for this camera (not the rough default)
  }

  defaults() {
    // A rough first guess: sky on top, ridge at the horizon, road below.
    // The median depends on the camera, so it starts empty and is drawn by hand.
    for (let y = 0; y < H; y++) {
      const id = y < H * 0.3 ? 1 : y < H * 0.42 ? 2 : ROAD;
      this.map.fill(id, y * W, (y + 1) * W);
    }
    this.custom = false;
    this.version++;
  }

  load(camId) {
    this.camId = camId;
    try {
      const saved = localStorage.getItem(`zones:${camId}`);
      if (saved && decode(saved, this.map)) { this.custom = true; this.version++; return; }
    } catch { /* storage unavailable: use defaults */ }
    this.defaults();
  }

  save() {
    try { localStorage.setItem(`zones:${this.camId}`, encode(this.map)); } catch { /* fine */ }
  }

  reset() {
    try { localStorage.removeItem(`zones:${this.camId}`); } catch { /* fine */ }
    this.defaults();
  }

  at(x, y) {
    const xi = Math.round(x), yi = Math.round(y);
    if (xi < 0 || yi < 0 || xi >= W || yi >= H) return 0;
    return this.map[yi * W + xi];
  }

  line(a, b, r, id) {
    this.custom = true;
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (r / 2)));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      this.stamp(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, r, id);
    }
    this.version++;
  }

  stamp(cx, cy, r, id) {
    const r2 = r * r;
    for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(H - 1, Math.ceil(cy + r)); y++) {
      for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(W - 1, Math.ceil(cx + r)); x++) {
        if ((x - cx) ** 2 + (y - cy) ** 2 <= r2) this.map[y * W + x] = id;
      }
    }
  }
}

// Run-length encoding keeps a saved zone map to a few hundred bytes.
function encode(map) {
  const out = [];
  let cur = map[0], n = 0;
  for (let i = 0; i < map.length; i++) {
    if (map[i] === cur) n++;
    else { out.push(`${cur}.${n}`); cur = map[i]; n = 1; }
  }
  out.push(`${cur}.${n}`);
  return out.join(',');
}
function decode(str, map) {
  let i = 0;
  for (const run of str.split(',')) {
    const [id, n] = run.split('.').map(Number);
    if (!(n > 0) || i + n > map.length) return false;
    map.fill(id, i, i + n);
    i += n;
  }
  return i === map.length;
}

// What each zone currently looks like. Paint counts, so a stroke changes it at once.
export function zoneStats(data, zm) {
  const px = data.data;
  const acc = ZONES.map(() => ({ n: 0, l: 0, colorful: 0, cx: 0, cy: 0, sx: 0, sy: 0, r: 0, g: 0, b: 0 }));
  for (let i = 0; i < zm.map.length; i++) {
    const id = zm.map[i];
    if (!id || masked[i]) continue;
    const a = acc[id - 1];
    const o = i * 4;
    const r = px[o], g = px[o + 1], b = px[o + 2];
    a.n++;
    a.l += luma(r, g, b);
    a.sx += i % W; a.sy += (i / W) | 0;
    const c = hsv(r, g, b);
    if (c.s > 0.2 && c.v > 0.15) {
      a.colorful++;
      const rad = (c.h * Math.PI) / 180;
      a.cx += Math.cos(rad) * c.s; a.cy += Math.sin(rad) * c.s;
      a.r += r; a.g += g; a.b += b;
    }
  }
  return acc.map((a, k) => {
    if (!a.n) return { id: k + 1, n: 0 };
    let h = (Math.atan2(a.cy, a.cx) * 180) / Math.PI;
    if (h < 0) h += 360;
    const c = a.colorful || 1;
    return {
      id: k + 1,
      n: a.n,
      l: a.l / a.n / 255,
      colorful: a.colorful / a.n,
      h,
      rgb: a.colorful ? [a.r / c, a.g / c, a.b / c] : null,
      x: a.sx / a.n,
      y: a.sy / a.n,
    };
  });
}

// One tinted canvas per zone, for highlighting it when it plays or while editing.
export function zoneLayers(zm) {
  return ZONES.map((z) => {
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(W, H);
    for (let i = 0; i < zm.map.length; i++) {
      if (zm.map[i] !== z.id) continue;
      const o = i * 4;
      img.data[o] = z.rgb[0]; img.data[o + 1] = z.rgb[1]; img.data[o + 2] = z.rgb[2]; img.data[o + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    return c;
  });
}
