import { SAM_SITES } from './config.js';
import { distM } from './utils.js';
import { batchElevation } from './elevation.js';

const CHECK_INTERVAL = 3;
const NUM_SAMPLES = 5;
const SAM_ANTENNA_H = 10;

export class LOSChecker {
  constructor() {
    this._los = {};
    this._samElev = {};
    this._timer = 0;
    this._pending = false;
  }

  update(state, dt) {
    this._timer += dt;
    if (this._timer < CHECK_INTERVAL || this._pending || state.onGround) return;
    this._timer = 0;
    this._checkAll(state);
  }

  hasLOS(samIndex) {
    return this._los[samIndex] !== false;
  }

  async _checkAll(state) {
    this._pending = true;
    try {
      const lats = [];
      const lngs = [];
      const meta = [];

      for (let si = 0; si < SAM_SITES.length; si++) {
        const s = SAM_SITES[si];
        const dist = distM(state.lat, state.lng, s.lat, s.lng);

        if (dist > (s.radarRange || s.r) * 2) {
          this._los[si] = true;
          continue;
        }

        if (this._samElev[si] == null) {
          lats.push(s.lat);
          lngs.push(s.lng);
          meta.push({ si, type: 'sam' });
        }

        for (let j = 1; j <= NUM_SAMPLES; j++) {
          const t = j / (NUM_SAMPLES + 1);
          lats.push(s.lat + (state.lat - s.lat) * t);
          lngs.push(s.lng + (state.lng - s.lng) * t);
          meta.push({ si, type: 'pt', t });
        }
      }

      if (lats.length === 0) { this._pending = false; return; }

      const elevations = await batchElevation(lats, lngs);

      for (let i = 0; i < meta.length; i++) {
        if (meta[i].type === 'sam' && elevations[i] != null) {
          this._samElev[meta[i].si] = elevations[i];
        }
      }

      const groups = {};
      for (let i = 0; i < meta.length; i++) {
        if (meta[i].type === 'pt') {
          const si = meta[i].si;
          if (!groups[si]) groups[si] = [];
          groups[si].push({ t: meta[i].t, elev: elevations[i] });
        }
      }

      for (const [siStr, samples] of Object.entries(groups)) {
        const si = parseInt(siStr);
        const samAlt = (this._samElev[si] ?? 170) + SAM_ANTENNA_H;
        const uavAlt = state.altASL;

        let blocked = false;
        for (const s of samples) {
          if (s.elev == null) continue;
          const losAlt = samAlt + s.t * (uavAlt - samAlt);
          if (s.elev > losAlt) { blocked = true; break; }
        }
        this._los[si] = !blocked;
      }
    } catch (e) {
      // fail-safe: assume LOS
    }
    this._pending = false;
  }

  reset() {
    this._los = {};
    this._timer = 0;
    this._pending = false;
  }
}
