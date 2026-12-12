// Your voice, cleaned up and shaped live before it reaches the recording:
//   rumble cut → RNNoise noise removal (blend) → gate + autotune (worklet) → EQ → compressor → volume → limiter
// It runs in its own 48 kHz audio context (what RNNoise expects) and hands back a MediaStream.
// Every setting can change while you talk.
import { RnnoiseWorkletNode, loadRnnoise } from '@sapphi-red/web-noise-suppressor';
import rnnoiseWorklet from '@sapphi-red/web-noise-suppressor/rnnoiseWorklet.js?url';
import rnnoiseWasm from '@sapphi-red/web-noise-suppressor/rnnoise.wasm?url';
import rnnoiseSimdWasm from '@sapphi-red/web-noise-suppressor/rnnoise_simd.wasm?url';
import voiceWorklet from './voice-worklet.js?url';

export const VOICE_DEFAULTS = {
  clean: true,   // the whole chain on/off
  noise: 0.9,    // 0..1 how much of the noise-removed signal
  gate: -80,     // dB; -80 = off. Mutes the mic between words.
  echo: true,    // the browser's echo cancellation (needs a mic restart)
  clarity: 3.5,  // dB presence lift at 4 kHz
  evenness: 0.5, // 0..1 compression
  volume: 0,     // dB
  tune: 0,       // 0 = off … 1 = hard snap to the key
  shift: 0,      // semitones; negative = deeper voice
  warmth: 0,     // dB low-shelf body at 180 Hz
  monitor: false // hear yourself (headphones!)
};

const KEY = 'hs:voice';
export function loadVoice() {
  try { return { ...VOICE_DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { ...VOICE_DEFAULTS }; }
}

let wasm = null; // fetched once

export class VoiceCleaner {
  constructor() {
    this.p = loadVoice();
    this.key = { root: 2, scale: [0, 2, 4, 7, 9] };
    this.onPitch = null;
  }

  save() { try { localStorage.setItem(KEY, JSON.stringify(this.p)); } catch { /* fine */ } }

  async process(raw) {
    this.stop();
    const ctx = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' });
    this.ctx = ctx;
    wasm ||= await loadRnnoise({ url: rnnoiseWasm, simdUrl: rnnoiseSimdWasm });
    await ctx.audioWorklet.addModule(rnnoiseWorklet);
    await ctx.audioWorklet.addModule(voiceWorklet);
    await ctx.resume();

    const n = this.n = {};
    n.src = ctx.createMediaStreamSource(raw);
    n.mono = new GainNode(ctx, { channelCount: 1, channelCountMode: 'explicit', channelInterpretation: 'speakers' });
    n.rumble = new BiquadFilterNode(ctx, { type: 'highpass', frequency: 85, Q: 0.7 });
    // Noise removal as a blend, so you can dial it back if it chews your words.
    // RNNoise works in 10 ms frames; delay the dry path to match so the blend doesn't comb.
    n.denoise = new RnnoiseWorkletNode(ctx, { maxChannels: 1, wasmBinary: wasm });
    n.wet = new GainNode(ctx);
    n.dryDelay = new DelayNode(ctx, { delayTime: 0.01 });
    n.dry = new GainNode(ctx);
    n.sum = new GainNode(ctx);
    n.fx = new AudioWorkletNode(ctx, 'voice-fx', {
      numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1],
      processorOptions: { gate: this.p.gate, tune: this.p.tune, shift: this.p.shift, ...this.key },
    });
    n.fx.port.onmessage = (e) => this.onPitch?.(e.data);
    n.warmth = new BiquadFilterNode(ctx, { type: 'lowshelf', frequency: 180 });
    n.box = new BiquadFilterNode(ctx, { type: 'peaking', frequency: 320, Q: 1.0, gain: -3 }); // boxy laptop-mic mud
    n.presence = new BiquadFilterNode(ctx, { type: 'peaking', frequency: 4000, Q: 0.8 }); // words cut through the music
    n.air = new BiquadFilterNode(ctx, { type: 'highshelf', frequency: 10000, gain: 1.5 });
    n.comp = new DynamicsCompressorNode(ctx, { threshold: -26, knee: 8, attack: 0.005, release: 0.18 });
    n.volume = new GainNode(ctx);
    n.limit = new DynamicsCompressorNode(ctx, { threshold: -3, knee: 0, ratio: 20, attack: 0.001, release: 0.08 });
    n.out = ctx.createMediaStreamDestination();
    n.monitor = new GainNode(ctx, { gain: 0 });

    n.src.connect(n.mono).connect(n.rumble);
    n.rumble.connect(n.denoise).connect(n.wet).connect(n.sum);
    n.rumble.connect(n.dryDelay).connect(n.dry).connect(n.sum);
    n.sum.connect(n.fx).connect(n.warmth).connect(n.box).connect(n.presence).connect(n.air).connect(n.comp).connect(n.volume).connect(n.limit);
    n.limit.connect(n.out);
    n.limit.connect(n.monitor).connect(ctx.destination);

    this.apply();
    this.setKey(this.key.root, this.key.scale);
    return n.out.stream;
  }

  // Push the current settings into the running chain.
  apply() {
    const { n, ctx, p } = this;
    if (!n) return;
    const t = ctx.currentTime;
    const ramp = (param, v) => param.setTargetAtTime(v, t, 0.03);
    ramp(n.wet.gain, p.noise);
    ramp(n.dry.gain, 1 - p.noise);
    ramp(n.presence.gain, p.clarity);
    ramp(n.warmth.gain, p.warmth);
    ramp(n.comp.ratio, 1 + p.evenness * 7);
    // Make up what the compressor takes, so evenness doesn't also turn you down.
    ramp(n.volume.gain, 10 ** ((p.volume + 1 + p.evenness * 8) / 20));
    ramp(n.monitor.gain, p.monitor ? 1 : 0);
    n.fx.port.postMessage({ gate: p.gate, tune: p.tune, shift: p.shift });
  }

  set(key, value) {
    this.p[key] = value;
    this.save();
    this.apply();
  }

  setKey(root, scale) {
    this.key = { root, scale };
    this.n?.fx.port.postMessage({ root, scale });
  }

  stop() {
    this.n?.denoise.destroy();
    this.n = null;
    this.ctx?.close();
    this.ctx = null;
  }
}
