import { AC, BASE } from './core/config.js';
import { FleetManager } from './core/fleet.js';
import { fetchElevation, getGndElev } from './core/elevation.js';
import { physicsTick } from './physics/dynamics.js';
import { FMODE } from './autopilot/flight-director.js';
import { SwarmController, SWARM_MODE, FORMATION } from './autopilot/swarm.js';
import { generateTargets } from './sensors/detection.js';
import { SensorSuite } from './sensors/sensors.js';
import { initMap, initTargetMarkers, updateMapVis, updateEmitterVis, updateFleetVis, setView } from './ui/map-manager.js';
import { initPlanning } from './ui/planning.js';
import { updateHUD, updateFleetBar } from './ui/hud.js';
import { drawCompass, drawADI, drawWind, drawElevation } from './ui/instruments.js';
import { initSensorPage, updateSensorPage } from './ui/sensor-page.js';
import { init3D, update3D, setActive as set3DActive, isActive as is3DActive } from './ui/view3d.js';

// Fleet & Swarm
const fleet = new FleetManager();
const swarm = new SwarmController();
const primary = fleet.addUnit();

// Shared state for planning phase (active unit's sim)
let activeSim = primary.sim;
let activeAircraft = primary.uav.state;

// Global targets
const targets = generateTargets();
fleet.units.forEach(u => { u.sim.targets = targets; });

// Init map
const { map, rE1 } = initMap();
initTargetMarkers(targets);
initPlanning(activeSim);
initSensorPage();
init3D();

window.addEventListener('view-mode', e => {
  set3DActive(e.detail === '3d');
});

// Global paused state
let globalPaused = false;

// Input — keys go to active unit's sim
window.addEventListener('keydown', e => {
  const sim = fleet.getActive()?.sim;
  if (!sim) return;
  sim.keys[e.key.toLowerCase()] = true;

  if (e.key.toLowerCase() === 'm' && (sim.phase === 'MISSION' || sim.phase === 'ENROUTE' || sim.phase === 'CLIMB'))
    sim.manual = !sim.manual;
  if (e.key.toLowerCase() === 'n' && sim.phase !== 'PLANNING') window.toggleSensorPage();
  if (e.key.toLowerCase() === 'c' && sim.phase !== 'PLANNING') fleet.getActive()?.ew.dispenseChaff(sim);
  if (e.key.toLowerCase() === 'f' && sim.phase !== 'PLANNING') fleet.getActive()?.ew.dispenseFlare(sim);
  if (e.key === ' ') { globalPaused = !globalPaused; e.preventDefault(); }
  if (e.key === 'Tab') {
    e.preventDefault();
    if (sim.detTargets.length > 0) {
      const ci = sim.detTargets.findIndex(t => t.id === sim.trackedTgt);
      sim.trackedTgt = sim.detTargets[(ci + 1) % sim.detTargets.length].id;
    }
  }

  // Fleet switching: F1-F6
  if (e.key >= 'F1' && e.key <= 'F6') {
    e.preventDefault();
    const idx = parseInt(e.key.slice(1)) - 1;
    if (idx < fleet.count()) {
      fleet.setActive(idx);
      syncActiveUnit();
    }
  }

  // Map layer switching: use backtick-1,2,3 only during mission
  if (sim.phase !== 'PLANNING') {
    if (e.key === '`') document.querySelector('[data-ly="topo"]')?.click();
    if (e.key === '~') document.querySelector('[data-ly="sat"]')?.click();
  }
});
window.addEventListener('keyup', e => {
  const sim = fleet.getActive()?.sim;
  if (sim) sim.keys[e.key.toLowerCase()] = false;
});

window.addEventListener('fleet-select', e => {
  fleet.setActive(e.detail);
  syncActiveUnit();
});

function syncActiveUnit() {
  const unit = fleet.getActive();
  if (!unit) return;
  activeSim = unit.sim;
  activeAircraft = unit.uav.state;
  if (activeSim.phase !== 'PLANNING') {
    setView(activeAircraft.lat, activeAircraft.lng, 15);
  }
}

