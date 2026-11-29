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

  /**
   * Triple-AAA Architectural Door Open & Close Foley Synthesizer:
   * - 'hinged': Brushed-bronze handle latch click + solid oak swing + frame closing thud
   * - 'slider': Smooth anodized aluminum track roller glide + cushioned rubber seal stop
   * - 'garage': Automated electric belt-drive motor hum + sectional panel track rumble
   */
  public playDoorSound(kind: 'hinged' | 'slider' | 'garage', opening: boolean): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    const vol = this.volume * 1.15;

    // Helper for crisp metallic latch / handle transient click
    const latchClick = (atTime: number, freqHz: number, gainAmp: number) => {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freqHz, atTime);
      osc.frequency.exponentialRampToValueAtTime(freqHz * 0.42, atTime + 0.032);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, atTime);
      g.gain.linearRampToValueAtTime(vol * gainAmp, atTime + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0008, atTime + 0.038);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(atTime);
      osc.stop(atTime + 0.042);
    };

    // Helper for filtered mechanical swoosh / roller track noise
    const createLongNoise = (dur: number) => {
      const len = Math.floor(ctx.sampleRate * dur);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      return src;
    };

    if (kind === 'hinged') {
      if (opening) {
        // Bronze lever handle unlatch double-click + gentle wooden swing air whoosh
        latchClick(now, 1950, 0.36);
        latchClick(now + 0.038, 1480, 0.24);

        const swoosh = createLongNoise(0.32);
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(240, now + 0.04);
        bp.frequency.exponentialRampToValueAtTime(420, now + 0.28);
        bp.Q.setValueAtTime(1.4, now + 0.04);

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, now + 0.04);
        g.gain.linearRampToValueAtTime(vol * 0.24, now + 0.14);
        g.gain.exponentialRampToValueAtTime(0.0008, now + 0.34);

        swoosh.connect(bp);
        bp.connect(g);
        g.connect(ctx.destination);
        swoosh.start(now + 0.04);
        swoosh.stop(now + 0.35);
      } else {
        // Swing rush -> solid heavy architectural oak thud + tight brass latch lock!
        const swoosh = createLongNoise(0.24);
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(360, now);
        bp.frequency.exponentialRampToValueAtTime(190, now + 0.22);
        const sg = ctx.createGain();
        sg.gain.setValueAtTime(0.001, now);
        sg.gain.linearRampToValueAtTime(vol * 0.2, now + 0.1);
        sg.gain.exponentialRampToValueAtTime(0.0008, now + 0.23);
        swoosh.connect(bp);
        bp.connect(sg);
        sg.connect(ctx.destination);
        swoosh.start(now);
        swoosh.stop(now + 0.24);

        // Heavy oak door stop impact at t + 0.20s
        const thudT = now + 0.2;
        const thud = ctx.createOscillator();
        thud.type = 'sine';
        thud.frequency.setValueAtTime(118, thudT);
        thud.frequency.exponentialRampToValueAtTime(44, thudT + 0.11);
        const tg = ctx.createGain();
        tg.gain.setValueAtTime(0.001, thudT);
        tg.gain.linearRampToValueAtTime(vol * 0.62, thudT + 0.007);
        tg.gain.exponentialRampToValueAtTime(0.0008, thudT + 0.125);
        thud.connect(tg);
        tg.connect(ctx.destination);
        thud.start(thudT);
        thud.stop(thudT + 0.13);

        latchClick(thudT + 0.014, 2150, 0.38);
      }
      return;
    }

    if (kind === 'slider') {
      // Smooth aluminum sliding glass track roller glide + cushioned end-stop
      latchClick(now, opening ? 1680 : 1320, 0.28);

      const glide = createLongNoise(0.48);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(opening ? 860 : 1280, now + 0.02);
      bp.frequency.exponentialRampToValueAtTime(opening ? 1420 : 720, now + 0.44);
      bp.Q.setValueAtTime(2.6, now + 0.02);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now + 0.02);
      g.gain.linearRampToValueAtTime(vol * 0.32, now + 0.12);
      g.gain.linearRampToValueAtTime(vol * 0.26, now + 0.36);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.48);

      glide.connect(bp);
      bp.connect(g);
      g.connect(ctx.destination);
      glide.start(now + 0.02);
      glide.stop(now + 0.49);

      // Soft rubber-gasket aluminum frame stop thump
      const stopT = now + 0.42;
      const bump = ctx.createOscillator();
      bump.type = 'triangle';
      bump.frequency.setValueAtTime(145, stopT);
      bump.frequency.exponentialRampToValueAtTime(62, stopT + 0.065);
      const bg = ctx.createGain();
      bg.gain.setValueAtTime(0.001, stopT);
      bg.gain.linearRampToValueAtTime(vol * (opening ? 0.24 : 0.42), stopT + 0.006);
      bg.gain.exponentialRampToValueAtTime(0.0008, stopT + 0.075);
      bump.connect(bg);
      bg.connect(ctx.destination);
      bump.start(stopT);
      bump.stop(stopT + 0.08);
      if (!opening) latchClick(stopT + 0.012, 1920, 0.3);
      return;
    }

    // 'garage': Electric belt-drive motor hum + timber sectional track rumble!
    const dur = 0.92;
    const motor = ctx.createOscillator();
    motor.type = 'sawtooth';
    motor.frequency.setValueAtTime(opening ? 64 : 74, now);
    motor.frequency.linearRampToValueAtTime(opening ? 84 : 58, now + dur * 0.85);

    const motorLp = ctx.createBiquadFilter();
    motorLp.type = 'lowpass';
    motorLp.frequency.setValueAtTime(240, now);

    const mg = ctx.createGain();
    mg.gain.setValueAtTime(0.001, now);
    mg.gain.linearRampToValueAtTime(vol * 0.26, now + 0.14);
    mg.gain.setValueAtTime(vol * 0.24, now + dur - 0.16);
    mg.gain.exponentialRampToValueAtTime(0.0008, now + dur);

    motor.connect(motorLp);
    motorLp.connect(mg);
    mg.connect(ctx.destination);
    motor.start(now);
    motor.stop(now + dur + 0.02);

    const track = createLongNoise(dur);
    const tbp = ctx.createBiquadFilter();
    tbp.type = 'bandpass';
    tbp.frequency.setValueAtTime(320, now);
    tbp.Q.setValueAtTime(1.5, now);
    const tg = ctx.createGain();
    tg.gain.setValueAtTime(0.001, now);
    tg.gain.linearRampToValueAtTime(vol * 0.28, now + 0.12);
    tg.gain.setValueAtTime(vol * 0.24, now + dur - 0.14);
    tg.gain.exponentialRampToValueAtTime(0.0008, now + dur);
    track.connect(tbp);
    tbp.connect(tg);
    tg.connect(ctx.destination);
    track.start(now);
    track.stop(now + dur + 0.02);

    latchClick(now + dur - 0.05, 520, 0.35);
  }
}
