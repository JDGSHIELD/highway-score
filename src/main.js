import { inject } from '@vercel/analytics';
import { ev } from './events.js';
import { W, H, analyze, sample, setCaptionMask } from './analysis.js';
import { ZONES, ZoneMap, zoneStats, zoneLayers } from './zones.js';
import { loadCameras, loadImage } from './cameras.js';
import { Score } from './music.js';
import { Tracker } from './vehicles.js';
import { playStream } from './video.js';
import { Mixer, newLayer, SCALES, NOTE_NAMES } from './mixer.js';
import { Palette } from './palette.js';
import { Flow } from './flow.js';
import { readSignals, SIGNALS, APPLY } from './signals.js';
import { Monitors } from './monitors.js';
import { LayerUI, swatchOf, describe } from './layers-ui.js';
import { cleanLayers, decodeMix, mixOf, shareLink } from './presets.js';
import { PresetsUI } from './presets-ui.js';
import { Tour } from './tour.js';

// Initialize Vercel Web Analytics
inject();
import { INSTRUMENTS } from './instruments.js';
import { FaceFX, LOOKS } from './face-fx.js';
import { Recorder, FRAMES, recordingSupported, tabCaptureSupported, download } from './recorder.js';
import { offer, ext, stamp } from './rec.js';
import { MediaIn } from './media-in.js';
import { VoiceUI } from './voice-ui.js';

const $ = (id) => document.getElementById(id);
const view = $('view');
const viewCtx = view.getContext('2d');
const SCALE = view.width / W;

const makeCanvas = (opts) => {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  return [c, c.getContext('2d', opts)];
};
// base = the camera alone; comp = camera + paint, which is what the music hears.
const [base, baseCtx] = makeCanvas();
const [snap, snapCtx] = makeCanvas();
const [comp, compCtx] = makeCanvas({ willReadFrequently: true });
const [paint, paintCtx] = makeCanvas();

const score = new Score();
const mixer = new Mixer();
mixer.makeScore = () => score;
const palette = new Palette();
const tracker = new Tracker();
const flow = new Flow();
const zm = new ZoneMap();
tracker.zoneMap = zm.map;
tracker.useZones = () => zm.custom;
const FADE_MS = 4000;
const DRIFT_MS = 20_000;
const TRACK_MS = 100;
const ZONE_MS = 150;
const GLOW_MS = 900;
const STRIP_REFRESH_MS = 10 * 60_000;
const STILL_REFRESH_MS = 60_000;

const state = {
  cameras: [],
  cam: null,
  stream: null,         // { video, stop }
  videoOk: false,
  still: null,          // image shown when not live
  kind: 'none',         // video | image | none
  mode: 'live',         // live | held | drift
  fadeStart: -Infinity,
  frames: [],
  frameIndex: -1,
  lastData: null,
  lastAnalysis: 0,
  lastTrack: 0,
  lastZones: 0,
  layers: [],
  layersVersion: -1,
  glow: ZONES.map(() => -Infinity),
  tool: 'pick',      // pick | wire | paint | zones
  wireDraft: null,
  boxDraft: null,     // a motion box being drawn
  boxFor: null,       // the motion layer whose box is being redrawn (null: a new layer)
  wireFor: null,      // the tripwire whose line is being redrawn (null: a new tripwire)
  lastFlow: 0,
  motionGlow: new Map(),
  lastPos: new Map(), // track id -> last position, for tripwire crossings
  wireGlow: new Map(),
  lastPalette: 0,
  upload: null,
  zoneBrush: 1,
  rings: [],
  token: 0,
};

/* ---------- sources ---------- */

function beginFade() {
  snapCtx.clearRect(0, 0, W, H);
  snapCtx.drawImage(base, 0, 0);
  state.fadeStart = performance.now();
  tracker.reset();
  flow.reset();
}

function showVideo() {
  beginFade();
  state.kind = 'video';
}

function showImage(img) {
  beginFade();
  state.still = img;
  state.kind = 'image';
}

function drawSource(ctx) {
  if (state.kind === 'video' && state.stream?.video.readyState >= 2) {
    ctx.drawImage(state.stream.video, 0, 0, W, H);
    return true;
  }
  if (state.kind === 'image' && state.still) {
    // Caltrans stills are 320x260 with a timestamp bar along the bottom.
    const img = state.still;
    const crop = img.naturalHeight * (22 / 260);
    ctx.drawImage(img, 0, 0, img.naturalWidth, img.naturalHeight - crop, 0, 0, W, H);
    return true;
  }
  return false;
}

async function selectCamera(cam) {
  const token = ++state.token;
  state.cam = cam;
  setCaptionMask(true);
  if (state.upload) { URL.revokeObjectURL(state.upload); state.upload = null; }
  document.querySelector('.history').hidden = false;
  history.replaceState(null, '', `#${cam.id}`);
  score.setCamera(cam);
  zm.load(cam.id);
  stopDrift();
  clearInterval(state.stillTimer);
  state.stream?.stop();
  state.stream = null;
  state.videoOk = false;
  state.mode = 'live';
  $('live').hidden = true;
  $('camera-meta').textContent = `${cam.routeName} · ${cam.place} · ${cam.elevation.toLocaleString()} ft`;
  setStatus(`${cam.name} · connecting to live video…`);

  // Show the latest photo right away while the video connects.
  loadImage(cam.still).then((img) => {
    if (token === state.token && !state.videoOk) showImage(img);
  }).catch(() => {});
  buildStrip();

  state.stream = playStream(cam.stream, {
    onReady: () => {
      if (token !== state.token) return;
      state.videoOk = true;
      if (state.mode === 'live') { showVideo(); setStatus(`${cam.name} · live video`); }
    },
    onFail: () => {
      if (token !== state.token) return;
      setStatus(`${cam.name} · live video unavailable, showing the latest photo each minute`);
      state.stillTimer = setInterval(async () => {
        if (state.mode !== 'live') return;
        try { const img = await loadImage(cam.still); if (token === state.token) showImage(img); } catch {}
      }, STILL_REFRESH_MS);
    },
  });
}

/* ---------- history strip ---------- */

function buildStrip() {
  const cam = state.cam;
  const strip = $('strip');
  strip.replaceChildren();
  state.frames = [...cam.history.map((h) => ({ ...h, img: null })), { ago: 0, url: cam.still, img: null, live: true }];

  state.frames.forEach((frame, i) => {
    const btn = document.createElement('button');
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = `${frame.url}?t=${Date.now()}`;
    img.alt = '';
    img.onload = () => { frame.img = img; };
    img.onerror = () => { if (!frame.live) btn.remove(); };
    const minutes = frame.ago * cam.historyMinutes;
    const label = document.createElement('span');
    label.textContent = frame.live ? 'live' : minutes >= 60 ? `−${(minutes / 60).toFixed(minutes % 60 ? 1 : 0)}h` : `−${minutes}m`;
    btn.title = frame.live ? 'Live video' : `About ${minutes} minutes ago`;
    btn.append(img, label);
    btn.addEventListener('click', () => (frame.live ? goLive() : holdFrame(i)));
    strip.append(btn);
  });
  markStrip(state.mode === 'live' ? state.frames.length - 1 : state.frameIndex);
  strip.scrollLeft = strip.scrollWidth;
}

function markStrip(i) {
  state.frameIndex = i;
  [...$('strip').children].forEach((b, j) => b.setAttribute('aria-current', String(j === i)));
}

function holdFrame(i) {
  const frame = state.frames[i];
  if (!frame?.img) return;
  stopDrift();
  state.mode = 'held';
  showImage(frame.img);
  markStrip(i);
  $('live').hidden = false;
  setStatus(`${state.cam.name} · holding a photo from about ${frame.ago * state.cam.historyMinutes} minutes ago`);
}

function goLive() {
  stopDrift();
  state.mode = 'live';
  $('live').hidden = true;
  markStrip(state.frames.length - 1);
  if (state.videoOk) { showVideo(); setStatus(`${state.cam.name} · live video`); }
  else {
    const now = state.frames.at(-1)?.img;
    if (now) showImage(now);
    setStatus(`${state.cam.name} · live video unavailable, showing the latest photo`);
  }
}

