# Siskiyou Score

Interstate 5 through the Siskiyou mountains, read as aleatoric music.

Live Caltrans cameras between the Oregon line and Red Bluff are analyzed in the browser. The rules are fixed and the road decides what plays: light, weather, color and motion in each photo choose the key, the harmony and the notes. Visitors can paint on the image, and the music hears the paint as part of the road.

## How the image becomes music

| Layer | Read from the image | Plays |
|---|---|---|
| Ground (slow) | Camera elevation | Tonic. Higher up the pass means a higher key, and switching cameras glides to the new key. |
| | Brightness, sky | Low-pass filter opening, pad level |
| | Warmth, saturation | Mode, from aeolian through dorian, mixolydian and ionian to lydian. Gray scenes play open fifths, warm scenes add sevenths. |
| | Clarity (contrast) | Haze and fog bring more reverb and wind |
| | Snow / white ground | Glassier bells, high grace notes, wind |
| | Forest green | Weight of the drone's fifth |
| Field (medium) | Motion between frames, color, light | Density of notes |
| Figures (fast) | The pixel under the wandering reader | Hue picks the scale degree, lightness the octave, x position the stereo pan |

Features are smoothed over 3 to 25 seconds so the music moves like weather. Caltrans posts a new photo every 5 to 15 minutes, and each new photo cross-fades in like a page turn. The 12 previous photos for each camera can be held or drifted through.

## Develop

```sh
npm install
npm run dev
```

There's no server: the Caltrans camera list and images allow cross-origin reads, so everything runs in the browser.

## Roadmap

- Vehicle detection (count, size and color of cars and trucks between frames)
- Mapping panel: rewire any feature to any sound parameter, and save patches as "scores"
- Archive of unusual conditions (snow, chain control, fog) captured on a schedule
- More palettes: Found (sampled fragments) and Noise
- Oregon cameras over Siskiyou Summit (ODOT TripCheck)

Images courtesy of Caltrans CWWP2.
