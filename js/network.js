import { ICE_CONFIG, CAR_TYPES, COLOR_PALETTE, NETWORK_CONFIG } from './config.js';

const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;
const PLAYER_ID_RE = /^[a-zA-Z0-9_-]{4,48}$/;
const CTRL_CHAR_RE = /[\u0000-\u001F\u007F]/g;

export function sanitizeName(raw) {
    if (typeof raw !== 'string') return 'Player';
    const clean = raw.replace(CTRL_CHAR_RE, '').trim().slice(0, NETWORK_CONFIG.MAX_NAME_LEN);
    return clean || 'Player';
}

export function validateColor(raw) {
    if (typeof raw === 'string' && HEX_COLOR_RE.test(raw)) {
        return raw.toLowerCase();
    }
    return COLOR_PALETTE[0];
}

export function validateCarType(raw) {
    if (typeof raw === 'string' && CAR_TYPES[raw]) return raw;
    return 'formula';
}

export function validateInputPacket(inp) {
    if (!inp || typeof inp !== 'object') return null;
    const keys = ['forward', 'backward', 'left', 'right', 'drift', 'respawn'];
    for (const k of keys) {
        if (typeof inp[k] !== 'boolean') return null;
    }
    let steer = 0;
    if (inp.steer !== undefined) {
        if (typeof inp.steer !== 'number' || !Number.isFinite(inp.steer)) return null;
        steer = Math.max(-1, Math.min(1, inp.steer));
    }
    return {
        forward: inp.forward,
        backward: inp.backward,
        left: inp.left,
        right: inp.right,
        drift: inp.drift,
        respawn: inp.respawn,
        steer,
    };
}

export class AirConsoleHost {
    constructor(callbacks) {
        this.cb = callbacks;
        this.roomCode = this._loadOrGenRoomCode();
        this.peer = null;
        this.unavailableRetries = 0;
        this.unloading = false;
        this.connections = new Map(); // conn.peer -> { slotIndex, conn, playerId, lastInputMs, msgWindowStart, msgCount, rtt }
        window.addEventListener('beforeunload', () => {
            this.unloading = true;
            if (this.peer && !this.peer.destroyed) {
                try { this.peer.destroy(); } catch (e) {}
            }
        });
        this._initPeer();
    }

    _loadOrGenRoomCode() {
        try {
            const saved = sessionStorage.getItem('cnimun_host_room_code');
            if (saved && /^[A-Z0-9]{4}$/.test(saved)) return saved;
        } catch (e) {}
        return this._genRoomCode();
    }

