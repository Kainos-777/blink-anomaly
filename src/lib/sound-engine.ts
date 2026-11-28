/**
 * Procedural Horror Soundscape Engine (Pure Web Audio API)
 * Zero external audio assets required.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private droneOsc1: OscillatorNode | null = null;
  private droneOsc2: OscillatorNode | null = null;
  private droneGain: GainNode | null = null;
  private droneFilter: BiquadFilterNode | null = null;
  private noiseSource: AudioBufferSourceNode | null = null;
  private noiseGain: GainNode | null = null;
  private noiseFilter: BiquadFilterNode | null = null;
  private tinnitusOsc: OscillatorNode | null = null;
  private tinnitusGain: GainNode | null = null;
  private isStarted = false;
  private muted = false;
  private currentLevel = 0;

  public start(): void {
    if (typeof window === "undefined") return;
    if (this.isStarted) {
      if (this.ctx && this.ctx.state === "suspended") {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(this.muted ? 0 : 0.7, ctx.currentTime);
    masterGain.connect(ctx.destination);
    this.masterGain = masterGain;

    // 1. Low-frequency liminal room drone (detuned dual oscillators)
    const droneFilter = ctx.createBiquadFilter();
    droneFilter.type = "lowpass";
    droneFilter.frequency.setValueAtTime(95, ctx.currentTime);
    droneFilter.Q.setValueAtTime(2.5, ctx.currentTime);

    const droneGain = ctx.createGain();
    droneGain.gain.setValueAtTime(0.06, ctx.currentTime);

    const osc1 = ctx.createOscillator();
    osc1.type = "sine";
    osc1.frequency.setValueAtTime(45, ctx.currentTime);

    const osc2 = ctx.createOscillator();
    osc2.type = "triangle";
    osc2.frequency.setValueAtTime(47.2, ctx.currentTime);

    osc1.connect(droneFilter);
    osc2.connect(droneFilter);
    droneFilter.connect(droneGain);
    droneGain.connect(masterGain);

    osc1.start();
    osc2.start();

    this.droneOsc1 = osc1;
    this.droneOsc2 = osc2;
    this.droneFilter = droneFilter;
    this.droneGain = droneGain;

    // 2. Subtle filtered room-tone / CCTV static noise floor
    const bufferSize = ctx.sampleRate * 3;
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      // Brownish-pink noise
      data[i] = (lastOut + 0.03 * white) / 1.03;
      lastOut = data[i];
      data[i] *= 2.8;
    }

    const noiseSource = ctx.createBufferSource();
    noiseSource.buffer = noiseBuffer;
    noiseSource.loop = true;

    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = "bandpass";
    noiseFilter.frequency.setValueAtTime(240, ctx.currentTime);
    noiseFilter.Q.setValueAtTime(0.8, ctx.currentTime);

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.015, ctx.currentTime);

    noiseSource.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(masterGain);
    noiseSource.start();

    this.noiseSource = noiseSource;
    this.noiseFilter = noiseFilter;
    this.noiseGain = noiseGain;

    // 3. Distant eerie high-frequency tension harmonic (active Lv 4+)
    const tinnitusOsc = ctx.createOscillator();
    tinnitusOsc.type = "sine";
    tinnitusOsc.frequency.setValueAtTime(1480, ctx.currentTime);

    const tinnitusGain = ctx.createGain();
    tinnitusGain.gain.setValueAtTime(0, ctx.currentTime);

    tinnitusOsc.connect(tinnitusGain);
    tinnitusGain.connect(masterGain);
    tinnitusOsc.start();

    this.tinnitusOsc = tinnitusOsc;
    this.tinnitusGain = tinnitusGain;

    this.isStarted = true;
    this.setLevel(this.currentLevel);
  }

  public setLevel(level: number): void {
    this.currentLevel = Math.max(0, Math.min(6, level));
    if (!this.ctx || !this.isStarted) return;

    const now = this.ctx.currentTime;
    const t = this.currentLevel / 6;

    // Deepen and intensify drone as anomaly escalates
    if (this.droneGain && this.droneFilter && this.droneOsc1 && this.droneOsc2) {
      this.droneGain.gain.setTargetAtTime(0.05 + t * 0.22, now, 0.4);
      this.droneFilter.frequency.setTargetAtTime(85 + t * 190, now, 0.4);
      // Slight eerie detuning as reality destabilizes
      this.droneOsc1.frequency.setTargetAtTime(45 - t * 6, now, 0.5);
      this.droneOsc2.frequency.setTargetAtTime(47.2 + t * 2.8, now, 0.5);
    }

    if (this.noiseGain && this.noiseFilter) {
      this.noiseGain.gain.setTargetAtTime(0.012 + t * 0.065, now, 0.35);
      this.noiseFilter.frequency.setTargetAtTime(220 + t * 720, now, 0.35);
    }

    if (this.tinnitusGain) {
      const highTension = this.currentLevel >= 4 ? (this.currentLevel - 3) * 0.008 : 0;
      this.tinnitusGain.gain.setTargetAtTime(highTension, now, 0.6);
    }
  }

  /**
   * Subtle sub-bass pulse + micro static snap on the exact blink swap frame.
   */
  public triggerBlinkSnap(level: number): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    if (this.ctx.state === "suspended") {
      void this.ctx.resume();
    }

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const intensity = Math.min(1, 0.35 + level * 0.11);

    // Sub-bass pulse
    const subOsc = ctx.createOscillator();
    const subGain = ctx.createGain();
    subOsc.type = "sine";
    subOsc.frequency.setValueAtTime(72 + level * 4, now);
    subOsc.frequency.exponentialRampToValueAtTime(26, now + 0.18);

    subGain.gain.setValueAtTime(0.001, now);
    subGain.gain.linearRampToValueAtTime(0.32 * intensity, now + 0.015);
    subGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);

    subOsc.connect(subGain);
    subGain.connect(this.masterGain);
    subOsc.start(now);
    subOsc.stop(now + 0.24);

    // Micro-static snap (short burst of high-passed white noise)
    const snapLength = Math.floor(ctx.sampleRate * 0.045);
    const snapBuf = ctx.createBuffer(1, snapLength, ctx.sampleRate);
    const ch = snapBuf.getChannelData(0);
    for (let i = 0; i < snapLength; i++) {
      const env = 1 - i / snapLength;
      ch[i] = (Math.random() * 2 - 1) * env * env;
    }

    const snapSrc = ctx.createBufferSource();
    snapSrc.buffer = snapBuf;

    const snapFilter = ctx.createBiquadFilter();
    snapFilter.type = "highpass";
    snapFilter.frequency.setValueAtTime(1600, now);

    const snapGain = ctx.createGain();
    snapGain.gain.setValueAtTime(0.14 * intensity, now);

    snapSrc.connect(snapFilter);
    snapFilter.connect(snapGain);
    snapGain.connect(this.masterGain);
    snapSrc.start(now);
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.7, this.ctx.currentTime, 0.05);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public stop(): void {
    try {
      this.droneOsc1?.stop();
      this.droneOsc2?.stop();
      this.noiseSource?.stop();
      this.tinnitusOsc?.stop();
      void this.ctx?.close();
    } catch {
      // ignore cleanup errors
    }
    this.ctx = null;
    this.isStarted = false;
  }
}
