# Signals and monitors

Under the picture is a TV engineer's monitor rack: four live views of the video as a signal. Each has **+ Play this**, which adds a ready-made signal layer. You can also add **A signal** from + Add layer and choose any combination.

A signal layer has two choices: **Reads** (which signal) and **Used as** (what the signal does). That gives 4 × 4 = 16 combinations. Each signal is 64 values between 0 and 1.

## Reads

| Signal | Monitor | Left → right on the layer's scope | In plain words |
|---|---|---|---|
| **Scan line** | Oscilloscope | left → right of the picture | Brightness along one horizontal line. Set the line with **Scan line height**; it is drawn on the picture as a dashed blue line with its trace. |
| **Levels** | Waveform monitor | dark → light | How much of the picture sits at each brightness (a histogram). Night bunches left, snow bunches right. |
| **Detail** | Spectrum waterfall | coarse → fine | How much big-shape vs fine-texture detail there is. Fog is coarse; rain, snow and busy traffic add fine detail. |
| **Color wheel** | Vectorscope | red, yellow, green, cyan, blue, magenta | How much of each hue there is, weighted by how saturated it is. |

The monitors themselves draw richer pictures than the layer scope (the oscilloscope shows sync and color burst; the waveform monitor shows every column), but the layer reads the 64-value summary above. The oscilloscope's **Line** slider only moves the monitor's line; a scan-line layer has its own **Scan line height**.

## Used as

| Used as | Needs an instrument | What happens |
|---|---|---|
| **Wave shape** | yes (synths) | The signal's shape becomes the tone color of the sound: its harmonics are measured and used as the oscillator's harmonics, updated 4 times a second. A held instrument drones on the key's root; a struck one plays the signal's highest point as a note. Sampled instruments and drums can't change tone color, so with those only the note follows the signal. |
| **Chord** | yes | The signal's strongest peaks (up to 3; up to 4 on the color wheel) become notes. On the color wheel each hue is a scale degree, and a gray picture plays nothing. Held instruments hold the chord and change when it changes; struck ones play it on the beat or pattern. |
| **EQ (whole mix)** | no | The signal is split into 8 bands (60 Hz to 8 kHz). Each band lifts or cuts that frequency range **of the whole mix** by up to 15 dB, scaled by the layer's Amount. Bars on the scope show the boost and cut. Several EQ layers average. |
| **Volume (whole mix)** | no | The signal's average height turns the **whole mix** up and down. Amount sets how deep the effect is. |

EQ and Volume layers make no sound of their own, so they have no instrument or effects: they shape everything else.

### Picture-shaped waves on other layers
Any synth layer can pick **Wave shape → From the picture**. It then takes its tone color from a scan line (its own height slider) while still listening to its own source.
