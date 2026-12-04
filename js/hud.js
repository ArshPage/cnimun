import { CAR_TYPES } from './config.js';
import { TRACKS } from './tracks.js';

export function formatTimeMs(ms) {
    if (!Number.isFinite(ms) || ms <= 0) return '0:00.00';
    const totalSec = Math.floor(ms / 1000);
    const min = Math.floor(totalSec / 60);
    const sec = (totalSec % 60).toString().padStart(2, '0');
    const cs = Math.floor((ms % 1000) / 10).toString().padStart(2, '0');
    return `${min}:${sec}.${cs}`;
}

export class HudManager {
    constructor(callbacks) {
        this.cb = callbacks;
        this.$ = {
            loadingOverlay: document.getElementById('loadingOverlay'),
            loadingBar: document.getElementById('loadingBar'),
            loadingText: document.getElementById('loadingText'),
            mobileLanding: document.getElementById('mobileLanding'),
            mobileCodeInput: document.getElementById('mobileCodeInput'),
            mobileGoBtn: document.getElementById('mobileGoBtn'),
            switchToHostBtn: document.getElementById('switchToHostBtn'),
            menu: document.getElementById('menu'),
            joinModal: document.getElementById('joinWithCodeModal'),
            hostJoinCodeInput: document.getElementById('hostJoinCodeInput'),
            hostJoinCodeGoBtn: document.getElementById('hostJoinCodeGoBtn'),
            closeJoinModalBtn: document.getElementById('closeJoinModalBtn'),
            openJoinModalBtn: document.getElementById('openJoinModalBtn'),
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
            trackSelect: document.getElementById('trackSelect'),
            trackRecordBadge: document.getElementById('trackRecordBadge'),
            catchupToggle: document.getElementById('catchupToggle'),
            botSelect: document.getElementById('botSelect'),
            lapNotify: document.getElementById('lapNotify'),
            modeSelector: document.getElementById('modeSelector'),
            slotsContainer: document.getElementById('slotsContainer'),
            qrcode: document.getElementById('qrcode'),
            connectUrlText: document.getElementById('connectUrlText'),
            roomCodeDisplay: document.getElementById('roomCodeDisplay'),
            hostConnHint: document.getElementById('hostConnHint'),
            copyInviteBtn: document.getElementById('copyInviteBtn'),
            splitDividers: document.getElementById('splitDividers'),
            pauseOverlay: document.getElementById('pauseOverlay'),
            pauseBtn: document.getElementById('pauseBtn'),
            resumeBtn: document.getElementById('resumeBtn'),
            pauseRestartBtn: document.getElementById('pauseRestartBtn'),
            pauseLobbyBtn: document.getElementById('pauseLobbyBtn'),
            muteBtn: document.getElementById('muteBtn'),
            fullscreenBtn: document.getElementById('fullscreenBtn'),
            settingsBtn: document.getElementById('settingsBtn'),
            settingsModal: document.getElementById('settingsModal'),
            closeSettingsBtn: document.getElementById('closeSettingsBtn'),
            volSlider: document.getElementById('volSlider'),
            sfxToggle: document.getElementById('sfxToggle'),
            musicToggle: document.getElementById('musicToggle'),
            qualitySelect: document.getElementById('qualitySelect'),
            fpsToggle: document.getElementById('fpsToggle'),
            howToBtn: document.getElementById('howToBtn'),
            howToModal: document.getElementById('howToModal'),
            closeHowToBtn: document.getElementById('closeHowToBtn'),
            fpsBadge: document.getElementById('fpsBadge'),
            debugPanel: document.getElementById('debugPanel'),
        };

        this.minimapCtx = this.$.minimapCanvas.getContext('2d');
        this.hudPanels = [];
        this.lastControllerUrl = '';
        this.debugVisible = false;
        this.showFps = false;

        this._populateTrackSelect();
        this._bindEvents();
    }

    _populateTrackSelect() {
        const sel = this.$.trackSelect;
        sel.innerHTML = '';
        for (const t of TRACKS) {
            const opt = document.createElement('option');
            opt.value = t.id;
            opt.textContent = `${t.name} (${t.subtitle})`;
            sel.appendChild(opt);
        }
        this.updateTrackRecord(TRACKS[0].id);
    }

