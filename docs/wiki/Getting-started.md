# Getting started

**First visit:** a five-step tour points at the camera, the camera picker, Play, the signal monitors and the layers. Its Play step loads the starter mix if you have no layers, so you hear something straight away. **Skip tour** ends it. It shows once per browser (`localStorage` key `highway-score/tour`); **How it works → Take the tour** replays it, and `?notour` in the URL suppresses it.

1. **Pick a camera** (top of the side panel on a computer, top of the page on a phone), or tap **Use your own video**. Your video plays on your device and is never uploaded.
2. Press **Play**. It is silent: there are no layers yet.
3. Under the picture, choose **Pick color** and touch something in the picture, such as the road or the sky. A color layer appears and starts playing. Or tap one of the swatches in **Colors in the picture now**.
4. Tap **+ Add layer** and add **Every vehicle**. Each car or truck now plays a note.
5. Add **Motion**, set its instrument to **Kick (bass drum)**. A step pattern appears; tap steps to change the beat.
6. Turn layers on and off with their switches to build the piece up and strip it back.
7. **Save & share** keeps the mix and makes a link you can send.

No layers? The empty mixer has **Or load a starter mix** (vehicles on piano, a kick and hi-hat on motion, and light as a held drone). **Save & share → Examples** has three more complete mixes.

## Reading a layer card

```
[switch] [swatch] Name                       ✕
         what it listens to
┌───────────── scope ─────────────┬─ out ─┐
│ shaded = what it hears (6 s)    │ live  │
│ line   = what it plays          │ wave  │
│ ticks + names = notes played    │       │
└─────────────────────────────────┴───────┘
[instrument ▾]  [volume ───────]
[Rhythm ▾] [Steps / Play every ▾]
[step pattern grid]
(Echo) (Reverb) (Drive) (Muffle)
▸ More: effect amounts, chance, octave, note, lock to beat, save/load sound
```

**Signal layers draw their scope differently on purpose.** Their scope shows the signal's shape right now, so left to right is *along the signal* (left to right of the picture, dark to light, coarse to fine, or around the color wheel), not time. The axis is labelled at the bottom. Every other layer scrolls over time.

The card border lights in the layer's color while it is sounding, and the swatch flashes on every note.
