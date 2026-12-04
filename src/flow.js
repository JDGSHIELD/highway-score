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
const R = 5;        // search ±5 px per frame (±20 px at full analysis size); wider finds lookalikes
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
      // Speeds in box-sizes per second, so a setting means the same for a small box on a drum
      // and a big one over a lane, and at any frame rate.
      const size = Math.max(4, Math.max(b.x1 - b.x0, b.y1 - b.y0) / SX);
      const vx = moving ? sx / moving / dt / size : 0, vy = moving ? sy / moving / dt / size : 0;
      const cover = n ? moving / n : 0;
      // How much the pixels inside the box changed: rises the moment anything enters,
      // textured or not (a white trailer has little texture for the arrows, but lots of change).
      const x0 = Math.max(0, Math.floor(b.x0 / SX)), x1 = Math.min(FW, Math.ceil(b.x1 / SX));
      const y0 = Math.max(0, Math.floor(b.y0 / SY)), y1 = Math.min(FH, Math.ceil(b.y1 / SY));
      // The whole box getting brighter or darker together (auto exposure, a cloud) isn't
      // something arriving, so the box's average shift is taken out first.
      let shift = 0, en = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { shift += cur[y * FW + x] - prev[y * FW + x]; en++; }
      shift = en ? shift / en : 0;
      // Then: what percent of the box changed clearly. A share, not an average, so a small car
      // in a big box still stands out against the shimmer.
      let e = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (Math.abs(cur[y * FW + x] - prev[y * FW + x] - shift) > 10) e++;
      const energy = en ? (e / en) * 100 : 0;
      const level = clamp(Math.max(Math.sqrt(cover) * Math.hypot(vx, vy) / 1.5, energy / 15));
      out.set(b.id, { level, vx, vy, cover, energy, hit: this.detect(b, vx, vy, energy, now) });
    }
    for (const id of this.state.keys()) if (!boxes.some((b) => b.id === id)) this.state.delete(id);
    return out;
  }

  // Hits, two ways:
  //  - arrival: the change inside the box jumps well above its usual level (something drove
  //    or swung into it). One hit per arrival; it re-arms when the box settles, or when a new
  //    jump stacks on top (a second car right behind the first).
  //  - impact: fast movement that suddenly stops or reverses (a stick on a drum). A slow
  //    turnaround, like a stick at the top of its swing, is not a hit.
  detect(b, vx, vy, energy, now) {
    const sens = b.sens ?? 0.5;
    let s = this.state.get(b.id);
    if (!s) { s = { xx: 0, yy: 0, xy: 0, ax: 0, ay: 1, p: [0, 0], lastHit: -1e9, floor: 0.2, base: energy, prevE: energy, trough: energy, armed: true, calmStart: now, lastCalm: 0, frames: 0 }; this.state.set(b.id, s); }
    s.frames++;
    const speed = Math.hypot(vx, vy);
    if (speed > 0.1) { s.xx += (vx * vx - s.xx) * 0.15; s.yy += (vy * vy - s.yy) * 0.15; s.xy += (vx * vy - s.xy) * 0.15; }
    const th = 0.5 * Math.atan2(2 * s.xy, s.xx - s.yy);
    // An axis has no front or back: keep it pointing the same way as last frame, or a steady
    // movement would look like it reversed.
    let ax = Math.cos(th), ay = Math.sin(th);
    if (ax * s.ax + ay * s.ay < 0) { ax = -ax; ay = -ay; }
    s.ax = ax; s.ay = ay;
    const p = vx * ax + vy * ay;
    s.floor += (speed - s.floor) * (speed < s.floor ? 0.3 : 0.01);
    const fast = Math.max(s.floor * 2.5, 4 - 3 * sens); // box-sizes per second

    // The box's usual amount of change (compression shimmer, snow), learned while nothing arrives.
    const minE = 2.5 - 2 * sens;              // percent of the box changing, above usual (1.5% default)
    const on = s.base * 1.8 + minE, off = s.base * 1.3 + minE * 0.4;
    let hit = null;
    const ready = s.frames > 3 && now - s.lastHit > 120;
    // Armed only once the box has been calm a moment: a stick pausing at the top of its swing
    // isn't an arrival.
    if (energy < s.base * 1.3 + minE * 0.4) { if (!s.calmStart) s.calmStart = now; s.armed = true; }
    else if (s.calmStart) { s.lastCalm = now - s.calmStart; s.calmStart = 0; }
    const calm = s.armed && (s.calmStart ? now - s.calmStart : s.lastCalm) > 250;
    // In a steady stream the box never goes calm: a new arrival is the change climbing well above
    // its low point since the last hit (the gap between two cars).
    s.trough = Math.min(s.trough, energy);
    const next = !s.armed && energy > s.trough * 2 + minE && now - s.lastHit > 400;
    if (ready && energy > on && (calm || next)) {
      hit = { strength: clamp((energy - s.base) / (minE * 5)), angle: speed > 0.1 ? Math.atan2(vy, vx) : Math.PI / 2 };
      s.armed = false;
      s.trough = energy;
    }
    if (energy < off) s.base += (energy - s.base) * 0.08; // learn "usual" only while calm

    const [p1, p2] = s.p;
    const peak = Math.max(Math.abs(p1), Math.abs(p2));
    const sign1 = Math.sign(p1 || p2);
    if (!hit && ready) {
      const reversed = peak > fast && Math.sign(p) === -sign1 && Math.abs(p) > fast * 0.3;
      // Stopped, not gone: it was moving into this frame (a car leaving is slow, so it rarely gets here).
      const stopped = peak > fast && Math.abs(p) < peak * 0.3 && s.prevE > off;
      if (reversed || stopped) hit = { strength: clamp(peak / (fast * 3)), angle: Math.atan2(sign1 * ay, sign1 * ax) };
    }
    if (hit) s.lastHit = now;
    s.p = [p, p1];
    s.prevE = energy;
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
