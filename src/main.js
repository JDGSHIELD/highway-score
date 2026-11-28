import { W, H, READABLE, analyze, sample } from './analysis.js';
import { loadCameras, loadImage } from './cameras.js';
import { Score } from './music.js';

const $ = (id) => document.getElementById(id);
const view = $('view');
const viewCtx = view.getContext('2d');
const SCALE = view.width / W;

// The composite is what the music listens to: photo + paint.
const comp = document.createElement('canvas');
comp.width = W; comp.height = H;
const compCtx = comp.getContext('2d', { willReadFrequently: true });

const paint = document.createElement('canvas');
paint.width = W; paint.height = H;
const paintCtx = paint.getContext('2d');

const score = new Score();
const FADE_MS = 5000;
const LIVE_CHECK_MS = 60_000;
const DRIFT_MS = 20_000;

const state = {
  cameras: [],
  cam: null,
  cur: null,       // image being shown
  prev: null,      // image fading out
  fadeStart: 0,
  mode: 'live',    // live | held | drift
  frames: [],      // [{ ago, url, img }], oldest first, "now" last
  frameIndex: -1,
  lastData: null,
  lastAnalysis: 0,
  signature: null,
  reader: { x: W / 2, y: H / 2, a: Math.random() * Math.PI * 2 },
  rings: [],
  token: 0,
};

/* ---------- camera + frames ---------- */

function signature(img) {
  const c = document.createElement('canvas');
  c.width = 16; c.height = 13;
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0, 16, 13);
  return Array.from(ctx.getImageData(0, 0, 16, 13).data).join(',');
}

function show(img) {
  if (img === state.cur) return;
  state.prev = state.cur;
  state.cur = img;
  state.fadeStart = performance.now();
}

async function selectCamera(cam) {
  const token = ++state.token;
  state.cam = cam;
  history.replaceState(null, '', `#${cam.id}`);
  score.setCamera(cam);
  stopDrift();
  setStatus(`Loading ${cam.name}…`);
  $('camera-meta').textContent = `${cam.place} · ${cam.elevation.toLocaleString()} ft · new photo every ${cam.updateMinutes} min`;

  try {
    const img = await loadImage(cam.current);
    if (token !== state.token) return;
    state.signature = signature(img);
    show(img);
    state.mode = 'live';
    setLiveStatus();
    buildStrip(img);
  } catch (err) {
    if (token === state.token) setStatus('This camera isn’t responding. Try another.');
  }
}

function buildStrip(nowImg) {
  const cam = state.cam;
  const strip = $('strip');
  strip.replaceChildren();
  state.frames = [...cam.history.map((h) => ({ ...h, img: null })), { ago: 0, url: cam.current, img: nowImg }];

  state.frames.forEach((frame, i) => {
    const btn = document.createElement('button');
    btn.title = frame.ago ? `${frame.ago} updates ago` : 'Now';
    const img = frame.img ? frame.img.cloneNode() : new Image();
    if (!frame.img) {
      img.crossOrigin = 'anonymous';
      img.src = `${frame.url}?t=${Date.now()}`;
      img.onload = () => { frame.img = img; };
      img.onerror = () => btn.remove();
    }
    img.alt = '';
    const label = document.createElement('span');
    label.textContent = frame.ago ? `−${frame.ago}` : 'now';
    btn.append(img, label);
    btn.addEventListener('click', () => holdFrame(i));
    strip.append(btn);
  });
  markStrip(state.frames.length - 1);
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
  const isNow = i === state.frames.length - 1;
  state.mode = isNow ? 'live' : 'held';
  show(frame.img);
  markStrip(i);
  $('live').hidden = isNow;
  if (isNow) setLiveStatus();
  else setStatus(`${state.cam.name} · holding a photo from ${frame.ago} updates ago`);
}

function startDrift() {
  state.mode = 'drift';
  $('drift').setAttribute('aria-pressed', 'true');
  $('live').hidden = false;
  let i = state.frames.findIndex((f) => f.img);
  const step = () => {
    while (i < state.frames.length && !state.frames[i].img) i++;
    if (i >= state.frames.length - 1) { goLive(); return; }
    show(state.frames[i].img);
    markStrip(i);
    setStatus(`${state.cam.name} · drifting · ${state.frames[i].ago} updates ago`);
    i++;
    state.driftTimer = setTimeout(step, DRIFT_MS);
  };
  step();
}

function stopDrift() {
  clearTimeout(state.driftTimer);
  $('drift').setAttribute('aria-pressed', 'false');
}

function goLive() {
  stopDrift();
  holdFrame(state.frames.length - 1);
}

async function checkLive() {
  if (!state.cam) return;
  const cam = state.cam;
  try {
    const img = await loadImage(cam.current);
    if (cam !== state.cam) return;
    const sig = signature(img);
    if (sig === state.signature) return;
    // A new photo arrived: the page turns.
    state.signature = sig;
    const held = state.frameIndex;
    if (state.mode === 'live') show(img);
    buildStrip(img);
    // Everything slid back one place in the strip.
    if (state.mode !== 'live') markStrip(Math.max(0, held - 1));
    if (state.mode === 'live') setLiveStatus();
  } catch { /* try again next minute */ }
}

function setStatus(text) { $('status').textContent = text; }
function setLiveStatus() {
  const t = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  setStatus(`${state.cam.name} · live · checked ${t}`);
}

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

