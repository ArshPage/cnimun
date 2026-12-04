# 🏎️ CNIMUN Racing

A 100% static, browser-based **AirConsole-style party car racing game** built with Three.js (`r160`) and PeerJS WebRTC. Open `cnimun.com` on a TV or PC, choose **2, 3, or 4 player mode**, scan **one QR code** with everyone's phones, and race in split-screen!

---

## ✨ Features

- **AirConsole Party Lobby & P1 Party Leader**: One QR code + 4-character Room Code lets up to 4 phones join, enter nicknames, choose their race car (`Formula GP`, `Hyper GT`, `Sports Coupe`, `Rally Hatch`) and custom car color (duplicate names and colors are automatically handled). Player 1's phone acts as Party Leader (`START RACE`, `PAUSE`, `RACE AGAIN`, `BACK TO LOBBY`) so the TV doesn't even need a mouse!
- **Arcade Velocity Driving Model**: Velocity vector decomposition (forward/lateral grip), smooth speed-sensitive steering with yaw grip budget, **hold BRAKE while steering at speed to Drift** and charge a **Mini-Turbo / Super-Turbo**, normal-based wall sliding (never deadlocks), 3-circle oriented car-to-car impulses, mild **Catch-up** toggle, **Auto-Respawn** (or hold Respawn on phone), and gate-crossing lap verification.
- **2 Selectable Circuits (~38–42s/lap)**:
  - **Emerald Valley GP** (Classic sunlit circuit with main straight, sweeper, chicane, hairpin, S-bend, kerbs, boost pads, item boxes, and instanced forests)
  - **Sunset Canyon Speedway** (Golden-hour technical loop with canyon hairpin & high-speed S-bend)
- **Phone Controller Polish**: Reliable ordered input channel + always-on 20 Hz heartbeat + host-side 500 ms stuck-input watchdog, RTT ping indicator, automatic mid-race reconnects, seamless left-half steering zone + right gas/brake/drift, optional **Tilt-to-Steer** (gyro with iOS permission prompt), **Auto-Gas**, left-handed layout swap, sensitivity slider, Screen Wake Lock, landscape prompt, and PWA manifest (`Add to Home Screen`).
- **AI Bots, Track Records & Item Boxes**: Fill empty slots with Easy/Normal/Hard AI drivers, save per-track best lap records in `localStorage`, and hit item boxes (`Rocket`, `Shield`, `Oil Slick`) + track boost pads.
- **Performance & Audio**: Single-pass or baked shadow tiers (`Low` / `Medium` / `High`), cheap blob shadows under cars, InstancedMesh scenery, pooled drift smoke/boost particles, F3 Debug overlay + FPS counter, per-car procedural WebAudio engines, tire screech, boost whoosh, SFX, and synth background music.
- **Self-Contained & Cache-Friendly**: Three.js (`r160`), `GLTFLoader`, `PeerJS`, `qrcodejs`, all CC0 `.glb` models, favicons, and Open Graph preview are stored locally, backed by a versioned Service Worker (`sw.js`).

---

## 🎮 How to Play

