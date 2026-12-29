# Vice Titan

A 3D open-world superhero sandbox set across a coastal island city built with **React**, **TypeScript**, **Three.js**, and **Tailwind CSS**. Soar between Art Deco hotels and glass skyscrapers, unleash volumetric heat vision and freeze breath, hurl vehicles across the boulevard, topple entire city blocks, and battle escalating police, fighter jet, and gunship boss responses.

---

## Features

- **Open-World Coastal City** — Explore a 9-block island city with glass financial towers, pastel Art Deco hotels, marked avenues and crosswalks, palm-lined beaches, lifeguard towers, bus shelters, plazas, fountains, a wooden pier with an operating destructible Ferris wheel, offshore boats, sky rings, drifting clouds, and circling seagulls.
- **Superhero Abilities**
  - **Flight & Supersonic Boost** — Toggle flight anytime, dive, bank, and trigger sonic booms at high speed.
  - **Heat Vision** — Dual eye-beam lasers with triple-layer volumetric glow, dynamic impact lighting, scorch decals, and building/vehicle/aircraft destruction.
  - **Freeze Breath** — Icy cone blast that freezes vehicles and targets in place.
  - **Shockwave / Meteor Slam** — Radial blastwave that launches traffic and shatters surrounding tiers (even stronger when slamming down from altitude).
  - **Grab & Throw** — Pick up nearby vehicles and hurl them across the city.
  - **Whirlwind** — Spinning vortex power that sweeps targets away.
- **Destructible Environment** — Multi-tier buildings progressively scorch, shed PBR concrete/glass/rubble debris, and collapse, while the Ferris wheel and offshore boats can also be destroyed.
- **Living City & Escalating Challenges**
  - Moving traffic lanes, animated traffic signals, and reactive pedestrians.
  - 5-star Wanted system with police cars, helicopters, military fighter jets, and the Goliath command gunship boss.
  - Rotating challenges (Ring Runner, Car Toss, Freeze Frame, Demolition Dash, Chopper Sweep), Overcharge Energy Orbs, Rescue Beacons, combo multipliers, and persistent high score (`localStorage`).
- **AAA Rendering & Visuals**
  - Procedural PBR textures (diffuse, normal, roughness, metalness, and emissive maps) with anisotropic filtering across roads, sidewalks, sand, pier planks, buildings, rubble, and the hero's micro-hex suit.
  - Custom Rayleigh/Mie atmospheric sky dome with drifting clouds, twinkling Milky Way night sky, and solar halo.
  - Dynamic ocean shader with multi-octave ripples, Fresnel reflections, shallow absorption, caustics, lacy foam, and impact ripples.
  - Linear-HDR post-processing (`EffectComposer`, half-res `UnrealBloomPass`, cinematic color grading, split-tone highlights/shadows, subtle chromatic aberration, boost streak, and `OutputPass`).
  - Dynamic time-of-day PMREM reflections across **Sunset**, **Night**, and **Day**.
- **Responsive Design & Audio** — Adapts from phones and tablets (with built-in touch controls) to laptops and ultrawide displays. Procedural Web Audio provides flight wind, sonic booms, heat vision, freeze breath, explosions, splashes, and sirens.
- **Performance Scaling** — Pre-allocated VFX object pools, cached raycast targets, tab-visibility pause, quiet adaptive DPR scaling on hardware GPUs, and a direct-render fallback for software WebGL.

---

## Controls

| Action | Keyboard / Mouse |
| :--- | :--- |
| Move / Fly | `W` `A` `S` `D` or Arrow Keys |
| Look Around | Mouse (click canvas to lock pointer, or drag) |
| Toggle Flight | `F` or double-tap `Space` |
| Jump / Ascend | `Space` |
| Descend | `C` or `Left Ctrl` |
| Supersonic Boost | Hold `Shift` |
| Heat Vision (or throw held car) | Hold `Left Click` |
| Freeze Breath | Hold `G` |
| Shockwave / Meteor Slam | `E` |
| Grab / Throw Vehicle | `Q` |
| Whirlwind | `R` |
| Cycle Time of Day | `T` |

On touch devices, on-screen **Touch Controls** provide virtual movement and action buttons automatically.

---

## Settings

Click the settings button in the HUD to configure:

- **Sound** — Mute toggle, Master Volume, Sound Effects, and Wind & Sirens sliders.
- **Graphics** — Quality presets (`Low`, `Medium`, `High`, `Ultra`, `Cinematic`), Time of Day (`Sunset`, `Night`, `Day`), Dynamic Shadows, Bloom & Color Grading, Clouds & Seagulls, Field of View (`50°–85°`), and Brightness (`75%–140%`).
- **Game** — Mouse Sensitivity, Invert Y-Axis, Camera Shake, Show Mini-Radar, Auto-Turn in Flight, and Invincible Mode.

---

## Tech Stack

- **UI & Shell:** React 19, TypeScript, Tailwind CSS v4, Lucide Icons
- **3D Engine:** Three.js (`WebGLRenderer`, `EffectComposer`, custom GLSL sky/ocean/grading shaders, PBR materials)
- **Audio:** Procedural Web Audio API synthesizer
- **Tooling:** Vite 8, `tsc`

---

## Getting Started

### Prerequisites

- **Node.js** 18+ (or **Bun**)

### Install & Run Locally

```bash
npm install
npm run dev
```

The dev server starts on `http://localhost:3000`.

### Available Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start the Vite development server on port `3000` |
| `npm run build` | Build the production bundle into `dist/` |
| `npm run preview` | Preview the production build locally |
| `npm run lint` | Run TypeScript type checking (`tsc --noEmit`) |
| `npm run clean` | Remove build output (`dist`) |

---

## Project Structure

```text
├── index.html
├── metadata.json
├── package.json
├── public/
│   └── favicon.ico
└── src/
    ├── App.tsx                 # App shell, HUD integration, settings state
    ├── index.css               # Tailwind CSS v4 styling and responsive utilities
    ├── main.tsx                # React entry point
    ├── components/
    │   ├── GameHud.tsx         # Title screen, stats, radar, boss/challenge HUD
    │   ├── SettingsModal.tsx   # Sound, Graphics, and Game settings modal
    │   └── TouchControls.tsx   # Mobile/tablet virtual controls
    └── game/
        ├── audio.ts            # Procedural Web Audio sound effects & ambience
        ├── city.ts             # Sky dome, island terrain, roads, buildings, props
        ├── engine.ts           # Main Three.js loop, physics, combat, VFX, post-FX
        ├── entities.ts         # Hero, vehicles, pedestrians, choppers, jets, boss
        ├── ocean.ts            # Custom GLSL ocean waves, foam, and ripples
        ├── textures.ts         # Procedural PBR texture generator
        └── types.ts            # World config, settings, HUD snapshot types
```

---

## Notes

- **Hardware Acceleration:** `High`, `Ultra`, and `Cinematic` presets enable HDR bloom, color grading, and higher shadow/ocean detail. For older laptops or phones, switch to `Medium` or `Low`. Software WebGL environments automatically disable shadows and post-processing for stability.
- **Audio:** Browser autoplay policies keep audio suspended until the first click, tap, or keypress.
- **Environment Variables:** This game runs completely client-side and requires no API keys to play.
