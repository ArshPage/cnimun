import * as THREE from 'three';

export class Track {
    constructor(scene, assets = null) {
        this.scene = scene;
        this.assets = assets;
        this.trackHalfWidth = 10;
        this.barrierWidth = 1.5;
        this.numSamples = 600;

        /* ── control points (XZ plane, closed circuit) ── */
        const cp = [
            new THREE.Vector3(  0,   0,    0),
            new THREE.Vector3(  0,   0,   75),
            new THREE.Vector3(-35,   0,  120),
            new THREE.Vector3(-90,   0,  125),
            new THREE.Vector3(-145,  0,   90),
            new THREE.Vector3(-160,  0,   30),
            new THREE.Vector3(-135,  0,  -25),
            new THREE.Vector3( -90,  0,  -60),
            new THREE.Vector3( -40,  0,  -95),
            new THREE.Vector3(  15,  0, -120),
            new THREE.Vector3(  65,  0, -100),
            new THREE.Vector3(  80,  0,  -55),
            new THREE.Vector3(  55,  0,  -15),
        ];

        this.spline = new THREE.CatmullRomCurve3(cp, true, 'catmullrom', 0.5);

        /* ── pre-sample for fast lookups ── */
        this.pts = [];
        this.tans = [];
        for (let i = 0; i < this.numSamples; i++) {
            const t = i / this.numSamples;
            this.pts.push(this.spline.getPointAt(t));
            this.tans.push(this.spline.getTangentAt(t).normalize());
        }

        /* ── checkpoints ── */
        this.numCheckpoints = 12;
        this.checkpoints = [];
        for (let i = 0; i < this.numCheckpoints; i++) {
            const t = i / this.numCheckpoints;
            this.checkpoints.push(this.spline.getPointAt(t));
        }

        /* ── build visuals ── */
        this._road();
        this._barriers();
        this._ground();
        this._startLine();
        this._scenery();
    }

