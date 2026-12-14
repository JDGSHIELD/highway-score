// The layer list: each card is one sound you can switch on and off and shape.
import { INSTRUMENTS, WAVES, instrumentInfo } from './instruments.js';
import { SIGNALS, SIGNAL_LABELS, APPLY, BEST } from './signals.js';
import { MW, MH, SCOPE_ACTIVE, vecBinPoint } from './monitors.js';
import { SOURCES, FX, SCALES, NOTE_NAMES, RHYTHMIC, STEP_COUNTS, defaultPattern, newLayer, copyLayer, motionHits } from './mixer.js';
import { ZONES } from './zones.js';
import { sounds, soundOf, applySound } from './presets.js';
import { ev } from './events.js';

// Best uses first, the rest under Experimental.
function applyOptions(s) {
  const best = BEST[s.signal] || [];
  const opt = (k) => `<option value="${k}"${k === s.apply ? ' selected' : ''}>${best.includes(k) ? '★ ' : ''}${esc(APPLY[k].label)}</option>`;
  const keys = Object.keys(APPLY);
  return `<optgroup label="Best fit">${best.map(opt).join('')}</optgroup><optgroup label="Experimental">${keys.filter((k) => !best.includes(k)).map(opt).join('')}</optgroup>`;
}
// What each use turns the signal into, named over the middle of a monitor card.
const TAKES = { shape: 'Harmonics', chord: 'Chord', eq: 'EQ on the mix', volume: 'Mix volume' };
const midiName = (m) => `${NOTE_NAMES[m % 12]}${Math.floor(m / 12) - 1}`;

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (v) => `${Math.round(v * 100)}%`;

function instOptions(sel, allowNone) {
  const groups = {};
  for (const i of INSTRUMENTS) (groups[i.group] ||= []).push(i);
  const g = Object.entries(groups).map(([name, list]) =>
    `<optgroup label="${esc(name)}">${list.map((i) => `<option value="${i.id}"${i.id === sel ? ' selected' : ''}>${esc(i.label)}</option>`).join('')}</optgroup>`).join('');
  return allowNone ? `<option value="none"${sel === 'none' ? ' selected' : ''}>Its own instruments</option>` + g : g;
}

export function swatchOf(l) {
  const s = l.source;
  if (s.type === 'color') return `rgb(${s.rgb.map(Math.round).join(',')})`;
  if (s.type === 'zone') return `rgb(${ZONES[s.zone - 1].rgb.join(',')})`;
  return { vehicles: '#e9e4d8', wire: '#f0b429', motion: '#c86bfa', light: '#fff3c4', score: '#7fb3b0', signal: '#7cc4ff' }[s.type];
}

export function describe(l, mixer) {
  const s = l.source;
  if (s.type === 'color') return `Listens for this color · ${pct(s.tol)} tolerance`;
  if (s.type === 'zone') return `Listens to the ${ZONES[s.zone - 1].name.toLowerCase()} on the pulse`;
  if (s.type === 'wire') return `Plucked when a vehicle crosses · ${mixer.previewNote(l)}`;
  if (s.type === 'motion') return `${s.box ? 'In its box' : 'Whole picture'} · ${s.mode === 'hits' ? 'hits when it strikes, stops or turns' : 'on the beat, louder with more movement'}`;
  if (s.type === 'signal') {
    const label = SIGNALS[s.signal].label, use = APPLY[s.apply].label.toLowerCase();
    return l.name === label ? `Played as ${use}` : `${label} → ${use}`;
  }
  return SOURCES[s.type].hint;
}

export class LayerUI {
  constructor({ root, picker, mixer, save, onPick, onWire, onScan, onMotion }) {
    Object.assign(this, { root, picker, mixer, save, onPick, onWire, onScan, onMotion });
    this.open = new Set();
    this.streaming = false;
    try { this.pinned = localStorage.getItem('hs:pin') || null; } catch { this.pinned = null; }
    this.hist = new Map();
    this.notes = new Map();
    this.lastSample = 0;
    root.addEventListener('click', (e) => this.click(e));
    root.addEventListener('input', (e) => this.input(e));
    root.addEventListener('change', (e) => this.change(e));
    picker.addEventListener('click', (e) => this.pick(e));
  }

  get layers() { return this.mixer.layers; }
  find(el) { const card = el.closest('[data-id]'); return card && this.layers.find((l) => l.id === card.dataset.id); }
  commit(rerender = true) { this.mixer.setLayers(this.layers); this.save(); if (rerender) this.render(); }

