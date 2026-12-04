import { ICE_CONFIG, NETWORK_CONFIG } from './config.js';

(function () {
    let peer = null;
    let conn = null;
    let connectTimer = null;
    let heartbeatTimer = null;
    let pingTimer = null;
    let reconnectTimer = null;
    let reconnectAttempts = 0;
    let intentionalLeave = false;
    let lastPongMs = 0;
    let lastRtt = 0;

    let wakeLock = null;
    let selectedColor = '#e83030';
    let selectedCarType = 'formula';
    let roomCode = '';
    let playerName = 'Player';
    let isLeader = false;
    let currentGameState = 'join';
    let rotateDismissed = false;

    // Settings persisted in sessionStorage
    const settings = {
        sensitivity: 1.0,
        tilt: false,
        autoGas: false,
        leftHanded: false,
        haptics: true,
    };

    function getPlayerId() {
        try {
            let pid = sessionStorage.getItem('cnimun_player_id');
            if (!pid) {
                pid = 'p_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
                sessionStorage.setItem('cnimun_player_id', pid);
            }
            return pid;
        } catch (e) {
            return 'p_' + Math.random().toString(36).slice(2, 10);
        }
    }
    const playerId = getPlayerId();

    const inputState = {
        forward: false,
        backward: false,
        left: false,
        right: false,
        drift: false,
        respawn: false,
        steer: 0,
    };
    let tiltSteer = 0;
    let respawnHoldTimer = null;

    const el = {
        rotateOverlay: document.getElementById('rotateOverlay'),
        dismissRotateBtn: document.getElementById('dismissRotateBtn'),
        reconnectingOverlay: document.getElementById('reconnectingOverlay'),
        reconnectDetail: document.getElementById('reconnectDetail'),
        cancelReconnectBtn: document.getElementById('cancelReconnectBtn'),

        joinScreen: document.getElementById('joinScreen'),
        waitingScreen: document.getElementById('waitingScreen'),
        countdownScreen: document.getElementById('countdownScreen'),
        gamepadScreen: document.getElementById('gamepadScreen'),
        pausedScreen: document.getElementById('pausedScreen'),
        finishedScreen: document.getElementById('finishedScreen'),
        spectatorScreen: document.getElementById('spectatorScreen'),

        roomCodeInput: document.getElementById('roomCodeInput'),
        playerNameInput: document.getElementById('playerNameInput'),
        carTypeSelect: document.getElementById('carTypeSelect'),
        colorPicker: document.getElementById('colorPicker'),
        joinBtn: document.getElementById('joinBtn'),
        joinStatus: document.getElementById('joinStatus'),

        waitSlotTag: document.getElementById('waitSlotTag'),
        waitName: document.getElementById('waitName'),
        leaderLobbyControls: document.getElementById('leaderLobbyControls'),
        leaderStartBtn: document.getElementById('leaderStartBtn'),
        waitSettingsBtn: document.getElementById('waitSettingsBtn'),
        waitLeaveBtn: document.getElementById('waitLeaveBtn'),

        phoneCountdownNum: document.getElementById('phoneCountdownNum'),

        playerSlotTag: document.getElementById('playerSlotTag'),
        badgeName: document.getElementById('badgeName'),
        posBadge: document.getElementById('posBadge'),
        lapBadge: document.getElementById('lapBadge'),
        pingBadge: document.getElementById('pingBadge'),
        wrongWayBanner: document.getElementById('wrongWayBanner'),
        connStatus: document.getElementById('connStatus'),
        btnRespawn: document.getElementById('btnRespawn'),
        btnPadPause: document.getElementById('btnPadPause'),
        btnPadSettings: document.getElementById('btnPadSettings'),

        padLayout: document.getElementById('padLayout'),
        steerZone: document.getElementById('steerZone'),
        btnLeft: document.getElementById('btnLeft'),
        btnRight: document.getElementById('btnRight'),
        btnGas: document.getElementById('btnGas'),
        btnBrake: document.getElementById('btnBrake'),

        leaderPauseControls: document.getElementById('leaderPauseControls'),
        leaderResumeBtn: document.getElementById('leaderResumeBtn'),
        leaderPauseRestartBtn: document.getElementById('leaderPauseRestartBtn'),
        leaderPauseLobbyBtn: document.getElementById('leaderPauseLobbyBtn'),
        pausedLeaveBtn: document.getElementById('pausedLeaveBtn'),

        resultPosText: document.getElementById('resultPosText'),
        resultWinnerLine: document.getElementById('resultWinnerLine'),
        resultTotalTime: document.getElementById('resultTotalTime'),
        resultBestLap: document.getElementById('resultBestLap'),
        leaderResultControls: document.getElementById('leaderResultControls'),
        leaderRaceAgainBtn: document.getElementById('leaderRaceAgainBtn'),
        leaderLobbyBtn: document.getElementById('leaderLobbyBtn'),
        resultLeaveBtn: document.getElementById('resultLeaveBtn'),

        spectatorMsg: document.getElementById('spectatorMsg'),
        spectatorRetryBtn: document.getElementById('spectatorRetryBtn'),
        spectatorLeaveBtn: document.getElementById('spectatorLeaveBtn'),

        ctrlSettingsModal: document.getElementById('ctrlSettingsModal'),
        sensSlider: document.getElementById('sensSlider'),
        tiltToggle: document.getElementById('tiltToggle'),
        autoGasToggle: document.getElementById('autoGasToggle'),
        leftHandToggle: document.getElementById('leftHandToggle'),
        hapticToggle: document.getElementById('hapticToggle'),
        tiltStatusHint: document.getElementById('tiltStatusHint'),
        closeCtrlSettingsBtn: document.getElementById('closeCtrlSettingsBtn'),
        settingsLeaveBtn: document.getElementById('settingsLeaveBtn'),
    };

    function detectRoomCode() {
        const params = new URLSearchParams(window.location.search);
        if (params.has('room')) return params.get('room').trim().toUpperCase();
        if (window.location.hash) {
            const m = window.location.hash.match(/room=([A-Za-z0-9]+)/i);
            if (m) return m[1].toUpperCase();
        }
        try { return localStorage.getItem('last_room_code') || ''; } catch (e) { return ''; }
    }

    roomCode = detectRoomCode();
    if (roomCode) el.roomCodeInput.value = roomCode;
    try {
        const savedName = sessionStorage.getItem('cnimun_player_name');
        if (savedName) el.playerNameInput.value = savedName;
    } catch (e) {}

    function showScreen(name) {
        currentGameState = name;
        const map = {
            join: el.joinScreen,
            lobby: el.waitingScreen,
            countdown: el.countdownScreen,
            racing: el.gamepadScreen,
            paused: el.pausedScreen,
            finished: el.finishedScreen,
            spectator: el.spectatorScreen,
        };
        for (const [k, node] of Object.entries(map)) {
            node.style.display = k === name ? 'flex' : 'none';
        }
        checkOrientation();
    }

    function vibrate(pattern) {
        if (!settings.haptics) return;
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
            try { navigator.vibrate(pattern); } catch (e) {}
        }
    }

    function checkOrientation() {
        if (currentGameState !== 'racing' || rotateDismissed) {
            el.rotateOverlay.style.display = 'none';
            return;
        }
        const isPortrait = window.innerHeight > window.innerWidth * 1.05;
        el.rotateOverlay.style.display = isPortrait ? 'flex' : 'none';
    }
    window.addEventListener('resize', checkOrientation);
    window.addEventListener('orientationchange', checkOrientation);
    el.dismissRotateBtn.addEventListener('click', () => {
        rotateDismissed = true;
        el.rotateOverlay.style.display = 'none';
    });

    async function requestWakeLock() {
        if (!('wakeLock' in navigator)) return;
        try { wakeLock = await navigator.wakeLock.request('screen'); } catch (e) {}
    }

    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
            if (currentGameState !== 'join') requestWakeLock();
            if (roomCode && currentGameState !== 'join' && !intentionalLeave && (!conn || !conn.open)) {
                startAutoReconnect();
            }
        }
    });

    // Color & car pickers
    el.colorPicker.addEventListener('click', (e) => {
        const btn = e.target.closest('.color-btn');
        if (!btn) return;
        el.colorPicker.querySelectorAll('.color-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        selectedColor = btn.dataset.color;
    });

    el.joinBtn.addEventListener('click', () => {
        roomCode = el.roomCodeInput.value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
        playerName = el.playerNameInput.value.trim() || 'Player';
        selectedCarType = el.carTypeSelect.value || 'formula';

        if (!roomCode) {
            setJoinStatus('⚠️ Please enter the 4-character Room Code from the TV.', '#fbbf24');
            return;
        }
        try {
            localStorage.setItem('last_room_code', roomCode);
            sessionStorage.setItem('cnimun_player_name', playerName);
        } catch (e) {}

        intentionalLeave = false;
        reconnectAttempts = 0;
        connectToHost(false);
    });

    function setJoinStatus(text, color) {
        el.joinStatus.textContent = text;
        el.joinStatus.style.color = color || '#e2e8f0';
    }

    function clearNetworkTimers() {
        if (connectTimer) { clearTimeout(connectTimer); connectTimer = null; }
        if (heartbeatTimer) { clearInterval(heartbeatTimer); heartbeatTimer = null; }
        if (pingTimer) { clearInterval(pingTimer); pingTimer = null; }
    }

    function connectToHost(isAutoReconnect) {
        clearNetworkTimers();
        if (!isAutoReconnect) {
            setJoinStatus('🔄 Connecting to TV host...', '#38bdf8');
            el.joinBtn.disabled = true;
        } else {
            el.reconnectingOverlay.style.display = 'flex';
            el.reconnectDetail.textContent = `Reconnecting to room ${roomCode} (attempt ${reconnectAttempts + 1})...`;
        }

        if (peer) {
            try { peer.destroy(); } catch (e) {}
            peer = null;
        }

        let registered = false;
        connectTimer = setTimeout(() => {
            if (!registered) {
                if (peer) { try { peer.destroy(); } catch (e) {} }
                if (isAutoReconnect) {
                    scheduleNextReconnect();
                } else {
                    failToJoin(`⏱️ Timed out reaching room "${roomCode}". Check code & retry.`);
                }
            }
        }, 8000);

        peer = new window.Peer(null, {
            debug: 0,
            config: ICE_CONFIG,
        });

        peer.on('open', () => {
            const hostPeerId = `cnimun-${roomCode}`;
            // Reliable ordered channel prevents dropped button-release packets
            conn = peer.connect(hostPeerId, { reliable: true });

            conn.on('open', () => {
                if (!isAutoReconnect) setJoinStatus('✅ Connected! Registering driver...', '#38bdf8');
                conn.send({
                    type: 'register',
                    playerId,
                    name: playerName,
                    color: selectedColor,
                    carType: selectedCarType,
                });
            });

            conn.on('data', (data) => {
                lastPongMs = performance.now();
                if (data && data.type === 'registered') {
                    registered = true;
                    reconnectAttempts = 0;
                    if (connectTimer) { clearTimeout(connectTimer); connectTimer = null; }
                    el.reconnectingOverlay.style.display = 'none';
                }
                handleHostMessage(data);
            });

            conn.on('close', () => {
                if (!intentionalLeave && currentGameState !== 'join') {
                    startAutoReconnect();
                } else if (!registered && !isAutoReconnect) {
                    failToJoin('Connection closed by host.');
                }
            });

            conn.on('error', () => {
                if (!intentionalLeave && currentGameState !== 'join') {
                    startAutoReconnect();
                }
            });
        });

        peer.on('error', (err) => {
            if (connectTimer) { clearTimeout(connectTimer); connectTimer = null; }
            if (err.type === 'peer-unavailable') {
                if (isAutoReconnect) {
                    scheduleNextReconnect();
                } else {
                    failToJoin(`❌ Room "${roomCode}" not found! Check the TV screen.`);
                }
            } else if (isAutoReconnect) {
                scheduleNextReconnect();
            } else {
                failToJoin('❌ Network error (' + (err.type || 'unknown') + '). Please retry.');
            }
        });
    }

    function startAutoReconnect() {
        if (intentionalLeave || !roomCode) return;
        el.connStatus.className = 'conn-dot offline';
        resetInputs();
        if (reconnectTimer) return;
        connectToHost(true);
    }

    function scheduleNextReconnect() {
        if (intentionalLeave || currentGameState === 'join') return;
        const delay = Math.min(5000, 800 * Math.pow(1.6, reconnectAttempts));
        reconnectAttempts++;
        el.reconnectingOverlay.style.display = 'flex';
        el.reconnectDetail.textContent = `Host unreachable. Retrying in ${(delay / 1000).toFixed(1)}s...`;
        reconnectTimer = setTimeout(() => {
            reconnectTimer = null;
            connectToHost(true);
        }, delay);
    }

    function failToJoin(msg) {
        clearNetworkTimers();
        if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
        el.reconnectingOverlay.style.display = 'none';
        el.joinBtn.disabled = false;
        showScreen('join');
        setJoinStatus(msg, '#f87171');
    }

    function leaveGame() {
        intentionalLeave = true;
        clearNetworkTimers();
        if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
        if (conn && conn.open) {
            try { conn.send({ type: 'leave' }); } catch (e) {}
        }
        if (peer) { try { peer.destroy(); } catch (e) {} peer = null; }
        resetInputs();
        el.reconnectingOverlay.style.display = 'none';
        el.ctrlSettingsModal.style.display = 'none';
        el.joinBtn.disabled = false;
        showScreen('join');
        setJoinStatus('Left room.', '#94a3b8');
    }

    function formatMs(ms) {
        if (!ms || ms <= 0) return '--';
        const s = Math.floor(ms / 1000);
        const m = Math.floor(s / 60);
        return `${m}:${(s % 60).toString().padStart(2, '0')}.${Math.floor((ms % 1000) / 10).toString().padStart(2, '0')}`;
    }

    function handleHostMessage(data) {
        if (!data || typeof data !== 'object') return;

        if (data.type === 'registered') {
            selectedColor = data.color || selectedColor;
            playerName = data.name || playerName;
            isLeader = !!data.isLeader;

            el.waitSlotTag.textContent = data.slot;
            el.waitSlotTag.style.background = selectedColor;
            el.waitName.textContent = playerName;

            el.playerSlotTag.textContent = data.slot;
            el.playerSlotTag.style.background = selectedColor;
            el.badgeName.textContent = playerName;

            el.leaderLobbyControls.style.display = isLeader ? 'block' : 'none';
            el.leaderPauseControls.style.display = isLeader ? 'flex' : 'none';
            el.leaderResultControls.style.display = isLeader ? 'flex' : 'none';
            el.btnPadPause.style.display = isLeader ? 'inline-block' : 'none';

            el.connStatus.className = 'conn-dot online';
            el.joinBtn.disabled = false;
            lastPongMs = performance.now();

            const targetScreen = data.gameState === 'racing'
                ? 'racing'
                : data.gameState === 'paused'
                    ? 'paused'
                    : data.gameState === 'countdown'
                        ? 'countdown'
                        : 'lobby';
            showScreen(targetScreen);
            requestWakeLock();

            // Always-on 20 Hz (50 ms) input heartbeat eliminates stuck-throttle bugs
            if (heartbeatTimer) clearInterval(heartbeatTimer);
            heartbeatTimer = setInterval(() => {
                sendInput();
            }, NETWORK_CONFIG.HEARTBEAT_MS);

            // Ping / Pong RTT monitor + dead-connection detector
            if (pingTimer) clearInterval(pingTimer);
            pingTimer = setInterval(() => {
                if (!conn || !conn.open) return;
                const now = performance.now();
                if (now - lastPongMs > NETWORK_CONFIG.RECONNECT_DEAD_MS) {
                    startAutoReconnect();
                    return;
                }
                conn.send({ type: 'ping', ts: now, rtt: lastRtt });
            }, NETWORK_CONFIG.PING_INTERVAL_MS);
        } else if (data.type === 'pong' && typeof data.ts === 'number') {
            lastRtt = Math.max(1, Math.round(performance.now() - data.ts));
            el.pingBadge.textContent = `${lastRtt} ms`;
        } else if (data.type === 'state') {
            if (data.state === 'lobby') {
                resetInputs();
                showScreen('lobby');
            } else if (data.state === 'countdown') {
                el.phoneCountdownNum.textContent = String(data.count || 3);
                showScreen('countdown');
            } else if (data.state === 'racing') {
                showScreen('racing');
            } else if (data.state === 'paused') {
                resetInputs();
                showScreen('paused');
            } else if (data.state === 'finished') {
                resetInputs();
                el.resultPosText.textContent = data.pos === 1 ? '🥇 #1 WINNER!' : `#${data.pos}`;
                el.resultWinnerLine.textContent = `Winner: ${data.winnerName || 'Driver'}`;
                el.resultTotalTime.textContent = formatMs(data.totalTime);
                el.resultBestLap.textContent = formatMs(data.bestLap);
                showScreen('finished');
            }
        } else if (data.type === 'telemetry') {
            const ord = ['1st', '2nd', '3rd', '4th'][data.pos - 1] || `${data.pos}th`;
            el.posBadge.textContent = ord;
            el.lapBadge.textContent = `LAP ${data.lap}/${data.totalLaps}`;
            el.wrongWayBanner.style.display = data.wrongWay ? 'inline-block' : 'none';
        } else if (data.type === 'spectator_wait') {
            clearNetworkTimers();
            el.spectatorMsg.textContent = data.reason || 'Race in progress!';
            showScreen('spectator');
        } else if (data.type === 'kick') {
            failToJoin(data.reason || 'Room is full or rejected.');
        } else if (data.type === 'vibrate') {
            vibrate(data.pattern || 100);
        }
    }

    function sendLeaderAction(action) {
        if (conn && conn.open && isLeader) {
            conn.send({ type: 'leaderAction', action });
            vibrate(25);
        }
    }

    function resetInputs() {
        inputState.forward = false;
        inputState.backward = false;
        inputState.left = false;
        inputState.right = false;
        inputState.drift = false;
        inputState.respawn = false;
        inputState.steer = 0;
        [el.btnLeft, el.btnRight, el.btnGas, el.btnBrake].forEach(b => b.classList.remove('pressed'));
    }

    function sendInput() {
        if (!conn || !conn.open || currentGameState !== 'racing') return;
        const effectiveForward = settings.autoGas ? !inputState.backward : inputState.forward;
        const effectiveSteer = settings.tilt && Math.abs(tiltSteer) > 0.04
            ? Math.max(-1, Math.min(1, tiltSteer * settings.sensitivity))
            : Math.max(-1, Math.min(1, ((inputState.left ? 1 : 0) - (inputState.right ? 1 : 0)) * settings.sensitivity));

        conn.send({
            type: 'input',
            input: {
                forward: effectiveForward,
                backward: inputState.backward,
                left: effectiveSteer > 0.12,
                right: effectiveSteer < -0.12,
                drift: inputState.backward,
                respawn: inputState.respawn,
                steer: effectiveSteer,
            },
        });
    }

    // Leader, Leave, Spectator & Settings Buttons
    el.leaderStartBtn.onclick = () => sendLeaderAction('start');
    el.btnPadPause.onclick = () => sendLeaderAction('pause');
    el.leaderResumeBtn.onclick = () => sendLeaderAction('resume');
    el.leaderPauseRestartBtn.onclick = () => sendLeaderAction('restart');
    el.leaderPauseLobbyBtn.onclick = () => sendLeaderAction('lobby');
    el.leaderRaceAgainBtn.onclick = () => sendLeaderAction('restart');
    el.leaderLobbyBtn.onclick = () => sendLeaderAction('lobby');

    [el.waitLeaveBtn, el.pausedLeaveBtn, el.resultLeaveBtn, el.settingsLeaveBtn, el.cancelReconnectBtn, el.spectatorLeaveBtn]
        .forEach(btn => { btn.onclick = () => leaveGame(); });

    el.spectatorRetryBtn.onclick = () => connectToHost(false);

    // Respawn hold button (hold 1s triggers respawn)
    const startRespawnHold = (e) => {
        e.preventDefault();
        el.btnRespawn.classList.add('holding');
        clearTimeout(respawnHoldTimer);
        respawnHoldTimer = setTimeout(() => {
            inputState.respawn = true;
            sendInput();
            vibrate([60, 30, 60]);
            setTimeout(() => { inputState.respawn = false; }, 120);
        }, 900);
    };
    const cancelRespawnHold = () => {
        clearTimeout(respawnHoldTimer);
        el.btnRespawn.classList.remove('holding');
        inputState.respawn = false;
    };
    el.btnRespawn.addEventListener('pointerdown', startRespawnHold);
    el.btnRespawn.addEventListener('pointerup', cancelRespawnHold);
    el.btnRespawn.addEventListener('pointercancel', cancelRespawnHold);
    el.btnRespawn.addEventListener('pointerleave', cancelRespawnHold);

    // Settings sheet
    el.waitSettingsBtn.onclick = () => { el.ctrlSettingsModal.style.display = 'flex'; };
    el.btnPadSettings.onclick = () => { el.ctrlSettingsModal.style.display = 'flex'; };
    el.closeCtrlSettingsBtn.onclick = () => { el.ctrlSettingsModal.style.display = 'none'; };

    el.sensSlider.oninput = () => { settings.sensitivity = parseFloat(el.sensSlider.value) || 1.0; };
    el.autoGasToggle.onchange = () => { settings.autoGas = el.autoGasToggle.checked; };
    el.leftHandToggle.onchange = () => {
        settings.leftHanded = el.leftHandToggle.checked;
        el.padLayout.classList.toggle('left-handed', settings.leftHanded);
    };
    el.hapticToggle.onchange = () => { settings.haptics = el.hapticToggle.checked; };

    el.tiltToggle.onchange = async () => {
        if (!el.tiltToggle.checked) {
            settings.tilt = false;
            tiltSteer = 0;
            el.tiltStatusHint.textContent = '';
            return;
        }
        if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
            try {
                const resp = await DeviceOrientationEvent.requestPermission();
                if (resp !== 'granted') {
                    el.tiltToggle.checked = false;
                    el.tiltStatusHint.textContent = '⚠️ Motion sensor permission denied.';
                    return;
                }
            } catch (e) {
                el.tiltToggle.checked = false;
                el.tiltStatusHint.textContent = '⚠️ Motion sensor unavailable.';
                return;
            }
        }
        settings.tilt = true;
        el.tiltStatusHint.textContent = '📱 Tilt left/right in landscape to steer!';
    };

    window.addEventListener('deviceorientation', (e) => {
        if (!settings.tilt || typeof e.beta !== 'number') return;
        // Landscape tilt: beta ~ [-40..+40] deg
        const clamped = Math.max(-35, Math.min(35, e.beta));
        tiltSteer = Math.abs(clamped) < 4 ? 0 : -(clamped / 30);
    });

    // Multi-touch layout: whole left half acts as a continuous left/right steering zone
    const pointerHolds = new Map();

    function applyZoneTouches(touchList) {
        const list = touchList || [];
        const next = { forward: false, backward: false, left: false, right: false };

        const steerRect = el.steerZone.getBoundingClientRect();
        const steerMidX = steerRect.left + steerRect.width * 0.5;
        const gasRect = el.btnGas.getBoundingClientRect();
        const brakeRect = el.btnBrake.getBoundingClientRect();

        for (let i = 0; i < list.length; i++) {
            const t = list[i];
            if (!t) continue;
            const x = t.clientX, y = t.clientY;
            if (x >= steerRect.left && x <= steerRect.right && y >= steerRect.top && y <= steerRect.bottom) {
                if (x < steerMidX) next.left = true;
                else next.right = true;
            }
            if (x >= gasRect.left && x <= gasRect.right && y >= gasRect.top && y <= gasRect.bottom) {
                next.forward = true;
            }
            if (x >= brakeRect.left && x <= brakeRect.right && y >= brakeRect.top && y <= brakeRect.bottom) {
                next.backward = true;
            }
        }

        for (const key of pointerHolds.values()) {
            next[key] = true;
        }

        let changed = false;
        for (const k of ['forward', 'backward', 'left', 'right']) {
            if (inputState[k] !== next[k]) {
                inputState[k] = next[k];
                changed = true;
                if (next[k]) vibrate(15);
            }
        }
        el.btnLeft.classList.toggle('pressed', inputState.left);
        el.btnRight.classList.toggle('pressed', inputState.right);
        el.btnGas.classList.toggle('pressed', inputState.forward);
        el.btnBrake.classList.toggle('pressed', inputState.backward);

        if (changed) sendInput();
    }

    el.padLayout.addEventListener('touchstart', (e) => { e.preventDefault(); applyZoneTouches(e.touches); }, { passive: false });
    el.padLayout.addEventListener('touchmove',  (e) => { e.preventDefault(); applyZoneTouches(e.touches); }, { passive: false });
    el.padLayout.addEventListener('touchend',   (e) => { e.preventDefault(); applyZoneTouches(e.touches); }, { passive: false });
    el.padLayout.addEventListener('touchcancel',(e) => { e.preventDefault(); applyZoneTouches(e.touches); }, { passive: false });

    // Mouse/pen pointer fallback for desktop/Playwright non-touch clicks
    const btnKeys = [
        { el: el.btnLeft, key: 'left' },
        { el: el.btnRight, key: 'right' },
        { el: el.btnGas, key: 'forward' },
        { el: el.btnBrake, key: 'backward' },
    ];
    for (const item of btnKeys) {
        item.el.addEventListener('pointerdown', (e) => {
            if (e.pointerType === 'touch') return;
            e.preventDefault();
            pointerHolds.set(e.pointerId, item.key);
            applyZoneTouches([]);
        });
        const releaseMouse = (e) => {
            if (e.pointerType === 'touch') return;
            if (pointerHolds.has(e.pointerId)) {
                pointerHolds.delete(e.pointerId);
                applyZoneTouches([]);
            }
        };
        item.el.addEventListener('pointerup', releaseMouse);
        item.el.addEventListener('pointercancel', releaseMouse);
        item.el.addEventListener('pointerleave', releaseMouse);
    }

    document.addEventListener('contextmenu', e => e.preventDefault());

    if ('serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
        window.addEventListener('load', () => {
            navigator.serviceWorker.register('./sw.js').catch(() => {});
        });
    }
})();
