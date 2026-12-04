// A TV engineer's monitor rack under the picture: four live views of the video
// as a signal. Each one has a button that turns what it shows into a layer.
// Layer cards for these signals copy the same pictures, so a layer looks like its monitor.
import { W, H, masked } from './analysis.js';
import { SIGNALS } from './signals.js';

export const MW = 240, MH = 135;
// Where the picture starts on the oscilloscope trace (after the sync pulse and color burst).
export const SCOPE_ACTIVE = 0.16;
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

// Titles come from SIGNALS so the rack and the layers can never disagree.
export const MONITORS = [
  { id: 'scope', signal: 'scan', apply: 'shape', inst: 'drone' },
  { id: 'wfm', signal: 'levels', apply: 'eq', inst: 'none' },
  { id: 'vec', signal: 'vector', apply: 'chord', inst: 'pad' },
  { id: 'fall', signal: 'detail', apply: 'shape', inst: 'pad' },
].map((m) => ({ ...m, title: SIGNALS[m.signal].label, sub: SIGNALS[m.signal].sub }));

// Where one of the vector signal's 12 bins points on the vectorscope, as a fraction of the canvas.
// Bins are scope angles rotated so red is bin 0 (red sits at about 103° on a vectorscope).
export function vecBinPoint(bin, reach = 0.82) {
  const a = ((103 + bin * 30) * Math.PI) / 180;
  const R = (MH / 2 - 6) * reach;
  return [(MW / 2 + Math.cos(a) * R) / MW, (MH / 2 - Math.sin(a) * R) / MH];
}

function glow(hist, w, h, rgb, gamma = 0.45) {
  let max = 0;
  for (const v of hist) if (v > max) max = v;
  const img = new ImageData(w, h);
  const lm = Math.log1p(max) || 1;
  for (let i = 0; i < hist.length; i++) {
    const t = (Math.log1p(hist[i]) / lm) ** gamma;
    const o = i * 4;
    img.data[o] = rgb[0] * t; img.data[o + 1] = rgb[1] * t; img.data[o + 2] = rgb[2] * t; img.data[o + 3] = 255;
  }
  return img;
}

export class Monitors {
  // Follow a layer's scan line (it moved, or it is the one you last touched).
  setScanY(y) {
    this.scanY = y;
    if (this.lineInput) this.lineInput.value = String(y);
  }

