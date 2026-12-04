# Recording and streaming

## Record
**Record** sits under the Play button. The mix is always recorded straight from the audio graph, so it doesn't go through your speakers and room noise stays out. Pick what the picture should be:

| Mode | What you get |
|---|---|
| **Vertical for TikTok** (default on desktop) | A 1080×1920 video. The picture sits at the top, the four monitors below it, then the pinned layer card, with your face in a circle at the bottom left. It turns on stream mode for you. |
| **Whole page as you see it** | The tab in landscape, including the layers, monitors and the face bubble. |
| **Picture only** | Just the picture canvas. Untick *Show what it sees* for a clean image. |
| **Sound only** | The mix, as M4A (AAC) or WebM (Opus). |

- **Camera** shows your webcam as a round bubble you can drag around the page. The vertical mode draws your face from the camera directly.
- A green **level bar** next to Mic shows the mic is hearing you; it turns red when too loud. If you have more than one camera or mic (say a USB or wireless mic), a menu appears next to each button to pick it.
- If the camera or mic won't start, a red line under the buttons says why and which setting to change: the site permission (the icon left of the address), the computer's privacy settings (Mac: System Settings › Privacy & Security; Windows: Settings › Privacy & security), or another app holding the device.
- **Clean voice** (on by default) runs your mic through a cleanup chain before it's recorded: a rumble cut at 85 Hz, RNNoise (a small neural noise remover, running locally), a -3 dB cut at 320 Hz for boxiness, a +3.5 dB presence lift at 4 kHz so words cut through the music, a compressor to even out loud and quiet, and a limiter. The browser's own noise suppression and auto-gain are switched off while it's on. The level bar shows the cleaned signal.
- **Mic** adds your voice to the recording. Your voice goes only into the file, never back out of the speakers. Wear headphones, or the mic also picks up the music from the speakers.
- The first two modes ask you to share **this tab**: pick the Highway Score tab and press Share. Press Record again, or *Stop sharing* in the browser bar, to finish. The file downloads as `highway-score-<date>-<time>`, and nothing is uploaded.
- The tab modes need a desktop browser. Chrome or Edge works best, and the Highway Score tab must stay in front while recording. On a phone, use the phone's own screen recorder.
- Files are MP4 (H.264/AAC) where the browser can make them, otherwise WebM.

## Stream mode
**Stream mode** turns the page into a fixed layout for OBS, Loom or a TikTok/Twitch stream:

- **Left:** the picture, the transport, the drawing tools and the four monitors.
- **Right:** your layers. One layer is **pinned** and shown in full. The rest are one-line rows, where power and remove still work. Click a row to pin it. A layer you add is pinned automatically.
- **Bottom right:** an empty 16:9 spot where the camera bubble or an OBS overlay can go.

Everything else is hidden, so the regions never move and OBS crops stay put. Add `?stream=1` to the address to open the page in stream mode, and leave it with the button or **Esc**.

### OBS recipe (vertical, 1080×1920)
1. Add a window capture of the browser in stream mode, twice. Crop one copy to the picture and the other to the pinned layer card.
2. Add your webcam (or your phone as a webcam) with a circle mask.
3. For audio, capture only the browser (application audio capture), and put your mic on its own track.
