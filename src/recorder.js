// Records what Highway Score plays, straight from the audio graph (no speakers),
// plus your mic if it's on. The picture can be:
//   'vertical' — a 1080×1920 TikTok frame: the picture, the monitors, the pinned layer and your face
//   'tab'      — the whole tab as you see it (layers, monitors, face bubble)
//   'picture'  — just the picture canvas
//   'audio'    — no picture
import * as Tone from 'tone';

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
const FACE = 380;

export class Recorder {
  // picture: the #view canvas. face: the <video> showing your camera.
  constructor({ picture, face }) {
    Object.assign(this, { picture, face });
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
    if (mode === 'tab' || mode === 'vertical') {
      const display = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 30, displaySurface: 'browser' },
        audio: false, // the mix comes from the audio graph, clean
        preferCurrentTab: true,
        selfBrowserSurface: 'include',
        surfaceSwitching: 'exclude',
      });
      this.cleanups.push(() => display.getTracks().forEach((t) => t.stop()));
      display.getVideoTracks()[0].addEventListener('ended', () => this.onAutoStop?.());
      videoTracks = mode === 'tab' ? display.getVideoTracks() : this.compose(display).getVideoTracks();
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

  // Draws the shared tab into a 9:16 frame, cropping out the parts that matter.
  compose(display) {
    const tab = Object.assign(document.createElement('video'), { muted: true, playsInline: true, srcObject: display });
    tab.play();
    const out = Object.assign(document.createElement('canvas'), { width: VW, height: VH });
    const ctx = out.getContext('2d');
    let running = true;
    this.cleanups.push(() => { running = false; tab.srcObject = null; });

    // Where an element sits in the captured frame, if it's on screen.
    const cropOf = (el) => {
      if (!el || !el.offsetParent || !tab.videoWidth) return null;
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4 || r.bottom <= 0 || r.top >= innerHeight || r.right <= 0 || r.left >= innerWidth) return null;
      const k = tab.videoWidth / innerWidth;
      const x = Math.max(0, r.left), y = Math.max(0, r.top);
      const w = Math.min(innerWidth, r.right) - x, h = Math.min(innerHeight, r.bottom) - y;
      return { sx: x * k, sy: y * k, sw: w * k, sh: h * k };
    };
    // Fit a crop into the frame width and maxH, centred; returns the height used.
    const place = (c, top, maxH) => {
      if (!c || maxH < 40) return 0;
      const s = Math.min((VW - 2 * M) / c.sw, maxH / c.sh);
      const w = c.sw * s, h = c.sh * s;
      ctx.drawImage(tab, c.sx, c.sy, c.sw, c.sh, (VW - w) / 2, top, w, h);
      return h;
    };

    const draw = () => {
      if (!running) return;
      ctx.fillStyle = '#0d1112';
      ctx.fillRect(0, 0, VW, VH);
      // The picture, straight from its canvas at full quality.
      const ph = Math.round(VW * this.picture.height / this.picture.width);
      ctx.drawImage(this.picture, 0, 0, VW, ph);
      let y = ph + M;
      const face = this.face && this.face.srcObject && this.face.videoWidth ? this.face : null;
      const bottom = VH - M - (face ? FACE + M : 60);
      const mon = cropOf(document.querySelector('.monitors'));
      if (mon) y += place(mon, y, 300) + M;
      const layer = document.querySelector('.layer.pinned') || document.querySelector('.layer');
      place(cropOf(layer), y, bottom - y);
      if (face) {
        // Mirrored, in a circle, bottom left.
        const fx = M, fy = VH - M - FACE;
        const s = Math.min(face.videoWidth, face.videoHeight);
        ctx.save();
        ctx.beginPath();
        ctx.arc(fx + FACE / 2, fy + FACE / 2, FACE / 2, 0, Math.PI * 2);
        ctx.clip();
        ctx.translate(fx + FACE, fy);
        ctx.scale(-1, 1);
        ctx.drawImage(face, (face.videoWidth - s) / 2, (face.videoHeight - s) / 2, s, s, 0, 0, FACE, FACE);
        ctx.restore();
        ctx.lineWidth = 6;
        ctx.strokeStyle = '#7fb3b0';
        ctx.beginPath();
        ctx.arc(fx + FACE / 2, fy + FACE / 2, FACE / 2 - 3, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = '#7fb3b0';
      ctx.font = '600 34px ui-sans-serif, system-ui, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText('Highway Score', VW - M, VH - M - 10);
      requestAnimationFrame(draw);
    };
    requestAnimationFrame(draw);
    return out.captureStream(30);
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
