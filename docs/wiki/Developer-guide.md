# Developer guide

Vite + Tone.js 15 + hls.js. No backend, no database: everything runs in the browser and persists in `localStorage`.

```sh
npm install
npm run dev      # http://localhost:5173
npm run build
```

## Data flow

```
video/HLS/still ──► base canvas ─┐
paint ───────────────────────────┴► comp canvas (320×180) ── what the music hears
                                          │
          every 100 ms (live)  ── vehicles.js Tracker ──► mixer.vehicle(v), tripwire crossings ► mixer.wire()
          every 150 ms         ── zones.zoneStats, palette.read (color presence, motion, onset),
                                  signals.readSignals ──► mixer.update(inputs)   (levels, held notes, EQ, volume)
          every 400 ms         ── analysis.analyze ──► score.update, mixer.inputs.brightness
Tone.Transport  '4n' ──► mixer.tick()  zone pulse + "on the beat" layers
                '16n' ──► mixer.step() step-pattern layers
requestAnimationFrame ──► draw picture, overlays, monitors, LayerUI.animate (scopes, playheads)
```

## Files (`src/`)
| File | Role |
|---|---|
| `main.js` | Wiring: cameras, video, the render/listen loop, tools (pick, tripwire, paint, zones), globals, presets panel, shared links |
| `mixer.js` | `Mixer`: per-layer audio chains, pitch mapping, `update` (continuous), `tick`/`step` (clocked), `vehicle`/`wire` (events). Also `SOURCES`, `SCALES`, `FX`, `newLayer`, `defaultPattern` |
| `layers-ui.js` | Layer cards, picker, scopes, pattern grid, per-layer sound save/load |
| `instruments.js` | `INSTRUMENTS` list and `makeInstrument(id, out, wave)`; all share `play/hold/releaseAll/dispose` |
| `signals.js` | `readSignals` → scan lines (oscilloscope), levels (waveform monitor), detail (spectrum waterfall), vector (vectorscope); each `{ wave[64], bands[8], partials[16] }` |
| `monitors.js` | The monitor rack drawings and their **+ Play this** presets |
| `presets.js` | Mix/sound format, cleaning untrusted input, local shelves, share-link encoding, examples |
| `presets-ui.js` | The Save & share panel |
| `palette.js`, `analysis.js`, `vehicles.js`, `zones.js`, `music.js`, `cameras.js`, `video.js` | Picture analysis, tracking, zones, the original score, Caltrans and video loading |

## Audio graph per layer
```
instrument → gain → drive → filter(muffle) → echo → pan → mix out ─► 8-band EQ → mix volume → limiter → speakers
                                                     └─► reverb send ─► shared reverb ─┘
                                                     └─► meter + waveform taps (card scope)
```
`ensureVoice` rebuilds only the instrument when `inst`, `wave` or a signal's `apply` changes. Removed layers are disposed after 3 s so tails ring out.

## Layer schema
| Field | Type / range | Notes |
|---|---|---|
| `id` | string | Runtime only; regenerated on load |
| `name` | string ≤ 40 | Always rendered escaped |
| `on` | bool | |
| `source` | object | see below |
| `inst` | instrument id, or `"none"` | `none` only for score and EQ/volume signal layers |
| `wave` | wave id or absent | synths only |
| `vol`, `chance` | 0–1 | |
| `octave` | −2…2 | |
| `every` | 1, 2, 4, 8 | beat mode |
| `rhythm` | `"beat"` \| `"pattern"` | |
| `steps` | 3,4,5,6,7,8,12,16 | |
| `pattern` | 0/1 array, length = steps, or null | |
| `lock` | bool | vehicles, tripwires |
| `scanY` | 0.02–0.98 | for `wave: "picture"` |
| `fx` | `{echo,reverb,drive,filter}: {on, amt 0–1}` | |

Sources:
| `type` | Extra fields |
|---|---|
| `color` | `rgb[3]` 0–255, `tol` 0.04–0.4, `hsv {h 0–360, s, l}` |
| `zone` | `zone` 1–4 |
| `vehicles`, `motion`, `light`, `score` | none |
| `wire` | `x0,y0,x1,y1` in the 320×180 picture, `degree` 0–15 |
| `signal` | `signal` scan/levels/detail/vector, `apply` shape/chord/eq/volume, `y` 0.02–0.98 |

`presets.cleanLayer` is the single gate for anything loaded from storage, a link or a file. Add new fields there or they are dropped.

## Adding a source
1. `mixer.js`: add to `SOURCES` and the defaults in `newLayer`. If it is a level, add it to `RHYTHMIC` and a branch in `hitsFor`; if held behaviour differs, add a branch in `update`. If it is an event, add a method like `vehicle()` and use `eventTime(l)` so lock-to-beat works.
2. Feed its input from `listen()` in `main.js`.
3. `layers-ui.js`: picker tile, `swatchOf`, `describe`, `inputLevel` (for the scope).
4. `presets.js`: `cleanSource`.
5. Document it in `docs/wiki/Layers.md`.

## Adding an instrument
Add an entry to `INSTRUMENTS` (`kind: 'struck' | 'sustain'`, `group`, optional `wave`, `shift`, `dur`, `drum`) and a case in `makeInstrument` returning `{ play(midi, vel, dur, time), hold?(midis), setPartials?(p), releaseAll(), dispose() }`.

**Tone 15 gotcha:** `MetalSynth`, `MembraneSynth` etc. are `Monophonic`, so `triggerAttackRelease(note, duration, time, velocity)`. The v14 form `(duration, time, velocity)` throws or plays a sub-audio "note"; that was the Metal hits bug.

## Checking instruments make sound
Render each instrument offline in a browser and measure RMS: every non-sampled instrument should be well above 0.005.
```js
import * as Tone from 'tone';
import { INSTRUMENTS, makeInstrument } from '/src/instruments.js';
const buf = await Tone.Offline(({ destination }) => {
  const inst = makeInstrument('metal', destination);
  inst.play(60, 0.9, 0.5, 0.05);
}, 1);
```

## First-visit tour
`src/tour.js` holds the five steps (`STEPS`: CSS selectors to spotlight, title, body). A step with `play: true` calls `play()` from `main.js`, which loads `ui.starter()` when the mixer is empty and clicks Play inside the same user gesture so audio is allowed. Styles are under `/* first-visit tour */` in `style.css`; the docked video is hidden while the tour runs.