function startDrift() {
  state.mode = 'drift';
  $('drift').setAttribute('aria-pressed', 'true');
  $('live').hidden = false;
  let i = 0;
  const step = () => {
    while (i < state.frames.length - 1 && !state.frames[i].img) i++;
    if (i >= state.frames.length - 1) { goLive(); return; }
    showImage(state.frames[i].img);
    markStrip(i);
    setStatus(`${state.cam.name} · drifting · about ${state.frames[i].ago * state.cam.historyMinutes} minutes ago`);
    i++;
    state.driftTimer = setTimeout(step, DRIFT_MS);
  };
  step();
}

function stopDrift() {
  clearTimeout(state.driftTimer);
  $('drift').setAttribute('aria-pressed', 'false');
}

function setStatus(text) { $('status').textContent = text; }

/* ---------- painting ---------- */

const COLORS = ['#f4d35e', '#ee964b', '#e5484d', '#c86bfa', '#3e7cf0', '#2fb67c', '#ffffff', '#111111'];
const brush = { color: COLORS[0], erase: false, down: false, last: null };

function buildSwatches() {
  const wrap = $('swatches');
  COLORS.forEach((c, i) => {
    const b = document.createElement('button');
    b.className = 'swatch';
    b.style.background = c;
    b.setAttribute('aria-label', `Paint color ${c}`);
    b.setAttribute('aria-pressed', String(i === 0));
    b.addEventListener('click', () => {
      brush.color = c;
      brush.erase = false;
      $('eraser').setAttribute('aria-pressed', 'false');
      [...wrap.children].forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    });
    wrap.append(b);
  });
}

function toImage(e) {
  const r = view.getBoundingClientRect();
  return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
}

function stroke(from, to) {
  paintCtx.save();
  paintCtx.globalCompositeOperation = brush.erase ? 'destination-out' : 'source-over';
  paintCtx.strokeStyle = brush.color;
  paintCtx.lineWidth = Number($('brush-size').value);
  paintCtx.lineCap = 'round';
  paintCtx.lineJoin = 'round';
  paintCtx.beginPath();
  paintCtx.moveTo(from.x, from.y);
  paintCtx.lineTo(to.x, to.y);
  paintCtx.stroke();
  paintCtx.restore();
}