  add(layer) {
    this.layers.unshift(layer);
    if (this.streaming) this.setPin(layer.id, false);
    this.commit();
  }

  // Same settings, placed right under the original. A tripwire or motion box copy
  // then asks for its own line or box (Esc keeps it where the original is).
  duplicate(l) {
    const count = (t) => this.layers.filter((x) => x.source.type === t).length + 1;
    const name = l.source.type === 'wire' ? `Tripwire ${count('wire')}`
      : l.source.type === 'motion' ? `Motion ${count('motion')}` : `${l.name} copy`;
    const c = copyLayer(l, { name });
    this.layers.splice(this.layers.indexOf(l) + 1, 0, c);
    if (this.open.has(l.id)) this.open.add(c.id);
    if (this.streaming) this.setPin(c.id, false);
    this.commit();
    if (c.source.type === 'wire') this.onWire(c);
    else if (c.source.type === 'motion') this.onMotion(c);
  }

  // Stream mode shows one layer in full (the pinned one) and the rest as one-line rows.
  setPin(id, rerender = true) {
    this.pinned = id;
    try { localStorage.setItem('hs:pin', id || ''); } catch { /* fine */ }
    if (rerender) this.render();
  }
  setStreaming(on) {
    this.streaming = on;
    this.render();
  }

  /* ---------- picker ---------- */

  renderPicker() {
    const zones = ZONES.map((z) => `<button class="tile small" data-add="zone" data-zone="${z.id}"><i style="background:rgb(${z.rgb.join(',')})"></i>${esc(z.name)}</button>`).join('');
    this.picker.innerHTML = `
      <p class="pick-hint">What should the new layer listen to?</p>
      <div class="tiles">
        <button class="tile" data-add="color"><b>A color</b><span>Tap the picture, or a swatch under it</span></button>
        <button class="tile" data-add="vehicles"><b>Every vehicle</b><span>One note per car or truck</span></button>
        <button class="tile" data-add="wire"><b>A tripwire</b><span>Draw a line across the road</span></button>
        <button class="tile" data-add="motion"><b>Motion</b><span>Draw a box: hits when something in it strikes, stops or turns</span></button>
        <button class="tile" data-add="light"><b>Light</b><span>A held chord that brightens with the day</span></button>
        <button class="tile" data-add="signal"><b>A monitor</b><span>Oscilloscope, waveform monitor, vectorscope or spectrum waterfall, as a wave shape, chord, EQ or volume</span></button>
        <button class="tile" data-add="score"><b>The original piece</b><span>The whole Sierra score as one layer</span></button>
      </div>
      <p class="pick-hint">Or a zone of the picture, played on the pulse:</p>
      <div class="tiles zones">${zones}</div>`;
  }

  pick(e) {
    const b = e.target.closest('[data-add]');
    if (!b) return;
    const type = b.dataset.add;
    ev('Layer Added', { type });
    this.picker.hidden = true;
    if (type === 'color') return this.onPick();
    if (type === 'wire') return this.onWire();
    if (type === 'motion') return this.onMotion();
    if (type === 'score' && this.layers.some((l) => l.source.type === 'score')) return;
    const src = type === 'zone' ? { type, zone: Number(b.dataset.zone) }
      : type === 'signal' ? { type, signal: 'scan', apply: 'shape', y: 0.6 } : { type };
    const layer = newLayer(src);
    if (type === 'zone') layer.name = ZONES[src.zone - 1].name;
    this.add(layer);
  }

  /* ---------- cards ---------- */

  render() {
    if (!this.layers.length) {
      this.root.innerHTML = `<div class="empty-state"><p>Silence. Add a layer to start building the sound, one element at a time.</p>
        <p class="muted">Quickest start: tap <b>Pick color</b> under the picture and touch something in it.</p>
        <button class="ghost" data-starter>Or load a starter mix</button></div>`;
      return;
    }
    if (this.streaming && !this.layers.some((l) => l.id === this.pinned)) this.setPin(this.layers[0].id, false);
    this.root.innerHTML = this.layers.map((l) => this.card(l)).join('');
  }