    _bindEvents() {
        this.$.startBtn.onclick = () => this.cb.onStart();
        this.$.forceStartBtn.onclick = () => this.cb.onForceStart();
        this.$.restartBtn.onclick = () => this.cb.onRestart();
        this.$.menuBtn.onclick = () => this.cb.onBackToLobby();
        this.$.pauseBtn.onclick = () => this.cb.onTogglePause();
        this.$.resumeBtn.onclick = () => this.cb.onTogglePause(false);
        this.$.pauseRestartBtn.onclick = () => { this.cb.onTogglePause(false); this.cb.onRestart(); };
        this.$.pauseLobbyBtn.onclick = () => { this.cb.onTogglePause(false); this.cb.onBackToLobby(); };

        this.$.muteBtn.onclick = () => {
            const muted = this.cb.onToggleMute();
            this.$.muteBtn.textContent = muted ? '🔇' : '🔊';
        };

        this.$.fullscreenBtn.onclick = () => {
            if (!document.fullscreenElement) {
                document.documentElement.requestFullscreen().catch(() => {});
            } else {
                document.exitFullscreen().catch(() => {});
            }
        };

        // Lobby config controls
        this.$.modeSelector.addEventListener('click', (e) => {
            const btn = e.target.closest('.mode-btn');
            if (!btn) return;
            this.$.modeSelector.querySelectorAll('.mode-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            this.cb.onModeChange(parseInt(btn.dataset.players, 10));
        });

        this.$.trackSelect.addEventListener('change', () => {
            const id = this.$.trackSelect.value;
            this.updateTrackRecord(id);
            this.cb.onTrackChange(id);
        });

        this.$.botSelect.addEventListener('change', () => {
            this.cb.onBotsChange(this.$.botSelect.value);
        });

        this.$.copyInviteBtn.addEventListener('click', async () => {
            if (!this.lastControllerUrl) return;
            try {
                await navigator.clipboard.writeText(this.lastControllerUrl);
                this.$.copyInviteBtn.textContent = '✅ Link Copied!';
                setTimeout(() => { this.$.copyInviteBtn.textContent = '📋 Copy Invite Link'; }, 2000);
            } catch (e) {
                this.$.copyInviteBtn.textContent = '🔗 Copy from URL bar';
            }
        });

        // Settings Modal
        this.$.settingsBtn.onclick = () => { this.$.settingsModal.style.display = 'flex'; };
        this.$.closeSettingsBtn.onclick = () => { this.$.settingsModal.style.display = 'none'; };
        this.$.volSlider.oninput = () => this.cb.onSettingsChange({ volume: parseFloat(this.$.volSlider.value) });
        this.$.sfxToggle.onchange = () => this.cb.onSettingsChange({ sound: this.$.sfxToggle.checked });
        this.$.musicToggle.onchange = () => this.cb.onSettingsChange({ music: this.$.musicToggle.checked });
        this.$.qualitySelect.onchange = () => this.cb.onSettingsChange({ quality: this.$.qualitySelect.value });
        this.$.fpsToggle.onchange = () => {
            this.showFps = this.$.fpsToggle.checked;
            this.$.fpsBadge.style.display = this.showFps ? 'inline-block' : 'none';
        };

        // How to play Modal
        this.$.howToBtn.onclick = () => { this.$.howToModal.style.display = 'flex'; };
        this.$.closeHowToBtn.onclick = () => { this.$.howToModal.style.display = 'none'; };

        // Join with code modal & Mobile phone landing
        this.$.openJoinModalBtn.onclick = () => { this.$.joinModal.style.display = 'flex'; };
        this.$.closeJoinModalBtn.onclick = () => { this.$.joinModal.style.display = 'none'; };
        this.$.hostJoinCodeGoBtn.onclick = () => this._redirectToController(this.$.hostJoinCodeInput.value);
        this.$.mobileGoBtn.onclick = () => this._redirectToController(this.$.mobileCodeInput.value);
        this.$.switchToHostBtn.onclick = () => {
            this.$.mobileLanding.style.display = 'none';
            this.$.menu.style.display = 'flex';
        };
    }

    _redirectToController(rawCode) {
        const code = (rawCode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
        const suffix = code ? `?room=${code}#room=${code}` : '';
        window.location.href = `./controller.html${suffix}`;
    }

    maybeShowMobileLanding() {
        const isSmallTouch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches && window.innerWidth < 760;
        if (isSmallTouch) {
            this.$.menu.style.display = 'none';
            this.$.mobileLanding.style.display = 'flex';
            return true;
        }
        return false;
    }

    setLoadingProgress(done, total, label) {
        const pct = Math.round((done / Math.max(1, total)) * 100);
        this.$.loadingBar.style.width = `${pct}%`;
        this.$.loadingText.textContent = `Loaded ${label} (${done}/${total})`;
    }

    hideLoadingAndShowLobby() {
        this.$.loadingOverlay.style.display = 'none';
        if (!this.maybeShowMobileLanding()) {
            this.$.menu.style.display = 'flex';
        }
    }

    setRoomInfo(roomCode, errorHint = '') {
        this.$.roomCodeDisplay.textContent = roomCode;
        if (errorHint) {
            this.$.hostConnHint.textContent = errorHint;
            this.$.hostConnHint.style.color = '#f87171';
            return;
        }

        const isLocalhost = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
        if (isLocalhost) {
            this.$.hostConnHint.textContent = '⚠️ Localhost detected: open via your Wi-Fi IP (e.g. 192.168.x.x:3000) so phones can scan the QR.';
            this.$.hostConnHint.style.color = '#fbbf24';
        } else {
            this.$.hostConnHint.textContent = 'Ready! All players scan this 1 QR code or enter the Room Code.';
            this.$.hostConnHint.style.color = '#34d399';
        }

        const controllerUrl = new URL(`./controller.html?room=${roomCode}#room=${roomCode}`, window.location.href).href;
        this.lastControllerUrl = controllerUrl;
        const cleanHost = window.location.host + window.location.pathname.replace(/\/(index\.html)?$/, '');
        this.$.connectUrlText.textContent = `${cleanHost}/controller.html`;

        this.$.qrcode.innerHTML = '';
        if (window.QRCode) {
            new window.QRCode(this.$.qrcode, {
                text: controllerUrl,
                width: 156,
                height: 156,
                colorDark: '#000000',
                colorLight: '#ffffff',
                correctLevel: window.QRCode.CorrectLevel.M,
            });
        }
    }

    renderLobbySlots(players, targetPlayers, botsDifficulty) {
        const container = this.$.slotsContainer;
        container.innerHTML = '';

        let readyCount = 0;
        for (let i = 0; i < targetPlayers; i++) {
            const p = players[i];
            const card = document.createElement('div');
            const isReserved = !p.isConnected && !!p.playerId;
            const willBeBot = !p.isConnected && !p.playerId && botsDifficulty !== 'off';
            if (p.isConnected) readyCount++;

            card.className = `player-slot-card ${p.isConnected ? 'connected' : ''} ${isReserved ? 'disconnected-mid' : ''} ${willBeBot ? 'bot-slot' : ''}`;
            if (p.isConnected) card.style.borderColor = p.color;

            const tag = document.createElement('span');
            tag.className = 'slot-tag';
            tag.style.background = p.color;
            tag.textContent = i === 0 ? 'P1 LEADER' : `P${i + 1}`;

            const nameEl = document.createElement('span');
            nameEl.className = 'slot-name';
            nameEl.textContent = willBeBot ? `🤖 Bot ${i + 1}` : p.name;

            const metaEl = document.createElement('span');
            metaEl.className = 'slot-meta';
            const carLabel = CAR_TYPES[p.carType]?.label || 'Formula GP';
            metaEl.textContent = p.isConnected ? `${carLabel} · ${p.ping}ms` : carLabel;

            const statusEl = document.createElement('span');
            statusEl.className = 'slot-status';
            if (p.isConnected) statusEl.textContent = '📱 Connected';
            else if (isReserved) statusEl.textContent = '📡 Reconnecting...';
            else if (willBeBot) statusEl.textContent = `🤖 AI (${botsDifficulty})`;
            else statusEl.textContent = 'Waiting for phone...';

            card.append(tag, nameEl, metaEl, statusEl);
            container.appendChild(card);
        }

        const canStartWithBots = botsDifficulty !== 'off' && readyCount >= 1;
        const allHumans = readyCount === targetPlayers;
        this.$.startBtn.disabled = !(allHumans || canStartWithBots);
        if (allHumans) {
            this.$.startBtn.textContent = `🏁 START RACE (${readyCount}/${targetPlayers} Ready!)`;
        } else if (canStartWithBots) {
            this.$.startBtn.textContent = `🏁 START RACE (${readyCount} Phone + ${targetPlayers - readyCount} Bots)`;
        } else {
            this.$.startBtn.textContent = `⏳ WAITING FOR PLAYERS (${readyCount}/${targetPlayers})`;
        }
    }

    getSelectedLaps() { return parseInt(this.$.lapSelect.value, 10) || 3; }
    getSelectedTrackId() { return this.$.trackSelect.value; }
    isCatchupEnabled() { return this.$.catchupToggle.checked; }
    getBotDifficulty() { return this.$.botSelect.value; }

    setLobbySelections(opts) {
        if (!opts) return;
        if (opts.players) {
            this.$.modeSelector.querySelectorAll('.mode-btn').forEach(b => {
                b.classList.toggle('active', parseInt(b.dataset.players, 10) === opts.players);
            });
        }
        if (opts.trackId) {
            this.$.trackSelect.value = opts.trackId;
            this.updateTrackRecord(opts.trackId);
        }
        if (opts.laps) this.$.lapSelect.value = String(opts.laps);
        if (opts.bots) this.$.botSelect.value = opts.bots;
        if (typeof opts.catchup === 'boolean') this.$.catchupToggle.checked = opts.catchup;
    }

    /* ═══════════════ TRACK RECORDS (LOCALSTORAGE) ═══════════════ */
    _recordKey(trackId) { return `cnimun_track_record_${trackId}`; }

    getTrackRecord(trackId) {
        try {
            const raw = localStorage.getItem(this._recordKey(trackId));
            return raw ? JSON.parse(raw) : null;
        } catch (e) {
            return null;
        }
    }

    saveTrackRecordIfFaster(trackId, lapMs, driverName) {
        if (!Number.isFinite(lapMs) || lapMs <= 2000) return false;
        const prev = this.getTrackRecord(trackId);
        if (!prev || lapMs < prev.timeMs) {
            try {
                localStorage.setItem(this._recordKey(trackId), JSON.stringify({
                    timeMs: Math.round(lapMs),
                    name: String(driverName || 'Driver').slice(0, 12),
                }));
            } catch (e) {}
            this.updateTrackRecord(trackId);
            return true;
        }
        return false;
    }

    updateTrackRecord(trackId) {
        const rec = this.getTrackRecord(trackId);
        this.$.trackRecordBadge.textContent = rec
            ? `🏆 Track Record: ${formatTimeMs(rec.timeMs)} (${rec.name})`
            : '🏆 Track Record: --:--.--';
    }

    /* ═══════════════ RACE HUD & VIEWPORT ANCHORING ═══════════════ */
    showCountdown(valText) {
        this.$.menu.style.display = 'none';
        this.$.mobileLanding.style.display = 'none';
        this.$.results.style.display = 'none';
        this.$.pauseOverlay.style.display = 'none';
        this.$.countdown.style.display = 'flex';
        this.$.hud.style.display = 'block';
        this.$.pauseBtn.style.display = 'inline-block';
        this.$.countdownText.textContent = valText;
        this.$.countdownText.style.animation = 'none';
        void this.$.countdownText.offsetWidth;
        this.$.countdownText.style.animation = 'countPop 0.4s cubic-bezier(.17,.67,.35,1.5)';
    }

    hideCountdown() {
        this.$.countdown.style.display = 'none';
    }

    showPause(show) {
        this.$.pauseOverlay.style.display = show ? 'flex' : 'none';
    }

    showLobby() {
        this.$.menu.style.display = 'flex';
        this.$.countdown.style.display = 'none';
        this.$.hud.style.display = 'none';
        this.$.results.style.display = 'none';
        this.$.pauseOverlay.style.display = 'none';
        this.$.pauseBtn.style.display = 'none';
        this.$.splitDividers.innerHTML = '';
    }

    buildRaceHUD(players, cars, count, totalLaps, viewports) {
        const container = this.$.hudPanelsContainer;
        container.innerHTML = '';
        this.hudPanels = [];

        for (let i = 0; i < count; i++) {
            const p = players[i];
            const car = cars[i];
            const panel = document.createElement('div');
            panel.className = 'hud-panel';

            const topRow = document.createElement('div');
            topRow.className = 'player-tag';

            const nameWrap = document.createElement('span');
            const slotBadge = document.createElement('strong');
            slotBadge.style.color = p.color;
            slotBadge.textContent = `P${i + 1} `;
            const nameSpan = document.createElement('span');
            nameSpan.textContent = car.isBot ? `🤖 ${car.name}` : car.name;
            nameWrap.append(slotBadge, nameSpan);

            const posEl = document.createElement('span');
            posEl.className = 'pos-pill';
            posEl.textContent = '1st';
            topRow.append(nameWrap, posEl);

            const speedRow = document.createElement('div');
            speedRow.className = 'hud-row';
            const speedLbl = document.createElement('span');
            speedLbl.className = 'hud-label';
            speedLbl.textContent = 'Speed';
            const speedVal = document.createElement('span');
            speedVal.className = 'hud-value';
            speedVal.textContent = '0 km/h';
            speedRow.append(speedLbl, speedVal);

            const lapRow = document.createElement('div');
            lapRow.className = 'hud-row';
            const lapLbl = document.createElement('span');
            lapLbl.className = 'hud-label';
            lapLbl.textContent = 'Lap';
            const lapVal = document.createElement('span');
            lapVal.className = 'hud-value';
            lapVal.textContent = `1 / ${totalLaps}`;
            lapRow.append(lapLbl, lapVal);

            const barTrack = document.createElement('div');
            barTrack.className = 'drift-meter-track';
            const barFill = document.createElement('div');
            barFill.className = 'drift-meter-fill';
            barTrack.appendChild(barFill);

            const wwAlert = document.createElement('div');
            wwAlert.className = 'hud-alert alert-wrongway';
            wwAlert.textContent = '⚠️ WRONG WAY';
            wwAlert.style.display = 'none';

            const dcAlert = document.createElement('div');
            dcAlert.className = 'hud-alert alert-offline';
            dcAlert.textContent = '📡 DISCONNECTED';
            dcAlert.style.display = 'none';

            panel.append(topRow, speedRow, lapRow, barTrack, wwAlert, dcAlert);
            container.appendChild(panel);
            this.hudPanels.push({ panel, posEl, speedVal, lapVal, barFill, wwAlert, dcAlert });
        }

        this.layoutRaceHUD(count, viewports);
        this.updateDividers(count);
    }

    layoutRaceHUD(count, viewports) {
        const margin = 12;
        for (let i = 0; i < count && i < this.hudPanels.length && i < viewports.length; i++) {
            const vp = viewports[i];
            const el = this.hudPanels[i].panel;
            const scale = Math.min(1.45, Math.max(0.82, vp.domW / 560));
            // Offset top-row viewports below top utility bar and centered timer
            const topPad = vp.domTop === 0 ? 50 : margin;

            el.style.transformOrigin = 'top left';
            el.style.transform = `scale(${scale.toFixed(3)})`;
            el.style.left = `${vp.domLeft + margin}px`;
            el.style.top = `${vp.domTop + topPad}px`;
            el.style.right = 'auto';
            el.style.bottom = 'auto';
        }

        const mm = this.$.minimapCanvas;
        if (count === 4) {
            mm.style.top = '50%';
            mm.style.bottom = 'auto';
            mm.style.transform = 'translate(-50%, -50%)';
        } else {
            mm.style.top = 'auto';
            mm.style.bottom = '12px';
            mm.style.transform = 'translateX(-50%)';
        }
    }

    updateDividers(count) {
        const d = this.$.splitDividers;
        d.innerHTML = '';
        if (count === 2) {
            d.innerHTML = '<div class="divider-v" style="left:50%;"></div>';
        } else if (count === 3) {
            d.innerHTML = '<div class="divider-v" style="left:50%; height:50%; bottom:auto;"></div><div class="divider-h" style="top:50%;"></div>';
        } else if (count === 4) {
            d.innerHTML = '<div class="divider-v" style="left:50%;"></div><div class="divider-h" style="top:50%;"></div>';
        }
    }

    updateRaceHUD(cars, players, count, totalLaps, rankedIndices, raceElapsedMs) {
        const ordLabels = ['1st', '2nd', '3rd', '4th'];
        this.$.raceTime.textContent = formatTimeMs(raceElapsedMs);

        for (let r = 0; r < rankedIndices.length; r++) {
            const idx = rankedIndices[r];
            const h = this.hudPanels[idx];
            const car = cars[idx];
            const p = players[idx];
            if (!h) continue;

            h.posEl.textContent = ordLabels[r] || `${r + 1}th`;
            h.speedVal.textContent = `${car.getSpeedKmh()} km/h`;
            h.lapVal.textContent = `${Math.min(car.lap + 1, totalLaps)} / ${totalLaps}`;

            // Drift charge / Boost meter fill
            let pct = 0;
            let barColor = '#38bdf8';
            if (car.boostTimer > 0) {
                pct = Math.min(100, (car.boostTimer / 1.5) * 100);
                barColor = '#22d3ee';
            } else if (car.drifting) {
                pct = Math.min(100, (car.driftTime / 1.45) * 100);
                barColor = car.driftTime >= 1.45 ? '#a855f7' : car.driftTime >= 0.65 ? '#f59e0b' : '#94a3b8';
            }
            h.barFill.style.width = `${Math.round(pct)}%`;
            h.barFill.style.background = barColor;

            h.wwAlert.style.display = car.wrongWay ? 'block' : 'none';
            const lostPhone = !car.isBot && !!p.playerId && !p.isConnected;
            h.dcAlert.style.display = lostPhone ? 'block' : 'none';
        }
    }

    drawMinimap(track, cars, players, count) {
        if (!track) return;
        const ctx = this.minimapCtx;
        const w = 128, h = 128, pad = 10;
        ctx.clearRect(0, 0, w, h);

        const b = track.bounds;
        const spanX = Math.max(1, b.maxX - b.minX);
        const spanZ = Math.max(1, b.maxZ - b.minZ);
        const scale = Math.min((w - pad * 2) / spanX, (h - pad * 2) / spanZ);
        const offX = (w - spanX * scale) * 0.5;
        const offY = (h - spanZ * scale) * 0.5;

        const toMiniX = (x) => offX + (x - b.minX) * scale;
        const toMiniY = (z) => offY + (z - b.minZ) * scale;

        ctx.beginPath();
        for (let i = 0; i < track.pts.length; i += 8) {
            const mx = toMiniX(track.pts[i].x);
            const my = toMiniY(track.pts[i].z);
            if (i === 0) ctx.moveTo(mx, my);
            else ctx.lineTo(mx, my);
        }
        ctx.closePath();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
        ctx.lineWidth = 4;
        ctx.stroke();

        // Start line marker
        ctx.fillStyle = '#fff';
        ctx.fillRect(toMiniX(track.pts[0].x) - 3, toMiniY(track.pts[0].z) - 3, 6, 6);

        for (let i = 0; i < count; i++) {
            const car = cars[i];
            ctx.beginPath();
            ctx.arc(toMiniX(car.position.x), toMiniY(car.position.z), 4.5, 0, Math.PI * 2);
            ctx.fillStyle = players[i].color;
            ctx.fill();
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 1.4;
            ctx.stroke();
        }
    }

    notifyLap(text) {
        const el = this.$.lapNotify;
        el.textContent = text;
        el.style.display = 'block';
        el.style.animation = 'none';
        void el.offsetWidth;
        el.style.animation = 'notifySlide 1.8s ease-out forwards';
        clearTimeout(this._notifyTimer);
        this._notifyTimer = setTimeout(() => { el.style.display = 'none'; }, 1900);
    }

    showResults(rankedEntries, newRecordHolder) {
        this.$.pauseBtn.style.display = 'none';
        this.$.pauseOverlay.style.display = 'none';

        const winner = rankedEntries[0];
        this.$.winnerTitle.textContent = `🏆 ${winner.car.name} WINS!`;

        const container = this.$.resultsText;
        container.innerHTML = '';

        const banner = document.createElement('div');
        banner.className = 'winner-line';
        banner.textContent = `🥇 ${winner.car.name} takes the checkered flag!`;
        container.appendChild(banner);

        if (newRecordHolder) {
            const recDiv = document.createElement('div');
            recDiv.className = 'new-record-banner';
            recDiv.textContent = `✨ NEW TRACK RECORD: ${formatTimeMs(newRecordHolder.timeMs)} by ${newRecordHolder.name}!`;
            container.appendChild(recDiv);
        }

        const table = document.createElement('table');
        table.className = 'results-table';
        table.innerHTML = '<thead><tr><th>Pos</th><th>Driver</th><th>Total</th><th>Best Lap</th></tr></thead>';
        const tbody = document.createElement('tbody');

        const medals = ['🥇', '🥈', '🥉', '#4'];
        rankedEntries.forEach((entry, rankIdx) => {
            const tr = document.createElement('tr');
            const tdPos = document.createElement('td');
            tdPos.textContent = medals[rankIdx] || `#${rankIdx + 1}`;

            const tdName = document.createElement('td');
            const dot = document.createElement('span');
            dot.className = 'color-dot';
            dot.style.background = entry.player.color;
            tdName.appendChild(dot);
            tdName.appendChild(document.createTextNode(entry.car.isBot ? `🤖 ${entry.car.name}` : entry.car.name));

            const tdTotal = document.createElement('td');
            tdTotal.textContent = entry.car.finished ? formatTimeMs(entry.car.finishTime) : 'DNF';

            const tdBest = document.createElement('td');
            tdBest.textContent = entry.car.bestLapTime < Infinity ? formatTimeMs(entry.car.bestLapTime) : '--';

            tr.append(tdPos, tdName, tdTotal, tdBest);
            tbody.appendChild(tr);
        });
        table.appendChild(tbody);
        container.appendChild(table);

        this.$.results.style.display = 'flex';
    }

    toggleDebugPanel() {
        this.debugVisible = !this.debugVisible;
        this.$.debugPanel.style.display = this.debugVisible ? 'block' : 'none';
    }

    updateStatsAndDebug(fps, frameMs, quality, roomCode, players, cars, count) {
        if (this.showFps) {
            this.$.fpsBadge.textContent = `${Math.round(fps)} FPS`;
        }
        if (this.debugVisible) {
            const lines = [
                `FPS: ${fps.toFixed(1)} (${frameMs.toFixed(2)} ms) | Quality: ${quality} | Room: ${roomCode}`,
            ];
            for (let i = 0; i < count; i++) {
                const p = players[i];
                const c = cars[i];
                const inp = p.input;
                const keys = `${inp.forward ? 'F' : '-'}${inp.backward ? 'B' : '-'}${inp.left ? 'L' : '-'}${inp.right ? 'R' : '-'}${inp.drift ? 'D' : '-'}`;
                lines.push(`P${i + 1} ${c.name} [${c.isBot ? 'BOT' : p.isConnected ? `${p.ping}ms` : 'OFF'}]: spd=${c.getSpeedKmh()} lap=${c.lap} cp=${c.nextCP} inp=${keys}`);
            }
            this.$.debugPanel.textContent = lines.join('\n');
        }
    }
}
