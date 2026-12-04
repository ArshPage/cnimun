import * as THREE from 'three';
import { QUALITY_PRESETS } from './config.js';

export function computeViewportRects(playerCount, totalW, totalH) {
    const halfW = Math.floor(totalW / 2);
    const halfH = Math.floor(totalH / 2);

    if (playerCount === 2) {
        return [
            { x: 0, y: 0, w: halfW, h: totalH, domLeft: 0, domTop: 0, domW: halfW, domH: totalH },
            { x: halfW, y: 0, w: totalW - halfW, h: totalH, domLeft: halfW, domTop: 0, domW: totalW - halfW, domH: totalH },
        ];
    }
    if (playerCount === 3) {
        // WebGL y=0 is bottom; DOM top=0 is top
        return [
            { x: 0, y: halfH, w: halfW, h: totalH - halfH, domLeft: 0, domTop: 0, domW: halfW, domH: totalH - halfH },
            { x: halfW, y: halfH, w: totalW - halfW, h: totalH - halfH, domLeft: halfW, domTop: 0, domW: totalW - halfW, domH: totalH - halfH },
            { x: 0, y: 0, w: totalW, h: halfH, domLeft: 0, domTop: totalH - halfH, domW: totalW, domH: halfH },
        ];
    }
    // 4 players (and spectator default uses 4)
    return [
        { x: 0, y: halfH, w: halfW, h: totalH - halfH, domLeft: 0, domTop: 0, domW: halfW, domH: totalH - halfH },
        { x: halfW, y: halfH, w: totalW - halfW, h: totalH - halfH, domLeft: halfW, domTop: 0, domW: totalW - halfW, domH: totalH - halfH },
        { x: 0, y: 0, w: halfW, h: halfH, domLeft: 0, domTop: totalH - halfH, domW: halfW, domH: halfH },
        { x: halfW, y: 0, w: totalW - halfW, h: halfH, domLeft: halfW, domTop: totalH - halfH, domW: totalW - halfW, domH: halfH },
    ];
}

class ParticlePool {
    constructor(scene, maxParticles = 160) {
        this.max = maxParticles;
        this.cursor = 0;
        this.positions = new Float32Array(maxParticles * 3);
        this.colors = new Float32Array(maxParticles * 3);
        this.velocities = new Float32Array(maxParticles * 3);
        this.life = new Float32Array(maxParticles);

        for (let i = 0; i < maxParticles; i++) {
            this.positions[i * 3 + 1] = -999;
        }

        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
        geo.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));

        const mat = new THREE.PointsMaterial({
            size: 0.75,
            vertexColors: true,
            transparent: true,
            opacity: 0.75,
            depthWrite: false,
        });

        this.points = new THREE.Points(geo, mat);
        this.points.frustumCulled = false;
        scene.add(this.points);
    }

    spawn(x, y, z, vx, vy, vz, r, g, b, ttl = 0.5) {
        const i = this.cursor;
        this.cursor = (this.cursor + 1) % this.max;
        const i3 = i * 3;
        this.positions[i3] = x;
        this.positions[i3 + 1] = y;
        this.positions[i3 + 2] = z;
        this.velocities[i3] = vx;
        this.velocities[i3 + 1] = vy;
        this.velocities[i3 + 2] = vz;
        this.colors[i3] = r;
        this.colors[i3 + 1] = g;
        this.colors[i3 + 2] = b;
        this.life[i] = ttl;
    }

    update(dt) {
        let dirty = false;
        for (let i = 0; i < this.max; i++) {
            if (this.life[i] > 0) {
                this.life[i] -= dt;
                const i3 = i * 3;
                if (this.life[i] <= 0) {
                    this.positions[i3 + 1] = -999;
                } else {
                    this.positions[i3]     += this.velocities[i3] * dt;
                    this.positions[i3 + 1] += this.velocities[i3 + 1] * dt;
                    this.positions[i3 + 2] += this.velocities[i3 + 2] * dt;
                }
                dirty = true;
            }
        }
        if (dirty) {
            this.points.geometry.attributes.position.needsUpdate = true;
            this.points.geometry.attributes.color.needsUpdate = true;
        }
    }

    clear() {
        for (let i = 0; i < this.max; i++) {
            this.life[i] = 0;
            this.positions[i * 3 + 1] = -999;
        }
        this.points.geometry.attributes.position.needsUpdate = true;
    }
}

export class SceneRenderer {
    constructor(canvas) {
        this.canvas = canvas;
        this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
        this.renderer.shadowMap.autoUpdate = false;
        this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 1.12;
        this.renderer.setSize(window.innerWidth, window.innerHeight);

        this.scene = new THREE.Scene();
        this.cameras = [];
        this.camShake = [0, 0, 0, 0];
        this.camRoll = [0, 0, 0, 0];
        this.camLookTmp = new THREE.Vector3();
        this.camTargetTmp = new THREE.Vector3();

        for (let i = 0; i < 4; i++) {
            this.cameras.push(new THREE.PerspectiveCamera(60, 1, 0.5, 560));
        }
        this.showcaseCam = new THREE.PerspectiveCamera(52, window.innerWidth / window.innerHeight, 0.5, 650);
        this.showcaseAngle = 0;

        this.hemiLight = new THREE.HemisphereLight(0x9bd2f5, 0x2c6b2c, 0.7);
        this.sunLight = new THREE.DirectionalLight(0xfff6e3, 1.2);
        this.ambientLight = new THREE.AmbientLight(0x404856, 0.4);
        this._setupLights();

        this.particles = new ParticlePool(this.scene, 160);
        this.qualityTier = 'medium';
        this.bakePending = false;
        this.applyQuality('medium');
    }

