// Finds moving vehicles in live video with background subtraction, then
// follows them from frame to frame so each one can play a single note.
import { W, H, masked, luma, hsv } from './analysis.js';
import { ROAD } from './zones.js';

const CELL = 2;                 // work on 2x2 pixel cells (160x90 grid)
const GW = W / CELL;
const GH = H / CELL;
const DIFF = 24;                // how different from the background counts as "moving"
const MIN_CELLS = 6;            // ignore specks (snowflakes, compression noise)
const MAX_MATCH = 26;           // px a vehicle may travel between looks
const CONFIRM_AGE = 4;          // frames a blob must persist to count as a vehicle
const MIN_TRAVEL = 10;          // px it must actually travel (swaying trees and signs don't)

export class Tracker {
  constructor() { this.reset(); }

  reset() {
    this.bg = null;
    this.tracks = [];
    this.nextId = 1;
    this.recent = []; // timestamps of confirmed vehicles
  }

  // Vehicles confirmed in the last minute.
  perMinute(now) {
    this.recent = this.recent.filter((t) => now - t < 60_000);
    return this.recent.length;
  }

  meanSpeed() {
    const live = this.tracks.filter((t) => t.confirmed && t.missed === 0);
    if (!live.length) return 0;
    return live.reduce((s, t) => s + t.speed, 0) / live.length;
  }

  update(data, dt, now) {
    const px = data.data;
    const g = new Float32Array(GW * GH);
    for (let cy = 0; cy < GH; cy++) {
      for (let cx = 0; cx < GW; cx++) {
        let sum = 0;
        for (let dy = 0; dy < CELL; dy++) {
          for (let dx = 0; dx < CELL; dx++) {
            const o = ((cy * CELL + dy) * W + cx * CELL + dx) * 4;
            sum += luma(px[o], px[o + 1], px[o + 2]);
          }
        }
        g[cy * GW + cx] = sum / (CELL * CELL);
      }
    }

    if (!this.bg) { this.bg = g; return []; }

    // Foreground: cells that differ from the slowly learned background.
    const fg = new Uint8Array(GW * GH);
    let fgCount = 0;
    for (let i = 0; i < g.length; i++) {
      const cx = i % GW, cy = (i / GW) | 0;
      const p = cy * CELL * W + cx * CELL;
      // Only the Road zone has vehicles (trees and snowbanks don't drive).
      if (masked[p] || (this.zoneMap && this.zoneMap[p] !== ROAD)) continue;
      const moving = Math.abs(g[i] - this.bg[i]) > DIFF;
      if (moving) { fg[i] = 1; fgCount++; }
      this.bg[i] += (g[i] - this.bg[i]) * (moving ? 0.004 : 0.05);
    }

    // The whole picture changed (camera moved, exposure jumped): start over.
    if (fgCount > g.length * 0.3) { this.bg = g; this.tracks = []; return []; }

    const blobs = this.blobs(fg, px);
    return this.match(blobs, dt, now);
  }

  blobs(fg, px) {
    const seen = new Uint8Array(fg.length);
    const out = [];
    const stack = [];
    for (let i = 0; i < fg.length; i++) {
      if (!fg[i] || seen[i]) continue;
      let n = 0, sx = 0, sy = 0, r = 0, gg = 0, b = 0;
      let x0 = GW, y0 = GH, x1 = 0, y1 = 0;
      stack.push(i); seen[i] = 1;
      while (stack.length) {
        const j = stack.pop();
        const cx = j % GW, cy = (j / GW) | 0;
        n++; sx += cx; sy += cy;
        if (cx < x0) x0 = cx; if (cx > x1) x1 = cx;
        if (cy < y0) y0 = cy; if (cy > y1) y1 = cy;
        const o = ((cy * CELL) * W + cx * CELL) * 4;
        r += px[o]; gg += px[o + 1]; b += px[o + 2];
        for (const k of [j - 1, j + 1, j - GW, j + GW]) {
          if (k < 0 || k >= fg.length || seen[k] || !fg[k]) continue;
          if (Math.abs((k % GW) - cx) > 1) continue; // don't wrap rows
          seen[k] = 1; stack.push(k);
        }
      }
      if (n < MIN_CELLS) continue;
      out.push({
        x: (sx / n) * CELL, y: (sy / n) * CELL,
        w: (x1 - x0 + 1) * CELL, h: (y1 - y0 + 1) * CELL,
        area: n * CELL * CELL,
        r: r / n, g: gg / n, b: b / n,
      });
    }
    return out;
  }

  match(blobs, dt, now) {
    const events = [];
    const used = new Set();
    // Oldest tracks pick first.
    for (const t of this.tracks.sort((a, b) => b.age - a.age)) {
      let best = -1, bestD = MAX_MATCH;
      blobs.forEach((bl, i) => {
        if (used.has(i)) return;
        const d = Math.hypot(bl.x - (t.x + t.vx * dt), bl.y - (t.y + t.vy * dt));
        if (d < bestD) { bestD = d; best = i; }
      });
      if (best < 0) { t.missed++; continue; }
      used.add(best);
      const bl = blobs[best];
      const k = 0.4;
      t.path += Math.hypot(bl.x - t.x, bl.y - t.y);
      t.vx += ((bl.x - t.x) / dt - t.vx) * k;
      t.vy += ((bl.y - t.y) / dt - t.vy) * k;
      Object.assign(t, { x: bl.x, y: bl.y, w: bl.w, h: bl.h, missed: 0 });
      t.area = t.area * 0.7 + bl.area * 0.3;
      t.r = t.r * 0.7 + bl.r * 0.3; t.g = t.g * 0.7 + bl.g * 0.3; t.b = t.b * 0.7 + bl.b * 0.3;
      t.age++;
      t.speed = Math.hypot(t.vx, t.vy);
      const travel = Math.hypot(t.x - t.x0, t.y - t.y0);
      if (!t.confirmed && t.age >= CONFIRM_AGE && travel > MIN_TRAVEL && travel > t.path * 0.7 && t.speed > 4) {
        t.confirmed = true;
        this.recent.push(now);
        events.push({ ...t, ...hsv(t.r, t.g, t.b), l: luma(t.r, t.g, t.b) / 255 });
      }
    }
    blobs.forEach((bl, i) => {
      if (used.has(i)) return;
      this.tracks.push({ id: this.nextId++, ...bl, x0: bl.x, y0: bl.y, path: 0, vx: 0, vy: 0, speed: 0, age: 1, missed: 0, confirmed: false });
    });
    this.tracks = this.tracks.filter((t) => t.missed <= 4);
    return events;
  }
}
