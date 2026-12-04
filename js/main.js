import * as THREE from 'three';
import { AssetManager } from './AssetManager.js';
import { SoundEngine }  from './Audio.js';
import { Track }        from './Track.js';
import { Car }          from './Car.js';

const COLOR_PALETTE = [
    '#e83030',
    '#3080e8',
    '#2ecc71',
    '#f39c12',
    '#9b59b6',
    '#e91e63'
];

/* ═══════════════════════════════════════════════════
   AIRCONSOLE / PEERJS NETWORK HOST
   ═══════════════════════════════════════════════════ */
class AirConsoleHost {
    constructor(game) {
        this.game = game;
        this.roomCode = this._genRoomCode();
        this.peer = null;
        this.connections = new Map(); // conn.peer -> { slotIndex, conn, playerId }

        this._initPeer();
    }

    _genRoomCode() {
        const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        let code = '';
        for (let i = 0; i < 4; i++) {
            code += chars.charAt(Math.floor(Math.random() * chars.length));
        }
        return code;
    }

    _initPeer() {
        const peerId = `cnimun-${this.roomCode}`;
        this.peer = new window.Peer(peerId, {
            debug: 1,
            config: {
                iceServers: [
                    { urls: 'stun:stun.l.google.com:19302' },
                    { urls: 'stun:stun1.l.google.com:19302' }
                ]
            }
        });

        this.peer.on('open', () => {
            this.game.onRoomReady(this.roomCode);
        });

        this.peer.on('disconnected', () => {
            // Re-establish signaling channel if idle connection drops
            if (this.peer && !this.peer.destroyed) {
                setTimeout(() => {
                    if (this.peer && !this.peer.destroyed && this.peer.disconnected) {
                        this.peer.reconnect();
                    }
                }, 1500);
            }
        });

        this.peer.on('connection', (conn) => {
            conn.on('data', (data) => {
                this._handleControllerMessage(conn, data);
            });

            conn.on('close', () => {
                this._handleDisconnect(conn);
            });

            conn.on('error', () => {
                this._handleDisconnect(conn);
            });
        });

        this.peer.on('error', (err) => {
            if (err.type === 'unavailable-id') {
                this.roomCode = this._genRoomCode();
                this._initPeer();
            } else {
                this.game.onHostNetworkError(err.type || 'network-error');
            }
        });
    }

    _handleControllerMessage(conn, data) {
        if (!data || !data.type) return;

        if (data.type === 'register') {
            const result = this.game.registerPlayer(conn, data);
            if (result.ok) {
                this.connections.set(conn.peer, {
                    slotIndex: result.slotIndex,
                    conn,
                    playerId: data.playerId || conn.peer
                });
                conn.send({
                    type: 'registered',
                    slot: `P${result.slotIndex + 1}`,
                    name: result.name,
                    color: result.color,
                    reconnected: result.reconnected
                });
            } else {
                conn.send({
                    type: 'kick',
                    reason: result.reason || 'Room is full for this player mode!'
                });
            }
        } else if (data.type === 'input') {
            const client = this.connections.get(conn.peer);
            if (client && data.input) {
                this.game.setPlayerInput(client.slotIndex, data.input);
            }
        }
    }

    _handleDisconnect(conn) {
        const client = this.connections.get(conn.peer);
        if (client) {
            this.game.handlePlayerDisconnect(client.slotIndex, conn);
            this.connections.delete(conn.peer);
        }
    }

    sendToSlot(slotIndex, msg) {
        for (const client of this.connections.values()) {
            if (client.slotIndex === slotIndex && client.conn.open) {
                client.conn.send(msg);
            }
        }
    }

    broadcast(msg) {
        for (const { conn } of this.connections.values()) {
            if (conn.open) conn.send(msg);
        }
    }
}

/* ═══════════════════════════════════════════════════
   KEYBOARD INPUT FALLBACK
   ═══════════════════════════════════════════════════ */
class KeyboardInput {
    constructor() {
        this.k = {};
        window.addEventListener('keydown', e => { this.k[e.code] = true; });
        window.addEventListener('keyup',   e => { this.k[e.code] = false; });
    }
    p1() {
        return { forward: !!this.k.KeyW, backward: !!this.k.KeyS, left: !!this.k.KeyA, right: !!this.k.KeyD };
    }
    p2() {
        return { forward: !!this.k.ArrowUp, backward: !!this.k.ArrowDown, left: !!this.k.ArrowLeft, right: !!this.k.ArrowRight };
    }
}

/* ═══════════════════════════════════════════════════
   MAIN GAME ENGINE
   ═══════════════════════════════════════════════════ */
