# Highway Score

The Sierra passes, read as aleatoric music.

Live Caltrans video is analyzed in the browser: the Sierra passes (Donner Pass, Echo Summit and Lake Tahoe; District 3, every streaming camera above 3,000 ft), Los Angeles (District 7, the 405 among them) and the Bay Area (District 4). The rules are fixed and the road decides what plays: weather and light set the harmony, and every passing vehicle plays a note. Visitors can paint on the video, and the music hears the paint as part of the road.

## Layers (the instrument)

The page starts silent. Every sound is a **layer** with three parts: what it listens to, what it sounds like, and its effects. Layers are switched on and off with one tap, so a piece is built up and stripped back by hand.

| Listens to | Behaviour |
|---|---|
| A color | Pick it from the picture (Pick color tool) or the live palette strip. Held instruments swell as the color fills the frame; struck ones play on the beat, louder with more of it. Hue picks the note. |
| A tripwire | A line drawn across the road. Every vehicle crossing it plucks the line's note; several lines make a harp the traffic plays. |
| Every vehicle | One note per vehicle (color picks the note, size the octave). |
| Motion | Beats when the picture moves, a hard hit on a sudden change. |
| Light | A held chord whose brightness follows the picture. |
| A zone | Sky, ridge, median or road, played in turn on the pulse. |
| A signal | The picture as a video signal (scan line, levels, detail, color wheel) used as a wave shape, a chord, an EQ on the whole mix or the mix volume. |
| The original piece | The weather/zone score below, as a single layer. |

Instruments: sampled piano, harp, guitar, xylophone, cello and flute (in `public/samples`, CC-BY 3.0, see `public/samples/CREDITS.md`), synths (keys, bass, lead, 8-bit, glass, bell, electric piano, pluck), drums (kick, snare, clap, closed and open hi-hat, tom, rim, metal, or a kit chosen by strength), and held pad, strings, drone, organ and wind. Effects per layer: echo (in time with the tempo), reverb, drive and muffle. Key, scale and tempo are global.

Struck layers play on the beat or on a **step pattern** of 3–16 sixteenths that the picture gates; odd lengths make polyrhythms. Vehicles and tripwires can lock to the beat.

**Save & share** keeps named mixes and per-layer sounds in the browser, and shares a mix as a link or a `.json` file.

📖 **Full guide: [docs/wiki](docs/wiki/Home.md)** (getting started, every layer type, signals, drums and patterns, sharing, developer guide, and a review of the layer system).

**Your own video** plays from a file on the device and is never uploaded.

## The original piece

### How the image becomes music

### Zones and the pulse

The picture is divided into four zones, each with its own instrument:

| Zone | Instrument | Notes |
|---|---|---|
| Sky | Chord pad and high glass | The sky's color sets the root of the harmony |
| Ridge | Low soft voice | |
| Median | Plucked string | Starts empty: draw it where the median runs |
| Road | Bells | Also the only place vehicles are detected |

A steady pulse swings back and forth through the zones (sky, ridge, median, road, median, ridge…). When it reaches a zone, that zone plays a note from its own colors: hue picks the scale degree, and gray areas play from their lightness. Zone notes follow the chord progression (a fixed I–IV–vi–V cycle above the sky's root). The pulse quickens with traffic speed.

Painting is heard immediately, in the instrument of the zone under the brush, and painting the sky changes the chord. In **Zones** mode, visitors repaint the zones to fit each camera, and the zones are saved in their browser per camera.

### Vehicles

Every vehicle on the Road zone plays one note the moment it's recognized. Color picks the scale degree, size the register (trucks drop to a bass voice), speed how short and bright the note is, and x position the pan. Vehicles are found with background subtraction on a 160x90 grid and followed frame to frame; a blob only counts once it has travelled in a fairly straight line.

### Weather (slow)

| Read from the video | Plays |
|---|---|
| Camera elevation | Tonic: the higher the pass, the higher the key |
| Brightness | Low-pass filter opening |
| Warmth, saturation | Mode, from aeolian to lydian. Gray scenes play open fifths, warm scenes add sevenths. |
| Clarity (contrast) | Haze and fog bring more reverb and wind |
| Snow / white ground | Glassier bells, wind |
| Forest green | Weight of the drone's fifth |
| Vehicles per minute | Pad level |
| Average speed | Pulse tempo and how fast the harmony changes |

Weather features are smoothed over 10 to 25 seconds so they drift like weather, while zones are read every 150 ms so paint is answered right away. The strip below the video holds each camera's last 12 photos (about three hours), which can be held or drifted through.

## Develop

```sh
npm install
npm run dev
```

There's no server: the Caltrans camera list, photos and HLS video streams all allow cross-origin reads, so everything runs in the browser (video through hls.js, or natively in Safari).

## Roadmap

- Mapping panel: rewire any feature to any sound parameter, and save patches as "scores"
- Archive of unusual conditions (snow, chain control, fog) captured on a schedule
- More palettes: Found (sampled fragments) and Noise
- Photo-only cameras (Shasta, Siskiyou Summit) as a slower, weather-only mode

Video and images courtesy of Caltrans CWWP2.



## License

Code: MIT (see `LICENSE`). Instrument samples in `public/samples/`: CC-BY 3.0 (see `public/samples/CREDITS.md`).