function hexColor(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const s = max ? (max - min) / max : 0;
  let h = 0;
  if (max !== min) {
    if (max === r) h = ((g - b) / (max - min)) % 6;
    else if (max === g) h = (b - r) / (max - min) + 2;
    else h = (r - g) / (max - min) + 4;
    h = (h * 60 + 360) % 360;
  }
  return { h, colorful: s > 0.2 ? 1 : 0, l: (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255, rgb: [r, g, b] };
}

// Painting plays right away, in the instrument of the zone under the brush.
let lastStrike = 0;
function strike(p, force = false) {
  if (brush.erase || !score.playing) return;
  const now = performance.now();
  if (!force && now - lastStrike < 220) return;
  const id = zm.at(p.x, p.y);
  if (!id) return;
  lastStrike = now;
  score.playZone(id, hexColor(brush.color), p.x, p.y, { source: 'paint' });
}

function applyBrush(from, to) {
  if (state.tool === 'zones') {
    zm.line(from, to, Number($('brush-size').value), brush.erase ? 0 : state.zoneBrush);
  } else {
    stroke(from, to);
    strike(to, from === to);
  }
}

view.addEventListener('pointerdown', (e) => {
  view.setPointerCapture(e.pointerId);
  const p = toImage(e);
  if (state.tool === 'pick') { pickColorAt(p); return; }
  if (state.tool === 'wire') { state.wireDraft = { x0: p.x, y0: p.y, x1: p.x, y1: p.y }; return; }
  if (state.tool === 'box') { state.boxDraft = { x0: p.x, y0: p.y, x1: p.x, y1: p.y }; return; }
  brush.down = true;
  brush.last = p;
  applyBrush(brush.last, brush.last);
});
view.addEventListener('pointermove', (e) => {
  if (state.wireDraft) { const p = toImage(e); state.wireDraft.x1 = p.x; state.wireDraft.y1 = p.y; return; }
  if (state.boxDraft) { const p = toImage(e); state.boxDraft.x1 = p.x; state.boxDraft.y1 = p.y; return; }
  if (!brush.down) return;
  const p = toImage(e);
  applyBrush(brush.last, p);
  brush.last = p;
});
const endStroke = () => {
  if (state.wireDraft) {
    const w = state.wireDraft;
    state.wireDraft = null;
    if (Math.hypot(w.x1 - w.x0, w.y1 - w.y0) > 10) {
      const l = state.wireFor && mixer.layers.find((x) => x.id === state.wireFor);
      if (l) { Object.assign(l.source, w); ui.commit(); setTool('pick'); } else addWire(w);
    }
    return;
  }
  if (state.boxDraft) {
    const d = state.boxDraft;
    state.boxDraft = null;
    finishBox(d);
    return;
  }
  if (brush.down && state.tool === 'zones') zm.save();
  brush.down = false;
};
view.addEventListener('pointerup', endStroke);
view.addEventListener('pointercancel', endStroke);

const TOOL_HINTS = {
  pick: 'Touch anything in the picture to give its color a sound.',
  wire: 'Drag a line across the road. Each vehicle that crosses it plucks a note.',
  paint: 'Paint on the picture. The layers hear the paint as part of the road.',
  zones: 'Repaint where the sky, ridge, median and road are for this camera.',
  box: 'Drag a box around what moves: a drum, a lane, the wipers. Tap once for the whole picture. Esc to cancel.',
};
function setTool(tool) {
  state.tool = tool;
  for (const t of ['pick', 'wire', 'paint', 'zones']) $(`tool-${t}`).setAttribute('aria-pressed', String(tool === t));
  const drawing = tool === 'paint' || tool === 'zones';
  $('swatches').hidden = tool !== 'paint';
  $('zone-swatches').hidden = tool !== 'zones';
  $('reset-zones').hidden = tool !== 'zones';
  $('clear').hidden = tool !== 'paint';
  $('fade-wrap').hidden = tool !== 'paint';
  $('brush-wrap').hidden = !drawing;
  $('eraser').hidden = !drawing;
  $('clear-wires').hidden = tool !== 'wire';
  $('tool-hint').textContent = TOOL_HINTS[tool];
  view.style.cursor = tool === 'pick' ? 'copy' : 'crosshair';
  if (tool !== 'box') state.boxFor = null;
  if (tool !== 'wire') state.wireFor = null;
}

function buildZoneSwatches() {
  const wrap = $('zone-swatches');
  ZONES.forEach((z) => {
    const b = document.createElement('button');
    b.className = 'zone-chip';
    b.innerHTML = `<i style="background: rgb(${z.rgb.join(',')})"></i>${z.name}`;
    b.setAttribute('aria-pressed', String(z.id === state.zoneBrush));
    b.addEventListener('click', () => {
      state.zoneBrush = z.id;
      brush.erase = false;
      $('eraser').setAttribute('aria-pressed', 'false');
      [...wrap.children].forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    });
    wrap.append(b);
  });
}
$('tool-paint').addEventListener('click', () => setTool('paint'));
$('tool-pick').addEventListener('click', () => setTool('pick'));
$('tool-wire').addEventListener('click', () => setTool('wire'));
$('clear-wires').addEventListener('click', () => { mixer.layers = mixer.layers.filter((l) => l.source.type !== 'wire'); ui.commit(); });
$('tool-zones').addEventListener('click', () => setTool('zones'));
$('reset-zones').addEventListener('click', () => zm.reset());

$('eraser').addEventListener('click', () => {
  brush.erase = !brush.erase;
  $('eraser').setAttribute('aria-pressed', String(brush.erase));
});
$('clear').addEventListener('click', () => paintCtx.clearRect(0, 0, W, H));

// Paint slowly fades, so the piece always returns to the real road.
setInterval(() => {
  if (!$('fade').checked || brush.down) return;
  paintCtx.save();
  paintCtx.globalCompositeOperation = 'destination-out';
  paintCtx.fillStyle = 'rgba(0,0,0,0.05)';
  paintCtx.fillRect(0, 0, W, H);
  paintCtx.restore();
}, 2000);

/* ---------- render + listen loop ---------- */

let lastFrame = performance.now();
function frame(now) {
  lastFrame = now;

  // The camera alone, cross-fading from the previous source.
  const t = Math.min(1, (now - state.fadeStart) / FADE_MS);
  baseCtx.globalAlpha = 1;
  if (t < 1) baseCtx.drawImage(snap, 0, 0);
  baseCtx.globalAlpha = t;
  const drew = drawSource(baseCtx);
  baseCtx.globalAlpha = 1;

  // What the music hears: camera plus paint.
  compCtx.clearRect(0, 0, W, H);
  compCtx.drawImage(base, 0, 0);
  compCtx.drawImage(paint, 0, 0);

  if (drew) listen(now);
  if (drew) followMotion(now);

  viewCtx.imageSmoothingEnabled = true;
  viewCtx.drawImage(comp, 0, 0, view.width, view.height);
  drawZones(now);
  if ($('show-sight').checked) drawTracks();
  drawScans();
  drawWires(now);
  drawMotion(now);
  drawRings(now);
  if (state.docked) dockCtx.drawImage(view, 0, 0, dockView.width, dockView.height);
  ui.animate(now);

  requestAnimationFrame(frame);
}

function listen(now) {
  const live = state.kind === 'video' && now - state.fadeStart > FADE_MS;

  if (live && now - state.lastTrack > TRACK_MS) {
    const sec = (now - state.lastTrack) / 1000;
    state.lastTrack = now;
    const data = compCtx.getImageData(0, 0, W, H);
    for (const v of tracker.update(data, Math.min(sec, 0.5), now)) { score.vehicle(v); mixer.vehicle(v); }
    checkWires();
  }

  // Zones listen fast, so paint is heard right away.
  if (now - state.lastZones > ZONE_MS) {
    state.lastZones = now;
    const zdata = compCtx.getImageData(0, 0, W, H);
    const stats = zoneStats(zdata, zm);
    score.setZones(stats);
    renderZonePanel(stats);
    const colorLayers = mixer.layers.filter((l) => l.source.type === 'color').map((l) => ({ id: l.id, rgb: l.source.rgb, tol: l.source.tol }));
    const read = palette.read(zdata, colorLayers, ZONE_MS / 1000);
    const scanYs = mixer.layers.filter((l) => l.source.type === 'signal' || l.wave === 'picture').map(scanYOf);
    const signals = readSignals(zdata, scanYs);
    mixer.update({ zones: stats, presence: read.presence, motion: read.motion, onset: read.onset, signals });
    if (!document.hidden) monitors.draw(zdata, signals);
    if (now - state.lastPalette > 600) { state.lastPalette = now; renderPalette(); }
  }

  if (now - state.lastAnalysis > 400) {
    const sec = state.lastAnalysis ? (now - state.lastAnalysis) / 1000 : 0.4;
    const data = compCtx.getImageData(0, 0, W, H);
    const features = analyze(data, state.lastData);
    features.traffic = live ? Math.min(1, tracker.perMinute(now) / 30) : 0;
    features.speed = live ? Math.min(1, tracker.meanSpeed() / 50) : 0;
    state.lastData = data;
    state.lastAnalysis = now;
    score.update(features, sec);
    mixer.inputs.brightness = features.brightness;
    renderMeters(features);
  }
}

function drawTracks() {
  if (state.kind !== 'video') return;
  viewCtx.save();
  viewCtx.font = '600 11px ui-sans-serif, system-ui, sans-serif';
  for (const tr of tracker.tracks) {
    if (!tr.confirmed) continue;
    // Its color, when it has one; otherwise white.
    const colorful = hsvOf([tr.r, tr.g, tr.b]).s > 0.22;
    const col = colorful ? `rgb(${[tr.r, tr.g, tr.b].map((c) => Math.round(Math.min(255, c * 1.3))).join(',')})` : '#fff';
    const fade = tr.missed > 0 ? 0.4 : 1;
    // The trail: where it has been, fading toward the tail.
    const t = tr.trail;
    viewCtx.lineWidth = 2;
    viewCtx.strokeStyle = col;
    for (let i = 1; i < t.length; i++) {
      viewCtx.globalAlpha = fade * 0.8 * (i / t.length);
      viewCtx.beginPath(); viewCtx.moveTo(t[i - 1].x * SCALE, t[i - 1].y * SCALE); viewCtx.lineTo(t[i].x * SCALE, t[i].y * SCALE); viewCtx.stroke();
    }
    if (tr.missed > 0) continue;
    const x = (tr.x - tr.w / 2) * SCALE, y = (tr.y - tr.h / 2) * SCALE;
    viewCtx.globalAlpha = 0.85;
    viewCtx.lineWidth = tr.kind === 'truck' ? 2.5 : 1.5;
    viewCtx.strokeRect(x, y, tr.w * SCALE, tr.h * SCALE);
    // The label: car or truck.
    const label = tr.kind || 'car';
    const lw = viewCtx.measureText(label).width + 8;
    viewCtx.globalAlpha = 0.9;
    viewCtx.fillStyle = col;
    viewCtx.fillRect(x, y - 15, lw, 14);
    viewCtx.fillStyle = colorful ? '#000' : '#111';
    viewCtx.fillText(label, x + 4, y - 4);
  }
  viewCtx.restore();
}

function drawZones(now) {
  if (state.layersVersion !== zm.version) {
    state.layers = zoneLayers(zm);
    state.layersVersion = zm.version;
  }
  viewCtx.save();
  ZONES.forEach((z, i) => {
    let alpha = 0;
    if (state.tool === 'zones') alpha = 0.38;
    else if ($('show-sight').checked) alpha = 0.28 * Math.max(0, 1 - (now - state.glow[i]) / GLOW_MS);
    if (alpha <= 0) return;
    viewCtx.globalAlpha = alpha;
    viewCtx.drawImage(state.layers[i], 0, 0, view.width, view.height);
  });
  viewCtx.restore();
}

function drawRings(now) {
  state.rings = state.rings.filter((r) => now - r.born < 2600);
  viewCtx.save();
  viewCtx.font = '600 13px ui-sans-serif, system-ui, sans-serif';
  for (const r of state.rings) {
    const t = (now - r.born) / 2600;
    viewCtx.globalAlpha = (1 - t) * 0.9;
    viewCtx.strokeStyle = r.color;
    viewCtx.lineWidth = 3;
    viewCtx.beginPath();
    viewCtx.arc(r.x * SCALE, r.y * SCALE, 10 + t * (30 + r.vel * 50), 0, Math.PI * 2);
    viewCtx.stroke();
    if (r.label) {
      viewCtx.fillStyle = '#fff';
      viewCtx.fillText(r.label, r.x * SCALE + 12, r.y * SCALE - 12 - t * 16);
    }
  }
  viewCtx.restore();
}

score.onNote = (n) => {
  const zone = ZONES[n.zone - 1];
  state.glow[n.zone - 1] = performance.now();
  const rgb = n.rgb || zone.rgb;
  state.rings.push({
    x: n.x, y: n.y, vel: n.vel, label: n.note, born: performance.now(),
    color: `rgb(${rgb.map(Math.round).join(',')})`,
  });
  const cell = document.querySelector(`[data-zone-note="${n.zone}"]`);
  if (cell) cell.textContent = n.note;
};

function buildZonePanel() {
  $('zone-list').replaceChildren(...ZONES.map((z) => {
    const row = document.createElement('div');
    row.className = 'zone-row';
    row.dataset.zone = z.id;
    row.innerHTML = `<i style="background: rgb(${z.rgb.join(',')})"></i><span><strong>${z.name}</strong><em>${z.voice}</em></span><b data-zone-note="${z.id}">–</b>`;
    return row;
  }));
}

function renderZonePanel(stats) {
  for (const z of stats) {
    const row = document.querySelector(`.zone-row[data-zone="${z.id}"]`);
    if (row) row.classList.toggle('empty', z.n <= 40);
  }
}

/* ---------- meters ---------- */

const METERS = [
  ['traffic', 'Traffic', 'vehicles per minute lift the pad'],
  ['speed', 'Speed', 'faster traffic, faster harmony'],
  ['brightness', 'Light', 'opens the filter'],
  ['warmth', 'Warmth', 'shifts the mode'],
  ['saturation', 'Color', 'gray plays open fifths'],
  ['contrast', 'Clarity', 'haze adds reverb and wind'],
  ['green', 'Forest', 'thickens the drone'],
  ['snow', 'Snow / white', 'glassy bells, shimmer'],
];

function buildMeters() {
  $('meters').replaceChildren(
    ...METERS.map(([key, label, dest]) => {
      const row = document.createElement('div');
      row.innerHTML = `<div class="meter-top"><span>${label}</span><em>${dest}</em></div><div class="bar"><i data-k="${key}"></i></div>`;
      return row;
    }),
  );
}

let lastKey = '';
function renderMeters(raw) {
  for (const [key] of METERS) {
    const el = document.querySelector(`[data-k="${key}"]`);
    if (el) el.style.width = `${Math.round((raw[key] || 0) * 100)}%`;
  }
  const keyText = score.playing ? score.keyName : `${score.keyName.split(' ')[0]} · press Listen`;
  if (keyText !== lastKey) { $('key').textContent = keyText; lastKey = keyText; }
}

/* ---------- layers ---------- */

const LAYERS_KEY = 'hs:layers';
function loadLayers() {
  // Saved layers go through the same cleaning as shared ones, which also fills in newer fields.
  try { const saved = JSON.parse(localStorage.getItem(LAYERS_KEY)); if (Array.isArray(saved)) return cleanLayers(saved); } catch { /* fine */ }
  return [];
}
function saveLayers() {
  try { localStorage.setItem(LAYERS_KEY, JSON.stringify(mixer.layers)); } catch { /* fine */ }
}
mixer.layers = loadLayers();
const ui = new LayerUI({
  root: $('layers'), picker: $('picker'), mixer, save: saveLayers,
  onPick: () => setTool('pick'),
  onWire: (l) => {
    setTool('wire');
    state.wireFor = l?.id ?? null;
    if (l) $('tool-hint').textContent = `Drag a new line for ${l.name}. Esc keeps it where it is.`;
  },
  onMotion: (l) => { setTool('box'); state.boxFor = l?.id ?? null; },
  onScan: (l, y) => { linkedScan = l.id; monitors.setScanY(y); },
});
$('add-layer').addEventListener('click', () => { $('presets').hidden = true; $('picker').hidden = !$('picker').hidden; });

/* ---------- saving and sharing ---------- */

let toastTimer = 0;
function notify(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 3500);
}
function applyMix(mix) {
  mixer.layers = mix.layers.map((l) => structuredClone(l));
  setGlobals(mix.globals);
  ui.commit();
  presetsUI.render();
  const cam = mix.camera && state.cameras.find((c) => c.id === mix.camera);
  if (cam && cam.id !== state.cam?.id) { $('camera').value = cam.id; selectCamera(cam); }
  notify(`Loaded “${mix.name}”${mix.camera && !cam ? ' (its camera is not in the list, so it plays on this one)' : ''}.${mixer.playing ? '' : ' Press Play.'}`);
}
const presetsUI = new PresetsUI({
  root: $('presets'),
  current: () => ({ layers: mixer.layers, root: mixer.root, scale: mixer.scale, bpm: mixer.bpm, camera: state.cam?.id }),
  load: applyMix,
  notify,
});
$('presets-btn').addEventListener('click', () => {
  $('picker').hidden = true;
  const p = $('presets');
  p.hidden = !p.hidden;
  if (!p.hidden) presetsUI.render();
});

