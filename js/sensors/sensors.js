import { DEG, ML, MLn, SAM_SITES, AC } from '../core/config.js';
import { distM, bearTo, clamp } from '../core/utils.js';

// ── EO/IR Camera ──
// Forward-looking, nose cone. Range scales with altitude (higher = sees further but less detail).
// FOV: ±25° from heading. Ground footprint grows with altitude.

export class EOIRSensor {
  constructor() {
    this.fovHalf = 25; // degrees each side
    this.baseRange = 1500; // range at 100m AGL
    this.contacts = [];
    this.footprint = []; // polygon for map overlay
  }

  update(state, targets, sim, dt) {
    this.contacts = [];

    const alt = Math.max(state.alt, 1);
    // Range scales: sqrt(alt/100) * baseRange, capped at 8km
    this.range = clamp(Math.sqrt(alt / 100) * this.baseRange, 500, 8000);

    // Footprint: cone projected on ground
    this._computeFootprint(state);

    const dmgFactor = (sim.damage?.SENSORS) ? 0.3 : 1.0;
    const effectiveRange = this.range * dmgFactor;

    for (const t of targets) {
      const dist = distM(state.lat, state.lng, t.lat, t.lng);
      if (dist > effectiveRange) continue;

      const bear = bearTo(state.lat, state.lng, t.lat, t.lng);
      let ad = bear - state.heading;
      while (ad > 180) ad -= 360;
      while (ad < -180) ad += 360;

      if (Math.abs(ad) > this.fovHalf) continue;

      // Detection probability: closer = better, larger targets = easier
      const rangeFactor = 1 - (dist / effectiveRange);
      const sizeFactor = this._targetSizeFactor(t.type);
      const prob = rangeFactor * sizeFactor;

      if (prob > 0.15) {
        // Classification confidence improves with proximity and dwell time
        const classConf = clamp(rangeFactor * sizeFactor * 1.5, 0, 1);
        this.contacts.push({
          id: t.id,
          type: t.type,
          threat: t.threat,
          lat: t.lat, lng: t.lng,
          bearing: bear,
          dist,
          classConf,
          sensor: 'EO/IR',
        });
      }
    }

    return this.contacts;
  }

  _computeFootprint(state) {
    const alt = Math.max(state.alt, 1);
    // Cone projects further at higher altitude
    const farRange = this.range;
    const nearRange = Math.min(alt * 2, farRange * 0.3);
    const pts = [];

    pts.push([state.lat, state.lng]);
    for (let a = -this.fovHalf; a <= this.fovHalf; a += 5) {
      const bear = (state.heading + a) * DEG;
      pts.push([
        state.lat + (Math.cos(bear) * farRange) / ML,
        state.lng + (Math.sin(bear) * farRange) / MLn,
      ]);
    }
    pts.push([state.lat, state.lng]);
    this.footprint = pts;
  }

  _targetSizeFactor(type) {
    switch (type) {
      case 'STRUCTURE': return 1.0;
      case 'VEHICLE': return 0.8;
      case 'EMITTER': return 0.7;
      case 'INFANTRY': return 0.4;
      default: return 0.5;
    }
  }
}

// ── RWR (Radar Warning Receiver) ──
// 360° passive receiver. Detects radar emissions from SAM sites and EMITTER targets.
// Provides: bearing, signal strength, emitter type classification.

export const RWR_BAND = {
  S: 'S',    // 2-4 GHz — early warning
  C: 'C',    // 4-8 GHz — tracking
  X: 'X',    // 8-12 GHz — fire control
  KU: 'Ku',  // 12-18 GHz — precision
};

export class RWRSensor {
  constructor() {
    this.contacts = [];
    this.maxRange = 25000; // 25km passive detection range
  }

  update(state, targets, sim, dt, losChecker) {
    this.contacts = [];

    if (state.onGround) return this.contacts;
    const dmgFactor = (sim.damage?.SENSORS) ? 0.4 : 1.0;

    // Detect SAM radar emissions
    for (let i = 0; i < SAM_SITES.length; i++) {
      const s = SAM_SITES[i];

      // AAA with optical sights has no radar — invisible to RWR
      if (s.type === 'AAA' || !s.radarRange) continue;

      // Radar signal requires line of sight
      if (losChecker && !losChecker.hasLOS(i)) continue;

      const dist = distM(state.lat, state.lng, s.lat, s.lng);
      const effectiveRange = (s.radarRange || s.r * 1.3) * dmgFactor;
      if (dist > effectiveRange) continue;

      const bear = bearTo(state.lat, state.lng, s.lat, s.lng);
      // Signal strength: inverse square law
      const signalStrength = clamp(1 - (dist / effectiveRange), 0, 1);

      // Get SAM state from threat engine data
      const samStatus = sim.samStatus?.[i];
      const samState = samStatus?.state || 'IDLE';

      // Only emitting if not IDLE/COOLDOWN
      if (samState === 'IDLE' || samState === 'COOLDOWN') continue;

      const band = this._samBand(s.threat, samState);
      const emitterType = this._classifyEmitter(s, samState);

      this.contacts.push({
        id: `SAM-${i}`,
        type: 'SAM',
        name: s.name,
        bearing: bear,
        dist,
        signalStrength,
        band,
        emitterType,
        samState,
        threat: s.threat,
        sensor: 'RWR',
      });
    }

    // Detect EMITTER targets (radar/comm installations)
    for (const t of targets) {
      if (t.type !== 'EMITTER') continue;
      const dist = distM(state.lat, state.lng, t.lat, t.lng);
      if (dist > 15000 * dmgFactor) continue;

      const bear = bearTo(state.lat, state.lng, t.lat, t.lng);
      const signalStrength = clamp(1 - (dist / (15000 * dmgFactor)), 0, 1);

      if (signalStrength < 0.05) continue;

      this.contacts.push({
        id: t.id,
        type: 'EMITTER',
        name: t.id,
        bearing: bear,
        dist,
        signalStrength,
        band: RWR_BAND.S,
        emitterType: 'SURVEILLANCE',
        samState: null,
        threat: t.threat,
        lat: t.lat, lng: t.lng,
        sensor: 'RWR',
      });
    }

    return this.contacts;
  }

