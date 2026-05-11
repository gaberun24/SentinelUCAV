import { BASE, AC } from '../core/config.js';
import { distM, bearTo, clamp } from '../core/utils.js';
import { getGndElev } from '../core/elevation.js';

export const WP_ACTION = {
  FLYOVER: 'FLYOVER',
  ORBIT: 'ORBIT',
  LOITER: 'LOITER',
  STRIKE_DELIVER: 'STRIKE_DELIVER',
  SIGINT_SCAN: 'SIGINT_SCAN',
};

export class MissionComputer {
  constructor() {
    this.plan = null;
    this.wpIdx = 0;
    this.loiterTimer = 0;
    this.rtb = false;
    this.contingency = null; // active contingency
    this.missionLog = [];
  }

  loadPlan(sim) {
    this.plan = {
      type: sim.missionType,
      waypoints: sim.waypoints.map(w => ({
        ...w,
        alt: sim.cruiseAlt,
        action: this._defaultAction(sim.missionType),
        speed: this._defaultSpeed(sim.missionType),
        loiterTime: this._defaultLoiterTime(sim.missionType),
      })),
      cruiseAlt: sim.cruiseAlt,
      cruiseSpeed: this._cruiseSpeed(sim.missionType),
      bingoFuel: sim.bingoFuel,
      terrainFollow: sim.missionType === 'STRIKE',
    };
    this.wpIdx = 0;
    this.loiterTimer = 0;
    this.rtb = false;
    this.contingency = null;
    this.missionLog = [];
    this._log('MISSION LOADED', `Type: ${this.plan.type}, WPs: ${this.plan.waypoints.length}`);
  }

  // Returns autopilot commands for current mission state
  getCommands(state, sim, dt) {
    if (!this.plan) return null;
    const phase = sim.phase;
    const gndElev = getGndElev();
    const cmd = { tgtHdg: null, tgtAlt: null, tgtSpeed: null, tgtBank: null, orbit: null, terrainFollow: false };

    // Check contingencies
    this._checkContingencies(state, sim);

    if (phase === 'PREFLIGHT') {
      return cmd;
    }

    if (phase === 'TAKEOFF') {
      cmd.tgtSpeed = 1.0;
      cmd.tgtAlt = null;
      return cmd;
    }

    if (phase === 'CLIMB') {
      cmd.tgtAlt = gndElev + this.plan.cruiseAlt;
      cmd.tgtSpeed = 1.0;
      if (this.plan.waypoints.length > 0) {
        const wp = this.plan.waypoints[0];
        cmd.tgtHdg = bearTo(state.lat, state.lng, wp.lat, wp.lng);
      }
      // Transition to ENROUTE when near cruise alt
      if ((gndElev + this.plan.cruiseAlt) - state.altASL < 20) {
        sim.phase = 'ENROUTE';
        this._log('PHASE', 'ENROUTE');
      }
      return cmd;
    }

    if (phase === 'ENROUTE') {
      const wp = this.plan.waypoints[this.wpIdx] || this.plan.waypoints[0];
      cmd.tgtAlt = gndElev + this.plan.cruiseAlt;
      cmd.tgtSpeed = this.plan.cruiseSpeed;
      if (wp) {
        cmd.tgtHdg = bearTo(state.lat, state.lng, wp.lat, wp.lng);
        if (distM(state.lat, state.lng, wp.lat, wp.lng) < this._wpAcceptRadius(state)) {
          sim.phase = 'MISSION';
          this.wpIdx = 0;
          this._log('PHASE', 'MISSION');
        }
      }
      return cmd;
    }

    if (phase === 'MISSION') {
      return this._missionTick(state, sim, dt, cmd, gndElev);
    }

    if (phase === 'RTB') {
      cmd.tgtHdg = bearTo(state.lat, state.lng, BASE.lat, BASE.lng);
      cmd.tgtAlt = gndElev + this.plan.cruiseAlt;
      cmd.tgtSpeed = 0.7;
      if (distM(state.lat, state.lng, BASE.lat, BASE.lng) < 2500) {
        sim.phase = 'APPROACH';
        this._log('PHASE', 'APPROACH');
      }
      return cmd;
    }

    if (phase === 'APPROACH') {
      return this._approachTick(state, sim, cmd);
    }

    if (phase === 'LANDING') {
      cmd.tgtSpeed = 0;
      return cmd;
    }

    return cmd;
  }

