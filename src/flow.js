// Motion as pixels shifting, not pixels changing. For small blocks of the picture
// it finds where each block moved since the last video frame (block matching), so a
// motion layer knows which way things move and how fast. That turns a drumstick's
// impact (fast, then suddenly stopped or reversed) into a hit, and a truck crossing
// a lane into steady movement rather than edge noise.
import { W, H } from './analysis.js';

// Work on a small gray copy of the picture: 80×45, a quarter of the analysis size.
export const FW = 80, FH = 45;
const SX = W / FW, SY = H / FH;
const B = 6;        // block size
const STRIDE = 4;   // blocks overlap so small boxes still get a few
const R = 5;        // search ±5 px per frame (±20 px at full analysis size)
const MIN_TEXTURE = 6;  // flat blocks (sky, road) can't show which way they moved

const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

// Block centers in the small image, and which of them each box covers.
const BLOCKS = [];
for (let y = 0; y + B <= FH; y += STRIDE) for (let x = 0; x + B <= FW; x += STRIDE) BLOCKS.push({ x, y, cx: (x + B / 2) * SX, cy: (y + B / 2) * SY });

export class Flow {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = FW; this.canvas.height = FH;
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    this.prev = null;
    this.prevT = 0;
    this.state = new Map(); // layer id -> hit detector state
    this.vectors = [];      // last measured block vectors, for drawing
  }

  reset() { this.prev = null; this.state.clear(); this.vectors = []; }

  // source: the picture canvas. boxes: [{ id, x0, y0, x1, y1, sens }] in analysis coordinates.
  // frameId: the video's own frame counter, when there is one. Returns Map id ->
  // { level, vx, vy, hit: null | { strength, angle } }, or null when there is no new frame yet
  // (live video often repeats frames; reading a repeat as "stopped" would fake hits).
  update(source, boxes, now, frameId) {
    if (frameId !== undefined) {
      if (frameId === this.lastFrameId) return null;
      this.lastFrameId = frameId;
    }
    this.ctx.drawImage(source, 0, 0, FW, FH);
    const px = this.ctx.getImageData(0, 0, FW, FH).data;
    const cur = new Float32Array(FW * FH);
    let diff = 0;
    for (let i = 0; i < cur.length; i++) {
      const o = i * 4;
      cur[i] = 0.299 * px[o] + 0.587 * px[o + 1] + 0.114 * px[o + 2];
      if (this.prev) diff += Math.abs(cur[i] - this.prev[i]);
    }
    if (!this.prev) { this.prev = cur; this.prevT = now; return null; }
    // Without a frame counter (stills, paint), a picture identical to the last one is a repeat.
    if (frameId === undefined && diff / cur.length < 0.35) return null;
    const prev = this.prev;
    const dt = Math.min(0.25, Math.max(0.01, (now - this.prevT) / 1000));
    this.prev = cur; this.prevT = now;
    // Motion thresholds are in pixels per 1/30 s, so they mean the same at any frame rate.
    const perFrame = 1 / (dt * 30);

    // Only measure blocks some box needs.
    const want = new Set();
    for (const b of boxes) BLOCKS.forEach((k, i) => { if (inBox(k, b)) want.add(i); });
    const vec = new Map();
    for (const i of want) vec.set(i, match(prev, cur, BLOCKS[i]));
    this.vectors = [...vec.entries()].filter(([, v]) => v && (v.dx || v.dy)).map(([i, v]) => ({ x: BLOCKS[i].cx, y: BLOCKS[i].cy, dx: v.dx * SX, dy: v.dy * SY }));

    const out = new Map();
    for (const b of boxes) {
      let n = 0, moving = 0, sx = 0, sy = 0, mag = 0;
      BLOCKS.forEach((k, i) => {
        if (!inBox(k, b)) return;
        const v = vec.get(i);
        if (!v) return; // too flat to tell
        n++;
        if (!v.dx && !v.dy) return;
        moving++; sx += v.dx; sy += v.dy; mag += Math.hypot(v.dx, v.dy);
      });
      // Velocity of the thing that moves (mean of the moving blocks), in px per 1/30 s.
      const vx = moving ? (sx / moving) * perFrame : 0, vy = moving ? (sy / moving) * perFrame : 0;
      const cover = n ? moving / n : 0;
      // A car in a lane box covers only a few blocks, so coverage counts gently (square root).
      const level = clamp(Math.sqrt(cover) * (mag / Math.max(moving, 1)) * perFrame / 1.2);
      out.set(b.id, { level, vx, vy, cover, hit: this.detect(b, vx, vy, cover, now) });
    }
    for (const id of this.state.keys()) if (!boxes.some((b) => b.id === id)) this.state.delete(id);
    return out;
  }

  // A hit is an impact: fast movement that suddenly stops or reverses, or something
  // starting to move after a quiet spell. A slow turnaround (a stick at the top of its
  // swing) is not a hit.
  detect(b, vx, vy, cover, now) {
    let s = this.state.get(b.id);
    if (!s) { s = { xx: 0, yy: 0, xy: 0, ax: 0, ay: 1, p: [0, 0], cov: [0, 0], quietSince: now, lastHit: -1e9, floor: 0.3 }; this.state.set(b.id, s); }
    const speed = Math.hypot(vx, vy);
    // Main axis of recent movement, so up-down and side-to-side swings both reverse cleanly.
    if (speed > 0.5) { s.xx += (vx * vx - s.xx) * 0.15; s.yy += (vy * vy - s.yy) * 0.15; s.xy += (vx * vy - s.xy) * 0.15; }
    const th = 0.5 * Math.atan2(2 * s.xy, s.xx - s.yy);
    // An axis has no front or back: keep it pointing the same way as last frame, or a steady
    // movement would look like it reversed.
    let ax = Math.cos(th), ay = Math.sin(th);
    if (ax * s.ax + ay * s.ay < 0) { ax = -ax; ay = -ay; }
    s.ax = ax; s.ay = ay;
    const p = vx * ax + vy * ay;
    // Background jitter (compression, snow) sets a floor the hit has to clear.
    s.floor += (speed - s.floor) * (speed < s.floor ? 0.3 : 0.01);
    const fast = Math.max(s.floor * 2.5, 3.2 - 2.4 * (b.sens ?? 0.5)); // sensitivity 0..1

    const [p1, p2] = s.p;
    const peak = Math.max(Math.abs(p1), Math.abs(p2));
    const sign1 = Math.sign(p1 || p2);
    let hit = null;
    if (now - s.lastHit > 110) {
      const reversed = peak > fast && Math.sign(p) === -sign1 && Math.abs(p) > fast * 0.3;
      // Stopped, not left: the moving area didn't shrink away over the last frames.
      const stopped = peak > fast && Math.abs(p) < peak * 0.3 && s.cov[0] >= s.cov[1] * 0.7;
      const arrived = speed > fast && now - s.quietSince > 400 && s.quietSince > 0;
      if (reversed || stopped || arrived) {
        hit = { strength: clamp((arrived ? speed : peak) / (fast * 3)), angle: Math.atan2(sign1 * ay, sign1 * ax) };
        if (arrived) hit.angle = Math.atan2(vy, vx);
        s.lastHit = now;
      }
    }
    if (speed > fast * 0.5) s.quietSince = 0; else if (!s.quietSince) s.quietSince = now;
    s.p = [p, p1];
    s.cov = [cover, s.cov[0]];
    return hit;
  }
}

