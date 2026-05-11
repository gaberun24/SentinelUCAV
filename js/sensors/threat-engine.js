import { SAM_SITES, AC } from '../core/config.js';
import { distM, bearTo } from '../core/utils.js';
import { getGndElev } from '../core/elevation.js';

export const SAM_STATE = {
  IDLE: 'IDLE',
  SEARCH: 'SEARCH',
  TRACK: 'TRACK',
  LAUNCH: 'LAUNCH',
  GUIDING: 'GUIDING',
  COOLDOWN: 'COOLDOWN',
};

export const DMG_COMPONENT = {
  ENGINE: 'ENGINE',
  WING_L: 'WING_L',
  WING_R: 'WING_R',
  SENSORS: 'SENSORS',
  FUEL: 'FUEL',
  COMMS: 'COMMS',
};

class SAMSite {
  constructor(cfg) {
    this.id = cfg.name;
    this.lat = cfg.lat;
    this.lng = cfg.lng;
    this.range = cfg.r;
    this.threat = cfg.threat;
    this.isAAA = cfg.type === 'AAA';
    this.guidance = cfg.guidance || 'CLOS';
    this.state = SAM_STATE.IDLE;
    this.trackTimer = 0;
    this.lockTimer = 0;
    this.cooldownTimer = 0;
    this.missileInFlight = null;
    this.missilesLeft = cfg.missiles ?? 0;

    if (this.isAAA) {
      this.detectRange = cfg.r;
      this.altMax = cfg.altMax || 1500;
      this.altMin = cfg.altMin || 0;
      this.pkPerBurst = cfg.pkPerBurst || 0.04;
      this.burstInterval = cfg.burstInterval || 1.5;
      this.burstTimer = 0;
    } else {
      this.detectRange = cfg.radarRange || cfg.r * 1.3;
      this.engageMin = cfg.engageMin || 0;
      this.altMin = cfg.altMin || 15;
      this.altMax = cfg.altMax || 10000;
      this.trackTime = cfg.trackTime || 4.0;
      this.lockTime = cfg.lockTime || 3.0;
      this.missileSpeed = cfg.missileSpeed || 500;
      this.missileMaxG = cfg.missileMaxG || 16;
      this.pk = cfg.pk || 0.5;
      this.cooldown = cfg.cooldown || 10;
    }
  }

  update(state, dt, ew, hasLOS = true) {
    if (this.isAAA) return this._updateAAA(state, dt);
    return this._updateSAM(state, dt, ew, hasLOS);
  }

  // ── SAM engagement model ──

