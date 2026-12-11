// Records what Highway Score plays, straight from the audio graph (no speakers),
// plus your mic if it's on. The picture can be:
//   'vertical' — a 1080×1920 TikTok frame drawn by the app itself, so it works on phones too:
//                the live picture on top, the tools (monitors and the layers playing) in the middle,
//                your camera as a strip along the bottom
//   'tab'      — the whole tab as you see it (laptop only)
//   'picture'  — just the picture canvas
//   'audio'    — no picture
import * as Tone from 'tone';
import { FX } from './mixer.js';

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
const INK = '#e8efee', MUTED = '#8aa3a1', ACCENT = '#7fb3b0', BG = '#0d1112', CARD = '#151b1c';

export class Recorder {
  // picture: the #view canvas. face: the <video> showing your camera.
  // layers(): the layers, for the tools strip. title(): the camera's name.
  // editing(): { id, at, what } for the layer you last touched. describe(l): what it listens to.
  constructor({ picture, face, layers = () => [], title = () => '', swatch = () => ACCENT, instLabel = (l) => l.inst,
    editing = () => ({}), describe = () => '', faceFx = null }) {
    Object.assign(this, { picture, face, layers, title, swatch, instLabel, editing, describe, faceFx });
    this.rec = null;
    this.mic = null;
    this.onAutoStop = null;
  }

  get recording() { return !!this.rec && this.rec.state === 'recording'; }
  elapsed() { return this.recording ? (performance.now() - this.started) / 1000 : 0; }
  setMic(stream) { this.mic = stream; }

  async start(mode = 'vertical') {
    if (this.recording) return;
    this.mode = mode;
    this.cleanups = [];

    // Video first: the tab-share prompt is the step most likely to be cancelled.
    let videoTracks = [];
    if (mode === 'vertical') {
      videoTracks = this.compose().getVideoTracks();
    } else if (mode === 'tab') {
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

    // Audio: the mix, plus the mic if it's on.
    const ctx = Tone.getContext().rawContext;
    const tap = ctx.createMediaStreamDestination();
    Tone.getDestination().connect(tap);
    this.cleanups.push(() => { try { Tone.getDestination().disconnect(tap); } catch { /* gone */ } });
    if (this.mic) {
      const src = ctx.createMediaStreamSource(this.mic);
      src.connect(tap); // into the file only, never the speakers
      this.cleanups.push(() => src.disconnect());
    }

    const video = videoTracks.length > 0;
    const type = pickType(video ? VIDEO_TYPES : AUDIO_TYPES);
    const opts = type ? { mimeType: type } : {};
    if (video) Object.assign(opts, { videoBitsPerSecond: mode === 'picture' ? 8_000_000 : 12_000_000, audioBitsPerSecond: 256_000 });
    else opts.audioBitsPerSecond = 256_000;
    this.chunks = [];
    this.rec = new MediaRecorder(new MediaStream([...videoTracks, ...tap.stream.getAudioTracks()]), opts);
    this.rec.ondataavailable = (e) => { if (e.data.size) this.chunks.push(e.data); };
    this.rec.start(1000);
    this.started = performance.now();
  }

  // Draws the 9:16 frame straight from the app's canvases: no tab sharing, so phones can do it.
  compose() {
    const out = Object.assign(document.createElement('canvas'), { width: VW, height: VH });
    const ctx = out.getContext('2d');
    let running = true;
    this.cleanups.push(() => { running = false; });
    const known = new Set(this.layers().map((l) => l.id));
    const added = new Map(); // id -> when it appeared during the take
    const text = (t, x, y, size, color, weight = 600, align = 'left') => {
      ctx.font = `${weight} ${size}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
      ctx.fillStyle = color; ctx.textAlign = align; ctx.fillText(t, x, y);
    };
    const cover = (src, sw, sh, x, y, w, h, mirror) => {
      const k = Math.max(w / sw, h / sh), cw = w / k, ch = h / k;
      ctx.save();
      if (mirror) { ctx.translate(x + w, y); ctx.scale(-1, 1); x = 0; y = 0; }
      ctx.drawImage(src, (sw - cw) / 2, (sh - ch) / 2, cw, ch, x, y, w, h);
      ctx.restore();
    };

    const draw = () => {
      if (!running) return;
      ctx.fillStyle = BG;
      ctx.fillRect(0, 0, VW, VH);

      // Title band.
      text('Highway Score', M + 6, 120, 44, INK, 700);
      const cam = this.title();
      if (cam) text(cam, M + 6, 168, 30, MUTED, 500);
      const t = performance.now() / 1000;
      ctx.fillStyle = Math.floor(t * 1.2) % 2 ? '#e5484d' : '#7a2427';
      ctx.beginPath(); ctx.arc(VW - M - 92, 108, 10, 0, Math.PI * 2); ctx.fill();
      text('LIVE', VW - M - 6, 120, 30, INK, 700, 'right');

      // Live feed: the picture, with the paint, tripwires and zones on it.
      const ph = Math.round(VW * this.picture.height / this.picture.width);
      ctx.drawImage(this.picture, 0, HEAD, VW, ph);

      // Your camera, a strip along the bottom.
      const face = this.face && this.face.srcObject && this.face.videoWidth ? this.face : null;
      const stripTop = VH - FOOT - (face ? STRIP : 0);
      if (face && this.faceFx?.active) ctx.drawImage(this.faceFx.canvas, 0, stripTop, VW, STRIP);
      else if (face) cover(face, face.videoWidth, face.videoHeight, 0, stripTop, VW, STRIP, true);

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
      // New layers during the take count as edits: "+ new layer".
      const now = performance.now();
      for (const l of this.layers()) if (!known.has(l.id)) { known.add(l.id); added.set(l.id, now); }
      const ed = this.editing();
      let focus = null, why = '', since = -Infinity;
      if (ed.id && now - ed.at < SHOW_EDIT) { focus = this.layers().find((l) => l.id === ed.id); why = ed.what; since = ed.at; }
      for (const [id, at] of added) if (now - at < SHOW_EDIT && at >= since) { focus = this.layers().find((l) => l.id === id); why = '+ new layer'; since = at; }

      if (focus) y += this.drawEdit(ctx, text, focus, why, y, Math.min(stripTop - M - y, 420), (now - since) / SHOW_EDIT) + 14;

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
      if (!on.length && !focus) focus = null;
      if (!on.length && !this.layers().some((l) => l.on) && !focus) text('silence. add a layer.', VW / 2, y + 60, 32, MUTED, 500, 'center');

      text('highway-score.josephdigiuseppe.fun', VW / 2, VH - 44, 30, ACCENT, 600, 'center');
      requestAnimationFrame(draw);
    };
    requestAnimationFrame(draw);
    return out.captureStream(30);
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

  // Resolves with { blob, name } once the file is finished.
  stop() {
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
