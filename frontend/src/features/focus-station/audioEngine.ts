import type { AmbientSoundKind } from './types';

interface WebAudioWindow extends Window {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
}

interface ActiveAudioLayer {
  kind: Exclude<AmbientSoundKind, 'off'>;
  layerGain: GainNode;
  sources: AudioScheduledSourceNode[];
  nodes: AudioNode[];
  cleanupTimer: ReturnType<typeof setTimeout> | null;
}

export interface FocusAudioEngineOptions {
  initialVolume?: number;
  fadeInSeconds?: number;
  fadeOutSeconds?: number;
}

export interface FocusAudioEngineState {
  sound: AmbientSoundKind;
  volume: number;
  playing: boolean;
  supported: boolean;
}

const DEFAULT_VOLUME = 0.42;
const DEFAULT_FADE_IN_SECONDS = 0.45;
const DEFAULT_FADE_OUT_SECONDS = 0.35;
const VOLUME_RAMP_SECONDS = 0.08;
// Keep master gain slightly attenuated so synthesized noise feels gentle and never harsh.
const MASTER_HEADROOM_SCALE = 0.36;

export function clampVolume(volume: number): number {
  if (!Number.isFinite(volume)) {
    return DEFAULT_VOLUME;
  }
  return Math.min(1, Math.max(0, volume));
}

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const win = window as WebAudioWindow;
  const Ctor = win.AudioContext ?? win.webkitAudioContext;
  return typeof Ctor === 'function' ? Ctor : null;
}

/**
 * Generates a seamlessly loopable stereo pink-noise AudioBuffer using
 * Paul Kellet's refined filter, with boundary crossfading to prevent clicks.
 */
function createSeamlessPinkNoiseBuffer(
  ctx: AudioContext,
  durationSeconds: number,
  options?: { warmSlope?: number },
): AudioBuffer {
  const sampleRate = ctx.sampleRate || 44100;
  const frameCount = Math.max(1024, Math.floor(sampleRate * durationSeconds));
  const fadeFrames = Math.min(Math.floor(sampleRate * 0.15), Math.floor(frameCount / 6));
  const totalGenerated = frameCount + fadeFrames;
  const warmSlope = options?.warmSlope ?? 0;

  const buffer = ctx.createBuffer(2, frameCount, sampleRate);

  for (let ch = 0; ch < 2; ch += 1) {
    const raw = new Float32Array(totalGenerated);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    let prev = 0;

    for (let i = 0; i < totalGenerated; i += 1) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.095;
      b6 = white * 0.115926;

      // Optional mild warm integration to soften upper harmonics.
      const sample = warmSlope > 0 ? prev * warmSlope + pink * (1 - warmSlope) : pink;
      prev = sample;
      raw[i] = sample;
    }

    const output = buffer.getChannelData(ch);
    for (let i = 0; i < frameCount; i += 1) {
      output[i] = raw[i];
    }

    // Overlap-add tail into head so loop wrap-around is seamless.
    for (let i = 0; i < fadeFrames; i += 1) {
      const t = i / fadeFrames;
      const headWeight = Math.sin(t * Math.PI * 0.5);
      const tailWeight = Math.cos(t * Math.PI * 0.5);
      output[i] = raw[i] * headWeight + raw[frameCount + i] * tailWeight;
    }
  }

  return buffer;
}

/**
 * Generates a sparse, natural raindrop patter stereo buffer with soft attack/decay
 * droplets to layer over the ambient rain wash without runtime timers.
 */