const inBox = (k, b) => k.cx >= b.x0 && k.cx <= b.x1 && k.cy >= b.y0 && k.cy <= b.y1;

// Where did this block go? The offset with the smallest difference, if it's clearly better
// than staying put. null for blocks too flat to tell.
function match(prev, cur, k) {
  let mean = 0;
  for (let y = 0; y < B; y++) for (let x = 0; x < B; x++) mean += prev[(k.y + y) * FW + k.x + x];
  mean /= B * B;
  let tex = 0;
  for (let y = 0; y < B; y++) for (let x = 0; x < B; x++) tex += Math.abs(prev[(k.y + y) * FW + k.x + x] - mean);
  if (tex / (B * B) < MIN_TEXTURE) return null;
  // The full difference for staying put, then the search (which may stop a candidate early).
  let still = 0;
  for (let y = 0; y < B; y++) {
    const a = (k.y + y) * FW + k.x;
    for (let x = 0; x < B; x++) still += Math.abs(prev[a + x] - cur[a + x]);
  }
  let best = still, bx = 0, by = 0;
  for (let dy = -R; dy <= R; dy++) {
    const y0 = k.y + dy;
    if (y0 < 0 || y0 + B > FH) continue;
    for (let dx = -R; dx <= R; dx++) {
      const x0 = k.x + dx;
      if ((!dx && !dy) || x0 < 0 || x0 + B > FW) continue;
      let sad = 0;
      for (let y = 0; y < B && sad < best; y++) {
        const a = (k.y + y) * FW + k.x, c = (y0 + y) * FW + x0;
        for (let x = 0; x < B; x++) sad += Math.abs(prev[a + x] - cur[c + x]);
      }
      if (sad < best) { best = sad; bx = dx; by = dy; }
    }
  }
  // Prefer "didn't move" unless moving fits clearly better (noise makes small offsets win by luck).
  if (best > still * 0.75) return { dx: 0, dy: 0 };
  return { dx: bx, dy: by };
}
