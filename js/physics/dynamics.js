import { DEG, RAD, G, AC, ML, MLn } from '../core/config.js';
import { clamp } from '../core/utils.js';
import { isa } from './atmosphere.js';
import { computeAero, computeThrust } from './aerodynamics.js';

const DEFAULT_DMG = { thrustMult: 1, dragMult: 1, maxBank: 70, sensorRange: 1, fuelLeakRate: 0 };

export function physicsTick(state, sim, dt, dmgFactors) {
  const dmg = dmgFactors || DEFAULT_DMG;
  // Mass
  state.mass = AC.massEmpty + state.fuelKg;
  state.weight = state.mass * G;

  // Atmosphere
  const atm = isa(state.altASL);
  state.rho = atm.rho;

  // Wind
  const wRad = (sim.wind.dir + 180) * DEG;
  const wx = Math.sin(wRad) * sim.wind.spd;
  const wy = Math.cos(wRad) * sim.wind.spd;

  // Dynamic pressure
  const q = 0.5 * state.rho * state.tas * state.tas;
  const qS = q * AC.S;

  // Stall speed
  const nLoad = Math.max(Math.abs(state.gLoad), 1);
  const vsStall1g = state.mass > 0
    ? Math.sqrt((2 * state.weight) / (state.rho * AC.S * AC.CLmax))
    : 15;

  // G-load from bank
  if (!state.onGround && Math.abs(state.bank) > 1) {
    state.gLoad = 1 / Math.cos(state.bank * DEG);
  } else {
    state.gLoad = 1;
  }
  state.gLoad = clamp(state.gLoad, AC.gLimitNeg, AC.gLimitPos);

  // Aerodynamics
  const aero = computeAero(state, q, qS, state.gLoad, state.onGround);
  state.cl = aero.cl;
  state.cd = aero.cd;
  state.lift = aero.lift;
  state.drag = aero.drag;
  state.stalling = aero.stalling;

  // Thrust (degraded by damage)
  state.thrust = computeThrust(state.throttle, state.rho) * dmg.thrustMult;
  state.drag *= dmg.dragMult;

  // Fuel burn + leak
  const fuelBurn = state.thrust * AC.fuelFlow * dt + dmg.fuelLeakRate * dt;
  state.fuelKg = Math.max(0, state.fuelKg - fuelBurn);

  // Equations of motion
  if (state.onGround) {
    const netForce = state.thrust - state.drag - state.mass * G * 0.03;
    const accel = netForce / state.mass;
    state.tas = Math.max(0, state.tas + accel * dt);

    const hRad = state.heading * DEG;
    state.lat += (Math.cos(hRad) * state.tas * dt) / ML;
    state.lng += (Math.sin(hRad) * state.tas * dt) / MLn;

    // Liftoff check
    const liftForce = 0.5 * state.rho * state.tas * state.tas * AC.S * AC.CLmax * 0.7;
    if (liftForce > state.weight && state.pitch > 3 && sim.phase === 'TAKEOFF') {
      state.onGround = false;
      sim.phase = 'CLIMB';
    }

    state.vs = 0;
    state.alt = 0;
    state.altASL = sim.gndElev;
  } else {
    const pitchRad = state.pitch * DEG;
    const thrustX = state.thrust * Math.cos(pitchRad);
    const netAccel = (thrustX - state.drag - state.weight * Math.sin(pitchRad)) / state.mass;
    state.tas += netAccel * dt;
    state.tas = clamp(state.tas, 0, AC.Vne * 1.1);

    const targetVs = state.tas * Math.sin(pitchRad);
    state.vs += (targetVs - state.vs) * 3.0 * dt;
    state.vs = clamp(state.vs, -60, 60);

    if (state.stalling) {
      state.vs -= 15 * dt;
      state.pitch = Math.max(state.pitch - 10 * dt, -20);
    }

    state.altASL += state.vs * dt;
    state.alt = state.altASL - sim.gndElev;

    if (state.alt <= 0 && sim.phase !== 'APPROACH' && sim.phase !== 'LANDING') {
      state.alt = 0;
      state.altASL = sim.gndElev;
      state.onGround = true;
      state.vs = 0;
      state.tas = Math.max(0, state.tas * 0.3);
      sim.phase = 'LANDING';
    }

    // Turn dynamics
    if (state.tas > 5 && Math.abs(state.bank) > 0.5) {
      const turnRate = (G * Math.tan(state.bank * DEG)) / state.tas;
      state.heading += turnRate * RAD * dt;
    }
    state.heading = ((state.heading % 360) + 360) % 360;

    // Ground speed (TAS + wind)
    const hRad = state.heading * DEG;
    const tasN = Math.cos(hRad) * state.tas;
    const tasE = Math.sin(hRad) * state.tas;
    const gsN = tasN + wy;
    const gsE = tasE + wx;
    state.gs = Math.sqrt(gsN * gsN + gsE * gsE);
    state.lat += (gsN * dt) / ML;
    state.lng += (gsE * dt) / MLn;
  }

  // Derived values
  state.ias = state.tas * Math.sqrt(state.rho / 1.225);
  state.mach = state.tas / atm.a;
  state.aoa = state.cl > 0 ? (state.cl / (2 * Math.PI * 0.8)) * RAD : 0;
  state.ld = state.cd > 0.0001 ? state.cl / state.cd : 0;
}
