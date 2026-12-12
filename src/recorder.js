// Records what Highway Score plays, straight from the audio graph (no speakers),
// plus your mic if it's on. A take is for somewhere: the visitor's keep.
//   'tiktok'    — 1080×1920, drawn by the app itself, so it works on phones too: the live picture
//                 on top, the tools (monitors and the layers playing) in the middle, your camera
//                 as a strip along the bottom
//   'instagram' — 1080×1350: the picture, and a strip naming the layers that are on
//   'youtube'   — 1920×1080: the picture, and the layers in a column beside it
//   'every'     — all three from one take (laptops)
//   'audio'     — no picture
// Every video ends on the score: for its last three seconds the road keeps playing under the mix
// written out, layer by layer, so the take carries the instructions to play it again.
// The files are made by rec.js (the feverdream house's recorder) and offered with share / keep it.
// Two plain modes stay for Joseph, outside the keep:
//   'tab'       — the whole tab as you see it (laptop only)
//   'picture'   — just the picture canvas
import * as Tone from 'tone';
import { FX } from './mixer.js';
import { record } from './rec.js';

export const FRAMES = {
  tiktok: { W: 1080, H: 1920, label: 'TikTok · Reels · Shorts' },
  instagram: { W: 1080, H: 1350, label: 'Instagram feed' },
  youtube: { W: 1920, H: 1080, label: 'YouTube · X' },
};
const ENDING = 3000; // ms of score at the end of every video
const HOME = 'highway-score.joedigi.us';

const SHOW_EDIT = 7000; // ms a layer stays up after you last touch it

const VIDEO_TYPES = [
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4;codecs=avc1,mp4a',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
  'video/mp4', // Safari: H.264
];
// AAC in .m4a where the browser can; otherwise Opus in .webm.
const AUDIO_TYPES = ['audio/mp4;codecs=mp4a.40.2', 'audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];

const pickType = (list) => (typeof MediaRecorder === 'undefined' ? null : list.find((t) => MediaRecorder.isTypeSupported(t)) ?? '');
const extOf = (type) => (type.startsWith('video/mp4') ? 'mp4' : type.startsWith('audio/mp4') ? 'm4a' : 'webm');
const stamp = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};

export const recordingSupported = () => typeof MediaRecorder !== 'undefined' && pickType(AUDIO_TYPES) !== null;
export const tabCaptureSupported = () => !!navigator.mediaDevices?.getDisplayMedia && !/Android|iPhone|iPad/i.test(navigator.userAgent);

// Vertical frame geometry.
const VW = 1080;
const VH = 1920;
const M = 24;
const HEAD = 200;   // under the app's own tabs on TikTok/Reels: a quiet title band
const STRIP = 420;  // your camera, full width
const FOOT = 110;
const FONT = 'ui-sans-serif, system-ui, -apple-system, sans-serif';
const textOn = (ctx) => (t, x, y, size, color, weight = 600, align = 'left') => {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.fillStyle = color; ctx.textAlign = align; ctx.fillText(t, x, y);
};
const INK = '#e8efee', MUTED = '#8aa3a1', ACCENT = '#7fb3b0', BG = '#0d1112', CARD = '#151b1c';

export class Recorder {
  // picture: the #view canvas. face: the <video> showing your camera.
  // layers(): the layers, for the tools strip. title(): the camera's name.
  // editing(): { id, at, what } for the layer you last touched. describe(l): what it listens to.
  // camera(): the camera playing ({ name, route, routeName, elevation }), or null for your own video.
  constructor({ picture, face, layers = () => [], title = () => '', swatch = () => ACCENT, instLabel = (l) => l.inst,
    editing = () => ({}), describe = () => '', faceFx = null, camera = () => null, rules = () => '', line = null }) {
    Object.assign(this, { picture, face, layers, title, swatch, instLabel, editing, describe, faceFx, camera, rules, line });
    this.rec = null;
    this.mic = null;
    this.onAutoStop = null;
  }

