# Highway Score — project brief

Read this first. It is the full context for any new chat or Claude Code session on this project.

## What it is
A browser instrument that turns live Caltrans highway-camera video (or your own uploaded clip) into aleatoric music. It sits somewhere between Eno's *Music for Airports*, Cage and Aphex Twin. The page starts silent. You build a piece from **layers**. Each layer listens to something in the video (a color, a tripwire line, every vehicle, motion, light, a zone, a signal) and plays an instrument through effects.

- Owner: Joe (GitHub `JDGSHIELD`). He likes direct, terse answers with ranked recommendations and honest tradeoffs, and wants pushback when he is spitballing. He is often on a phone.
- Repo: https://github.com/JDGSHIELD/highway-score. `main` is production; the working branch is `layers-instrument`.
- Live site: https://highway-score.vercel.app. Vercel team `team_cONLx6KWaiGXU2pwJXWb8wnA`, project `prj_d6TdOAXqzbItO20DTTEsjDQ278cC`. Every push to `main` auto-deploys.
- Stack: Vite, Tone.js 15, hls.js. There is no backend and no database. Uploaded video plays locally and is never uploaded.

## Source map (`src/`)
- `main.js` — app wiring: camera and region pickers, the video/HLS player, the render loop, the docked video on scroll.
- `cameras.js` — Caltrans camera list (see "Cameras" below).
- `video.js` — HLS / still-image loading.
- `analysis.js`, `palette.js` — frame analysis and the ranked top-N color palette.
- `vehicles.js` — vehicle detection (bounding boxes) on the road zone.
- `zones.js` — sky/ridge/median/road zones that users can draw.
- `signals.js` — the nine "signal" views of the video: scan line, levels, detail, vector and so on. These map to the shape, EQ, volume and chord of the sound.
- `monitors.js` — the monitor rack: oscilloscope, waveform monitor, vectorscope, waterfall. Each has a "Play this" button.
- `instruments.js` — synths (with wave shapes: sine, triangle, saw, square and so on) and sampled instruments (`public/samples`, CC-BY 3.0, credits in `public/samples/CREDITS.md`).
- `mixer.js`, `layers-ui.js` — a full-width mixer with one live scope per layer, plus per-layer controls. Layers are saved in localStorage.
- `music.js` — "the original piece": the weather/zone score, used as one layer.
- `style.css` — includes the phone layout fixes (`min-width: 0`, `overflow-x: clip`; panel fields span the full width).

## Cameras
- Source: Caltrans CWWP2 `https://cwwp2.dot.ca.gov/data/d{N}/cctv/cctvStatusD{NN}.json` (CORS open). Each entry is `cctv.{inService, location{route, locationName, nearbyPlace, elevation, county}, imageData{streamingVideoURL (HLS on wzmedia.dot.ca.gov), static{currentImageURL, referenceImage{i}UpdatesAgoURL}}}`.
- Camera id = `currentImageURL.split('/').slice(-2,-1)[0]`. History stills are at `<still dir>/previous/<id>-<n>.jpg`.
- **Quality list:** `public/good-cameras.json`, in the format `{"<district>": ["<id>|<WxH>", ...]}`, md5 77b15110e27933217f11addad584befa. It holds 603 of the 2,199 cameras with video, kept at **≥640×360 and ≥300 kbps**. Counts by district: 3:130, 4:39, 5:63, 6:49, 7:22, 8:8, 10:61, 11:84, 12:147. Districts 1, 2 and 9 have no camera that passes.
- It was made by `scripts/survey-cameras.py`. That script probes each HLS stream's newest segment with ffmpeg on 96 threads. The Claude cloud workspace **cannot reach caltrans** (blocked), so the survey was run in a Vercel Sandbox. Sandboxes run for at most 45 min, and tool output is capped at about 2,000 chars, so read results in chunks.

## In progress: statewide camera dropdown
Joe asked: "Add the rest of the highways from CA to the drop down. Only ones that have video of decent quality."

Done (on `layers-instrument`, not on `main` yet):
- `public/good-cameras.json` (above).
- A `#region` select in `index.html`.
- `REGIONS` and `ROUTE_NAMES` in `cameras.js`.
- `fillCameraList(district)` in `main.js`, which groups by route.
- Phone CSS for the new field.

Still to do:
1. Rewrite `cameras.js`.
   - `loadRegions()` reads `/good-cameras.json` and returns the districts with their counts.
   - `loadRegion(d)` fetches that district's live CWWP2 JSON at runtime and keeps only the approved ids that are inService and have a stream.
   - Build the camera objects (id, route, place, elevation, stream, still, history, quality).
   - The current draft wrongly expects a compact `/cameras.json` that does not exist.
2. `main.js`: load regions first, then fetch a district lazily when the region changes. The default is district 3 → `/Castle Peak/`, or the camera in the URL hash.
3. Update the header subtitle, which still says Sierra/Donner only, and the README.
4. `survey-cameras.py` `pick()` should also emit `good-cameras.json`.
5. Build, test in headless Chrome with Caltrans mocked, commit, push the branch, fast-forward `main`, and check the Vercel production deploy.

## Domain (not bought)
The recommendation is **trafficjam.studio**: $4.99 the first year, $45/yr to renew. trafficjam.cam ($29.99/yr) is an optional add-on. Buy only after Joe gives an explicit yes at that price.

## Gotchas learned
- Tone EQ: ramp gains with `linearRampTo`, because ramping dB values crashed.
- Vectorscope hue: subtract 103° so red sits at its standard angle, with no flip.
- Long Vercel sandbox commands with wait=true can return a Bad Gateway. Run them in the background, write progress to a file and poll it. Don't `pkill -f` a pattern that matches your own shell.

## Ideas Joe has floated (not built)
- Drawing overlays as instruments (tripwires are done; more shapes later).
- Splitting the frequency spectrum into bands that act as instruments, distortion, pedals, echo and reverb.
- Making it a public "live thing people can play with" on its own domain.

## Conventions
End commit messages with:
```
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
```