view.addEventListener('pointerdown', (e) => {
  view.setPointerCapture(e.pointerId);
  brush.down = true;
  brush.last = toImage(e);
  stroke(brush.last, brush.last);
});
view.addEventListener('pointermove', (e) => {
  if (!brush.down) return;
  const p = toImage(e);
  stroke(brush.last, p);
  brush.last = p;
});
const endStroke = () => { brush.down = false; };
view.addEventListener('pointerup', endStroke);
view.addEventListener('pointercancel', endStroke);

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

function moveReader(dt) {
  const r = state.reader;
  r.a += (Math.random() - 0.5) * 0.25;
  const speed = 14 * dt;
  r.x += Math.cos(r.a) * speed;
  r.y += Math.sin(r.a) * speed;
  const { x0, x1, y0, y1 } = READABLE;
  if (r.x < x0 || r.x > x1) { r.a = Math.PI - r.a; r.x = Math.min(x1, Math.max(x0, r.x)); }
  if (r.y < y0 || r.y > y1) { r.a = -r.a; r.y = Math.min(y1, Math.max(y0, r.y)); }
}

let lastFrame = performance.now();
function frame(now) {
  const dt = Math.min(0.1, (now - lastFrame) / 1000);
  lastFrame = now;

  // Composite the photo (with cross-fade) and the paint.
  compCtx.clearRect(0, 0, W, H);
  if (state.cur) {
    const t = Math.min(1, (now - state.fadeStart) / FADE_MS);
    if (state.prev && t < 1) {
      compCtx.globalAlpha = 1;
      compCtx.drawImage(state.prev, 0, 0, W, H);
      compCtx.globalAlpha = t;
    }
    compCtx.drawImage(state.cur, 0, 0, W, H);
    compCtx.globalAlpha = 1;
  }
  compCtx.drawImage(paint, 0, 0);

  // Listen a few times a second.
  if (state.cur && now - state.lastAnalysis > 400) {
    const sec = state.lastAnalysis ? (now - state.lastAnalysis) / 1000 : 0.4;
    const data = compCtx.getImageData(0, 0, W, H);
    const features = analyze(data, state.lastData);
    state.lastData = data;
    state.lastAnalysis = now;
    score.update(features, sec);
    renderMeters(features);
  }

  moveReader(dt);

  // Draw the view.
  viewCtx.imageSmoothingEnabled = false;
  viewCtx.drawImage(comp, 0, 0, view.width, view.height);
  drawRings(now);
  drawReader();

  requestAnimationFrame(frame);
}

function drawReader() {
  const { x, y } = state.reader;
  viewCtx.save();
  viewCtx.strokeStyle = 'rgba(255,255,255,0.75)';
  viewCtx.lineWidth = 2;
  viewCtx.beginPath();
  viewCtx.arc(x * SCALE, y * SCALE, 9, 0, Math.PI * 2);
  viewCtx.stroke();
  viewCtx.restore();
}

function drawRings(now) {
  state.rings = state.rings.filter((r) => now - r.born < 2600);
  for (const r of state.rings) {
    const t = (now - r.born) / 2600;
    viewCtx.save();
    viewCtx.globalAlpha = (1 - t) * 0.9;
    viewCtx.strokeStyle = r.color;
    viewCtx.lineWidth = 3;
    viewCtx.beginPath();
    viewCtx.arc(r.x * SCALE, r.y * SCALE, 10 + t * (40 + r.vel * 60), 0, Math.PI * 2);
    viewCtx.stroke();
    viewCtx.restore();
  }
}

score.sampler = () => {
  if (!state.lastData) return null;
  const { x, y } = state.reader;
  return { x, y, ...sample(state.lastData, x, y) };
};
score.onNote = (n) => {
  const color = `rgb(${Math.round(n.r)},${Math.round(n.g)},${Math.round(n.b)})`;
  state.rings.push({ x: n.x, y: n.y, color: n.s < 0.14 ? 'rgba(255,255,255,0.9)' : color, vel: n.vel, born: performance.now() });
};

/* ---------- meters ---------- */

const METERS = [
  ['brightness', 'Light', 'opens the filter'],
  ['warmth', 'Warmth', 'shifts the mode'],
  ['saturation', 'Color', 'gray plays open fifths'],
  ['contrast', 'Clarity', 'haze adds reverb and wind'],
  ['sky', 'Sky', 'lifts the pad'],
  ['green', 'Forest', 'thickens the drone'],
  ['snow', 'Snow / white', 'glassy bells, shimmer'],
  ['change', 'Motion', 'more notes'],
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
    if (el) el.style.width = `${Math.round(raw[key] * 100)}%`;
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
  buildMeters();
  requestAnimationFrame(frame);
  try {
    state.cameras = await loadCameras();
  } catch (err) {
    setStatus('Couldn’t reach Caltrans. Try reloading in a minute.');
    return;
  }
  const select = $('camera');
  for (const c of state.cameras) {
    const o = document.createElement('option');
    o.value = c.id;
    o.textContent = `${c.name} · ${c.place} · ${c.elevation.toLocaleString()} ft`;
    select.append(o);
  }
  const fromHash = state.cameras.find((c) => c.id === location.hash.slice(1));
  const start = fromHash || state.cameras.find((c) => c.name === 'Black Butte') || state.cameras[0];
  select.value = start.id;
  $('listen').disabled = false;
  await selectCamera(start);
  setInterval(checkLive, LIVE_CHECK_MS);
}

init();
