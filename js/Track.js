import * as THREE from 'three';

export class Track {
    constructor(scene, trackDef, assets = null, qualityPreset = null) {
        this.scene = scene;
        this.def = trackDef;
        this.assets = assets;
        this.quality = qualityPreset || { treeDensity: 1.0, shadows: 'realtime' };

        this.trackHalfWidth = trackDef.trackHalfWidth;
        this.kerbWidth = trackDef.kerbWidth;
        this.wallOffset = this.trackHalfWidth + this.kerbWidth;
        this.wallThickness = trackDef.wallThickness;
        this.wallHeight = trackDef.wallHeight;
        this.barrierCollisionHalf = this.wallOffset; // inner face of wall
        this.numSamples = trackDef.numSamples;
        this.numCheckpoints = trackDef.numCheckpoints;

        this.group = new THREE.Group();
        this.scene.add(this.group);

        // Closed Catmull-Rom circuit
        const cp = trackDef.controlPoints.map(([x, y, z]) => new THREE.Vector3(x, y, z));
        this.spline = new THREE.CatmullRomCurve3(cp, true, 'catmullrom', 0.5);
        this.totalLength = this.spline.getLength();

        // Pre-sample spline points, tangents, and right-hand vectors (zero runtime allocs)
        this.pts = [];
        this.tans = [];
        this.rights = [];
        let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;

        for (let i = 0; i < this.numSamples; i++) {
            const t = i / this.numSamples;
            const p = this.spline.getPointAt(t);
            const tan = this.spline.getTangentAt(t).normalize();
            // Facing +Z: right = tan x up = (-tan.z, 0, tan.x) points -X (right on chase cam)
            const right = new THREE.Vector3(-tan.z, 0, tan.x).normalize();

            this.pts.push(p);
            this.tans.push(tan);
            this.rights.push(right);

            if (p.x < minX) minX = p.x;
            if (p.x > maxX) maxX = p.x;
            if (p.z < minZ) minZ = p.z;
            if (p.z > maxZ) maxZ = p.z;
        }

        const pad = this.wallOffset + 12;
        this.bounds = {
            minX: minX - pad,
            maxX: maxX + pad,
            minZ: minZ - pad,
            maxZ: maxZ + pad,
        };

        // Gate checkpoints along the spline
        this.checkpoints = [];
        for (let i = 0; i < this.numCheckpoints; i++) {
            const t = i / this.numCheckpoints;
            const point = this.spline.getPointAt(t);
            const tangent = this.spline.getTangentAt(t).normalize();
            const right = new THREE.Vector3(-tangent.z, 0, tangent.x).normalize();
            this.checkpoints.push({ point, tangent, right, t });
        }

        // Interactive track elements
        this.boostPads = [];
        this.itemBoxes = [];
        this.hazards = []; // oil slicks dropped during race

        this._buildSkyAndHills();
        this._buildGround();
        this._buildRoad();
        this._buildKerbs();
        this._buildBarriers();
        this._buildStartLine();
        this._buildBoostPads();
        this._buildItemBoxes();
        this._buildScenery();
    }

    dispose() {
        this.scene.remove(this.group);
        this.group.traverse((obj) => {
            if (obj.geometry) obj.geometry.dispose();
            if (obj.material) {
                const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
                for (const m of mats) {
                    if (m.map) m.map.dispose();
                    m.dispose();
                }
            }
        });
        this.hazards = [];
    }

    /* ═══════════════ SKY DOME & DISTANT HILLS ═══════════════ */
    _buildSkyAndHills() {
        const theme = this.def.theme;

        // Sky dome gradient
        const c = document.createElement('canvas');
        c.width = 4; c.height = 256;
        const ctx = c.getContext('2d');
        const grad = ctx.createLinearGradient(0, 0, 0, 256);
        grad.addColorStop(0.0, theme.skyTop);
        grad.addColorStop(0.52, theme.skyHorizon);
        grad.addColorStop(1.0, theme.groundColor);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, 4, 256);
        const skyTex = new THREE.CanvasTexture(c);
        skyTex.colorSpace = THREE.SRGBColorSpace;

