import { DEG, AC, BASE } from '../core/config.js';
import { clamp, distM, bearTo } from '../core/utils.js';
import { PID } from './pid.js';
import { calcBankToTarget, calcBankToHdg } from './navigation.js';

// Flight modes
export const FMODE = {
  MANUAL: 'MANUAL',
  HDG_HOLD: 'HDG_HOLD',
  NAV: 'NAV',
  ORBIT: 'ORBIT',
  TERRAIN_FOLLOW: 'TERRAIN_FOLLOW',
  APPROACH: 'APPROACH',
};

const TF_FLOOR = 25;

export class FlightDirector {
  constructor() {
    this.mode = FMODE.MANUAL;
    this.prevMode = FMODE.MANUAL;

    // PID controllers
    this.hdgPid = new PID(2.0, 0.05, 0.8, -50, 50);
    this.altPid = new PID(0.08, 0.005, 0.3, -12, 12);
    this.spdPid = new PID(0.5, 0.02, 0.1, -0.3, 0.3);
    this.vsPid = new PID(0.3, 0.01, 0.2, -10, 10);

    // Aggressive PID for terrain following
    this.tfAltPid = new PID(0.30, 0.03, 0.8, -15, 18);

    // Stall protection
    this.stallProtActive = false;
  }

  reset() {
    this.mode = FMODE.MANUAL;
    this.hdgPid.reset();
    this.altPid.reset();
    this.spdPid.reset();
    this.vsPid.reset();
    this.tfAltPid.reset();
    this.stallProtActive = false;
  }

  update(state, sim, missionCmd, dt) {
    const manual = sim.manual || sim.missionType === 'FREE';
    let cmdBank = 0;
    let cmdPitch = 0;
    const isTF = missionCmd?.terrainFollow || missionCmd?.evading;

    // ── MANUAL CONTROL ──
    if (manual && !state.onGround) {
      this.mode = FMODE.MANUAL;
      if (sim.keys['a'] || sim.keys['arrowleft']) cmdBank = -55;
      else if (sim.keys['d'] || sim.keys['arrowright']) cmdBank = 55;

      if (sim.keys['w'] || sim.keys['arrowup'])
        state.throttle = Math.min(1, state.throttle + 1.2 * dt);
      if (sim.keys['s'] || sim.keys['arrowdown'])
        state.throttle = Math.max(0, state.throttle - 1.0 * dt);

      if (sim.keys['q']) cmdPitch = -8;
      if (sim.keys['e']) cmdPitch = 8;
    }
    // ── AUTOPILOT ──
    else if (missionCmd) {
      // Determine flight mode from mission command
      if (sim.phase === 'TAKEOFF') {
        this.mode = FMODE.NAV;
        state.throttle = 1;
        cmdBank = 0;
        if (state.tas >= 45 && state.onGround) cmdPitch = 10;
      }
      else if (sim.phase === 'LANDING') {
        this.mode = FMODE.MANUAL;
        state.throttle = 0;
        cmdBank = 0;
        cmdPitch = 0;
      }
      else {
        // Orbit mode
        if (missionCmd.orbit) {
          this.mode = FMODE.ORBIT;
          const orbitBear = (bearTo(state.lat, state.lng,
            missionCmd.orbit.lat, missionCmd.orbit.lng) + 90 * missionCmd.orbit.direction) % 360;
          cmdBank = this._headingControl(state, orbitBear, dt);
        }
        // Terrain following
        else if (isTF) {
          this.mode = FMODE.TERRAIN_FOLLOW;
          if (missionCmd.tgtHdg != null) {
            cmdBank = this._headingControl(state, missionCmd.tgtHdg, dt);
          }
        }
        // Approach mode
        else if (sim.phase === 'APPROACH') {
          this.mode = FMODE.APPROACH;
          if (missionCmd.tgtHdg != null) {
            cmdBank = this._headingControl(state, missionCmd.tgtHdg, dt);
          }
        }
        // Standard nav
        else {
          this.mode = FMODE.NAV;
          if (missionCmd.tgtHdg != null) {
            cmdBank = this._headingControl(state, missionCmd.tgtHdg, dt);
          }
        }

        // Altitude control
        if (missionCmd.tgtAlt != null) {
          if (isTF) {
            cmdPitch = this._terrainFollowControl(state, sim, missionCmd.tgtAlt, dt);
          } else {
            cmdPitch = this._altitudeControl(state, missionCmd.tgtAlt, dt);
          }
        }

        // Speed control
        if (missionCmd.tgtSpeed != null) {
          state.throttle = this._speedControl(state, missionCmd.tgtSpeed, dt);
        }
      }
    }

    // Free flight auto-advance
    if (sim.missionType === 'FREE' && !state.onGround &&
        (sim.phase === 'CLIMB' || sim.phase === 'ENROUTE')) {
      sim.phase = 'MISSION';
    }

    // ── STALL PROTECTION ──
    if (!state.onGround) {
      const vsStall1g = state.mass > 0
        ? Math.sqrt((2 * state.weight) / (state.rho * AC.S * AC.CLmax)) : 15;
      if (state.ias < vsStall1g * 1.15 && state.alt > 10) {
        this.stallProtActive = true;
        cmdPitch = Math.min(cmdPitch, -5);
        state.throttle = Math.min(1, state.throttle + 2.0 * dt);
      } else {
        this.stallProtActive = false;
      }
    }

    // ── GROUND PROXIMITY PROTECTION (always active when airborne) ──
    if (!state.onGround && state.alt < TF_FLOOR && state.alt >= 0) {
      const urgency = 1 - (state.alt / TF_FLOOR);
      const pullUp = 8 + urgency * 12;
      cmdPitch = Math.max(cmdPitch, pullUp);
      state.throttle = Math.min(1, state.throttle + 2.0 * dt);
    }

    // ── ACTUATOR DYNAMICS ──
    // Bank
    const bankErr = cmdBank - state.bank;
    const bankRate = clamp(bankErr * 3, -AC.bankRateMax, AC.bankRateMax);
    state.bank += bankRate * dt;
    state.bank = clamp(state.bank, -70, 70);

    // Pitch — faster response in terrain following
    const pitchMult = isTF ? 4 : 2;
    const pitchErr = cmdPitch - state.pitch;
    state.pitch += clamp(pitchErr * pitchMult, -AC.pitchRateMax, AC.pitchRateMax) * dt;
    state.pitch = clamp(state.pitch, -20, 20);
  }

