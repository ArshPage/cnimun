// Mobile Controller Logic using PeerJS (WebRTC Datachannel)
(function () {
    let peer = null;
    let conn = null;
    let connectTimer = null;
    let heartbeatTimer = null;
    let wakeLock = null;
    let selectedColor = '#e83030';
    let roomCode = '';
    let playerName = 'Player';
    let rotateDismissed = false;

    // Persistent per-tab ID for seamless mid-race reconnection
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
        right: false
    };
    let lastSentSnapshot = '';

    const elements = {
        rotateOverlay: document.getElementById('rotateOverlay'),
        dismissRotateBtn: document.getElementById('dismissRotateBtn'),
        joinScreen: document.getElementById('joinScreen'),
        gamepadScreen: document.getElementById('gamepadScreen'),
        roomCodeInput: document.getElementById('roomCodeInput'),
        playerNameInput: document.getElementById('playerNameInput'),
        colorPicker: document.getElementById('colorPicker'),
        joinBtn: document.getElementById('joinBtn'),
        joinStatus: document.getElementById('joinStatus'),
        playerSlotTag: document.getElementById('playerSlotTag'),
        badgeName: document.getElementById('badgeName'),
        posBadge: document.getElementById('posBadge'),
        lapBadge: document.getElementById('lapBadge'),
        wrongWayBanner: document.getElementById('wrongWayBanner'),
        connStatus: document.getElementById('connStatus'),
        btnLeft: document.getElementById('btnLeft'),
        btnRight: document.getElementById('btnRight'),
        btnGas: document.getElementById('btnGas'),
        btnBrake: document.getElementById('btnBrake')
    };

    // Detect room code from query (?room=...), hash (#room=...), or localStorage fallback
    function detectRoomCode() {
        const urlParams = new URLSearchParams(window.location.search);
        if (urlParams.has('room')) {
            return urlParams.get('room').trim().toUpperCase();
        }
        if (window.location.hash) {
            const hashMatch = window.location.hash.match(/room=([A-Za-z0-9]+)/i);
            if (hashMatch) return hashMatch[1].toUpperCase();
        }
        try {
            return localStorage.getItem('last_room_code') || '';
        } catch (e) {
            return '';
        }
    }

    roomCode = detectRoomCode();
    if (roomCode) {
        elements.roomCodeInput.value = roomCode;
    }

    // Restore previous nickname if stored in this tab
    try {
        const savedName = sessionStorage.getItem('cnimun_player_name');
        if (savedName) elements.playerNameInput.value = savedName;
    } catch (e) {}

    // Color picker
    elements.colorPicker.addEventListener('click', (e) => {
        const btn = e.target.closest('.color-btn');
        if (!btn) return;
        document.querySelectorAll('.color-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        selectedColor = btn.dataset.color;
    });

    // Dismiss portrait overlay
    elements.dismissRotateBtn.addEventListener('click', () => {
        rotateDismissed = true;
        elements.rotateOverlay.style.display = 'none';
    });

    function checkOrientation() {
        const inGamepad = elements.gamepadScreen.style.display !== 'none';
        if (!inGamepad || rotateDismissed) {
            elements.rotateOverlay.style.display = 'none';
            return;
        }
        const isPortrait = window.innerHeight > window.innerWidth * 1.05;
        elements.rotateOverlay.style.display = isPortrait ? 'flex' : 'none';
    }
    window.addEventListener('resize', checkOrientation);
    window.addEventListener('orientationchange', checkOrientation);

    // Wake Lock API
    async function requestWakeLock() {
        if (!('wakeLock' in navigator)) return;
        try {
            wakeLock = await navigator.wakeLock.request('screen');
        } catch (e) {
            // Wake lock can fail if battery saver or non-HTTPS; ignore safely
        }
    }
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && elements.gamepadScreen.style.display !== 'none') {
            requestWakeLock();
        }
    });

    // Join button
    elements.joinBtn.addEventListener('click', () => {
        roomCode = elements.roomCodeInput.value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
        playerName = elements.playerNameInput.value.trim() || 'Player';

        if (!roomCode) {
            setJoinStatus('⚠️ Please enter the 4-character Room Code shown on TV.', '#fbbf24');
            return;
        }

        try {
            localStorage.setItem('last_room_code', roomCode);
            sessionStorage.setItem('cnimun_player_name', playerName);
        } catch (e) {}

        connectToHost();
    });

    function setJoinStatus(text, color) {
        elements.joinStatus.textContent = text;
        elements.joinStatus.style.color = color || '#e2e8f0';
    }

    function clearTimers() {
        if (connectTimer) { clearTimeout(connectTimer); connectTimer = null; }
        if (heartbeatTimer) { clearInterval(heartbeatTimer); heartbeatTimer = null; }
    }

    function connectToHost() {
        clearTimers();
        setJoinStatus('🔄 Connecting to TV host...', '#38bdf8');
        elements.joinBtn.disabled = true;

        if (peer) {
            try { peer.destroy(); } catch (e) {}
            peer = null;
        }

        let registered = false;

        // Connection timeout (8 seconds)
        connectTimer = setTimeout(() => {
            if (!registered) {
                if (peer) { try { peer.destroy(); } catch (e) {} }
                showDisconnected(`⏱️ Connection timed out for room "${roomCode}". Check the code & try again.`);
            }
        }, 8000);

        peer = new window.Peer(null, {
            debug: 1,
            config: {
                iceServers: [
                    { urls: 'stun:stun.l.google.com:19302' },
                    { urls: 'stun:stun1.l.google.com:19302' }
                ]
            }
        });

        peer.on('open', () => {
            const hostPeerId = `cnimun-${roomCode}`;
            conn = peer.connect(hostPeerId, {
                reliable: false
            });

            conn.on('open', () => {
                setJoinStatus('✅ Connected! Registering driver...', '#38bdf8');
                conn.send({
                    type: 'register',
                    playerId,
                    name: playerName,
                    color: selectedColor
                });
            });

            conn.on('data', (data) => {
                if (data && data.type === 'registered') {
                    registered = true;
                    clearTimeout(connectTimer);
                    connectTimer = null;
                }
                handleHostMessage(data);
            });

            conn.on('close', () => {
                showDisconnected('Disconnected from TV host. Tap JOIN RACE to reconnect.');
            });

            conn.on('error', (err) => {
                showDisconnected('Connection error: ' + (err.message || err.type || 'Unknown'));
            });
        });

        peer.on('error', (err) => {
            clearTimeout(connectTimer);
            connectTimer = null;
            if (err.type === 'peer-unavailable') {
                showDisconnected(`❌ Room "${roomCode}" not found! Check the code on TV.`);
            } else {
                showDisconnected('❌ Network error (' + (err.type || 'unknown') + '). Please retry.');
            }
        });
    }

    function handleHostMessage(data) {
        if (!data || !data.type) return;

        if (data.type === 'registered') {
            selectedColor = data.color || selectedColor;
            playerName = data.name || playerName;

            elements.playerSlotTag.textContent = data.slot;
            elements.playerSlotTag.style.background = selectedColor;
            elements.badgeName.textContent = playerName;

            elements.joinScreen.style.display = 'none';
            elements.gamepadScreen.style.display = 'flex';
            elements.connStatus.className = 'conn-dot online';
            elements.joinBtn.disabled = false;

            if (data.reconnected) {
                elements.posBadge.textContent = 'REJOINED';
            }

            checkOrientation();
            requestWakeLock();

            // Attempt fullscreen & landscape orientation lock when triggered by user session
            if (document.documentElement.requestFullscreen) {
                document.documentElement.requestFullscreen().catch(() => {});
            }
            if (screen.orientation && screen.orientation.lock) {
                screen.orientation.lock('landscape').catch(() => {});
            }

            // Light heartbeat (200ms) only while an input key is actively held
            if (heartbeatTimer) clearInterval(heartbeatTimer);
            heartbeatTimer = setInterval(() => {
                if (inputState.forward || inputState.backward || inputState.left || inputState.right) {
                    sendInput(true);
                }
            }, 200);
        } else if (data.type === 'telemetry') {
            const ord = ['1st', '2nd', '3rd', '4th'][data.pos - 1] || `${data.pos}th`;
            elements.posBadge.textContent = ord;
            elements.lapBadge.textContent = `LAP ${data.lap}/${data.totalLaps}`;
            elements.wrongWayBanner.style.display = data.wrongWay ? 'inline-block' : 'none';
        } else if (data.type === 'kick') {
            clearTimers();
            showDisconnected(data.reason || 'Room is full for this mode!');
        } else if (data.type === 'vibrate') {
            if (navigator.vibrate) {
                navigator.vibrate(data.pattern || 100);
            }
        }
    }

    function showDisconnected(reason) {
        if (heartbeatTimer) { clearInterval(heartbeatTimer); heartbeatTimer = null; }
        resetInputs();
        elements.gamepadScreen.style.display = 'none';
        elements.rotateOverlay.style.display = 'none';
        elements.joinScreen.style.display = 'flex';
        elements.connStatus.className = 'conn-dot offline';
        setJoinStatus(reason, '#f87171');
        elements.joinBtn.disabled = false;
    }

    function resetInputs() {
        inputState.forward = false;
        inputState.backward = false;
        inputState.left = false;
        inputState.right = false;
        [elements.btnLeft, elements.btnRight, elements.btnGas, elements.btnBrake].forEach(b => {
            b.classList.remove('pressed');
        });
    }

    function sendInput(force = false) {
        if (!conn || !conn.open) return;
        const snap = `${+inputState.forward}${+inputState.backward}${+inputState.left}${+inputState.right}`;
        if (!force && snap === lastSentSnapshot) return;
        lastSentSnapshot = snap;
        conn.send({
            type: 'input',
            input: { ...inputState }
        });
    }

    // Multi-touch support: inspect all active Touch objects against button rects
    const buttonMap = [
        { el: elements.btnLeft, key: 'left' },
        { el: elements.btnRight, key: 'right' },
        { el: elements.btnGas, key: 'forward' },
        { el: elements.btnBrake, key: 'backward' },
    ];
    const pointerHolds = new Map(); // pointerId (mouse/pen) -> key

    function syncTouches(touchList) {
        const list = touchList || [];
        const next = { forward: false, backward: false, left: false, right: false };

        for (let i = 0; i < list.length; i++) {
            const t = list[i];
            if (!t) continue;
            for (const item of buttonMap) {
                const r = item.el.getBoundingClientRect();
                if (t.clientX >= r.left && t.clientX <= r.right && t.clientY >= r.top && t.clientY <= r.bottom) {
                    next[item.key] = true;
                }
            }
        }
        // Merge any non-touch mouse holds
        for (const key of pointerHolds.values()) {
            next[key] = true;
        }

        let changed = false;
        for (const item of buttonMap) {
            const active = next[item.key];
            if (inputState[item.key] !== active) {
                inputState[item.key] = active;
                changed = true;
                if (active && navigator.vibrate) navigator.vibrate(15);
            }
            item.el.classList.toggle('pressed', active);
        }
        if (changed) sendInput();
    }

    const padEl = document.querySelector('.pad-layout');
    padEl.addEventListener('touchstart', (e) => {
        e.preventDefault();
        syncTouches(e.touches);
    }, { passive: false });
    padEl.addEventListener('touchmove', (e) => {
        e.preventDefault();
        syncTouches(e.touches);
    }, { passive: false });
    padEl.addEventListener('touchend', (e) => {
        e.preventDefault();
        syncTouches(e.touches);
    }, { passive: false });
    padEl.addEventListener('touchcancel', (e) => {
        e.preventDefault();
        syncTouches(e.touches);
    }, { passive: false });

    // Mouse/pen pointer fallback (for desktop browser testing)
    for (const item of buttonMap) {
        item.el.addEventListener('pointerdown', (e) => {
            if (e.pointerType === 'touch') return;
            e.preventDefault();
            pointerHolds.set(e.pointerId, item.key);
            syncTouches([]);
        });
        const releaseMouse = (e) => {
            if (e.pointerType === 'touch') return;
            if (pointerHolds.has(e.pointerId)) {
                pointerHolds.delete(e.pointerId);
                syncTouches([]);
            }
        };
        item.el.addEventListener('pointerup', releaseMouse);
        item.el.addEventListener('pointercancel', releaseMouse);
        item.el.addEventListener('pointerleave', releaseMouse);
    }

    document.addEventListener('contextmenu', e => e.preventDefault());
})();
