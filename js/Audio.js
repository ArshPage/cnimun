// Procedural WebAudio sound engine (zero external audio files)
export class SoundEngine {
    constructor() {
        this.ctx = null;
        this.muted = false;
        this.engineOsc = null;
        this.engineOsc2 = null;
        this.engineGain = null;
        this.engineFilter = null;
        this.lastBumpTime = 0;
    }

    init() {
        if (!this.ctx) {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) return;
            this.ctx = new AudioCtx();
        }
        if (this.ctx.state === 'suspended') {
            this.ctx.resume().catch(() => {});
        }
    }

    setMuted(muted) {
        this.muted = muted;
        if (this.engineGain && this.ctx) {
            this.engineGain.gain.setTargetAtTime(muted ? 0 : 0.04, this.ctx.currentTime, 0.05);
        }
        if (muted) {
            this.stopEngine();
        }
    }

    toggleMute() {
        this.setMuted(!this.muted);
        return this.muted;
    }

    startEngine() {
        if (this.muted) return;
        this.init();
        if (!this.ctx || this.engineOsc) return;

        const now = this.ctx.currentTime;
        this.engineOsc = this.ctx.createOscillator();
        this.engineOsc2 = this.ctx.createOscillator();
        this.engineFilter = this.ctx.createBiquadFilter();
        this.engineGain = this.ctx.createGain();

        this.engineOsc.type = 'sawtooth';
        this.engineOsc.frequency.setValueAtTime(55, now);

        this.engineOsc2.type = 'triangle';
        this.engineOsc2.frequency.setValueAtTime(110, now);

        this.engineFilter.type = 'lowpass';
        this.engineFilter.frequency.setValueAtTime(220, now);

        this.engineGain.gain.setValueAtTime(0.001, now);
        this.engineGain.gain.linearRampToValueAtTime(0.045, now + 0.15);

        this.engineOsc.connect(this.engineFilter);
        this.engineOsc2.connect(this.engineFilter);
        this.engineFilter.connect(this.engineGain);
        this.engineGain.connect(this.ctx.destination);

        this.engineOsc.start(now);
        this.engineOsc2.start(now);
    }

    updateEngine(speedRatio) {
        if (!this.ctx || !this.engineOsc || this.muted) return;
        const clamped = Math.max(0, Math.min(1, speedRatio));
        const now = this.ctx.currentTime;
        const baseFreq = 52 + clamped * 118;
        this.engineOsc.frequency.setTargetAtTime(baseFreq, now, 0.06);
        this.engineOsc2.frequency.setTargetAtTime(baseFreq * 2, now, 0.06);
        this.engineFilter.frequency.setTargetAtTime(200 + clamped * 600, now, 0.06);
        this.engineGain.gain.setTargetAtTime(0.03 + clamped * 0.045, now, 0.06);
    }

    stopEngine() {
        if (!this.engineOsc) return;
        try {
            this.engineOsc.stop();
            this.engineOsc2.stop();
            this.engineOsc.disconnect();
            this.engineOsc2.disconnect();
            this.engineFilter.disconnect();
            this.engineGain.disconnect();
        } catch (e) {}
        this.engineOsc = null;
        this.engineOsc2 = null;
        this.engineFilter = null;
        this.engineGain = null;
    }

    playCountdownBeep(isGo = false) {
        if (this.muted) return;
        this.init();
        if (!this.ctx) return;

        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = isGo ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(isGo ? 880 : 440, now);
        if (isGo) {
            osc.frequency.setValueAtTime(1174.66, now + 0.09);
        }

        const dur = isGo ? 0.35 : 0.16;
        gain.gain.setValueAtTime(0.14, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + dur);
    }

    playLapChime() {
        if (this.muted) return;
        this.init();
        if (!this.ctx) return;

        const notes = [523.25, 659.25, 783.99];
        const now = this.ctx.currentTime;
        notes.forEach((freq, idx) => {
            const osc = this.ctx.createOscillator();
            const gain = this.ctx.createGain();
            osc.type = 'sine';
            const t0 = now + idx * 0.07;
            osc.frequency.setValueAtTime(freq, t0);
            gain.gain.setValueAtTime(0.11, t0);
            gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.22);
            osc.connect(gain);
            gain.connect(this.ctx.destination);
            osc.start(t0);
            osc.stop(t0 + 0.23);
        });
    }

    playFinishFanfare() {
        if (this.muted) return;
        this.init();
        if (!this.ctx) return;

        const notes = [523.25, 659.25, 783.99, 1046.5];
        const now = this.ctx.currentTime;
        notes.forEach((freq, idx) => {
            const osc = this.ctx.createOscillator();
            const gain = this.ctx.createGain();
            osc.type = 'triangle';
            const t0 = now + idx * 0.1;
            const dur = idx === notes.length - 1 ? 0.55 : 0.2;
            osc.frequency.setValueAtTime(freq, t0);
            gain.gain.setValueAtTime(0.15, t0);
            gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
            osc.connect(gain);
            gain.connect(this.ctx.destination);
            osc.start(t0);
            osc.stop(t0 + dur + 0.02);
        });
    }

    playBump() {
        if (this.muted) return;
        const nowMs = performance.now();
        if (nowMs - this.lastBumpTime < 180) return;
        this.lastBumpTime = nowMs;

        this.init();
        if (!this.ctx) return;

        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(140, now);
        osc.frequency.exponentialRampToValueAtTime(42, now + 0.12);
        gain.gain.setValueAtTime(0.14, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.14);
    }
}