  // ── PID CONTROLLERS ──

  _headingControl(state, tgtHdg, dt) {
    let hdgErr = tgtHdg - state.heading;
    while (hdgErr > 180) hdgErr -= 360;
    while (hdgErr < -180) hdgErr += 360;
    return this.hdgPid.update(hdgErr, dt);
  }

  _altitudeControl(state, tgtAlt, dt) {
    const altErr = tgtAlt - state.altASL;
    return this.altPid.update(altErr, dt);
  }

  _terrainFollowControl(state, sim, tgtAlt, dt) {
    const altErr = tgtAlt - state.altASL;

    // Anticipatory term: if LIDAR shows rising terrain, boost climb command
    let anticipation = 0;
    const lidarMax = sim.lidarData?.maxAhead;
    if (lidarMax != null) {
      const terrainRise = lidarMax - sim.gndElev;
      if (terrainRise > 5) {
        const timeToReach = Math.max(1, 400 / Math.max(state.tas, 20));
        anticipation = (terrainRise / timeToReach) * 0.15;
      }
    }

    const pidOut = this.tfAltPid.update(altErr, dt);

    // Hard floor: if AGL dangerously low, override PID
    if (state.alt < TF_FLOOR) {
      const urgency = 1 - (state.alt / TF_FLOOR);
      return Math.max(pidOut, 8 + urgency * 12) + anticipation;
    }

    return pidOut + anticipation;
  }

  _speedControl(state, tgtThrottle, dt) {
    const maxRate = 0.5;
    const diff = tgtThrottle - state.throttle;
    const step = clamp(diff, -maxRate * dt, maxRate * dt);
    return clamp(state.throttle + step, 0, 1);
  }
}
