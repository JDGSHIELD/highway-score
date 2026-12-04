# Signals and monitors

Under the picture is a TV engineer's monitor rack: four live views of the video as a signal. Each has **+ Play this**, which adds a ready-made monitor layer. You can also add **A monitor** from + Add layer and choose any combination.

**One name everywhere.** Each signal is called by its monitor's name: on the rack, in a layer's **Reads** menu, as the layer's name, and in these pages. (In code and saved files the ids are still `scan`, `levels`, `vector` and `detail`, so old saves keep working.)

A monitor layer has two choices: **Reads** (which monitor) and **Used as** (what the signal does). That gives 4 × 4 = 16 combinations. Each signal is a list of values between 0 and 1: 64 for the oscilloscope, waveform monitor and spectrum waterfall, 12 for the vectorscope (one per 30° around the scope).

## Reads

| Monitor | In plain words | What the layer hears |
|---|---|---|
| **Oscilloscope** | One line of the picture as a video signal. Set the line with **Oscilloscope line height**; it is drawn on the picture as a dashed blue line with its trace. | Brightness along the bright part of the line (after the sync pulse and color burst) |
| **Waveform monitor** | How bright every part of the picture is; bright things rise to the top. | How much of the picture sits at each brightness. Night bunches low, snow bunches high. |
| **Vectorscope** | Which colors are in the picture: angle is hue, distance from the middle is saturation. | How much of each hue there is, weighted by how saturated it is |
| **Spectrum waterfall** | How much coarse shape and fine texture there is, scrolling down over time. Fog is coarse; rain, snow and busy traffic add fine detail. | The newest row, at the top |

## The layer card shows its monitor
A monitor layer's card draws **the same picture as the monitor under the video**, so what you see on the rack is what you see in the layer. Marks in the layer's color show what the layer takes from it:

- **Oscilloscope:** the sync pulse and color burst are dimmed (they make no sound) and the part that is heard is framed. A layer reading a different line height from the rack gets its own oscilloscope at its own line.
- **Waveform monitor:** a profile on the right edge, which is the monitor squashed sideways: how much of the picture sits at each brightness, dark at the bottom.
- **Vectorscope:** a spoke for each hue, as long as there is of it. As a chord, the notes are ringed on the hues that chose them and labelled.
- **Spectrum waterfall:** the newest row, at the top, is outlined as *now: heard*.

Next to the picture is what that becomes: **harmonics** (wave shape), the **chord's notes**, the **EQ on the mix** (on the waveform monitor stacked bass at the bottom to treble at the top, the same way up as brightness), or the **mix volume**. On the right is the sound coming out.

## Used as

| Used as | Needs an instrument | What happens |
|---|---|---|
| **Wave shape** | yes (synths) | The signal becomes the tone color of the sound, updated 4 times a second. The oscilloscope, waveform monitor and vectorscope are treated as one cycle of a waveform and their harmonics measured; **the spectrum waterfall is already a spectrum, so its newest row is used as the harmonics directly** (coarse picture detail = low harmonics, fine detail = high ones). A held instrument drones on the key's root; a struck one plays the signal's highest point as a note. Sampled instruments and drums can't change tone color, so with those only the note follows the signal. |
| **Chord** | yes | The signal's strongest peaks (up to 3; up to 4 on the vectorscope) become notes. On the vectorscope each hue is a scale degree, and a gray picture plays nothing. Held instruments hold the chord and change when it changes; struck ones play it on the beat or pattern. |
| **EQ (whole mix)** | no | The signal is split into 8 bands (60 Hz to 8 kHz). Each band lifts or cuts that frequency range **of the whole mix** by up to 15 dB, scaled by the layer's Amount. Bars on the card show the boost and cut. Several EQ layers average. |
| **Volume (whole mix)** | no | The signal's average height turns the **whole mix** up and down; for the waveform monitor it is the picture's average brightness. Amount sets how deep the effect is. |

## Best fit vs experimental
Every combination works, but the **Used as** menu lists each signal's best use first, marked ★, and the rest under *Experimental*:

| Signal | ★ Best fit | Why |
|---|---|---|
| Oscilloscope | Wave shape | A line of video *is* a waveform |
| Waveform monitor | EQ | Dark maps to bass, light to treble |
| Spectrum waterfall | Wave shape, EQ | It is a spectrum: it can be the harmonics of a sound, or shape the spectrum of the mix |
| Vectorscope | Chord | Each hue is a scale degree |

The **+ Play this** buttons add each monitor's best fit (the waterfall adds a wave shape on a pad).

## One oscilloscope line
The oscilloscope reads one row of the picture, left to right. The rack's oscilloscope always shows the line of the layer you last touched (or the first layer that reads one), and its **Line height** slider moves that layer's line too. With no layer reading it, it shows its own green line, which makes no sound.

EQ and Volume layers make no sound of their own, so they have no instrument or effects: they shape everything else.

### Picture-shaped waves on other layers
Any synth layer can pick **Wave shape → From the oscilloscope**. It then takes its tone color from an oscilloscope line (its own height slider) while still listening to its own source.

## Monitor vs what the layer hears
The monitors draw rich, often 2-D pictures; a layer needs a single list of numbers, so each one is flattened to one row. The card marks show that row on the monitor itself.

| Monitor | The layer hears | What gets left out |
|---|---|---|
| Oscilloscope | Brightness at 64 points along one row (3 rows averaged), at the layer's own height | Sync and burst; everything above and below the line; color |
| Waveform monitor | How many pixels sit at each of 64 brightness steps | *Where* things are left to right |
| Spectrum waterfall | Only the newest row: 64 frequencies, averaged over 12 picture rows | The history (the scroll) |
| Vectorscope | 12 hue slices, each summing the saturation of the pixels in it | How each pixel's saturation is spread; brightness |