  _updateSAM(state, dt, ew, hasLOS) {
    const dist = distM(state.lat, state.lng, this.lat, this.lng);
    const altAGL = state.alt;
    const jam = ew?.jamming || 0;

    const effectiveRCS = this._getEffectiveRCS(state);
    const rcsFactor = Math.max(0.15, Math.pow(effectiveRCS / 0.1, 0.25));

    const rangeFactor = Math.max(0, 1 - (dist / this.detectRange));
    const altFactor = altAGL < this.altMin ? 0.1 : Math.min(1, altAGL / 200);
    const detectProb = hasLOS ? rangeFactor * altFactor * rcsFactor * (1 - jam * 0.4) : 0;

    switch (this.state) {
      case SAM_STATE.IDLE:
        if (hasLOS && dist < this.detectRange && detectProb > 0.15) {
          this.state = SAM_STATE.SEARCH;
          this.trackTimer = 0;
        }
        break;

      case SAM_STATE.SEARCH:
        if (!hasLOS || dist > this.detectRange || detectProb < 0.08) {
          this.state = SAM_STATE.IDLE;
          this.trackTimer = 0;
          break;
        }
        this.trackTimer += dt * (1 - jam * 0.3) * rcsFactor;
        if (this.trackTimer >= this.trackTime && dist < this.range && dist > this.engageMin &&
            altAGL >= this.altMin && altAGL <= this.altMax) {
          this.state = SAM_STATE.TRACK;
          this.lockTimer = 0;
        }
        break;

      case SAM_STATE.TRACK: {
        if (!hasLOS) {
          this.state = SAM_STATE.IDLE;
          this.trackTimer = 0;
          this.lockTimer = 0;
          break;
        }
        const breakThreshold = 0.12 + jam * 0.2;
        if (dist > this.range * 1.1 || dist < this.engageMin * 0.8 ||
            altAGL > this.altMax || detectProb < breakThreshold) {
          this.state = SAM_STATE.SEARCH;
          this.trackTimer = this.trackTime * 0.5;
          break;
        }
        if (ew?.drfmActive && this.guidance === 'SARH' && Math.random() < 0.10 * dt) {
          this.state = SAM_STATE.SEARCH;
          this.trackTimer = this.trackTime * 0.3;
          break;
        }
        if (ew?.drfmActive && this.guidance === 'CLOS' && Math.random() < 0.05 * dt) {
          this.state = SAM_STATE.SEARCH;
          this.trackTimer = this.trackTime * 0.4;
          break;
        }
        this.lockTimer += dt * (1 - jam * 0.5) * Math.max(0.3, rcsFactor);
        if (this.lockTimer >= this.lockTime && this.missilesLeft > 0) {
          this.state = SAM_STATE.LAUNCH;
          this.missilesLeft--;
          this.missileInFlight = {
            lat: this.lat, lng: this.lng,
            alt: getGndElev(),
            speed: this.missileSpeed,
            maxG: this.missileMaxG,
            tgtLat: state.lat, tgtLng: state.lng,
            timeOfFlight: 0,
            maxTime: dist / this.missileSpeed + 5,
          };
        }
        break;
      }

      case SAM_STATE.LAUNCH:
        this.state = SAM_STATE.GUIDING;
        break;

      case SAM_STATE.GUIDING:
        if (this.missileInFlight) {
          this._lastMissileResult = this._updateMissile(state, dt, ew, hasLOS);
          if (this._lastMissileResult) {
            this.state = SAM_STATE.COOLDOWN;
            this.cooldownTimer = 0;
          }
        } else {
          this.state = SAM_STATE.COOLDOWN;
          this.cooldownTimer = 0;
        }
        break;

      case SAM_STATE.COOLDOWN:
        this.cooldownTimer += dt;
        if (this.cooldownTimer >= (this.cooldown || 10)) {
          this.state = this.missilesLeft > 0 ? SAM_STATE.IDLE : SAM_STATE.COOLDOWN;
        }
        break;
    }

    return {
      id: this.id, state: this.state, dist, detectProb,
      missileInFlight: this.missileInFlight,
      bearing: bearTo(state.lat, state.lng, this.lat, this.lng),
    };
  }

  _updateMissile(state, dt, ew, hasLOS = true) {
    const m = this.missileInFlight;
    m.timeOfFlight += dt;

    const guidedBySAM = hasLOS && (this.guidance === 'SARH' || this.guidance === 'CLOS');
    if (guidedBySAM) {
      m.tgtLat = state.lat;
      m.tgtLng = state.lng;
    }

    const drfmError = (guidedBySAM && ew?.drfmActive) ? (Math.random() - 0.5) * 0.12 : 0;
    const bear = bearTo(m.lat, m.lng, m.tgtLat, m.tgtLng) * Math.PI / 180 + drfmError;
    const step = m.speed * dt;
    m.lat += (Math.cos(bear) * step) / 111320;
    m.lng += (Math.sin(bear) * step) / (111320 * Math.cos(m.lat * Math.PI / 180));

    const distToTgt = distM(m.lat, m.lng, state.lat, state.lng);

    if (distToTgt < 60) {
      const evadeFactor = Math.abs(state.bank) > 30 ? 0.55 : 1.0;
      const altFactor = state.alt < 30 ? 0.4 : 1.0;
      const chaffFactor = 1 - (ew?.chaffPkReduction || 0);
      const drfmFactor = ew?.drfmActive ? 0.65 : 1.0;
      const guidanceFactor = guidedBySAM ? 1.0 : 0.08;
      const effectivePk = this.pk * evadeFactor * altFactor * chaffFactor * drfmFactor * guidanceFactor;
      const hit = Math.random() < effectivePk;
      this.missileInFlight = null;
      return hit ? 'HIT' : 'MISS';
    }

    if (m.timeOfFlight > m.maxTime) {
      this.missileInFlight = null;
      return 'MISS';
    }

    return null;
  }