### Host (PC / Laptop / Smart TV)
1. Open **`https://cnimun.com`** (or your local HTTP server via your PC's Wi-Fi IP).
2. Select **2P / 3P / 4P**, pick a **Track**, **Laps** (`1`, `3`, `5`, `10`), **AI Bots** (`Off` / `Easy` / `Normal` / `Hard`), and **Catch-up** (`On`/`Off`).
3. Let players scan the QR code (or share the link with **📋 Copy Invite Link**).
4. Start from the TV screen or **P1's phone** (`🏁 START RACE`).

### Players (Smartphones)
1. Scan the QR code on the TV screen (or visit `cnimun.com/controller.html` and type the 4-character Room Code).
2. Pick your **Nickname**, **Race Car**, and **Color**, then tap **🚀 JOIN RACE**.
3. Rotate sideways (landscape):
   - **Left half of screen**: Steering zone (**◀** / **▶** — slide seamlessly without lifting your thumb!).
   - **Right half of screen**: **GAS** and **BRAKE / DRIFT** (hold while steering at speed to drift & charge turbo boost!).
   - Tap **⚙️** on the controller anytime for **Tilt-to-Steer**, **Auto-Gas**, **Left-Handed Mode**, sensitivity, and haptics.

### Host Keyboard & Gamepad Controls (Fallback / Practice)
| Action | Player 1 | Player 2 | Gamepad (P1–P4) |
|---|---|---|---|
| Accelerate | `W` | `↑` | `RT` / `A` |
| Brake / Drift / Reverse | `S` / `Left Shift` | `↓` / `Space` | `LT` / `RB` / `X` / `B` |
| Steer Left / Right | `A` / `D` | `←` / `→` | Left Stick / D-Pad |
| Respawn | `R` | `/` | `Y` |
| Pause / Debug | `Esc` / `F3` | — | — |

---

## 🌐 Networking & TURN Server Setup (`js/config.js`)

- **Local Wi-Fi**: Phones and TV on the same Wi-Fi connect directly over WebRTC P2P using Google's public STUN servers. *(When testing locally, open your PC's LAN IP like `http://192.168.1.13:3000`, NOT `localhost`, so phones can reach your PC!)*
- **Mobile Data (4G/5G) & Remote Friends — TURN Setup**:
  - **Honest note:** STUN alone works across most home routers, **but many cellular 4G/5G carrier NATs (symmetric NAT) block direct P2P unless a TURN relay is configured**.
  - Because this site is 100% static, initial pairing uses the free **PeerJS Cloud Signaling Server** (`0.peerjs.com`), and for guaranteed mobile-data play you can drop free **Metered.ca Open Relay** (or self-hosted `coturn`) TURN credentials into [`js/config.js`](./js/config.js):
    1. Create a free account at [metered.ca/tools/openrelay](https://www.metered.ca/tools/openrelay/) to get your TURN `urls`, `username`, and `credential`.
    2. Open [`js/config.js`](./js/config.js) and uncomment + paste your credentials inside `ICE_CONFIG.iceServers`.
    3. Commit & push to GitHub Pages.
- **HTTPS Required**: GitHub Pages enforces HTTPS, which phones require for Screen Wake Lock, orientation sensors (`Tilt-to-Steer`), and WebRTC across networks.

---

## 🛠️ Local Development & Tuning

Serve over HTTP (ES modules & `.glb` files don't run over `file://`):
```bash
npx serve -l 3000
# or: python -m http.server 3000
```
To test with a real phone on the same Wi-Fi, open `http://<YOUR-PC-LAN-IP>:3000` on your PC so the QR code points to your PC's Wi-Fi IP.

### Physics Tuning ([`js/config.js`](./js/config.js))
- `CAR_TYPES`: per-car `topSpeed`, `accel`, `grip` (lateral damping), `steerSpeed`, `driftGrip`, `mass`.
- `TUNING`: `FIXED_DT` (`1/120`), `BRAKE_DECEL`, `STEER_RAMP_UP` / `STEER_RETURN`, `MAX_LATERAL_ACCEL`, `DRIFT_YAW_MULT`, `DRIFT_CHARGE_SMALL` / `BIG`, `WALL_RESTITUTION`, `WALL_TANGENT_LOSS`, `CATCHUP_MAX_BONUS` (`7.5%`).

---

## 🗂️ Project Structure

```
cars cnimun/
├── index.html                  # Host landing/lobby, split-screen game & modals
├── styles.css                  # Host UI, responsive viewport-anchored HUD & podium
├── controller.html             # Smartphone gamepad & P1 party leader UI
├── controller.css              # Mobile touch zone, settings sheet & rotate overlay
├── controller.manifest.json    # PWA manifest (landscape fullscreen)
├── sw.js                       # Versioned service worker (cache-first models/vendor)
├── 404.html                    # Custom static 404 fallback
├── CNAME / .nojekyll / LICENSE
├── assets/
│   ├── CREDITS.md              # CC0 model attribution & sources
│   ├── og-preview.png          # Open Graph preview card
│   ├── icons/                  # SVG favicon + 192/512 PNG PWA icons
│   └── models/                 # Local CC0 .glb cars, racing props, trees & buildings
├── vendor/                     # Local Three.js r160, GLTFLoader, PeerJS & qrcodejs
└── js/
    ├── config.js               # ICE/TURN, car stats, tuning, quality tiers
    ├── tracks.js               # Structured circuits ("Emerald Valley GP", "Sunset Canyon")
    ├── AssetManager.js         # GLB preloader, cache & per-car body recoloring
    ├── Track.js                # CCW upward-normal road, kerbs, 3D walls, boost/items & instanced scenery
    ├── Car.js                  # Arcade velocity physics, drift/boost, 3-circle collisions & bots
    ├── Audio.js                # Per-car engines, tire screech, boost, bumps & synth BGM
    ├── network.js              # PeerJS host, persisted room code, validation & 500ms watchdog
    ├── input.js                # Keyboard + HTML5 Gamepad API input merger
    ├── renderer.js             # Single-pass shadows, showcase cam, chase cams & particles
    ├── hud.js                  # Lobby, records, anchored HUDs, minimap, results & F3 debug
    ├── main.js                 # Fixed 1/120s loop, Wake Lock & Service Worker registration
    └── controller.js           # Reliable 20Hz heartbeat, auto-reconnect, gyro tilt & touch zones
```

---

## 🎨 Credits

- **3D Models & Textures**: Kenney (`Car Kit`, `Starter Kit Racing`, `Starter Kit City Builder` — CC0 1.0 Universal). See [`assets/CREDITS.md`](./assets/CREDITS.md).
- **Libraries**: Three.js (`r160`, MIT), PeerJS (`1.5.4`, MIT), qrcodejs (MIT).

---

## 🚀 Deploying to GitHub Pages & `cnimun.com`

1. Push this directory to your GitHub repository (`main` branch).
2. In GitHub **Settings → Pages**:
   - **Source**: Deploy from a branch → `main` / `/ (root)`.
   - **Custom domain**: `cnimun.com` (included via `CNAME`), then check **Enforce HTTPS**.
3. Configure DNS at your domain registrar:
   - 4 **`A`** records for `@` → `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`
   - 1 **`CNAME`** record for `www` → `ArshPage.github.io`
