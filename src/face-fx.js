import loaderUrl from '@mediapipe/tasks-vision/vision_wasm_internal.js?url';
import wasmUrl from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url';

// Your camera, with what's behind you blurred or replaced. The person is cut out on the
// phone itself (MediaPipe's selfie segmenter, ~15 MB, loaded only when a look is picked);
// nothing leaves the device.
//
// Looks:
//   plain — the camera as is
//   blur  — what's behind you, blurred
//   road  — the live highway behind you
//   car   — an old-movie driving shot: you in the driver's seat seen through the windshield,
//           the live highway rear-projected behind you, in 1950s black and white

export const LOOKS = [
  { id: 'plain', label: 'Camera as is' },
  { id: 'blur', label: 'Blur behind you' },
  { id: 'road', label: 'The road behind you' },
  { id: 'car', label: 'In the car (1950s film)' },
];

const MODEL = `${import.meta.env.BASE_URL}models/selfie_segmenter.tflite`;
export const W = 1080, H = 420; // the camera strip in a vertical take

const canvas2 = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

export class FaceFX {
  // video: the <video> with your camera. road: the #view canvas (the live feed).
  constructor(video, road) {
    Object.assign(this, { video, road });
    this.look = 'plain';
    this.canvas = canvas2(W, H);
    this.ctx = this.canvas.getContext('2d');
    this.small = canvas2(256, 144); // what the segmenter sees
    this.mask = canvas2(256, 144); // white where you are
    this.person = canvas2(W, H);
    this.soft = canvas2(Math.round(W / 14), Math.round(H / 14)); // for blurring by shrinking
    this.prev = null;
    this.seg = null;
    this.loading = null;
    this.lastSeg = 0;
    this.grain = Array.from({ length: 4 }, () => {
      const c = canvas2(270, 105), g = c.getContext('2d'), d = g.createImageData(270, 105);
      for (let i = 0; i < d.data.length; i += 4) { const v = Math.random() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; }
      g.putImageData(d, 0, 0);
      return c;
    });
    this.loop = this.loop.bind(this);
  }

  // True when the strip should come from this.canvas instead of the raw camera.
  get active() { return this.look !== 'plain' && !!this.seg && !!this.video.videoWidth; }

  async setLook(id) {
    this.look = LOOKS.some((l) => l.id === id) ? id : 'plain';
    if (this.look === 'plain') return;
    if (!this.seg) {
      this.loading ||= import('@mediapipe/tasks-vision').then(({ ImageSegmenter }) => ImageSegmenter.createFromOptions(
        { wasmLoaderPath: loaderUrl, wasmBinaryPath: wasmUrl },
        { baseOptions: { modelAssetPath: MODEL, delegate: 'CPU' }, runningMode: 'VIDEO', outputConfidenceMasks: true, outputCategoryMask: false },
      )).then((s) => { this.seg = s; }, (err) => { this.loading = null; throw err; });
      await this.loading;
    }
    if (!this.running) { this.running = true; requestAnimationFrame(this.loop); }
  }

  loop(now) {
    if (this.look === 'plain') { this.running = false; return; }
    requestAnimationFrame(this.loop);
    const v = this.video;
    if (!this.seg || !v.videoWidth || v.readyState < 2) return;
    // Cut-out ~30 times a second; drawing every frame.
    if (now - this.lastSeg > 32) {
      this.lastSeg = now;
      const sh = Math.round(256 * v.videoHeight / v.videoWidth);
      if (this.small.height !== sh) { this.small.height = this.mask.height = sh; this.prev = null; }
      this.small.getContext('2d').drawImage(v, 0, 0, 256, sh);
      try {
        this.seg.segmentForVideo(this.small, now, (res) => this.takeMask(res));
      } catch { /* a dropped frame */ }
    }
    this.draw(now);
  }