    _setupLights() {
        this.scene.add(this.hemiLight);
        this.sunLight.position.set(80, 140, 60);
        this.sunLight.castShadow = true;
        const s = this.sunLight.shadow;
        s.mapSize.width = 1024;
        s.mapSize.height = 1024;
        s.camera.near = 10;
        s.camera.far = 520;
        s.camera.left = s.camera.bottom = -280;
        s.camera.right = s.camera.top = 280;
        s.bias = -0.0006;
        this.scene.add(this.sunLight);
        this.scene.add(this.ambientLight);
    }

    applyTheme(trackDef) {
        const th = trackDef.theme;
        this.scene.fog = new THREE.FogExp2(th.fogColor, th.fogDensity);
        this.renderer.setClearColor(th.fogColor);
        this.hemiLight.color.set(th.hemiSky);
        this.hemiLight.groundColor.set(th.hemiGround);
        this.sunLight.color.set(th.sunColor);
        this.sunLight.intensity = th.sunIntensity;
        this.ambientLight.color.set(th.ambientColor);
        this.ambientLight.intensity = th.ambientIntensity;

        const [cx, cz] = trackDef.scenery.centerOffset;
        this.sunLight.position.set(cx + 120, 180, cz + 80);
        this.sunLight.target.position.set(cx, 0, cz);
        this.sunLight.target.updateMatrixWorld();

        this.bakePending = true;
    }

