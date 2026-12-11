// The Voice panel: live controls for the mic chain in voice.js.
import { VOICE_DEFAULTS } from './voice.js';

const NOTES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const noteOf = (hz) => {
  const m = Math.round(69 + 12 * Math.log2(hz / 440));
  return `${NOTES[((m % 12) + 12) % 12]}${Math.floor(m / 12) - 1}`;
};

const SLIDERS = [
  { k: 'noise', label: 'Background noise removal', min: 0, max: 1, step: 0.01, show: (v) => `${Math.round(v * 100)}%`, hint: 'Fans, hiss, hum, traffic. Lower it if your words sound chewed.' },
  { k: 'gate', label: 'Mute between words', min: -80, max: -25, step: 1, show: (v) => (v <= -80 ? 'Off' : `${v} dB`), hint: 'Silences the mic when you’re not talking: clicks, breaths, the room. Raise until the quiet bits go silent but words don’t get clipped.' },
  { k: 'clarity', label: 'Clarity', min: 0, max: 8, step: 0.5, show: (v) => `+${v} dB`, hint: 'Lifts the part of your voice that cuts through the music.' },
  { k: 'evenness', label: 'Evenness', min: 0, max: 1, step: 0.01, show: (v) => `${Math.round(v * 100)}%`, hint: 'Brings quiet words up and loud ones down.' },
  { k: 'warmth', label: 'Warmth', min: 0, max: 8, step: 0.5, show: (v) => `+${v} dB`, hint: 'Adds low-end body for a fuller, deeper sound without changing your pitch. Cleanest way to sound deeper.' },
  { k: 'shift', label: 'Pitch', min: -6, max: 6, step: 0.5, show: (v) => (v === 0 ? 'Natural' : `${v > 0 ? '+' : ''}${v} semitones`), hint: 'Moves your voice down (deeper) or up. −1 to −3 still sounds like you; past that it turns into a character voice.' },
  { k: 'volume', label: 'Voice volume', min: -12, max: 12, step: 0.5, show: (v) => `${v > 0 ? '+' : ''}${v} dB`, hint: '' },
  { k: 'tune', label: 'Autotune', min: 0, max: 1, step: 0.01, show: (v) => (v === 0 ? 'Off' : v < 0.45 ? 'Natural' : v < 0.85 ? 'Strong' : 'Robot'), hint: 'Pulls your pitch onto the song’s key and scale. Low is a gentle nudge; all the way up is the hard, robotic snap.' },
];

export class VoiceUI {
  constructor(root, media) {
    Object.assign(this, { root, media });
    this.cleaner = media.cleaner;
    this.render();
    this.cleaner.onPitch = ({ hz, ratio }) => {
      const el = root.querySelector('[data-pitch]');
      if (!el) return;
      el.textContent = hz ? `Hearing ${noteOf(hz)} → ${noteOf(hz * ratio)}` : 'Hearing: no clear pitch';
    };
  }

  render() {
    const p = this.cleaner.p;
    this.root.innerHTML = `
      <div class="vp-row vp-checks">
        <label class="check"><input type="checkbox" data-k="clean"${p.clean ? ' checked' : ''}> Process my voice</label>
        <label class="check" title="Removes the music and room echo your mic hears from your speakers"><input type="checkbox" data-k="echo"${p.echo ? ' checked' : ''}> Echo removal</label>
        <label class="check" title="Plays your processed voice in your ears. Headphones only, or it will feed back."><input type="checkbox" data-k="monitor"${p.monitor ? ' checked' : ''}${p.clean ? '' : ' disabled'}> Hear myself (headphones)</label>
        <button class="ghost" data-reset>Reset</button>
      </div>
      <div class="vp-grid">
        ${SLIDERS.map((s) => `<label class="vp-slider" title="${s.hint}">
          <span><b>${s.label}</b><output data-out="${s.k}">${s.show(p[s.k])}</output></span>
          <input type="range" min="${s.min}" max="${s.max}" step="${s.step}" value="${p[s.k]}" data-k="${s.k}"${p.clean ? '' : ' disabled'}>
          ${s.k === 'tune' ? '<small data-pitch>Sing or talk to see the note it hears</small>' : s.hint ? `<small>${s.hint}</small>` : ''}
        </label>`).join('')}
      </div>
      ${p.clean ? '' : '<p class="vp-note">Processing is off: the plain mic is recorded, with the browser’s own noise suppression.</p>'}`;
  }

  bind() {
    this.root.addEventListener('input', (e) => {
      const k = e.target.dataset.k;
      if (!k || e.target.type !== 'range') return;
      const v = Number(e.target.value);
      this.cleaner.set(k, v);
      const s = SLIDERS.find((x) => x.k === k);
      this.root.querySelector(`[data-out="${k}"]`).textContent = s.show(v);
    });
    this.root.addEventListener('change', (e) => {
      const k = e.target.dataset.k;
      if (!k || e.target.type !== 'checkbox') return;
      this.cleaner.set(k, e.target.checked);
      if (k === 'clean' || k === 'echo') { this.media.restartMic(); this.render(); }
    });
    this.root.addEventListener('click', (e) => {
      if (!e.target.closest('[data-reset]')) return;
      const needRestart = this.cleaner.p.clean !== VOICE_DEFAULTS.clean || this.cleaner.p.echo !== VOICE_DEFAULTS.echo;
      Object.assign(this.cleaner.p, VOICE_DEFAULTS);
      this.cleaner.save();
      this.cleaner.apply();
      if (needRestart) this.media.restartMic();
      this.render();
    });
    return this;
  }
}