  takeMask(res) {
    const m = res.confidenceMasks?.[0];
    if (!m) return;
    const conf = m.getAsFloat32Array();
    const w = this.mask.width, h = this.mask.height;
    if (conf.length !== w * h) return;
    if (!this.prev || this.prev.length !== conf.length) this.prev = new Float32Array(conf);
    const g = this.mask.getContext('2d'), img = g.createImageData(w, h), d = img.data;
    for (let i = 0; i < conf.length; i++) {
      const c = this.prev[i] = this.prev[i] * 0.45 + conf[i] * 0.55; // steadier edges
      const a = Math.min(1, Math.max(0, (c - 0.35) / 0.3));
      d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = 255; d[i * 4 + 3] = a * 255;
    }
    g.putImageData(img, 0, 0);
  }

  // src drawn to fill (x, y, w, h), cropped to fit; mirrored like a selfie when asked.
  cover(g, src, sw, sh, x, y, w, h, mirror) {
    const s = Math.max(w / sw, h / sh), cw = w / s, ch = h / s;
    const sx = (sw - cw) / 2, sy = (sh - ch) / 2;
    g.save();
    if (mirror) { g.translate(x + w, y); g.scale(-1, 1); g.drawImage(src, sx, sy, cw, ch, 0, 0, w, h); }
    else g.drawImage(src, sx, sy, cw, ch, x, y, w, h);
    g.restore();
  }

  // You, cut out, filling (x, y, w, h) of the output.
  drawPerson(x, y, w, h) {
    const v = this.video, p = this.person, g = p.getContext('2d');
    if (p.width !== w || p.height !== h) { p.width = w; p.height = h; }
    g.globalCompositeOperation = 'source-over';
    g.clearRect(0, 0, w, h);
    this.cover(g, v, v.videoWidth, v.videoHeight, 0, 0, w, h, true);
    g.globalCompositeOperation = 'destination-in';
    g.imageSmoothingQuality = 'high';
    this.cover(g, this.mask, this.mask.width, this.mask.height, 0, 0, w, h, true);
    g.globalCompositeOperation = 'source-over';
    this.ctx.drawImage(p, x, y);
  }

  blurred(src, sw, sh, mirror, shrink = 14) {
    const s = this.soft, g = s.getContext('2d');
    const w = Math.round(W / shrink), h = Math.round(H / shrink);
    if (s.width !== w || s.height !== h) { s.width = w; s.height = h; }
    g.imageSmoothingQuality = 'high';
    this.cover(g, src, sw, sh, 0, 0, w, h, mirror);
    this.ctx.imageSmoothingQuality = 'high';
    this.ctx.drawImage(s, 0, 0, W, H);
  }

  draw(now) {
    const g = this.ctx, v = this.video, road = this.road;
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    if (this.look === 'blur') {
      this.blurred(v, v.videoWidth, v.videoHeight, true);
      this.drawPerson(0, 0, W, H);
    } else if (this.look === 'road') {
      g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
      if (road.width) this.cover(g, road, road.width, road.height, 0, 0, W, H, false);
      this.drawPerson(0, 0, W, H);
    } else if (this.look === 'car') {
      this.drawCar(now);
    }
  }

