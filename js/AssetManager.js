import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/GLTFLoader.js';

const MODEL_PATHS = {
    car: './assets/models/racing/vehicle-truck-red.glb',
    forest: './assets/models/racing/decoration-forest.glb',
    tents: './assets/models/racing/decoration-tents.glb',
    finish: './assets/models/racing/track-finish.glb',
    trees: './assets/models/city/grass-trees.glb',
    treesTall: './assets/models/city/grass-trees-tall.glb',
    garage: './assets/models/city/building-garage.glb',
    building: './assets/models/city/building-small-a.glb',
};

export class AssetManager {
    constructor() {
        this.loader = new GLTFLoader();
        this.cache = new Map();
        this.tintedMaterialCache = new Map();
        this.baseColormapImage = null;
    }

    async preloadAll(onProgress) {
        const entries = Object.entries(MODEL_PATHS);
        let completed = 0;

        const promises = entries.map(async ([key, url]) => {
            try {
                const gltf = await this._loadGLTF(url);
                this.cache.set(key, gltf.scene);

                if (key === 'car' && !this.baseColormapImage) {
                    gltf.scene.traverse((child) => {
                        if (child.isMesh && child.material && child.material.map && child.material.map.image) {
                            this.baseColormapImage = child.material.map.image;
                        }
                    });
                }
            } catch (err) {
                console.warn(`AssetManager: fallback enabled for "${key}" (${url}):`, err.message || err);
                this.cache.set(key, null);
            } finally {
                completed++;
                if (onProgress) {
                    onProgress(completed, entries.length, key);
                }
            }
        });

        await Promise.all(promises);
    }

    _loadGLTF(url) {
        return new Promise((resolve, reject) => {
            this.loader.load(url, resolve, undefined, reject);
        });
    }

    getModelClone(key) {
        const template = this.cache.get(key);
        if (!template) return null;
        return template.clone(true);
    }

    // Returns { group, wheels: { fl, fr, bl, br }, setColor(hex) } or null if template failed to load
    createCarModel(hexColor) {
        const template = this.cache.get('car');
        if (!template) return null;

        const root = new THREE.Group();
        const model = template.clone(true);
        model.scale.setScalar(1.45);
        root.add(model);

        let bodyMesh = null;
        const wheels = { fl: null, fr: null, bl: null, br: null };

        model.traverse((child) => {
            if (child.isMesh) {
                child.castShadow = true;
                child.receiveShadow = false;
                if (child.name === 'body') {
                    bodyMesh = child;
                }
            }
            if (child.name === 'wheel-front-left') wheels.fl = child;
            if (child.name === 'wheel-front-right') wheels.fr = child;
            if (child.name === 'wheel-back-left') wheels.bl = child;
            if (child.name === 'wheel-back-right') wheels.br = child;
        });

        const applyColor = (hex) => {
            if (!bodyMesh) return;
            const mat = this._getTintedBodyMaterial(hex, bodyMesh.material);
            if (mat) bodyMesh.material = mat;
        };

        applyColor(hexColor);

        return {
            group: root,
            wheels,
            setColor: applyColor,
        };
    }

    _getTintedBodyMaterial(hexColor, sourceMat) {
        const normHex = new THREE.Color(hexColor).getHexString();
        if (this.tintedMaterialCache.has(normHex)) {
            return this.tintedMaterialCache.get(normHex);
        }

        const clonedMat = sourceMat.clone();
        if (!this.baseColormapImage) {
            clonedMat.color = new THREE.Color(hexColor);
            this.tintedMaterialCache.set(normHex, clonedMat);
            return clonedMat;
        }

        // Recolor only the red vehicle paint swatch in Kenney's colormap texture,
        // leaving windows, headlights, tires, and trim untouched.
        const img = this.baseColormapImage;
        const canvas = document.createElement('canvas');
        canvas.width = img.width || 512;
        canvas.height = img.height || 512;
        const ctx = canvas.getContext('2d');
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
            // Kenney's vehicle-truck-red primary paint block is warm red (~207..235, 83..105, 70..90)
            if (r > 165 && g < 125 && b < 110 && (r - g) > 75 && (r - b) > 85) {
                const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 130;
                const factor = Math.max(0.65, Math.min(1.25, lum));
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
        this.tintedMaterialCache.set(normHex, clonedMat);
        return clonedMat;
    }
}