class Game {
    constructor() {
        /* ── Canvas & Renderer ── */
        this.canvas   = document.getElementById('gameCanvas');
        this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true });
        this.highQuality = true;
        this._applyQualitySettings();
        this.renderer.setSize(window.innerWidth, window.innerHeight);
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 1.15;
        this.renderer.setClearColor(0x7ec8e3);

        /* ── Scene & Lights ── */
        this.scene = new THREE.Scene();
        this.scene.fog = new THREE.FogExp2(0x7ec8e3, 0.0025);
        this._lights();

        /* ── Audio & Assets ── */
        this.sound  = new SoundEngine();
        this.assets = new AssetManager();

        /* ── Multi-player Setup ── */
        this.targetPlayers = 3;
        this.defaultColors = ['#e83030', '#3080e8', '#2ecc71', '#f39c12'];
        this.defaultNames  = ['Player 1', 'Player 2', 'Player 3', 'Player 4'];

        this.track   = null;
        this.cars    = [];
        this.cameras = [];
        this.players = [];

        /* ── UI Elements Cache ── */
        this.$ = {
            loadingOverlay: document.getElementById('loadingOverlay'),
            loadingBar: document.getElementById('loadingBar'),
            loadingText: document.getElementById('loadingText'),
            menu: document.getElementById('menu'),
            countdown: document.getElementById('countdown'),
            countdownText: document.getElementById('countdownText'),
            hud: document.getElementById('hud'),
            hudPanelsContainer: document.getElementById('hudPanelsContainer'),
            minimapCanvas: document.getElementById('minimapCanvas'),
            results: document.getElementById('results'),
            resultsText: document.getElementById('resultsText'),
            winnerTitle: document.getElementById('winnerTitle'),
            raceTime: document.getElementById('raceTime'),
            startBtn: document.getElementById('startBtn'),
            forceStartBtn: document.getElementById('forceStartBtn'),
            restartBtn: document.getElementById('restartBtn'),
            menuBtn: document.getElementById('menuBtn'),
            lapSelect: document.getElementById('lapSelect'),
            lapNotify: document.getElementById('lapNotify'),
            modeSelector: document.getElementById('modeSelector'),
            slotsContainer: document.getElementById('slotsContainer'),
            qrcode: document.getElementById('qrcode'),
            connectUrlText: document.getElementById('connectUrlText'),
            roomCodeDisplay: document.getElementById('roomCodeDisplay'),
            hostConnHint: document.getElementById('hostConnHint'),
            splitDividers: document.getElementById('splitDividers'),
            pauseOverlay: document.getElementById('pauseOverlay'),
            pauseBtn: document.getElementById('pauseBtn'),
            resumeBtn: document.getElementById('resumeBtn'),
            pauseRestartBtn: document.getElementById('pauseRestartBtn'),
            pauseLobbyBtn: document.getElementById('pauseLobbyBtn'),
            muteBtn: document.getElementById('muteBtn'),
            qualityBtn: document.getElementById('qualityBtn'),
            fullscreenBtn: document.getElementById('fullscreenBtn')
        };
        this.minimapCtx = this.$.minimapCanvas.getContext('2d');

        /* ── Game State ── */
        this.state = 'loading';
        this.paused = false;
        this.pauseStart = 0;
        this.totalLaps = 3;
        this.raceStart = 0;
        this.cdValue = 3;
        this.cdTimer = 0;
        this.lastTelemetryMs = 0;
        this.roomCode = '';

        this.keyboard = new KeyboardInput();
        this.clock = new THREE.Clock();

        this._bindUI();
        window.addEventListener('resize', () => this._resize());

        this._boot();
    }

    async _boot() {
        await this.assets.preloadAll((done, total, key) => {
            const pct = Math.round((done / total) * 100);
            this.$.loadingBar.style.width = `${pct}%`;
            this.$.loadingText.textContent = `Loaded ${key} (${done}/${total})`;
        });

        this.track = new Track(this.scene, this.assets);
        this._initCarsAndPlayers(4);
        this._syncCarVisibility();
        this._resetCarPositions();
        this._updateLobbySlotsUI();

        this.airConsole = new AirConsoleHost(this);

        this.state = 'menu';
        this.$.loadingOverlay.style.display = 'none';
        this.$.menu.style.display = 'flex';
        this._resize();
        this._loop();
    }

    _applyQualitySettings() {
        if (this.highQuality) {
            this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
            this.renderer.shadowMap.enabled = true;
            this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        } else {
            this.renderer.setPixelRatio(1);
            this.renderer.shadowMap.enabled = false;
        }
    }

    _lights() {
        this.scene.add(new THREE.HemisphereLight(0x8ec8f0, 0x3a7a3a, 0.65));
        const sun = new THREE.DirectionalLight(0xfff5e0, 1.1);
        sun.position.set(60, 90, 40);
        sun.castShadow = true;
        const s = sun.shadow;
        s.mapSize.width = s.mapSize.height = 1024;
        s.camera.near = 1; s.camera.far = 350;
        s.camera.left = s.camera.bottom = -130;
        s.camera.right = s.camera.top = 130;
        s.bias = -0.0005;
        this.scene.add(sun);
        this.scene.add(new THREE.AmbientLight(0x404050, 0.35));
    }

    _initCarsAndPlayers(maxCount) {
        this.cars = [];
        this.cameras = [];
        this.players = [];

        for (let i = 0; i < maxCount; i++) {
            const car = new Car(this.scene, this.defaultColors[i], `P${i + 1}`, this.assets);
            car.onBarrierHit = () => this.sound.playBump();
            const cam = new THREE.PerspectiveCamera(60, 1, 0.5, 600);
            this.cars.push(car);
            this.cameras.push(cam);
            this.players.push({
                slotIndex: i,
                playerId: null,
                name: this.defaultNames[i],
                color: this.defaultColors[i],
                isConnected: false,
                conn: null,
                input: { forward: false, backward: false, left: false, right: false }
            });
        }
    }

    _syncCarVisibility() {
        for (let i = 0; i < this.cars.length; i++) {
            this.cars[i].mesh.visible = i < this.targetPlayers;
        }
    }

    _bindUI() {
        this.$.startBtn.onclick      = () => this._startCountdown();
        this.$.forceStartBtn.onclick = () => this._startCountdown();
        this.$.restartBtn.onclick    = () => this._startCountdown();
        this.$.menuBtn.onclick       = () => this._showMenu();
        this.$.pauseBtn.onclick      = () => this._togglePause();
        this.$.resumeBtn.onclick     = () => this._togglePause(false);
        this.$.pauseRestartBtn.onclick = () => { this._togglePause(false); this._startCountdown(); };
        this.$.pauseLobbyBtn.onclick = () => { this._togglePause(false); this._showMenu(); };

        window.addEventListener('keydown', (e) => {
            if (e.code === 'Escape' && (this.state === 'racing' || this.state === 'countdown')) {
                this._togglePause();
            }
        });

        this.$.muteBtn.onclick = () => {
            this.sound.init();
            const muted = this.sound.toggleMute();
            this.$.muteBtn.textContent = muted ? '🔇' : '🔊';
        };

        this.$.qualityBtn.onclick = () => {
            this.highQuality = !this.highQuality;
            this._applyQualitySettings();
            this.$.qualityBtn.textContent = this.highQuality ? '⚡ High' : '⚡ Low';
        };

        this.$.fullscreenBtn.onclick = () => {
            if (!document.fullscreenElement) {
                document.documentElement.requestFullscreen().catch(() => {});
            } else {
                document.exitFullscreen().catch(() => {});
            }
        };

        this.$.modeSelector.addEventListener('click', (e) => {
            const btn = e.target.closest('.mode-btn');
            if (!btn) return;
            document.querySelectorAll('.mode-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            this.targetPlayers = parseInt(btn.dataset.players, 10);
            this._syncCarVisibility();
            this._resetCarPositions();
            this._updateLobbySlotsUI();
            this._checkStartReady();
        });
    }

    /* ═══════════════ AIRCONSOLE LOBBY ═══════════════ */
    onRoomReady(roomCode) {
        this.roomCode = roomCode;
        this.$.roomCodeDisplay.textContent = roomCode;

        const isLocalhost = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
        if (isLocalhost) {
            this.$.hostConnHint.textContent = '⚠️ On localhost, phones cannot reach "localhost". Open via your PC Wi-Fi IP (e.g. http://192.168.x.x:3000) or deploy to cnimun.com!';
            this.$.hostConnHint.style.color = '#fbbf24';
        } else {
            this.$.hostConnHint.textContent = 'Ready! Players can scan QR or enter Room Code.';
            this.$.hostConnHint.style.color = '#34d399';
        }

        // Relative path resolution so this works at root (cnimun.com/) AND subfolders
        const controllerUrl = new URL(`./controller.html?room=${roomCode}#room=${roomCode}`, window.location.href).href;

        const cleanHost = window.location.host + window.location.pathname.replace(/\/(index\.html)?$/, '');
        this.$.connectUrlText.textContent = `${cleanHost}/controller.html`;

        this.$.qrcode.innerHTML = '';
        if (window.QRCode) {
            new window.QRCode(this.$.qrcode, {
                text: controllerUrl,
                width: 132,
                height: 132,
                colorDark: '#000000',
                colorLight: '#ffffff',
                correctLevel: window.QRCode.CorrectLevel.M
            });
        }

        this._checkStartReady();
    }

    onHostNetworkError(errType) {
        this.$.hostConnHint.textContent = `⚠️ Signaling error (${errType}). Refresh if phones cannot connect.`;
        this.$.hostConnHint.style.color = '#f87171';
    }

    _dedupeName(rawName, ignoreSlot = -1) {
        const base = (rawName || 'Player').trim().slice(0, 12) || 'Player';
        const used = new Set();
        for (let i = 0; i < this.targetPlayers; i++) {
            if (i !== ignoreSlot && (this.players[i].isConnected || this.players[i].playerId)) {
                used.add(this.players[i].name.toLowerCase());
            }
        }
        if (!used.has(base.toLowerCase())) return base;
        let n = 2;
        while (used.has(`${base} (${n})`.toLowerCase())) n++;
        return `${base} (${n})`;
    }

    _dedupeColor(requestedHex, ignoreSlot = -1) {
        const normReq = (requestedHex || '#e83030').toLowerCase();
        const used = new Set();
        for (let i = 0; i < this.targetPlayers; i++) {
            if (i !== ignoreSlot && (this.players[i].isConnected || this.players[i].playerId)) {
                used.add(this.players[i].color.toLowerCase());
            }
        }
        if (!used.has(normReq)) return normReq;
        for (const c of COLOR_PALETTE) {
            if (!used.has(c.toLowerCase())) return c;
        }
        return normReq;
    }

    registerPlayer(conn, data) {
        const pid = data.playerId || conn.peer;

        // 1. Check if this playerId is reconnecting to an existing reserved slot
        for (let i = 0; i < this.targetPlayers; i++) {
            if (this.players[i].playerId === pid) {
                const p = this.players[i];
                p.isConnected = true;
                p.conn = conn;
                p.input = { forward: false, backward: false, left: false, right: false };
                this._updateLobbySlotsUI();
                this._checkStartReady();
                this._updateHUDDisconnectAlerts();
                return { ok: true, slotIndex: i, name: p.name, color: p.color, reconnected: true };
            }
        }

        // 2. Find an open slot (unoccupied, or disconnected if in lobby)
        for (let i = 0; i < this.targetPlayers; i++) {
            const p = this.players[i];
            const canTake = !p.isConnected && (this.state === 'menu' || !p.playerId);
            if (canTake) {
                const cleanName = this._dedupeName(data.name, i);
                const cleanColor = this._dedupeColor(data.color, i);

                p.isConnected = true;
                p.playerId = pid;
                p.conn = conn;
                p.name = cleanName;
                p.color = cleanColor;
                p.input = { forward: false, backward: false, left: false, right: false };

                this.cars[i].setColor(cleanColor);
                this.cars[i].setName(cleanName);

                this._updateLobbySlotsUI();
                this._checkStartReady();
                return { ok: true, slotIndex: i, name: cleanName, color: cleanColor, reconnected: false };
            }
        }

        return { ok: false, reason: `Room is full (${this.targetPlayers}/${this.targetPlayers} players joined).` };
    }

    handlePlayerDisconnect(slotIndex, conn) {
        const p = this.players[slotIndex];
        if (!p || (conn && p.conn && p.conn !== conn)) return;

        p.isConnected = false;
        p.conn = null;
        p.input = { forward: false, backward: false, left: false, right: false };

        if (this.state === 'menu') {
            p.playerId = null;
            p.name = this.defaultNames[slotIndex];
            p.color = this.defaultColors[slotIndex];
            this.cars[slotIndex].setColor(p.color);
            this.cars[slotIndex].setName(`P${slotIndex + 1}`);
        }

        this._updateLobbySlotsUI();
        this._checkStartReady();
        this._updateHUDDisconnectAlerts();
    }

    setPlayerInput(slotIndex, input) {
        if (this.players[slotIndex]) {
            this.players[slotIndex].input = input;
        }
    }

    _updateLobbySlotsUI() {
        this.$.slotsContainer.innerHTML = '';
        for (let i = 0; i < this.targetPlayers; i++) {
            const p = this.players[i];
            const card = document.createElement('div');
            const isReserved = !p.isConnected && !!p.playerId;
            card.className = `player-slot-card ${p.isConnected ? 'connected' : ''} ${isReserved ? 'disconnected-mid' : ''}`;
            if (p.isConnected) {
                card.style.borderColor = p.color;
            }

            let statusText = 'Waiting for phone...';
            if (p.isConnected) statusText = '📱 Connected';
            else if (isReserved) statusText = '📡 Reconnecting...';

            card.innerHTML = `
                <span class="slot-tag" style="background:${p.color}">P${i + 1}</span>
                <span class="slot-name">${this._escapeHtml(p.name)}</span>
                <span class="slot-status">${statusText}</span>
            `;
            this.$.slotsContainer.appendChild(card);
        }
    }

    _checkStartReady() {
        const connectedCount = this.players.slice(0, this.targetPlayers).filter(p => p.isConnected).length;
        const allReady = connectedCount === this.targetPlayers;
        this.$.startBtn.disabled = !allReady;
        if (allReady) {
            this.$.startBtn.textContent = `🏁 START RACE (${connectedCount}/${this.targetPlayers} Ready!)`;
        } else {
            this.$.startBtn.textContent = `⏳ WAITING FOR PLAYERS (${connectedCount}/${this.targetPlayers})`;
        }
    }

    _escapeHtml(str) {
        const div = document.createElement('div');
        div.textContent = str;
        return div.innerHTML;
    }

    /* ═══════════════ RACE FLOW ═══════════════ */
    _resetCarPositions() {
        if (!this.track) return;
        const startPoints = this.track.getStartPositions(this.targetPlayers);
        for (let i = 0; i < this.targetPlayers; i++) {
            this.cars[i].reset(startPoints[i].position, startPoints[i].heading);
            this._snapCam(this.cameras[i], this.cars[i]);
        }
    }

    _startCountdown() {
        this.sound.init();
        this.paused = false;
        this.totalLaps = parseInt(this.$.lapSelect.value, 10);
        this._syncCarVisibility();
        this._resetCarPositions();
        this._buildHUDPanels();
        this._updateDividers();

        this.state = 'countdown';
        this.cdValue = 3;
        this.cdTimer = 0;

        this.$.menu.style.display         = 'none';
        this.$.results.style.display      = 'none';
        this.$.pauseOverlay.style.display = 'none';
        this.$.countdown.style.display    = 'flex';
        this.$.hud.style.display          = 'block';
        this.$.pauseBtn.style.display     = 'inline-block';
        this.$.countdownText.textContent  = '3';
        this.$.raceTime.textContent       = '0:00.00';

        this.sound.playCountdownBeep(false);
        this.airConsole.broadcast({ type: 'vibrate', pattern: 150 });
    }

    _togglePause(forceState) {
        if (this.state !== 'racing' && this.state !== 'countdown') return;
        const nextPaused = typeof forceState === 'boolean' ? forceState : !this.paused;
        if (nextPaused === this.paused) return;

        this.paused = nextPaused;
        if (this.paused) {
            this.pauseStart = performance.now();
            this.sound.stopEngine();
            this.$.pauseOverlay.style.display = 'flex';
        } else {
            const pauseDur = performance.now() - this.pauseStart;
            if (this.state === 'racing') {
                this.raceStart += pauseDur;
                this.sound.startEngine();
            }
            this.$.pauseOverlay.style.display = 'none';
        }
    }

    _go() {
        this.state = 'racing';
        this.raceStart = performance.now();
        this.$.countdown.style.display = 'none';
        this.sound.playCountdownBeep(true);
        if (!this.paused) this.sound.startEngine();
        this.airConsole.broadcast({ type: 'vibrate', pattern: [100, 50, 200] });
    }

    _showMenu() {
        this.sound.stopEngine();
        this.paused = false;
        this.state = 'menu';

        // Clear disconnected mid-race reservations when returning to lobby
        for (let i = 0; i < this.players.length; i++) {
            const p = this.players[i];
            if (!p.isConnected && p.playerId) {
                p.playerId = null;
                p.name = this.defaultNames[i];
                p.color = this.defaultColors[i];
                this.cars[i].setColor(p.color);
                this.cars[i].setName(`P${i + 1}`);
            }
        }

        this.$.menu.style.display         = 'flex';
        this.$.countdown.style.display    = 'none';
        this.$.hud.style.display          = 'none';
        this.$.results.style.display      = 'none';
        this.$.pauseOverlay.style.display = 'none';
        this.$.pauseBtn.style.display     = 'none';
        this.$.splitDividers.innerHTML    = '';
        this._updateLobbySlotsUI();
        this._checkStartReady();
    }

    _finish() {
        this.state = 'finished';
        this.paused = false;
        this.$.pauseBtn.style.display = 'none';
        this.$.pauseOverlay.style.display = 'none';
        this.sound.stopEngine();
        this.sound.playFinishFanfare();

        const activeCars = this.cars.slice(0, this.targetPlayers);
        const ranked = activeCars
            .map((car, idx) => ({ car, idx, player: this.players[idx] }))
            .sort((a, b) => b.car.getRaceProgress(this.track) - a.car.getRaceProgress(this.track));

        const winner = ranked[0].car;
        this.$.winnerTitle.textContent = `🏆 ${winner.name} WINS!`;

        let rowsHtml = '';
        ranked.forEach((entry, rankIdx) => {
            const totalStr = entry.car.finished ? this._fmt(entry.car.finishTime) : 'DNF';
            const bestStr = entry.car.bestLapTime < Infinity ? this._fmt(entry.car.bestLapTime) : '--';
            rowsHtml += `
                <tr>
                    <td><strong>#${rankIdx + 1}</strong></td>
                    <td><span class="color-dot" style="background:${entry.player.color}"></span>${this._escapeHtml(entry.car.name)}</td>
                    <td>${totalStr}</td>
                    <td>${bestStr}</td>
                </tr>
            `;
        });

        this.$.resultsText.innerHTML = `
            <div class="winner-line">🥇 ${this._escapeHtml(winner.name)} takes the checkered flag!</div>
            <table class="results-table">
                <thead><tr><th>Pos</th><th>Driver</th><th>Total Time</th><th>Best Lap</th></tr></thead>
                <tbody>${rowsHtml}</tbody>
            </table>
        `;
        this.$.results.style.display = 'flex';
    }

    /* ═══════════════ HUD & SPLIT-SCREEN LAYOUT ═══════════════ */
    _buildHUDPanels() {
        const container = this.$.hudPanelsContainer;
        container.innerHTML = '';

        for (let i = 0; i < this.targetPlayers; i++) {
            const p = this.players[i];
            const panel = document.createElement('div');
            panel.className = `hud-panel hud-p${i + 1}`;
            panel.id = `hudPanel${i}`;
            panel.innerHTML = `
                <div class="player-tag">
                    <span><strong style="color:${p.color};">P${i + 1}</strong> ${this._escapeHtml(p.name)}</span>
                    <span class="pos-pill" id="posVal${i}">1st</span>
                </div>
                <div class="hud-row">
                    <span class="hud-label">Speed</span>
                    <span class="hud-value"><span id="spdVal${i}">0</span> km/h</span>
                </div>
                <div class="hud-row">
                    <span class="hud-label">Lap</span>
                    <span class="hud-value"><span id="lapVal${i}">1</span> / ${this.totalLaps}</span>
                </div>
                <div id="wwAlert${i}" class="hud-alert alert-wrongway" style="display:none;">⚠️ WRONG WAY</div>
                <div id="dcAlert${i}" class="hud-alert alert-offline" style="display:none;">📡 DISCONNECTED</div>
            `;
            container.appendChild(panel);
        }
        this._positionHUDPanels();
        this._updateHUDDisconnectAlerts();
    }

    _updateHUDDisconnectAlerts() {
        for (let i = 0; i < this.targetPlayers; i++) {
            const dcEl = document.getElementById(`dcAlert${i}`);
            if (!dcEl) continue;
            const p = this.players[i];
            const lostPhone = !!p.playerId && !p.isConnected;
            dcEl.style.display = lostPhone ? 'block' : 'none';
        }
    }

    _positionHUDPanels() {
        const N = this.targetPlayers;
        for (let i = 0; i < N; i++) {
            const p = document.getElementById(`hudPanel${i}`);
            if (!p) continue;
            p.style.top = ''; p.style.bottom = ''; p.style.left = ''; p.style.right = '';

            if (N === 2) {
                if (i === 0) { p.style.top = '12px'; p.style.left = '12px'; }
                if (i === 1) { p.style.top = '54px'; p.style.right = '12px'; }
            } else if (N === 3 || N === 4) {
                if (i === 0) { p.style.top = '12px'; p.style.left = '12px'; }
                if (i === 1) { p.style.top = '54px'; p.style.right = '12px'; }
                if (i === 2) { p.style.bottom = '12px'; p.style.left = '12px'; }
                if (i === 3) { p.style.bottom = '12px'; p.style.right = '12px'; }
            }
        }

        const mm = this.$.minimapCanvas;
        if (N === 4) {
            mm.style.top = '50%';
            mm.style.bottom = 'auto';
            mm.style.transform = 'translate(-50%, -50%)';
        } else {
            mm.style.top = 'auto';
            mm.style.bottom = '12px';
            mm.style.transform = 'translateX(-50%)';
        }
    }

    _updateDividers() {
        const d = this.$.splitDividers;
        d.innerHTML = '';
        const N = this.targetPlayers;

        if (N === 2) {
            d.innerHTML = '<div class="divider-v" style="left:50%;"></div>';
        } else if (N === 3) {
            d.innerHTML = `
                <div class="divider-v" style="left:50%; height:50%; bottom:auto;"></div>
                <div class="divider-h" style="top:50%;"></div>
            `;
        } else if (N === 4) {
            d.innerHTML = `
                <div class="divider-v" style="left:50%;"></div>
                <div class="divider-h" style="top:50%;"></div>
            `;
        }
    }

    _drawMinimap() {
        if (!this.track) return;
        const ctx = this.minimapCtx;
        const w = 120, h = 120;
        ctx.clearRect(0, 0, w, h);

        // Track bounds: X in [-170, 90], Z in [-130, 135] -> center (-40, 2.5), span ~265
        const toMini = (x, z) => ({
            mx: ((x + 175) / 270) * (w - 16) + 8,
            my: ((z + 135) / 275) * (h - 16) + 8,
        });

        ctx.beginPath();
        for (let i = 0; i < this.track.pts.length; i += 6) {
            const pt = toMini(this.track.pts[i].x, this.track.pts[i].z);
            if (i === 0) ctx.moveTo(pt.mx, pt.my);
            else ctx.lineTo(pt.mx, pt.my);
        }
        ctx.closePath();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
        ctx.lineWidth = 4;
        ctx.stroke();

        // Draw cars
        for (let i = 0; i < this.targetPlayers; i++) {
            const car = this.cars[i];
            const pt = toMini(car.position.x, car.position.z);
            ctx.beginPath();
            ctx.arc(pt.mx, pt.my, 4.5, 0, Math.PI * 2);
            ctx.fillStyle = this.players[i].color;
            ctx.fill();
            ctx.strokeStyle = '#fff';
            ctx.lineWidth = 1.2;
            ctx.stroke();
        }
    }

    /* ═══════════════ CAMERAS & COLLISION ═══════════════ */
    _camTarget(car) {
        const fwd = new THREE.Vector3(Math.sin(car.heading), 0, Math.cos(car.heading));
        return car.position.clone().sub(fwd.clone().multiplyScalar(14)).add(new THREE.Vector3(0, 7, 0));
    }

    _snapCam(cam, car) {
        cam.position.copy(this._camTarget(car));
        const look = car.position.clone().add(
            new THREE.Vector3(Math.sin(car.heading) * 10, 1, Math.cos(car.heading) * 10)
        );
        cam.lookAt(look);
    }

    _followCam(cam, car, dt) {
        const target = this._camTarget(car);
        const lerpF = 1 - Math.pow(0.004, dt);
        cam.position.lerp(target, lerpF);

        const look = car.position.clone().add(
            new THREE.Vector3(Math.sin(car.heading) * 10, 1.2, Math.cos(car.heading) * 10)
        );
        cam.lookAt(look);

        const baseFOV = 58;
        const boost = 16 * Math.min(Math.abs(car.speed) / car.maxSpeed, 1);
        cam.fov = baseFOV + boost;
        cam.updateProjectionMatrix();
    }

    _handleMultiCarCollisions() {
        const N = this.targetPlayers;
        for (let i = 0; i < N; i++) {
            for (let j = i + 1; j < N; j++) {
                const c1 = this.cars[i], c2 = this.cars[j];
                const dx = c1.position.x - c2.position.x;
                const dz = c1.position.z - c2.position.z;
                const dist = Math.sqrt(dx * dx + dz * dz);
                const minD = 2.8;

                if (dist < minD && dist > 0.001) {
                    const push = (minD - dist) * 0.55;
                    const nx = dx / dist, nz = dz / dist;
                    c1.position.x += nx * push; c1.position.z += nz * push;
                    c2.position.x -= nx * push; c2.position.z -= nz * push;
                    if (Math.abs(c1.speed - c2.speed) > 10) {
                        this.sound.playBump();
                    }
                    const avg = (c1.speed + c2.speed) * 0.5;
                    c1.speed = avg * 0.75;
                    c2.speed = avg * 0.75;
                }
            }
        }
    }

    _notify(text) {
        const el = this.$.lapNotify;
        el.textContent = text;
        el.style.display = 'block';
        el.style.animation = 'none';
        void el.offsetWidth;
        el.style.animation = 'notifySlide 1.8s ease-out forwards';
        clearTimeout(this._notifyTimer);
        this._notifyTimer = setTimeout(() => el.style.display = 'none', 2000);
    }

    _fmt(ms) {
        const s = Math.floor(ms / 1000), m = Math.floor(s / 60);
        return `${m}:${(s % 60).toString().padStart(2,'0')}.${Math.floor((ms%1000)/10).toString().padStart(2,'0')}`;
    }

    _resize() {
        const w = window.innerWidth, h = window.innerHeight;
        this.renderer.setSize(w, h);
        this._positionHUDPanels();
    }

    /* ═══════════════ MAIN TICK ═══════════════ */
    _loop() {
        requestAnimationFrame(() => this._loop());
        const dt = Math.min(this.clock.getDelta(), 0.06);

        if (this.paused) {
            this._renderMultiSplit();
            return;
        }

        if (this.state === 'countdown') {
            this.cdTimer += dt;
            const v = 3 - Math.floor(this.cdTimer);
            if (v !== this.cdValue && v >= 0) {
                this.cdValue = v;
                this.$.countdownText.textContent = v === 0 ? 'GO!' : String(v);
                this.$.countdownText.style.animation = 'none';
                void this.$.countdownText.offsetWidth;
                this.$.countdownText.style.animation = 'countPop 0.4s cubic-bezier(.17,.67,.35,1.5)';
                if (v > 0) this.sound.playCountdownBeep(false);
            }
            if (this.cdTimer >= 3.2) this._go();
            for (let i = 0; i < this.targetPlayers; i++) {
                this._followCam(this.cameras[i], this.cars[i], dt);
            }
        }

        if (this.state === 'racing') {
            const now = performance.now();
            const t = now - this.raceStart;
            const kbP1 = this.keyboard.p1();
            const kbP2 = this.keyboard.p2();

            let topSpeedRatio = 0;

            for (let i = 0; i < this.targetPlayers; i++) {
                const car = this.cars[i];
                const p = this.players[i];
                const touchInput = p.input;

                const effectiveInput = {
                    forward:  touchInput.forward  || (i === 0 && kbP1.forward)  || (i === 1 && kbP2.forward),
                    backward: touchInput.backward || (i === 0 && kbP1.backward) || (i === 1 && kbP2.backward),
                    left:     touchInput.left     || (i === 0 && kbP1.left)     || (i === 1 && kbP2.left),
                    right:    touchInput.right    || (i === 0 && kbP1.right)    || (i === 1 && kbP2.right)
                };

                car.update(dt, effectiveInput, this.track, t);
                topSpeedRatio = Math.max(topSpeedRatio, Math.abs(car.speed) / car.maxSpeed);

                if (car.lap > car.lastLapNotify && car.lap > 0 && !car.finished) {
                    car.lastLapNotify = car.lap;
                    if (car.lap >= this.totalLaps) {
                        car.finished = true;
                        car.finishTime = t;
                        this._notify(`${car.name} FINISHED!`);
                        this.airConsole.sendToSlot(i, { type: 'vibrate', pattern: [100, 50, 250] });
                    } else if (car.lap === this.totalLaps - 1) {
                        this._notify(`${car.name} — FINAL LAP!`);
                        this.sound.playLapChime();
                    } else {
                        this._notify(`${car.name} — Lap ${car.lap + 1}`);
                        this.sound.playLapChime();
                    }
                }

                this._followCam(this.cameras[i], car, dt);

                const spdEl = document.getElementById(`spdVal${i}`);
                const lapEl = document.getElementById(`lapVal${i}`);
                const wwEl  = document.getElementById(`wwAlert${i}`);
                if (spdEl) spdEl.textContent = car.getSpeedKmh();
                if (lapEl) lapEl.textContent = Math.min(car.lap + 1, this.totalLaps);
                if (wwEl) wwEl.style.display = car.wrongWay ? 'block' : 'none';
            }

            this.sound.updateEngine(topSpeedRatio);
            this._handleMultiCarCollisions();
            this._drawMinimap();

            // Compute live rankings
            const ranked = this.cars
                .slice(0, this.targetPlayers)
                .map((car, idx) => ({ idx, prog: car.getRaceProgress(this.track), car }))
                .sort((a, b) => b.prog - a.prog);

            const ordLabels = ['1st', '2nd', '3rd', '4th'];
            const sendTele = now - this.lastTelemetryMs >= 250;
            if (sendTele) this.lastTelemetryMs = now;

            ranked.forEach((item, rankIdx) => {
                const posEl = document.getElementById(`posVal${item.idx}`);
                if (posEl) posEl.textContent = ordLabels[rankIdx] || `${rankIdx + 1}th`;

                if (sendTele) {
                    this.airConsole.sendToSlot(item.idx, {
                        type: 'telemetry',
                        pos: rankIdx + 1,
                        totalPlayers: this.targetPlayers,
                        lap: Math.min(item.car.lap + 1, this.totalLaps),
                        totalLaps: this.totalLaps,
                        wrongWay: item.car.wrongWay
                    });
                }
            });

            const activeCars = this.cars.slice(0, this.targetPlayers);
            const finishedCount = activeCars.filter(c => c.finished).length;
            if (finishedCount === this.targetPlayers) {
                this._finish();
            } else if (finishedCount > 0) {
                const firstFinish = Math.min(...activeCars.filter(c => c.finished).map(c => c.finishTime));
                if (t - firstFinish > 20000) {
                    activeCars.forEach(c => {
                        if (!c.finished) { c.finished = true; c.finishTime = t; }
                    });
                    this._finish();
                }
            }

            this.$.raceTime.textContent = this._fmt(t);
        }

        if (this.state === 'finished') {
            for (let i = 0; i < this.targetPlayers; i++) {
                this.cars[i].update(dt, { forward:false, backward:false, left:false, right:false }, this.track, 0);
                this._followCam(this.cameras[i], this.cars[i], dt);
            }
        }

        this._renderMultiSplit();
    }

    /* ═══════════════ MULTI-SPLIT RENDERING (2, 3, 4 PLAYERS) ═══════════════ */
    _renderMultiSplit() {
        const w = window.innerWidth, h = window.innerHeight;
        const N = this.targetPlayers;
        if (this.cameras.length < N) return;

        this.renderer.setScissorTest(true);

        if (N === 2) {
            const halfW = Math.floor(w / 2);
            this._renderViewport(0, 0, halfW, h, this.cameras[0]);
            this._renderViewport(halfW, 0, w - halfW, h, this.cameras[1]);
        } else if (N === 3) {
            const halfW = Math.floor(w / 2);
            const halfH = Math.floor(h / 2);
            this._renderViewport(0, halfH, halfW, h - halfH, this.cameras[0]);
            this._renderViewport(halfW, halfH, w - halfW, h - halfH, this.cameras[1]);
            this._renderViewport(0, 0, w, halfH, this.cameras[2]);
        } else if (N === 4) {
            const halfW = Math.floor(w / 2);
            const halfH = Math.floor(h / 2);
            this._renderViewport(0, halfH, halfW, h - halfH, this.cameras[0]);
            this._renderViewport(halfW, halfH, w - halfW, h - halfH, this.cameras[1]);
            this._renderViewport(0, 0, halfW, halfH, this.cameras[2]);
            this._renderViewport(halfW, 0, w - halfW, halfH, this.cameras[3]);
        }

        this.renderer.setScissorTest(false);
    }

    _renderViewport(x, y, w, h, camera) {
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        this.renderer.setViewport(x, y, w, h);
        this.renderer.setScissor(x, y, w, h);
        this.renderer.render(this.scene, camera);
    }
}

/* ═══════════════ LAUNCH ═══════════════ */
new Game();