  // onLine(y): the oscilloscope's Line slider moved (it drives the linked layer's scan line).
  constructor(root, onPlay, onLine) {
    this.scanY = 0.6;
    root.innerHTML = MONITORS.map((m) => `<figure class="mon">
      <figcaption><b>${m.title}</b><span>${m.sub}</span></figcaption>
      <canvas width="${MW}" height="${MH}" data-mon="${m.id}" aria-label="${m.title}"></canvas>
      ${m.id === 'scope' ? `<label class="mon-line">Line height <input type="range" min="0.02" max="0.98" step="0.01" value="${this.scanY}" data-scan-y></label>` : ''}
      <button class="mon-play" data-play="${m.id}">+ Play this</button>
    </figure>`).join('');
    this.ctx = Object.fromEntries(MONITORS.map((m) => [m.id, root.querySelector(`[data-mon="${m.id}"]`).getContext('2d')]));
    this.fall = new ImageData(MW, MH);
    // Oscilloscopes at other heights, for layers whose scan line isn't the one on the rack.
    this.extra = document.createElement('canvas');
    this.extra.width = MW; this.extra.height = MH;
    this.extraCtx = this.extra.getContext('2d');
    this.extraKey = '';
    this.lineInput = root.querySelector('[data-scan-y]');
    this.lineInput.addEventListener('input', (e) => { this.scanY = Number(e.target.value); onLine?.(this.scanY); });
    root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-play]');
      if (b) onPlay(MONITORS.find((m) => m.id === b.dataset.play), this.scanY);
    });
  }

  // The monitor picture a layer reading this signal should show (at its own scan line).
  canvasFor(signal, y) {
    const id = MONITORS.find((m) => m.signal === signal)?.id;
    if (!id || !this.px) return null;
    if (id !== 'scope' || Math.abs(y - this.scanY) < 0.005) return this.ctx[id].canvas;
    const key = `${this.frame}:${y}`;
    if (key !== this.extraKey) { this.scope(this.px, this.extraCtx, y); this.extraKey = key; }
    return this.extra;
  }

  draw(data, signals) {
    const px = data.data;
    this.px = px;
    this.frame = (this.frame || 0) + 1;
    this.scope(px);
    this.wfm(px);
    this.vec(px);
    this.waterfall(signals.detail.wave);
  }

  // One line of the picture as an analog video signal: sync pulse, color burst, then brightness.
  scope(px, g = this.ctx.scope, scanY = this.scanY) {
    const ire = (v) => MH - 12 - ((v + 40) / 160) * (MH - 22);
    g.fillStyle = '#06120a'; g.fillRect(0, 0, MW, MH);
    g.strokeStyle = '#1d4a2b'; g.lineWidth = 1;
    for (const v of [-40, 0, 100]) { g.beginPath(); g.moveTo(0, ire(v)); g.lineTo(MW, ire(v)); g.stroke(); }
    const y = Math.round(clamp(scanY) * (H - 1));
    const pts = [];
    const sync = MW * SCOPE_ACTIVE / 2, burst = sync, act0 = sync + burst;
    for (let x = 0; x < MW; x++) {
      let v;
      if (x < 3) v = 0;
      else if (x < sync) v = -40;
      else if (x < act0) v = (x > sync + 4 && x < act0 - 4) ? 20 * Math.sin(x * 2.4) : 0;
      else {
        const sx = Math.floor(((x - act0) / (MW - act0)) * (W - 1));
        const o = (y * W + sx) * 4;
        const r = px[o] / 255, gg = px[o + 1] / 255, b = px[o + 2] / 255;
        const Y = 0.299 * r + 0.587 * gg + 0.114 * b;
        const chroma = Math.hypot(0.492 * (b - Y), 0.877 * (r - Y));
        v = 7.5 + 92.5 * Y + 40 * chroma * Math.sin(x * 2.4); // the fuzz is the color subcarrier
      }
      pts.push([x, ire(v)]);
    }
    g.strokeStyle = '#6dff8f'; g.lineWidth = 1.2; g.beginPath();
    pts.forEach(([x, yy], i) => (i ? g.lineTo(x, yy) : g.moveTo(x, yy)));
    g.stroke();
    g.fillStyle = '#4fa866'; g.font = '10px ui-sans-serif, system-ui'; g.fillText('sync', 2, MH - 2); g.fillText('white 100', MW - 52, ire(100) - 3);
  }

  // Every column's brightness values stacked up: bright things rise to the top.
  wfm(px) {
    const hist = new Float32Array(MW * MH);
    for (let y = 0; y < H; y += 2) {
      for (let x = 0; x < W; x += 1) {
        const i = y * W + x;
        if (masked[i]) continue;
        const o = i * 4;
        const l = (0.2126 * px[o] + 0.7152 * px[o + 1] + 0.0722 * px[o + 2]) / 255;
        const cx = Math.floor((x / W) * MW), cy = Math.floor((1 - l) * (MH - 1));
        hist[cy * MW + cx]++;
      }
    }
    this.ctx.wfm.putImageData(glow(hist, MW, MH, [130, 255, 150]), 0, 0);
  }

  // Color as a point on a wheel: angle is hue, distance from the middle is saturation.
  vec(px) {
    const S = MH, cx = MW / 2, cy = MH / 2, R = S / 2 - 6, gain = 2.4;
    const hist = new Float32Array(MW * MH);
    for (let i = 0; i < W * H; i += 2) {
      if (masked[i]) continue;
      const o = i * 4;
      const r = px[o] / 255, g = px[o + 1] / 255, b = px[o + 2] / 255;
      const Y = 0.299 * r + 0.587 * g + 0.114 * b;
      const u = 0.492 * (b - Y), v = 0.877 * (r - Y);
      const x = Math.round(cx + (u / 0.62) * R * gain), y = Math.round(cy - (v / 0.62) * R * gain);
      if (x >= 0 && x < MW && y >= 0 && y < MH) hist[y * MW + x]++;
    }
    const g = this.ctx.vec;
    g.putImageData(glow(hist, MW, MH, [255, 236, 150], 0.35), 0, 0);
    g.strokeStyle = 'rgba(255,255,255,0.25)'; g.lineWidth = 1;
    g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.moveTo(cx - R, cy); g.lineTo(cx + R, cy); g.moveTo(cx, cy - R); g.lineTo(cx, cy + R); g.stroke();
    g.font = '10px ui-sans-serif, system-ui';
    for (const [name, c] of [['R', [1, 0, 0]], ['Mg', [1, 0, 1]], ['B', [0, 0, 1]], ['Cy', [0, 1, 1]], ['G', [0, 1, 0]], ['Yl', [1, 1, 0]]]) {
      const [r, gg, b] = c.map((k) => k * 0.75);
      const Y = 0.299 * r + 0.587 * gg + 0.114 * b;
      const tx = cx + ((0.492 * (b - Y)) / 0.62) * R, ty = cy - ((0.877 * (r - Y)) / 0.62) * R;
      g.strokeStyle = `rgb(${c.map((k) => k * 200 + 40).join(',')})`;
      g.strokeRect(tx - 4, ty - 4, 8, 8);
      g.fillStyle = 'rgba(255,255,255,0.6)'; g.fillText(name, tx + 6, ty + 3);
    }
  }

  // The detail spectrum, one row per reading, scrolling down.
  waterfall(wave) {
    const d = this.fall.data;
    d.copyWithin(MW * 4, 0, MW * (MH - 1) * 4);
    for (let x = 0; x < MW; x++) {
      const t = clamp(wave[Math.floor((x / MW) * wave.length)]) ** 0.7;
      const o = x * 4;
      // dark purple -> orange -> pale yellow
      d[o] = 255 * clamp(t * 1.6); d[o + 1] = 255 * clamp((t - 0.35) * 1.6); d[o + 2] = 255 * clamp(0.35 - t * 0.3 + (t > 0.8 ? (t - 0.8) * 3 : 0)); d[o + 3] = 255;
    }
    this.ctx.fall.putImageData(this.fall, 0, 0);
    const g = this.ctx.fall;
    g.fillStyle = 'rgba(255,255,255,0.7)'; g.font = '10px ui-sans-serif, system-ui';
    g.fillText('coarse', 3, MH - 3); g.fillText('fine', MW - 22, MH - 3);
  }
}
