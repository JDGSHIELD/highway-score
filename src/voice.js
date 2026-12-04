// Cleans up a cheap mic before it reaches the recording:
//   rumble cut → RNNoise (a neural noise remover) → de-box EQ → presence lift → compressor → limiter.
// It runs in its own 48 kHz audio context (what RNNoise expects) and hands back a clean MediaStream.
import { RnnoiseWorkletNode, loadRnnoise } from '@sapphi-red/web-noise-suppressor';
import rnnoiseWorklet from '@sapphi-red/web-noise-suppressor/rnnoiseWorklet.js?url';
import rnnoiseWasm from '@sapphi-red/web-noise-suppressor/rnnoise.wasm?url';
import rnnoiseSimdWasm from '@sapphi-red/web-noise-suppressor/rnnoise_simd.wasm?url';

let wasm = null; // fetched once

export class VoiceCleaner {
  async process(raw) {
    this.stop();
    const ctx = new AudioContext({ sampleRate: 48000 });
    this.ctx = ctx;
    wasm ||= await loadRnnoise({ url: rnnoiseWasm, simdUrl: rnnoiseSimdWasm });
    await ctx.audioWorklet.addModule(rnnoiseWorklet);
    await ctx.resume();

    const src = ctx.createMediaStreamSource(raw);
    // Mono in: RNNoise and the rest of the chain work per channel; a voice needs one.
    const mono = new GainNode(ctx, { channelCount: 1, channelCountMode: 'explicit', channelInterpretation: 'speakers' });
    const rumble = new BiquadFilterNode(ctx, { type: 'highpass', frequency: 85, Q: 0.7 });
    this.denoise = new RnnoiseWorkletNode(ctx, { maxChannels: 1, wasmBinary: wasm });
    const box = new BiquadFilterNode(ctx, { type: 'peaking', frequency: 320, Q: 1.0, gain: -3 }); // boxy laptop-mic mud
    const presence = new BiquadFilterNode(ctx, { type: 'peaking', frequency: 4000, Q: 0.8, gain: 3.5 }); // words cut through the music
    const air = new BiquadFilterNode(ctx, { type: 'highshelf', frequency: 10000, gain: 1.5 });
    const comp = new DynamicsCompressorNode(ctx, { threshold: -26, knee: 8, ratio: 4, attack: 0.005, release: 0.18 });
    const makeup = new GainNode(ctx, { gain: 2.2 }); // ≈ +7 dB back after compression
    const limit = new DynamicsCompressorNode(ctx, { threshold: -3, knee: 0, ratio: 20, attack: 0.001, release: 0.08 });
    const out = ctx.createMediaStreamDestination();

    src.connect(mono).connect(rumble).connect(this.denoise).connect(box).connect(presence)
      .connect(air).connect(comp).connect(makeup).connect(limit).connect(out);
    return out.stream;
  }

  stop() {
    this.denoise?.destroy();
    this.denoise = null;
    this.ctx?.close();
    this.ctx = null;
  }
}