  // ── AAA engagement model ──

  _updateAAA(state, dt) {
    const dist = distM(state.lat, state.lng, this.lat, this.lng);
    const altAGL = state.alt;
    const bearing = bearTo(state.lat, state.lng, this.lat, this.lng);

    const inEnvelope = dist < this.range && altAGL >= this.altMin && altAGL <= this.altMax && !state.onGround;

    switch (this.state) {
      case SAM_STATE.IDLE:
        if (inEnvelope) {
          this.state = SAM_STATE.TRACK;
          this.burstTimer = 0.5;
        }
        break;

      case SAM_STATE.TRACK:
        if (!inEnvelope) {
          this.state = SAM_STATE.IDLE;
          break;
        }
        this.burstTimer += dt;
        if (this.burstTimer >= this.burstInterval) {
          this.burstTimer = 0;
          const rangeFactor = Math.max(0.1, 1 - dist / this.range);
          const altFactor = Math.max(0.1, 1 - altAGL / this.altMax);
          const speedFactor = Math.max(0.2, 1 - state.gs / 150);
          const evadeFactor = Math.abs(state.bank) > 25 ? 0.4 : 1.0;
          const hitProb = this.pkPerBurst * rangeFactor * altFactor * speedFactor * evadeFactor;
          if (Math.random() < hitProb) {
            this._lastMissileResult = 'HIT';
          }
        }
        break;
    }

    return {
      id: this.id, state: this.state, dist, detectProb: inEnvelope ? 1 : 0,
      missileInFlight: null, bearing,
    };
  }

  _getEffectiveRCS(state) {
    const aspect = this._aspectAngle(state);
    const r = AC.rcs;
    const aspRad = aspect * Math.PI / 180;
    const sinSq = Math.sin(aspRad) * Math.sin(aspRad);
    if (aspect <= 90) {
      return r.front + (r.side - r.front) * sinSq;
    }
    return r.rear + (r.side - r.rear) * sinSq;
  }

  _aspectAngle(state) {
    const bearFromSAM = bearTo(this.lat, this.lng, state.lat, state.lng);
    let aspect = Math.abs(bearFromSAM - state.heading);
    if (aspect > 180) aspect = 360 - aspect;
    return aspect;
  }
}

export class ThreatEngine {
  constructor() {
    this.sams = SAM_SITES.map(s => new SAMSite(s));
    this.samStatus = [];
    this.damage = {};
    this.damageLog = [];
    this.activeThreat = null;
    this.evasionCmd = null;
  }

  reset() {
    this.sams = SAM_SITES.map(s => new SAMSite(s));
    this.samStatus = [];
    this.damage = {};
    this.damageLog = [];
    this.activeThreat = null;
    this.evasionCmd = null;
  }

  update(state, sim, dt, ewEffects, losChecker) {
    this.samStatus = [];
    this.activeThreat = null;
    this.evasionCmd = null;

    if (state.onGround) return;

    const ew = ewEffects || {};
    let highestThreat = null;
    let hitResult = null;

    for (let i = 0; i < this.sams.length; i++) {
      const sam = this.sams[i];
      const hasLOS = losChecker ? losChecker.hasLOS(i) : true;
      sam._lastMissileResult = null;
      const status = sam.update(state, dt, ew, hasLOS);
      this.samStatus.push(status);

      if (sam._lastMissileResult === 'HIT') {
        hitResult = sam;
      }

      if (status.state === SAM_STATE.TRACK || status.state === SAM_STATE.LAUNCH ||
          status.state === SAM_STATE.GUIDING) {
        if (!highestThreat || this._threatPriority(status.state) > this._threatPriority(highestThreat.state)) {
          highestThreat = status;
        }
      }
    }

    if (hitResult) {
      this._applyDamage(state, sim, hitResult);
    }

    if (highestThreat && !sim.manual) {
      this.activeThreat = highestThreat;
      this.evasionCmd = this._generateEvasion(state, highestThreat, sim);
    }
  }

