// The layer list: each card is one sound you can switch on and off and shape.
import { INSTRUMENTS, instrumentInfo } from './instruments.js';
import { SOURCES, FX, SCALES, NOTE_NAMES, newLayer } from './mixer.js';
import { ZONES } from './zones.js';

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
  return { vehicles: '#e9e4d8', wire: '#f0b429', motion: '#c86bfa', light: '#fff3c4', score: '#7fb3b0' }[s.type];
}

function describe(l, mixer) {
  const s = l.source;
  if (s.type === 'color') return `Listens for this color · ${pct(s.tol)} tolerance`;
  if (s.type === 'zone') return `Listens to the ${ZONES[s.zone - 1].name.toLowerCase()} on the pulse`;
  if (s.type === 'wire') return `Plucked when a vehicle crosses · ${mixer.previewNote(l)}`;
  return SOURCES[s.type].hint;
}

export class LayerUI {
  constructor({ root, picker, mixer, save, onPick, onWire }) {
    Object.assign(this, { root, picker, mixer, save, onPick, onWire });
    this.open = new Set();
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
    this.open.add(layer.id);
    this.commit();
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
        <button class="tile" data-add="motion"><b>Motion</b><span>Beats when the picture moves</span></button>
        <button class="tile" data-add="light"><b>Light</b><span>A held chord that brightens with the day</span></button>
        <button class="tile" data-add="score"><b>The original piece</b><span>The whole Sierra score as one layer</span></button>
      </div>
      <p class="pick-hint">Or a zone of the picture, played on the pulse:</p>
      <div class="tiles zones">${zones}</div>`;
  }

  pick(e) {
    const b = e.target.closest('[data-add]');
    if (!b) return;
    const type = b.dataset.add;
    this.picker.hidden = true;
    if (type === 'color') return this.onPick();
    if (type === 'wire') return this.onWire();
    if (type === 'score' && this.layers.some((l) => l.source.type === 'score')) return;
    const src = type === 'zone' ? { type, zone: Number(b.dataset.zone) } : { type };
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
    this.root.innerHTML = this.layers.map((l) => this.card(l)).join('');
  }

  card(l) {
    const info = instrumentInfo(l.inst);
    const s = l.source;
    const fx = FX.map((f) => `<button class="chip" data-fx="${f.id}" aria-pressed="${l.fx[f.id].on}">${f.label}</button>`).join('');
    const fxAmt = FX.filter((f) => l.fx[f.id].on).map((f) =>
      `<label class="mini">${f.label}<input type="range" min="0" max="1" step="0.01" data-fxamt="${f.id}" value="${l.fx[f.id].amt}"></label>`).join('');
    const degreeSel = s.type === 'wire'
      ? `<label class="mini">Note<select data-k="degree">${Array.from({ length: SCALES[this.mixer.scale].length * 2 }, (_, d) =>
        `<option value="${d}"${d === (s.degree ?? 0) ? ' selected' : ''}>${esc(noteFor(this.mixer, d, l.octave))}</option>`).join('')}</select></label>` : '';
    const tol = s.type === 'color' ? `<label class="mini">How close a match<input type="range" min="0.04" max="0.4" step="0.01" data-k="tol" value="${s.tol}"></label>` : '';
    const every = info.kind === 'struck' && ['color', 'motion', 'light'].includes(s.type)
      ? `<label class="mini">Play every<select data-k="every">${[1, 2, 4, 8].map((n) => `<option value="${n}"${n === l.every ? ' selected' : ''}>${n === 1 ? 'beat' : `${n} beats`}</option>`).join('')}</select></label>` : '';
    return `<article class="layer${l.on ? '' : ' off'}" data-id="${l.id}">
      <div class="layer-top">
        <button class="power" data-act="power" aria-pressed="${l.on}" aria-label="${l.on ? 'Turn off' : 'Turn on'} ${esc(l.name)}"></button>
        <span class="badge" style="background:${swatchOf(l)}"><i class="flash" data-flash="${l.id}"></i></span>
        <div class="layer-name"><strong>${esc(l.name)}</strong><em>${esc(describe(l, this.mixer))}</em></div>
        <button class="icon" data-act="remove" aria-label="Remove ${esc(l.name)}">✕</button>
      </div>
      <div class="layer-row">
        <select data-k="inst" aria-label="Instrument">${instOptions(l.inst, s.type === 'score')}</select>
        <label class="vol" aria-label="Volume"><input type="range" min="0" max="1" step="0.01" data-k="vol" value="${l.vol}"></label>
      </div>
      <div class="meter-line"><i data-level="${l.id}"></i></div>
      <div class="chips">${fx}</div>
      ${fxAmt ? `<div class="fx-amts">${fxAmt}</div>` : ''}
      <details data-more ${this.open.has(l.id) ? 'open' : ''}><summary>More</summary>
        <div class="more">
          <label class="mini">Chance it plays<input type="range" min="0" max="1" step="0.01" data-k="chance" value="${l.chance}"></label>
          <div class="mini">Octave <span class="stepper"><button data-act="oct-" aria-label="Lower octave">−</button><b>${l.octave > 0 ? '+' : ''}${l.octave}</b><button data-act="oct+" aria-label="Higher octave">+</button></span></div>
          ${every}${tol}${degreeSel}
        </div>
      </details>
    </article>`;
  }

  click(e) {
    if (e.target.closest('[data-starter]')) return this.starter();
    const l = this.find(e.target);
    if (!l) return;
    const act = e.target.closest('[data-act]')?.dataset.act;
    const fx = e.target.closest('[data-fx]')?.dataset.fx;
    if (act === 'power') { l.on = !l.on; return this.commit(); }
    if (act === 'remove') { this.mixer.layers = this.layers.filter((x) => x !== l); return this.commit(); }
    if (act === 'oct-' || act === 'oct+') { l.octave = Math.max(-2, Math.min(2, l.octave + (act === 'oct+' ? 1 : -1))); return this.commit(); }
    if (fx) { l.fx[fx].on = !l.fx[fx].on; return this.commit(); }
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
  }

  change(e) {
    const l = this.find(e.target);
    if (!l) return;
    const k = e.target.dataset.k;
    if (k === 'inst') { l.inst = e.target.value; this.commit(); }
    if (k === 'every') { l.every = Number(e.target.value); this.commit(); }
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
    const cars = newLayer({ type: 'vehicles' }, { inst: 'piano' });
    const motion = newLayer({ type: 'motion' }, { inst: 'drums', vol: 0.45, every: 2 });
    this.mixer.layers = [cars, motion, light];
    this.commit();
  }

  // Called every animation frame: flash badges and move level meters.
  animate(now) {
    for (const l of this.layers) {
      const v = this.mixer.voices.get(l.id);
      const f = this.root.querySelector(`[data-flash="${l.id}"]`);
      if (f) f.style.opacity = v ? Math.max(0, 1 - (now - v.flash) / 600) : 0;
      const m = this.root.querySelector(`[data-level="${l.id}"]`);
      if (m) {
        const lvl = l.source.type === 'color' ? (this.mixer.inputs.presence.get(l.id)?.level || 0)
          : l.source.type === 'motion' ? this.mixer.inputs.motion
            : l.source.type === 'light' ? this.mixer.inputs.brightness : (v ? Math.max(0, 1 - (now - v.flash) / 900) : 0);
        m.style.width = `${Math.round(lvl * 100)}%`;
      }
    }
  }
}

function noteFor(mixer, degree, octave) {
  const m = mixer.degreeToMidi(degree, 60 + 12 * octave);
  return `${NOTE_NAMES[m % 12]}${Math.floor(m / 12) - 1}`;
}