  currentWP() {
    if (!this.plan || !this.plan.waypoints[this.wpIdx]) return null;
    return this.plan.waypoints[this.wpIdx];
  }

  progress() {
    if (!this.plan) return { current: 0, total: 0, pct: 0 };
    const total = this.plan.waypoints.length;
    return { current: this.wpIdx, total, pct: total > 0 ? (this.wpIdx / total) * 100 : 0 };
  }

  // ─── PRIVATE ───

  _wpAcceptRadius(state) {
    return Math.max(400, state.gs * 5);
  }

  _missionTick(state, sim, dt, cmd, gndElev) {
    const wp = this.plan.waypoints[this.wpIdx];
    const mt = this.plan.type;

    if (!wp) {
      sim.phase = 'RTB';
      this.rtb = true;
      this._log('PHASE', 'RTB — all WPs complete');
      return cmd;
    }

    const dist = distM(state.lat, state.lng, wp.lat, wp.lng);
    const wpR = this._wpAcceptRadius(state);

    if (mt === 'ISR_ROUTE') {
      cmd.tgtHdg = bearTo(state.lat, state.lng, wp.lat, wp.lng);
      cmd.tgtSpeed = this.plan.cruiseSpeed;
      cmd.tgtAlt = gndElev + this.plan.cruiseAlt;
      if (dist < wpR) {
        this._log('WP REACHED', wp.label);
        this.wpIdx++;
        if (this.wpIdx >= this.plan.waypoints.length) {
          sim.phase = 'RTB'; this.rtb = true;
          this._log('PHASE', 'RTB');
        }
      }
    }
    else if (mt === 'ISR_AREA') {
      cmd.tgtAlt = gndElev + this.plan.cruiseAlt;
      if (dist < 500) {
        // Orbit this WP
        cmd.orbit = { lat: wp.lat, lng: wp.lng, radius: 400, direction: 1 };
        cmd.tgtSpeed = 0.35;
        this.loiterTimer += dt;
        if (this.loiterTimer > 20) {
          this.loiterTimer = 0;
          this._log('WP SURVEYED', wp.label);
          this.wpIdx++;
          if (this.wpIdx >= this.plan.waypoints.length) {
            sim.phase = 'RTB'; this.rtb = true;
            this._log('PHASE', 'RTB');
          }
        }
      } else {
        cmd.tgtHdg = bearTo(state.lat, state.lng, wp.lat, wp.lng);
        cmd.tgtSpeed = 0.7;
      }
    }
    else if (mt === 'POINT_SURV') {
      cmd.tgtAlt = gndElev + this.plan.cruiseAlt;
      const tgtWp = this.plan.waypoints[Math.min(this.wpIdx, this.plan.waypoints.length - 1)];
      const tgtDist = distM(state.lat, state.lng, tgtWp.lat, tgtWp.lng);
      if (tgtDist < 500) {
        cmd.orbit = { lat: tgtWp.lat, lng: tgtWp.lng, radius: 350, direction: 1 };
        cmd.tgtSpeed = 0.3;
        this.loiterTimer += dt;
      } else {
        cmd.tgtHdg = bearTo(state.lat, state.lng, tgtWp.lat, tgtWp.lng);
        cmd.tgtSpeed = 0.75;
        if (tgtDist < wpR && this.wpIdx < this.plan.waypoints.length - 1) {
          this.wpIdx++;
        }
      }
    }
    else if (mt === 'SIGINT') {
      cmd.tgtAlt = gndElev + this.plan.cruiseAlt;
      if (dist < 600) {
        cmd.orbit = { lat: wp.lat, lng: wp.lng, radius: 500, direction: 1 };
        cmd.tgtSpeed = 0.35;
        this.loiterTimer += dt;
        if (this.loiterTimer > 25) {
          this.loiterTimer = 0;
          this._log('SIGINT SWEEP', wp.label);
          this.wpIdx++;
          if (this.wpIdx >= this.plan.waypoints.length) {
            sim.phase = 'RTB'; this.rtb = true;
            this._log('PHASE', 'RTB');
          }
        }
      } else {
        cmd.tgtHdg = bearTo(state.lat, state.lng, wp.lat, wp.lng);
        cmd.tgtSpeed = 0.7;
      }
    }
    else if (mt === 'STRIKE') {
      cmd.terrainFollow = true;
      const lidarMax = sim.lidarData?.maxAhead || gndElev;
      const tfBase = Math.max(gndElev, lidarMax);
      const minClearance = Math.max(35, state.gs * 0.25);
      const clearance = Math.max(this.plan.cruiseAlt, minClearance);
      cmd.tgtAlt = tfBase + clearance;
      cmd.tgtHdg = bearTo(state.lat, state.lng, wp.lat, wp.lng);
      cmd.tgtSpeed = 0.95;
      if (dist < Math.max(300, state.gs * 3)) {
        this._log('PAYLOAD DELIVERED', wp.label);
        sim.warnings.push('✦ PAYLOAD DELIVERED');
        this.wpIdx++;
        if (this.wpIdx >= this.plan.waypoints.length) {
          sim.phase = 'RTB'; this.rtb = true;
          this._log('PHASE', 'RTB');
        }
      }
    }
    else if (mt === 'FREE') {
      // No autopilot commands for free flight
    }

    return cmd;
  }