  card(l) {
    const info = instrumentInfo(l.inst);
    const s = l.source;
    const noInst = s.type === 'signal' && !['shape', 'chord'].includes(s.apply);
    const fx = noInst ? '' : FX.map((f) => `<button class="chip" data-fx="${f.id}" aria-pressed="${l.fx[f.id].on}">${f.label}</button>`).join('');
    const fxAmt = FX.filter((f) => l.fx[f.id].on).map((f) =>
      `<label class="mini">${f.label}<input type="range" min="0" max="1" step="0.01" data-fxamt="${f.id}" value="${l.fx[f.id].amt}"></label>`).join('');
    const degreeSel = s.type === 'wire'
      ? `<label class="mini">Note<select data-k="degree">${Array.from({ length: SCALES[this.mixer.scale].length * 2 }, (_, d) =>
        `<option value="${d}"${d === (s.degree ?? 0) ? ' selected' : ''}>${esc(noteFor(this.mixer, d, l.octave))}</option>`).join('')}</select></label>` : '';
    const tol = s.type === 'color' ? `<label class="mini">How close a match<input type="range" min="0.04" max="0.4" step="0.01" data-k="tol" value="${s.tol}"></label>` : '';
    const rhythmic = !noInst && info.kind === 'struck' && RHYTHMIC.includes(s.type) && !motionHits(l);
    const pattern = rhythmic && l.rhythm === 'pattern';
    const every = `<label class="mini">Play every<select data-k="every">${[1, 2, 4, 8].map((n) => `<option value="${n}"${n === l.every ? ' selected' : ''}>${n === 1 ? 'beat' : `${n} beats`}</option>`).join('')}</select></label>`;
    const rhythmRow = rhythmic ? `<div class="layer-row">
        <label class="mini">Rhythm<select data-k="rhythm"><option value="beat"${pattern ? '' : ' selected'}>On the beat</option><option value="pattern"${pattern ? ' selected' : ''}>Step pattern</option></select></label>
        ${pattern ? `<label class="mini">Steps (16ths)<select data-k="steps">${STEP_COUNTS.map((n) => `<option value="${n}"${n === l.steps ? ' selected' : ''}>${n}</option>`).join('')}</select></label>` : every}
      </div>
      ${pattern ? `<div class="steps" style="--n:${Math.min(8, l.steps)}" data-steps="${l.id}">${l.pattern.map((on, i) => `<button class="step${i % 4 === 0 ? ' down' : ''}" data-step="${i}" aria-pressed="${!!on}" aria-label="Step ${i + 1}"></button>`).join('')}</div>` : ''}` : '';
    const lock = (['vehicles', 'wire'].includes(s.type) || motionHits(l)) && !noInst
      ? `<label class="mini check-mini"><span><input type="checkbox" data-k="lock"${l.lock ? ' checked' : ''}> Lock to the beat</span></label>` : '';
    const saved = sounds.list();
    const soundIo = noInst || s.type === 'score' ? '' : `<div class="sound-io">
        <button class="ghost" data-act="save-sound">Save this sound</button>
        ${saved.length ? `<select data-k="load-sound" aria-label="Load a saved sound"><option value="">Load a sound…</option>${saved.map((x, i) => `<option value="${i}">${esc(x.name)}</option>`).join('')}</select>` : ''}
      </div>`;
    const sigHint = s.type === 'signal' ? `<details class="hint"><summary>What is this?</summary><p><b>Reads:</b> ${esc(SIGNALS[s.signal].hint)}</p><p><b>Used as:</b> ${esc(APPLY[s.apply].hint)}</p><p><i>The picture is the same ${esc(SIGNALS[s.signal].label.toLowerCase())} as the one under the video. The marks in your layer’s color show what this layer takes from it; next to it is what that becomes, then the sound coming out.</i></p></details>` : '';
    return `<article class="layer${l.on ? '' : ' off'}${pattern ? ' wide' : ''}${l.id === this.pinned ? ' pinned' : ''}" data-id="${l.id}" style="--sw:${swatchOf(l)}">
      <div class="layer-top">
        <button class="power" data-act="power" aria-pressed="${l.on}" aria-label="${l.on ? 'Turn off' : 'Turn on'} ${esc(l.name)}"></button>
        <span class="badge" style="background:${swatchOf(l)}"><i class="flash" data-flash="${l.id}"></i></span>
        <div class="layer-name" title="${esc(describe(l, this.mixer))}"><strong>${esc(l.name)}</strong><em>${esc(describe(l, this.mixer))}</em></div>
        <span class="layer-acts"><button class="icon" data-act="copy" title="Duplicate" aria-label="Duplicate ${esc(l.name)}">⧉</button><button class="icon" data-act="remove" title="Remove" aria-label="Remove ${esc(l.name)}">✕</button></span>
      </div>
      <canvas class="scope${s.type === 'signal' ? ' monitor' : ''}" data-scope="${l.id}" aria-hidden="true"></canvas>
      ${s.type === 'wire' ? `<div class="layer-row"><span></span><button class="ghost" data-act="line">Redraw line</button></div>` : ''}
      ${s.type === 'motion' ? `<div class="layer-row">
        <label class="mini">Plays<select data-k="mode"><option value="hits"${s.mode === 'hits' ? ' selected' : ''}>When it hits</option><option value="beat"${s.mode === 'hits' ? '' : ' selected'}>On the beat</option></select></label>
        <button class="ghost" data-act="box">${s.box ? 'Redraw box' : 'Draw a box'}</button>
      </div>
      ${s.mode === 'hits' ? `<label class="mini">Sensitivity<input type="range" min="0" max="1" step="0.01" data-k="sens" value="${s.sens ?? 0.5}"></label>` : ''}` : ''}
      ${s.type === 'signal' ? `<div class="layer-row">
        <label class="mini">Reads<select data-k="signal">${Object.entries(SIGNALS).map(([k, v]) => `<option value="${k}"${k === s.signal ? ' selected' : ''}>${esc(v.label)}</option>`).join('')}</select></label>
        <label class="mini">Used as<select data-k="apply">${applyOptions(s)}</select></label>
      </div>
      ${sigHint}
      ${s.signal === 'scan' ? `<label class="mini">Oscilloscope line height<input type="range" min="0.02" max="0.98" step="0.01" data-k="y" value="${s.y}"></label>` : ''}` : ''}
      <div class="layer-row">
        ${noInst ? `<span class="mini">${s.apply === 'eq' ? 'Amount of EQ' : 'Amount'}</span>` : `<select data-k="inst" aria-label="Instrument">${instOptions(l.inst, s.type === 'score')}</select>`}
        <label class="vol" aria-label="${noInst ? 'Amount' : 'Volume'}"><input type="range" min="0" max="1" step="0.01" data-k="vol" value="${l.vol}"></label>
      </div>
      ${!noInst && info.wave && s.type !== 'signal' ? `<div class="layer-row">
        <label class="mini">Wave shape<select data-k="wave">${WAVES.map((w) => `<option value="${w.id}"${w.id === (l.wave || info.wave) ? ' selected' : ''}>${esc(w.label)}</option>`).join('')}</select></label>
        ${l.wave === 'picture' ? `<label class="mini">Oscilloscope line height<input type="range" min="0.02" max="0.98" step="0.01" data-k="scanY" value="${l.scanY ?? 0.6}"></label>` : '<span></span>'}
      </div>` : ''}
      ${rhythmRow}
      <div class="chips">${fx}</div>
      <details data-more ${this.open.has(l.id) ? 'open' : ''}><summary>More</summary>
        ${fxAmt ? `<div class="fx-amts">${fxAmt}</div>` : ''}
        <div class="more">
          <label class="mini">Chance it plays<input type="range" min="0" max="1" step="0.01" data-k="chance" value="${l.chance}"></label>
          <div class="mini">Octave <span class="stepper"><button data-act="oct-" aria-label="Lower octave">−</button><b>${l.octave > 0 ? '+' : ''}${l.octave}</b><button data-act="oct+" aria-label="Higher octave">+</button></span></div>
          ${tol}${degreeSel}${lock}
        </div>
        ${soundIo}
      </details>
    </article>`;
  }

