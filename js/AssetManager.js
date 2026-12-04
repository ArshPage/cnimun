import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/GLTFLoader.js';

const MODEL_PATHS = {
    car_formula: './assets/models/cars/race.glb',
    car_future:  './assets/models/cars/race-future.glb',
    car_sports:  './assets/models/cars/sedan-sports.glb',
    car_rally:   './assets/models/cars/hatchback-sports.glb',
    cone:        './assets/models/cars/cone.glb',
    forest:      './assets/models/racing/decoration-forest.glb',
    tents:       './assets/models/racing/decoration-tents.glb',
    trees:       './assets/models/city/grass-trees.glb',
    treesTall:   './assets/models/city/grass-trees-tall.glb',
    garage:      './assets/models/city/building-garage.glb',
    building:    './assets/models/city/building-small-a.glb',
};

// Paint swatch detector per car model so ONLY primary car body paint is tinted,
// keeping windshields, tires, headlights, and trim untouched.
function isCarPaintPixel(modelKey, r, g, b) {
    if (modelKey === 'car_future') {
        // Blue paint block
        return b > 165 && r < 135 && (b - r) > 55 && (b - g) > 30;
    }
    if (modelKey === 'car_rally') {
        // Green/teal paint block
        return g > 125 && r < 115 && (g - r) > 40;
    }
    // car_formula & car_sports use the warm red paint block
    return r > 175 && g < 130 && b < 110 && (r - g) > 75 && (r - b) > 85;
}

export class AssetManager {
    constructor() {
        this.loader = new GLTFLoader();
        this.cache = new Map();
        this.tintedMaterialCache = new Map();
        this.carColormapImages = new Map();
    }

    async preloadAll(onProgress) {
        const entries = Object.entries(MODEL_PATHS);
        let completed = 0;

        const promises = entries.map(async ([key, url]) => {
            try {
                const gltf = await this._loadGLTF(url);
                this.cache.set(key, gltf.scene);

                if (key.startsWith('car_')) {
                    gltf.scene.traverse((child) => {
                        if (child.isMesh && child.material && child.material.map && child.material.map.image) {
                            this.carColormapImages.set(key, child.material.map.image);
                        }
                    });
                }
            } catch (err) {
                console.warn(`AssetManager: fallback active for "${key}" (${url}):`, err?.message || err);
                this.cache.set(key, null);
            } finally {
                completed++;
                if (onProgress) onProgress(completed, entries.length, key);
            }
        });

        await Promise.all(promises);
    }

    _loadGLTF(url, timeoutMs = 10000) {
        return new Promise((resolve, reject) => {
            let settled = false;
            const timer = setTimeout(() => {
                if (!settled) {
                    settled = true;
                    reject(new Error(`Timeout after ${timeoutMs}ms`));
                }
            }, timeoutMs);
            this.loader.load(
                url,
                (gltf) => {
                    if (settled) return;
                    settled = true;
                    clearTimeout(timer);
                    resolve(gltf);
                },
                undefined,
                (err) => {
                    if (settled) return;
                    settled = true;
                    clearTimeout(timer);
                    reject(err);
                }
            );
        });
    }

    getModelClone(key) {
        const template = this.cache.get(key);
        if (!template) return null;
        return template.clone(true);
    }

    // Extract single baked Geometry + Material for fast THREE.InstancedMesh rendering
    getInstancedMeshParts(key) {
        const template = this.cache.get(key);
        if (!template) return null;

        template.updateMatrixWorld(true);
        let found = null;
        template.traverse((child) => {
            if (!found && child.isMesh && child.geometry && child.material) {
                const geom = child.geometry.clone();
                geom.applyMatrix4(child.matrixWorld);
                found = { geometry: geom, material: child.material };
            }
        });
        return found;
    }

    // Build a cloned race car model tinted per player color
    // Returns { group, wheels: { fl, fr, bl, br }, setColor(hex) } or null if unavailable
    createCarModel(modelKey, hexColor) {
        const resolvedKey = this.cache.get(modelKey) ? modelKey : 'car_formula';
        const template = this.cache.get(resolvedKey);
        if (!template) return null;

        const root = new THREE.Group();
        const model = template.clone(true);
        model.scale.setScalar(1.75);
        root.add(model);

        const bodyMeshes = [];
        const wheels = { fl: null, fr: null, bl: null, br: null };

        model.traverse((child) => {
            if (child.isMesh) {
                child.castShadow = true;
                child.receiveShadow = false;
                if (child.name === 'body' || child.name === 'spoiler') {
                    bodyMeshes.push(child);
                }
            }
            if (child.name === 'wheel-front-left') wheels.fl = child;
            if (child.name === 'wheel-front-right') wheels.fr = child;
            if (child.name === 'wheel-back-left') wheels.bl = child;
            if (child.name === 'wheel-back-right') wheels.br = child;
        });

        const applyColor = (hex) => {
            if (!bodyMeshes.length) return;
            const mat = this._getTintedBodyMaterial(resolvedKey, hex, bodyMeshes[0].material);
            if (mat) {
                for (const m of bodyMeshes) m.material = mat;
            }
        };

        applyColor(hexColor);

        return {
            group: root,
            wheels,
            setColor: applyColor,
        };
    }

    _getTintedBodyMaterial(modelKey, hexColor, sourceMat) {
        const normHex = new THREE.Color(hexColor).getHexString();
        const cacheKey = `${modelKey}:${normHex}`;
        if (this.tintedMaterialCache.has(cacheKey)) {
            return this.tintedMaterialCache.get(cacheKey);
        }

        const clonedMat = sourceMat.clone();
        const img = this.carColormapImages.get(modelKey);
        if (!img) {
            clonedMat.color = new THREE.Color(hexColor);
            this.tintedMaterialCache.set(cacheKey, clonedMat);
            return clonedMat;
        }

        try {
            const canvas = document.createElement('canvas');
            canvas.width = img.width || 512;
            canvas.height = img.height || 512;
            const ctx = canvas.getContext('2d');
            if (!ctx) throw new Error('2D context unavailable');
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

            const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const data = imgData.data;
            const target = new THREE.Color(hexColor);
            const tr = target.r * 255;
            const tg = target.g * 255;
            const tb = target.b * 255;

            for (let i = 0; i < data.length; i += 4) {
                const r = data[i];
                const g = data[i + 1];
                const b = data[i + 2];
                if (isCarPaintPixel(modelKey, r, g, b)) {
                    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 140;
                    const factor = Math.max(0.68, Math.min(1.25, lum));
                    data[i]     = Math.min(255, Math.round(tr * factor));
                    data[i + 1] = Math.min(255, Math.round(tg * factor));
                    data[i + 2] = Math.min(255, Math.round(tb * factor));
                }
            }
            ctx.putImageData(imgData, 0, 0);

            const tex = new THREE.CanvasTexture(canvas);
            tex.flipY = false;
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.needsUpdate = true;

            clonedMat.map = tex;
            clonedMat.needsUpdate = true;
        } catch (err) {
            console.warn('AssetManager: texture tint fallback:', err?.message || err);
            clonedMat.color = new THREE.Color(hexColor);
        }
        this.tintedMaterialCache.set(cacheKey, clonedMat);
        return clonedMat;
    }
}
