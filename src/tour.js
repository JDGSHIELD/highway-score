// First-visit tour: five pop-ups that point at the camera, the camera picker,
// Play, the signal monitors and the layers. Shown once per browser; skipping
// or finishing both count as seen. "Take the tour" in How it works replays it.
import { ev } from './events.js';

const SEEN_KEY = 'highway-score/tour';
const GAP = 12;
const PAD = 6;

const STEPS = [
  {
    target: ['#view'],
    title: 'This is a live highway camera',
    body: 'Everything you’ll hear comes from what’s moving in this picture: the cars, the colors, the light.',
  },
  {
    target: ['.panel .field', '#camera-meta', '.panel .upload'],
    title: 'Choose your road',
    body: 'Switch cameras here, or use your own clip. Your video stays on your device and is never uploaded.',
  },
  {
    target: ['#listen'],
    title: 'Press Play to hear it',
    body: 'We’ll start you with a ready-made mix: vehicles on piano, a kick and hi-hat on motion, and the light as a drone.',
    play: true,
  },
  {
    target: ['#monitors'],
    title: 'The picture as a signal',
    body: 'These scopes read the video the way a TV engineer would: brightness, detail and color. Tap <b>+ Play this</b> on any of them to add it as a sound.',
  },
  {
    target: ['.layers-head', '#layers > :first-child'],
    block: 'start',
    title: 'These are your layers',
    body: 'Each one listens to one thing and plays it on an instrument. Change the instrument, switch layers off, or tap <b>+ Add layer</b> to build your own.',
  },
];

function seen() {
  try { return localStorage.getItem(SEEN_KEY) === 'done'; } catch { return false; }
}
function markSeen() {
  try { localStorage.setItem(SEEN_KEY, 'done'); } catch { /* private mode: it just shows again */ }
}

// The union of the targets' boxes, clipped to the viewport.
function rectOf(els) {
  const rs = els.map((e) => e.getBoundingClientRect()).filter((r) => r.width || r.height);
  if (!rs.length) return null;
  const top = Math.min(...rs.map((r) => r.top)), left = Math.min(...rs.map((r) => r.left));
  const bottom = Math.max(...rs.map((r) => r.bottom)), right = Math.max(...rs.map((r) => r.right));
  return { top, left, bottom, right, width: right - left, height: bottom - top };
}

export class Tour {
  // play(): load a starter mix if the mixer is empty and start sound. Must run
  // synchronously inside the click so the browser allows audio.
  // isPlaying(): whether sound is on.
  // fill(): load the starter mix if there are no layers.
  constructor({ play, fill, isPlaying }) {
    this.play = play;
    this.fill = fill;
    this.isPlaying = isPlaying;
    this.i = -1;
    this.raf = 0;
    this.onKey = (e) => {
      if (e.key === 'Escape') this.end();
      else if (e.key === 'ArrowRight') this.next();
      else if (e.key === 'ArrowLeft') this.go(this.i - 1);
    };
    // Pressing the real Play button on the Play step counts too.
    this.onListen = () => {
      if (!STEPS[this.i]?.play) return;
      this.fill();
      setTimeout(() => { if (STEPS[this.i]?.play) this.next(); }, 300);
    };
  }

  maybeStart() {
    if (seen() || new URLSearchParams(location.search).has('notour')) return;
    // Let the page lay out before pointing at it.
    setTimeout(() => this.start(), 600);
  }