  click(e) {
    if (e.target.closest('[data-starter]')) { ev('Starter Mix Loaded'); return this.starter(); }
    const l = this.find(e.target);
    if (!l) return;
    const act = e.target.closest('[data-act]')?.dataset.act;
    const fx = e.target.closest('[data-fx]')?.dataset.fx;
    if (act === 'power') { l.on = !l.on; return this.commit(); }
    if (act === 'box') return this.onMotion(l);
    if (act === 'line') return this.onWire(l);
    if (act === 'copy') return this.duplicate(l);
    if (this.streaming && l.id !== this.pinned && !act && !fx) return this.setPin(l.id);
    if (act === 'remove') { this.mixer.layers = this.layers.filter((x) => x !== l); return this.commit(); }
    if (act === 'oct-' || act === 'oct+') { l.octave = Math.max(-2, Math.min(2, l.octave + (act === 'oct+' ? 1 : -1))); return this.commit(); }
    if (fx) { l.fx[fx].on = !l.fx[fx].on; return this.commit(); }
    const step = e.target.closest('[data-step]');
    if (step) {
      const i = Number(step.dataset.step);
      l.pattern[i] = l.pattern[i] ? 0 : 1;
      step.setAttribute('aria-pressed', String(!!l.pattern[i]));
      return this.save();
    }
    if (act === 'save-sound') {
      const name = prompt('Name this sound', `${l.name} · ${instrumentInfo(l.inst).label}`);
      if (!name) return;
      if (!sounds.save(soundOf(l, name))) alert('This browser would not save it (storage is full or blocked).');
      return this.render();
    }
  }