    _saveRoomCode(code) {
        try { sessionStorage.setItem('cnimun_host_room_code', code); } catch (e) {}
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
            debug: 0,
            config: ICE_CONFIG,
        });

        this.peer.on('open', () => {
            this._saveRoomCode(this.roomCode);
            this.cb.onRoomReady(this.roomCode);
        });

        this.peer.on('disconnected', () => {
            if (this.peer && !this.peer.destroyed) {
                setTimeout(() => {
                    if (this.peer && !this.peer.destroyed && this.peer.disconnected) {
                        this.peer.reconnect();
                    }
                }, 1500);
            }
        });

        this.peer.on('connection', (conn) => {
            conn.on('data', (data) => this._handleMessage(conn, data));
            conn.on('close', () => this._handleDisconnect(conn));
            conn.on('error', () => this._handleDisconnect(conn));
        });

        this.peer.on('error', (err) => {
            if (err.type === 'unavailable-id') {
                if (this.unavailableRetries < 3) {
                    // Brief wait while old signaling socket closes after host refresh
                    this.unavailableRetries++;
                    setTimeout(() => {
                        try { this.peer?.destroy(); } catch (e) {}
                        this._initPeer();
                    }, 900);
                } else {
                    this.roomCode = this._genRoomCode();
                    this._saveRoomCode(this.roomCode);
                    this._initPeer();
                }
            } else {
                this.cb.onNetworkError(err.type || 'network-error');
            }
        });
    }

    _allowMessageRate(client, now) {
        if (!client) return true;
        if (now - client.msgWindowStart >= 1000) {
            client.msgWindowStart = now;
            client.msgCount = 0;
        }
        client.msgCount++;
        return client.msgCount <= NETWORK_CONFIG.MAX_MSG_PER_SEC;
    }

    _handleMessage(conn, data) {
        if (!data || typeof data !== 'object' || typeof data.type !== 'string') return;
        const now = performance.now();
        const existing = this.connections.get(conn.peer);

        if (existing && !this._allowMessageRate(existing, now)) {
            return; // drop excessive packet flood
        }

        if (data.type === 'register') {
            if (typeof data.playerId !== 'string' || !PLAYER_ID_RE.test(data.playerId)) {
                conn.send({ type: 'kick', reason: 'Invalid controller session ID.' });
                return;
            }
            const clean = {
                playerId: data.playerId,
                name: sanitizeName(data.name),
                color: validateColor(data.color),
                carType: validateCarType(data.carType),
            };

            const res = this.cb.onPlayerRegister(conn, clean);
            if (res.ok) {
                this.connections.set(conn.peer, {
                    slotIndex: res.slotIndex,
                    conn,
                    playerId: clean.playerId,
                    lastInputMs: now,
                    msgWindowStart: now,
                    msgCount: 0,
                    rtt: 0,
                });
                conn.send({
                    type: 'registered',
                    slot: `P${res.slotIndex + 1}`,
                    slotIndex: res.slotIndex,
                    isLeader: res.slotIndex === 0,
                    name: res.name,
                    color: res.color,
                    carType: res.carType,
                    reconnected: res.reconnected,
                    gameState: res.gameState,
                });
            } else if (res.spectator) {
                conn.send({
                    type: 'spectator_wait',
                    reason: res.reason,
                });
            } else {
                conn.send({
                    type: 'kick',
                    reason: res.reason || 'Room is full for this mode.',
                });
            }
            return;
        }

        if (!existing) return;

        if (data.type === 'input') {
            const valid = validateInputPacket(data.input);
            if (!valid) return;
            existing.lastInputMs = now;
            this.cb.onPlayerInput(existing.slotIndex, valid);
        } else if (data.type === 'ping') {
            if (typeof data.ts === 'number' && Number.isFinite(data.ts)) {
                if (typeof data.rtt === 'number' && Number.isFinite(data.rtt)) {
                    existing.rtt = Math.max(0, Math.min(9999, Math.round(data.rtt)));
                    this.cb.onPlayerPing(existing.slotIndex, existing.rtt);
                }
                if (conn.open) conn.send({ type: 'pong', ts: data.ts });
            }
        } else if (data.type === 'leaderAction') {
            // Only slot 0 (P1) is party leader
            if (existing.slotIndex === 0 && typeof data.action === 'string') {
                this.cb.onLeaderAction(data.action);
            }
        } else if (data.type === 'leave') {
            this.cb.onPlayerLeave(existing.slotIndex, conn);
            this.connections.delete(conn.peer);
        }
    }

    _handleDisconnect(conn) {
        if (this.unloading) return;
        const client = this.connections.get(conn.peer);
        if (client) {
            this.cb.onPlayerDisconnect(client.slotIndex, conn);
            this.connections.delete(conn.peer);
        }
    }

    // Zero any player's input if controller stops sending heartbeats > 500ms
    runInputWatchdog(now, zeroCallback) {
        for (const client of this.connections.values()) {
            if (now - client.lastInputMs > NETWORK_CONFIG.WATCHDOG_MS) {
                zeroCallback(client.slotIndex);
            }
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

    getConnectionInfo(slotIndex) {
        for (const client of this.connections.values()) {
            if (client.slotIndex === slotIndex) return client;
        }
        return null;
    }
}