    /* ═══════════════ ROAD SURFACE ═══════════════ */
    _road() {
        const N = this.numSamples;
        const hw = this.trackHalfWidth;
        const verts = [], uvs = [], idx = [];

        for (let i = 0; i <= N; i++) {
            const t = (i % N) / N;
            const p = this.spline.getPointAt(t);
            const tan = this.spline.getTangentAt(t).normalize();
            const norm = new THREE.Vector3(-tan.z, 0, tan.x);

            const L = p.clone().add(norm.clone().multiplyScalar( hw));
            const R = p.clone().add(norm.clone().multiplyScalar(-hw));

            verts.push(L.x, 0.01, L.z,  R.x, 0.01, R.z);
            const u = i / N * 30;
            uvs.push(0, u, 1, u);

            if (i < N) {
                const b = i * 2;
                idx.push(b, b+1, b+2,  b+1, b+3, b+2);
            }
        }

        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        geo.setIndex(idx);
        geo.computeVertexNormals();

        const c = document.createElement('canvas');
        c.width = 512; c.height = 512;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#383838';
        ctx.fillRect(0, 0, 512, 512);
        ctx.setLineDash([30, 30]);
        ctx.strokeStyle = '#ddd';
        ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(256, 0); ctx.lineTo(256, 512); ctx.stroke();
        ctx.setLineDash([]);
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 5;
        ctx.beginPath(); ctx.moveTo(16, 0); ctx.lineTo(16, 512); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(496, 0); ctx.lineTo(496, 512); ctx.stroke();

        const tex = new THREE.CanvasTexture(c);
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;

        this.scene.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
            map: tex, roughness: 0.85, metalness: 0.05,
        })));
    }

    /* ═══════════════ BARRIERS ═══════════════ */
    _barriers() {
        const N = this.numSamples;
        const bOff = this.trackHalfWidth + this.barrierWidth * 0.5;
        const bH = 1.0;

        for (const side of [-1, 1]) {
            const v = [], cols = [], idx = [];
            for (let i = 0; i <= N; i++) {
                const t = (i % N) / N;
                const p = this.spline.getPointAt(t);
                const tan = this.spline.getTangentAt(t).normalize();
                const n = new THREE.Vector3(-tan.z, 0, tan.x);
                const pos = p.clone().add(n.clone().multiplyScalar(side * bOff));

                v.push(pos.x, 0, pos.z,  pos.x, bH, pos.z);

                const stripe = Math.floor(i / 6) % 2 === 0;
                const r = stripe ? 0.95 : 0.85, g = stripe ? 0.15 : 0.85, b = stripe ? 0.15 : 0.85;
                cols.push(r,g,b, r,g,b);

                if (i < N) {
                    const base = i * 2;
                    idx.push(base, base+2, base+1,  base+1, base+2, base+3);
                }
            }
            const geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
            geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
            geo.setIndex(idx);
            geo.computeVertexNormals();
            this.scene.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45 })));
        }
    }

    /* ═══════════════ GROUND ═══════════════ */
    _ground() {
        const geo = new THREE.PlaneGeometry(800, 800, 1, 1);
        const mat = new THREE.MeshStandardMaterial({ color: 0x2a7a2a, roughness: 1 });
        const m = new THREE.Mesh(geo, mat);
        m.rotation.x = -Math.PI / 2;
        m.position.y = -0.02;
        m.receiveShadow = true;
        this.scene.add(m);
    }

    /* ═══════════════ START / FINISH LINE ═══════════════ */
    _startLine() {
        const c = document.createElement('canvas');
        c.width = 128; c.height = 64;
        const ctx = c.getContext('2d');
        const sq = 16;
        for (let x = 0; x < 128; x += sq)
            for (let y = 0; y < 64; y += sq) {
                ctx.fillStyle = ((x + y) / sq) % 2 === 0 ? '#fff' : '#111';
                ctx.fillRect(x, y, sq, sq);
            }
        const tex = new THREE.CanvasTexture(c);
        const geo = new THREE.PlaneGeometry(this.trackHalfWidth * 2, 4);
        const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 });
        const m = new THREE.Mesh(geo, mat);
        const p = this.spline.getPointAt(0);
        const tan0 = this.spline.getTangentAt(0).normalize();
        const norm0 = new THREE.Vector3(-tan0.z, 0, tan0.x);
        const heading0 = Math.atan2(tan0.x, tan0.z);

        m.rotation.x = -Math.PI / 2;
        m.rotation.z = -heading0;
        m.position.set(p.x, 0.025, p.z);
        this.scene.add(m);

        /* finish-line arch */
        const archGeo = new THREE.BoxGeometry(0.4, 6, 0.4);
        const archMat = new THREE.MeshStandardMaterial({ color: 0xeeeeee });
        for (const s of [-1, 1]) {
            const pole = new THREE.Mesh(archGeo, archMat);
            const pp = p.clone().add(norm0.clone().multiplyScalar(s * this.trackHalfWidth));
            pole.position.set(pp.x, 3, pp.z);
            pole.castShadow = true;
            this.scene.add(pole);
        }
        const crossGeo = new THREE.BoxGeometry(this.trackHalfWidth * 2 + 0.4, 0.5, 0.5);
        const cross = new THREE.Mesh(crossGeo, new THREE.MeshStandardMaterial({ color: 0x222222 }));
        cross.position.set(p.x, 6, p.z);
        cross.rotation.y = heading0;
        this.scene.add(cross);

        // "FINISH" banner
        const bannerC = document.createElement('canvas');
        bannerC.width = 256; bannerC.height = 64;
        const bCtx = bannerC.getContext('2d');
        bCtx.fillStyle = '#111';
        bCtx.fillRect(0, 0, 256, 64);
        bCtx.fillStyle = '#fff';
        bCtx.font = 'bold 40px sans-serif';
        bCtx.textAlign = 'center';
        bCtx.textBaseline = 'middle';
        bCtx.fillText('FINISH', 128, 32);
        const bannerTex = new THREE.CanvasTexture(bannerC);
        const bannerGeo = new THREE.PlaneGeometry(this.trackHalfWidth * 1.5, 2);
        const bannerMat = new THREE.MeshStandardMaterial({ map: bannerTex, side: THREE.DoubleSide });
        const banner = new THREE.Mesh(bannerGeo, bannerMat);
        banner.position.set(p.x, 5, p.z);
        banner.rotation.y = heading0 + Math.PI;
        this.scene.add(banner);
    }

    /* ═══════════════ SCENERY (GLTF + PROCEDURAL FALLBACK) ═══════════════ */
    _placeModel(key, x, z, scale, rotY = 0) {
        if (!this.assets) return false;
        const obj = this.assets.getModelClone(key);
        if (!obj) return false;
        obj.position.set(x, 0, z);
        obj.scale.setScalar(scale);
        obj.rotation.y = rotY;
        obj.traverse((c) => {
            if (c.isMesh) {
                c.castShadow = true;
                c.receiveShadow = true;
            }
        });
        this.scene.add(obj);
        return true;
    }

    _scenery() {
        const seed = (s) => { let v = s; return () => { v = (v * 16807) % 2147483647; return v / 2147483647; }; };
        const rng = seed(123);

        // Pit / spectator tents along the main straight (safely clear of road)
        const tentSpots = [
            { x: -24, z: 22, rot: Math.PI / 2 },
            { x: -24, z: 46, rot: Math.PI / 2 },
            { x: 24, z: 32, rot: -Math.PI / 2 },
        ];
        tentSpots.forEach((spot) => {
            if (this.getNearestTrackPoint(new THREE.Vector3(spot.x, 0, spot.z)).distance >= 20) {
                if (!this._placeModel('tents', spot.x, spot.z, 1.8, spot.rot)) {
                    const stand = new THREE.Mesh(
                        new THREE.BoxGeometry(14, 4, 5),
                        new THREE.MeshStandardMaterial({ color: 0x666666 })
                    );
                    stand.position.set(spot.x, 2, spot.z);
                    stand.rotation.y = spot.rot;
                    stand.castShadow = true;
                    this.scene.add(stand);
                }
            }
        });

        // Paddock garages & buildings around outer infield/outfield
        const buildingSpots = [
            { key: 'garage', x: -28, z: -15, scale: 11, rot: 0.4 },
            { key: 'building', x: -50, z: 20, scale: 11, rot: 1.2 },
            { key: 'garage', x: 34, z: 60, scale: 11, rot: -0.9 },
            { key: 'building', x: -70, z: -10, scale: 12, rot: 0.1 },
        ];
        buildingSpots.forEach((b) => {
            if (this.getNearestTrackPoint(new THREE.Vector3(b.x, 0, b.z)).distance >= 24) {
                this._placeModel(b.key, b.x, b.z, b.scale, b.rot);
            }
        });

        // Shared procedural fallback tree geometries
        const trunkGeo = new THREE.CylinderGeometry(0.4, 0.55, 3, 6);
        const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5a3310 });
        const crownGeo = new THREE.ConeGeometry(2.5, 5, 7);
        const crownMat = new THREE.MeshStandardMaterial({ color: 0x1a6b1a });
        const crownMat2 = new THREE.MeshStandardMaterial({ color: 0x227a22 });

        // Forest patches & tree clusters around track
        let placedGLTFPatches = 0;
        for (let i = 0; i < 85; i++) {
            const a = rng() * Math.PI * 2;
            const d = 42 + rng() * 175;
            const x = Math.cos(a) * d - 40;
            const z = Math.sin(a) * d;
            if (this.getNearestTrackPoint(new THREE.Vector3(x, 0, z)).distance < 26) continue;

            const rot = rng() * Math.PI * 2;
            let placed = false;
            if (this.assets) {
                if (placedGLTFPatches < 22 && i % 3 === 0) {
                    placed = this._placeModel('forest', x, z, 1.8 + rng() * 0.7, rot);
                    if (placed) placedGLTFPatches++;
                } else {
                    const treeKey = rng() > 0.5 ? 'treesTall' : 'trees';
                    placed = this._placeModel(treeKey, x, z, 9 + rng() * 4, rot);
                }
            }

            if (!placed) {
                const g = new THREE.Group();
                const trunk = new THREE.Mesh(trunkGeo, trunkMat);
                trunk.position.y = 1.5;
                trunk.castShadow = true;
                g.add(trunk);

                const sc = 0.7 + rng() * 0.6;
                const crown = new THREE.Mesh(crownGeo, rng() > 0.5 ? crownMat : crownMat2);
                crown.position.y = 5;
                crown.scale.setScalar(sc);
                crown.castShadow = true;
                g.add(crown);

                g.position.set(x, 0, z);
                this.scene.add(g);
            }
        }
    }

    /* ═══════════════ QUERIES ═══════════════ */
    getNearestTrackPoint(pos) {
        let minD = Infinity, idx = 0;
        for (let i = 0; i < this.pts.length; i++) {
            const dx = pos.x - this.pts[i].x;
            const dz = pos.z - this.pts[i].z;
            const d = dx * dx + dz * dz;
            if (d < minD) { minD = d; idx = i; }
        }
        return {
            point: this.pts[idx],
            tangent: this.tans[idx],
            distance: Math.sqrt(minD),
            t: idx / this.numSamples,
        };
    }

    isOnTrack(pos) {
        return this.getNearestTrackPoint(pos).distance <= this.trackHalfWidth;
    }

    getStartPositions(count = 4) {
        const p  = this.spline.getPointAt(0);
        const t  = this.spline.getTangentAt(0).normalize();
        const n  = new THREE.Vector3(-t.z, 0, t.x);
        const h  = Math.atan2(t.x, t.z);

        const offsets = [
            { lateral:  3.5, back: 0 },
            { lateral: -3.5, back: 5 },
            { lateral:  3.5, back: 10 },
            { lateral: -3.5, back: 15 },
        ];

        return offsets.slice(0, count).map(off => ({
            position: p.clone().add(n.clone().multiplyScalar(off.lateral)).sub(t.clone().multiplyScalar(off.back)),
            heading: h
        }));
    }
}