  _samBand(threat, samState) {
    if (samState === 'SEARCH') return RWR_BAND.S;
    if (samState === 'TRACK') return threat === 'HIGH' ? RWR_BAND.X : RWR_BAND.C;
    if (samState === 'LAUNCH' || samState === 'GUIDING') return RWR_BAND.X;
    return RWR_BAND.S;
  }

  _classifyEmitter(sam, samState) {
    if (samState === 'SEARCH') return 'SEARCH';
    if (samState === 'TRACK') return 'TRACK';
    if (samState === 'LAUNCH' || samState === 'GUIDING') return 'FIRE_CTRL';
    return 'UNKNOWN';
  }
}

// ── MLWS (Missile Launch Warning System) ──
// 360° UV/IR sensor detecting missile plumes and incoming threats.
// Provides: bearing, estimated distance, closure rate.

export class MLWSSensor {
  constructor() {
    this.contacts = [];
    this.maxRange = 8000;
  }

  update(state, sim, dt) {
    this.contacts = [];

    if (state.onGround) return this.contacts;

    // Check all SAM statuses for missiles in flight
    if (!sim.samStatus) return this.contacts;

    for (let i = 0; i < sim.samStatus.length; i++) {
      const ss = sim.samStatus[i];
      if (!ss.missileInFlight) continue;

      const m = ss.missileInFlight;
      const dist = distM(state.lat, state.lng, m.lat, m.lng);
      if (dist > this.maxRange) continue;

      const bear = bearTo(state.lat, state.lng, m.lat, m.lng);

      // Estimate closure rate from missile heading toward us
      const mBear = bearTo(m.lat, m.lng, state.lat, state.lng);
      const closureRate = m.speed * 0.9; // approximate

      this.contacts.push({
        id: `MSL-${i}`,
        type: 'MISSILE',
        bearing: bear,
        dist,
        closureRate,
        timeToImpact: dist / closureRate,
        source: ss.id,
        sensor: 'MLWS',
      });
    }

    return this.contacts;
  }
}

// ── Emitter Localizer ──
// Triangulates emitter positions from multiple RWR bearing observations.
// As the UAV flies, bearing changes reveal the emitter's location.

export class EmitterLocalizer {
  constructor() {
    this.tracks = {};
    this._obsTimer = 0;
  }

  update(rwrContacts, state, time, dt) {
    this._obsTimer += dt;
    const shouldObs = this._obsTimer >= 1.5;
    if (shouldObs) this._obsTimer = 0;

    for (const c of rwrContacts) {
      if (c.type !== 'SAM') continue;

      if (!this.tracks[c.id]) {
        const samIdx = parseInt(c.id.split('-')[1]);
        const samCfg = SAM_SITES[samIdx];
        this.tracks[c.id] = {
          id: c.id,
          name: c.name,
          threat: c.threat,
          range: samCfg?.r || 3000,
          radarRange: samCfg?.radarRange || samCfg?.r || 3000,
          observations: [],
          estimatedLat: null,
          estimatedLng: null,
          confidence: 0,
          localized: false,
          lastSeen: time,
          samState: c.samState,
          bearing: c.bearing,
          signalStrength: c.signalStrength,
        };
      }

      const track = this.tracks[c.id];
      track.lastSeen = time;
      track.samState = c.samState;
      track.bearing = c.bearing;
      track.signalStrength = c.signalStrength;

      if (shouldObs) {
        track.observations.push({
          lat: state.lat, lng: state.lng,
          bearing: c.bearing, time,
        });
        if (track.observations.length > 30) track.observations.shift();
        this._triangulate(track);
      }
    }
  }