        const skyGeo = new THREE.SphereGeometry(950, 24, 14);
        const skyMat = new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false, depthWrite: false });
        const sky = new THREE.Mesh(skyGeo, skyMat);
        this.group.add(sky);

        // Distant faceted hills ring so the horizon has depth
        const hillCount = 36;
        const hillGeo = new THREE.ConeGeometry(1, 1, 5);
        const hillMat = new THREE.MeshStandardMaterial({
            color: theme.hillColor,
            roughness: 1.0,
            flatShading: true,
        });
        const hills = new THREE.InstancedMesh(hillGeo, hillMat, hillCount);
        const dummy = new THREE.Object3D();
        const [cx, cz] = this.def.scenery.centerOffset;
        for (let i = 0; i < hillCount; i++) {
            const ang = (i / hillCount) * Math.PI * 2;
            const r = 640 + ((i * 73) % 140);
            const h = 45 + ((i * 37) % 65);
            const w = 95 + ((i * 53) % 70);
            dummy.position.set(cx + Math.cos(ang) * r, h * 0.42 - 4, cz + Math.sin(ang) * r);
            dummy.scale.set(w, h, w);
            dummy.rotation.y = ang * 1.7;
            dummy.updateMatrix();
            hills.setMatrixAt(i, dummy.matrix);
        }
        hills.instanceMatrix.needsUpdate = true;
        this.group.add(hills);
    }

    /* ═══════════════ TEXTURED GROUND ═══════════════ */
    _buildGround() {
        const theme = this.def.theme;
        const c = document.createElement('canvas');
        c.width = 256; c.height = 256;
        const ctx = c.getContext('2d');
        ctx.fillStyle = theme.groundColor;
        ctx.fillRect(0, 0, 256, 256);

        // Subtle grass texture pattern
        ctx.fillStyle = theme.groundAccent;
        for (let i = 0; i < 420; i++) {
            const x = (i * 73) % 256;
            const y = (i * 137) % 256;
            ctx.fillRect(x, y, 6 + (i % 6), 4 + (i % 5));
        }

        const tex = new THREE.CanvasTexture(c);
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(90, 90);
        tex.colorSpace = THREE.SRGBColorSpace;

        const geo = new THREE.PlaneGeometry(2000, 2000);
        const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.96, metalness: 0.0 });
        const m = new THREE.Mesh(geo, mat);
        m.rotation.x = -Math.PI / 2;
        m.position.y = -0.04;
        m.receiveShadow = true;
        this.group.add(m);
    }

    /* ═══════════════ ROAD SURFACE (CCW UPWARD +Y WINDING) ═══════════════ */
    _buildRoad() {
        const N = this.numSamples;
        const hw = this.trackHalfWidth;
        const verts = [], uvs = [], idx = [];

        for (let i = 0; i <= N; i++) {
            const s = i % N;
            const p = this.pts[s];
            const right = this.rights[s];

            // L = left edge when facing tan (+X when tan=+Z), R = right edge (-X when tan=+Z)
            const Lx = p.x - right.x * hw;
            const Lz = p.z - right.z * hw;
            const Rx = p.x + right.x * hw;
            const Rz = p.z + right.z * hw;

            verts.push(Lx, 0.015, Lz, Rx, 0.015, Rz);
            const v = (i / N) * 80;
            uvs.push(0, v, 1, v);

            if (i < N) {
                const b = i * 2;
                // Triangle winding (L, R, L_next) and (R, R_next, L_next) -> normal = +Y (UP)
                idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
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
        ctx.fillStyle = this.def.theme.asphaltColor;
        ctx.fillRect(0, 0, 512, 512);

        // Subtle asphalt grain
        ctx.fillStyle = 'rgba(255,255,255,0.03)';
        for (let i = 0; i < 600; i++) {
            ctx.fillRect((i * 97) % 512, (i * 53) % 512, 3, 3);
        }
        // Dashed centerline
        ctx.setLineDash([36, 36]);
        ctx.strokeStyle = 'rgba(235, 235, 235, 0.78)';
        ctx.lineWidth = 6;
        ctx.beginPath(); ctx.moveTo(256, 0); ctx.lineTo(256, 512); ctx.stroke();
        // Crisp white edge lines
        ctx.setLineDash([]);
        ctx.strokeStyle = '#f8fafc';
        ctx.lineWidth = 8;
        ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(14, 512); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(498, 0); ctx.lineTo(498, 512); ctx.stroke();

        const tex = new THREE.CanvasTexture(c);
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.colorSpace = THREE.SRGBColorSpace;

        const roadMesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
            map: tex,
            roughness: 0.85,
            metalness: 0.05,
        }));
        roadMesh.receiveShadow = true;
        this.group.add(roadMesh);
    }

    /* ═══════════════ RED / WHITE KERBS (UPWARD +Y WINDING) ═══════════════ */
    _buildKerbs() {
        const N = this.numSamples;
        const inner = this.trackHalfWidth;
        const outer = this.trackHalfWidth + this.kerbWidth;

        for (const side of [-1, 1]) {
            const verts = [], cols = [], idx = [];
            for (let i = 0; i <= N; i++) {
                const s = i % N;
                const p = this.pts[s];
                const right = this.rights[s];

                const aOff = side === -1 ? -outer : inner;
                const bOff = side === -1 ? -inner : outer;

                const Ax = p.x + right.x * aOff;
                const Az = p.z + right.z * aOff;
                const Bx = p.x + right.x * bOff;
                const Bz = p.z + right.z * bOff;

                verts.push(Ax, 0.025, Az, Bx, 0.025, Bz);

                const red = Math.floor(i / 4) % 2 === 0;
                const r = red ? 0.92 : 0.95;
                const g = red ? 0.14 : 0.95;
                const b = red ? 0.14 : 0.95;
                cols.push(r, g, b, r, g, b);

                if (i < N) {
                    const base = i * 2;
                    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
                }
            }

            const geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
            geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
            geo.setIndex(idx);
            geo.computeVertexNormals();

            const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
                vertexColors: true,
                roughness: 0.6,
            }));
            mesh.receiveShadow = true;
            this.group.add(mesh);
        }
    }

    /* ═══════════════ SOLID 3D BARRIER WALLS (VISIBLE FROM ALL SIDES) ═══════════════ */
    _buildBarriers() {
        const N = this.numSamples;
        const inOff = this.wallOffset;
        const outOff = this.wallOffset + this.wallThickness;
        const H = this.wallHeight;

        const verts = [];
        const cols = [];
        const idx = [];
        let vCursor = 0;

        for (const side of [-1, 1]) {
            const baseStart = vCursor;
            for (let i = 0; i <= N; i++) {
                const s = i % N;
                const p = this.pts[s];
                const right = this.rights[s];

                const ix = p.x + right.x * (side * inOff);
                const iz = p.z + right.z * (side * inOff);
                const ox = p.x + right.x * (side * outOff);
                const oz = p.z + right.z * (side * outOff);

                // 4 vertices per cross-section: 0:IB, 1:IT, 2:OT, 3:OB
                verts.push(
                    ix, 0, iz,
                    ix, H, iz,
                    ox, H, oz,
                    ox, 0, oz
                );

                const stripe = Math.floor(i / 5) % 2 === 0;
                const r = stripe ? 0.92 : 0.94;
                const g = stripe ? 0.16 : 0.94;
                const b = stripe ? 0.16 : 0.96;
                for (let k = 0; k < 4; k++) cols.push(r, g, b);
                vCursor += 4;
            }

            for (let i = 0; i < N; i++) {
                const a = baseStart + i * 4;
                const b = a + 4;
                if (side === -1) {
                    // Inner face toward road (-X when tan=+Z)
                    idx.push(a + 0, b + 0, a + 1, b + 0, b + 1, a + 1);
                    // Top face (+Y)
                    idx.push(a + 1, b + 1, a + 2, b + 1, b + 2, a + 2);
                    // Outer face away from road (+X)
                    idx.push(a + 2, b + 2, a + 3, b + 2, b + 3, a + 3);
                } else {
                    // Opposite winding on +1 side so inner faces +X (toward road), top faces +Y, outer faces -X
                    idx.push(a + 0, a + 1, b + 0, b + 0, a + 1, b + 1);
                    idx.push(a + 1, a + 2, b + 1, b + 1, a + 2, b + 2);
                    idx.push(a + 2, a + 3, b + 2, b + 2, a + 3, b + 3);
                }
            }
        }

        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
        geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
        geo.setIndex(idx);
        geo.computeVertexNormals();

        const wallMesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
            vertexColors: true,
            roughness: 0.45,
            side: THREE.DoubleSide,
        }));
        wallMesh.castShadow = true;
        wallMesh.receiveShadow = true;
        this.group.add(wallMesh);
    }

    /* ═══════════════ START / FINISH LINE & ARCH ═══════════════ */
    _buildStartLine() {
        const c = document.createElement('canvas');
        c.width = 256; c.height = 64;
        const ctx = c.getContext('2d');
        const sq = 16;
        for (let x = 0; x < 256; x += sq) {
            for (let y = 0; y < 64; y += sq) {
                ctx.fillStyle = ((x + y) / sq) % 2 === 0 ? '#ffffff' : '#111827';
                ctx.fillRect(x, y, sq, sq);
            }
        }
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        const geo = new THREE.PlaneGeometry(this.trackHalfWidth * 2, 4.5);
        const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.65 });
        const m = new THREE.Mesh(geo, mat);

        const p = this.pts[0];
        const tan0 = this.tans[0];
        const right0 = this.rights[0];
        const heading0 = Math.atan2(tan0.x, tan0.z);

        m.rotation.x = -Math.PI / 2;
        m.rotation.z = -heading0;
        m.position.set(p.x, 0.03, p.z);
        m.receiveShadow = true;
        this.group.add(m);

        // Arch poles
        const archGeo = new THREE.BoxGeometry(0.6, 6.8, 0.6);
        const archMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.3, roughness: 0.4 });
        for (const s of [-1, 1]) {
            const pole = new THREE.Mesh(archGeo, archMat);
            pole.position.set(p.x + right0.x * s * this.trackHalfWidth, 3.4, p.z + right0.z * s * this.trackHalfWidth);
            pole.rotation.y = heading0;
            pole.castShadow = true;
            this.group.add(pole);
        }

        const crossGeo = new THREE.BoxGeometry(this.trackHalfWidth * 2 + 0.8, 0.65, 0.65);
        const cross = new THREE.Mesh(crossGeo, new THREE.MeshStandardMaterial({ color: 0x1e293b }));
        cross.position.set(p.x, 6.8, p.z);
        cross.rotation.y = heading0;
        cross.castShadow = true;
        this.group.add(cross);

        // "CNIMUN GP" / "FINISH" banner
        const bannerC = document.createElement('canvas');
        bannerC.width = 512; bannerC.height = 96;
        const bCtx = bannerC.getContext('2d');
        bCtx.fillStyle = '#0f172a';
        bCtx.fillRect(0, 0, 512, 96);
        bCtx.fillStyle = '#ef4444';
        bCtx.fillRect(0, 0, 512, 10);
        bCtx.fillRect(0, 86, 512, 10);
        bCtx.fillStyle = '#ffffff';
        bCtx.font = 'bold 44px sans-serif';
        bCtx.textAlign = 'center';
        bCtx.textBaseline = 'middle';
        bCtx.fillText('CNIMUN  FINISH', 256, 48);

        const bannerTex = new THREE.CanvasTexture(bannerC);
        bannerTex.colorSpace = THREE.SRGBColorSpace;
        const banner = new THREE.Mesh(
            new THREE.PlaneGeometry(this.trackHalfWidth * 1.5, 2.2),
            new THREE.MeshStandardMaterial({ map: bannerTex, side: THREE.DoubleSide })
        );
        banner.position.set(p.x, 5.4, p.z);
        banner.rotation.y = heading0 + Math.PI;
        this.group.add(banner);
    }

    /* ═══════════════ BOOST PADS ═══════════════ */
    _buildBoostPads() {
        const c = document.createElement('canvas');
        c.width = 128; c.height = 128;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#0284c7';
        ctx.fillRect(0, 0, 128, 128);
        ctx.fillStyle = '#38bdf8';
        for (let y = 18; y < 120; y += 36) {
            ctx.beginPath();
            ctx.moveTo(20, y + 22);
            ctx.lineTo(64, y);
            ctx.lineTo(108, y + 22);
            ctx.lineTo(108, y + 32);
            ctx.lineTo(64, y + 10);
            ctx.lineTo(20, y + 32);
            ctx.closePath();
            ctx.fill();
        }
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;

        const padGeo = new THREE.PlaneGeometry(4.2, 6.5);
        const padMat = new THREE.MeshStandardMaterial({
            map: tex,
            emissive: 0x0ea5e9,
            emissiveIntensity: 0.55,
            roughness: 0.3,
        });

        for (const bp of (this.def.boostPads || [])) {
            const idx = Math.floor(bp.t * this.numSamples) % this.numSamples;
            const p = this.pts[idx];
            const tan = this.tans[idx];
            const right = this.rights[idx];
            const pos = new THREE.Vector3(
                p.x + right.x * bp.lateral,
                0.032,
                p.z + right.z * bp.lateral
            );
            const heading = Math.atan2(tan.x, tan.z);

            const mesh = new THREE.Mesh(padGeo, padMat);
            mesh.position.copy(pos);
            mesh.rotation.x = -Math.PI / 2;
            mesh.rotation.z = -heading;
            this.group.add(mesh);

            this.boostPads.push({ position: pos, radius: 3.4 });
        }
    }

    /* ═══════════════ ITEM BOXES (STRETCH PART 9) ═══════════════ */
    _buildItemBoxes() {
        const boxGeo = new THREE.BoxGeometry(1.7, 1.7, 1.7);
        const boxMat = new THREE.MeshStandardMaterial({
            color: 0xfacc15,
            emissive: 0xeab308,
            emissiveIntensity: 0.55,
            roughness: 0.25,
            metalness: 0.3,
            transparent: true,
            opacity: 0.9,
        });

        const laterals = [-4.2, 0, 4.2];
        for (const tRow of (this.def.itemRows || [])) {
            const idx = Math.floor(tRow * this.numSamples) % this.numSamples;
            const p = this.pts[idx];
            const right = this.rights[idx];

            for (const lat of laterals) {
                const pos = new THREE.Vector3(p.x + right.x * lat, 1.35, p.z + right.z * lat);
                const mesh = new THREE.Mesh(boxGeo, boxMat);
                mesh.position.copy(pos);
                this.group.add(mesh);

                this.itemBoxes.push({
                    position: pos,
                    mesh,
                    cooldown: 0,
                    radius: 2.1,
                });
            }
        }
    }

    updateDynamicProps(dt, elapsedSec) {
        // Animate item boxes & respawn timers
        for (const box of this.itemBoxes) {
            if (box.cooldown > 0) {
                box.cooldown -= dt;
                if (box.cooldown <= 0) {
                    box.cooldown = 0;
                    box.mesh.visible = true;
                }
            }
            if (box.mesh.visible) {
                box.mesh.rotation.y += dt * 1.9;
                box.mesh.rotation.x = Math.sin(elapsedSec * 2.2) * 0.25;
                box.mesh.position.y = 1.35 + Math.sin(elapsedSec * 3.0) * 0.22;
            }
        }

        // Expire temporary oil slicks
        for (let i = this.hazards.length - 1; i >= 0; i--) {
            this.hazards[i].ttl -= dt;
            if (this.hazards[i].ttl <= 0) {
                this.group.remove(this.hazards[i].mesh);
                this.hazards[i].mesh.geometry.dispose();
                this.hazards[i].mesh.material.dispose();
                this.hazards.splice(i, 1);
            }
        }
    }

    spawnOilSlick(pos) {
        const mesh = new THREE.Mesh(
            new THREE.CircleGeometry(2.3, 14),
            new THREE.MeshBasicMaterial({ color: 0x0f172a, transparent: true, opacity: 0.88 })
        );
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set(pos.x, 0.036, pos.z);
        this.group.add(mesh);
        this.hazards.push({ position: new THREE.Vector3(pos.x, 0, pos.z), radius: 2.3, ttl: 16, mesh });
    }

    /* ═══════════════ SCENERY (INSTANCEDMESH + GLTF BUILDINGS/TENTS) ═══════════════ */
    _buildScenery() {
        const seed = (s) => { let v = s; return () => { v = (v * 16807) % 2147483647; return v / 2147483647; }; };
        const rng = seed(this.def.id === 'sunset_canyon' ? 777 : 123);

        const p0 = this.pts[0];
        const right0 = this.rights[0];
        const tan0 = this.tans[0];
        const heading0 = Math.atan2(tan0.x, tan0.z);

        // Pit / spectator tents safely outside the main straight barriers
        const tentOffsets = [
            { along: 25, lat: -22, rot: heading0 + Math.PI / 2 },
            { along: 55, lat: -22, rot: heading0 + Math.PI / 2 },
            { along: 40, lat:  22, rot: heading0 - Math.PI / 2 },
        ];
        for (const spot of tentOffsets) {
            const x = p0.x + tan0.x * spot.along + right0.x * spot.lat;
            const z = p0.z + tan0.z * spot.along + right0.z * spot.lat;
            if (this.getNearestTrackPoint({ x, z }).distance >= this.wallOffset + 8) {
                const tent = this.assets ? this.assets.getModelClone('tents') : null;
                if (tent) {
                    tent.position.set(x, 0, z);
                    tent.scale.setScalar(1.8);
                    tent.rotation.y = spot.rot;
                    tent.traverse(c => { if (c.isMesh) { c.castShadow = true; c.receiveShadow = true; } });
                    this.group.add(tent);
                }
            }
        }

        // Paddock garages/buildings
        const [cx, cz] = this.def.scenery.centerOffset;
        const buildingCandidates = [
            { key: 'garage',   x: p0.x - right0.x * 34, z: p0.z - right0.z * 34, scale: 12, rot: heading0 },
            { key: 'building', x: cx - 60, z: cz + 40, scale: 13, rot: 0.7 },
            { key: 'garage',   x: cx + 70, z: cz - 50, scale: 12, rot: -1.1 },
            { key: 'building', x: cx - 120, z: cz - 90, scale: 14, rot: 2.1 },
        ];
        for (const b of buildingCandidates) {
            if (this.getNearestTrackPoint({ x: b.x, z: b.z }).distance >= this.wallOffset + 12) {
                const obj = this.assets ? this.assets.getModelClone(b.key) : null;
                if (obj) {
                    obj.position.set(b.x, 0, b.z);
                    obj.scale.setScalar(b.scale);
                    obj.rotation.y = b.rot;
                    obj.traverse(c => { if (c.isMesh) { c.castShadow = true; c.receiveShadow = true; } });
                    this.group.add(obj);
                }
            }
        }

        // Collect valid tree & cone transforms outside track barriers
        const density = this.quality?.treeDensity ?? 1.0;
        const targetTrees = Math.round((this.def.scenery.treeCount || 150) * density);
        const treesA = [];
        const treesB = [];
        const spread = this.def.scenery.spreadRadius || 540;

        for (let i = 0; i < targetTrees * 2 && (treesA.length + treesB.length) < targetTrees; i++) {
            const ang = rng() * Math.PI * 2;
            const d = 40 + rng() * spread;
            const x = cx + Math.cos(ang) * d;
            const z = cz + Math.sin(ang) * d;
            if (this.getNearestTrackPoint({ x, z }).distance < this.wallOffset + 10) continue;

            const item = { x, z, scale: 9 + rng() * 6, rot: rng() * Math.PI * 2 };
            if (i % 2 === 0) treesA.push(item);
            else treesB.push(item);
        }

        // Render trees as InstancedMesh (2 draw calls total instead of 150!)
        this._addInstancedScenery('treesTall', treesA, 0x1a6b1a);
        this._addInstancedScenery('trees', treesB, 0x227a22);

        // Racing cones near start grid / pit edge (1 InstancedMesh draw call)
        const coneParts = this.assets ? this.assets.getInstancedMeshParts('cone') : null;
        if (coneParts) {
            const coneTransforms = [];
            for (let k = -2; k <= 2; k++) {
                coneTransforms.push({
                    x: p0.x + tan0.x * (12 + k * 8) - right0.x * (this.trackHalfWidth + 0.4),
                    z: p0.z + tan0.z * (12 + k * 8) - right0.z * (this.trackHalfWidth + 0.4),
                    scale: 1.8,
                    rot: 0,
                });
            }
            const inst = new THREE.InstancedMesh(coneParts.geometry, coneParts.material, coneTransforms.length);
            const dummy = new THREE.Object3D();
            coneTransforms.forEach((tr, idx) => {
                dummy.position.set(tr.x, 0, tr.z);
                dummy.scale.setScalar(tr.scale);
                dummy.rotation.y = tr.rot;
                dummy.updateMatrix();
                inst.setMatrixAt(idx, dummy.matrix);
            });
            inst.instanceMatrix.needsUpdate = true;
            this.group.add(inst);
        }
    }

    _addInstancedScenery(assetKey, transforms, fallbackColor) {
        if (!transforms.length) return;
        const parts = this.assets ? this.assets.getInstancedMeshParts(assetKey) : null;

        let geo, mat;
        let isFallback = false;
        if (parts) {
            geo = parts.geometry;
            mat = parts.material;
        } else {
            isFallback = true;
            geo = new THREE.ConeGeometry(0.4, 1.0, 6);
            geo.translate(0, 0.5, 0);
            mat = new THREE.MeshStandardMaterial({ color: fallbackColor, roughness: 0.9 });
        }

        const inst = new THREE.InstancedMesh(geo, mat, transforms.length);
        inst.castShadow = true;
        inst.receiveShadow = true;
        inst.frustumCulled = true;

        const dummy = new THREE.Object3D();
        transforms.forEach((tr, i) => {
            dummy.position.set(tr.x, 0, tr.z);
            dummy.scale.setScalar(isFallback ? tr.scale * 0.7 : tr.scale);
            dummy.rotation.y = tr.rot;
            dummy.updateMatrix();
            inst.setMatrixAt(i, dummy.matrix);
        });
        inst.instanceMatrix.needsUpdate = true;
        this.group.add(inst);
    }

    /* ═══════════════ QUERIES (LOCAL WINDOW SEARCH, ZERO ALLOCS) ═══════════════ */
    getNearestTrackPoint(pos, hintIdx = -1, out = null) {
        const res = out || { point: null, tangent: null, right: null, distance: 0, t: 0, idx: 0 };
        const N = this.numSamples;
        let minD = Infinity;
        let bestIdx = 0;

        if (hintIdx >= 0 && hintIdx < N) {
            const win = 35;
            for (let offset = -win; offset <= win; offset++) {
                const i = (hintIdx + offset + N) % N;
                const p = this.pts[i];
                const dx = pos.x - p.x;
                const dz = pos.z - p.z;
                const d = dx * dx + dz * dz;
                if (d < minD) { minD = d; bestIdx = i; }
            }
            // If reasonably close to track, trust local window
            if (minD < 55 * 55) {
                res.point = this.pts[bestIdx];
                res.tangent = this.tans[bestIdx];
                res.right = this.rights[bestIdx];
                res.distance = Math.sqrt(minD);
                res.t = bestIdx / N;
                res.idx = bestIdx;
                return res;
            }
        }

        for (let i = 0; i < N; i++) {
            const p = this.pts[i];
            const dx = pos.x - p.x;
            const dz = pos.z - p.z;
            const d = dx * dx + dz * dz;
            if (d < minD) { minD = d; bestIdx = i; }
        }
        res.point = this.pts[bestIdx];
        res.tangent = this.tans[bestIdx];
        res.right = this.rights[bestIdx];
        res.distance = Math.sqrt(minD);
        res.t = bestIdx / N;
        res.idx = bestIdx;
        return res;
    }

    isOnTrack(pos, hintIdx = -1) {
        return this.getNearestTrackPoint(pos, hintIdx).distance <= this.trackHalfWidth;
    }

    getStartPositions(count = 4) {
        const p = this.pts[0];
        const tan = this.tans[0];
        const right = this.rights[0];
        const h = Math.atan2(tan.x, tan.z);

        const offsets = [
            { lateral: -3.2, back:  5 },
            { lateral:  3.2, back: 10 },
            { lateral: -3.2, back: 15 },
            { lateral:  3.2, back: 20 },
        ];

        return offsets.slice(0, count).map(off => ({
            position: new THREE.Vector3(
                p.x + right.x * off.lateral - tan.x * off.back,
                0,
                p.z + right.z * off.lateral - tan.z * off.back
            ),
            heading: h,
        }));
    }
}