// Add UAV from planning panel
window.addUAV = function () {
  if (fleet.count() >= 6) return;
  const unit = fleet.addUnit();
  unit.sim.targets = targets;
  const fpEl = document.getElementById('fleetPlan');
  if (fpEl) fpEl.textContent = `${fleet.count()} UAVs ready`;
};

// Swarm controls
window.setSwarmMode = function (mode) {
  swarm.setMode(mode);
};
window.setFormation = function (formation) {
  swarm.setFormation(formation);
};

// Remove UAV
window.removeUAV = function (idx) {
  if (fleet.count() <= 1) return;
  fleet.removeUnit(idx);
  syncActiveUnit();
  updateFleetBar(fleet);
};

// Launch
window.launch = function () {
  const missionType = document.getElementById('mType').value;
  const cruiseAlt = parseInt(document.getElementById('pAlt').value) || 200;
  const bingoFuel = parseInt(document.getElementById('pBingo').value) || 25;
  const windDir = parseInt(document.getElementById('pWindDir').value) || 270;
  const windSpd = parseInt(document.getElementById('pWindSpd').value) || 5;

  for (const unit of fleet.units) {
    const sim = unit.sim;
    sim.missionType = missionType;
    sim.cruiseAlt = cruiseAlt;
    sim.bingoFuel = bingoFuel;
    sim.wind.dir = windDir;
    sim.wind.spd = windSpd;

    // All units share the primary's waypoints
    sim.waypoints = [...activeSim.waypoints];

    unit.uav.resetToRunway(rE1);

    sim.phase = 'PREFLIGHT';
    sim.missionTime = 0;
    sim.wpIdx = 0;
    sim.rtb = false;
    sim.manual = (missionType === 'FREE');
    sim.trail = [];
    sim.elevHist = [];
    sim.loiterT = 0;

    unit.fd.reset();
    unit.mc.loadPlan(sim);
    unit.te.reset();
    unit.sensors.reset();
    unit.ew.reset();
    unit.lidar.reset();
    unit.los.reset();
  }

  syncActiveUnit();

  document.getElementById('plan').classList.add('hid');
  ['topbar', 'phbar', 'leftPanel', 'rightPanel', 'elBox', 'bottombar']
    .forEach(id => document.getElementById(id).style.display = '');
  document.getElementById('fleetBar').style.display = '';
  document.getElementById('sensorBtn').style.display = '';
  setView(activeAircraft.lat, activeAircraft.lng, 15);
  updateFleetBar(fleet);

  // Staggered launch: each UAV launches 2s after the previous
  fleet.units.forEach((unit, i) => {
    setTimeout(() => {
      unit.sim.phase = 'TAKEOFF';
      unit.uav.state.throttle = 1;
    }, 2000 + i * 2000);
  });
};

// Main loop
let lt = performance.now();
let fc = 0;