  input(e) {
    const l = this.find(e.target);
    if (!l) return;
    const k = e.target.dataset.k;
    const fxa = e.target.dataset.fxamt;
    const v = Number(e.target.value);
    if (fxa) { l.fx[fxa].amt = v; this.mixer.applyFx(l); this.save(); return; }
    if (k === 'vol' || k === 'chance') { l[k] = v; this.commit(false); }
    if (k === 'tol') { l.source.tol = v; this.save(); }
    if (k === 'sens') { l.source.sens = v; this.save(); }
    if (k === 'y') { l.source.y = v; this.save(); this.onScan?.(l, v); }
    if (k === 'scanY') { l.scanY = v; this.save(); this.onScan?.(l, v); }
  }

  change(e) {
    const l = this.find(e.target);
    if (!l) return;
    const k = e.target.dataset.k;
    if (k === 'inst') {
      l.inst = e.target.value; l.wave = undefined;
      // A single drum voice is most useful with a pattern, so it starts with one.
      const info = instrumentInfo(l.inst);
      if (info.drum && l.inst !== 'drums' && RHYTHMIC.includes(l.source.type) && l.rhythm !== 'pattern' && !l.pattern) {
        l.rhythm = 'pattern'; l.pattern = defaultPattern(l.inst, l.steps);
      }
      this.commit();
    }
    if (k === 'rhythm') {
      l.rhythm = e.target.value;
      if (l.rhythm === 'pattern' && (!Array.isArray(l.pattern) || l.pattern.length !== l.steps)) l.pattern = defaultPattern(l.inst, l.steps);
      this.commit();
    }
    if (k === 'steps') {
      const n = Number(e.target.value);
      const old = l.pattern || [];
      l.pattern = Array.from({ length: n }, (_, i) => old[i] || 0);
      if (!l.pattern.some(Boolean)) l.pattern = defaultPattern(l.inst, n);
      l.steps = n;
      this.commit();
    }
    if (k === 'lock') { l.lock = e.target.checked; this.save(); }
    if (k === 'load-sound' && e.target.value !== '') {
      const snd = sounds.list()[Number(e.target.value)];
      if (snd) { applySound(l, snd); this.commit(); }
    }
    if (k === 'wave') { l.wave = e.target.value; this.commit(); }
    if (k === 'signal') {
      // A layer still named after its monitor follows the new one.
      if (SIGNAL_LABELS.includes(l.name) || l.name === 'Signal') l.name = SIGNALS[e.target.value].label;
      l.source.signal = e.target.value;
      this.commit();
    }
    if (k === 'apply') { l.source.apply = e.target.value; if (['shape', 'chord'].includes(l.source.apply) && l.inst === 'none') l.inst = 'pad'; this.commit(); }
    if (k === 'every') { l.every = Number(e.target.value); this.commit(); }
    if (k === 'mode') { l.source.mode = e.target.value; this.commit(); }
    if (k === 'degree') { l.source.degree = Number(e.target.value); this.commit(); }
    if (k === 'tol') this.commit();
  }

  // Remember which cards have "More" open across re-renders.
  trackOpen() {
    this.root.addEventListener('toggle', (e) => {
      const card = e.target.closest('[data-id]');
      if (!card || !e.target.matches('details[data-more]')) return;
      if (e.target.open) this.open.add(card.dataset.id); else this.open.delete(card.dataset.id);
    }, true);
  }

