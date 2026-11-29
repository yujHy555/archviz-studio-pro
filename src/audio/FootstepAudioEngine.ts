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

  // Elevator Traction Motor & Real MP3 Elevator Music (with smooth fade-in/out!)
  private motorOsc: OscillatorNode | null = null;
  private motorGain: GainNode | null = null;
  private muzakAudioEl: HTMLAudioElement | null = null;
  private muzakFadeTimer: number | null = null;
  private muzakTimer: number | null = null;
  private muzakMaster: GainNode | null = null;
  private muzakPlaying = false;
  private muzakStep = 0;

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

  /** Classic luxury corporate elevator arrival/call brass chime (warm dual-tone bell!). */
  public playElevatorChime(goingUp = true): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const vol = this.volume * 0.9;
    const freqs = goingUp ? [659.25, 880.0] : [880.0, 659.25]; // E5 -> A5 (up) or A5 -> E5 (down)

    freqs.forEach((hz, idx) => {
      const t0 = now + idx * 0.21;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(hz, t0);

      const overtone = ctx.createOscillator();
      overtone.type = 'triangle';
      overtone.frequency.setValueAtTime(hz * 2.0, t0);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0005, t0);
      g.gain.linearRampToValueAtTime(vol * 0.42, t0 + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0006, t0 + 0.78);

      const og = ctx.createGain();
      og.gain.setValueAtTime(0.0005, t0);
      og.gain.linearRampToValueAtTime(vol * 0.09, t0 + 0.006);
      og.gain.exponentialRampToValueAtTime(0.0005, t0 + 0.34);

      osc.connect(g);
      overtone.connect(og);
      g.connect(ctx.destination);
      og.connect(ctx.destination);
      osc.start(t0);
      overtone.start(t0);
      osc.stop(t0 + 0.82);
      overtone.stop(t0 + 0.38);
    });
  }

  /** Crisp glass-panel capacitive elevator floor button chime. */
  public playElevatorButtonBeep(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1174.66, now); // D6
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0005, now);
    g.gain.linearRampToValueAtTime(this.volume * 0.28, now + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0006, now + 0.14);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  /** Authentic luxury bi-parting elevator door pneumatic glide + cushioned magnetic stop. */
  public playElevatorDoorSound(opening: boolean): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const vol = this.volume * 0.95;
    const dur = 0.72;

    // Subtle actuator servo tone
    const servo = ctx.createOscillator();
    servo.type = 'triangle';
    servo.frequency.setValueAtTime(opening ? 145 : 178, now);
    servo.frequency.linearRampToValueAtTime(opening ? 195 : 118, now + dur * 0.85);
    const slp = ctx.createBiquadFilter();
    slp.type = 'lowpass';
    slp.frequency.setValueAtTime(340, now);
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.0008, now);
    sg.gain.linearRampToValueAtTime(vol * 0.14, now + 0.08);
    sg.gain.setValueAtTime(vol * 0.12, now + dur - 0.14);
    sg.gain.exponentialRampToValueAtTime(0.0006, now + dur);
    servo.connect(slp);
    slp.connect(sg);
    sg.connect(ctx.destination);
    servo.start(now);
    servo.stop(now + dur + 0.02);

    // Brushed stainless door track pneumatic whoosh
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(opening ? 620 : 940, now);
    bp.frequency.exponentialRampToValueAtTime(opening ? 1150 : 480, now + dur);
    bp.Q.setValueAtTime(2.2, now);

    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0008, now);
    ng.gain.linearRampToValueAtTime(vol * 0.24, now + 0.09);
    ng.gain.exponentialRampToValueAtTime(0.0006, now + dur);
    src.connect(bp);
    bp.connect(ng);
    ng.connect(ctx.destination);
    src.start(now);
    src.stop(now + dur + 0.02);

    // Soft cushioned rubber bumper lock at end of travel
    const stopT = now + dur - 0.07;
    const thump = ctx.createOscillator();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(opening ? 115 : 88, stopT);
    thump.frequency.exponentialRampToValueAtTime(38, stopT + 0.09);
    const tg = ctx.createGain();
    tg.gain.setValueAtTime(0.0008, stopT);
    tg.gain.linearRampToValueAtTime(vol * 0.34, stopT + 0.008);
    tg.gain.exponentialRampToValueAtTime(0.0006, stopT + 0.1);
    thump.connect(tg);
    tg.connect(ctx.destination);
    thump.start(stopT);
    thump.stop(stopT + 0.11);
  }

  /** Smooth electric traction inverter hum while the elevator cabin is traveling between storeys. */
  public setElevatorMotorActive(active: boolean): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    if (active) {
      if (this.motorOsc) return;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(62, now);
      osc.frequency.linearRampToValueAtTime(98, now + 0.65);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(190, now);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0008, now);
      g.gain.linearRampToValueAtTime(this.volume * 0.16, now + 0.35);

      osc.connect(lp);
      lp.connect(g);
      g.connect(ctx.destination);
      osc.start(now);

      this.motorOsc = osc;
      this.motorGain = g;
    } else if (this.motorOsc && this.motorGain) {
      const osc = this.motorOsc;
      const g = this.motorGain;
      this.motorOsc = null;
      this.motorGain = null;
      try {
        osc.frequency.linearRampToValueAtTime(52, now + 0.32);
        g.gain.cancelScheduledValues(now);
        g.gain.setValueAtTime(Math.max(0.001, g.gain.value), now);
        g.gain.exponentialRampToValueAtTime(0.0005, now + 0.35);
        osc.stop(now + 0.38);
      } catch {
        // ignore already stopped
      }
    }
  }

  /**
   * Plays the user's real custom elevator music (`/assets/audio/elevator_music.mp3`) on smooth loop
   * with gentle fade-in on boarding & fade-out on exit (falls back to procedural lounge muzak only if unavailable).
   */
  public setElevatorMusicPlaying(playing: boolean): void {
    if (playing === this.muzakPlaying) return;
    this.muzakPlaying = playing;

    if (this.muzakFadeTimer !== null) {
      window.clearInterval(this.muzakFadeTimer);
      this.muzakFadeTimer = null;
    }

    if (!playing) {
      // Smoothly fade out MP3 elevator music over ~450ms!
      if (this.muzakAudioEl) {
        const el = this.muzakAudioEl;
        this.muzakFadeTimer = window.setInterval(() => {
          const nextVol = Math.max(0, el.volume - 0.045);
          el.volume = nextVol;
          if (nextVol <= 0.005) {
            el.pause();
            if (this.muzakFadeTimer !== null) {
              window.clearInterval(this.muzakFadeTimer);
              this.muzakFadeTimer = null;
            }
          }
        }, 35);
      }
      if (this.muzakTimer !== null) {
        window.clearInterval(this.muzakTimer);
        this.muzakTimer = null;
      }
      if (this.muzakMaster && this.ctx) {
        const now = this.ctx.currentTime;
        try {
          this.muzakMaster.gain.cancelScheduledValues(now);
          this.muzakMaster.gain.setValueAtTime(Math.max(0.001, this.muzakMaster.gain.value), now);
          this.muzakMaster.gain.exponentialRampToValueAtTime(0.0004, now + 0.45);
        } catch {
          // ignore
        }
      }
      return;
    }

    if (this.muted) {
      this.muzakPlaying = false;
      return;
    }

    // Play the user's real `/assets/audio/elevator_music.mp3` with warm smooth fade-in!
    try {
      if (!this.muzakAudioEl) {
        this.muzakAudioEl = new Audio('/assets/audio/elevator_music.mp3');
        this.muzakAudioEl.loop = true;
        this.muzakAudioEl.preload = 'auto';
        this.muzakAudioEl.volume = 0;
      }
      const el = this.muzakAudioEl;
      const targetVol = Math.max(0.12, Math.min(0.65, this.volume * 1.1));
      const playPromise = el.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise
          .then(() => {
            if (!this.muzakPlaying) {
              el.pause();
              return;
            }
            this.muzakFadeTimer = window.setInterval(() => {
              if (!this.muzakPlaying) {
                if (this.muzakFadeTimer !== null) {
                  window.clearInterval(this.muzakFadeTimer);
                  this.muzakFadeTimer = null;
                }
                return;
              }
              const nextVol = Math.min(targetVol, el.volume + 0.04);
              el.volume = nextVol;
              if (nextVol >= targetVol - 0.005 && this.muzakFadeTimer !== null) {
                window.clearInterval(this.muzakFadeTimer);
                this.muzakFadeTimer = null;
              }
            }, 40);
          })
          .catch(() => {
            // Graceful fallback to procedural synth muzak if MP3 decode/playback fails
            this.startProceduralFallbackMuzak();
          });
      }
      return;
    } catch {
      this.startProceduralFallbackMuzak();
    }
  }

  private startProceduralFallbackMuzak(): void {
    const ctx = this.ensureContext();
    if (!ctx) {
      this.muzakPlaying = false;
      return;
    }

    if (!this.muzakMaster) {
      this.muzakMaster = ctx.createGain();
      this.muzakMaster.gain.setValueAtTime(0.0005, ctx.currentTime);
      this.muzakMaster.connect(ctx.destination);
    }
    const now = ctx.currentTime;
    this.muzakMaster.gain.cancelScheduledValues(now);
    this.muzakMaster.gain.setValueAtTime(Math.max(0.0005, this.muzakMaster.gain.value), now);
    this.muzakMaster.gain.linearRampToValueAtTime(this.volume * 0.42, now + 0.55);

    // Classic Lounge Bossanova II-V-I Progression: Fmaj7 -> Em7 -> Dm7 -> Cmaj7 (Rhodes + Bass + Melody)
    const chords: number[][] = [
      [349.23, 440.0, 523.25, 659.25], // Fmaj7
      [329.63, 392.0, 493.88, 587.33], // Em7
      [293.66, 349.23, 440.0, 523.25], // Dm7
      [261.63, 329.63, 392.0, 493.88], // Cmaj7
    ];
    const bassNotes = [174.61, 164.81, 146.83, 130.81];
    const melodySeq = [659.25, 783.99, 698.46, 659.25, 587.33, 659.25, 523.25, 587.33];

    const playBeat = () => {
      if (!this.muzakPlaying || !this.ctx || !this.muzakMaster) return;
      const t = this.ctx.currentTime + 0.02;
      const bar = Math.floor(this.muzakStep / 4) % chords.length;
      const beatInBar = this.muzakStep % 4;
      const chord = chords[bar];

      // Bossanova Rhodes chord hits on beats 0 and 2 (syncopated lounge feel)
      if (beatInBar === 0 || beatInBar === 2) {
        chord.forEach((hz, idx) => {
          const osc = this.ctx!.createOscillator();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(hz, t + idx * 0.014);
          const g = this.ctx!.createGain();
          g.gain.setValueAtTime(0.0005, t + idx * 0.014);
          g.gain.linearRampToValueAtTime(0.11, t + idx * 0.014 + 0.03);
          g.gain.exponentialRampToValueAtTime(0.0008, t + idx * 0.014 + 0.92);
          osc.connect(g);
          g.connect(this.muzakMaster!);
          osc.start(t + idx * 0.014);
          osc.stop(t + idx * 0.014 + 0.96);
        });
      }

      // Warm mellow upright bass on beats 0 and 3
      if (beatInBar === 0 || beatInBar === 3) {
        const bOsc = this.ctx.createOscillator();
        bOsc.type = 'triangle';
        bOsc.frequency.setValueAtTime(beatInBar === 0 ? bassNotes[bar] : bassNotes[bar] * 1.498, t);
        const blp = this.ctx.createBiquadFilter();
        blp.type = 'lowpass';
        blp.frequency.setValueAtTime(320, t);
        const bg = this.ctx.createGain();
        bg.gain.setValueAtTime(0.0005, t);
        bg.gain.linearRampToValueAtTime(0.18, t + 0.02);
        bg.gain.exponentialRampToValueAtTime(0.0008, t + 0.52);
        bOsc.connect(blp);
        blp.connect(bg);
        bg.connect(this.muzakMaster);
        bOsc.start(t);
        bOsc.stop(t + 0.56);
      }

      // Gentle lounge vibraphone melody note
      if (beatInBar === 1 || beatInBar === 3) {
        const mHz = melodySeq[this.muzakStep % melodySeq.length];
        const mOsc = this.ctx.createOscillator();
        mOsc.type = 'sine';
        mOsc.frequency.setValueAtTime(mHz, t);
        const mg = this.ctx.createGain();
        mg.gain.setValueAtTime(0.0005, t);
        mg.gain.linearRampToValueAtTime(0.09, t + 0.018);
        mg.gain.exponentialRampToValueAtTime(0.0006, t + 0.65);
        mOsc.connect(mg);
        mg.connect(this.muzakMaster);
        mOsc.start(t);
        mOsc.stop(t + 0.7);
      }

      // Subtle bossanova brushed shaker tick
      if (this.noiseBuffer) {
        const ns = this.ctx.createBufferSource();
        ns.buffer = this.noiseBuffer;
        const hp = this.ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.setValueAtTime(5200, t);
        const sg = this.ctx.createGain();
        sg.gain.setValueAtTime(0.0004, t);
        sg.gain.linearRampToValueAtTime(beatInBar % 2 === 0 ? 0.045 : 0.028, t + 0.006);
        sg.gain.exponentialRampToValueAtTime(0.0004, t + 0.06);
        ns.connect(hp);
        hp.connect(sg);
        sg.connect(this.muzakMaster);
        ns.start(t);
        ns.stop(t + 0.07);
      }

      this.muzakStep++;
    };

    playBeat();
    this.muzakTimer = window.setInterval(playBeat, 440);
  }

  /** Master Global Audio Mute/Unmute (instantly silences footsteps, doors, TVs, elevator motor & music!). */
  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) {
      if (this.muzakAudioEl && !this.muzakAudioEl.paused) {
        this.muzakAudioEl.pause();
      }
      if (this.motorGain && this.ctx) {
        this.motorGain.gain.setValueAtTime(0.0001, this.ctx.currentTime);
      }
      if (this.muzakMaster && this.ctx) {
        this.muzakMaster.gain.setValueAtTime(0.0001, this.ctx.currentTime);
      }
    } else if (this.muzakPlaying && this.muzakAudioEl) {
      this.muzakAudioEl.volume = Math.min(0.45, Math.max(0.18, this.volume * 0.72));
      void this.muzakAudioEl.play().catch(() => {});
    }
  }

  /** Crisp 4K Smart OLED TV power relay click + warm harmonic startup/shutdown chime. */
  public playTvPowerSound(turningOn: boolean): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const vol = this.volume * 0.85;

    // Subtle internal power-supply relay click
    const click = ctx.createOscillator();
    click.type = 'square';
    click.frequency.setValueAtTime(turningOn ? 1850 : 1240, now);
    click.frequency.exponentialRampToValueAtTime(420, now + 0.018);
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(0.0005, now);
    cg.gain.linearRampToValueAtTime(vol * 0.16, now + 0.002);
    cg.gain.exponentialRampToValueAtTime(0.0005, now + 0.022);
    click.connect(cg);
    cg.connect(ctx.destination);
    click.start(now);
    click.stop(now + 0.026);

    // Warm ascending (ON) or soft descending (OFF) OLED chime
    const notes = turningOn ? [523.25, 659.25, 783.99] : [659.25, 440.0];
    notes.forEach((hz, idx) => {
      const t0 = now + 0.02 + idx * 0.075;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(hz, t0);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0005, t0);
      g.gain.linearRampToValueAtTime(vol * 0.24, t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0005, t0 + 0.28);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.30);
    });
  }
}