// A shared link carries the mix in ?mix=. Ask before it replaces layers you already have.
async function openSharedMix() {
  const params = new URLSearchParams(location.search);
  const code = params.get('mix');
  if (!code) return;
  params.delete('mix');
  history.replaceState(null, '', `${location.pathname}${params.size ? `?${params}` : ''}${location.hash}`);
  const mix = await decodeMix(code);
  if (!mix) { ev('Shared Mix Opened', { result: 'unreadable' }); return notify('That shared link could not be read. It may have been cut short.'); }
  if (!mixer.layers.length) { ev('Shared Mix Opened', { result: 'loaded' }); return applyMix(mix); }
  const b = $('banner');
  b.innerHTML = '';
  const p = document.createElement('p');
  p.textContent = `Someone shared “${mix.name}” (${mix.layers.length} layers). Load it? It replaces your current layers; save yours first if you want to keep them.`;
  const yes = Object.assign(document.createElement('button'), { className: 'add', textContent: 'Load it' });
  const no = Object.assign(document.createElement('button'), { className: 'ghost', textContent: 'Keep mine' });
  yes.onclick = () => { b.hidden = true; ev('Shared Mix Opened', { result: 'accepted' }); applyMix(mix); };
  no.onclick = () => { b.hidden = true; ev('Shared Mix Opened', { result: 'declined' }); };
  b.append(p, yes, no);
  b.hidden = false;
}
$('add-layer-side').addEventListener('click', () => { $('picker').hidden = false; $('picker').scrollIntoView({ behavior: 'smooth', block: 'center' }); });

const colorName = ({ h, s, v }) => {
  if (v < 0.18) return 'Black';
  if (s < 0.18) return v > 0.8 ? 'White' : 'Gray';
  return ['Red', 'Orange', 'Yellow', 'Lime', 'Green', 'Teal', 'Cyan', 'Sky blue', 'Blue', 'Violet', 'Magenta', 'Pink'][Math.round(h / 30) % 12];
};
function addColorLayer(rgb) {
  const c = hsvOf(rgb);
  // Tapping a color that already has a layer switches that layer on or off instead.
  const near = mixer.layers.find((l) => l.source.type === 'color' && Math.hypot(...l.source.rgb.map((x, i) => x - rgb[i])) < 30);
  if (near) { near.on = !near.on; ui.commit(); return; }
  const layer = newLayer({ type: 'color', rgb: rgb.map(Math.round), tol: 0.14, hsv: { h: c.h, s: c.s, l: c.v } }, { name: colorName(c) });
  ui.add(layer);
}
function hsvOf([r, g, b]) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d) { h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4; h = (h * 60 + 360) % 360; }
  return { h, s: max ? d / max : 0, v: max / 255 };
}
function pickColorAt(p) {
  const c = sample(compCtx.getImageData(0, 0, W, H), p.x, p.y);
  addColorLayer([c.r, c.g, c.b]);
  state.rings.push({ x: p.x, y: p.y, vel: 0.4, label: '', born: performance.now(), color: `rgb(${Math.round(c.r)},${Math.round(c.g)},${Math.round(c.b)})` });
}

function renderPalette() {
  const wrap = $('palette');
  const top = palette.top(10);
  wrap.replaceChildren(...top.map((t) => {
    const b = document.createElement('button');
    b.className = 'pal';
    const active = mixer.layers.find((l) => l.source.type === 'color' && l.on && Math.hypot(...l.source.rgb.map((x, i) => x - t.rgb[i])) < 40);
    b.setAttribute('aria-pressed', String(!!active));
    b.innerHTML = `<i style="background: rgb(${t.rgb.join(',')})"></i><span>${Math.round(t.share * 100)}%</span>`;
    b.setAttribute('aria-label', `${colorName(hsvOf(t.rgb))}, ${Math.round(t.share * 100)} percent of the picture`);
    b.addEventListener('click', () => addColorLayer(t.rgb));
    return b;
  }));
}

