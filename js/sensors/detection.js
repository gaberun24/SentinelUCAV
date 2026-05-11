import { TAU, ML, MLn, SAM_SITES, THREAT_COLORS } from '../core/config.js';
import { distM, bearTo } from '../core/utils.js';

export function generateTargets() {
  const types = ['VEHICLE', 'INFANTRY', 'STRUCTURE', 'EMITTER', 'UNKNOWN'];
  const threats = ['LOW', 'MEDIUM', 'HIGH'];
  const targets = [];
  const BASE_LAT = 46.8923, BASE_LNG = 16.8245;

  for (let i = 0; i < 12; i++) {
    const a = Math.random() * TAU, d = 2500 + Math.random() * 10000;
    targets.push({
      id: `TGT-${String(i + 1).padStart(3, '0')}`,
      type: types[Math.floor(Math.random() * types.length)],
      threat: threats[Math.floor(Math.random() * threats.length)],
      lat: BASE_LAT + (Math.cos(a) * d) / ML,
      lng: BASE_LNG + (Math.sin(a) * d) / MLn,
      vlat: (Math.random() - .5) * 5 / ML,
      vlng: (Math.random() - .5) * 5 / MLn,
      detected: false,
      lastSeen: 0,
    });
  }
  return targets;
}

export function updateTargets(state, sim, dt) {
  sim.warnings = [];
  sim.detTargets = [];
  const sR = 2500;

  for (let i = 0; i < sim.targets.length; i++) {
    const t = sim.targets[i];
    t.lat += t.vlat * dt;
    t.lng += t.vlng * dt;
    const dist = distM(state.lat, state.lng, t.lat, t.lng);
    const ang = bearTo(state.lat, state.lng, t.lat, t.lng);
    let ad = ang - state.heading;
    while (ad > 180) ad -= 360;
    while (ad < -180) ad += 360;

    if (dist < sR && Math.abs(ad) < 25) {
      t.detected = true;
      t.lastSeen = sim.missionTime;
      sim.detTargets.push(t);
      if (t.threat === 'HIGH') sim.warnings.push(`⚠ HIGH THREAT: ${t.id}`);
    } else if (sim.missionTime - t.lastSeen > 5) {
      t.detected = false;
    }

    // SIGINT emitter detection
    if (sim.missionType === 'SIGINT' && sim.phase === 'MISSION' && t.type === 'EMITTER') {
      if (dist < 4000) {
        t.detected = true;
        t.lastSeen = sim.missionTime;
        if (!sim.detTargets.includes(t)) sim.detTargets.push(t);
      }
    }
  }

  // SAM proximity
  SAM_SITES.forEach(s => {
    const d = distM(state.lat, state.lng, s.lat, s.lng);
    if (d < s.r) sim.warnings.push(`⚠ IN SAM: ${s.name}`);
    else if (d < s.r * 1.3) sim.warnings.push(`SAM PROX: ${s.name}`);
  });

  // Bingo fuel warning (RTB trigger is in mission-computer.js)
  const fuelPct = (state.fuelKg / 22) * 100;
  if (fuelPct <= sim.bingoFuel && fuelPct > 0) sim.warnings.push('⛽ BINGO FUEL');
}
