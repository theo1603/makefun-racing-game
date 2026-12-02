// audio.js — all sound is synthesised with WebAudio: no audio files, no network.
// Engine: two detuned oscillators whose pitch follows speed. Skid: looped noise
// through a band-pass filter, louder the more the car slides. Beeps and a short
// finish arpeggio are plain oscillator envelopes. Everything is guarded so the
// game still runs (silently) where audio is unavailable, e.g. headless Chrome.

export class SoundBank {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.engineOsc = null;
    this.engineOsc2 = null;
    this.engineGain = null;
    this.skidGain = null;
    this.muted = false;
    this.started = false;
  }

  /** Call from a user gesture (key/click) — browsers only allow audio after one. */
  unlock() {
    if (this.started) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);

      // Engine: sawtooth + square an octave up, quiet, always running.
      this.engineOsc = this.ctx.createOscillator();
      this.engineOsc.type = 'sawtooth';
      this.engineOsc.frequency.value = 60;
      this.engineOsc2 = this.ctx.createOscillator();
      this.engineOsc2.type = 'square';
      this.engineOsc2.frequency.value = 120;
      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0.0;
      const engineFilter = this.ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 900;
      this.engineOsc.connect(engineFilter);
      this.engineOsc2.connect(engineFilter);
      engineFilter.connect(this.engineGain);
      this.engineGain.connect(this.master);
      this.engineOsc.start();
      this.engineOsc2.start();

      // Skid: a looping noise buffer through a band-pass.
      const len = this.ctx.sampleRate;
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      const noise = this.ctx.createBufferSource();
      noise.buffer = buf; noise.loop = true;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = 800; bp.Q.value = 0.8;
      this.skidGain = this.ctx.createGain();
      this.skidGain.gain.value = 0;
      noise.connect(bp); bp.connect(this.skidGain); this.skidGain.connect(this.master);
      noise.start();

      this.started = true;
    } catch {
      this.ctx = null; // no audio device — the game plays on silently
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master && this.ctx) this.master.gain.value = this.muted ? 0 : 0.5;
    return this.muted;
  }

  /** Continuous engine/skid levels, called every frame while racing. */
  update(speedRatio, slipRatio, racing) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const target = racing ? 0.05 + speedRatio * 0.09 : 0;
    this.engineGain.gain.setTargetAtTime(target, t, 0.08);
    const freq = 55 + speedRatio * 165;
    this.engineOsc.frequency.setTargetAtTime(freq, t, 0.05);
    this.engineOsc2.frequency.setTargetAtTime(freq * 2.02, t, 0.05);
    this.skidGain.gain.setTargetAtTime(racing ? Math.min(0.16, slipRatio * 0.2) : 0, t, 0.06);
  }

  beep(freq = 440, dur = 0.14, vol = 0.25) {
    if (!this.ctx || this.muted) return;
    try {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'square'; o.frequency.value = freq;
      g.gain.setValueAtTime(vol, this.ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + dur);
      o.connect(g); g.connect(this.master);
      o.start(); o.stop(this.ctx.currentTime + dur);
    } catch { /* ignore */ }
  }

  countdownBeep(final) {
    this.beep(final ? 880 : 440, final ? 0.4 : 0.14, final ? 0.35 : 0.25);
  }

  /** Little three-note fanfare when the player finishes. */
  fanfare() {
    if (!this.ctx || this.muted) return;
    [523, 659, 784, 1047].forEach((f, i) => {
      setTimeout(() => this.beep(f, 0.3, 0.3), i * 130);
    });
  }
}