function tick(now) {
  requestAnimationFrame(tick);
  try {
    const dt = Math.min((now - lt) / 1000, .04);
    lt = now;
    if (globalPaused || dt <= 0) return;

    fc++;

    // Tick all fleet units
    for (const unit of fleet.units) {
      const sim = unit.sim;
      const state = unit.uav.state;

      if (sim.phase === 'PLANNING') continue;

      sim.warnings = [];
      sim.missionTime += dt;
      sim.gndElev = getGndElev();

      // Mission Computer
      const missionCmd = unit.mc.getCommands(state, sim, dt);
      sim.wpIdx = unit.mc.wpIdx;
      sim.rtb = unit.mc.rtb;
      sim.missionProgress = unit.mc.progress();
      sim.missionLog = unit.mc.missionLog;

      // LOS check (async terrain sampling, ~3s interval)
      unit.los.update(state, dt);

      // LIDAR terrain scan (look-ahead for terrain following)
      unit.lidar.update(state, dt);
      sim.lidarData = { profile: unit.lidar.getProfile(), maxAhead: unit.lidar.getMaxAhead() };

      // EW Suite (uses previous frame's sensorData for threat assessment)
      unit.ew.update(state, sim, dt);
      sim.ewStatus = unit.ew.getStatus();
      const ewEffects = unit.ew.getEWEffects(sim);

      // Threat Engine (receives EW + LOS — SAM can't track through terrain)
      unit.te.update(state, sim, dt, ewEffects, unit.los);
      sim.samStatus = unit.te.getSAMStatus();
      sim.activeThreat = unit.te.activeThreat;
      sim.damage = unit.te.getDamage();
      sim.damageLog = unit.te.damageLog;

      const evasionCmd = unit.te.getEvasionCommand();
      const finalCmd = evasionCmd || missionCmd;
      sim.evading = !!evasionCmd;

      // Flight Director
      unit.fd.update(state, sim, finalCmd, dt);
      sim.flightMode = unit.fd.mode;
      sim.stallProtection = unit.fd.stallProtActive;

      // Physics
      const dmgFactors = unit.te.getDegradeFactors();
      physicsTick(state, sim, dt, dmgFactors);

      // Sensors (replaces old updateTargets)
      unit.sensors.update(state, sim, dt, unit.los);
      sim.sensorData = {
        eoir: unit.sensors.eoirContacts,
        rwr: unit.sensors.rwrContacts,
        mlws: unit.sensors.mlwsContacts,
        fused: unit.sensors.fusedContacts,
        eoirRange: unit.sensors.getEOIRRange(),
        footprint: unit.sensors.getFootprint(),
        emitterTracks: unit.sensors.getEmitterTracks(),
      };

      // MLWS warnings
      for (const m of unit.sensors.mlwsContacts) {
        sim.warnings.push(`🚀 MISSILE ${m.bearing.toFixed(0)}° ${(m.dist/1000).toFixed(1)}km`);
      }

      // RWR warnings for TRACK/LAUNCH
      for (const r of unit.sensors.rwrContacts) {
        if (r.samState === 'TRACK') sim.warnings.push(`⚠ RADAR LOCK: ${r.name}`);
        else if (r.samState === 'LAUNCH' || r.samState === 'GUIDING') sim.warnings.push(`🚀 LAUNCH: ${r.name}`);
      }

      // Bingo fuel
      const fuelPct = (state.fuelKg / AC.fuelMass) * 100;
      if (fuelPct <= sim.bingoFuel && fuelPct > 0) sim.warnings.push('⛽ BINGO FUEL');

      // Target movement (targets still drift)
      for (const t of sim.targets) {
        t.lat += t.vlat * dt;
        t.lng += t.vlng * dt;
      }

      // Trail
      if (fc % 6 === 0 && !state.onGround) {
        sim.trail.push([state.lat, state.lng]);
        if (sim.trail.length > 600) sim.trail.shift();
      }

      // Elevation history (active unit only for display)
      if (fc % 20 === 0) {
        sim.elevHist.push({ g: sim.gndElev, d: state.altASL });
        if (sim.elevHist.length > 60) sim.elevHist.shift();
      }
    }

    // Elevation fetch for active unit
    if (fc % 50 === 0) fetchElevation(activeAircraft.lat, activeAircraft.lng);

    // Visual update — active unit drives HUD/instruments, all units on map
    if (is3DActive()) {
      update3D(activeAircraft, activeSim, dt);
    }
    updateMapVis(activeAircraft, activeSim);
    updateEmitterVis(
      activeSim.sensorData?.emitterTracks || [],
      activeSim.sensorData?.rwr || [],
      activeAircraft,
      activeSim.samStatus
    );
    updateFleetVis(fleet);
    updateHUD(activeAircraft, activeSim);
    updateFleetBar(fleet);
    drawCompass(activeAircraft.heading);
    drawADI(activeAircraft.bank, activeAircraft.pitch);
    drawWind(activeSim.wind);
    drawElevation(activeSim.elevHist);
    updateSensorPage(activeSim);
  } catch (err) {
    console.error('TICK ERROR:', err.message, err.stack);
  }
}

requestAnimationFrame(tick);