/* ---------- motion: how things move inside each motion layer's box ---------- */

const WHOLE = { x0: 0, y0: 0, x1: W, y1: H };
const boxOf = (l) => l.source.box || WHOLE;

// Every new video frame (up to 30 a second): measure the flow in each motion box.
function followMotion(now) {
  if (now - state.lastFlow < 30) return;
  const layers = mixer.layers.filter((l) => l.source.type === 'motion');
  if (!layers.length) return;
  state.lastFlow = now;
  const results = flow.update(comp, layers.map((l) => ({ id: l.id, ...boxOf(l), sens: l.source.sens })), now, videoFrameId());
  if (!results) return;
  for (const [id, r] of results) if (r.hit) state.motionGlow.set(id, now);
  mixer.motionFrame(results);
}

// The video's own count of new frames, so a repeated frame isn't read as everything stopping.
function videoFrameId() {
  const v = state.kind === 'video' ? state.stream?.video : null;
  if (!v || !('requestVideoFrameCallback' in v)) return undefined;
  if (!v.__frames) {
    v.__frames = { n: 0 };
    const count = () => { v.__frames.n++; v.requestVideoFrameCallback(count); };
    v.requestVideoFrameCallback(count);
  }
  return v.__frames.n;
}

// A box was drawn: a new motion layer, or a new place for an existing one.
function finishBox(d) {
  const small = Math.abs(d.x1 - d.x0) < 8 || Math.abs(d.y1 - d.y0) < 8;
  const box = small ? null : { x0: Math.min(d.x0, d.x1), y0: Math.min(d.y0, d.y1), x1: Math.max(d.x0, d.x1), y1: Math.max(d.y0, d.y1) };
  const l = state.boxFor && mixer.layers.find((x) => x.id === state.boxFor);
  if (l) { l.source.box = box || undefined; ui.commit(); }
  else {
    const n = mixer.layers.filter((x) => x.source.type === 'motion').length + 1;
    ui.add(newLayer({ type: 'motion', mode: 'hits', sens: 0.5, ...(box ? { box } : {}) }, { name: `Motion ${n}` }));
  }
  setTool('pick');
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && state.tool === 'box') { state.boxDraft = null; setTool('pick'); }
  if (e.key === 'Escape' && state.wireFor) { state.wireDraft = null; setTool('pick'); }
});

function drawMotion(now) {
  const boxes = mixer.layers.filter((l) => l.source.type === 'motion' && l.source.box);
  viewCtx.save();
  viewCtx.font = '600 12px ui-sans-serif, system-ui, sans-serif';
  for (const l of boxes) {
    const b = l.source.box;
    const glow = Math.max(0, 1 - (now - (state.motionGlow.get(l.id) || -1e9)) / 350);
    viewCtx.globalAlpha = l.on ? 0.6 + 0.4 * glow : 0.25;
    viewCtx.strokeStyle = glow > 0 ? '#fff' : '#c86bfa';
    viewCtx.lineWidth = 1.5 + glow * 4;
    viewCtx.strokeRect(b.x0 * SCALE, b.y0 * SCALE, (b.x1 - b.x0) * SCALE, (b.y1 - b.y0) * SCALE);
    viewCtx.fillStyle = '#fff';
    viewCtx.fillText(`${l.name} · ${l.source.mode === 'hits' ? 'hits' : 'on the beat'}`, b.x0 * SCALE + 4, b.y0 * SCALE - 5);
  }
  // Arrows: where each block of the picture moved since the last frame (scaled up to be visible).
  if ($('show-sight').checked && mixer.layers.some((l) => l.source.type === 'motion')) {
    viewCtx.globalAlpha = 0.9; viewCtx.strokeStyle = '#c86bfa'; viewCtx.lineWidth = 1.5;
    for (const v of flow.vectors) {
      const x = v.x * SCALE, y = v.y * SCALE, ex = x + v.dx * SCALE * 2.5, ey = y + v.dy * SCALE * 2.5;
      const a = Math.atan2(ey - y, ex - x);
      viewCtx.beginPath(); viewCtx.moveTo(x, y); viewCtx.lineTo(ex, ey);
      viewCtx.lineTo(ex - 5 * Math.cos(a - 0.5), ey - 5 * Math.sin(a - 0.5));
      viewCtx.moveTo(ex, ey); viewCtx.lineTo(ex - 5 * Math.cos(a + 0.5), ey - 5 * Math.sin(a + 0.5));
      viewCtx.stroke();
    }
  }
  if (state.boxDraft) {
    const d = state.boxDraft;
    viewCtx.globalAlpha = 0.9; viewCtx.setLineDash([6, 6]); viewCtx.strokeStyle = '#c86bfa'; viewCtx.lineWidth = 2;
    viewCtx.strokeRect(Math.min(d.x0, d.x1) * SCALE, Math.min(d.y0, d.y1) * SCALE, Math.abs(d.x1 - d.x0) * SCALE, Math.abs(d.y1 - d.y0) * SCALE);
    viewCtx.setLineDash([]);
  }
  // Drawing a box is the one step that happens on the picture, so say so on the picture
  // (the hint line under the tools is hidden in stream mode).
  if (state.tool === 'box' && !state.boxDraft) {
    const text = 'Drag a box around what moves · tap for the whole picture · Esc to cancel';
    viewCtx.globalAlpha = 1; viewCtx.font = '600 14px ui-sans-serif, system-ui, sans-serif';
    const w = viewCtx.measureText(text).width + 20;
    viewCtx.fillStyle = 'rgba(0,0,0,0.65)'; viewCtx.fillRect((view.width - w) / 2, 12, w, 28);
    viewCtx.fillStyle = '#fff'; viewCtx.textAlign = 'center'; viewCtx.fillText(text, view.width / 2, 31);
  }
  viewCtx.restore();
}

/* ---------- tripwires ---------- */

function addWire(w) {
  const wires = mixer.layers.filter((l) => l.source.type === 'wire');
  const n = SCALES[mixer.scale].length;
  // Each new string is the next note up, so a few lines across the lanes make a harp.
  const degree = [0, 2, 4, 1, 3, 5, 7][wires.length % 7] % (n * 2);
  ui.add(newLayer({ type: 'wire', ...w, degree }, { name: `Tripwire ${wires.length + 1}` }));
}

const cross = (ax, ay, bx, by, cx, cy, dx, dy) => {
  const d = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
  if (!d) return false;
  const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / d;
  const u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / d;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1;
};
function checkWires() {
  const wires = mixer.layers.filter((l) => l.source.type === 'wire');
  const seen = new Set();
  for (const t of tracker.tracks) {
    if (t.missed > 0 || t.age < 3) continue;
    seen.add(t.id);
    const last = state.lastPos.get(t.id);
    state.lastPos.set(t.id, { x: t.x, y: t.y });
    if (!last) continue;
    for (const l of wires) {
      const s = l.source;
      if (cross(last.x, last.y, t.x, t.y, s.x0, s.y0, s.x1, s.y1)) {
        mixer.wire(l, t.speed, t.x, t.y);
        state.wireGlow.set(l.id, performance.now());
      }
    }
  }
  for (const id of state.lastPos.keys()) if (!seen.has(id)) state.lastPos.delete(id);
}

// The monitor rack: tapping "Play this" turns that view into a signal layer.
const monitors = new Monitors($('monitors'), (mon, y) => {
  const layer = newLayer({ type: 'signal', signal: mon.signal, apply: mon.apply, y }, { inst: mon.inst, name: mon.title });
  ui.add(layer);
  if (mon.signal === 'scan') linkedScan = layer.id;
}, (y) => {
  // Moving the oscilloscope's Line moves the linked layer's scan line, and its card slider.
  const l = linkedLayer();
  if (!l) return;
  if (l.source.type === 'signal') l.source.y = y; else l.scanY = y;
  const input = document.querySelector(`.layer[data-id="${l.id}"] [data-k="${l.source.type === 'signal' ? 'y' : 'scanY'}"]`);
  if (input) input.value = String(y);
  saveLayers();
});
// Monitor layers draw these same pictures on their cards.
ui.monitors = monitors;

