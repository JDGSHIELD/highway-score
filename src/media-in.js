import { VoiceCleaner } from './voice.js';

// Your camera and microphone: turning them on, choosing which device, a live mic meter,
// and plain-language help when the browser or the computer blocks them.

const isMac = /Mac/i.test(navigator.platform || navigator.userAgent);
const isIOS = /iPhone|iPad/i.test(navigator.userAgent);

// What to tell someone when getUserMedia fails, by error name.
export function explain(err, what) {
  const name = err?.name || '';
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)
    return `This page can’t reach your ${what} here. Open it over https in Chrome, Edge or Safari.`;
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    const site = isIOS
      ? `Settings › Safari › ${what === 'camera' ? 'Camera' : 'Microphone'} › Allow, then reload.`
      : `Click the icon left of the web address, set ${what === 'camera' ? 'Camera' : 'Microphone'} to Allow, then reload.`;
    const os = isMac
      ? ` If it’s already allowed there: System Settings › Privacy & Security › ${what === 'camera' ? 'Camera' : 'Microphone'} › turn on your browser, then quit and reopen it.`
      : !isIOS ? ` If it’s already allowed there: Windows Settings › Privacy & security › ${what === 'camera' ? 'Camera' : 'Microphone'} › allow desktop apps.` : '';
    return `Your ${what} is blocked. ${site}${os}`;
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return `No ${what} found. Plug one in (or pick another in the list) and try again.`;
  if (name === 'NotReadableError' || name === 'AbortError')
    return `Your ${what} is busy in another app (Zoom, Loom, OBS, FaceTime…). Close it there and try again.`;
  return `Couldn’t start your ${what}: ${err?.message || name || 'unknown error'}`;
}

// Fills a <select> with the devices of one kind; keeps the current choice if it still exists.
async function listDevices(select, kind, currentId) {
  const all = await navigator.mediaDevices.enumerateDevices();
  const devs = all.filter((d) => d.kind === kind);
  select.innerHTML = devs.map((d, i) => `<option value="${d.deviceId}">${(d.label || `${kind === 'videoinput' ? 'Camera' : 'Mic'} ${i + 1}`).replace(/[<>&]/g, '')}</option>`).join('');
  if (currentId && devs.some((d) => d.deviceId === currentId)) select.value = currentId;
  select.hidden = devs.length < 2;
}

export class MediaIn {
  // els: { video, face, camBtn, micBtn, cleanBtn, camSel, micSel, meter }
  constructor(els, { onMic, onError }) {
    Object.assign(this, els, { onMic, onError });
    this.cam = null;
    this.mic = null; // what gets recorded (cleaned, if Clean voice is on)
    this.raw = null; // the device stream itself
    this.cleaner = new VoiceCleaner();
    try { this.clean = localStorage.getItem('hs:clean-voice') !== '0'; } catch { this.clean = true; }
    this.touched = { cam: false, mic: false };
    this.camBtn.addEventListener('click', () => { this.touched.cam = true; return this.cam ? this.stopCam() : this.startCam(); });
    this.micBtn.addEventListener('click', () => { this.touched.mic = true; return this.mic ? this.stopMic() : this.startMic(); });
    this.camSel.addEventListener('change', () => this.startCam(this.camSel.value));
    this.micSel.addEventListener('change', () => this.startMic(this.micSel.value));
    this.cleanBtn.setAttribute('aria-pressed', String(this.clean));
    this.cleanBtn.addEventListener('click', () => this.setClean(!this.clean));
  }

  // Before a take: turn on whatever the person hasn't deliberately switched off.
  async ensureForTake() {
    if (!this.cam && !this.touched.cam) await this.startCam();
    if (!this.mic && !this.touched.mic) await this.startMic();
  }