  getEvasionCommand() { return this.evasionCmd; }
  getSAMStatus() { return this.samStatus; }
  getDamage() { return this.damage; }
  isDamaged() { return Object.keys(this.damage).length > 0; }

  getDegradeFactors() {
    const factors = {
      thrustMult: 1.0, dragMult: 1.0, maxBank: 70,
      sensorRange: 1.0, fuelLeakRate: 0,
    };
    if (this.damage[DMG_COMPONENT.ENGINE]) factors.thrustMult = 0.5;
    if (this.damage[DMG_COMPONENT.WING_L] || this.damage[DMG_COMPONENT.WING_R]) {
      factors.dragMult = 1.4; factors.maxBank = 35;
    }
    if (this.damage[DMG_COMPONENT.SENSORS]) factors.sensorRange = 0.3;
    if (this.damage[DMG_COMPONENT.FUEL]) factors.fuelLeakRate = 0.005;
    return factors;
  }

  _applyDamage(state, sim, sam) {
    const components = Object.values(DMG_COMPONENT);
    let hit;
    if (sam.isAAA) {
      const aaaComponents = [DMG_COMPONENT.WING_L, DMG_COMPONENT.WING_R,
        DMG_COMPONENT.ENGINE, DMG_COMPONENT.FUEL, DMG_COMPONENT.SENSORS];
      hit = aaaComponents[Math.floor(Math.random() * aaaComponents.length)];
    } else {
      hit = components[Math.floor(Math.random() * components.length)];
    }

    this.damage[hit] = true;
    this.damageLog.push({ t: sim.missionTime, component: hit, source: sam.id });
    sim.warnings.push(`💥 HIT! ${hit} DAMAGED`);

    if (this.damage[DMG_COMPONENT.ENGINE] ||
        (this.damage[DMG_COMPONENT.WING_L] && this.damage[DMG_COMPONENT.WING_R])) {
      if (sim.phase === 'MISSION' || sim.phase === 'ENROUTE' || sim.phase === 'CLIMB') {
        sim.phase = 'RTB';
        sim.rtb = true;
        sim.warnings.push('⚠ CRITICAL DAMAGE — RTB');
      }
    }
  }

  _generateEvasion(state, threat, sim) {
    const cmd = { tgtHdg: null, tgtAlt: null, tgtSpeed: null, evading: true, terrainFollow: true };
    const tfBase = Math.max(getGndElev(), sim?.lidarData?.maxAhead || getGndElev());

    if (threat.state === SAM_STATE.GUIDING) {
      const perpHdg = (threat.bearing + 90) % 360;
      cmd.tgtHdg = perpHdg;
      cmd.tgtAlt = tfBase + 50;
      cmd.tgtSpeed = 1.0;
    } else if (threat.state === SAM_STATE.TRACK || threat.state === SAM_STATE.LAUNCH) {
      const awayHdg = (threat.bearing + 180) % 360;
      cmd.tgtHdg = awayHdg;
      cmd.tgtAlt = tfBase + 65;
      cmd.tgtSpeed = 0.95;
    }

    return cmd;
  }

  _threatPriority(state) {
    switch (state) {
      case SAM_STATE.GUIDING: return 4;
      case SAM_STATE.LAUNCH: return 3;
      case SAM_STATE.TRACK: return 2;
      case SAM_STATE.SEARCH: return 1;
      default: return 0;
    }
  }
}