  start() {
    if (this.i >= 0) return;
    this.spot = document.createElement('div');
    this.spot.className = 'tour-spot';
    this.card = document.createElement('div');
    this.card.className = 'tour-card';
    this.card.setAttribute('role', 'dialog');
    this.card.setAttribute('aria-live', 'polite');
    this.card.addEventListener('click', (e) => {
      const b = e.target.closest('[data-tour]');
      if (!b) return;
      const a = b.dataset.tour;
      if (a === 'skip' || a === 'done') { ev('Tour Ended', { how: a, step: this.i + 1 }); this.end(); }
      else if (a === 'back') this.go(this.i - 1);
      else if (a === 'next') this.next();
      else if (a === 'play') this.play(); // the Play click moves the tour on
    });
    document.body.append(this.spot, this.card);
    document.body.classList.add('touring');
    document.addEventListener('keydown', this.onKey);
    document.getElementById('listen')?.addEventListener('click', this.onListen);
    this.go(0);
    const loop = () => { this.place(); this.raf = requestAnimationFrame(loop); };
    this.raf = requestAnimationFrame(loop);
  }

  next() { if (this.i >= STEPS.length - 1) this.end(); else this.go(this.i + 1); }

  go(i) {
    if (i < 0 || i >= STEPS.length) return;
    this.i = i;
    const s = STEPS[i];
    this.els = s.target.map((q) => document.querySelector(q)).filter(Boolean);
    const last = i === STEPS.length - 1;
    const playing = s.play && this.isPlaying();
    const primary = s.play && !playing ? '<button class="tour-primary" data-tour="play">▶ Play</button>'
      : last ? '<button class="tour-primary" data-tour="done">Start playing</button>'
        : '<button class="tour-primary" data-tour="next">Next</button>';
    this.card.innerHTML = `
      <div class="tour-top"><span class="tour-count">${i + 1} of ${STEPS.length}</span>
        ${last ? '' : '<button class="tour-skip" data-tour="skip">Skip tour</button>'}</div>
      <h3>${s.title}</h3>
      <p>${playing ? 'It’s already playing. ' : ''}${s.body}</p>
      <div class="tour-nav">
        ${i ? '<button class="ghost" data-tour="back">Back</button>' : '<span></span>'}
        ${primary}
      </div>`;
    this.card.setAttribute('aria-label', `Tour, step ${i + 1} of ${STEPS.length}: ${s.title}`);
    const el = this.els[0];
    if (el) {
      const r = rectOf(this.els);
      const tall = r && r.height > window.innerHeight * 0.6;
      el.scrollIntoView({ behavior: 'smooth', block: s.block || (tall ? 'start' : 'center') });
    }
    this.card.querySelector('.tour-primary')?.focus({ preventScroll: true });
  }

  place() {
    const vw = window.innerWidth, vh = window.innerHeight;
    const r = rectOf(this.els || []);
    const card = this.card.getBoundingClientRect();
    if (!r) {
      this.spot.style.opacity = 0;
      Object.assign(this.card.style, { left: `${(vw - card.width) / 2}px`, top: `${(vh - card.height) / 2}px` });
      return;
    }
    // Spotlight, clipped to the screen.
    const top = Math.max(r.top - PAD, 4), bottom = Math.min(r.bottom + PAD, vh - 4);
    Object.assign(this.spot.style, {
      opacity: 1, left: `${r.left - PAD}px`, top: `${top}px`,
      width: `${r.width + PAD * 2}px`, height: `${Math.max(bottom - top, 0)}px`,
    });
    // Card below the target if it fits, else above, else pinned to the bottom of the screen.
    let y;
    if (bottom + GAP + card.height <= vh - 8) y = bottom + GAP;
    else if (top - GAP - card.height >= 8) y = top - GAP - card.height;
    else y = vh - card.height - 8;
    const x = Math.min(Math.max(r.left + r.width / 2 - card.width / 2, 8), vw - card.width - 8);
    Object.assign(this.card.style, { left: `${x}px`, top: `${y}px` });
  }

  end() {
    markSeen();
    cancelAnimationFrame(this.raf);
    document.removeEventListener('keydown', this.onKey);
    document.getElementById('listen')?.removeEventListener('click', this.onListen);
    this.spot?.remove();
    this.card?.remove();
    document.body.classList.remove('touring');
    this.i = -1;
  }
}
