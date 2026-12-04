# Highway Score wiki

Highway Score turns live Caltrans highway video (or a clip of your own) into aleatoric music. The page starts silent. You build a piece from **layers**: each layer listens to one thing in the picture and plays one instrument through its own effects.

Live site: https://highway-score.vercel.app

## Playing it
1. [Getting started](Getting-started.md): your first sound in under a minute.
2. [Layers](Layers.md): every kind of layer, what it reads and how it turns that into notes.
3. [Signals and monitors](Signals-and-monitors.md): the oscilloscope, waveform monitor, vectorscope and spectrum waterfall, and what "Used as" means.
4. [Instruments, drums and effects](Instruments-drums-and-effects.md).
5. [Rhythm and step patterns](Rhythm-and-patterns.md): beat counts, polyrhythms, locking traffic to the beat.
6. [Saving and sharing](Saving-and-sharing.md): sounds, mixes, links and files.
7. [Recording and streaming](Recording-and-streaming.md): record the mix straight to a file, and a fixed layout for OBS and live streams.

## Building it
- [Developer guide](Developer-guide.md): architecture, the layer and mix formats, how to add a source or an instrument.
- [Layers review](Layers-review.md): a developer's and a musician's review of how layers work, with ranked recommendations.

## Quick reference

| Global control | What it does |
|---|---|
| Play / Stop | Starts the clock and fades the mix in. Nothing sounds until you press it (browsers require a tap before audio). |
| Key | The root note every layer is tuned to. |
| Scale | Which notes are allowed. Pentatonic scales never clash; Whole tone is dreamy; Lydian is bright. |
| Tempo | Beats per minute for everything on the beat: zone pulse, beat layers, step patterns, echo time. Vehicles and tripwires ignore it unless locked. |
