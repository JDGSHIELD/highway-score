# Signals and monitors

Under the picture is a TV engineer's monitor rack: four live views of the video as a signal. Each has **+ Play this**, which adds a ready-made signal layer. You can also add **A signal** from + Add layer and choose any combination.

A signal layer has two choices: **Reads** (which signal) and **Used as** (what the signal does). That gives 4 × 4 = 16 combinations. Each signal is a list of values between 0 and 1: 64 for scan line, levels and detail, 12 for the color wheel (one per 30° of hue).

## Reads

| Signal | Monitor | Left → right on the layer's scope | In plain words |
|---|---|---|---|
| **Scan line** | Oscilloscope | left → right of the picture | Brightness along one horizontal line. Set the line with **Scan line height**; it is drawn on the picture as a dashed blue line with its trace. |
| **Levels** | Waveform monitor | dark → light | How much of the picture sits at each brightness (a histogram). Night bunches left, snow bunches right. |
| **Detail** | Spectrum waterfall | coarse → fine | How much big-shape vs fine-texture detail there is. Fog is coarse; rain, snow and busy traffic add fine detail. |
| **Color wheel** | Vectorscope | red, yellow, green, cyan, blue, magenta | How much of each hue there is, weighted by how saturated it is. |

The monitors themselves draw richer pictures than the layer scope (the oscilloscope shows sync and color burst; the waveform monitor shows every column), but the layer reads only the one-dimensional summary above: see "Monitor vs what the layer hears" below. The oscilloscope's **Line** slider and a layer's **Scan line height** are the same line (see *One scan line*).

## Used as

| Used as | Needs an instrument | What happens |
|---|---|---|
| **Wave shape** | yes (synths) | The signal becomes the tone color of the sound, updated 4 times a second. Scan line, Levels and Color wheel are treated as one cycle of a waveform and their harmonics measured; **Detail is already a spectrum, so its values are used as the harmonics directly** (coarse picture detail = low harmonics, fine detail = high ones). A held instrument drones on the key's root; a struck one plays the signal's highest point as a note. Sampled instruments and drums can't change tone color, so with those only the note follows the signal. |
| **Chord** | yes | The signal's strongest peaks (up to 3; up to 4 on the color wheel) become notes. On the color wheel each hue is a scale degree, and a gray picture plays nothing. Held instruments hold the chord and change when it changes; struck ones play it on the beat or pattern. |
| **EQ (whole mix)** | no | The signal is split into 8 bands (60 Hz to 8 kHz). Each band lifts or cuts that frequency range **of the whole mix** by up to 15 dB, scaled by the layer's Amount. Bars on the scope show the boost and cut. Several EQ layers average. |
| **Volume (whole mix)** | no | The signal's average height turns the **whole mix** up and down; for Levels it is the picture's average brightness. Amount sets how deep the effect is. |

## Best fit vs experimental
Every combination works, but the **Used as** menu lists each signal's best use first, marked ★, and the rest under *Experimental*:

| Signal | ★ Best fit | Why |
|---|---|---|
| Scan line | Wave shape | A row of video *is* a waveform |
| Levels | EQ | Dark maps to bass, light to treble |
| Detail | Wave shape, EQ | It is a spectrum: it can be the harmonics of a sound, or shape the spectrum of the mix |
| Color wheel | Chord | Each hue is a scale degree |

The **+ Play this** buttons add each monitor's best fit (the waterfall now adds Detail → Wave shape on a pad).

## One scan line
A scan line is one row of the picture read left to right. The oscilloscope always shows the scan line of the layer you last touched (or the first layer that reads one), and its **Line** slider moves that layer's line too. With no scan-line layer it shows its own green line, which makes no sound.

EQ and Volume layers make no sound of their own, so they have no instrument or effects: they shape everything else.

### Picture-shaped waves on other layers
Any synth layer can pick **Wave shape → From the picture**. It then takes its tone color from a scan line (its own height slider) while still listening to its own source.

## Monitor vs what the layer hears
Only one of the four signals is a scan line. The monitors draw rich, often 2-D pictures; a layer needs a single list of numbers, so each signal flattens its monitor down to one row.

| Signal | The monitor draws | The layer hears | What gets thrown away |
|---|---|---|---|
| Scan line | One picture row as an analog TV line: sync pulse, color burst, brightness with chroma fuzz (a 2-D line chart) | Brightness at 64 points along one row (3 rows averaged), at the layer's own height | Everything above and below the line; color |
| Levels | Every column's brightnesses stacked up, so bright things rise to the top (the dot-matrix look) | A histogram: how many pixels sit at each of 64 brightness steps | *Where* things are left to right |
| Detail | A waterfall: a new detail spectrum row each reading, scrolling down over time | Only the newest row: 64 frequencies, averaged over 12 picture rows | The history (the scroll) |
| Color wheel | Every pixel as a dot: angle = hue, distance from center = saturation (a radar chart) | 12 hue slices, each summing the saturation of the pixels in it | How each pixel's saturation is spread; brightness |
