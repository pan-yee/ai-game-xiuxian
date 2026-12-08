// Studio Dual-Track Seamless Crossfade Audio Engine (Lyria 3.5 MP3 BGM + Real-Time WebAudio SFX)

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private surfaceEl: HTMLAudioElement | null = null;
  private innerEl: HTMLAudioElement | null = null;
  private bossEl: HTMLAudioElement | null = null;

  private surfaceGain: GainNode | null = null;
  private innerGain: GainNode | null = null;
  private bossGain: GainNode | null = null;
  private masterGain: GainNode | null = null;

  private enabled = false;
  private muted = false;
  private isBossTrack = false;
  private innerBlend = 0; // 0 = Surface Guqin, 1 = Inner Folk-Horror Erhu
  private voiceEls: Partial<Record<'reveal' | 'trick' | 'debt', HTMLAudioElement>> = {};
  private lastVoiceAt = 0;

  public isMuted(): boolean {
    return this.muted;
  }

  public isActive(): boolean {
    return this.enabled && !this.muted;
  }

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.72;
      this.masterGain.connect(this.ctx.destination);

      this.initBgmTracks();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this.enabled = true;
    this.startTracks();
  }

  private initBgmTracks(): void {
    if (!this.ctx || !this.masterGain) return;
    const makeTrack = (src: string, initVol: number): [HTMLAudioElement, GainNode] => {
      const el = new Audio(src);
      el.loop = true;
      el.preload = 'auto';
      el.crossOrigin = 'anonymous';
      const source = this.ctx!.createMediaElementSource(el);
      const gain = this.ctx!.createGain();
      gain.gain.value = initVol;
      source.connect(gain);
      gain.connect(this.masterGain!);
      return [el, gain];
    };

    const audioBase = ((typeof window !== 'undefined' && (window as any).__XIUXIAN_AUDIO_BASE__) || './assets/audio/').replace(/\/?$/, '/');
    [this.surfaceEl, this.surfaceGain] = makeTrack(`${audioBase}bgm_surface.mp3`, 0.42);
    [this.innerEl, this.innerGain] = makeTrack(`${audioBase}bgm_inner.mp3`, 0.0);
    [this.bossEl, this.bossGain] = makeTrack(`${audioBase}bgm_boss.mp3`, 0.0);
  }

  private startTracks(): void {
    const playSafe = (el: HTMLAudioElement | null) => {
      if (!el) return;
      if (el.paused) {
        el.play().catch(() => {});
      }
    };
    playSafe(this.surfaceEl);
    playSafe(this.innerEl);
    playSafe(this.bossEl);
    this.applyBgmVolumes(0.15);
  }

  public toggleMute(): boolean {
    if (!this.enabled) {
      this.muted = false;
      this.unlock();
      return false;
    }
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.72, this.ctx.currentTime, 0.06);
    }
    return this.muted;
  }

  public setAdMuted(forceMute: boolean): void {
    if (!this.masterGain || !this.ctx) return;
    const target = forceMute || this.muted ? 0 : 0.72;
    this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.04);
  }

  /** Smoothly crossfade Surface Guqin <-> Inner Nuo-Opera Horror in 0.15s */
  public setMirrorBlend(blend: number): void {
    const clamped = Math.max(0, Math.min(1, blend));
    if (Math.abs(clamped - this.innerBlend) < 0.02) return;
    this.innerBlend = clamped;
    this.applyBgmVolumes(0.14);
  }

  public setBossMode(isBoss: boolean): void {
    if (this.isBossTrack === isBoss) return;
    this.isBossTrack = isBoss;
    this.applyBgmVolumes(0.45);
  }

  private applyBgmVolumes(tau: number): void {
    if (!this.ctx || !this.surfaceGain || !this.innerGain || !this.bossGain) return;
    const now = this.ctx.currentTime;
    if (this.isBossTrack) {
      this.surfaceGain.gain.setTargetAtTime(0.0, now, tau);
      this.innerGain.gain.setTargetAtTime(this.innerBlend * 0.28, now, tau);
      this.bossGain.gain.setTargetAtTime(0.38 - this.innerBlend * 0.12, now, tau);
    } else {
      this.bossGain.gain.setTargetAtTime(0.0, now, tau);
      this.surfaceGain.gain.setTargetAtTime((1 - this.innerBlend) * 0.42, now, tau);
      this.innerGain.gain.setTargetAtTime(this.innerBlend * 0.46, now, tau);
    }
  }

  // --- Crisp Commercial Procedural WebAudio SFX ---

  public playTileSnap(pitchShift = 0): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const base = 780 * Math.pow(1.06, pitchShift);
    [1, 2.02].forEach((m, i) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = i === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(base * m, now);
      osc.frequency.exponentialRampToValueAtTime(base * m * 0.88, now + 0.11);
      g.gain.setValueAtTime(i === 0 ? 0.22 : 0.1, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.connect(g); g.connect(this.masterGain!);
      osc.start(now); osc.stop(now + 0.13);
    });
  }

  public playRotateTick(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(960, now + 0.06);
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(g); g.connect(this.masterGain);
    osc.start(now); osc.stop(now + 0.08);
  }

  /** Hitstop bronze mirror reveal chime + low subterranean thud */
  public playMirrorReveal(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    // Deep bronze sub impact
    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(125, now);
    sub.frequency.exponentialRampToValueAtTime(42, now + 0.45);
    sg.gain.setValueAtTime(0.38, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
    sub.connect(sg); sg.connect(this.masterGain);
    sub.start(now); sub.stop(now + 0.58);

    // Inharmonic temple bronze bell partials
    [587.3, 1618, 2410].forEach((f, i) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now);
      g.gain.setValueAtTime(0.18 / (i + 1), now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 1.15 - i * 0.22);
      osc.connect(g); g.connect(this.masterGain!);
      osc.start(now); osc.stop(now + 1.2);
    });
    this.playVoice('reveal');
  }

  public playVoice(key: 'reveal' | 'trick' | 'debt'): void {
    if (!this.enabled || this.muted) return;
    const nowMs = Date.now();
    if (nowMs - this.lastVoiceAt < 900) return;
    this.lastVoiceAt = nowMs;
    const audioBase = ((typeof window !== 'undefined' && (window as any).__XIUXIAN_AUDIO_BASE__) || './assets/audio/').replace(/\/?$/, '/');
    const srcMap: Record<'reveal' | 'trick' | 'debt', string> = {
      reveal: `${audioBase}vo_mirror_reveal.wav`,
      trick: `${audioBase}vo_trick_strike.wav`,
      debt: `${audioBase}vo_debt_wiped.wav`,
    };
    let el = this.voiceEls[key];
    if (!el) {
      el = new Audio(srcMap[key]);
      el.volume = 0.85;
      this.voiceEls[key] = el;
    }
    try {
      el.currentTime = 0;
      el.play().catch(() => {});
    } catch {}
  }

  /** Escalating pentatonic qi pulse chain note */
  public playQiHop(hopIndex: number): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const pentatonic = [293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25, 783.99, 880.0];
    const safeIdx = Math.max(0, Math.min(pentatonic.length - 1, Math.floor(Number.isFinite(hopIndex) ? hopIndex : 0)));
    const freq = pentatonic[safeIdx] ?? 440.0;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.15, now + 0.16);
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(g); g.connect(this.masterGain);
    osc.start(now); osc.stop(now + 0.24);
  }

  public playAttackHit(heavy = false, isThunder = false): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    // Filtered noise burst for metallic slash or thunder crack
    const dur = isThunder ? 0.65 : heavy ? 0.3 : 0.18;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * (isThunder ? 0.35 : 0.22)));
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = isThunder ? 'lowpass' : 'bandpass';
    filter.frequency.value = isThunder ? 520 : heavy ? 1100 : 2200;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(isThunder ? 0.55 : heavy ? 0.36 : 0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(filter); filter.connect(g); g.connect(this.masterGain);
    src.start(now);

    // Impact punch sine
    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = isThunder ? 'sawtooth' : 'sine';
    osc.frequency.setValueAtTime(isThunder ? 180 : heavy ? 220 : 340, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.22);
    og.gain.setValueAtTime(heavy || isThunder ? 0.32 : 0.18, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(og); og.connect(this.masterGain);
    osc.start(now); osc.stop(now + 0.26);
  }

  public playCoinJackpot(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    [1318.5, 1760, 2093, 2637].forEach((f, i) => {
      const t = now + i * 0.065;
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.16, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
      osc.connect(g); g.connect(this.masterGain!);
      osc.start(t); osc.stop(t + 0.27);
    });
  }

  public playAscensionChord(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    [293.66, 440.0, 587.33, 880.0].forEach((f, i) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + i * 0.08);
      g.gain.setValueAtTime(0.001, now + i * 0.08);
      g.gain.linearRampToValueAtTime(0.16, now + i * 0.08 + 0.12);
      g.gain.exponentialRampToValueAtTime(0.001, now + 1.5);
      osc.connect(g); g.connect(this.masterGain!);
      osc.start(now + i * 0.08); osc.stop(now + 1.55);
    });
    this.playVoice('debt');
  }

  public playEnemyHit(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.26);
    g.gain.setValueAtTime(0.28, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.connect(g); g.connect(this.masterGain);
    osc.start(now); osc.stop(now + 0.3);
  }
}