  starter() {
    const light = newLayer({ type: 'light' }, { vol: 0.5 });
    const cars = newLayer({ type: 'vehicles' }, { inst: 'piano', lock: true });
    const kick = newLayer({ type: 'motion' }, { name: 'Kick', inst: 'kick', vol: 0.6, rhythm: 'pattern', steps: 8, pattern: defaultPattern('kick', 8) });
    const hat = newLayer({ type: 'motion' }, { name: 'Hats', inst: 'hat', vol: 0.4, rhythm: 'pattern', steps: 8, pattern: defaultPattern('hat', 8) });
    this.mixer.layers = [cars, kick, hat, light];
    this.commit();
  }

  noteOn(n) {
    (this.notes.get(n.layerId) || this.notes.set(n.layerId, []).get(n.layerId)).push({ t: performance.now(), note: n.note });
  }

  // What the layer is hearing right now, 0..1.
  inputLevel(l, v, now) {
    const t = l.source.type;
    if (t === 'color') return this.mixer.inputs.presence.get(l.id)?.level || 0;
    if (t === 'motion') return this.mixer.motionLevel(l);
    if (t === 'light') return this.mixer.inputs.brightness;
    if (t === 'signal') { const sig = this.mixer.signalFor(l); return sig ? sig.wave.reduce((a, b) => a + b, 0) / sig.wave.length : 0; }
    if (t === 'zone') { const z = this.mixer.inputs.zones[l.source.zone - 1]; return z?.n ? Math.min(1, 0.15 + (z.colorful || 0) * 3) : 0; }
    return v ? Math.max(0, 1 - (now - v.flash) / 900) : 0;
  }

  // Called every animation frame: each layer's scope scrolls what it hears
  // (shaded, in its own color) and what it plays (bright line), with the live
  // waveform on the right and note names where notes were struck.
  animate(now) {
    if (now - this.lastSample < 33) return;
    this.lastSample = now;
    if (!this.ink || now - this.inkAt > 2000) { this.ink = getComputedStyle(this.root).getPropertyValue('--ink').trim() || '#fff'; this.inkAt = now; }
    const HIST = 180; // ~6 s
    for (const l of this.layers) {
      const v = this.mixer.voices.get(l.id);
      const f = this.root.querySelector(`[data-flash="${l.id}"]`);
      if (f) f.style.opacity = v ? Math.max(0, 1 - (now - v.flash) / 600) : 0;
      let h = this.hist.get(l.id);
      if (!h) { h = { inp: new Float32Array(HIST), out: new Float32Array(HIST), i: 0 }; this.hist.set(l.id, h); }
      const out = v && this.mixer.playing ? Math.min(1, v.meter.getValue() * 4) : 0;
      h.inp[h.i % HIST] = l.on ? this.inputLevel(l, v, now) : 0;
      h.out[h.i % HIST] = out;
      h.i++;
      const card = this.root.querySelector(`[data-id="${l.id}"]`);
      card?.classList.toggle('sounding', out > 0.03);
      const c = this.root.querySelector(`[data-scope="${l.id}"]`);
      if (c) this.drawScope(c, l, v, h, HIST, now);
      const ph = this.mixer.playheads.get(l.id);
      if (ph && l.rhythm === 'pattern' && ph.at <= now) {
        const grid = this.root.querySelector(`[data-steps="${l.id}"]`);
        if (grid && grid.dataset.now !== String(ph.i)) {
          grid.querySelector('.now')?.classList.remove('now');
          grid.children[ph.i]?.classList.add('now');
          grid.dataset.now = String(ph.i);
        }
      }
      const notes = this.notes.get(l.id);
      if (notes) while (notes.length && now - notes[0].t > HIST * 33) notes.shift();
    }
  }

