// Records what the page plays, straight from the audio graph (no speakers, no mic),
// optionally with the picture canvas, into a file you can post.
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
const extOf = (type) => (type.startsWith('video/mp4') ? 'mp4' : type.startsWith('audio/mp4') ? 'm4a' : type.startsWith('audio') ? 'webm' : 'webm');
const stamp = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};

export const recordingSupported = () => typeof MediaRecorder !== 'undefined' && pickType(AUDIO_TYPES) !== null;

export class Recorder {
  constructor(canvas) {
    this.canvas = canvas;
    this.rec = null;
    this.tap = null;
    this.started = 0;
  }

  get recording() { return !!this.rec && this.rec.state === 'recording'; }
  elapsed() { return this.recording ? (performance.now() - this.started) / 1000 : 0; }

  // mode: 'video' (picture + sound) or 'audio' (sound only).
  start(mode = 'video') {
    if (this.recording) return;
    const ctx = Tone.getContext().rawContext;
    this.tap = ctx.createMediaStreamDestination();
    // Everything audible passes through Tone's destination; tap it there.
    Tone.getDestination().connect(this.tap);
    const tracks = [...this.tap.stream.getAudioTracks()];
    let type;
    if (mode === 'video' && this.canvas.captureStream) {
      tracks.unshift(...this.canvas.captureStream(30).getVideoTracks());
      type = pickType(VIDEO_TYPES);
    } else {
      mode = 'audio';
      type = pickType(AUDIO_TYPES);
    }
    const opts = type ? { mimeType: type } : {};
    if (mode === 'video') Object.assign(opts, { videoBitsPerSecond: 8_000_000, audioBitsPerSecond: 256_000 });
    else opts.audioBitsPerSecond = 256_000;
    this.mode = mode;
    this.chunks = [];
    this.rec = new MediaRecorder(new MediaStream(tracks), opts);
    this.rec.ondataavailable = (e) => { if (e.data.size) this.chunks.push(e.data); };
    this.rec.start(1000);
    this.started = performance.now();
  }

  // Resolves with { blob, name } once the file is finished.
  stop() {
    if (!this.rec) return Promise.resolve(null);
    const rec = this.rec;
    return new Promise((resolve) => {
      rec.onstop = () => {
        try { Tone.getDestination().disconnect(this.tap); } catch { /* already gone */ }
        for (const t of rec.stream.getTracks()) t.stop();
        const type = rec.mimeType || (this.mode === 'video' ? 'video/webm' : 'audio/webm');
        const blob = new Blob(this.chunks, { type });
        this.rec = null;
        this.tap = null;
        resolve({ blob, name: `highway-score-${stamp()}.${extOf(type)}` });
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
