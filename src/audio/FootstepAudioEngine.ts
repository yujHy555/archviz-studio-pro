export type FootstepSurface = 'wood' | 'stone' | 'grass';

/**
 * Procedural Next-Gen Surface-Aware Web Audio Footstep Foley Engine:
 * - Zero external asset files (100% offline in both Standalone Desktop .exe and Web)
 * - Distinct acoustic profiles for Hardwood/Oak/Stairs, Marble/Travertine/Concrete/Pool Stone, and Garden Lawn
 * - Subtle left/right cadence & organic pitch/gain variation locked directly to character stride phase!
 */
export class FootstepAudioEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private isRightFoot = false;
  public muted = false;
  public volume = 0.42;

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    if (!this.noiseBuffer && this.ctx) {
      const sampleRate = this.ctx.sampleRate;
      const len = Math.floor(sampleRate * 0.18);
      const buf = this.ctx.createBuffer(1, len, sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buf;
    }
    return this.ctx;
  }

  public unlock(): void {
    this.ensureContext();
  }

  public playStep(surface: FootstepSurface, sprint = false): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;

    this.isRightFoot = !this.isRightFoot;
    const now = ctx.currentTime;
    const jitter = 0.92 + Math.random() * 0.16;
    const footPitch = this.isRightFoot ? 1.03 : 0.97;
    const gainScale = this.volume * (sprint ? 1.28 : 1.0) * (0.88 + Math.random() * 0.24);

    if (surface === 'grass') {
      // Soft brushy turf crunch (bandpass filtered noise envelope)
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(620 * jitter * footPitch, now);
      filter.Q.setValueAtTime(1.1, now);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.001, now);
      env.gain.linearRampToValueAtTime(gainScale * 0.42, now + 0.018);
      env.gain.exponentialRampToValueAtTime(0.0008, now + 0.11);

      src.connect(filter);
      filter.connect(env);
      env.connect(ctx.destination);
      src.start(now);
      src.stop(now + 0.12);
      return;
    }

    if (surface === 'wood') {
      // Layer 1: Warm hollow hardwood / stair board resonance
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(145 * jitter * footPitch, now);
      osc.frequency.exponentialRampToValueAtTime(58, now + 0.065);

      const bodyGain = ctx.createGain();
      bodyGain.gain.setValueAtTime(0.001, now);
      bodyGain.gain.linearRampToValueAtTime(gainScale * 0.55, now + 0.006);
      bodyGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.085);

      osc.connect(bodyGain);
      bodyGain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.09);

      // Layer 2: Crisp sneaker / leather sole tap
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1350 * jitter, now);
      bp.Q.setValueAtTime(2.2, now);

      const tapGain = ctx.createGain();
      tapGain.gain.setValueAtTime(0.001, now);
      tapGain.gain.linearRampToValueAtTime(gainScale * 0.34, now + 0.005);
      tapGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.055);

      noise.connect(bp);
      bp.connect(tapGain);
      tapGain.connect(ctx.destination);
      noise.start(now);
      noise.stop(now + 0.06);
      return;
    }

    // 'stone': Marble / Travertine / Concrete / Pool Coping — crisp heel click + tight tile resonance
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(210 * jitter * footPitch, now);
    osc.frequency.exponentialRampToValueAtTime(84, now + 0.04);

    const thudGain = ctx.createGain();
    thudGain.gain.setValueAtTime(0.001, now);
    thudGain.gain.linearRampToValueAtTime(gainScale * 0.32, now + 0.004);
    thudGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.05);

    osc.connect(thudGain);
    thudGain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.055);

    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(2150 * jitter * footPitch, now);
    hp.Q.setValueAtTime(2.8, now);

    const clickGain = ctx.createGain();
    clickGain.gain.setValueAtTime(0.001, now);
    clickGain.gain.linearRampToValueAtTime(gainScale * 0.44, now + 0.003);
    clickGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.048);

    noise.connect(hp);
    hp.connect(clickGain);
    clickGain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 0.052);
  }
}