function createRainDropletBuffer(ctx: AudioContext, durationSeconds: number): AudioBuffer {
  const sampleRate = ctx.sampleRate || 44100;
  const frameCount = Math.max(1024, Math.floor(sampleRate * durationSeconds));
  const buffer = ctx.createBuffer(2, frameCount, sampleRate);
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);

  const dropletCount = Math.max(24, Math.floor(durationSeconds * 28));
  for (let d = 0; d < dropletCount; d += 1) {
    const startFrame = Math.floor(Math.random() * frameCount);
    const dropLength = Math.floor(sampleRate * (0.006 + Math.random() * 0.016));
    const amplitude = 0.08 + Math.random() * 0.18;
    const pan = Math.random(); // 0 = left, 1 = right
    const leftGain = Math.cos(pan * Math.PI * 0.5) * amplitude;
    const rightGain = Math.sin(pan * Math.PI * 0.5) * amplitude;

    for (let i = 0; i < dropLength; i += 1) {
      const idx = (startFrame + i) % frameCount;
      const progress = i / dropLength;
      // Fast soft attack, smooth exponential decay.
      const env = Math.sin(Math.min(1, progress * 6) * Math.PI * 0.5) * Math.exp(-progress * 5.5);
      const grain = (Math.random() * 2 - 1) * env;
      left[idx] += grain * leftGain;
      right[idx] += grain * rightGain;
    }
  }

  return buffer;
}

/**
 * Pure Web Audio API ambient sound synthesizer for DeepFocusPod.
 * Zero external audio assets; degrades safely in jsdom / headless environments.
 */