  get recording() { return !!this.take || (!!this.rec && this.rec.state === 'recording'); }
  get ending() { return !!this.endAt; }
  elapsed() { return this.recording ? (performance.now() - this.started) / 1000 : 0; }
  setMic(stream) { this.mic = stream; }

  // The mix as a stream, plus the mic if it's on (into the file only, never the speakers).
  tapAudio() {
    const ctx = Tone.getContext().rawContext;
    const tap = ctx.createMediaStreamDestination();
    Tone.getDestination().connect(tap);
    this.cleanups.push(() => { try { Tone.getDestination().disconnect(tap); } catch { /* gone */ } });
    if (this.mic) {
      const src = ctx.createMediaStreamSource(this.mic);
      src.connect(tap);
      this.cleanups.push(() => src.disconnect());
    }
    return tap.stream;
  }

  async start(mode = 'tiktok') {
    if (this.recording) return;
    this.mode = mode;
    this.cleanups = [];
    this.endAt = 0;
    if (mode === 'tab' || mode === 'picture') return this.startPlain(mode);

    this.when = new Date();
    const keys = mode === 'every' ? Object.keys(FRAMES) : FRAMES[mode] ? [mode] : [];
    const items = keys.map((key) => ({ key, ...FRAMES[key], canvas: Object.assign(document.createElement('canvas'), { width: FRAMES[key].W, height: FRAMES[key].H }) }));
    if (items.length) this.loop(items);
    const audio = this.tapAudio();
    const take = record(items.length ? items : [{ key: 'sound', canvas: null, label: 'Sound' }], audio,
      { videoBitsPerSecond: items.length > 1 ? 6_000_000 : 10_000_000, audioBitsPerSecond: 256_000 });
    if (!take.count) {
      for (const c of this.cleanups) c();
      throw new Error('this browser could not start the recorder');
    }
    this.take = take;
    this.started = performance.now();
  }

