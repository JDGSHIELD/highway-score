# Layers

Every sound is a layer with three parts: **what it listens to** (the source), **what it sounds like** (the instrument) and **its effects**. A layer is either **struck** (one note at a time: piano, bell, drums…) or **held** (sustained notes that swell and fade: pad, strings, drone, organ, wind). The same source behaves differently depending on which kind of instrument you give it.

The picture is analyzed on a 320×180 grid. Colors, motion, zones and signals are read every 150 ms; vehicles are tracked every 100 ms (live video only); overall brightness every 400 ms.

## How pitch is chosen
All pitches come from the global **Key** and **Scale**. A layer never chooses a raw pitch; it chooses a *scale degree* (1st, 2nd, 3rd note of the scale…), so nothing can be out of key.

- **From a color:** hue picks the degree (the color wheel is split evenly across the scale's notes). Gray colors (saturation under 20%) use lightness instead. Very light colors (over 65%) go up an octave.
- **Octave** (in More) moves the layer up or down by up to two octaves. Some instruments are also shifted by design: bass, cello and drone sit an octave down; xylophone, flute, glass and 8-bit an octave up.

## The sources

### A color
**Reads:** how much of the picture is within *How close a match* of the chosen color (its share of the frame), and where it is.
- **Held instrument:** holds the color's note; volume follows how much of the color is in the frame. Silent below 2%.
- **Struck instrument:** plays on the beat (or its step pattern) while the color covers at least 3%. More color = louder.
- Pans to where the color sits left to right.
- **Add it:** Pick color then touch the picture, or tap a swatch. Tapping a color that already has a layer switches that layer on or off.
- **More → How close a match** (4–40%): low = only that exact color; high = a broad family of colors.

### Every vehicle
**Reads:** each vehicle the tracker recognizes on the **Road zone** (it must travel in a fairly straight line before it counts).
- One note per vehicle, the moment it is recognized.
- Vehicle color picks the note; size picks the octave (trucks one down, small cars one up); speed sets how hard it is hit; position sets pan.
- **More → Lock to the beat:** waits for the next 16th note instead of playing at once, so traffic falls into the groove.
- Works only on live video or your own video, not on stills.

### Every vehicle: what you see
With **Show what it sees** on, each vehicle gets a box, a **car** or **truck** label and a trail of where it has been, in its own color when it has one. A truck is one clearly bigger than the usual vehicle at the same distance up the road (the app learns what usual is for each camera). It is a size guess, not recognition: a semi seen head-on can read as a car. Vehicles are looked for across the whole picture except the caption, with smaller ones accepted farther up the road; once you paint **Zones** for a camera, only its Road zone is searched.

### A tripwire
**Reads:** vehicles crossing a line you drew.
- Choose **Tripwire** under the picture and drag a line across the lanes. Each new line gets the next note of a harp-like sequence; change it in **More → Note**.
- Crossing speed sets how hard it is plucked. **Lock to the beat** works here too.
- Lines are stored in picture coordinates, so a shared mix puts them in the same place on any camera. **Remove all tripwires** deletes them all.

### Motion
**Reads:** how things *move* inside a box you draw: for small blocks of the picture, which way each one shifted since the last video frame and how far (motion vectors, like a video encoder uses). It reads every new video frame, up to 30 a second. Purple arrows on the picture show the blocks it sees moving (with **Show what it sees** on).
- **Adding one:** choose **Motion**, then drag a box around what moves: a drum, one lane, the wipers. Tap instead of dragging for the whole picture. **Redraw box** on the card moves it.
- **Plays → When it hits** (new layers): a note the moment something in the box **strikes**: moves fast and then suddenly stops or reverses (a drumstick on a drum, a foot landing), or **arrives**: a clear share of the box suddenly changes compared with its usual shimmer (a car entering a lane box; each car in a stream gets its own hit, measured from the dip between them). Arrivals use how much of the box changes, so plain white trailers count even though they show few arrows. A slow turnaround, like a stick at the top of its swing, is not a hit. Harder hits play louder; with the drum kit that means kick, then snare, then hat. The direction it was moving picks the note (straight down is the root). **Sensitivity** lowers the bar for a hit (turn it up for small, far-off cars in a big box); **More → Lock to the beat** moves each hit to the next 16th.
- **Plays → On the beat** (older mixes, and the drum-machine examples): plays on the beat or step pattern while things in the box are moving; more movement = louder. Held instruments hold the root, with volume following movement. A sudden big change in the whole picture (a cut, a flash) also fires an immediate hard hit.
- Live Caltrans video is often 10–15 frames a second and stutters, so hits are clearest on your own video (**Use your own video**). Repeated frames are recognized as repeats, not as everything stopping.

### Light
**Reads:** overall brightness.
- **Held:** holds the root and fifth an octave below the other layers (an open "power chord"), and opens a low-pass filter as the picture brightens (250 Hz in the dark up to 8 kHz in full light). If you switch **Muffle** on, Muffle takes over the filter.
- **Struck:** plays once every 4 beats (or on its pattern), pitch and loudness rising with brightness.

### A zone
**Reads:** the color of one of the four painted zones (Sky, Ridge, Median, Road). Repaint zones with the **Zones** tool; they are saved per camera in your browser.
- **Struck:** a steady pulse walks through your zone layers in order and back (1 2 3 4 3 2 …), one per beat; each plays a note from its zone's color.
- **Held:** holds its zone's color note continuously.

### A signal
**Reads:** the picture as a video signal. See [Signals and monitors](Signals-and-monitors.md).

### The original piece
The original generative Sierra score (weather, chords, zones, vehicles) as one layer with its own instruments. Only one is allowed. Its volume, switch and effects work like any other layer.

## Controls every layer has
| Control | Where | What it does |
|---|---|---|
| Switch | top left | On/off without losing settings |
| Instrument | card | See [Instruments](Instruments-drums-and-effects.md) |
| Volume | card | 0–100% (for EQ/volume signal layers: how strong the effect is) |
| Rhythm | card, struck instruments on color/motion/light/signal | *On the beat* or *Step pattern*. See [Rhythm](Rhythm-and-patterns.md) |
| Effects | chips | Echo, Reverb, Drive, Muffle; amounts in More |
| Chance it plays | More | Each note only plays this often. 50% thins a busy layer randomly |
| Octave | More | −2 to +2 |
| Save this sound / Load a sound | More | See [Saving and sharing](Saving-and-sharing.md) |

**Paint counts.** Anything you paint on the picture is part of what every layer hears.
