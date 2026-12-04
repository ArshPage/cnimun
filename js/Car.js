import * as THREE from 'three';
import { CAR_TYPES, TUNING } from './config.js';

export class Car {
    constructor(scene, color, name, assets = null, carType = 'formula') {
        this.scene = scene;
        this.name = name;
        this.color = color;
        this.assets = assets;
        this.carType = CAR_TYPES[carType] ? carType : 'formula';
        this.spec = CAR_TYPES[this.carType];

        this.bodyMat = null;
        this.wingMat = null;
        this.modelCtrl = null;
        this._wheels = [];
        this.boostFlame = null;
        this.shieldMesh = null;

        // Physics state (fixed-timestep interpolated)
        this.position = new THREE.Vector3();
        this.prevPosition = new THREE.Vector3();
        this.velocity = new THREE.Vector3();
        this.heading = 0;
        this.prevHeading = 0;
        this.yawRate = 0;
        this.steerFiltered = 0;
        this.visualSteerAngle = 0;
        this.speed = 0; // signed forward speed for HUD/audio

        // Drift, boost & cooldown timers
        this.drifting = false;
        this.driftTime = 0;
        this.boostTimer = 0;
        this.wallCooldown = 0;
        this.reversePauseTimer = 0;
        this.spinOutTimer = 0;
        this.shieldTimer = 0;
        this.invulnTimer = 0;
        this.stuckTimer = 0;
        this.activeItem = null; // 'rocket' | 'shield' | 'oil'

        // Race state
        this.lap = 0;
        this.nextCP = 1;
        this.lastSplineIdx = 0;
        this.prevGateS = -10;
        this.finished = false;
        this.finishTime = 0;
        this.lapStartTime = 0;
        this.lapTimes = [];
        this.bestLapTime = Infinity;
        this.lastLapNotify = -1;
        this.wrongWay = false;
        this.onRoad = true;
        this.active = true;
        this.isBot = false;
        this.botSkill = 0.88;
        this.respawnLateral = 0;

        // Callbacks
        this.onWallImpact = null;
        this.onBoostStart = null;
        this.onItemPickup = null;

        // Pre-allocated scratch helpers (zero per-frame heap allocs)
        this._nearScratch = { point: null, tangent: null, right: null, distance: 0, t: 0, idx: 0 };

        // Visual root
        this.mesh = new THREE.Group();
        this.visualGroup = null;
        this._rebuildVisual(this.carType, color);
        this._addEffectsMeshes();
        scene.add(this.mesh);
    }

    _rebuildVisual(carType, color) {
        if (this.visualGroup) {
            this.mesh.remove(this.visualGroup);
        }
        this.carType = CAR_TYPES[carType] ? carType : 'formula';
        this.spec = CAR_TYPES[this.carType];
        this.modelCtrl = null;

        if (this.assets) {
            const loaded = this.assets.createCarModel(this.spec.modelKey, color);
            if (loaded) {
                this.modelCtrl = loaded;
                this.visualGroup = loaded.group;
                this.mesh.add(this.visualGroup);
                return;
            }
        }
        this.visualGroup = this._buildProceduralModel(color);
        this.mesh.add(this.visualGroup);
    }

    _addEffectsMeshes() {
        // Cheap blob shadow always grounded at y=0.03 (crucial for Low/Medium FPS)
        const shadowC = document.createElement('canvas');
        shadowC.width = 64; shadowC.height = 64;
        const ctx = shadowC.getContext('2d');
        const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
        g.addColorStop(0, 'rgba(0,0,0,0.58)');
        g.addColorStop(1, 'rgba(0,0,0,0.0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 64, 64);
        const shadowTex = new THREE.CanvasTexture(shadowC);
        const blob = new THREE.Mesh(
            new THREE.PlaneGeometry(3.2, 5.4),
            new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false })
        );
        blob.rotation.x = -Math.PI / 2;
        blob.position.y = 0.03;
        this.mesh.add(blob);

