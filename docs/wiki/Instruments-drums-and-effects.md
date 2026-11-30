# Instruments, drums and effects

## Instruments

| Group | Instruments | Kind |
|---|---|---|
| Real instruments | Piano, Harp, Guitar, Xylophone, Cello, Flute | struck, sampled (CC-BY 3.0, see `public/samples/CREDITS.md`) |
| Synths | Synth keys, Synth bass, Lead, 8-bit, Glass, Bell, Electric piano, Pluck | struck |
| Drums | Drum kit (by strength), Kick, Snare, Clap, Closed hi-hat, Open hi-hat, Tom, Rim click, Metal hits | struck |
| Held sounds | Pad, Strings, Drone, Organ, Wind | held |

Synths with a **Wave shape** menu (keys, bass, lead, 8-bit, glass, pad, strings, drone, organ) can switch between sine, triangle, sawtooth, square, pulse, thick (detuned) versions, organ, and **From the picture**.

## Drums
Each drum is its own instrument so you can build a kit from layers, each with its own pattern and source:

| Drum | Pitch | Notes |
|---|---|---|
| Kick | fixed, low | Pitch-dropping membrane |
| Snare | fixed | Noise plus a short body |
| Clap | fixed | Three fast noise bursts |
| Closed hi-hat | fixed | Short, bright |
| Open hi-hat | fixed | Long, bright |
| Tom | follows the layer's note | So a tom on a color or motion layer plays melodic fills |
| Rim click | fixed | Short and dry |
| Metal hits | follows the layer's note | Bell-like metallic hit |
| Drum kit (by strength) | — | One layer, three voices: hard hits are kicks, medium snares, light hats. Good with Motion on the beat. |

Choosing a single drum on a color, motion, light or signal layer switches it to a **step pattern** with a sensible starting beat (four-on-the-floor kick, backbeat snare, eighth-note hats…). See [Rhythm and step patterns](Rhythm-and-patterns.md).

## Effects (per layer)

| Effect | Amount controls |
|---|---|
| Echo | Mix and repeats. Delay time is a dotted eighth at the current tempo. |
| Reverb | How much goes to the shared hall (7-second decay). On by default. |
| Drive | Distortion. |
| Muffle | Low-pass filter: higher amount = darker. Overrides Light's automatic filter. |

The whole mix then goes through the 8-band EQ (driven by EQ signal layers), the mix volume (driven by Volume signal layers) and a limiter.