  async startCam(deviceId) {
    this.stopCam(true);
    try {
      this.cam = await navigator.mediaDevices.getUserMedia({
        video: { ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: 'user' }), width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
    } catch (err) {
      this.cam = null;
      this.camBtn.setAttribute('aria-pressed', 'false');
      return this.onError(explain(err, 'camera'));
    }
    this.video.srcObject = this.cam;
    this.video.play().catch(() => {});
    this.face.hidden = false;
    this.camBtn.setAttribute('aria-pressed', 'true');
    this.onError('');
    const id = this.cam.getVideoTracks()[0]?.getSettings().deviceId;
    await listDevices(this.camSel, 'videoinput', id);
  }

  stopCam(keepUi = false) {
    this.cam?.getTracks().forEach((t) => t.stop());
    this.cam = null;
    this.video.srcObject = null;
    if (keepUi) return;
    this.face.hidden = true;
    this.camSel.hidden = true;
    this.camBtn.setAttribute('aria-pressed', 'false');
  }

  setClean(on) {
    this.clean = on;
    try { localStorage.setItem('hs:clean-voice', on ? '1' : '0'); } catch { /* fine */ }
    this.cleanBtn.setAttribute('aria-pressed', String(on));
    if (this.mic) this.startMic(this.micSel.value || undefined);
  }

  async startMic(deviceId) {
    this.stopMic(true);
    try {
      // With Clean voice on, our own chain does the noise removal and levelling better
      // than the browser's, whose auto-gain pumps and whose suppressor sounds watery.
      this.raw = await navigator.mediaDevices.getUserMedia({
        audio: { ...(deviceId ? { deviceId: { exact: deviceId } } : {}), echoCancellation: true, noiseSuppression: !this.clean, autoGainControl: !this.clean, channelCount: 1 },
      });
      this.mic = this.raw;
      if (this.clean) {
        try { this.mic = await this.cleaner.process(this.raw); } catch (err) {
          this.onError(`Voice cleanup couldn’t start (${err.message}); recording the plain mic.`);
          this.mic = this.raw;
        }
      }
    } catch (err) {
      this.mic = null;
      this.raw = null;
      this.micBtn.setAttribute('aria-pressed', 'false');
      this.onMic(null);
      return this.onError(explain(err, 'microphone'));
    }
    this.micBtn.setAttribute('aria-pressed', 'true');
    this.onError('');
    this.onMic(this.mic);
    this.startMeter();
    const id = this.raw.getAudioTracks()[0]?.getSettings().deviceId;
    await listDevices(this.micSel, 'audioinput', id);
  }

  stopMic(keepUi = false) {
    this.raw?.getTracks().forEach((t) => t.stop());
    this.raw = null;
    this.cleaner.stop();
    this.mic = null;
    this.stopMeter();
    if (keepUi) return;
    this.micSel.hidden = true;
    this.micBtn.setAttribute('aria-pressed', 'false');
    this.onMic(null);
  }

  // A live level bar, so you can see the mic is hearing you before you record.
  startMeter() {
    this.actx ||= new (window.AudioContext || window.webkitAudioContext)();
    this.actx.resume();
    const src = this.actx.createMediaStreamSource(this.mic);
    const an = this.actx.createAnalyser();
    an.fftSize = 1024;
    src.connect(an); // not to the speakers
    const buf = new Float32Array(an.fftSize);
    const bar = this.meter.querySelector('i');
    this.meter.hidden = false;
    let peak = 0;
    const tick = () => {
      if (!this.mic) return;
      an.getFloatTimeDomainData(buf);
      let sum = 0;
      for (const v of buf) sum += v * v;
      const db = 20 * Math.log10(Math.sqrt(sum / buf.length) + 1e-6); // -120..0
      const level = Math.max(0, Math.min(1, (db + 60) / 60));
      peak = Math.max(level, peak - 0.02);
      bar.style.width = `${Math.round(peak * 100)}%`;
      bar.classList.toggle('hot', peak > 0.9);
      this.meterRaf = requestAnimationFrame(tick);
    };
    this.meterSrc = src;
    tick();
  }

  stopMeter() {
    cancelAnimationFrame(this.meterRaf);
    this.meterSrc?.disconnect();
    this.meterSrc = null;
    this.meter.hidden = true;
  }
}