export class FocusAmbientAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private activeLayer: ActiveAudioLayer | null = null;
  private fadingLayers = new Set<ActiveAudioLayer>();
  private sound: AmbientSoundKind = 'off';
  private volume: number;
  private readonly fadeInSeconds: number;
  private readonly fadeOutSeconds: number;
  private disposed = false;

  // Cached synthesized buffers tied to current AudioContext lifecycle.
  private cachedWhiteBuffer: AudioBuffer | null = null;
  private cachedRainWashBuffer: AudioBuffer | null = null;
  private cachedRainDropsBuffer: AudioBuffer | null = null;

  constructor(options?: FocusAudioEngineOptions) {
    this.volume = clampVolume(options?.initialVolume ?? DEFAULT_VOLUME);
    this.fadeInSeconds = Math.max(0.05, options?.fadeInSeconds ?? DEFAULT_FADE_IN_SECONDS);
    this.fadeOutSeconds = Math.max(0.05, options?.fadeOutSeconds ?? DEFAULT_FADE_OUT_SECONDS);
  }

  isSupported(): boolean {
    return getAudioContextConstructor() !== null;
  }

  getSound(): AmbientSoundKind {
    return this.sound;
  }

  getVolume(): number {
    return this.volume;
  }

  isPlaying(): boolean {
    return !this.disposed && this.sound !== 'off' && this.activeLayer !== null;
  }

  getState(): FocusAudioEngineState {
    return {
      sound: this.sound,
      volume: this.volume,
      playing: this.isPlaying(),
      supported: this.isSupported(),
    };
  }

  setSound(nextSound: AmbientSoundKind): void {
    if (this.disposed) {
      return;
    }

    if (nextSound === 'off') {
      this.sound = 'off';
      if (this.activeLayer) {
        this.fadeOutAndReleaseLayer(this.activeLayer);
        this.activeLayer = null;
      }
      return;
    }

    if (this.sound === nextSound && this.activeLayer !== null) {
      this.resumeContextIfNeeded();
      return;
    }

    this.sound = nextSound;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) {
      return;
    }

    this.resumeContextIfNeeded();

    if (this.activeLayer) {
      this.fadeOutAndReleaseLayer(this.activeLayer);
      this.activeLayer = null;
    }

    const nextLayer = this.buildLayer(ctx, this.masterGain, nextSound);
    if (!nextLayer) {
      return;
    }

    const now = ctx.currentTime;
    nextLayer.layerGain.gain.cancelScheduledValues(now);
    nextLayer.layerGain.gain.setValueAtTime(0, now);
    nextLayer.layerGain.gain.linearRampToValueAtTime(1, now + this.fadeInSeconds);

    for (const source of nextLayer.sources) {
      try {
        source.start(now);
      } catch {
        // Ignore unexpected Web Audio start errors on restricted platforms.
      }
    }

    this.activeLayer = nextLayer;
  }

  setVolume(nextVolume: number): void {
    const clamped = clampVolume(nextVolume);
    this.volume = clamped;

    if (this.disposed || !this.ctx || !this.masterGain) {
      return;
    }

    const now = this.ctx.currentTime;
    const targetGain = this.computeMasterGain(clamped);
    try {
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
      this.masterGain.gain.linearRampToValueAtTime(targetGain, now + VOLUME_RAMP_SECONDS);
    } catch {
      this.masterGain.gain.value = targetGain;
    }
  }

  stop(): void {
    this.setSound('off');
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.sound = 'off';

    if (this.activeLayer) {
      this.releaseLayerImmediately(this.activeLayer);
      this.activeLayer = null;
    }

    for (const layer of this.fadingLayers) {
      this.releaseLayerImmediately(layer);
    }
    this.fadingLayers.clear();

    if (this.masterGain) {
      try {
        this.masterGain.disconnect();
      } catch {
        // Ignore already disconnected node.
      }
      this.masterGain = null;
    }

    this.cachedWhiteBuffer = null;
    this.cachedRainWashBuffer = null;
    this.cachedRainDropsBuffer = null;

    if (this.ctx) {
      const closingCtx = this.ctx;
      this.ctx = null;
      try {
        if (closingCtx.state !== 'closed') {
          void closingCtx.close().catch(() => undefined);
        }
      } catch {
        // Ignore close errors in mock/partial environments.
      }
    }
  }

  private computeMasterGain(volume: number): number {
    // Mild perceptual curve so lower volume slider positions feel fine-grained.
    const curved = Math.pow(clampVolume(volume), 1.35);
    return curved * MASTER_HEADROOM_SCALE;
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx && this.masterGain) {
      return this.ctx;
    }

    const Ctor = getAudioContextConstructor();
    if (!Ctor) {
      return null;
    }

    try {
      const ctx = new Ctor();
      const masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(this.computeMasterGain(this.volume), ctx.currentTime);
      masterGain.connect(ctx.destination);
      this.ctx = ctx;
      this.masterGain = masterGain;
      return ctx;
    } catch {
      this.ctx = null;
      this.masterGain = null;
      return null;
    }
  }

  private resumeContextIfNeeded(): void {
    if (!this.ctx) {
      return;
    }
    if (this.ctx.state === 'suspended') {
      try {
        void this.ctx.resume().catch(() => undefined);
      } catch {
        // Ignore autoplay rejection.
      }
    }
  }

  private buildLayer(
    ctx: AudioContext,
    destination: GainNode,
    kind: Exclude<AmbientSoundKind, 'off'>,
  ): ActiveAudioLayer | null {
    try {
      if (kind === 'white') {
        return this.buildSoftWhiteNoiseLayer(ctx, destination);
      }
      return this.buildGentleRainLayer(ctx, destination);
    } catch {
      return null;
    }
  }

  private buildSoftWhiteNoiseLayer(ctx: AudioContext, destination: GainNode): ActiveAudioLayer {
    if (!this.cachedWhiteBuffer) {
      this.cachedWhiteBuffer = createSeamlessPinkNoiseBuffer(ctx, 4.2, { warmSlope: 0.28 });
    }

    const source = ctx.createBufferSource();
    source.buffer = this.cachedWhiteBuffer;
    source.loop = true;

    const highpass = ctx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.setValueAtTime(70, ctx.currentTime);
    highpass.Q.setValueAtTime(0.5, ctx.currentTime);

    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.setValueAtTime(1650, ctx.currentTime);
    lowpass.Q.setValueAtTime(0.55, ctx.currentTime);

    const layerGain = ctx.createGain();
    layerGain.gain.setValueAtTime(0, ctx.currentTime);

    source.connect(highpass);
    highpass.connect(lowpass);
    lowpass.connect(layerGain);
    layerGain.connect(destination);

    return {
      kind: 'white',
      layerGain,
      sources: [source],
      nodes: [source, highpass, lowpass, layerGain],
      cleanupTimer: null,
    };
  }

  private buildGentleRainLayer(ctx: AudioContext, destination: GainNode): ActiveAudioLayer {
    if (!this.cachedRainWashBuffer) {
      this.cachedRainWashBuffer = createSeamlessPinkNoiseBuffer(ctx, 4.3, { warmSlope: 0.14 });
    }
    if (!this.cachedRainDropsBuffer) {
      this.cachedRainDropsBuffer = createRainDropletBuffer(ctx, 5.7);
    }

    const now = ctx.currentTime;
    const layerGain = ctx.createGain();
    layerGain.gain.setValueAtTime(0, now);
    layerGain.connect(destination);

    // Layer 1: soft steady rain wash with slow organic breathing modulation.
    const washSource = ctx.createBufferSource();
    washSource.buffer = this.cachedRainWashBuffer;
    washSource.loop = true;

    const washHighpass = ctx.createBiquadFilter();
    washHighpass.type = 'highpass';
    washHighpass.frequency.setValueAtTime(240, now);
    washHighpass.Q.setValueAtTime(0.5, now);

    const washLowpass = ctx.createBiquadFilter();
    washLowpass.type = 'lowpass';
    washLowpass.frequency.setValueAtTime(2450, now);
    washLowpass.Q.setValueAtTime(0.65, now);

    const washGain = ctx.createGain();
    washGain.gain.setValueAtTime(0.86, now);

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(0.16, now);

    const lfoDepth = ctx.createGain();
    lfoDepth.gain.setValueAtTime(0.07, now);

    lfo.connect(lfoDepth);
    lfoDepth.connect(washGain.gain);

    washSource.connect(washHighpass);
    washHighpass.connect(washLowpass);
    washLowpass.connect(washGain);
    washGain.connect(layerGain);

    // Layer 2: subtle high-mid droplet texture on a non-commensurate loop length.
    const dropSource = ctx.createBufferSource();
    dropSource.buffer = this.cachedRainDropsBuffer;
    dropSource.loop = true;

    const dropBandpass = ctx.createBiquadFilter();
    dropBandpass.type = 'bandpass';
    dropBandpass.frequency.setValueAtTime(2750, now);
    dropBandpass.Q.setValueAtTime(0.9, now);

    const dropGain = ctx.createGain();
    dropGain.gain.setValueAtTime(0.32, now);

    dropSource.connect(dropBandpass);
    dropBandpass.connect(dropGain);
    dropGain.connect(layerGain);

    return {
      kind: 'rain',
      layerGain,
      sources: [washSource, dropSource, lfo],
      nodes: [
        washSource,
        washHighpass,
        washLowpass,
        washGain,
        lfo,
        lfoDepth,
        dropSource,
        dropBandpass,
        dropGain,
        layerGain,
      ],
      cleanupTimer: null,
    };
  }

  private fadeOutAndReleaseLayer(layer: ActiveAudioLayer): void {
    if (!this.ctx) {
      this.releaseLayerImmediately(layer);
      return;
    }

    const now = this.ctx.currentTime;
    try {
      layer.layerGain.gain.cancelScheduledValues(now);
      layer.layerGain.gain.setValueAtTime(layer.layerGain.gain.value, now);
      layer.layerGain.gain.linearRampToValueAtTime(0, now + this.fadeOutSeconds);
    } catch {
      this.releaseLayerImmediately(layer);
      return;
    }

    this.fadingLayers.add(layer);
    const delayMs = Math.ceil((this.fadeOutSeconds + 0.06) * 1000);
    layer.cleanupTimer = setTimeout(() => {
      this.fadingLayers.delete(layer);
      this.releaseLayerImmediately(layer);
    }, delayMs);
  }

  private releaseLayerImmediately(layer: ActiveAudioLayer): void {
    if (layer.cleanupTimer !== null) {
      clearTimeout(layer.cleanupTimer);
      layer.cleanupTimer = null;
    }

    for (const source of layer.sources) {
      try {
        source.stop();
      } catch {
        // Ignore if source already stopped or was never started.
      }
    }

    for (const node of layer.nodes) {
      try {
        node.disconnect();
      } catch {
        // Ignore already disconnected nodes.
      }
    }
  }
}

export function createFocusAudioEngine(options?: FocusAudioEngineOptions): FocusAmbientAudioEngine {
  return new FocusAmbientAudioEngine(options);
}
