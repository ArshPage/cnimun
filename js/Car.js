import * as THREE from 'three';

export class Car {
    constructor(scene, color, name, assets = null) {
        this.name = name;
        this.color = color;
        this.assets = assets;
        this.bodyMat = null;
        this.wingMat = null;
        this.modelCtrl = null;
        this._wheels = [];

        /* ── physics state ── */
        this.position = new THREE.Vector3();
        this.heading  = 0;
        this.speed    = 0;
        this.steerAngle = 0;

        /* ── tuning ── */
        this.maxSpeed       = 85;
        this.accel          = 45;
        this.brakeForce     = 70;
        this.friction       = 18;
        this.grassFriction  = 50;
        this.steerSpeed     = 2.6;

        /* ── race state ── */
        this.lap            = 0;
        this.nextCP         = 1;        // start just past CP 0
        this.finished       = false;
        this.finishTime     = 0;
        this.lapStartTime   = 0;
        this.lapTimes       = [];
        this.bestLapTime    = Infinity;
        this.lastLapNotify  = -1;
        this.wrongWay       = false;
        this.onBarrierHit   = null;

        /* ── 3D model (GLTF preferred, procedural fallback) ── */
        this.mesh = this._createVisual(color);
        scene.add(this.mesh);
    }

    _createVisual(color) {
        if (this.assets) {
            const loaded = this.assets.createCarModel(color);
            if (loaded) {
                this.modelCtrl = loaded;
                return loaded.group;
            }
        }
        return this._buildProceduralModel(color);
    }

