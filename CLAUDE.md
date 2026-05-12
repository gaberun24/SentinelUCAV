# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

SENTINEL is a browser-based autonomous UAV swarm flight simulator. It simulates realistic flight physics, SAM/AAA threat engagement, electronic warfare, multi-UAV fleet management, and a GCS (Ground Control Station) interface. The project is heading toward a hard-sim training platform for autonomous swarm deep-penetration missions.

## Development Setup

```bash
npx serve . -l 3000 --no-clipboard
```

Open `http://localhost:3000/sentinel.html` in browser. No build step, no bundler — pure ES Modules loaded directly by the browser.

## Architecture

### Entry Points
- **`sentinel.html`** — Single HTML file containing all CSS and DOM structure. Imports `js/main.js` as module.
- **`sentinel-physics.html`** — Legacy monolithic version (deprecated, kept for reference).

### Module Structure

The app uses ES Modules with an importmap for Three.js (`three@0.164.1` from jsdelivr CDN). Leaflet.js is loaded via traditional script tag.

```
js/main.js                    ← Game loop (requestAnimationFrame), fleet orchestration, input handling
js/core/                      ← Shared state, data classes, utilities
js/physics/                   ← Flight model (ISA atmosphere, aero forces, equations of motion)
js/autopilot/                 ← Flight director, mission computer, navigation, swarm controller
js/sensors/                   ← Sensor suite (EO/IR, RWR, MLWS), threat engine, EW suite, LIDAR
js/ui/                        ← HUD, instruments, map (Leaflet), planning panel, 3D view (Three.js)
```

### Data Flow (per frame)

Each `requestAnimationFrame` tick processes **all fleet units** sequentially:

```
MissionComputer.getCommands() → autopilot commands
    ↓
LOSChecker.update() → terrain LOS for SAM engagement
LidarSensor.update() → terrain look-ahead profile
EWSuite.update() → ECM/countermeasure state
ThreatEngine.update() → SAM state machine, missile guidance, damage
    ↓
evasionCmd || missionCmd → final command (evasion overrides mission)
    ↓
FlightDirector.update() → PID controllers → bank/pitch/throttle commands
    ↓
physicsTick() → aerodynamics, equations of motion, position update
    ↓
SensorSuite.update() → EO/IR detection, RWR, MLWS, emitter triangulation
```

Only the **active unit** drives the HUD, instruments, and camera. All units render on the map.

### Key Design Patterns

**FleetManager** (`js/core/fleet.js`): Each UAV is a `unit` object bundling a `UAV` instance with its own `FlightDirector`, `MissionComputer`, `ThreatEngine`, `SensorSuite`, `EWSuite`, `LidarSensor`, `LOSChecker`, and a `sim` state bag. Max 6 units.

**sim state bag**: A plain object per unit holding mission phase, waypoints, sensor data, warnings, damage state, etc. Passed through every subsystem. Not a class — just a shared mutable object created by `FleetManager._createUnitSim()`.

**Mission phases**: `PLANNING → PREFLIGHT → TAKEOFF → CLIMB → ENROUTE → MISSION → RTB → APPROACH → LANDING`

**SAM engagement state machine** (`ThreatEngine`): `IDLE → SEARCH → TRACK → LAUNCH → GUIDING → COOLDOWN`. Each SAM site is an independent state machine. Engagement factors: RCS (aspect-dependent), range, altitude, LOS, ECM jamming, DRFM.

**EW Suite**: Auto-response mode with 5s startup / 5s cooldown timers. Chaff/flare dispensing with cooldowns. Jammer + DRFM affect SAM Pk and track quality.

### 3D View (`js/ui/view3d.js`)

Uses Three.js to render a chase-cam view with satellite tile imagery (ESRI) composited onto a terrain mesh via CanvasTexture. Tiles are loaded at zoom 14 in a 5x5 grid around the UAV, cached for reuse. Elevation data from the elevation cache displaces terrain vertices. Blue sky + fog for atmosphere.

Canvas z-index is 500 (above map at 1, below HUD panels at 1000+). `setActive()` must set `display: 'block'` (not `''`) because CSS default is `display: none`.

### Elevation System (`js/core/elevation.js`)

Fetches ground elevation from `api.open-meteo.com`. Results cached in `localStorage` (key: `sentinel_elev`, max 8000 entries). Rate-limited to 600ms between API calls. `batchElevation(lats, lngs)` takes two separate arrays.

### Map System (`js/ui/map-manager.js`)

Leaflet.js with three tile layers (topo/sat/dark) + 3D toggle. Layer switcher tracks `cLy` state variable and dispatches `view-mode` CustomEvent for 3D switching. Emitter circles update in real-time as RWR triangulation converges.

### Coordinate System

Geographic: WGS84 lat/lng. Local conversions use `ML = 111320` (meters per degree latitude) and `MLn = ML * cos(baseLat)` (meters per degree longitude at base latitude ~46.89°). Base airfield: LHZA (Zalaegerszeg, Hungary), runway 16/34.

### Constants & Configuration (`js/core/config.js`)

Aircraft performance (`AC`), base location (`BASE`), SAM site definitions (`SAM_SITES`) with real-world specs (SA-8, SA-11, ZU-23-2). RCS model: front 0.01 m², side 0.1 m², rear 0.05 m².

## Language

The primary developer communicates in Hungarian. Comments, commit messages, and plan documents may be in Hungarian. Code identifiers and documentation are in English.
