# Recording and streaming

## Record
**Record** (under the Play button) saves what Highway Score plays straight from the audio graph: no speakers, no microphone, no room noise.

- **Picture + sound**: the picture as you see it (overlays included; untick *Show what it sees* for a clean image) plus the mix. MP4 (H.264/AAC) where the browser can make it (desktop Chrome and Edge, Safari), otherwise WebM.
- **Sound only**: the mix as M4A (AAC) or WebM (Opus).

Pressing Record starts playback if it isn't running. Press again to stop; the file downloads as `highway-score-<date>-<time>`. Nothing is uploaded.

## Stream mode
**Stream mode** turns the page into a fixed layout for OBS, Loom or a TikTok/Twitch stream:

- left: the picture, transport and drawing tools;
- right: your layers. One layer is **pinned** and shown in full; the rest are one-line rows (power and remove still work). Click a row to pin it. A layer you add is pinned automatically.
- bottom right: an empty 16:9 spot for your camera overlay.

Everything else (header, monitors, palette, history, help) is hidden, so the regions never move and OBS crops stay put. Open with `?stream=1` in the address, leave with the button or **Esc**.

### OBS recipe (vertical, 1080×1920)
1. Window capture of the browser in stream mode. Add it twice: crop one to the picture, the other to the pinned layer card.
2. Webcam (or phone as webcam) with a circle mask, over the camera spot or anywhere you like.
3. Audio: capture only the browser (application audio capture) plus your mic on its own track.