  drawCar(now) {
    const g = this.ctx, road = this.road;
    // Rear projection: the live road, a little soft, a little dim, swaying with the car.
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    const sway = Math.sin(now / 900) * 6, bob = Math.sin(now / 370) * 2;
    if (road.width) {
      g.save(); g.translate(sway, bob);
      this.blurred(road, road.width, road.height, false, 3);
      g.restore();
      g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(0, 0, W, H);
    }
    // You, in the driver's seat (on the right, as seen through the windshield).
    g.save(); g.translate(-sway * 0.3, bob * 0.5);
    this.drawPerson(280, 0, 800, 450);
    g.restore();

    // Steering wheel, in front of you.
    g.save();
    g.strokeStyle = '#121110'; g.lineWidth = 26;
    g.beginPath(); g.ellipse(690, 400, 230, 84, 0, Math.PI * 1.04, Math.PI * 1.96); g.stroke();
    g.strokeStyle = 'rgba(255,255,255,0.12)'; g.lineWidth = 4;
    g.beginPath(); g.ellipse(690, 394, 230, 82, 0, Math.PI * 1.12, Math.PI * 1.6); g.stroke();
    g.restore();

    // The car around the glass: body, A-pillars, roof, hood, chrome trim, mirror, wipers.
    const top = 22, base = 352;
    const glass = new Path2D();
    glass.moveTo(150, top + 14); glass.quadraticCurveTo(540, top - 8, 930, top + 14);
    glass.lineTo(1040, base - 18); glass.quadraticCurveTo(540, base + 10, 40, base - 18);
    glass.closePath();
    const body = new Path2D(); body.rect(0, 0, W, H); body.addPath(glass);
    // Glare on the glass.
    g.save(); g.clip(glass);
    const glare = g.createLinearGradient(0, 0, W, H);
    glare.addColorStop(0.18, 'rgba(255,255,255,0)'); glare.addColorStop(0.26, 'rgba(255,255,255,0.10)');
    glare.addColorStop(0.31, 'rgba(255,255,255,0)'); glare.addColorStop(0.62, 'rgba(255,255,255,0)');
    glare.addColorStop(0.66, 'rgba(255,255,255,0.06)'); glare.addColorStop(0.7, 'rgba(255,255,255,0)');
    g.fillStyle = glare; g.fillRect(0, 0, W, H);
    g.restore();
    const paint = g.createLinearGradient(0, 0, 0, H);
    paint.addColorStop(0, '#1d1f22'); paint.addColorStop(0.75, '#2a2d31'); paint.addColorStop(1, '#0d0e10');
    g.fillStyle = paint; g.fill(body, 'evenodd');
    g.strokeStyle = 'rgba(230,230,220,0.55)'; g.lineWidth = 5; g.stroke(glass); // chrome trim
    // Hood shine.
    g.fillStyle = 'rgba(255,255,255,0.06)';
    g.beginPath(); g.ellipse(540, base + 52, 420, 18, 0, 0, Math.PI * 2); g.fill();
    // Rear-view mirror.
    g.fillStyle = '#101112';
    g.fillRect(536, top, 8, 26);
    g.beginPath(); g.roundRect(470, top + 22, 140, 36, 12); g.fill();
    // Wipers resting on the glass.
    g.strokeStyle = '#0a0a0a'; g.lineWidth = 6; g.lineCap = 'round';
    g.beginPath(); g.moveTo(180, base - 14); g.lineTo(480, base - 40); g.stroke();
    g.beginPath(); g.moveTo(600, base - 10); g.lineTo(900, base - 38); g.stroke();

    // 1950s film: black and white with a punchy contrast, grain, flicker, vignette, the odd scratch.
    g.save();
    g.globalCompositeOperation = 'saturation'; g.fillStyle = '#808080'; g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = 'soft-light'; g.globalAlpha = 0.55; g.drawImage(this.canvas, 0, 0);
    g.globalCompositeOperation = 'overlay'; g.globalAlpha = 0.2;
    g.drawImage(this.grain[(Math.random() * 4) | 0], 0, 0, W, H);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = Math.random() * 0.07; g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    g.globalAlpha = 1;
    const vig = g.createRadialGradient(W / 2, H / 2, H * 0.45, W / 2, H / 2, W * 0.62);
    vig.addColorStop(0, 'rgba(0,0,0,0)'); vig.addColorStop(1, 'rgba(0,0,0,0.7)');
    g.fillStyle = vig; g.fillRect(0, 0, W, H);
    if (Math.random() < 0.08) {
      g.strokeStyle = 'rgba(235,235,235,0.35)'; g.lineWidth = 1.5;
      const x = Math.random() * W; g.beginPath(); g.moveTo(x, 0); g.lineTo(x + (Math.random() - 0.5) * 20, H); g.stroke();
    }
    g.restore();
  }
}
