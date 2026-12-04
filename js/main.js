import { COLOR_PALETTE, CAR_TYPE_KEYS, TUNING } from './config.js';
import { getTrackById } from './tracks.js';
import { AssetManager } from './AssetManager.js?v=5';
import { SoundEngine } from './Audio.js?v=5';
import { Track } from './Track.js?v=5';
import { Car, resolveCarCollisions } from './Car.js?v=5';
import { AirConsoleHost } from './network.js';
import { InputManager } from './input.js';
import { SceneRenderer, computeViewportRects } from './renderer.js';
import { HudManager } from './hud.js';

const BOT_SKILLS = { easy: 0.72, normal: 0.86, hard: 0.96 };

class Game {
    constructor() {
        this.canvas = document.getElementById('gameCanvas');
        this.assets = new AssetManager();
        this.sound = new SoundEngine();
        this.input = new InputManager();
        this.renderer = new SceneRenderer(this.canvas);
        this.hud = new HudManager({
            onStart: () => this.startCountdown(),
            onForceStart: () => this.startCountdown(),
            onRestart: () => this.startCountdown(),
            onBackToLobby: () => this.showLobby(),
            onTogglePause: (s) => this.togglePause(s),
            onToggleMute: () => {
                this.sound.init();
                return this.sound.toggleMute();
            },
            onModeChange: (n) => this.setPlayerMode(n),
            onTrackChange: (id) => this.loadTrack(id),
            onBotsChange: () => this._refreshLobbyUI(),
            onSettingsChange: (cfg) => this.applySettings(cfg),
        });

        this.targetPlayers = 3;
        this.totalLaps = 3;
        this.state = 'loading';
        this.paused = false;
        this.pauseStartMs = 0;
        this.raceStartMs = 0;
        this.cdTimer = 0;
        this.cdValue = 3;
        this.accumDt = 0;
        this.lastFrameMs = performance.now();
        this.lastTelemetryMs = 0;
        this.lastStateBroadcastMs = 0;
        this.wakeLock = null;

        // FPS tracking
        this.fpsFrames = 0;
        this.fpsAccumSec = 0;
        this.currentFps = 60;
        this.avgFrameMs = 16.6;

        this.track = null;
        this.currentTrackDef = getTrackById('daylight_gp');
        this.cars = [];
        this.players = [];

        this.defaultColors = ['#e83030', '#3080e8', '#2ecc71', '#f39c12'];
        this.defaultNames = ['Player 1', 'Player 2', 'Player 3', 'Player 4'];

        window.addEventListener('resize', () => this._handleResize());
        window.addEventListener('keydown', (e) => {
            if (e.code === 'Escape' && (this.state === 'racing' || this.state === 'countdown')) {
                this.togglePause();
            } else if (e.code === 'F3') {
                e.preventDefault();
                this.hud.toggleDebugPanel();
            }
        });
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') this._requestWakeLock();
        });

        this._boot();
    }

    async _boot() {
        try {
            await this.assets.preloadAll((done, total, key) => {
                this.hud.setLoadingProgress(done, total, key);
            });

            this._initPlayersAndCars();
            this._restoreSavedSlots();
            const savedOpts = this._loadLobbyOpts();
            if (savedOpts) this.hud.setLobbySelections(savedOpts);

            this.loadTrack(savedOpts?.trackId || this.currentTrackDef.id);
            this.setPlayerMode(savedOpts?.players || 3);

            try {
                this.network = new AirConsoleHost({
                    onRoomReady: (code) => this.hud.setRoomInfo(code),
                    onNetworkError: (err) => this.hud.setRoomInfo(this.network?.roomCode || '----', `⚠️ Signaling error (${err}).`),
                    onPlayerRegister: (conn, data) => this._registerPlayer(conn, data),
                    onPlayerInput: (slot, inp) => {
                        if (this.players[slot]) this.players[slot].input = inp;
                    },
                    onPlayerPing: (slot, rtt) => {
                        if (this.players[slot]) {
                            this.players[slot].ping = rtt;
                            if (this.state === 'menu') this._refreshLobbyUI();
                        }
                    },
                    onPlayerDisconnect: (slot, conn) => this._handleDisconnect(slot, conn),
                    onPlayerLeave: (slot, conn) => this._handleLeave(slot, conn),
                    onLeaderAction: (action) => this._handleLeaderAction(action),
                });
            } catch (netErr) {
                console.warn('AirConsoleHost init failed:', netErr);
                this.hud.setRoomInfo('OFFLINE', '⚠️ PeerJS unavailable — use Keyboard / Bots.');
            }

            this.state = 'menu';
            window.__CNIMUN_BOOTED = true;
            this.hud.hideLoadingAndShowLobby();
            this._requestWakeLock();

            this.lastFrameMs = performance.now();
            requestAnimationFrame((t) => this._loop(t));
        } catch (err) {
            console.error('Game boot failed:', err);
            if (typeof window.__cnimunBootError === 'function') {
                window.__cnimunBootError(err?.message || String(err));
            }
        }
    }

    async _requestWakeLock() {
        if (!('wakeLock' in navigator)) return;
        try { this.wakeLock = await navigator.wakeLock.request('screen'); } catch (e) {}
    }

    _initPlayersAndCars() {
        for (let i = 0; i < 4; i++) {
            const carType = CAR_TYPE_KEYS[i % CAR_TYPE_KEYS.length];
            const car = new Car(this.renderer.scene, this.defaultColors[i], `P${i + 1}`, this.assets, carType);
            car.respawnLateral = (i - 1.5) * 2.2;
            car.onWallImpact = (impact) => {
                this.sound.playBump(impact);
                this.renderer.triggerShake(i, Math.min(0.8, impact * 0.018));
                if (this.network) {
                    this.network.sendToSlot(i, { type: 'vibrate', pattern: Math.min(180, Math.round(impact * 4)) });
                }
            };
            car.onBoostStart = () => this.sound.playBoost();
            car.onItemPickup = () => this.sound.playItemChime();

            this.cars.push(car);
            this.players.push({
                slotIndex: i,
                playerId: null,
                name: this.defaultNames[i],
                color: this.defaultColors[i],
                carType,
                isConnected: false,
                conn: null,
                ping: 0,
                input: { forward: false, backward: false, left: false, right: false, drift: false, respawn: false, steer: 0 },
            });
        }
    }

    _saveSlots() {
        try {
            const payload = this.players.map(p => ({
                playerId: p.playerId,
                name: p.name,
                color: p.color,
                carType: p.carType,
            }));
            sessionStorage.setItem('cnimun_host_slots', JSON.stringify({ ts: Date.now(), slots: payload }));
        } catch (e) {}
    }

    _restoreSavedSlots() {
        try {
            const raw = sessionStorage.getItem('cnimun_host_slots');
            if (!raw) return;
            const parsed = JSON.parse(raw);
            if (!parsed || Date.now() - parsed.ts > 60000 || !Array.isArray(parsed.slots)) return;

            parsed.slots.forEach((s, i) => {
                if (s && s.playerId && this.players[i]) {
                    const p = this.players[i];
                    p.playerId = s.playerId;
                    p.name = s.name;
                    p.color = s.color;
                    p.carType = s.carType;
                    p.isConnected = false;
                    this.cars[i].setCarType(s.carType);
                    this.cars[i].setColor(s.color);
                    this.cars[i].setName(s.name);
                }
            });

            // Release any restored slot whose phone didn't return within 15s
            setTimeout(() => {
                let changed = false;
                for (let i = 0; i < this.players.length; i++) {
                    const p = this.players[i];
                    if (this.state === 'menu' && p.playerId && !p.isConnected) {
                        p.playerId = null;
                        p.name = this.defaultNames[i];
                        p.color = this.defaultColors[i];
                        this.cars[i].setColor(p.color);
                        this.cars[i].setName(`P${i + 1}`);
                        changed = true;
                    }
                }
                if (changed) this._refreshLobbyUI();
            }, 15000);
        } catch (e) {}
    }

    _saveLobbyOpts() {
        try {
            sessionStorage.setItem('cnimun_host_lobby_opts', JSON.stringify({
                players: this.targetPlayers,
                trackId: this.currentTrackDef.id,
                laps: this.hud.getSelectedLaps(),
                bots: this.hud.getBotDifficulty(),
                catchup: this.hud.isCatchupEnabled(),
            }));
        } catch (e) {}
    }

    _loadLobbyOpts() {
        try {
            const raw = sessionStorage.getItem('cnimun_host_lobby_opts');
            return raw ? JSON.parse(raw) : null;
        } catch (e) {
            return null;
        }
    }

    loadTrack(trackId) {
        if (this.track) {
            this.track.dispose();
            this.track = null;
        }
        this.currentTrackDef = getTrackById(trackId);
        this.renderer.applyTheme(this.currentTrackDef);
        const tier = this.renderer.qualityTier;
        const density = tier === 'low' ? 0.45 : tier === 'medium' ? 0.8 : 1.0;
        this.track = new Track(this.renderer.scene, this.currentTrackDef, this.assets, { treeDensity: density });
        this._resetCarsToGrid();
        this._saveLobbyOpts();
    }

    setPlayerMode(count) {
        this.targetPlayers = count;
        for (let i = 0; i < 4; i++) {
            this.cars[i].active = i < count;
            this.cars[i].mesh.visible = i < count;
        }
        this._resetCarsToGrid();
        this._refreshLobbyUI();
        this._saveLobbyOpts();
    }

    applySettings(cfg) {
        if (typeof cfg.volume === 'number') this.sound.setMasterVolume(cfg.volume);
        if (typeof cfg.sound === 'boolean') this.sound.setSoundEnabled(cfg.sound);
        if (typeof cfg.music === 'boolean') this.sound.setMusicEnabled(cfg.music);
        if (cfg.quality && cfg.quality !== this.renderer.qualityTier) {
            this.renderer.applyQuality(cfg.quality);
            if (this.state === 'menu') {
                this.loadTrack(this.currentTrackDef.id);
            }
        }
    }

    /* ═══════════════ NETWORK REGISTRATION & RECONNECT ═══════════════ */
    _dedupeName(rawName, ignoreSlot) {
        const used = new Set();
        for (let i = 0; i < this.targetPlayers; i++) {
            if (i !== ignoreSlot && (this.players[i].isConnected || this.players[i].playerId)) {
                used.add(this.players[i].name.toLowerCase());
            }
        }
        if (!used.has(rawName.toLowerCase())) return rawName;
        let n = 2;
        while (used.has(`${rawName} (${n})`.toLowerCase())) n++;
        return `${rawName} (${n})`;
    }

    _dedupeColor(hex, ignoreSlot) {
        const used = new Set();
        for (let i = 0; i < this.targetPlayers; i++) {
            if (i !== ignoreSlot && (this.players[i].isConnected || this.players[i].playerId)) {
                used.add(this.players[i].color.toLowerCase());
            }
        }
        if (!used.has(hex.toLowerCase())) return hex;
        for (const c of COLOR_PALETTE) {
            if (!used.has(c.toLowerCase())) return c;
        }
        return hex;
    }

    _registerPlayer(conn, data) {
        // 1. Reconnect to reserved slot if same playerId
        for (let i = 0; i < this.targetPlayers; i++) {
            const p = this.players[i];
            if (p.playerId === data.playerId) {
                p.isConnected = true;
                p.conn = conn;
                p.input = { forward: false, backward: false, left: false, right: false, drift: false, respawn: false, steer: 0 };
                this._refreshLobbyUI();
                return {
                    ok: true,
                    slotIndex: i,
                    name: p.name,
                    color: p.color,
                    carType: p.carType,
                    reconnected: true,
                    gameState: this.state,
                };
            }
        }

        // 1b. Mid-race reconnect if player closed & reopened tab (match disconnected slot by name, or sole disconnected slot)
        if (this.state !== 'menu') {
            const disconnected = [];
            for (let i = 0; i < this.targetPlayers; i++) {
                const p = this.players[i];
                if (!p.isConnected && !this.cars[i].isBot && p.playerId) {
                    disconnected.push(i);
                }
            }
            let reclaimIdx = disconnected.find(i => this.players[i].name.toLowerCase() === data.name.toLowerCase());
            if (reclaimIdx === undefined && disconnected.length === 1) {
                reclaimIdx = disconnected[0];
            }
            if (reclaimIdx !== undefined) {
                const p = this.players[reclaimIdx];
                p.playerId = data.playerId;
                p.isConnected = true;
                p.conn = conn;
                p.input = { forward: false, backward: false, left: false, right: false, drift: false, respawn: false, steer: 0 };
                this._refreshLobbyUI();
                return {
                    ok: true,
                    slotIndex: reclaimIdx,
                    name: p.name,
                    color: p.color,
                    carType: p.carType,
                    reconnected: true,
                    gameState: this.state,
                };
            }
        }

        // 2. If race is already running and no open human slot, offer spectator wait
        if (this.state !== 'menu') {
            return {
                ok: false,
                spectator: true,
                reason: 'Race in progress! Wait for the next race or watch the TV screen.',
            };
        }

        // 3. Assign first open slot in lobby
        for (let i = 0; i < this.targetPlayers; i++) {
            const p = this.players[i];
            if (!p.isConnected && !p.playerId) {
                const cleanName = this._dedupeName(data.name, i);
                const cleanColor = this._dedupeColor(data.color, i);
                const carType = data.carType || p.carType;

                p.isConnected = true;
                p.playerId = data.playerId;
                p.conn = conn;
                p.name = cleanName;
                p.color = cleanColor;
                p.carType = carType;
                p.input = { forward: false, backward: false, left: false, right: false, drift: false, respawn: false, steer: 0 };

                this.cars[i].setCarType(carType);
                this.cars[i].setColor(cleanColor);
                this.cars[i].setName(cleanName);
                this.cars[i].isBot = false;

                this._refreshLobbyUI();
                return {
                    ok: true,
                    slotIndex: i,
                    name: cleanName,
                    color: cleanColor,
                    carType,
                    reconnected: false,
                    gameState: this.state,
                };
            }
        }

        return { ok: false, spectator: false, reason: `Room is full (${this.targetPlayers}/${this.targetPlayers} players joined).` };
    }

    _handleDisconnect(slot, conn) {
        const p = this.players[slot];
        if (!p || (conn && p.conn && p.conn !== conn)) return;
        p.isConnected = false;
        p.conn = null;
        p.input = { forward: false, backward: false, left: false, right: false, drift: false, respawn: false, steer: 0 };

        if (this.state === 'menu') {
            p.playerId = null;
            p.name = this.defaultNames[slot];
            p.color = this.defaultColors[slot];
            this.cars[slot].setColor(p.color);
            this.cars[slot].setName(`P${slot + 1}`);
        }
        this._refreshLobbyUI();
    }

    _handleLeave(slot, conn) {
        const p = this.players[slot];
        if (!p || (conn && p.conn && p.conn !== conn)) return;
        p.isConnected = false;
        p.conn = null;
        p.playerId = null;
        p.name = this.defaultNames[slot];
        p.color = this.defaultColors[slot];
        p.input = { forward: false, backward: false, left: false, right: false, drift: false, respawn: false, steer: 0 };
        this.cars[slot].setColor(p.color);
        this.cars[slot].setName(`P${slot + 1}`);
        this._refreshLobbyUI();
    }

    _handleLeaderAction(action) {
        if (action === 'start' && this.state === 'menu') {
            if (!this.hud.$.startBtn.disabled || this.hud.getBotDifficulty() !== 'off') {
                this.startCountdown();
            }
        } else if (action === 'restart' && (this.state === 'finished' || this.paused)) {
            this.togglePause(false);
            this.startCountdown();
        } else if (action === 'lobby' && (this.state === 'finished' || this.paused || this.state === 'racing')) {
            this.togglePause(false);
            this.showLobby();
        } else if (action === 'pause') {
            this.togglePause(true);
        } else if (action === 'resume') {
            this.togglePause(false);
        }
    }

    _refreshLobbyUI() {
        this.hud.renderLobbySlots(this.players, this.targetPlayers, this.hud.getBotDifficulty());
        this._saveLobbyOpts();
        this._saveSlots();
    }

    /* ═══════════════ RACE LIFECYCLE ═══════════════ */
    _resetCarsToGrid() {
        if (!this.track) return;
        const starts = this.track.getStartPositions(this.targetPlayers);
        const botDiff = this.hud.getBotDifficulty();
        const skill = BOT_SKILLS[botDiff] || 0.86;

        for (let i = 0; i < 4; i++) {
            const car = this.cars[i];
            const p = this.players[i];
            if (i < this.targetPlayers) {
                car.active = true;
                const isBot = !p.isConnected && !p.playerId && botDiff !== 'off';
                car.isBot = isBot;
                car.botSkill = skill;
                car.setName(isBot ? `Bot ${i + 1}` : p.name);
                car.reset(starts[i].position, starts[i].heading, this.track);
            } else {
                car.active = false;
                car.mesh.visible = false;
            }
        }
        this.renderer.snapChaseCameras(this.cars, this.targetPlayers);
    }

    startCountdown() {
        this.sound.init();
        this.paused = false;
        this.totalLaps = this.hud.getSelectedLaps();
        this._resetCarsToGrid();

        const viewports = computeViewportRects(this.targetPlayers, window.innerWidth, window.innerHeight);
        this.hud.buildRaceHUD(this.players, this.cars, this.targetPlayers, this.totalLaps, viewports);

        this.state = 'countdown';
        this.cdValue = 3;
        this.countdownStartMs = performance.now();
        this.hud.showCountdown('3');
        this.sound.playCountdownBeep(false);
        this._broadcastState('countdown', { count: 3 });
        if (this.network) this.network.broadcast({ type: 'vibrate', pattern: 140 });
    }

    _go() {
        this.state = 'racing';
        this.raceStartMs = performance.now();
        this.hud.hideCountdown();
        this.sound.playCountdownBeep(true);
        this.sound.startRaceLoops(this.targetPlayers);
        this._broadcastState('racing');
        if (this.network) this.network.broadcast({ type: 'vibrate', pattern: [100, 50, 180] });
    }

    togglePause(forceState) {
        if (this.state !== 'racing' && this.state !== 'countdown') return;
        const next = typeof forceState === 'boolean' ? forceState : !this.paused;
        if (next === this.paused) return;

        this.paused = next;
        this.hud.showPause(next);
        if (next) {
            this.pauseStartMs = performance.now();
            this.sound.stopRaceLoops();
            this._broadcastState('paused');
        } else {
            const pauseDur = performance.now() - this.pauseStartMs;
            if (this.state === 'countdown') {
                this.countdownStartMs += pauseDur;
            } else if (this.state === 'racing') {
                this.raceStartMs += pauseDur;
                this.sound.startRaceLoops(this.targetPlayers);
            }
            this._broadcastState(this.state);
        }
    }

    showLobby() {
        this.sound.stopRaceLoops();
        this.paused = false;
        this.state = 'menu';

        for (let i = 0; i < this.players.length; i++) {
            const p = this.players[i];
            if (!p.isConnected && p.playerId) {
                p.playerId = null;
                p.name = this.defaultNames[i];
                p.color = this.defaultColors[i];
                this.cars[i].setColor(p.color);
                this.cars[i].setName(`P${i + 1}`);
            }
            this.cars[i].isBot = false;
        }

        this.hud.showLobby();
        this._resetCarsToGrid();
        this._refreshLobbyUI();
        this._broadcastState('lobby');
    }

    _finishRace() {
        this.state = 'finished';
        this.paused = false;
        this.sound.stopRaceLoops();
        this.sound.playFinishFanfare();

        const ranked = this.cars
            .slice(0, this.targetPlayers)
            .map((car, idx) => ({ car, idx, player: this.players[idx] }))
            .sort((a, b) => b.car.getRaceProgress(this.track) - a.car.getRaceProgress(this.track));

        // Check if any car set a new best lap track record
        let newRecord = null;
        for (const entry of ranked) {
            if (entry.car.bestLapTime < Infinity) {
                if (this.hud.saveTrackRecordIfFaster(this.currentTrackDef.id, entry.car.bestLapTime, entry.car.name)) {
                    newRecord = { timeMs: entry.car.bestLapTime, name: entry.car.name };
                }
            }
        }

        this.hud.showResults(ranked, newRecord);

        // Send personalized results to each controller
        ranked.forEach((entry, rankIdx) => {
            if (this.network) {
                this.network.sendToSlot(entry.idx, {
                    type: 'state',
                    state: 'finished',
                    pos: rankIdx + 1,
                    totalTime: entry.car.finished ? entry.car.finishTime : 0,
                    bestLap: entry.car.bestLapTime < Infinity ? entry.car.bestLapTime : 0,
                    winnerName: ranked[0].car.name,
                });
            }
        });
    }

    _broadcastState(state, extra = {}) {
        if (this.network) {
            this.network.broadcast({ type: 'state', state, ...extra });
        }
    }

    _handleResize() {
        this.renderer.resize();
        if (this.state !== 'menu' && this.state !== 'loading') {
            const viewports = computeViewportRects(this.targetPlayers, window.innerWidth, window.innerHeight);
            this.hud.layoutRaceHUD(this.targetPlayers, viewports);
        }
    }

    /* ═══════════════ FIXED-TIMESTEP 1/120s MAIN LOOP ═══════════════ */
    _loop(nowMs) {
        requestAnimationFrame((t) => this._loop(t));

        const rawDt = Math.max(0, (nowMs - this.lastFrameMs) / 1000);
        this.lastFrameMs = nowMs;

        // FPS averaging
        this.fpsFrames++;
        this.fpsAccumSec += rawDt;
        if (this.fpsAccumSec >= 0.5) {
            this.currentFps = this.fpsFrames / this.fpsAccumSec;
            this.avgFrameMs = (this.fpsAccumSec / this.fpsFrames) * 1000;
            this.fpsFrames = 0;
            this.fpsAccumSec = 0;
        }

        const dt = Math.min(rawDt, TUNING.MAX_ACCUM_DT);

        // Input watchdog zeroes stuck disconnected packets
        if (this.network) {
            this.network.runInputWatchdog(nowMs, (slot) => {
                if (this.players[slot]) {
                    this.players[slot].input = {
                        forward: false, backward: false, left: false, right: false, drift: false, respawn: false, steer: 0,
                    };
                }
            });
        }

        // Showcase orbit camera in lobby
        if (this.state === 'menu') {
            if (this.track) this.track.updateDynamicProps(dt, nowMs / 1000);
            this.renderer.renderShowcase(this.track, dt);
            this.hud.updateStatsAndDebug(
                this.currentFps, this.avgFrameMs, this.renderer.qualityTier,
                this.network?.roomCode || '----', this.players, this.cars, this.targetPlayers
            );
            return;
        }

        const viewports = computeViewportRects(this.targetPlayers, window.innerWidth, window.innerHeight);

        if (this.paused) {
            this.renderer.renderSplitScreen(this.targetPlayers, viewports);
            return;
        }

        if (this.state === 'countdown') {
            const elapsedCd = (nowMs - this.countdownStartMs) / 1000;
            const v = 3 - Math.floor(elapsedCd);
            if (v !== this.cdValue && v >= 0) {
                this.cdValue = v;
                this.hud.showCountdown(v === 0 ? 'GO!' : String(v));
                if (v > 0) {
                    this.sound.playCountdownBeep(false);
                    this._broadcastState('countdown', { count: v });
                }
            }
            if (elapsedCd >= 3.2) this._go();
            this.renderer.updateChaseCamerasAndEffects(this.cars, this.targetPlayers, dt, viewports);
            this.renderer.renderSplitScreen(this.targetPlayers, viewports);
            return;
        }

        if (this.state === 'racing' || this.state === 'finished') {
            const elapsedRaceMs = nowMs - this.raceStartMs;
            if (this.track) this.track.updateDynamicProps(dt, nowMs / 1000);

            // Fixed-timestep physics substeps (1/120 s)
            this.accumDt += dt;
            const fixedDt = TUNING.FIXED_DT;
            const catchupOn = this.hud.isCatchupEnabled();

            while (this.accumDt >= fixedDt) {
                // Compute rankings once per substep for mild catch-up bonus
                const progs = [];
                for (let i = 0; i < this.targetPlayers; i++) {
                    progs.push({ i, prog: this.cars[i].getRaceProgress(this.track) });
                }
                progs.sort((a, b) => b.prog - a.prog);

                for (let r = 0; r < progs.length; r++) {
                    const idx = progs[r].i;
                    const car = this.cars[idx];
                    const bonus = catchupOn && this.targetPlayers > 1
                        ? (r / (this.targetPlayers - 1)) * TUNING.CATCHUP_MAX_BONUS
                        : 0;
                    const merged = this.input.mergeInputs(this.players[idx].input, idx);
                    car.stepPhysics(fixedDt, merged, this.track, elapsedRaceMs, bonus);
                }

                resolveCarCollisions(this.cars, this.targetPlayers, (i, j, impact) => {
                    this.sound.playBump(impact);
                    this.renderer.triggerShake(i, Math.min(0.6, impact * 0.015));
                    this.renderer.triggerShake(j, Math.min(0.6, impact * 0.015));
                    if (this.network) {
                        const pat = Math.min(120, Math.round(impact * 3));
                        this.network.sendToSlot(i, { type: 'vibrate', pattern: pat });
                        this.network.sendToSlot(j, { type: 'vibrate', pattern: pat });
                    }
                });

                this.accumDt -= fixedDt;
            }

            const alpha = this.accumDt / fixedDt;
            for (let i = 0; i < this.targetPlayers; i++) {
                this.cars[i].syncRender(alpha, dt);
            }

            if (this.state === 'racing') {
                this.sound.updateRaceMix(this.cars, this.targetPlayers);

                for (let i = 0; i < this.targetPlayers; i++) {
                    const car = this.cars[i];
                    if (car.lap > car.lastLapNotify && car.lap > 0 && !car.finished) {
                        car.lastLapNotify = car.lap;
                        if (car.lap >= this.totalLaps) {
                            car.finished = true;
                            car.finishTime = elapsedRaceMs;
                            this.hud.notifyLap(`${car.name} FINISHED!`);
                            if (this.network) this.network.sendToSlot(i, { type: 'vibrate', pattern: [100, 50, 240] });
                        } else if (car.lap === this.totalLaps - 1) {
                            this.hud.notifyLap(`${car.name} — FINAL LAP!`);
                            this.sound.playLapChime();
                        } else {
                            this.hud.notifyLap(`${car.name} — Lap ${car.lap + 1}`);
                            this.sound.playLapChime();
                        }
                    }
                }

                // Rank & update HUD + controller telemetry
                const ranked = this.cars
                    .slice(0, this.targetPlayers)
                    .map((car, idx) => ({ idx, prog: car.getRaceProgress(this.track), car }))
                    .sort((a, b) => b.prog - a.prog);
                const rankedIndices = ranked.map(r => r.idx);

                this.hud.updateRaceHUD(this.cars, this.players, this.targetPlayers, this.totalLaps, rankedIndices, elapsedRaceMs);
                this.hud.drawMinimap(this.track, this.cars, this.players, this.targetPlayers);

                if (nowMs - this.lastTelemetryMs >= 220) {
                    this.lastTelemetryMs = nowMs;
                    ranked.forEach((entry, rankIdx) => {
                        if (this.network) {
                            this.network.sendToSlot(entry.idx, {
                                type: 'telemetry',
                                pos: rankIdx + 1,
                                totalPlayers: this.targetPlayers,
                                lap: Math.min(entry.car.lap + 1, this.totalLaps),
                                totalLaps: this.totalLaps,
                                wrongWay: entry.car.wrongWay,
                            });
                        }
                    });
                }

                // Check race completion (all finished, or 25s grace period after 1st human finishes)
                const activeCars = this.cars.slice(0, this.targetPlayers);
                const finishedCount = activeCars.filter(c => c.finished).length;
                if (finishedCount === this.targetPlayers) {
                    this._finishRace();
                } else if (finishedCount > 0) {
                    const firstFinish = Math.min(...activeCars.filter(c => c.finished).map(c => c.finishTime));
                    if (elapsedRaceMs - firstFinish > 25000) {
                        activeCars.forEach(c => {
                            if (!c.finished) { c.finished = true; c.finishTime = elapsedRaceMs; }
                        });
                        this._finishRace();
                    }
                }
            }

            this.renderer.updateChaseCamerasAndEffects(this.cars, this.targetPlayers, dt, viewports);
            this.renderer.renderSplitScreen(this.targetPlayers, viewports);
            this.hud.updateStatsAndDebug(
                this.currentFps, this.avgFrameMs, this.renderer.qualityTier,
                this.network?.roomCode || '----', this.players, this.cars, this.targetPlayers
            );
        }
    }
}

// Register service worker safely on http/https (network-first app code + cache-first assets)
if ('serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').then((reg) => {
            reg.update().catch(() => {});
        }).catch(() => {});
    });
}

try {
    new Game();
} catch (err) {
    console.error('Game initialization failed:', err);
    if (typeof window.__cnimunBootError === 'function') {
        const msg = /webgl/i.test(err?.message || '')
            ? '3D graphics (WebGL) could not start. Enable hardware acceleration or try Chrome/Edge.'
            : (err?.message || String(err));
        window.__cnimunBootError(msg);
    }
}
