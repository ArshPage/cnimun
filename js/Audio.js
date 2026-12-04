// Procedural WebAudio Engine (per-car engines, drift screech, boost whoosh, bumps, SFX, and synth BGM)
export class SoundEngine {
    constructor() {
        this.ctx = null;
        this.masterGain = null;
        this.sfxGain = null;
        this.musicGain = null;

        this.masterVolume = 0.75;
        this.soundEnabled = true;
        this.musicEnabled = true;
        this.muted = false;

        this.carEngines = []; // up to 4 lightweight engine oscillators
        this.screechGain = null;
        this.screechSource = null;
        this.noiseBuffer = null;

        this.bgmTimer = null;
        this.bgmStep = 0;
        this.lastBumpTime = 0;
    }

    init() {
        if (!this.ctx) {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) return;
            this.ctx = new AudioCtx();

            this.masterGain = this.ctx.createGain();
            this.sfxGain = this.ctx.createGain();
            this.musicGain = this.ctx.createGain();

            this.sfxGain.connect(this.masterGain);
            this.musicGain.connect(this.masterGain);
            this.masterGain.connect(this.ctx.destination);

            this._buildNoiseBuffer();
            this._applyGains();
        }
        if (this.ctx.state === 'suspended') {
            this.ctx.resume().catch(() => {});
        }
    }

    _buildNoiseBuffer() {
        if (!this.ctx) return;
        const sr = this.ctx.sampleRate;
        const buf = this.ctx.createBuffer(1, sr, sr);
        const data = buf.getChannelData(0);
        for (let i = 0; i < sr; i++) data[i] = Math.random() * 2 - 1;
        this.noiseBuffer = buf;
    }

    _applyGains() {
        if (!this.ctx || !this.masterGain) return;
        const now = this.ctx.currentTime;
        const effectiveMaster = this.muted ? 0 : this.masterVolume;
        this.masterGain.gain.setTargetAtTime(effectiveMaster, now, 0.04);
        this.sfxGain.gain.setTargetAtTime(this.soundEnabled ? 1 : 0, now, 0.04);
        this.musicGain.gain.setTargetAtTime(this.musicEnabled ? 0.25 : 0, now, 0.06);
    }

    setMasterVolume(vol) {
        this.masterVolume = Math.max(0, Math.min(1, vol));
        this._applyGains();
    }

    setSoundEnabled(val) {
        this.soundEnabled = !!val;
        this._applyGains();
        if (!this.soundEnabled) this.stopRaceLoops();
    }

    setMusicEnabled(val) {
        this.musicEnabled = !!val;
        this._applyGains();
    }

    toggleMute() {
        this.muted = !this.muted;
        this._applyGains();
        return this.muted;
    }

    startRaceLoops(carCount) {
        this.init();
        if (!this.ctx) return;

        // Per-car engine voices (keep mix gentle & clear for up to 4 cars)
        this.stopRaceLoops();
        const now = this.ctx.currentTime;
        const count = Math.min(4, Math.max(1, carCount));
        for (let i = 0; i < count; i++) {
            const osc = this.ctx.createOscillator();
            const filter = this.ctx.createBiquadFilter();
            const gain = this.ctx.createGain();
            osc.type = i % 2 === 0 ? 'sawtooth' : 'triangle';
            osc.frequency.setValueAtTime(52 + i * 3, now);
            filter.type = 'lowpass';
            filter.frequency.setValueAtTime(220, now);
            gain.gain.setValueAtTime(0.014 / Math.sqrt(count), now);

            osc.connect(filter);
            filter.connect(gain);
            gain.connect(this.sfxGain);
            osc.start(now);
            this.carEngines.push({ osc, filter, gain });
        }

        // Shared tire screech noise loop
        if (this.noiseBuffer) {
            const src = this.ctx.createBufferSource();
            src.buffer = this.noiseBuffer;
            src.loop = true;
            const bp = this.ctx.createBiquadFilter();
            bp.type = 'bandpass';
            bp.frequency.setValueAtTime(1400, now);
            bp.Q.setValueAtTime(4.5, now);
            const g = this.ctx.createGain();
            g.gain.setValueAtTime(0, now);
            src.connect(bp);
            bp.connect(g);
            g.connect(this.sfxGain);
            src.start(now);
            this.screechSource = src;
            this.screechGain = g;
        }

        this._startBGM();
    }

    updateRaceMix(cars, count) {
        if (!this.ctx || !this.carEngines.length) return;
        const now = this.ctx.currentTime;
        let anyDrifting = false;

        for (let i = 0; i < this.carEngines.length && i < count; i++) {
            const car = cars[i];
            const ratio = Math.min(1, Math.abs(car.speed) / Math.max(1, car.spec.topSpeed));
            const base = 48 + i * 2.5 + ratio * 112 + (car.boostTimer > 0 ? 22 : 0);
            const voice = this.carEngines[i];
            voice.osc.frequency.setTargetAtTime(base, now, 0.05);
            voice.filter.frequency.setTargetAtTime(180 + ratio * 520, now, 0.05);
            const vol = (0.015 + ratio * 0.024) / Math.sqrt(this.carEngines.length);
            voice.gain.gain.setTargetAtTime(vol, now, 0.06);
            if (car.drifting && Math.abs(car.speed) > 15) anyDrifting = true;
        }

        if (this.screechGain) {
            this.screechGain.gain.setTargetAtTime(anyDrifting ? 0.055 : 0.0, now, 0.05);
        }
    }

    stopRaceLoops() {
        for (const v of this.carEngines) {
            try { v.osc.stop(); v.osc.disconnect(); v.filter.disconnect(); v.gain.disconnect(); } catch (e) {}
        }
        this.carEngines = [];
        if (this.screechSource) {
            try { this.screechSource.stop(); this.screechSource.disconnect(); } catch (e) {}
            this.screechSource = null;
            this.screechGain = null;
        }
        this._stopBGM();
    }

    _startBGM() {
        this._stopBGM();
        const bassNotes = [110, 110, 146.83, 130.81, 98, 98, 130.81, 146.83];
        const leadNotes = [440, 523.25, 659.25, 587.33, 392, 493.88, 523.25, 659.25];
        this.bgmStep = 0;

        this.bgmTimer = setInterval(() => {
            if (!this.ctx || this.muted || !this.musicEnabled || this.ctx.state !== 'running') return;
            const now = this.ctx.currentTime;
            const step = this.bgmStep++;

            // Driving bass pulse
            const bassOsc = this.ctx.createOscillator();
            const bassGain = this.ctx.createGain();
            bassOsc.type = 'triangle';
            bassOsc.frequency.setValueAtTime(bassNotes[step % bassNotes.length], now);
            bassGain.gain.setValueAtTime(0.14, now);
            bassGain.gain.exponentialRampToValueAtTime(0.001, now + 0.21);
            bassOsc.connect(bassGain);
            bassGain.connect(this.musicGain);
            bassOsc.start(now);
            bassOsc.stop(now + 0.22);

            // Upbeat synth arp every 2nd beat
            if (step % 2 === 0) {
                const leadOsc = this.ctx.createOscillator();
                const leadGain = this.ctx.createGain();
                leadOsc.type = 'sine';
                leadOsc.frequency.setValueAtTime(leadNotes[(step / 2) % leadNotes.length], now);
                leadGain.gain.setValueAtTime(0.09, now);
                leadGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
                leadOsc.connect(leadGain);
                leadGain.connect(this.musicGain);
                leadOsc.start(now);
                leadOsc.stop(now + 0.2);
            }
        }, 235);
    }

    _stopBGM() {
        if (this.bgmTimer) {
            clearInterval(this.bgmTimer);
            this.bgmTimer = null;
        }
    }

    playBoost() {
        if (!this.soundEnabled || this.muted) return;
        this.init();
        if (!this.ctx || !this.noiseBuffer) return;

        const now = this.ctx.currentTime;
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(350, now);
        filter.frequency.exponentialRampToValueAtTime(2200, now + 0.3);
        const gain = this.ctx.createGain();
        gain.gain.setValueAtTime(0.14, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);

        src.connect(filter);
        filter.connect(gain);
        gain.connect(this.sfxGain);
        src.start(now);
        src.stop(now + 0.35);
    }

    playCountdownBeep(isGo = false) {
        if (!this.soundEnabled || this.muted) return;
        this.init();
        if (!this.ctx) return;

        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = isGo ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(isGo ? 880 : 440, now);
        if (isGo) osc.frequency.setValueAtTime(1174.66, now + 0.09);

        const dur = isGo ? 0.36 : 0.16;
        gain.gain.setValueAtTime(0.16, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

        osc.connect(gain);
        gain.connect(this.sfxGain);
        osc.start(now);
        osc.stop(now + dur);
    }

    playLapChime() {
        if (!this.soundEnabled || this.muted) return;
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
            gain.gain.setValueAtTime(0.12, t0);
            gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.22);
            osc.connect(gain);
            gain.connect(this.sfxGain);
            osc.start(t0);
            osc.stop(t0 + 0.23);
        });
    }

    playItemChime() {
        if (!this.soundEnabled || this.muted) return;
        this.init();
        if (!this.ctx) return;

        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(660, now);
        osc.frequency.exponentialRampToValueAtTime(1320, now + 0.14);
        gain.gain.setValueAtTime(0.11, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
        osc.connect(gain);
        gain.connect(this.sfxGain);
        osc.start(now);
        osc.stop(now + 0.17);
    }

    playFinishFanfare() {
        if (!this.soundEnabled || this.muted) return;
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
            gain.gain.setValueAtTime(0.16, t0);
            gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
            osc.connect(gain);
            gain.connect(this.sfxGain);
            osc.start(t0);
            osc.stop(t0 + dur + 0.02);
        });
    }

    playBump(strength = 1) {
        if (!this.soundEnabled || this.muted) return;
        const nowMs = performance.now();
        if (nowMs - this.lastBumpTime < 140) return;
        this.lastBumpTime = nowMs;

        this.init();
        if (!this.ctx) return;

        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(135, now);
        osc.frequency.exponentialRampToValueAtTime(38, now + 0.12);
        const vol = Math.min(0.22, 0.06 + strength * 0.005);
        gain.gain.setValueAtTime(vol, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
        osc.connect(gain);
        gain.connect(this.sfxGain);
        osc.start(now);
        osc.stop(now + 0.14);
    }
}