        // Boost exhaust flame
        const flameGeo = new THREE.ConeGeometry(0.32, 1.4, 8);
        flameGeo.rotateX(-Math.PI / 2);
        const flameMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.88 });
        this.boostFlame = new THREE.Mesh(flameGeo, flameMat);
        this.boostFlame.position.set(0, 0.45, -2.55);
        this.boostFlame.visible = false;
        this.mesh.add(this.boostFlame);

        // Shield ring
        const shieldGeo = new THREE.SphereGeometry(2.5, 16, 12);
        const shieldMat = new THREE.MeshBasicMaterial({
            color: 0x22d3ee,
            transparent: true,
            opacity: 0.25,
            wireframe: true,
        });
        this.shieldMesh = new THREE.Mesh(shieldGeo, shieldMat);
        this.shieldMesh.position.y = 0.9;
        this.shieldMesh.visible = false;
        this.mesh.add(this.shieldMesh);
    }

    _buildProceduralModel(color) {
        const g = new THREE.Group();
        this.bodyMat = new THREE.MeshStandardMaterial({ color, metalness: 0.55, roughness: 0.28 });
        const body = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.65, 4.2), this.bodyMat);
        body.position.y = 0.5;
        body.castShadow = true;
        g.add(body);

        const hood = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.25, 1.3), this.bodyMat);
        hood.position.set(0, 0.82, 1.3);
        hood.castShadow = true;
        g.add(hood);

        const cabMat = new THREE.MeshStandardMaterial({
            color: 0x1a1a3a, metalness: 0.9, roughness: 0.05, transparent: true, opacity: 0.72,
        });
        const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.55, 1.6), cabMat);
        cabin.position.set(0, 1.07, -0.05);
        g.add(cabin);

        const wGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.26, 12);
        const wMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.95 });
        for (const [x, z] of [[1, 1.25], [-1, 1.25], [1, -1.25], [-1, -1.25]]) {
            const w = new THREE.Mesh(wGeo, wMat);
            w.position.set(x * 0.98, 0.32, z);
            w.rotation.z = Math.PI / 2;
            w.castShadow = true;
            g.add(w);
        }

        this.wingMat = new THREE.MeshStandardMaterial({ color, metalness: 0.5, roughness: 0.3 });
        const wing = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.07, 0.45), this.wingMat);
        wing.position.set(0, 1.15, -2.0);
        g.add(wing);
        return g;
    }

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

    setCarType(carType) {
        if (carType === this.carType) return;
        this._rebuildVisual(carType, this.color);
    }

    setName(name) {
        this.name = name;
    }

    reset(pos, heading, track = null) {
        this.position.copy(pos);
        this.prevPosition.copy(pos);
        this.velocity.set(0, 0, 0);
        this.heading = heading;
        this.prevHeading = heading;
        this.yawRate = 0;
        this.steerFiltered = 0;
        this.visualSteerAngle = 0;
        this.speed = 0;

        this.drifting = false;
        this.driftTime = 0;
        this.boostTimer = 0;
        this.wallCooldown = 0;
        this.reversePauseTimer = 0;
        this.spinOutTimer = 0;
        this.shieldTimer = 0;
        this.invulnTimer = 0;
        this.stuckTimer = 0;
        this.activeItem = null;

        this.lap = 0;
        this.nextCP = 1;
        this.lastSplineIdx = 0;
        this.finished = false;
        this.finishTime = 0;
        this.lapStartTime = 0;
        this.lapTimes = [];
        this.bestLapTime = Infinity;
        this.lastLapNotify = -1;
        this.wrongWay = false;
        this.onRoad = true;

        if (track) {
            const near = track.getNearestTrackPoint(this.position, -1, this._nearScratch);
            this.lastSplineIdx = near.idx;
            this.prevGateS = this._gateSignedDist(track.checkpoints[this.nextCP]);
        } else {
            this.prevGateS = -100;
        }

        this.syncRender(1, 0);
    }

    _gateSignedDist(cp) {
        return (this.position.x - cp.point.x) * cp.tangent.x + (this.position.z - cp.point.z) * cp.tangent.z;
    }

    /* ═══════════════ FIXED-TIMESTEP ARCADE PHYSICS ═══════════════ */
    stepPhysics(dt, input, track, raceElapsedMs = 0, catchupBonus = 0) {
        this.prevPosition.copy(this.position);
        this.prevHeading = this.heading;

        if (this.wallCooldown > 0) this.wallCooldown = Math.max(0, this.wallCooldown - dt);
        if (this.boostTimer > 0) this.boostTimer = Math.max(0, this.boostTimer - dt);
        if (this.shieldTimer > 0) this.shieldTimer = Math.max(0, this.shieldTimer - dt);
        if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - dt);

        // Finished cars follow the racing line slowly with full wall collisions
        let effInput = input;
        let finishedCruise = false;
        if (this.finished) {
            effInput = this.computeBotInput(track, 0.72);
            finishedCruise = true;
        } else if (this.isBot) {
            effInput = this.computeBotInput(track, this.botSkill);
        }

        // Manual respawn trigger (held on phone)
        if (!this.finished && effInput.respawn) {
            this.respawnAtCheckpoint(track);
            return;
        }

        // Handle oil spinout temporarily overriding steering
        if (this.spinOutTimer > 0) {
            this.spinOutTimer -= dt;
            this.heading += 7.5 * dt;
            this.velocity.multiplyScalar(Math.max(0, 1 - 1.8 * dt));
            this._integrateAndCollide(dt, track, raceElapsedMs);
            return;
        }

        // Forward & right unit vectors for current heading (+heading turns left toward +X when facing +Z)
        const fwdX = Math.sin(this.heading);
        const fwdZ = Math.cos(this.heading);
        const rightX = -fwdZ;
        const rightZ = fwdX;

        // Decompose velocity into car-local frame
        let vFwd = this.velocity.x * fwdX + this.velocity.z * fwdZ;
        let vLat = this.velocity.x * rightX + this.velocity.z * rightZ;

        // Surface check via cached spline search
        const near = track.getNearestTrackPoint(this.position, this.lastSplineIdx, this._nearScratch);
        this.lastSplineIdx = near.idx;
        this.onRoad = near.distance <= track.trackHalfWidth;

        // Top speed & acceleration (including catch-up, boost & finished cruise cap)
        let topSpeed = this.spec.topSpeed * (1 + catchupBonus);
        if (this.boostTimer > 0) topSpeed *= TUNING.BOOST_PAD_SPEED_MULT;
        if (!this.onRoad) topSpeed *= TUNING.OFFROAD_SPEED_RATIO;
        if (finishedCruise) topSpeed = 28;

        // Smooth steering input (supports analog tilt/zone -1..+1 or digital left/right)
        let rawSteer = 0;
        if (typeof effInput.steer === 'number' && Math.abs(effInput.steer) > 0.01) {
            rawSteer = THREE.MathUtils.clamp(effInput.steer, -1, 1);
        } else {
            if (effInput.left) rawSteer += 1;
            if (effInput.right) rawSteer -= 1;
        }

        const steerRate = Math.abs(rawSteer) > Math.abs(this.steerFiltered)
            ? TUNING.STEER_RAMP_UP
            : TUNING.STEER_RETURN;
        this.steerFiltered += (rawSteer - this.steerFiltered) * Math.min(1, steerRate * dt);

        // Drift detection: holding brake/drift while steering at speed
        const wantDrift = (!!effInput.backward || !!effInput.drift) && !finishedCruise;
        if (wantDrift && Math.abs(this.steerFiltered) > TUNING.DRIFT_MIN_STEER && vFwd > TUNING.DRIFT_MIN_SPEED) {
            this.drifting = true;
            this.driftTime += dt;
        } else {
            if (this.drifting) {
                if (this.driftTime >= TUNING.DRIFT_CHARGE_BIG) {
                    this.triggerBoost(TUNING.SUPER_TURBO_DURATION);
                } else if (this.driftTime >= TUNING.DRIFT_CHARGE_SMALL) {
                    this.triggerBoost(TUNING.MINI_TURBO_DURATION);
                }
            }
            this.drifting = false;
            this.driftTime = 0;
        }

        // Steering yaw rate clamped by lateral grip budget + understeer & countersteer assist
        const absFwd = Math.abs(vFwd);
        const speedRatio = Math.min(1, absFwd / this.spec.topSpeed);
        if (absFwd > 0.4 || effInput.forward || effInput.backward) {
            const understeer = 1 - TUNING.UNDERSTEER_AT_TOP * speedRatio;
            const driftMult = this.drifting ? TUNING.DRIFT_YAW_MULT : 1.0;
            const desiredYaw = this.steerFiltered * this.spec.steerSpeed * understeer * driftMult;
            const gripBudget = (TUNING.MAX_LATERAL_ACCEL * (this.onRoad ? 1.0 : 0.72)) / Math.max(absFwd, 6);
            const reverseSign = vFwd >= -0.6 ? 1 : -1;

            // Mild countersteer assist damps wild sideways slides
            const counterAssist = -Math.sign(vLat) * Math.min(0.45, Math.abs(vLat) / 24) * TUNING.COUNTERSTEER_ASSIST;
            const targetYaw = THREE.MathUtils.clamp(desiredYaw * reverseSign + counterAssist, -gripBudget, gripBudget);
            this.yawRate += (targetYaw - this.yawRate) * Math.min(1, 14 * dt);
        } else {
            this.yawRate *= Math.max(0, 1 - 12 * dt);
        }
        this.heading += this.yawRate * dt;

        // Forward throttle / brake / reverse curve
        if (effInput.forward) {
            const boostMult = this.boostTimer > 0 ? 1.45 : 1.0;
            const curve = Math.max(0.18, 1 - 0.65 * Math.pow(Math.max(0, vFwd) / Math.max(topSpeed, 1), 1.4));
            vFwd += this.spec.accel * (1 + catchupBonus) * boostMult * curve * dt;
            this.reversePauseTimer = TUNING.REVERSE_PAUSE_SEC;
        } else if (effInput.backward && !this.drifting) {
            if (vFwd > 1.2) {
                vFwd = Math.max(0, vFwd - TUNING.BRAKE_DECEL * dt);
                this.reversePauseTimer = TUNING.REVERSE_PAUSE_SEC;
            } else if (this.reversePauseTimer > 0) {
                vFwd *= Math.max(0, 1 - 15 * dt);
                this.reversePauseTimer -= dt;
            } else {
                vFwd = Math.max(-TUNING.REVERSE_MAX_SPEED, vFwd - TUNING.REVERSE_ACCEL * dt);
            }
        } else {
            // Engine braking / coasting (higher on grass)
            const coast = TUNING.COAST_DECEL * (this.onRoad ? 1 : TUNING.OFFROAD_COAST_MULT);
            if (Math.abs(vFwd) <= coast * dt) vFwd = 0;
            else vFwd -= Math.sign(vFwd) * coast * dt;
        }

        // Clamp forward speed smoothly
        if (vFwd > topSpeed) {
            vFwd += (topSpeed - vFwd) * Math.min(1, 4.5 * dt);
        }
        vFwd = THREE.MathUtils.clamp(vFwd, -TUNING.REVERSE_MAX_SPEED, topSpeed * 1.1);

        // Lateral grip damping (high grip normally, lower while drifting)
        const latGrip = (this.drifting ? this.spec.driftGrip : this.spec.grip) * (this.onRoad ? 1.0 : 0.72);
        vLat *= Math.exp(-latGrip * dt);

        // Reconstruct world-space velocity vector using updated heading
        const newFwdX = Math.sin(this.heading);
        const newFwdZ = Math.cos(this.heading);
        const newRightX = -newFwdZ;
        const newRightZ = newFwdX;

        this.velocity.x = newFwdX * vFwd + newRightX * vLat;
        this.velocity.z = newFwdZ * vFwd + newRightZ * vLat;
        this.speed = vFwd;

        this._integrateAndCollide(dt, track, raceElapsedMs);

        // Track stuck (trying to drive but blocked) or wrong-way for auto-respawn
        const dot = newFwdX * near.tangent.x + newFwdZ * near.tangent.z;
        this.wrongWay = !this.finished && vFwd > 5 && dot < -0.38;

        const tryingToDriveStuck = Math.abs(vFwd) < 2.2 && (effInput.forward || effInput.backward);
        if (!this.finished && raceElapsedMs > 3000 && (this.wrongWay || tryingToDriveStuck)) {
            this.stuckTimer += dt;
            if (this.stuckTimer >= TUNING.RESPAWN_STUCK_SEC) {
                this.respawnAtCheckpoint(track);
            }
        } else {
            this.stuckTimer = 0;
        }
    }

    _integrateAndCollide(dt, track, raceElapsedMs) {
        this.position.x += this.velocity.x * dt;
        this.position.z += this.velocity.z * dt;

        // Barrier collision along track surface normal
        const near = track.getNearestTrackPoint(this.position, this.lastSplineIdx, this._nearScratch);
        this.lastSplineIdx = near.idx;
        const wallLimit = track.barrierCollisionHalf - 1.05;

        if (near.distance > wallLimit && near.distance > 0.001) {
            // Unit vector from track center outward toward wall
            const outX = (this.position.x - near.point.x) / near.distance;
            const outZ = (this.position.z - near.point.z) / near.distance;

            // Push cleanly back inside wall
            this.position.x = near.point.x + outX * wallLimit;
            this.position.z = near.point.z + outZ * wallLimit;

            // Inward wall normal (-out)
            const inX = -outX;
            const inZ = -outZ;
            const vDotN = this.velocity.x * inX + this.velocity.z * inZ;

            if (vDotN < 0) {
                const impact = -vDotN;
                // Remove normal velocity with small bounce, keep tangent velocity minus small scrape loss
                const tX = near.tangent.x;
                const tZ = near.tangent.z;
                const vDotT = this.velocity.x * tX + this.velocity.z * tZ;

                const bouncedN = impact * TUNING.WALL_RESTITUTION;
                const slidT = vDotT * (1 - TUNING.WALL_TANGENT_LOSS);

                this.velocity.x = tX * slidT + inX * bouncedN;
                this.velocity.z = tZ * slidT + inZ * bouncedN;

                // Gently align heading along wall tangent in travel direction
                const alignDir = vDotT >= 0 ? 1 : -1;
                const wallHeading = Math.atan2(tX * alignDir, tZ * alignDir);
                let hDiff = wallHeading - this.heading;
                while (hDiff > Math.PI) hDiff -= Math.PI * 2;
                while (hDiff < -Math.PI) hDiff += Math.PI * 2;
                this.heading += hDiff * 0.14;

                if (this.wallCooldown <= 0 && impact > 7) {
                    this.wallCooldown = TUNING.WALL_COOLDOWN;
                    if (this.onWallImpact) this.onWallImpact(impact);
                }
            }
        }

        // Check boost pads
        for (const pad of track.boostPads) {
            const dx = this.position.x - pad.position.x;
            const dz = this.position.z - pad.position.z;
            if (dx * dx + dz * dz < pad.radius * pad.radius) {
                if (this.boostTimer < 0.8) {
                    this.triggerBoost(TUNING.BOOST_PAD_DURATION);
                }
            }
        }

        // Check item boxes & oil hazards (skip if finished or invulnerable)
        if (!this.finished) {
            for (const box of track.itemBoxes) {
                if (box.cooldown > 0) continue;
                const dx = this.position.x - box.position.x;
                const dz = this.position.z - box.position.z;
                if (dx * dx + dz * dz < box.radius * box.radius) {
                    box.cooldown = 6.0;
                    box.mesh.visible = false;
                    const pool = ['rocket', 'shield', 'oil'];
                    this.activeItem = pool[Math.floor(Math.random() * pool.length)];
                    if (this.onItemPickup) this.onItemPickup(this.activeItem);
                    this.useItem(track); // auto-trigger party item on pickup for instant fun!
                }
            }

            if (this.invulnTimer <= 0 && this.shieldTimer <= 0) {
                for (let i = track.hazards.length - 1; i >= 0; i--) {
                    const h = track.hazards[i];
                    const dx = this.position.x - h.position.x;
                    const dz = this.position.z - h.position.z;
                    if (dx * dx + dz * dz < h.radius * h.radius) {
                        this.spinOutTimer = 0.85;
                        h.ttl = 0.01;
                        break;
                    }
                }
            }
        }

        // Gate (line-crossing) checkpoint detection
        if (!this.finished) {
            this._checkGateCrossing(track, raceElapsedMs);
        }
    }

    useItem(track) {
        if (!this.activeItem) return;
        const item = this.activeItem;
        this.activeItem = null;
        if (item === 'rocket') {
            this.triggerBoost(1.5);
        } else if (item === 'shield') {
            this.shieldTimer = 6.5;
        } else if (item === 'oil') {
            const backPos = {
                x: this.position.x - Math.sin(this.heading) * 4.5,
                z: this.position.z - Math.cos(this.heading) * 4.5,
            };
            track.spawnOilSlick(backPos);
        }
    }

    triggerBoost(duration) {
        const wasBoosted = this.boostTimer > 0.2;
        this.boostTimer = Math.max(this.boostTimer, duration);
        if (!wasBoosted && this.onBoostStart) this.onBoostStart();
    }

    respawnAtCheckpoint(track) {
        const cpIdx = (this.nextCP - 1 + track.numCheckpoints) % track.numCheckpoints;
        const cp = track.checkpoints[cpIdx];
        this.position.set(
            cp.point.x + cp.right.x * this.respawnLateral,
            0,
            cp.point.z + cp.right.z * this.respawnLateral
        );
        this.prevPosition.copy(this.position);
        this.velocity.set(0, 0, 0);
        this.speed = 0;
        this.heading = Math.atan2(cp.tangent.x, cp.tangent.z);
        this.prevHeading = this.heading;
        this.yawRate = 0;
        this.stuckTimer = 0;
        this.wrongWay = false;
        this.invulnTimer = TUNING.RESPAWN_INVULN_SEC;

        const near = track.getNearestTrackPoint(this.position, -1, this._nearScratch);
        this.lastSplineIdx = near.idx;
        this.prevGateS = this._gateSignedDist(track.checkpoints[this.nextCP]);
    }

    _checkGateCrossing(track, raceElapsedMs) {
        const cp = track.checkpoints[this.nextCP];
        const curS = this._gateSignedDist(cp);
        const lat = Math.abs((this.position.x - cp.point.x) * cp.right.x + (this.position.z - cp.point.z) * cp.right.z);

        // Must cross forward through gate plane (prevS <= 0 && curS > 0) within corridor width
        if (this.prevGateS <= 0 && curS > 0 && lat <= track.wallOffset + 8) {
            if (this.nextCP === 0) {
                this.lap++;
                const lapDur = raceElapsedMs - this.lapStartTime;
                if (lapDur > 1000) {
                    this.lapTimes.push(lapDur);
                    if (lapDur < this.bestLapTime) this.bestLapTime = lapDur;
                }
                this.lapStartTime = raceElapsedMs;
                this.nextCP = 1;
            } else {
                this.nextCP++;
                if (this.nextCP >= track.numCheckpoints) {
                    this.nextCP = 0;
                }
            }
            this.prevGateS = this._gateSignedDist(track.checkpoints[this.nextCP]);
        } else {
            this.prevGateS = curS;
        }
    }

    /* ═══════════════ AI SPLINE DRIVER (FOR BOTS & FINISHED CRUISE) ═══════════════ */
    computeBotInput(track, skill = 0.88) {
        const N = track.numSamples;
        const lookSteps = Math.round(14 + Math.abs(this.speed) * 0.25);
        const targetIdx = (this.lastSplineIdx + lookSteps) % N;
        const targetPt = track.pts[targetIdx];

        const dx = targetPt.x - this.position.x;
        const dz = targetPt.z - this.position.z;
        const desiredHeading = Math.atan2(dx, dz);

        let diff = desiredHeading - this.heading;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;

        // Ahead curvature check for smart cornering
        const farIdx = (this.lastSplineIdx + 36) % N;
        const t1 = track.tans[this.lastSplineIdx];
        const t2 = track.tans[farIdx];
        const bendDot = t1.x * t2.x + t1.z * t2.z;
        const tightCorner = bendDot < 0.72 && this.speed > 46;

        const steer = THREE.MathUtils.clamp(diff * 2.1, -1, 1);
        return {
            forward: !tightCorner && (Math.random() < skill || this.speed < 52),
            backward: tightCorner && this.speed > 55,
            left: steer > 0.08,
            right: steer < -0.08,
            steer,
            drift: false,
            respawn: false,
        };
    }

    /* ═══════════════ INTERPOLATED RENDER SYNC ═══════════════ */
    syncRender(alpha, dt) {
        const x = THREE.MathUtils.lerp(this.prevPosition.x, this.position.x, alpha);
        const z = THREE.MathUtils.lerp(this.prevPosition.z, this.position.z, alpha);

        // Shortest-angle heading interpolation
        let hDiff = this.heading - this.prevHeading;
        while (hDiff > Math.PI) hDiff -= Math.PI * 2;
        while (hDiff < -Math.PI) hDiff += Math.PI * 2;
        const h = this.prevHeading + hDiff * alpha;

        this.mesh.position.set(x, 0, z);
        this.mesh.rotation.y = h;

        // Ghost flicker while invulnerable after respawn
        if (!this.active) {
            this.mesh.visible = false;
        } else if (this.invulnTimer > 0) {
            this.mesh.visible = Math.floor(this.invulnTimer * 14) % 2 === 0;
        } else {
            this.mesh.visible = true;
        }

        if (this.boostFlame) {
            this.boostFlame.visible = this.boostTimer > 0;
            if (this.boostFlame.visible) {
                const s = 0.85 + Math.random() * 0.45;
                this.boostFlame.scale.set(1, 1, s);
            }
        }
        if (this.shieldMesh) {
            this.shieldMesh.visible = this.shieldTimer > 0;
            if (this.shieldMesh.visible) {
                this.shieldMesh.rotation.y += dt * 3;
            }
        }

        if (this.modelCtrl && dt > 0) {
            const w = this.modelCtrl.wheels;
            const spinDelta = (this.speed * dt) / 0.52;
            this.visualSteerAngle = THREE.MathUtils.lerp(this.visualSteerAngle, this.steerFiltered * 0.42, Math.min(1, dt * 14));

            if (w.bl) w.bl.rotation.x += spinDelta;
            if (w.br) w.br.rotation.x += spinDelta;
            if (w.fl) {
                w.fl.rotation.order = 'YXZ';
                w.fl.rotation.y = this.visualSteerAngle;
                w.fl.rotation.x += spinDelta;
            }
            if (w.fr) {
                w.fr.rotation.order = 'YXZ';
                w.fr.rotation.y = this.visualSteerAngle;
                w.fr.rotation.x += spinDelta;
            }
        }
    }

    /* ═══════════════ CONTINUOUS TRACK PROGRESS (NO FLICKER) ═══════════════ */
    getRaceProgress(track) {
        if (this.finished) {
            return 1000000 - this.finishTime * 0.001;
        }
        const near = track.getNearestTrackPoint(this.position, this.lastSplineIdx, this._nearScratch);
        const lastCP = (this.nextCP - 1 + track.numCheckpoints) % track.numCheckpoints;
        const expectedT = lastCP / track.numCheckpoints;
        let tRel = near.t;
        if (tRel - expectedT > 0.5) tRel -= 1.0;
        else if (expectedT - tRel > 0.5) tRel += 1.0;
        return this.lap + tRel;
    }

    getSpeedKmh() {
        return Math.abs(Math.round(this.speed * 3.1));
    }
}

