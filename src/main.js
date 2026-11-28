import { W, H, analyze } from './analysis.js';
import { ZONES, ZoneMap, zoneStats, zoneLayers } from './zones.js';
import { loadCameras, loadImage } from './cameras.js';
import { Score } from './music.js';
import { Tracker } from './vehicles.js';
import { playStream } from './video.js';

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
const tracker = new Tracker();
const zm = new ZoneMap();
tracker.zoneMap = zm.map;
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
  tool: 'paint',     // paint | zones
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
  brush.down = true;
  brush.last = toImage(e);
  applyBrush(brush.last, brush.last);
});
view.addEventListener('pointermove', (e) => {
  if (!brush.down) return;
  const p = toImage(e);
  applyBrush(brush.last, p);
  brush.last = p;
});
const endStroke = () => {
  if (brush.down && state.tool === 'zones') zm.save();
  brush.down = false;
};
view.addEventListener('pointerup', endStroke);
view.addEventListener('pointercancel', endStroke);

function setTool(tool) {
  state.tool = tool;
  $('tool-paint').setAttribute('aria-pressed', String(tool === 'paint'));
  $('tool-zones').setAttribute('aria-pressed', String(tool === 'zones'));
  $('swatches').hidden = tool !== 'paint';
  $('zone-swatches').hidden = tool !== 'zones';
  $('reset-zones').hidden = tool !== 'zones';
  $('clear').hidden = tool !== 'paint';
  $('fade-wrap').hidden = tool !== 'paint';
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

  viewCtx.imageSmoothingEnabled = true;
  viewCtx.drawImage(comp, 0, 0, view.width, view.height);
  drawZones(now);
  if ($('show-sight').checked) drawTracks();
  drawRings(now);

  requestAnimationFrame(frame);
}

function listen(now) {
  const live = state.kind === 'video' && now - state.fadeStart > FADE_MS;

  if (live && now - state.lastTrack > TRACK_MS) {
    const sec = (now - state.lastTrack) / 1000;
    state.lastTrack = now;
    const data = compCtx.getImageData(0, 0, W, H);
    for (const v of tracker.update(data, Math.min(sec, 0.5), now)) score.vehicle(v);
  }

  // Zones listen fast, so paint is heard right away.
  if (now - state.lastZones > ZONE_MS) {
    state.lastZones = now;
    const stats = zoneStats(compCtx.getImageData(0, 0, W, H), zm);
    score.setZones(stats);
    renderZonePanel(stats);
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
    renderMeters(features);
  }
}

function drawTracks() {
  if (state.kind !== 'video') return;
  viewCtx.save();
  viewCtx.lineWidth = 1.5;
  for (const tr of tracker.tracks) {
    if (!tr.confirmed || tr.missed > 0) continue;
    viewCtx.strokeStyle = 'rgba(255,255,255,0.7)';
    viewCtx.strokeRect((tr.x - tr.w / 2) * SCALE, (tr.y - tr.h / 2) * SCALE, tr.w * SCALE, tr.h * SCALE);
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

/* ---------- wiring ---------- */

$('listen').addEventListener('click', async () => {
  if (score.playing) {
    score.stop();
    $('listen').textContent = 'Listen';
  } else {
    $('listen').textContent = 'Starting…';
    await score.start();
    $('listen').textContent = 'Stop';
  }
});
$('drift').addEventListener('click', () => (state.mode === 'drift' ? goLive() : startDrift()));
$('live').addEventListener('click', goLive);
$('camera').addEventListener('change', (e) => selectCamera(state.cameras.find((c) => c.id === e.target.value)));

async function init() {
  buildSwatches();
  buildZoneSwatches();
  buildZonePanel();
  setTool('paint');
  buildMeters();
  requestAnimationFrame(frame);
  try {
    state.cameras = await loadCameras();
  } catch {
    setStatus('Couldn’t reach Caltrans. Try reloading in a minute.');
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
  setInterval(() => { if (state.mode === 'live') buildStrip(); }, STRIP_REFRESH_MS);
}

init();

if (import.meta.env.DEV) window.__score = { state, tracker, score };
