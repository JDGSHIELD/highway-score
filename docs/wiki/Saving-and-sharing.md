# Saving and sharing

## What is saved automatically
Your current layers, key, scale and tempo are kept in this browser and come back when you return. Painted zones are kept per camera. Nothing leaves your device unless you share it.

## Sounds (one layer)
**More → Save this sound** stores the layer's instrument, wave shape, volume, chance, octave, rhythm and pattern, lock and effects, but *not* what it listens to. Use **Load a sound…** on any other layer to give it that sound: e.g. save a tuned kick pattern once and drop it onto a color layer. Saved sounds are listed (and can be deleted) under **Save & share**.

## Mixes (everything)
**Save & share** above the layers:
- **Save**: stores the current mix under the name you type. Saving with the same name replaces it.
- **Share link**: makes a link containing the whole mix (compressed into the address, typically under 1 KB). On a phone it opens the share sheet; on a computer it copies the link.
- **Download file** / **Open a file**: the same mix as a `.highway-score.json` file, for email or keeping elsewhere.
- **Saved in this browser** and **Examples**: Load, Share, or ✕ to delete (asks first).

A mix contains every layer (source and sound), key, scale, tempo and the camera. It does **not** contain painted zones, paint, or your own video.

## Opening a shared link
If you have no layers, the shared mix loads straight away. If you do, a banner asks before replacing them, so save yours first if you want to keep them. If the mix's camera isn't available, it plays on the current one. The `?mix=` part is removed from the address after it is read.

Shared links and files are treated as untrusted: every field is checked and rebuilt, unknown instruments fall back to defaults, numbers are clamped and names are shown as plain text.

## The mix file format
```json
{
  "format": "highway-score/mix",
  "version": 1,
  "name": "Highway drum machine",
  "globals": { "root": 9, "scale": "Minor pentatonic", "bpm": 96 },
  "camera": null,
  "layers": [
    {
      "name": "Kick", "on": true,
      "source": { "type": "motion" },
      "inst": "kick", "vol": 0.8, "chance": 1, "octave": 0, "every": 1,
      "rhythm": "pattern", "steps": 16,
      "pattern": [1,0,0,0, 1,0,0,0, 1,0,0,1, 1,0,0,0],
      "lock": false,
      "fx": { "echo": {"on": false, "amt": 0.35}, "reverb": {"on": false, "amt": 0.35},
              "drive": {"on": false, "amt": 0.3}, "filter": {"on": false, "amt": 0.5} }
    }
  ]
}
```
Field ranges are in the [Developer guide](Developer-guide.md#layer-schema).
