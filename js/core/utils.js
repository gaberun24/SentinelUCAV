import { ML, MLn } from './config.js';

export function distM(la1, lo1, la2, lo2) {
  const dy = (la2 - la1) * ML, dx = (lo2 - lo1) * MLn;
  return Math.sqrt(dx * dx + dy * dy);
}

export function bearTo(la1, lo1, la2, lo2) {
  const RAD = 180 / Math.PI;
  return ((Math.atan2((lo2 - lo1) * MLn, (la2 - la1) * ML) * RAD) % 360 + 360) % 360;
}

export function clamp(v, mn, mx) {
  return Math.max(mn, Math.min(mx, v));
}

export function fmtTime(t) {
  const m = Math.floor(t / 60), s = Math.floor(t % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