  // Tab and picture: one plain file, as before.
  async startPlain(mode) {

    // Video first: the tab-share prompt is the step most likely to be cancelled.
    let videoTracks = [];
    if (mode === 'tab') {
      const display = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 30, displaySurface: 'browser' },
        audio: false, // the mix comes from the audio graph, clean
        preferCurrentTab: true,
        selfBrowserSurface: 'include',
        surfaceSwitching: 'exclude',
      });
      this.cleanups.push(() => display.getTracks().forEach((t) => t.stop()));
      display.getVideoTracks()[0].addEventListener('ended', () => this.onAutoStop?.());
      videoTracks = display.getVideoTracks();
    } else if (mode === 'picture') {
      videoTracks = this.picture.captureStream(30).getVideoTracks();
    }

    const audioTracks = this.tapAudio().getAudioTracks();
    const video = videoTracks.length > 0;
    const type = pickType(video ? VIDEO_TYPES : AUDIO_TYPES);
    const opts = type ? { mimeType: type } : {};
    if (video) Object.assign(opts, { videoBitsPerSecond: mode === 'picture' ? 8_000_000 : 12_000_000, audioBitsPerSecond: 256_000 });
    else opts.audioBitsPerSecond = 256_000;
    this.chunks = [];
    this.rec = new MediaRecorder(new MediaStream([...videoTracks, ...audioTracks]), opts);
    this.rec.ondataavailable = (e) => { if (e.data.size) this.chunks.push(e.data); };
    this.rec.start(1000);
    this.started = performance.now();
  }

  // Draws every frame of the take from the app's canvases, once per screen refresh.
  loop(items) {
    let running = true;
    this.cleanups.push(() => { running = false; });
    const known = new Set(this.layers().map((l) => l.id));
    const added = new Map(); // id -> when it appeared during the take
    const draw = () => {
      if (!running) return;
      const now = performance.now();
      // New layers during the take count as edits: "+ new layer".
      for (const l of this.layers()) if (!known.has(l.id)) { known.add(l.id); added.set(l.id, now); }
      const ed = this.editing();
      let focus = null, why = '', since = -Infinity;
      if (ed.id && now - ed.at < SHOW_EDIT) { focus = this.layers().find((l) => l.id === ed.id); why = ed.what; since = ed.at; }
      for (const [id, at] of added) if (now - at < SHOW_EDIT && at >= since) { focus = this.layers().find((l) => l.id === id); why = '+ new layer'; since = at; }
      const edit = focus ? { focus, why, age: (now - since) / SHOW_EDIT } : null;
      for (const it of items) {
        const ctx = it.canvas.getContext('2d');
        ctx.save();
        if (it.key === 'tiktok') this.drawTall(ctx, it, edit);
        else if (it.key === 'instagram') this.drawFeed(ctx, it);
        else this.drawWide(ctx, it);
        ctx.restore();
        if (this.endAt) this.drawScore(ctx, it, (now - this.endAt) / ENDING);
      }
      requestAnimationFrame(draw);
    };
    requestAnimationFrame(draw);
  }

  // "Donner Pass · 12 Dec 2026, 4:12 pm" or "I-405, Van Nuys · …": where the road is, and when the take began.
  dated(sep = ' · ') {
    const c = this.camera(), d = this.when || new Date();
    // The road's own time (every camera is in California), not the visitor's; your own video keeps yours.
    const tz = c ? { timeZone: 'America/Los_Angeles' } : {};
    const date = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', ...tz });
    const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', ...tz }).toLowerCase();
    const ft = `${c?.elevation?.toLocaleString('en-US')} ft`;
    const named = (this.title() || '').includes(ft); // the camera's name often carries its elevation already
    const where = c && c.elevation ? [c.where || c.routeName?.split(' · ')[1] || c.route || c.name, ...(named ? [] : [ft])] : [];
    return [...where, `${date}, ${time}`].join(sep);
  }

  // Fits text into a width, with an ellipsis.
  fit(ctx, t, w) {
    if (ctx.measureText(t).width <= w) return t;
    while (t.length > 1 && ctx.measureText(t + '…').width > w) t = t.slice(0, -1);
    return t + '…';
  }

  cover(ctx, src, sw, sh, x, y, w, h, mirror = false) {
    const k = Math.max(w / sw, h / sh), cw = w / k, ch = h / k;
    ctx.save();
    if (mirror) { ctx.translate(x + w, y); ctx.scale(-1, 1); x = 0; y = 0; }
    ctx.drawImage(src, (sw - cw) / 2, (sh - ch) / 2, cw, ch, x, y, w, h);
    ctx.restore();
  }

  // 9:16: the camera and the date on top, the picture, the tools, your face along the bottom.
  drawTall(ctx, { W: VW, H: VH }, edit) {
    const text = textOn(ctx);
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, VW, VH);

    if (!this.endAt) {
      text(this.title() || 'your video', M + 6, 112, 42, INK, 700);
      text(this.dated(), M + 6, 162, 30, MUTED, 500);
    }

    // Live feed: the picture, with the paint, tripwires and zones on it.
    const ph = Math.round(VW * this.picture.height / this.picture.width);
    ctx.drawImage(this.picture, 0, HEAD, VW, ph);

    // Your camera, a strip along the bottom.
    const face = this.face && this.face.srcObject && this.face.videoWidth ? this.face : null;
    const stripTop = VH - FOOT - (face ? STRIP : 0);
    if (face && this.faceFx?.active) ctx.drawImage(this.faceFx.canvas, 0, stripTop, VW, STRIP);
    else if (face) this.cover(ctx, face, face.videoWidth, face.videoHeight, 0, stripTop, VW, STRIP, true);
    if (this.endAt) return; // under the score: the road and the player, nothing else

    // Tools: the four monitors, then the layers that are playing.
    let y = HEAD + ph + M;
    const mons = [...document.querySelectorAll('.monitors canvas[data-mon]')].slice(0, 4);
    if (mons.length) {
      const gap = 12, w = (VW - 2 * M - gap * (mons.length - 1)) / mons.length;
      const h = Math.round(w * (mons[0].height / mons[0].width));
      mons.forEach((c, i) => {
        const x = M + i * (w + gap);
        ctx.fillStyle = CARD; ctx.fillRect(x, y, w, h);
        ctx.drawImage(c, x, y, w, h);
      });
      y += h + M;
    }
    const focus = edit?.focus || null;
    if (focus) y += this.drawEdit(ctx, text, focus, edit.why, y, Math.min(stripTop - M - y, 420), edit.age) + 14;

    const rowH = focus ? 66 : 86, room = stripTop - M - y;
    const on = this.layers().filter((l) => l.on && l !== focus).slice(0, Math.max(0, Math.floor(room / (rowH + 10))));
    for (const l of on) {
      ctx.fillStyle = CARD; ctx.fillRect(M, y, VW - 2 * M, rowH);
      ctx.fillStyle = this.swatch(l); ctx.fillRect(M, y, 10, rowH);
      if (focus) {
        text(l.name, M + 34, y + 43, 30, INK, 700);
        text(this.instLabel(l), M + 380, y + 43, 26, MUTED, 500);
      } else {
        text(l.name, M + 34, y + 38, 34, INK, 700);
        text(this.instLabel(l), M + 34, y + 72, 26, MUTED, 500);
      }
      const scope = document.querySelector(`canvas[data-scope="${l.id}"]`);
      if (scope && scope.width) {
        const sw = 360, sh = rowH - 16;
        ctx.drawImage(scope, VW - M - sw - 8, y + 8, sw, sh);
      }
      y += rowH + 10;
    }
    if (!on.length && !this.layers().some((l) => l.on) && !focus) text('silence. add a layer.', VW / 2, y + 60, 32, MUTED, 500, 'center');

    text(HOME, VW / 2, VH - 44, 24, MUTED, 500, 'center');
  }

  // 4:5: the picture, and a strip under it naming the layers that are on, each in its swatch.
  drawFeed(ctx, { W, H }) {
    const text = textOn(ctx), strip = 196;
    ctx.fillStyle = BG; ctx.fillRect(0, 0, W, H);
    // The whole road, fitted to the width (never cropped: tripwires near the edges are part of the score).
    const ph = Math.round(W * this.picture.height / this.picture.width);
    const py = Math.max(0, Math.round((H - strip - ph) / 2));
    ctx.drawImage(this.picture, 0, py, W, ph);
    if (this.endAt) return;
    const top = H - strip;
    text(this.dated(), M + 6, top + 50, 28, MUTED, 500);
    let x = M + 6, y = top + 108, line = 0;
    ctx.font = `600 30px ${FONT}`;
    for (const l of this.layers().filter((l) => l.on)) {
      const w = 26 + ctx.measureText(l.name).width + 34;
      if (x + w > W - M && x > M + 6) { if (++line > 1) break; x = M + 6; y += 50; }
      ctx.fillStyle = this.swatch(l); ctx.beginPath(); ctx.arc(x + 9, y - 10, 9, 0, Math.PI * 2); ctx.fill();
      text(l.name, x + 26, y, 30, INK, 600);
      x += w;
    }
    if (!this.layers().some((l) => l.on)) text('silence.', M + 6, y, 30, MUTED, 500);
    text(HOME, W - M - 6, top + 50, 22, MUTED, 500, 'right');
  }

  // 16:9: the picture, and the layers in a column beside it, like a programme.
  drawWide(ctx, { W, H }) {
    const text = textOn(ctx), col = 480, pw = W - col;
    ctx.fillStyle = BG; ctx.fillRect(0, 0, W, H);
    if (this.endAt) return this.cover(ctx, this.picture, this.picture.width, this.picture.height, 0, 0, W, H);
    this.cover(ctx, this.picture, this.picture.width, this.picture.height, 0, 0, pw, H);
    const x = pw + 36, w = col - 72;
    ctx.font = `700 34px ${FONT}`;
    text(this.fit(ctx, this.title() || 'your video', w), x, 76, 34, INK, 700);
    this.dated('\n').split('\n').forEach((t, i) => text(t, x, 120 + i * 34, 26, MUTED, 500));
    let y = 250;
    for (const l of this.layers().filter((l) => l.on)) {
      if (y > H - 120) break;
      ctx.fillStyle = this.swatch(l); ctx.fillRect(x, y - 28, 8, 64);
      ctx.font = `700 30px ${FONT}`;
      text(this.fit(ctx, l.name, w - 24), x + 24, y, 30, INK, 700);
      text(this.instLabel(l), x + 24, y + 34, 24, MUTED, 500);
      y += 92;
    }
    if (!this.layers().some((l) => l.on)) text('silence.', x, y, 30, MUTED, 500);
    text(HOME, x, H - 40, 22, MUTED, 500);
  }

  // Splits text into lines that fit a width.
  wrap(ctx, t, w) {
    const out = []; let cur = '';
    for (const word of t.split(' ')) {
      const next = cur ? `${cur} ${word}` : word;
      if (cur && ctx.measureText(next).width > w) { out.push(cur); cur = word; } else cur = next;
    }
    if (cur) out.push(cur);
    return out;
  }

  // The last seconds: the road keeps going under the mix, written out as a score anyone can play again:
  // where and when, the key, scale and tempo, then each layer that's on, from its real settings.
  drawScore(ctx, { W, H }, p) {
    const text = textOn(ctx), k = Math.min(W, H) / 1080, a = Math.min(1, p / 0.12);
    ctx.save();
    ctx.fillStyle = `rgba(13,17,18,${0.66 * a})`; ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = a;
    const on = this.layers().filter((l) => l.on);
    const x = Math.round(W * 0.09), w = W - 2 * x;
    const nameH = 46 * k, lineH = 38 * k, gap = 16 * k;
    // Lay it out first, so the block can sit in the middle.
    ctx.font = `500 ${28 * k}px ${FONT}`;
    const rows = on.map((l, i) => ({ l, i, lines: this.wrap(ctx, this.line ? this.line(l) : [this.describe(l), this.instLabel(l)].filter(Boolean).join(' → '), w) }));
    const head = 50 * k + 40 * k + 40 * k + 50 * k;
    const bottom = H - 110 * k;
    let used = 0, shown = 0;
    for (const r of rows) { const h = nameH + r.lines.length * lineH + gap; if (head + used + h > bottom - 120 * k && shown) break; used += h; shown++; }
    let y = Math.max(120 * k, (H - head - used) / 2);
    ctx.font = `700 ${48 * k}px ${FONT}`;
    text(this.fit(ctx, this.title() || 'your video', w), x, y, 48 * k, INK, 700);
    y += 50 * k;
    text(this.dated(), x, y, 28 * k, MUTED, 500);
    y += 40 * k;
    const rules = this.rules();
    if (rules) text(rules, x, y, 28 * k, MUTED, 500);
    y += 90 * k;
    for (const r of rows.slice(0, shown)) {
      ctx.font = `700 ${36 * k}px ${FONT}`;
      text(this.fit(ctx, `${r.i + 1}. ${r.l.name}`, w), x, y, 36 * k, this.swatch(r.l), 700);
      y += nameH;
      for (const t of r.lines) { text(t, x, y - 6 * k, 28 * k, INK, 500); y += lineH; }
      y += gap;
    }
    if (shown < on.length) text(`and ${on.length - shown} more`, x, y, 26 * k, MUTED, 500);
    if (!on.length) text('silence.', x, y, 36 * k, MUTED, 500);
    text(HOME, W / 2, H - 56 * k, 24 * k, MUTED, 500, 'center');
    ctx.restore();
  }

  // The layer you're working on, big: what it is, what you just changed, its effects, its sound.
  drawEdit(ctx, text, l, why, y, maxH, age) {
    const x = M, w = VW - 2 * M, h = Math.max(220, maxH);
    const fade = age > 0.85 ? (1 - age) / 0.15 : 1;
    ctx.save();
    ctx.globalAlpha = Math.max(0.25, fade);
    ctx.fillStyle = CARD; ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = this.swatch(l); ctx.lineWidth = 4; ctx.strokeRect(x + 2, y + 2, w - 4, h - 4);
    ctx.fillStyle = this.swatch(l); ctx.fillRect(x, y, 14, h);
    text(why === '+ new layer' ? 'NEW LAYER' : 'EDITING', x + 40, y + 44, 24, ACCENT, 800);
    if (!l.on) text('OFF', x + w - 24, y + 44, 24, '#e5484d', 800, 'right');
    text(l.name, x + 40, y + 98, 50, INK, 800);
    const inst = this.instLabel(l);
    if (inst) text(inst, x + w - 24, y + 98, 36, INK, 600, 'right');
    const d = this.describe(l);
    if (d) text(d.length > 60 ? d.slice(0, 59) + '…' : d, x + 40, y + 140, 26, MUTED, 500);
    let yy = y + 160;
    if (why && why !== '+ new layer') {
      ctx.fillStyle = ACCENT; ctx.fillRect(x + 40, yy, Math.min(w - 80, 26 * 0.6 * why.length + 60), 50);
      text(why, x + 64, yy + 35, 28, BG, 800);
      yy += 64;
    } else yy += 8;
    // Effects as chips; the lit ones show how much.
    let cx = x + 40;
    for (const f of FX) {
      const fx = l.fx?.[f.id];
      if (!fx) continue;
      const label = fx.on ? `${f.label} ${Math.round(fx.amt * 100)}%` : f.label;
      ctx.font = '700 24px ui-sans-serif, system-ui, -apple-system, sans-serif';
      const cw = ctx.measureText(label).width + 36;
      if (cx + cw > x + w - 24) break;
      ctx.fillStyle = fx.on ? ACCENT : 'transparent'; ctx.strokeStyle = fx.on ? ACCENT : MUTED; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.roundRect(cx, yy, cw, 42, 21); fx.on ? ctx.fill() : ctx.stroke();
      text(label, cx + 18, yy + 30, 24, fx.on ? BG : MUTED, 700);
      cx += cw + 12;
    }
    yy += 58;
    // Volume, and the step pattern if it has one.
    text('vol', x + 40, yy + 22, 24, MUTED, 600);
    ctx.fillStyle = '#263031'; ctx.fillRect(x + 100, yy + 6, 320, 18);
    ctx.fillStyle = this.swatch(l); ctx.fillRect(x + 100, yy + 6, 320 * (l.vol ?? 0), 18);
    if (l.rhythm === 'pattern' && l.pattern) {
      const n = l.pattern.length, sx = x + 470, sw = Math.min(30, (w - 500) / n - 6);
      l.pattern.forEach((on, i) => {
        ctx.fillStyle = on ? this.swatch(l) : '#263031';
        ctx.fillRect(sx + i * (sw + 6), yy, sw, 30);
      });
    }
    yy += 44;
    // Its sound: the layer's own scope.
    const scope = document.querySelector(`canvas[data-scope="${l.id}"]`);
    const sh = y + h - 16 - yy;
    if (scope && scope.width && sh > 30) ctx.drawImage(scope, x + 40, yy, w - 80, sh);
    ctx.restore();
    return h;
  }

  // Keep takes: the score plays out over the road, then resolves with { files } from rec.js.
  // Plain takes: resolves with { blob, name }.
  async stop() {
    if (this.take) {
      if (this.endAt) return null;
      if (this.mode !== 'audio') { this.endAt = performance.now(); await new Promise((r) => setTimeout(r, ENDING)); }
      const take = this.take;
      const files = await take.stop();
      this.take = null; this.endAt = 0;
      for (const c of this.cleanups) c();
      return { files };
    }
    return this.stopPlain();
  }

  stopPlain() {
    if (!this.rec) return Promise.resolve(null);
    const rec = this.rec;
    this.rec = null;
    return new Promise((resolve) => {
      rec.onstop = () => {
        for (const t of rec.stream.getTracks()) t.stop();
        for (const c of this.cleanups) c();
        const type = rec.mimeType || 'video/webm';
        resolve({ blob: new Blob(this.chunks, { type }), name: `highway-score-${stamp()}.${extOf(type)}` });
      };
      rec.stop();
    });
  }
}

export function download({ blob, name }) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
