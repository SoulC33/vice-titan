// Zero-dependency procedural Web Audio synthesizer for Vice Titan.

export class GameAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private muted = false;
  private masterVol = 0.8;
  private sfxVol = 0.9;
  private ambientVol = 0.75;
  private initialized = false;

  // Continuous loop nodes
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private laserGain: GainNode | null = null;
  private laserOscA: OscillatorNode | null = null;
  private laserOscB: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;
  private sirenOsc: OscillatorNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private lastSplashTime = 0;
  private lastExplosionTime = 0;
  private lastCrashTime = 0;
  private lastBoomTime = 0;
  private lastGunTime = 0;
  private sirenPhase = 0;

  public unlock(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      this.ctx = new AudioCtx();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.52 * this.masterVol;
      this.master.connect(this.ctx.destination);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = this.sfxVol;
      this.sfxGain.connect(this.master);

      this.ambientGain = this.ctx.createGain();
      this.ambientGain.gain.value = this.ambientVol;
      this.ambientGain.connect(this.master);

      // Shared white noise buffer for explosions, wind, water splash, debris
      const len = this.ctx.sampleRate * 2;
      this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      // Wind rush bed
      const windSource = this.ctx.createBufferSource();
      windSource.buffer = this.noiseBuffer;
      windSource.loop = true;
      this.windFilter = this.ctx.createBiquadFilter();
      this.windFilter.type = 'bandpass';
      this.windFilter.frequency.value = 320;
      this.windFilter.Q.value = 0.8;
      this.windGain = this.ctx.createGain();
      this.windGain.gain.value = 0;
      windSource.connect(this.windFilter);
      this.windFilter.connect(this.windGain);
      this.windGain.connect(this.ambientGain);
      windSource.start();

      // Heat vision continuous hum
      this.laserOscA = this.ctx.createOscillator();
      this.laserOscB = this.ctx.createOscillator();
      this.laserOscA.type = 'sawtooth';
      this.laserOscB.type = 'triangle';
      this.laserOscA.frequency.value = 115;
      this.laserOscB.frequency.value = 231;
      const laserFilter = this.ctx.createBiquadFilter();
      laserFilter.type = 'bandpass';
      laserFilter.frequency.value = 920;
      laserFilter.Q.value = 2.0;
      this.laserGain = this.ctx.createGain();
      this.laserGain.gain.value = 0;
      this.laserOscA.connect(laserFilter);
      this.laserOscB.connect(laserFilter);
      laserFilter.connect(this.laserGain);
      this.laserGain.connect(this.sfxGain);
      this.laserOscA.start();
      this.laserOscB.start();

      // Distant police siren bed
      this.sirenOsc = this.ctx.createOscillator();
      this.sirenOsc.type = 'sine';
      this.sirenOsc.frequency.value = 660;
      const sirenFilter = this.ctx.createBiquadFilter();
      sirenFilter.type = 'lowpass';
      sirenFilter.frequency.value = 1400;
      this.sirenGain = this.ctx.createGain();
      this.sirenGain.gain.value = 0;
      this.sirenOsc.connect(sirenFilter);
      sirenFilter.connect(this.sirenGain);
      this.sirenGain.connect(this.ambientGain);
      this.sirenOsc.start();

      this.initialized = true;
    } catch {
      // Audio unavailable
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyVolumes();
  }

  public setVolumes(masterPct: number, sfxPct: number, ambientPct: number): void {
    this.masterVol = Math.max(0, Math.min(1, masterPct / 100));
    this.sfxVol = Math.max(0, Math.min(1, sfxPct / 100));
    this.ambientVol = Math.max(0, Math.min(1, ambientPct / 100));
    this.applyVolumes();
  }

  private applyVolumes(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master?.gain.setTargetAtTime(this.muted ? 0 : 0.52 * this.masterVol, t, 0.03);
    this.sfxGain?.gain.setTargetAtTime(this.sfxVol, t, 0.03);
    this.ambientGain?.gain.setTargetAtTime(this.ambientVol, t, 0.03);
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public updateContinuous(
    dt: number,
    speedRatio: number,
    isFiringLaser: boolean,
    laserHitting: boolean,
    wantedStars: number,
    nearestPoliceDist: number,
    active: boolean,
  ): void {
    if (!this.ctx || !this.initialized) return;
    const t = this.ctx.currentTime;

    if (!active) {
      this.windGain?.gain.setTargetAtTime(0, t, 0.08);
      this.laserGain?.gain.setTargetAtTime(0, t, 0.05);
      this.sirenGain?.gain.setTargetAtTime(0, t, 0.12);
      return;
    }

    // Wind scales smoothly with airspeed
    const clampedSpeed = Math.min(1.5, Math.max(0, speedRatio));
    if (this.windGain && this.windFilter) {
      this.windGain.gain.setTargetAtTime(clampedSpeed * 0.18, t, 0.08);
      this.windFilter.frequency.setTargetAtTime(220 + clampedSpeed * 950, t, 0.08);
    }

    // Heat vision beam
    if (this.laserGain && this.laserOscA && this.laserOscB) {
      const targetVol = isFiringLaser ? (laserHitting ? 0.24 : 0.17) : 0;
      this.laserGain.gain.setTargetAtTime(targetVol, t, 0.03);
      if (isFiringLaser) {
        const wobble = Math.sin(t * 48) * 14 + (laserHitting ? 55 : 0);
        this.laserOscA.frequency.setTargetAtTime(118 + wobble, t, 0.03);
        this.laserOscB.frequency.setTargetAtTime(236 + wobble * 1.4, t, 0.03);
      }
    }

    // Police siren proximity
    if (this.sirenGain && this.sirenOsc) {
      if (wantedStars > 0 && nearestPoliceDist < 170) {
        this.sirenPhase += dt * (wantedStars >= 3 ? 3.2 : 2.1);
        const prox = Math.max(0, 1 - nearestPoliceDist / 170);
        this.sirenGain.gain.setTargetAtTime(prox * prox * 0.095, t, 0.1);
        const freq = 620 + (Math.sin(this.sirenPhase) * 0.5 + 0.5) * 320;
        this.sirenOsc.frequency.setTargetAtTime(freq, t, 0.04);
      } else {
        this.sirenGain.gain.setTargetAtTime(0, t, 0.18);
      }
    }
  }

  public playSonicBoom(): void {
    if (!this.ctx || !this.master || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    if (now - this.lastBoomTime < 0.35) return;
    this.lastBoomTime = now;

    // Deep sub punch
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.38);
    g.gain.setValueAtTime(0.45, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    osc.connect(g);
    g.connect(this.sfxGain ?? this.master);
    osc.start(now);
    osc.stop(now + 0.44);

    // Filtered crack burst
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(1800, now);
    f.frequency.exponentialRampToValueAtTime(140, now + 0.35);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.28, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    n.connect(f);
    f.connect(ng);
    ng.connect(this.sfxGain ?? this.master);
    n.start(now);
    n.stop(now + 0.4);
  }

  public playExplosion(intensity = 1): void {
    if (!this.ctx || !this.master || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    if (now - this.lastExplosionTime < 0.08) return;
    this.lastExplosionTime = now;

    const vol = Math.min(1, 0.25 + intensity * 0.3);

    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(1100 * Math.min(1.4, intensity), now);
    f.frequency.exponentialRampToValueAtTime(90, now + 0.72);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.8);
    n.connect(f);
    f.connect(g);
    g.connect(this.sfxGain ?? this.master);
    n.start(now);
    n.stop(now + 0.85);

    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(98, now);
    osc.frequency.exponentialRampToValueAtTime(24, now + 0.55);
    og.gain.setValueAtTime(vol * 0.9, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
    osc.connect(og);
    og.connect(this.sfxGain ?? this.master);
    osc.start(now);
    osc.stop(now + 0.62);
  }

  public playBuildingCollapse(): void {
    if (!this.ctx || !this.master || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    if (now - this.lastCrashTime < 0.2) return;
    this.lastCrashTime = now;

    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(520, now);
    f.frequency.exponentialRampToValueAtTime(75, now + 1.3);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.55, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.45);
    n.connect(f);
    f.connect(g);
    g.connect(this.sfxGain ?? this.master);
    n.start(now);
    n.stop(now + 1.5);
  }

  public playShockwave(): void {
    if (!this.ctx || !this.master || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.55);
    g.gain.setValueAtTime(0.6, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.58);
    osc.connect(g);
    g.connect(this.sfxGain ?? this.master);
    osc.start(now);
    osc.stop(now + 0.6);

    this.playExplosion(0.95);
  }

  public playSplash(intensity = 0.7): void {
    if (!this.ctx || !this.master || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    if (now - this.lastSplashTime < 0.14) return;
    this.lastSplashTime = now;

    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(650 + intensity * 700, now);
    f.Q.value = 0.6;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(Math.min(0.45, intensity * 0.3), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    n.connect(f);
    f.connect(g);
    g.connect(this.sfxGain ?? this.master);
    n.start(now);
    n.stop(now + 0.48);
  }

  public playPoliceShot(): void {
    if (!this.ctx || !this.master || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    if (now - this.lastGunTime < 0.09) return;
    this.lastGunTime = now;

    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 1900;
    f.Q.value = 1.4;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    n.connect(f);
    f.connect(g);
    g.connect(this.sfxGain ?? this.master);
    n.start(now);
    n.stop(now + 0.09);
  }

  public playRingChime(): void {
    if (!this.ctx || !this.master || this.muted) return;
    const now = this.ctx.currentTime;
    const freqs = [523.25, 659.25, 783.99, 1046.5];
    freqs.forEach((f, idx) => {
      if (!this.ctx || !this.master) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      const t = now + idx * 0.045;
      osc.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.18, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
      osc.connect(g);
      g.connect(this.sfxGain ?? this.master);
      osc.start(t);
      osc.stop(t + 0.36);
    });
  }

  public playFreezeHiss(): void {
    if (!this.ctx || !this.master || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.setValueAtTime(2400, now);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.08, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    n.connect(f);
    f.connect(g);
    g.connect(this.sfxGain ?? this.master);
    n.start(now);
    n.stop(now + 0.14);
  }

  public playJetWhoosh(): void {
    if (!this.ctx || !this.master || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(900, now);
    f.frequency.exponentialRampToValueAtTime(220, now + 0.9);
    f.Q.value = 1.1;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.95);
    n.connect(f);
    f.connect(g);
    g.connect(this.sfxGain ?? this.master);
    n.start(now);
    n.stop(now + 1.0);
  }

  public playPowerup(): void {
    if (!this.ctx || !this.master || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = [440, 554.37, 659.25, 880, 1108.73];
    notes.forEach((freq, i) => {
      if (!this.ctx || !this.master) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      const t = now + i * 0.05;
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.16, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      osc.connect(g);
      g.connect(this.sfxGain ?? this.master);
      osc.start(t);
      osc.stop(t + 0.37);
    });
  }

  public playTornado(): void {
    if (!this.ctx || !this.master || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(260, now);
    f.frequency.exponentialRampToValueAtTime(1150, now + 0.35);
    f.frequency.exponentialRampToValueAtTime(320, now + 0.95);
    f.Q.value = 1.6;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.32, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.0);
    n.connect(f);
    f.connect(g);
    g.connect(this.sfxGain ?? this.master);
    n.start(now);
    n.stop(now + 1.05);
  }

  public playChallengeComplete(): void {
    if (!this.ctx || !this.master || this.muted) return;
    const now = this.ctx.currentTime;
    const chord = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    chord.forEach((freq, i) => {
      if (!this.ctx || !this.master) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      const t = now + i * 0.065;
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.2, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.65);
      osc.connect(g);
      g.connect(this.sfxGain ?? this.master);
      osc.start(t);
      osc.stop(t + 0.68);
    });
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.initialized = false;
  }
}
