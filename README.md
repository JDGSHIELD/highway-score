# Siskiyou Score

The Sierra passes, read as aleatoric music.

Live Caltrans video from Donner Pass, Echo Summit and Lake Tahoe (District 3, every streaming camera above 3,000 ft) is analyzed in the browser. The rules are fixed and the road decides what plays: weather and light set the harmony, and every passing vehicle plays a note. Visitors can paint on the video, and the music hears the paint as part of the road.

## How the image becomes music

| Layer | Read from the video | Plays |
|---|---|---|
| Ground (slow) | Camera elevation | Tonic: the higher the pass, the higher the key. Switching cameras glides to the new key. |
| | Brightness, sky | Low-pass filter opening |
| | Warmth, saturation | Mode, from aeolian through dorian, mixolydian and ionian to lydian. Gray scenes play open fifths, warm scenes add sevenths. |
| | Clarity (contrast) | Haze and fog bring more reverb and wind |
| | Snow / white ground | Glassier bells, high grace notes, wind |
| | Forest green | Weight of the drone's fifth |
| Field (medium) | Vehicles per minute | Pad level |
| | Average speed | How fast the harmony changes |
| Figures (fast) | Each vehicle, once it's been followed for a few frames | Color picks the scale degree, size the register (trucks drop to a bass voice), speed how short and bright the note is, x position the pan |
| | The pixel under the wandering reader | An occasional note, so an empty road still plays |

Vehicles are found with background subtraction on a 160x90 grid and followed frame to frame. A blob only counts once it has travelled in a fairly straight line, which filters out swaying trees and signs. Slow features are smoothed over 3 to 25 seconds so the music moves like weather. The strip below the video holds each camera's last 12 photos (about three hours), which can be held or drifted through.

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