// One scan line, not two: the oscilloscope shows (and its Line slider moves) the scan line
// of the layer you last touched, or the first layer that reads one.
let linkedScan = null;
const readsScan = (l) => (l.source.type === 'signal' && l.source.signal === 'scan') || (l.wave === 'picture' && l.source.type !== 'signal');
function linkedLayer() {
  let l = mixer.layers.find((x) => x.id === linkedScan && readsScan(x));
  if (!l) { l = mixer.layers.find(readsScan); linkedScan = l?.id ?? null; }
  return l || null;
}
function followScan() {
  const l = linkedLayer();
  if (l && Math.abs(scanYOf(l) - monitors.scanY) > 0.001) monitors.setScanY(scanYOf(l));
}
const scanYOf = (l) => (l.source.type === 'signal' ? l.source.y : l.scanY ?? 0.6);

// Scan lines being read are drawn across the picture, with the trace they produce.
function drawScans() {
  const sig = mixer.inputs.signals;
  viewCtx.save();
  // The line the oscilloscope is reading, when no layer owns it.
  followScan();
  if (!linkedLayer()) {
    viewCtx.globalAlpha = 0.6; viewCtx.strokeStyle = '#6dff8f'; viewCtx.lineWidth = 1; viewCtx.setLineDash([2, 4]);
    viewCtx.beginPath(); viewCtx.moveTo(0, monitors.scanY * view.height); viewCtx.lineTo(view.width, monitors.scanY * view.height); viewCtx.stroke();
    viewCtx.setLineDash([]);
  }
  viewCtx.font = '600 12px ui-sans-serif, system-ui, sans-serif';
  for (const l of mixer.layers) {
    const isScan = (l.source.type === 'signal' && l.source.signal === 'scan') || (l.wave === 'picture' && l.source.type !== 'signal');
    if (!isScan) continue;
    const y = Math.round(scanYOf(l) * 100) / 100;
    const py = y * view.height;
    viewCtx.globalAlpha = l.on ? 0.85 : 0.3;
    viewCtx.setLineDash([8, 6]);
    viewCtx.strokeStyle = '#7cc4ff';
    viewCtx.lineWidth = 1.5;
    viewCtx.beginPath(); viewCtx.moveTo(0, py); viewCtx.lineTo(view.width, py); viewCtx.stroke();
    viewCtx.setLineDash([]);
    const tr = sig?.scan.get(y);
    if (tr && l.on) {
      viewCtx.lineWidth = 2;
      viewCtx.beginPath();
      tr.wave.forEach((v, k) => { const x = (k / (tr.wave.length - 1)) * view.width; const yy = py - 6 - v * 50; k ? viewCtx.lineTo(x, yy) : viewCtx.moveTo(x, yy); });
      viewCtx.stroke();
    }
    viewCtx.fillStyle = '#fff';
    viewCtx.fillText(`oscilloscope · ${l.name}`, 8, py - 62);
  }
  viewCtx.restore();
}

function drawWires(now) {
  viewCtx.save();
  viewCtx.lineCap = 'round';
  viewCtx.font = '600 13px ui-sans-serif, system-ui, sans-serif';
  for (const l of mixer.layers) {
    if (l.source.type !== 'wire') continue;
    const s = l.source;
    const glow = Math.max(0, 1 - (now - (state.wireGlow.get(l.id) || -1e9)) / 700);
    viewCtx.globalAlpha = l.on ? 0.55 + 0.45 * glow : 0.25;
    viewCtx.strokeStyle = glow > 0 ? '#fff' : '#f0b429';
    viewCtx.lineWidth = 2 + glow * 4;
    viewCtx.beginPath();
    viewCtx.moveTo(s.x0 * SCALE, s.y0 * SCALE);
    // A plucked string wobbles for a moment.
    const mx = ((s.x0 + s.x1) / 2) * SCALE, my = ((s.y0 + s.y1) / 2) * SCALE;
    const wob = glow * 8 * Math.sin(now / 30);
    const len = Math.hypot(s.x1 - s.x0, s.y1 - s.y0) || 1;
    viewCtx.quadraticCurveTo(mx - ((s.y1 - s.y0) / len) * wob, my + ((s.x1 - s.x0) / len) * wob, s.x1 * SCALE, s.y1 * SCALE);
    viewCtx.stroke();
    viewCtx.fillStyle = '#fff';
    viewCtx.fillText(`${l.name.replace('Tripwire ', '#')} · ${mixer.previewNote(l)}`, s.x1 * SCALE + 6, s.y1 * SCALE + 4);
  }
  if (state.wireDraft) {
    const w = state.wireDraft;
    viewCtx.globalAlpha = 0.9;
    viewCtx.setLineDash([6, 6]);
    viewCtx.strokeStyle = '#f0b429';
    viewCtx.lineWidth = 3;
    viewCtx.beginPath();
    viewCtx.moveTo(w.x0 * SCALE, w.y0 * SCALE);
    viewCtx.lineTo(w.x1 * SCALE, w.y1 * SCALE);
    viewCtx.stroke();
  }
  viewCtx.restore();
}

mixer.onNote = (n) => {
  const l = mixer.layers.find((x) => x.id === n.layerId);
  const color = n.rgb ? `rgb(${n.rgb.map(Math.round).join(',')})` : l ? swatchOf(l) : '#fff';
  state.rings.push({ x: n.x, y: n.y, vel: n.vel, label: n.note, born: performance.now(), color });
  ui.noteOn(n);
};

/* ---------- the picture stays in view while you scroll the mixer ---------- */

const dockView = $('dock-view');
const dockCtx = dockView.getContext('2d');
new IntersectionObserver(([e]) => {
  state.docked = !e.isIntersecting;
  $('dock').hidden = !state.docked;
}, { threshold: 0.15 }).observe(document.querySelector('.frame'));
$('dock-view').addEventListener('click', () => document.querySelector('.frame').scrollIntoView({ behavior: 'smooth', block: 'center' }));
$('dock-play').addEventListener('click', () => $('listen').click());
const syncPlay = () => { $('dock-play').textContent = $('listen').textContent; };
new MutationObserver(syncPlay).observe($('listen'), { childList: true });

/* ---------- key, scale, tempo ---------- */

const saveG = () => { try { localStorage.setItem('hs:globals', JSON.stringify({ root: mixer.root, scale: mixer.scale, bpm: mixer.bpm })); } catch { /* fine */ } };
function showGlobals() {
  $('key-root').value = mixer.root;
  $('scale').value = mixer.scale;
  $('bpm').value = mixer.bpm;
  $('bpm-v').textContent = mixer.bpm;
}
function setGlobals({ root, scale, bpm }) {
  mixer.root = root;
  mixer.scale = scale in SCALES ? scale : mixer.scale;
  mixer.setBpm(bpm);
  showGlobals();
  saveG();
}

function buildGlobals() {
  const keySel = $('key-root');
  keySel.innerHTML = NOTE_NAMES.map((n, i) => `<option value="${i}">${n}</option>`).join('');
  $('scale').innerHTML = Object.keys(SCALES).map((s) => `<option>${s}</option>`).join('');
  try {
    const g = JSON.parse(localStorage.getItem('hs:globals'));
    if (g) { mixer.root = g.root; mixer.scale = g.scale in SCALES ? g.scale : mixer.scale; mixer.bpm = g.bpm; }
  } catch { /* fine */ }
  showGlobals();
  keySel.addEventListener('change', () => { mixer.root = Number(keySel.value); saveG(); ui.render(); });
  $('scale').addEventListener('change', (e) => { mixer.scale = e.target.value; saveG(); ui.render(); });
  $('bpm').addEventListener('input', (e) => { mixer.setBpm(Number(e.target.value)); $('bpm-v').textContent = e.target.value; saveG(); });
}