// Oriented 3-circle car-to-car collision solver with mass-based impulses
export function resolveCarCollisions(cars, count, onCollision) {
    const circleRadius = 1.05;
    const offsets = [-1.25, 0, 1.25];
    const minDist = circleRadius * 2;
    const minDistSq = minDist * minDist;

    for (let i = 0; i < count; i++) {
        const c1 = cars[i];
        if (!c1.active || c1.invulnTimer > 0) continue;

        const f1x = Math.sin(c1.heading);
        const f1z = Math.cos(c1.heading);

        for (let j = i + 1; j < count; j++) {
            const c2 = cars[j];
            if (!c2.active || c2.invulnTimer > 0) continue;

            // Broadphase skip
            const bdx = c1.position.x - c2.position.x;
            const bdz = c1.position.z - c2.position.z;
            if (bdx * bdx + bdz * bdz > 36) continue;

            const f2x = Math.sin(c2.heading);
            const f2z = Math.cos(c2.heading);

            let bestPen = 0;
            let bestNx = 0;
            let bestNz = 0;

            for (const s1 of offsets) {
                const c1x = c1.position.x + f1x * s1;
                const c1z = c1.position.z + f1z * s1;
                for (const s2 of offsets) {
                    const c2x = c2.position.x + f2x * s2;
                    const c2z = c2.position.z + f2z * s2;

                    const dx = c1x - c2x;
                    const dz = c1z - c2z;
                    const dSq = dx * dx + dz * dz;
                    if (dSq < minDistSq && dSq > 1e-6) {
                        const d = Math.sqrt(dSq);
                        const pen = minDist - d;
                        if (pen > bestPen) {
                            bestPen = pen;
                            bestNx = dx / d;
                            bestNz = dz / d;
                        }
                    }
                }
            }

            if (bestPen > 0) {
                // Ensure collision normal always points outward from c2 toward c1
                if (bdx * bestNx + bdz * bestNz < 0) {
                    bestNx = -bestNx;
                    bestNz = -bestNz;
                }

                const invM1 = 1 / (c1.spec.mass || 1);
                const invM2 = 1 / (c2.spec.mass || 1);
                const invMSum = invM1 + invM2;

                const sep = bestPen / invMSum;
                c1.position.x += bestNx * sep * invM1;
                c1.position.z += bestNz * sep * invM1;
                c2.position.x -= bestNx * sep * invM2;
                c2.position.z -= bestNz * sep * invM2;

                const rvx = c1.velocity.x - c2.velocity.x;
                const rvz = c1.velocity.z - c2.velocity.z;
                const vRelN = rvx * bestNx + rvz * bestNz;

                if (vRelN < 0) {
                    const impulse = (-(1 + TUNING.CAR_RESTITUTION) * vRelN) / invMSum;
                    c1.velocity.x += bestNx * impulse * invM1;
                    c1.velocity.z += bestNz * impulse * invM1;
                    c2.velocity.x -= bestNx * impulse * invM2;
                    c2.velocity.z -= bestNz * impulse * invM2;

                    const impact = -vRelN;
                    if (impact > 5 && onCollision) {
                        onCollision(i, j, impact);
                    }
                }
            }
        }
    }
}
