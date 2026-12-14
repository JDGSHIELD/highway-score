// The "Save & share" panel above the layers: your saved mixes, examples,
// share links, files, and the sounds saved from layer cards.
import { ev } from './events.js';
import { mixes, sounds, mixOf, shareLink, downloadMix, readMixFile, EXAMPLES, cleanMix } from './presets.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export class PresetsUI {
  // current(): { layers, root, scale, bpm, camera } · load(mix): replaces the layers
  constructor({ root, current, load, notify }) {
    Object.assign(this, { root, current, load, notify });
    root.addEventListener('click', (e) => this.click(e));
    root.addEventListener('change', (e) => this.change(e));
  }

  render() {
    const saved = mixes.list();
    const snd = sounds.list();
    const row = (m, i, kind) => `<li><span>${esc(m.name)}<em>${m.layers?.length || 0} layers</em></span>
      <button class="ghost" data-load="${kind}:${i}">Load</button>
      <button class="ghost" data-share="${kind}:${i}">Share</button>
      ${kind === 'mine' ? `<button class="icon" data-del-mix="${i}" aria-label="Delete ${esc(m.name)}">✕</button>` : ''}</li>`;
    this.root.innerHTML = `
      <div class="pre-save">
        <label class="field"><span>This mix</span><input id="mix-name" maxlength="60" placeholder="Name it" value="${esc(this.lastName || '')}"></label>
        <button class="add" data-act="save">Save</button>
        <button class="ghost" data-act="share">Share link</button>
        <button class="ghost" data-act="download">Download file</button>
        <label class="ghost file">Open a file<input type="file" accept=".json,application/json" data-act="open" hidden></label>
      </div>
      <p class="pick-hint">A mix keeps every layer (what it listens to and how it sounds), the key, scale, tempo and camera. Tripwires keep their place in the picture. Painted zones stay with the camera in your browser and are not shared.</p>
      ${saved.length ? `<h3>Saved in this browser</h3><ul class="pre-list">${saved.map((m, i) => row(m, i, 'mine')).join('')}</ul>` : ''}
      <h3>Examples</h3><ul class="pre-list">${EXAMPLES.map((m, i) => row(m, i, 'ex')).join('')}</ul>
      ${snd.length ? `<h3>Saved sounds</h3><p class="pick-hint">Load these from a layer's <b>More</b> menu.</p><ul class="pre-list">${snd.map((x) => `<li><span>${esc(x.name)}</span><button class="icon" data-del-sound="${esc(x.name)}" aria-label="Delete ${esc(x.name)}">✕</button></li>`).join('')}</ul>` : ''}`;
  }

  nameNow() {
    const v = this.root.querySelector('#mix-name')?.value.trim();
    this.lastName = v || this.lastName;
    return v || this.lastName || `Mix ${new Date().toLocaleDateString()}`;
  }

  mixNow() {
    const c = this.current();
    if (!c.layers.length) { this.notify('Add a layer first: there is nothing to save yet.'); return null; }
    return mixOf({ name: this.nameNow(), ...c });
  }

  pick(ref) {
    const [kind, i] = ref.split(':');
    const raw = (kind === 'ex' ? EXAMPLES : mixes.list())[Number(i)];
    return cleanMix(raw);
  }

  async share(mix) {
    if (!mix) return;
    const url = await shareLink(mix);
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) { await navigator.share({ title: `Highway Score · ${mix.name}`, url }); ev('Mix Shared', { method: 'share sheet', layers: mix.layers.length }); }
      else { await navigator.clipboard.writeText(url); this.notify(`Link to “${mix.name}” copied.`); ev('Mix Shared', { method: 'copy link', layers: mix.layers.length }); }
    } catch (err) {
      if (err?.name !== 'AbortError') prompt('Copy this link', url);
    }
  }

  async click(e) {
    const act = e.target.closest('[data-act]')?.dataset.act;
    const t = e.target.closest('[data-load],[data-share],[data-del-mix],[data-del-sound]');
    if (act === 'save') {
      const m = this.mixNow();
      if (m) ev('Mix Saved', { layers: m.layers.length });
      if (m) { this.notify(mixes.save(m) ? `Saved “${m.name}”.` : 'This browser would not save it (storage is full or blocked).'); this.render(); }
    } else if (act === 'share') this.share(this.mixNow());
    else if (act === 'download') { const m = this.mixNow(); if (m) { downloadMix(m); ev('Mix Downloaded'); } }
    if (!t) return;
    if (t.dataset.load) { const m = this.pick(t.dataset.load); if (m) { ev('Mix Loaded', t.dataset.load.startsWith('ex') ? { from: 'example', mix: m.name } : { from: 'saved' }); this.lastName = m.name; this.load(m); } }
    if (t.dataset.share) this.share(this.pick(t.dataset.share));
    if (t.dataset.delMix && confirm('Delete this saved mix? This cannot be undone.')) { mixes.remove(mixes.list()[Number(t.dataset.delMix)]?.name); this.render(); }
    if (t.dataset.delSound) { sounds.remove(t.dataset.delSound); this.render(); }
  }

  async change(e) {
    if (e.target.dataset.act !== 'open') return;
    const m = await readMixFile(e.target.files?.[0]);
    e.target.value = '';
    if (!m) return this.notify('That file is not a Highway Score mix.');
    ev('Mix Loaded', { from: 'file' });
    this.lastName = m.name;
    this.load(m);
  }
}