/* ---------- your own video ---------- */

$('upload').addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const url = URL.createObjectURL(file);
  ++state.token;
  stopDrift();
  clearInterval(state.stillTimer);
  state.stream?.stop();
  if (state.upload) URL.revokeObjectURL(state.upload);
  state.upload = url;
  const video = document.createElement('video');
  video.muted = true; video.playsInline = true; video.loop = true; video.src = url;
  state.stream = { video, stop() { video.pause(); video.removeAttribute('src'); video.load(); } };
  ev('Own Video Loaded');
  state.cam = { id: 'upload', name: file.name, elevation: 5000, history: [], historyMinutes: 15 };
  state.mode = 'live';
  setCaptionMask(false);
  zm.load(`upload:${file.name}`);
  document.querySelector('.history').hidden = true;
  $('camera-meta').textContent = 'Your video · it stays on this device';
  video.addEventListener('playing', () => { state.videoOk = true; showVideo(); setStatus(`${file.name} · your video, looping`); }, { once: true });
  video.play().catch(() => setStatus('This video could not be played in the browser. Try an MP4 or MOV.'));
  e.target.value = '';
});

/* ---------- wiring ---------- */

$('listen').addEventListener('click', async () => {
  if (mixer.playing) {
    mixer.stop();
    $('listen').textContent = 'Play';
  } else {
    $('listen').textContent = 'Starting…';
    await mixer.start();
    $('listen').textContent = 'Stop';
    ev('Play', { camera: state.cam?.id === 'upload' ? 'own video' : state.cam?.name ?? 'none', layers: mixer.layers.filter((l) => l.on).length });
  }
});
const fillIfEmpty = () => { if (!ui.layers.length) ui.starter(); };
const tour = new Tour({
  fill: fillIfEmpty,
  play: () => { fillIfEmpty(); if (!mixer.playing) $('listen').click(); },
  isPlaying: () => mixer.playing,
});
$('tour-again').addEventListener('click', () => tour.start());
$('drift').addEventListener('click', () => (state.mode === 'drift' ? goLive() : startDrift()));
$('live').addEventListener('click', goLive);
$('camera').addEventListener('change', (e) => {
  const cam = state.cameras.find((c) => c.id === e.target.value);
  if (cam) ev('Camera Selected', { camera: cam.name, route: cam.routeName });
  selectCamera(cam);
});

/* ---------- record what it plays, and a layout for streaming ---------- */

// What you're touching in the layers, so a vertical take can show the layer you're editing.
const editing = { id: null, at: 0, what: '' };
{
  const said = (el) => {
    const label = el.closest('label');
    const name = (label ? [...label.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' ') : '')
      .trim() || label?.getAttribute('aria-label') || el.getAttribute('aria-label') || el.title || el.textContent.trim();
    if (el.type === 'range') {
      const v = +el.value, max = +el.max;
      return `${name} · ${max <= 1 ? Math.round(v * 100) + '%' : v}`;
    }
    if (el.type === 'checkbox') return `${name} · ${el.checked ? 'on' : 'off'}`;
    if (el.tagName === 'SELECT') return `${name} · ${el.selectedOptions[0]?.textContent.replace('★ ', '').trim() || ''}`.replace(/^ · /, '');
    if (el.matches('button[aria-pressed]')) return `${name} · ${el.getAttribute('aria-pressed') === 'true' ? 'off' : 'on'}`;
    return name;
  };
  const touch = (e) => {
    const card = e.target.closest('[data-id]');
    if (!card) return;
    const el = e.target.closest('input, select, button');
    editing.id = card.dataset.id; editing.at = performance.now();
    if (el && !(e.type === 'pointerdown' && el.tagName !== 'BUTTON')) editing.what = said(el).replace(/\s+/g, ' ').slice(0, 48);
  };
  for (const ev of ['input', 'change', 'pointerdown']) $('layers').addEventListener(ev, touch, true);
}

// What's behind you on camera: as is, blurred, the road, or an old-movie car.
const faceFx = new FaceFX($('face-video'), view);
{
  const sel = $('face-look'), cv = $('face-canvas'), vid = $('face-video'), face = $('face');
  sel.innerHTML = LOOKS.map((l) => `<option value="${l.id}">${l.label}</option>`).join('');
  const show = () => {
    const on = faceFx.look !== 'plain' && !!faceFx.seg;
    cv.hidden = !on; vid.hidden = on;
  };
  // Mirror the effect onto the page, so you see what's being recorded.
  const paint = () => { if (!cv.hidden) cv.getContext('2d').drawImage(faceFx.canvas, 0, 0); requestAnimationFrame(paint); };
  requestAnimationFrame(paint);
  const pick = async (id) => {
    sel.value = id;
    try {
      if (id !== 'plain' && !faceFx.seg) notify('Loading the background tool (about 15 MB, once)…');
      await faceFx.setLook(id);
      try { localStorage.setItem('hs-face-look', id); } catch {}
    } catch (err) {
      console.warn(err);
      notify('Couldn’t load the background tool on this device. Showing your camera as is.');
      await faceFx.setLook('plain'); sel.value = 'plain';
    }
    show();
  };
  sel.addEventListener('change', () => pick(sel.value));
  // The look menu shows whenever the camera is on.
  new MutationObserver(() => {
    sel.hidden = face.hidden;
    if (!face.hidden && sel.dataset.ready !== '1') {
      sel.dataset.ready = '1';
      let saved = 'plain';
      try { saved = localStorage.getItem('hs-face-look') || 'plain'; } catch {}
      if (saved !== 'plain') pick(saved);
    }
  }).observe(face, { attributes: true, attributeFilter: ['hidden'] });
}

const recorder = new Recorder({
  picture: view, face: $('face-video'), faceFx,
  editing: () => editing,
  describe: (l) => describe(l, mixer),
  layers: () => mixer.layers,
  title: () => $('camera').selectedOptions[0]?.textContent?.trim() || '',
  swatch: swatchOf,
  instLabel: (l) => INSTRUMENTS.find((i) => i.id === l.inst)?.label || '',
  camera: () => (state.cam && state.cam.elevation ? state.cam : null),
  rules: () => `${NOTE_NAMES[mixer.root] ?? ''} ${String(mixer.scale).toLowerCase()} · ${mixer.bpm} bpm`,
  line: (l) => scoreLine(l),
});

// A layer as a line of a score someone could play again: what it listens to, where, and what plays.
function where(x, y) {
  const h = x < W / 3 ? 'left' : x > (2 * W) / 3 ? 'right' : 'centre';
  const v = y < H / 3 ? 'top' : y > (2 * H) / 3 ? 'bottom' : 'middle';
  if (v === 'middle') return h === 'centre' ? 'the middle' : `the ${h}`;
  return h === 'centre' ? `the ${v}` : `the ${v} ${h}`;
}
function scoreLine(l) {
  const s = l.source || {};
  const heard = {
    color: () => `${colorName(hsvOf(s.rgb)).toLowerCase()} in the picture`,
    zone: () => `the ${ZONES[s.zone - 1]?.name.toLowerCase()}, on the pulse`,
    vehicles: () => 'every vehicle',
    wire: () => `vehicles crossing a line from ${where(s.x0, s.y0)} to ${where(s.x1, s.y1)}`,
    motion: () => `${s.mode === 'hits' ? 'sudden movement' : 'movement, on the beat'}${s.box ? ` in a box at ${where((s.box.x0 + s.box.x1) / 2, (s.box.y0 + s.box.y1) / 2)}` : ', anywhere'}`,
    light: () => 'the light',
    signal: () => `the ${SIGNALS[s.signal]?.label.toLowerCase()}, as ${APPLY[s.apply]?.label.toLowerCase()}`,
    score: () => 'the original score',
  }[s.type]?.() || s.type;
  const inst = INSTRUMENTS.find((i) => i.id === l.inst)?.label || '';
  const steps = l.rhythm === 'pattern' && l.pattern ? `, ${l.pattern.map((on) => (on ? 'x' : '.')).join('')}` : '';
  return inst && l.inst !== 'none' ? `${heard} → ${inst.toLowerCase()}${steps}` : heard;
}