    applyQuality(tierName) {
        const tier = QUALITY_PRESETS[tierName] || QUALITY_PRESETS.medium;
        this.qualityTier = tierName;
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, tier.maxDpr));

        if (tier.shadows === 'off') {
            this.renderer.shadowMap.enabled = false;
        } else {
            this.renderer.shadowMap.enabled = true;
            const sz = tier.shadowSize;
            if (this.sunLight.shadow.mapSize.width !== sz) {
                this.sunLight.shadow.mapSize.width = sz;
                this.sunLight.shadow.mapSize.height = sz;
                if (this.sunLight.shadow.map) {
                    this.sunLight.shadow.map.dispose();
                    this.sunLight.shadow.map = null;
                }
            }
            this.bakePending = true;
        }

        for (const cam of this.cameras) {
            cam.far = tier.drawDistance;
            cam.updateProjectionMatrix();
        }
        this.showcaseCam.far = tier.drawDistance + 120;
        this.showcaseCam.updateProjectionMatrix();
        this.particles.points.visible = !!tier.particles;
        if (!tier.particles) this.particles.clear();
    }

    resize() {
        const w = window.innerWidth;
        const h = window.innerHeight;
        this.renderer.setSize(w, h);
        this.showcaseCam.aspect = w / h;
        this.showcaseCam.updateProjectionMatrix();
    }

    triggerShake(slotIndex, intensity) {
        if (slotIndex >= 0 && slotIndex < 4) {
            this.camShake[slotIndex] = Math.min(0.95, Math.max(this.camShake[slotIndex], intensity));
        }
    }

    snapChaseCameras(cars, count) {
        for (let i = 0; i < count; i++) {
            const car = cars[i];
            const cam = this.cameras[i];
            const fwdX = Math.sin(car.heading);
            const fwdZ = Math.cos(car.heading);
            cam.position.set(car.position.x - fwdX * 13, 6.2, car.position.z - fwdZ * 13);
            cam.lookAt(car.position.x + fwdX * 10, 1.4, car.position.z + fwdZ * 10);
            this.camRoll[i] = 0;
            this.camShake[i] = 0;
        }
    }

    updateChaseCamerasAndEffects(cars, count, dt, viewports) {
        const tier = QUALITY_PRESETS[this.qualityTier] || QUALITY_PRESETS.medium;

        for (let i = 0; i < count; i++) {
            const car = cars[i];
            const cam = this.cameras[i];
            const vp = viewports[i];
            const speedRatio = Math.min(1.2, Math.abs(car.speed) / Math.max(1, car.spec.topSpeed));

            const fwdX = Math.sin(car.heading);
            const fwdZ = Math.cos(car.heading);
            const rightX = -fwdZ;
            const rightZ = fwdX;

            // Speed-dependent distance & height
            const followDist = 11.8 + speedRatio * 3.4 + (car.boostTimer > 0 ? 1.8 : 0);
            const followHeight = 5.4 + speedRatio * 0.9;

            // Look-ahead into turns
            const turnLead = car.yawRate * 2.2;
            this.camTargetTmp.set(
                car.mesh.position.x - fwdX * followDist + rightX * turnLead * 0.35,
                followHeight,
                car.mesh.position.z - fwdZ * followDist + rightZ * turnLead * 0.35
            );

            const lerpFactor = 1 - Math.pow(0.0018, dt);
            cam.position.lerp(this.camTargetTmp, lerpFactor);

            // Decay impact shake
            let sx = 0, sy = 0;
            if (this.camShake[i] > 0.01) {
                sx = (Math.random() * 2 - 1) * this.camShake[i];
                sy = (Math.random() * 2 - 1) * this.camShake[i] * 0.7;
                this.camShake[i] *= Math.exp(-8 * dt);
            } else {
                this.camShake[i] = 0;
            }

            this.camLookTmp.set(
                car.mesh.position.x + fwdX * 11 + rightX * turnLead + sx,
                1.5 + sy,
                car.mesh.position.z + fwdZ * 11 + rightZ * turnLead
            );
            cam.lookAt(this.camLookTmp);

            // Subtle roll/lean in turns & drifts
            const targetRoll = THREE.MathUtils.clamp(-car.yawRate * 0.035 * speedRatio, -0.075, 0.075);
            this.camRoll[i] = THREE.MathUtils.lerp(this.camRoll[i], targetRoll, Math.min(1, dt * 8));
            cam.rotateZ(this.camRoll[i]);

            // Viewport-aware FOV (keeps horizontal view generous in narrow 2P panes)
            const aspect = vp ? (vp.w / Math.max(1, vp.h)) : 1.0;
            const narrowComp = aspect < 1.1 ? (1.1 - aspect) * 16 : 0;
            const boostFov = car.boostTimer > 0 ? 11 : 0;
            cam.fov = Math.min(82, 58 + speedRatio * 10 + boostFov + narrowComp);
            cam.aspect = aspect;
            cam.updateProjectionMatrix();

            // Spawn pooled drift smoke / boost sparks
            if (tier.particles && car.active) {
                if (car.drifting && Math.abs(car.speed) > 15 && Math.random() < 0.75) {
                    const bx = car.mesh.position.x - fwdX * 1.6;
                    const bz = car.mesh.position.z - fwdZ * 1.6;
                    const isBlue = car.driftTime >= 0.65;
                    this.particles.spawn(
                        bx + (Math.random() - 0.5) * 1.4, 0.25, bz + (Math.random() - 0.5) * 1.4,
                        (Math.random() - 0.5) * 3, 1.5 + Math.random() * 1.5, (Math.random() - 0.5) * 3,
                        isBlue ? 0.35 : 0.8, isBlue ? 0.78 : 0.8, isBlue ? 1.0 : 0.8, 0.38
                    );
                }
                if (car.boostTimer > 0 && Math.random() < 0.85) {
                    const bx = car.mesh.position.x - fwdX * 2.1;
                    const bz = car.mesh.position.z - fwdZ * 2.1;
                    this.particles.spawn(
                        bx, 0.45, bz,
                        -fwdX * 8 + (Math.random() - 0.5) * 2, 1.0, -fwdZ * 8 + (Math.random() - 0.5) * 2,
                        0.25, 0.8, 1.0, 0.25
                    );
                }
            }
        }

        if (tier.particles) {
            this.particles.update(dt);
        }
    }

    renderShowcase(track, dt) {
        if (!track) return;
        this.showcaseAngle += dt * 0.22;
        const p0 = track.pts[0];
        const radius = 36;
        this.showcaseCam.position.set(
            p0.x + Math.cos(this.showcaseAngle) * radius,
            16,
            p0.z + Math.sin(this.showcaseAngle) * radius
        );
        this.showcaseCam.lookAt(p0.x, 2, p0.z + 10);

        const tier = QUALITY_PRESETS[this.qualityTier] || QUALITY_PRESETS.medium;
        if (this.renderer.shadowMap.enabled && (tier.shadows === 'realtime' || this.bakePending)) {
            this.renderer.shadowMap.needsUpdate = true;
            this.bakePending = false;
        }

        const w = window.innerWidth;
        const h = window.innerHeight;
        this.renderer.setScissorTest(false);
        this.renderer.setViewport(0, 0, w, h);
        this.renderer.render(this.scene, this.showcaseCam);
    }

    renderSplitScreen(count, viewports) {
        const tier = QUALITY_PRESETS[this.qualityTier] || QUALITY_PRESETS.medium;
        // At most ONE shadow pass per frame (or baked once on Medium)
        if (this.renderer.shadowMap.enabled) {
            if (tier.shadows === 'realtime' || this.bakePending) {
                this.renderer.shadowMap.needsUpdate = true;
                this.bakePending = false;
            }
        }

        this.renderer.setScissorTest(true);
        for (let i = 0; i < count && i < viewports.length; i++) {
            const vp = viewports[i];
            this.renderer.setViewport(vp.x, vp.y, vp.w, vp.h);
            this.renderer.setScissor(vp.x, vp.y, vp.w, vp.h);
            this.renderer.render(this.scene, this.cameras[i]);
        }
        this.renderer.setScissorTest(false);
    }
}