  drawScope(c, l, v, h, HIST, now) {
    const dpr = window.devicePixelRatio || 1;
    const W = c.clientWidth, H = c.clientHeight;
    if (!W) return;
    if (c.width !== Math.round(W * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    const g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const histW = W * 0.72, waveX = histW + 6, waveW = W - waveX;
    const col = swatchOf(l);
    const y = (val) => H - 3 - val * (H - 8);
    const xAt = (k) => (k / (HIST - 1)) * histW;
    const sig = (l.source.type === 'signal' || l.wave === 'picture') ? this.mixer.signalFor(l) : null;
    if (sig && l.source.type === 'signal') {
      this.drawMonitor(g, l, sig, W, H, histW);
    } else {
    // What it hears: a shaded area in the layer's color, over the last ~6 s.
    g.beginPath(); g.moveTo(0, H);
    for (let k = 0; k < HIST; k++) g.lineTo(xAt(k), y(h.inp[(h.i + k) % HIST]));
    g.lineTo(histW, H); g.closePath();
    g.globalAlpha = 0.45; g.fillStyle = col; g.fill();
    // What it plays: a bright line on top.
    g.globalAlpha = 1; g.beginPath();
    for (let k = 0; k < HIST; k++) { const px = xAt(k), py = y(h.out[(h.i + k) % HIST]); k ? g.lineTo(px, py) : g.moveTo(px, py); }
    g.strokeStyle = this.ink; g.lineWidth = 1.5; g.stroke();
    // Notes, where they happened.
    g.font = '600 10px ui-sans-serif, system-ui, sans-serif'; g.fillStyle = this.ink;
    let lastLabel = Infinity;
    for (const n of [...(this.notes.get(l.id) || [])].reverse()) {
      const px = histW - ((now - n.t) / (HIST * 33)) * histW;
      if (px < 0 || px > histW) continue;
      g.globalAlpha = 0.9; g.fillRect(px, 2, 1.5, H - 4);
      // Newest labels win; older ones are skipped when they'd overlap.
      if (W > 220 && lastLabel - px > 26) { g.fillText(n.note, px + 3, 11); lastLabel = px; }
    }
    }
    // The live waveform coming out of the layer.
    g.globalAlpha = 1;
    g.strokeStyle = col; g.lineWidth = 1.5; g.beginPath();
    const wv = v && this.mixer.playing ? v.wave.getValue() : null;
    for (let k = 0; k < 64; k++) {
      const s = wv ? wv[k * 4] : 0;
      const px = waveX + (k / 63) * waveW, py = H / 2 - Math.max(-1, Math.min(1, s * 3)) * (H / 2 - 3);
      k ? g.lineTo(px, py) : g.moveTo(px, py);
    }
    g.stroke();
    g.globalAlpha = 0.3; g.fillStyle = this.ink; g.fillRect(histW + 2, 3, 1, H - 6);
    g.globalAlpha = 1;
  }

  // A monitor layer shows its monitor's own picture, marks what it takes from it,
  // and next to that what it turns into (harmonics, chord, EQ or volume).
  drawMonitor(g, l, sig, W, H, right) {
    const s = l.source;
    const col = swatchOf(l);
    const iw = Math.min((H * MW) / MH, right * 0.62), ih = (iw * MH) / MW, oy = (H - ih) / 2;
    const mark = (text, x, y, align = 'left') => {
      g.textAlign = align; g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillText(text, x + 1, y + 1);
      g.fillStyle = '#fff'; g.fillText(text, x, y); g.textAlign = 'left';
    };
    g.save();
    g.translate(0, oy);
    g.beginPath(); g.rect(0, 0, iw, ih); g.clip();
    g.fillStyle = '#000'; g.fillRect(0, 0, iw, ih);
    const src = this.monitors?.canvasFor(s.signal, s.y);
    if (src) g.drawImage(src, 0, 0, iw, ih);
    g.font = '600 9px ui-sans-serif, system-ui, sans-serif';
    g.strokeStyle = col; g.fillStyle = col; g.lineWidth = 1.5;
    if (s.signal === 'scan') {
      // Sync pulse and color burst make no sound: dim them and frame the part that is heard.
      const a = SCOPE_ACTIVE * iw;
      g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(0, 0, a, ih);
      g.strokeRect(a + 0.75, 0.75, iw - a - 1.5, ih - 1.5);
      mark('heard', a + 4, 11);
    } else if (s.signal === 'levels') {
      // The monitor squashed sideways: how much of the picture sits at each brightness.
      const n = sig.wave.length, bh = ih / n;
      g.globalAlpha = 0.85;
      sig.wave.forEach((v, k) => { const len = v * iw * 0.3; g.fillRect(iw - len, ih - (k + 1) * bh, len, Math.max(1, bh - 0.3)); });
      g.globalAlpha = 1;
      mark('heard →', iw - iw * 0.3 - 4, 11, 'right');
    } else if (s.signal === 'vector') {
      // Spokes for how much of each hue the layer hears; chord notes ringed on their hues.
      const cx = iw / 2, cy = ih / 2;
      g.globalAlpha = 0.9;
      sig.wave.forEach((v, bin) => {
        const [px, py] = vecBinPoint(bin, v);
        g.beginPath(); g.moveTo(cx, cy); g.lineTo(px * iw, py * ih); g.stroke();
      });
      g.globalAlpha = 1;
      if (s.apply === 'chord') {
        for (const c of this.mixer.vectorChord(l)) {
          const [px, py] = vecBinPoint(c.bin, 0.95);
          g.beginPath(); g.arc(px * iw, py * ih, 5, 0, Math.PI * 2); g.stroke();
          mark(midiName(c.midi), px * iw + (px < 0.5 ? -8 : 8), py * ih + 3, px < 0.5 ? 'right' : 'left');
        }
      }
    } else if (s.signal === 'detail') {
      // The newest row, at the top, is what the layer hears.
      g.strokeRect(0.75, 0.75, iw - 1.5, Math.max(4, 3 * (ih / MH)));
      mark('now: heard', 4, 16);
    }
    g.restore();

    // What it becomes.
    const x0 = iw + 10, x1 = right - 6, mw = x1 - x0;
    if (mw < 36) return;
    g.font = '600 9px ui-sans-serif, system-ui, sans-serif'; g.fillStyle = this.ink; g.globalAlpha = 0.7;
    g.fillText(TAKES[s.apply], x0, 10);
    g.globalAlpha = 1;
    const top = 16, bot = H - 3, bh = bot - top;
    if (s.apply === 'shape') {
      const p = sig.partials, w = mw / p.length;
      g.fillStyle = col;
      p.forEach((v, k) => g.fillRect(x0 + k * w + 0.5, bot - v * bh, Math.max(1, w - 1.5), Math.max(1, v * bh)));
      const last = (this.notes.get(l.id) || []).at(-1);
      if (last) { g.fillStyle = this.ink; g.textAlign = 'right'; g.fillText(last.note, x1, 10); g.textAlign = 'left'; }
    } else if (s.apply === 'chord') {
      const notes = this.mixer.chordNotes(l).map(midiName);
      g.fillStyle = this.ink; g.font = '600 12px ui-sans-serif, system-ui, sans-serif';
      if (notes.length) notes.forEach((n, i) => g.fillText(n, x0, top + 12 + i * 15));
      else { g.globalAlpha = 0.6; g.font = '600 10px ui-sans-serif, system-ui, sans-serif'; g.fillText(s.signal === 'vector' ? 'gray: no chord' : 'no peaks', x0, top + 12); g.globalAlpha = 1; }
    } else if (s.apply === 'eq') {
      const gains = this.mixer.eqGains;
      g.fillStyle = col;
      if (s.signal === 'levels') {
        // Stacked like the monitor: dark (bass) at the bottom, light (treble) at the top.
        const cx = x0 + mw / 2, rh = bh / gains.length;
        g.globalAlpha = 0.35; g.fillRect(cx, top, 1, bh); g.globalAlpha = 1;
        gains.forEach((db, b) => { const len = (db / 15) * (mw / 2 - 2); g.fillRect(Math.min(cx, cx + len), bot - (b + 1) * rh + 1, Math.abs(len) || 1, Math.max(1, rh - 2)); });
        g.fillStyle = this.ink; g.globalAlpha = 0.6; g.textAlign = 'right';
        g.fillText('treble', x1, top + 8); g.fillText('bass', x1, bot - 1); g.textAlign = 'left'; g.globalAlpha = 1;
      } else {
        const cy = top + bh / 2, cw = mw / gains.length;
        g.globalAlpha = 0.35; g.fillRect(x0, cy, mw, 1); g.globalAlpha = 1;
        gains.forEach((db, b) => { const len = (db / 15) * (bh / 2 - 1); g.fillRect(x0 + b * cw + cw * 0.2, Math.min(cy, cy - len), cw * 0.6, Math.abs(len) || 1); });
      }
    } else if (s.apply === 'volume') {
      const level = Math.min(1, sig.level ?? sig.wave.reduce((a, b) => a + b, 0) / sig.wave.length);
      g.globalAlpha = 0.3; g.fillStyle = this.ink; g.fillRect(x0, top, 10, bh);
      g.globalAlpha = 1; g.fillStyle = col; g.fillRect(x0, bot - level * bh, 10, level * bh);
      g.fillStyle = this.ink; g.fillText(`${Math.round(level * 100)}%`, x0 + 16, bot - 2);
    }
  }
}

function noteFor(mixer, degree, octave) {
  const m = mixer.degreeToMidi(degree, 60 + 12 * octave);
  return `${NOTE_NAMES[m % 12]}${Math.floor(m / 12) - 1}`;
}