  _approachTick(state, sim, cmd) {
    const dist = distM(state.lat, state.lng, BASE.lat, BASE.lng);
    cmd.tgtHdg = bearTo(state.lat, state.lng, BASE.lat, BASE.lng);
    // 3° glideslope
    const glidePath = dist * Math.tan(3 * Math.PI / 180) + BASE.elev + 10;
    cmd.tgtAlt = glidePath;
    cmd.tgtSpeed = clamp(0.1 + dist / 10000, 0.05, 0.5);

    if (state.alt <= 2 && dist < 200) {
      sim.phase = 'LANDING';
      state.onGround = true;
      this._log('PHASE', 'LANDING');
    }
    return cmd;
  }

  _checkContingencies(state, sim) {
    const fuelPct = (state.fuelKg / AC.fuelMass) * 100;

    // Bingo fuel
    if (fuelPct <= this.plan.bingoFuel && !this.rtb &&
        (sim.phase === 'MISSION' || sim.phase === 'ENROUTE')) {
      sim.phase = 'RTB';
      this.rtb = true;
      this.contingency = 'BINGO_FUEL';
      this._log('CONTINGENCY', 'BINGO FUEL — RTB');
    }
  }

  _defaultAction(missionType) {
    switch (missionType) {
      case 'ISR_ROUTE': return WP_ACTION.FLYOVER;
      case 'ISR_AREA': return WP_ACTION.ORBIT;
      case 'POINT_SURV': return WP_ACTION.LOITER;
      case 'SIGINT': return WP_ACTION.SIGINT_SCAN;
      case 'STRIKE': return WP_ACTION.STRIKE_DELIVER;
      default: return WP_ACTION.FLYOVER;
    }
  }

  _defaultSpeed(missionType) {
    switch (missionType) {
      case 'STRIKE': return 0.95;
      case 'SIGINT': return 0.7;
      default: return 0.75;
    }
  }

  _defaultLoiterTime(missionType) {
    switch (missionType) {
      case 'ISR_AREA': return 20;
      case 'SIGINT': return 25;
      case 'POINT_SURV': return Infinity;
      default: return 0;
    }
  }

  _cruiseSpeed(missionType) {
    switch (missionType) {
      case 'STRIKE': return 0.95;
      case 'SIGINT': return 0.7;
      case 'ISR_AREA': return 0.7;
      case 'POINT_SURV': return 0.75;
      default: return 0.75;
    }
  }

  _log(type, msg) {
    this.missionLog.push({ t: Date.now(), type, msg });
  }
}
