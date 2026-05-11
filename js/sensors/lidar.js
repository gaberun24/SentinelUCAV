import { batchElevation } from '../core/elevation.js';

const SCAN_INTERVAL = 2;
const SCAN_DIST = [400, 800, 1200, 1800, 2500];
const D2R = Math.PI / 180;

export class LidarSensor {
  constructor() {
    this._profile = [];
    this._timer = 0;
    this._pending = false;
    this._maxAhead = 0;
  }

  update(state, dt) {
    this._timer += dt;
    if (this._timer < SCAN_INTERVAL || this._pending || state.onGround) return;
    this._timer = 0;
    this._scan(state);
  }

  getProfile() { return this._profile; }
  getMaxAhead() { return this._maxAhead; }

  async _scan(state) {
    this._pending = true;
    try {
      const hRad = state.heading * D2R;
      const cosH = Math.cos(hRad);
      const sinH = Math.sin(hRad);
      const mlat = 111320;
      const mlng = mlat * Math.cos(state.lat * D2R);

      const lats = SCAN_DIST.map(d => state.lat + (cosH * d) / mlat);
      const lngs = SCAN_DIST.map(d => state.lng + (sinH * d) / mlng);

      const elevations = await batchElevation(lats, lngs);

      const valid = elevations.filter(e => e != null);
      if (valid.length > 0) {
        this._profile = SCAN_DIST.map((dist, i) => ({ dist, elev: elevations[i] ?? this._maxAhead }));
        this._maxAhead = Math.max(...valid);
      }
    } catch (e) { /* silent */ }
    this._pending = false;
  }

  reset() {
    this._profile = [];
    this._timer = 0;
    this._pending = false;
    this._maxAhead = 0;
  }
}
