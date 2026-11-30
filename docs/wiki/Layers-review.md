# Layers review (Nov 2026)

A review of the layer system from two seats: the developer maintaining it and the musician playing it. Fixed in this pass are marked ✅; the rest are ranked by value for effort.

## What works
- **The model is right.** Source → instrument → effects, one switch per layer, is easy to grasp and makes "build up from silence" real.
- **Everything is in key.** Mapping to scale degrees, not pitches, means any combination is consonant on pentatonic scales. That is what makes it playable by non-musicians.
- **The scope per layer** (hears vs plays) is a genuinely good teaching device.

## Fixed in this pass
| | Problem | Fix |
|---|---|---|
| ✅ | **Metal hits never sounded.** It used the Tone 14 call `triggerAttackRelease(duration, time, vel)`; in Tone 15 that throws ("start time must be strictly greater…") or plays a 0.3 Hz note. | Correct v15 call; verified by offline render. |
| ✅ | **Drums were one sound** chosen by how hard it was hit, with no rhythm control. | 8 separate drum voices + the old kit; any struck color/motion/light/signal layer can use a 3–16 step pattern gated by the picture. |
| ✅ | **Vehicles and tripwires were out of time** with everything on the beat. | *Lock to the beat* quantizes them to the next 16th. |
| ✅ | **Signals were opaque.** "Levels → EQ (whole mix)" told you nothing, and their scope used a different x-axis from every other layer without saying so. | "What is this?" on every signal card; axis labels on the scope; playing notes shown. Wiki page explains the 4 × 4 combinations. |
| ✅ | **Nothing could be kept or shared** beyond one browser's current state. | Named mixes, per-layer sounds, share links, files, examples, with sanitizing of untrusted input. |
| ✅ | **Detail → Wave shape was wrong**: a spectrum was analyzed again as if it were a waveform, so the tone had nothing to do with the picture. | Detail's values are used as the harmonics directly. |
| ✅ | **Three scan lines** (oscilloscope, signal layer, picture-wave synth) moved independently. | The oscilloscope follows and drives the last-touched layer's line. |
| ✅ | **16 Reads × Used as combinations with no guidance.** | ★ best fit first, the rest under Experimental. Levels → Volume follows average brightness. |
| ✅ | Flashes and note labels fired when a note was *scheduled*, ~0.1 s before it sounded. | Shown when it sounds. |

## Musician's view: next, ranked
1. **Light is only a power chord, low down.** Root + fifth an octave below everything else gets muddy under pads. Give it a chord-quality menu (open 5th, triad, add9, sus2) and voice it in the middle register. *Small change, big tonal win.*
2. **No solo/mute and no master volume.** Building a piece means constantly switching layers off to hear one. Add a solo button per card and a master fader. *Small.*
3. **Color layers converge on the same few notes.** With 5-note scales, several color layers often land on the same degree. Add a per-layer *transpose by degree* (+1…+4) so a second color layer can sit a third above. *Small.*
4. **Accents in patterns.** Steps are on/off; a third state (accent) would make drum patterns groove. *Small, needs a format bump (pattern values 0/1/2).*
5. **Swing.** A global swing amount for 16ths would make patterns feel far less mechanical. Tone supports `Transport.swing`. *Tiny.*
6. **One reverb for everything** (7 s). Great for ambient, wrong for drums. Offer room/hall per layer, or a second short reverb. *Medium.*
7. **Polyphony.** Struck synths have 12 voices with 1–4 s notes; heavy traffic on piano/harp will steal voices. Shorter default durations for vehicles, or a per-layer *note length*. *Small.*
8. **Chance is truly random**, so a shared mix never plays the same twice. That is the aleatoric point, but a *seed* option would let people share a specific performance. *Medium.*

## Developer's view: next, ranked
1. **Sources are if-chains in three places** (`update`, `hitsFor`/`tick`, `vehicle`/`wire`) plus four more in the UI. Move each source into a small module `{ defaults, read(inputs), hits(l), hold(l), inputLevel(l), card(l) }` in a registry. Adding "a shape you draw" or "frequency bands" (both on the ideas list) becomes one file. *Medium; do it before adding sources.*
2. **Every change re-renders every card**, recreating canvases and dropping focus. Patch the one card that changed. *Medium.*
3. **No automated tests.** The Metal bug shipped because nothing plays the instruments. Add a Playwright smoke test that offline-renders every instrument (see Developer guide) and round-trips a mix through a share link. Run it in CI before Vercel deploys. *Small.*
4. **`Tone.Transport` is the deprecated global**; move to `Tone.getTransport()` before Tone 16. *Tiny.*
5. **Layer objects mix saved config with nothing runtime** now (playheads moved to the mixer), but `voices` is still keyed by id and ids are regenerated on load. Fine today; keep it that way. *Note.*
6. **Docs drift.** The project brief said "nine signal views"; there are 4 signals × 4 uses. This wiki is now the source of truth; update it in the same PR as behaviour changes. *Process.*
