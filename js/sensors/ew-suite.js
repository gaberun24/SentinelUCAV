import { clamp } from '../core/utils.js';

export const EW_RESPONSE = {
  PASSIVE: 'PASSIVE',
  SOFT_KILL: 'SOFT_KILL',
  HARD_KILL: 'HARD_KILL',
};

export class EWSuite {
  constructor() {
    this.chaffCount = 30;
    this.flareCount = 20;
    this.chaffMax = 30;
    this.flareMax = 20;

    this.jammerActive = false;
    this.jammerPower = 0.7;
    this.drfmActive = false;

    this.chaffCooldown = 0;
    this.flareCooldown = 0;
    this.chaffHistory = [];

    this.responseMode = 'AUTO';
    this.currentResponse = EW_RESPONSE.PASSIVE;
    this._prevResponse = EW_RESPONSE.PASSIVE;
    this.ecmStartupTimer = 0;
    this.ecmCooldownTimer = 0;
    this.cmLog = [];
  }

  update(state, sim, dt) {
    this.chaffCooldown = Math.max(0, this.chaffCooldown - dt);
    this.flareCooldown = Math.max(0, this.flareCooldown - dt);

    this.chaffHistory = this.chaffHistory.filter(c => sim.missionTime - c.time < 4);

    if (this.responseMode === 'OFF' || state.onGround) {
      this.jammerActive = false;
      this.drfmActive = false;
      this.currentResponse = EW_RESPONSE.PASSIVE;
      return;
    }

    const sd = sim.sensorData;
    if (!sd) return;

    const rwrContacts = sd.rwr || [];
    const mlwsContacts = sd.mlws || [];
    const threatLevel = this._assessThreat(rwrContacts, mlwsContacts);

    if (this.responseMode === 'AUTO') {
      this._autoResponse(threatLevel, sim, dt);
    }

    // Warn on state transitions
    if (this.currentResponse !== this._prevResponse) {
      if (this.currentResponse === EW_RESPONSE.SOFT_KILL)
        sim.warnings.push('ECM ACTIVE');
      else if (this.currentResponse === EW_RESPONSE.HARD_KILL)
        sim.warnings.push('HARD KILL — CM DEPLOY');
    }
    this._prevResponse = this.currentResponse;
  }

  _assessThreat(rwrContacts, mlwsContacts) {
    if (mlwsContacts.length > 0) return 'MISSILE';
    const sams = rwrContacts.filter(r => r.type === 'SAM');
    if (sams.find(r => r.samState === 'GUIDING' || r.samState === 'LAUNCH')) return 'LAUNCH';
    if (sams.find(r => r.samState === 'TRACK')) return 'TRACK';
    if (sams.find(r => r.samState === 'SEARCH')) return 'SEARCH';
    return 'CLEAR';
  }

  _autoResponse(threatLevel, sim, dt) {
    const ECM_STARTUP = 5.0;
    const ECM_COOLDOWN = 5.0;

    const wantEcm = threatLevel === 'TRACK' || threatLevel === 'LAUNCH' || threatLevel === 'MISSILE';
    const isMissile = threatLevel === 'LAUNCH' || threatLevel === 'MISSILE';

    if (isMissile) {
      this.jammerActive = true;
      this.drfmActive = true;
      this.ecmStartupTimer = ECM_STARTUP;
      this.ecmCooldownTimer = 0;
      this.currentResponse = EW_RESPONSE.HARD_KILL;
      this._autoDispenseChaff(sim);
    } else if (wantEcm) {
      this.ecmCooldownTimer = 0;
      if (!this.jammerActive) {
        this.ecmStartupTimer += dt;
        if (this.ecmStartupTimer >= ECM_STARTUP) {
          this.jammerActive = true;
          this.drfmActive = true;
        }
      }
      this.currentResponse = this.jammerActive ? EW_RESPONSE.SOFT_KILL : EW_RESPONSE.PASSIVE;
    } else {
      this.ecmStartupTimer = 0;
      if (this.jammerActive) {
        this.ecmCooldownTimer += dt;
        if (this.ecmCooldownTimer >= ECM_COOLDOWN) {
          this.jammerActive = false;
          this.drfmActive = false;
          this.ecmCooldownTimer = 0;
        }
      }
      this.currentResponse = this.jammerActive ? EW_RESPONSE.SOFT_KILL : EW_RESPONSE.PASSIVE;
    }
  }

  _autoDispenseChaff(sim) {
    if (this.chaffCount > 0 && this.chaffCooldown <= 0) {
      this.chaffCount--;
      this.chaffCooldown = 1.5;
      this.chaffHistory.push({ time: sim.missionTime });
      this.cmLog.push({ t: sim.missionTime, type: 'CHAFF', remaining: this.chaffCount });
      sim.warnings.push(`CHAFF (${this.chaffCount})`);
    }
  }

  dispenseChaff(sim) {
    if (this.chaffCount > 0 && this.chaffCooldown <= 0) {
      this.chaffCount--;
      this.chaffCooldown = 1.0;
      this.chaffHistory.push({ time: sim.missionTime });
      this.cmLog.push({ t: sim.missionTime, type: 'CHAFF', remaining: this.chaffCount });
      sim.warnings.push(`CHAFF (${this.chaffCount})`);
      return true;
    }
    return false;
  }

  dispenseFlare(sim) {
    if (this.flareCount > 0 && this.flareCooldown <= 0) {
      this.flareCount--;
      this.flareCooldown = 1.0;
      this.cmLog.push({ t: sim.missionTime, type: 'FLARE', remaining: this.flareCount });
      sim.warnings.push(`FLARE (${this.flareCount})`);
      return true;
    }
    return false;
  }

  getEWEffects(sim) {
    const dmgFactor = sim.damage?.SENSORS ? 0.3 : 1.0;
    const recentChaff = this.chaffHistory.filter(c => sim.missionTime - c.time < 3).length;

    return {
      jamming: this.jammerActive ? this.jammerPower * dmgFactor : 0,
      drfmActive: this.drfmActive && dmgFactor > 0.5,
      chaffPkReduction: clamp(recentChaff * 0.15, 0, 0.6),
      chaffActive: recentChaff > 0,
    };
  }

  getStatus() {
    return {
      chaff: this.chaffCount,
      chaffMax: this.chaffMax,
      flare: this.flareCount,
      flareMax: this.flareMax,
      jammerActive: this.jammerActive,
      drfmActive: this.drfmActive,
      responseMode: this.responseMode,
      currentResponse: this.currentResponse,
    };
  }

  reset() {
    this.chaffCount = this.chaffMax;
    this.flareCount = this.flareMax;
    this.jammerActive = false;
    this.drfmActive = false;
    this.chaffCooldown = 0;
    this.flareCooldown = 0;
    this.chaffHistory = [];
    this.currentResponse = EW_RESPONSE.PASSIVE;
    this._prevResponse = EW_RESPONSE.PASSIVE;
    this.ecmStartupTimer = 0;
    this.ecmCooldownTimer = 0;
    this.cmLog = [];
  }
}