    /* ═══════════════ PROCEDURAL FALLBACK CAR MODEL ═══════════════ */
    _buildProceduralModel(color) {
        const g = new THREE.Group();
        this.bodyMat = new THREE.MeshStandardMaterial({ color, metalness: 0.55, roughness: 0.28 });
        const bodyMat = this.bodyMat;

        const body = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.65, 4.2), bodyMat);
        body.position.y = 0.5;
        body.castShadow = true;
        g.add(body);

        const hood = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.25, 1.3), bodyMat);
        hood.position.set(0, 0.82, 1.3);
        hood.castShadow = true;
        g.add(hood);

        const cabMat = new THREE.MeshStandardMaterial({
            color: 0x1a1a3a, metalness: 0.9, roughness: 0.05, transparent: true, opacity: 0.72,
        });
        const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.55, 1.6), cabMat);
        cabin.position.set(0, 1.07, -0.05);
        g.add(cabin);

        const wGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.26, 14);
        const wMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.95 });
        this._wheels = [];
        for (const [x, z] of [[1, 1.25], [-1, 1.25], [1, -1.25], [-1, -1.25]]) {
            const w = new THREE.Mesh(wGeo, wMat);
            w.position.set(x * 0.98, 0.32, z);
            w.rotation.z = Math.PI / 2;
            w.castShadow = true;
            g.add(w);
            this._wheels.push(w);
        }

        const rimGeo = new THREE.CylinderGeometry(0.15, 0.15, 0.27, 8);
        const rimMat = new THREE.MeshStandardMaterial({ color: 0x888888, metalness: 0.8 });
        for (const [x, z] of [[1, 1.25], [-1, 1.25], [1, -1.25], [-1, -1.25]]) {
            const r = new THREE.Mesh(rimGeo, rimMat);
            r.position.set(x * 0.98, 0.32, z);
            r.rotation.z = Math.PI / 2;
            g.add(r);
        }

        this.wingMat = new THREE.MeshStandardMaterial({ color, metalness: 0.5, roughness: 0.3 });
        const spMat = this.wingMat;
        const wing = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.07, 0.45), spMat);
        wing.position.set(0, 1.15, -2.0);
        g.add(wing);
        for (const sx of [0.85, -0.85]) {
            const strut = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.35, 0.08), spMat);
            strut.position.set(sx, 0.97, -2.0);
            g.add(strut);
        }

        const hlMat = new THREE.MeshStandardMaterial({ color: 0xffffdd, emissive: 0xffffaa, emissiveIntensity: 0.6 });
        for (const sx of [0.65, -0.65]) {
            const hl = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.14, 0.08), hlMat);
            hl.position.set(sx, 0.52, 2.1);
            g.add(hl);
        }

        const tlMat = new THREE.MeshStandardMaterial({ color: 0xff1111, emissive: 0xff0000, emissiveIntensity: 0.35 });
        for (const sx of [0.7, -0.7]) {
            const tl = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.12, 0.08), tlMat);
            tl.position.set(sx, 0.52, -2.1);
            g.add(tl);
        }

        const exGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.25, 8);
        const exMat = new THREE.MeshStandardMaterial({ color: 0x444444, metalness: 0.7 });
        for (const sx of [0.4, -0.4]) {
            const ex = new THREE.Mesh(exGeo, exMat);
            ex.rotation.x = Math.PI / 2;
            ex.position.set(sx, 0.22, -2.2);
            g.add(ex);
        }

        g.castShadow = true;
        return g;
    }

    /* ═══════════════ COLOR & PROFILE ═══════════════ */
    setColor(hex) {
        this.color = hex;
        if (this.modelCtrl) {
            this.modelCtrl.setColor(hex);
            return;
        }
        const c = new THREE.Color(hex);
        if (this.bodyMat) this.bodyMat.color.copy(c);
        if (this.wingMat) this.wingMat.color.copy(c);
    }

    setName(name) {
        this.name = name;
    }

    /* ═══════════════ RESET ═══════════════ */
    reset(pos, heading) {
        this.position.copy(pos);
        this.heading = heading;
        this.speed   = 0;
        this.steerAngle = 0;
        this.lap     = 0;
        this.nextCP  = 1;
        this.finished = false;
        this.finishTime = 0;
        this.lapStartTime = 0;
        this.lapTimes = [];
        this.bestLapTime = Infinity;
        this.lastLapNotify = -1;
        this.wrongWay = false;
        this._sync(0, 0);
    }

    /* ═══════════════ PHYSICS UPDATE ═══════════════ */
    update(dt, input, track, raceElapsedMs = 0) {
        if (this.finished) {
            this.speed *= 0.95;
            if (Math.abs(this.speed) < 0.5) this.speed = 0;
            this.wrongWay = false;
            this._move(dt);
            this._sync(dt, 0);
            return;
        }

        /* ── steering (+heading rotates toward +X, which is LEFT from chase cam) ── */
        const absSpd = Math.abs(this.speed);
        let steerInput = 0;
        if (input.left) steerInput += 1;
        if (input.right) steerInput -= 1;

        if ((absSpd > 0.3 || input.forward || input.backward) && steerInput !== 0) {
            const hiFactor = Math.max(0.28, 1 - (absSpd / this.maxSpeed) * 0.72);
            const rate = this.steerSpeed * hiFactor;
            const reverseSign = this.speed >= -0.5 ? 1 : -1;
            this.heading += steerInput * rate * reverseSign * dt;
        }

        /* ── throttle / brake ── */
        if (input.forward) this.speed += this.accel * dt;
        if (input.backward) {
            if (this.speed > 2) {
                this.speed -= this.brakeForce * dt;
                if (this.speed < 0) this.speed = 0;
            } else {
                this.speed -= this.accel * 0.55 * dt;
            }
        }

        /* ── friction ── */
        const onRoad = track.isOnTrack(this.position);
        const fric   = onRoad ? this.friction : this.grassFriction;
        if (!input.forward && !input.backward) {
            if (absSpd < fric * dt) this.speed = 0;
            else this.speed -= Math.sign(this.speed) * fric * dt;
        }

        /* ── clamp speed ── */
        const cap = onRoad ? this.maxSpeed : this.maxSpeed * 0.5;
        this.speed = THREE.MathUtils.clamp(this.speed, -this.maxSpeed * 0.25, cap);

        /* ── move ── */
        this._move(dt);

        /* ── barrier collision (slide instead of deadlocking) ── */
        const near = track.getNearestTrackPoint(this.position);
        const wall = track.trackHalfWidth + track.barrierWidth;
        if (near.distance > wall) {
            const push = new THREE.Vector3().subVectors(near.point, this.position).normalize();
            this.position.copy(near.point).addScaledVector(push, -wall * 0.98);
            if (absSpd > 22 && this.onBarrierHit) this.onBarrierHit();
            this.speed *= 0.65;
        }

        /* ── world bounds ── */
        this.position.x = THREE.MathUtils.clamp(this.position.x, -380, 380);
        this.position.z = THREE.MathUtils.clamp(this.position.z, -380, 380);

        /* ── wrong-way detection ── */
        const fwdX = Math.sin(this.heading);
        const fwdZ = Math.cos(this.heading);
        const dot = fwdX * near.tangent.x + fwdZ * near.tangent.z;
        this.wrongWay = this.speed > 5 && dot < -0.35;

        /* ── checkpoints ── */
        this._checkCP(track, raceElapsedMs);

        this._sync(dt, steerInput);
    }

    _move(dt) {
        const fwd = new THREE.Vector3(Math.sin(this.heading), 0, Math.cos(this.heading));
        this.position.addScaledVector(fwd, this.speed * dt);
    }

    _sync(dt, steerInput) {
        this.mesh.position.copy(this.position);
        this.mesh.rotation.y = this.heading;

        if (this.modelCtrl && dt > 0) {
            const w = this.modelCtrl.wheels;
            const spinDelta = (this.speed * dt) / 0.43;
            this.steerAngle = THREE.MathUtils.lerp(this.steerAngle, steerInput * 0.42, Math.min(1, dt * 12));

            if (w.bl) w.bl.rotation.x += spinDelta;
            if (w.br) w.br.rotation.x += spinDelta;
            if (w.fl) {
                w.fl.rotation.order = 'YXZ';
                w.fl.rotation.y = this.steerAngle;
                w.fl.rotation.x += spinDelta;
            }
            if (w.fr) {
                w.fr.rotation.order = 'YXZ';
                w.fr.rotation.y = this.steerAngle;
                w.fr.rotation.x += spinDelta;
            }
        }
    }

    /* ═══════════════ CHECKPOINT / LAP ═══════════════ */
    _checkCP(track, raceElapsedMs) {
        const cp = track.checkpoints[this.nextCP];
        const dx = this.position.x - cp.x;
        const dz = this.position.z - cp.z;
        if (dx * dx + dz * dz < (track.trackHalfWidth + 6.5) ** 2) {
            if (this.nextCP === 0) {
                this.lap++;
                const lapDuration = raceElapsedMs - this.lapStartTime;
                if (lapDuration > 1000) {
                    this.lapTimes.push(lapDuration);
                    if (lapDuration < this.bestLapTime) {
                        this.bestLapTime = lapDuration;
                    }
                }
                this.lapStartTime = raceElapsedMs;
                this.nextCP = 1;
            } else {
                this.nextCP++;
                if (this.nextCP >= track.numCheckpoints) {
                    this.nextCP = 0;
                }
            }
        }
    }

    /* ═══════════════ RACE PROGRESS & HELPERS ═══════════════ */
    getRaceProgress(track) {
        if (this.finished) {
            return 1000000 - this.finishTime;
        }
        const completedCPs = this.nextCP === 0 ? track.numCheckpoints - 1 : this.nextCP - 1;
        const targetCP = track.checkpoints[this.nextCP];
        const dx = this.position.x - targetCP.x;
        const dz = this.position.z - targetCP.z;
        const dist = Math.sqrt(dx * dx + dz * dz);
        return this.lap * 10000 + completedCPs * 500 - dist;
    }

    getSpeedKmh() { return Math.abs(Math.round(this.speed * 3)); }
}
