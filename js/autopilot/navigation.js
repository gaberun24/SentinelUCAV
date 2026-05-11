import { clamp, bearTo } from '../core/utils.js';

export function calcBankToTarget(state, lat, lng) {
  const tgtHdg = bearTo(state.lat, state.lng, lat, lng);
  return calcBankToHdg(state, tgtHdg);
}

export function calcBankToHdg(state, tgtHdg) {
  let diff = tgtHdg - state.heading;
  while (diff > 180) diff -= 360;
  while (diff < -180) diff += 360;
  return clamp(diff * 1.5, -45, 45);
}
