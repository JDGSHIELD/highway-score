// Finds moving vehicles in live video with background subtraction, then
// follows them from frame to frame so each one can play a single note.
import { W, H, masked, luma, hsv } from './analysis.js';
import { ROAD } from './zones.js';

const CELL = 2;                 // work on 2x2 pixel cells (160x90 grid)
const GW = W / CELL;
const GH = H / CELL;
const DIFF = 24;                // how different from the background counts as "moving"
// Ignore specks (snowflakes, compression noise). Far up the picture vehicles are tiny,
// so the smallest size allowed shrinks toward the top.
const minCells = (cy) => (cy < GH * 0.35 ? 2 : cy < GH * 0.6 ? 3 : 6);
const MAX_MATCH = 26;           // px a vehicle may travel between looks
const CONFIRM_AGE = 4;          // frames a blob must persist to count as a vehicle
// px it must actually travel (swaying trees and signs don't); far away, less.
const minTravel = (y) => (y < H * 0.35 ? 4 : y < H * 0.6 ? 7 : 10);
const TRAIL = 40;               // positions kept for drawing each vehicle's trail
const BANDS = 9;                // distance bands down the picture, for telling trucks from cars

export class Tracker {
  constructor() { this.reset(); }

  reset() {
    this.bg = null;
    this.tracks = [];
    this.nextId = 1;
    this.recent = []; // timestamps of confirmed vehicles
    this.sizes = Array.from({ length: BANDS }, () => []); // recent vehicle sizes at each distance
  }

  // Car or truck: a truck is clearly bigger than the usual vehicle at the same distance
  // (things far up the road look small, so size alone can't tell).
  kindOf(t) {
    // The box it fills, not its moving pixels: a long flat trailer barely differs from the road.
    const size = t.w * t.h;
    const band = this.sizes[Math.min(BANDS - 1, Math.floor((t.y / H) * BANDS))];
    if (band.length >= 5) {
      const med = [...band].sort((a, b) => a - b)[band.length >> 1];
      return size > med * 2.2 ? 'truck' : 'car';
    }
    // Until it has seen a few at this distance: big for its place in the picture.
    return size > 300 + (t.y / H) * 2400 ? 'truck' : 'car';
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
      // Vehicles can be anywhere but the caption. Once zones are painted for this camera,
      // only the Road zone counts (trees and snowbanks don't drive). The rough default zones
      // put the road's far end in the "sky", so they aren't used for this.
      if (masked[p] || (this.zoneMap && this.useZones?.() && this.zoneMap[p] !== ROAD)) continue;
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
      if (n < minCells(sy / n)) continue;
      out.push({
        x: (sx / n) * CELL, y: (sy / n) * CELL,
        w: (x1 - x0 + 1) * CELL, h: (y1 - y0 + 1) * CELL,
        area: n * CELL * CELL,
        r: r / n, g: gg / n, b: b / n,
      });
    }
    return mergeTouching(out);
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
      // The trail follows a smoothed position, so the blob's jitter doesn't zigzag it.
      const last = t.trail[t.trail.length - 1];
      t.trail.push({ x: last.x + (bl.x - last.x) * 0.45, y: last.y + (bl.y - last.y) * 0.45 });
      if (t.trail.length > TRAIL) t.trail.shift();
      // Look again as it comes closer and fills more of the picture.
      if (t.confirmed) t.kind = this.kindOf(t);
      t.area = t.area * 0.7 + bl.area * 0.3;
      t.r = t.r * 0.7 + bl.r * 0.3; t.g = t.g * 0.7 + bl.g * 0.3; t.b = t.b * 0.7 + bl.b * 0.3;
      t.age++;
      t.speed = Math.hypot(t.vx, t.vy);
      const travel = Math.hypot(t.x - t.x0, t.y - t.y0);
      if (!t.confirmed && t.age >= CONFIRM_AGE && travel > minTravel(t.y) && travel > t.path * 0.7 && t.speed > 4) {
        t.confirmed = true;
        t.kind = this.kindOf(t);
        this.recent.push(now);
        const band = this.sizes[Math.min(BANDS - 1, Math.floor((t.y / H) * BANDS))];
        band.push(t.w * t.h);
        if (band.length > 30) band.shift();
        events.push({ ...t, ...hsv(t.r, t.g, t.b), l: luma(t.r, t.g, t.b) / 255 });
      }
    }
    blobs.forEach((bl, i) => {
      if (used.has(i)) return;
      this.tracks.push({ id: this.nextId++, ...bl, trail: [{ x: bl.x, y: bl.y }], kind: null, x0: bl.x, y0: bl.y, path: 0, vx: 0, vy: 0, speed: 0, age: 1, missed: 0, confirmed: false });
    });
    this.tracks = this.tracks.filter((t) => t.missed <= 4);
    return events;
  }
}

// A truck's cab and trailer, or a car split by a shadow, come out as blobs whose boxes
// touch or overlap. Join them so each vehicle gets one box.
function mergeTouching(blobs) {
  const GAP = 4; // px
  const box = (b) => ({ x0: b.x - b.w / 2, y0: b.y - b.h / 2, x1: b.x + b.w / 2, y1: b.y + b.h / 2 });
  let merged = true;
  while (merged) {
    merged = false;
    for (let i = 0; i < blobs.length && !merged; i++) {
      for (let j = i + 1; j < blobs.length; j++) {
        const a = box(blobs[i]), c = box(blobs[j]);
        if (a.x0 - GAP > c.x1 || c.x0 - GAP > a.x1 || a.y0 - GAP > c.y1 || c.y0 - GAP > a.y1) continue;
        const A = blobs[i], C = blobs[j], n = A.area + C.area;
        const x0 = Math.min(a.x0, c.x0), y0 = Math.min(a.y0, c.y0), x1 = Math.max(a.x1, c.x1), y1 = Math.max(a.y1, c.y1);
        blobs[i] = {
          x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0, area: n,
          r: (A.r * A.area + C.r * C.area) / n, g: (A.g * A.area + C.g * C.area) / n, b: (A.b * A.area + C.b * C.area) / n,
        };
        blobs.splice(j, 1);
        merged = true;
        break;
      }
    }
  }
  return blobs;
}