// A take's links open the public page with the exact mix, so whoever sees the post can play it.
const SCORE_HOME = 'https://highway-score.joedigi.us/';

async function showTakes(files) {
  if (!files?.length) return notify('That take came out empty.');
  const on = mixer.layers.filter((l) => l.on);
  const link = on.length
    ? await shareLink(mixOf({ name: presetsUI.nameNow(), layers: mixer.layers, root: mixer.root, scale: mixer.scale, bpm: mixer.bpm, camera: state.cam?.id }), SCORE_HOME)
    : SCORE_HOME;
  const when = stamp();
  const n = offer($('takes-list'), files, {
    name: (f) => `highway-score-${f.item.key}-${when}.${ext(f.type)}`,
    caption: (f) => FRAMES[f.item.key]?.label || 'Sound',
    text: link,
  });
  $('takes-hint').textContent = n > 1 ? 'One take, every frame. Share sends the file with a link to your mix.' : 'Share sends the file with a link to your mix.';
  $('takes').hidden = false;
  $('takes').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
$('takes-close').addEventListener('click', () => { $('takes').hidden = true; $('takes-list').replaceChildren(); });
const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
let recTimer = 0;
if (!recordingSupported()) {
  $('rec').disabled = true;
  $('rec-hint').textContent = 'This browser can’t record. Try Chrome, Edge or Safari 14.1+.';
}
if (!tabCaptureSupported()) {
  // Phones can't share a tab; the phone's own screen recorder does that job.
  for (const o of $('rec-mode').querySelectorAll('[data-tab]')) o.remove();
}
// Joseph's stage: the plain recordings and stream mode are his, behind ?stage
// (or ?stream). Visitors get the frames for the platforms and sound only.
const STAGE = ['stage', 'stream'].some((k) => new URLSearchParams(location.search).has(k));
if (!STAGE) {
  $('rec-mode').querySelector('optgroup[label="Plain"]')?.remove();
  $('stream-btn').remove();
}

async function stopRecording() {
  if (!recorder.recording) return;
  const btn = $('rec');
  clearInterval(recTimer);
  btn.querySelector('span').textContent = recorder.mode === 'audio' || recorder.mode === 'tab' || recorder.mode === 'picture' ? 'Saving…' : 'The score…';
  btn.disabled = true;
  const take = { mode: recorder.mode, seconds: Math.round(recorder.elapsed()) };
  const out = await recorder.stop();
  btn.disabled = false;
  btn.setAttribute('aria-pressed', 'false');
  btn.querySelector('span').textContent = 'Record';
  $('rec-mode').disabled = false;
  ev('Recording Saved', take);
  if (out?.files) showTakes(out.files);
  else if (out) { download(out); notify(`Saved ${out.name}`); }
}
recorder.onAutoStop = stopRecording; // "Stop sharing" in the browser bar ends the take

$('rec').addEventListener('click', async () => {
  if (recorder.recording) return stopRecording();
  const btn = $('rec');
  const mode = $('rec-mode').value;
  if (mode === 'tiktok' || mode === 'every' || mode === 'tab') await media.ensureForTake();
  if (!mixer.layers.some((l) => l.on)) notify('No layers are on yet, so the take will be silent. Add a layer or load a starter mix.');
  if (!mixer.playing) {
    $('listen').textContent = 'Starting…';
    await mixer.start();
    $('listen').textContent = 'Stop';
  }
  try {
    await recorder.start(mode);
  } catch (err) {
    notify(err.name === 'NotAllowedError' ? 'Recording cancelled.' : `Couldn’t start recording: ${err.message}`);
    ev('Recording Failed', { mode, reason: err.name === 'NotAllowedError' ? 'cancelled' : 'error' });
    return;
  }
  ev('Recording Started', { mode, layers: mixer.layers.filter((l) => l.on).length });
  btn.setAttribute('aria-pressed', 'true');
  $('rec-mode').disabled = true;
  const tick = () => { btn.querySelector('span').textContent = `Stop · ${fmtTime(recorder.elapsed())}`; };
  tick();
  recTimer = setInterval(tick, 500);
});

/* camera bubble and mic */
const recHintDefault = $('rec-hint').textContent;
const media = new MediaIn({
  video: $('face-video'), face: $('face'), camBtn: $('cam-btn'), micBtn: $('mic-btn'),
  camSel: $('cam-dev'), micSel: $('mic-dev'), meter: $('mic-meter'),
}, {
  onMic: (stream) => {
    recorder.setMic(stream);
    if (recorder.recording) notify('The mic change applies to your next recording.');
  },
  onError: (msg) => {
    $('rec-hint').textContent = msg || recHintDefault;
    $('rec-hint').classList.toggle('warn', !!msg);
    if (msg) notify(msg);
  },
});

new VoiceUI($('voice-panel'), media).bind();
$('voice-btn').addEventListener('click', () => {
  const open = $('voice-panel').hidden;
  $('voice-panel').hidden = !open;
  $('voice-btn').setAttribute('aria-expanded', String(open));
  $('voice-btn').textContent = open ? 'Voice settings ▴' : 'Voice settings ▾';
});
// Autotune follows the song's key and scale, whatever changed them (menus, presets, shared links).
{
  let last = '';
  setInterval(() => {
    const now = `${mixer.root}|${mixer.scale}`;
    if (now === last) return;
    last = now;
    media.cleaner.setKey(mixer.root, SCALES[mixer.scale]);
  }, 500);
}

// Your camera shows as a strip under the record bar (and along the bottom of a vertical take).

function setStream(on) {
  document.body.classList.toggle('stream', on);
  $('stream-btn')?.setAttribute('aria-pressed', String(on));
  if ($('stream-btn')) $('stream-btn').textContent = on ? 'Exit stream mode' : 'Stream mode';
  ui.setStreaming(on);
  const url = new URL(location.href);
  if (on) url.searchParams.set('stream', '1'); else url.searchParams.delete('stream');
  history.replaceState(null, '', url);
}
$('stream-btn')?.addEventListener('click', () => setStream(!document.body.classList.contains('stream')));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && document.body.classList.contains('stream') && !e.target.closest('input, select, textarea')) setStream(false);
});

async function init() {
  buildSwatches();
  buildZoneSwatches();
  buildZonePanel();
  buildMeters();
  buildGlobals();
  ui.renderPicker();
  ui.trackOpen();
  ui.render();
  if (new URLSearchParams(location.search).has('stream')) setStream(true);
  setTool('pick');
  openSharedMix();
  requestAnimationFrame(frame);
  tour.maybeStart();
  $('listen').disabled = false; // layers can play from any source, including your own video
  try {
    state.cameras = await loadCameras();
  } catch {
    setStatus('Couldn’t reach Caltrans. Try reloading in a minute, or use your own video.');
    return;
  }
  const select = $('camera');
  const groups = new Map();
  for (const c of state.cameras) {
    if (!groups.has(c.routeName)) {
      const g = document.createElement('optgroup');
      g.label = c.routeName;
      groups.set(c.routeName, g);
      select.append(g);
    }
    const o = document.createElement('option');
    o.value = c.id;
    o.textContent = `${c.name} · ${c.elevation.toLocaleString()} ft`;
    groups.get(c.routeName).append(o);
  }
  const fromHash = state.cameras.find((c) => c.id === location.hash.slice(1));
  const start = fromHash || state.cameras.find((c) => /Donner Summit/.test(c.name)) || state.cameras[0];
  select.value = start.id;
  $('listen').disabled = false;
  await selectCamera(start);
  setInterval(() => { if (state.mode === 'live' && state.cam?.id !== 'upload') buildStrip(); }, STRIP_REFRESH_MS);
}

init();

if (import.meta.env.DEV) window.__score = { state, tracker, score, mixer, palette, flow };