  _triangulate(track) {
    const obs = track.observations;
    if (obs.length < 2) return;

    const latest = obs[obs.length - 1];
    const intersections = [];

    for (let i = 0; i < obs.length - 1; i++) {
      const o = obs[i];
      const posSep = distM(o.lat, o.lng, latest.lat, latest.lng);
      if (posSep < 200) continue;

      const pt = this._intersectBearings(o, latest);
      if (!pt) continue;

      const d = distM(latest.lat, latest.lng, pt.lat, pt.lng);
      if (d > 50000) continue;

      let angSpread = Math.abs(o.bearing - latest.bearing);
      if (angSpread > 180) angSpread = 360 - angSpread;
      if (angSpread < 8) continue;

      const weight = clamp(angSpread / 60, 0.1, 1);
      intersections.push({ lat: pt.lat, lng: pt.lng, weight });
    }

    if (intersections.length === 0) return;

    let sumLat = 0, sumLng = 0, sumW = 0;
    for (const ix of intersections) {
      sumLat += ix.lat * ix.weight;
      sumLng += ix.lng * ix.weight;
      sumW += ix.weight;
    }

    track.estimatedLat = sumLat / sumW;
    track.estimatedLng = sumLng / sumW;
    track.confidence = clamp(intersections.length / 4, 0, 1);
    track.localized = track.confidence >= 0.3;
  }

  _intersectBearings(obs1, obs2) {
    const b1 = obs1.bearing * DEG;
    const b2 = obs2.bearing * DEG;

    const d1x = Math.sin(b1), d1y = Math.cos(b1);
    const d2x = Math.sin(b2), d2y = Math.cos(b2);

    const det = d1x * d2y - d1y * d2x;
    if (Math.abs(det) < 0.05) return null;

    const dpx = (obs2.lng - obs1.lng) * MLn;
    const dpy = (obs2.lat - obs1.lat) * ML;

    const t1 = (dpx * d2y - dpy * d2x) / det;
    if (t1 < 0) return null;

    return {
      lat: obs1.lat + (d1y * t1) / ML,
      lng: obs1.lng + (d1x * t1) / MLn,
    };
  }

  getAllTracks() {
    return Object.values(this.tracks);
  }

  reset() {
    this.tracks = {};
    this._obsTimer = 0;
  }
}

// ── Unified Sensor Manager ──

export class SensorSuite {
  constructor() {
    this.eoir = new EOIRSensor();
    this.rwr = new RWRSensor();
    this.mlws = new MLWSSensor();
    this.localizer = new EmitterLocalizer();

    this.eoirContacts = [];
    this.rwrContacts = [];
    this.mlwsContacts = [];
    this.fusedContacts = [];
  }

  update(state, sim, dt, losChecker) {
    this.eoirContacts = this.eoir.update(state, sim.targets || [], sim, dt);
    this.rwrContacts = this.rwr.update(state, sim.targets || [], sim, dt, losChecker);
    this.mlwsContacts = this.mlws.update(state, sim, dt);

    this.localizer.update(this.rwrContacts, state, sim.missionTime, dt);

    this._fuseContacts();

    sim.detTargets = [];
    for (const c of this.eoirContacts) {
      const t = sim.targets.find(tgt => tgt.id === c.id);
      if (t) {
        t.detected = true;
        t.lastSeen = sim.missionTime;
        sim.detTargets.push(t);
        if (t.threat === 'HIGH') sim.warnings.push(`⚠ HIGH THREAT: ${t.id}`);
      }
    }

    for (const t of sim.targets) {
      if (!this.eoirContacts.find(c => c.id === t.id)) {
        if (sim.missionTime - t.lastSeen > 8) t.detected = false;
      }
    }
  }

  _fuseContacts() {
    this.fusedContacts = [];

    for (const c of this.eoirContacts) {
      const fused = { ...c, sensors: ['EO/IR'] };
      const rwrMatch = this.rwrContacts.find(r =>
        r.type === 'EMITTER' && r.lat != null && distM(c.lat, c.lng, r.lat, r.lng) < 500
      );
      if (rwrMatch) {
        fused.sensors.push('RWR');
        fused.signalStrength = rwrMatch.signalStrength;
      }
      this.fusedContacts.push(fused);
    }

    for (const r of this.rwrContacts) {
      if (r.lat != null) {
        if (!this.fusedContacts.find(f => f.lat && distM(f.lat, f.lng, r.lat, r.lng) < 500)) {
          this.fusedContacts.push({ ...r, sensors: ['RWR'] });
        }
      } else {
        const track = this.localizer.tracks[r.id];
        const entry = { ...r, sensors: ['RWR'] };
        if (track?.localized) {
          entry.lat = track.estimatedLat;
          entry.lng = track.estimatedLng;
          entry.localized = true;
          entry.locConfidence = track.confidence;
        }
        this.fusedContacts.push(entry);
      }
    }

    for (const m of this.mlwsContacts) {
      this.fusedContacts.push({ ...m, sensors: ['MLWS'] });
    }
  }

  getEOIRRange() { return this.eoir.range; }
  getFootprint() { return this.eoir.footprint; }
  getEmitterTracks() { return this.localizer.getAllTracks(); }

  reset() {
    this.localizer.reset();
    this.eoirContacts = [];
    this.rwrContacts = [];
    this.mlwsContacts = [];
    this.fusedContacts = [];
  }
}
