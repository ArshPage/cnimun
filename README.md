# 🏎️ CNIMUN Racing

A 100% static, browser-based **AirConsole-style party car racing game** built with Three.js (`r160`) and PeerJS WebRTC. Open the game on a PC or TV screen, pick **2, 3, or 4 player mode**, scan **one QR code** with everyone's smartphones, and race in split-screen using your phones as wireless touch controllers!

Live target domain: **`cnimun.com`**

---

## ✨ Features

- **AirConsole-Style Smartphone Controllers**: One QR code + 4-character Room Code lets 2–4 players join with their own phones, enter their nicknames, and pick their car color (duplicate names and colors are automatically handled).
- **2, 3, and 4 Player Split-Screen**: Dynamic viewport layouts (left/right for 2P, top-2 + wide-bottom for 3P, 4-quadrant grid for 4P) with live track minimap, position rankings, speedometers, lap counters, and wrong-way warnings.
- **Local 3D Models & Assets**: Uses CC0 `.glb` vehicles and scenery preloaded from `assets/models/` with a loading progress bar and procedural Three.js fallback meshes.
- **Self-Contained Libraries**: Three.js (`r160` + `GLTFLoader`), `PeerJS`, and `qrcodejs` are all vendored locally in `vendor/` — **no runtime CDN scripts**.
- **Mobile Controller Polish**: Multi-touch steering + pedals at the same time, Wake Lock API (keeps phone screen awake), landscape orientation prompt, haptic vibration, live telemetry (`POS` & `LAP`) on the phone, and automatic slot reconnection if a phone drops mid-race.
- **Procedural Web Audio**: Speed-scaled engine hum, countdown beeps, lap chimes, collision bumps, and finish fanfare with a mute toggle (`🔊`/`🔇`), quality toggle (`⚡ High`/`Low`), and fullscreen button (`⛶`).
- **Keyboard Fallback**: Player 1 (`W A S D`) and Player 2 (`Arrow Keys`) work directly on the host for solo testing or practice.

---

## 🎮 How to Play

### 1. Host (PC / Laptop / Smart TV)
1. Open the website (`https://cnimun.com` or local dev server).
2. Choose **2 PLAYERS**, **3 PLAYERS**, or **4 PLAYERS**, and select the number of **Laps** (`1`, `3`, `5`, or `10`).
3. Keep the lobby visible so players can scan the QR code or read the 4-character **Room Code**.
4. Once all players have joined, click **🏁 START RACE!** (or use **⌨️ Start Anyway (Keyboard / Practice)** to start immediately).

### 2. Players (Smartphones)
1. Scan the **QR code** on the TV/PC screen with your phone camera (or open `cnimun.com/controller.html` and enter the Room Code).
2. Enter your **Nickname** and choose your **Car Color**.
3. Tap **🚀 JOIN RACE**.
4. Rotate your phone sideways (landscape):
   - **Left thumb**: **◀** / **▶** steering buttons
   - **Right thumb**: **GAS** (accelerate) and **BRAKE** (brake / reverse)

### Keyboard Controls (Testing / Fallback)
| Action | Player 1 | Player 2 |
|---|---|---|
| Accelerate | `W` | `↑` |
| Brake / Reverse | `S` | `↓` |
| Steer Left | `A` | `←` |
| Steer Right | `D` | `→` |

---

## 🌐 Requirements & External Dependencies

- **Same Wi-Fi NOT required**: Players can be on mobile data (4G/5G) while the host is on home Wi-Fi, because connections establish over WebRTC ICE/STUN (`stun.l.google.com:19302`).
- **HTTPS required in production**: Modern mobile browsers require HTTPS for the Screen Wake Lock API, fullscreen/orientation lock, and reliable WebRTC across networks (GitHub Pages provides HTTPS automatically).
- **One External Service**: While all JS libraries and 3D assets are hosted locally in this repository, WebRTC handshakes use the free **PeerJS Cloud Signaling Server** (`0.peerjs.com`) only to establish the initial peer connection — all controller inputs and race telemetry flow directly **peer-to-peer (P2P)** afterward with zero backend server of your own.

---

## 🛠️ Local Development

ES modules (`type="module"`) and `.glb` loading require serving over HTTP rather than `file://`.

Using Node.js:
```bash
npx serve -l 3000
```
Or using Python:
```bash
python -m http.server 3000
```
Then open `http://localhost:3000` on your computer. To test mobile controllers locally on the same machine, open additional tabs at `http://localhost:3000/controller.html`.

---

## 🗂️ Project Structure

```
cars cnimun/
├── index.html          # Host TV/PC game screen & AirConsole lobby
├── styles.css          # Host lobby, split-screen HUD, minimap & results styles
├── controller.html     # Smartphone gamepad page
├── controller.css      # Mobile landscape pad, rotate prompt & join UI styles
├── CNAME               # Custom domain for GitHub Pages (cnimun.com)
├── .nojekyll            # Disables Jekyll processing on GitHub Pages
├── .gitignore
├── LICENSE             # MIT License (project code)
├── README.md
├── js/
│   ├── main.js         # Host engine, PeerJS host, split-screen renderer, HUD & loop
│   ├── controller.js   # Phone controller logic, multi-touch, Wake Lock & reconnects
│   ├── Car.js          # Vehicle physics, wheel animation, checkpoints & wrong-way
│   ├── Track.js        # Spline circuit, barriers, start arch, GLTF & fallback scenery
│   ├── AssetManager.js # GLTFLoader preloader, cache & dynamic car body recoloring
│   └── Audio.js        # Web Audio API sound synthesizer
├── vendor/             # Local vendored JS libraries (Three.js r160, PeerJS, qrcodejs)
└── assets/
    ├── CREDITS.md      # Full attribution & CC0 licenses for all 3D models
    └── models/         # Local CC0 .glb models & colormap textures
```

---

## 🎨 Credits

- **3D Models & Textures**: Kenney (CC0 1.0 Universal) — see [`assets/CREDITS.md`](./assets/CREDITS.md) for the complete list of models, authors, source URLs, and licenses.
- **Libraries**: Three.js (`r160`, MIT), PeerJS (`1.5.4`, MIT), qrcodejs (MIT).

---

## 🚀 Deploying to GitHub Pages & `cnimun.com`

1. Push this folder to a GitHub repository (`main` branch).
2. In your GitHub repository go to **Settings → Pages**:
   - **Source**: Deploy from a branch → `main` / `/ (root)`.
   - **Custom domain**: `cnimun.com` (pre-configured via `CNAME`).
   - Enable **Enforce HTTPS**.
3. Configure your DNS records at your domain registrar to point `cnimun.com` to GitHub Pages (see `A` records `185.199.108.153`–`185.199.111.153` and `CNAME` `www` → `<username>.github.io`).
