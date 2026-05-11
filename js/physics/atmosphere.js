import { G } from '../core/config.js';

export function isa(altASL) {
  const T0 = 288.15, L = 0.0065, P0 = 101325, rho0 = 1.225;
  const T = T0 - L * altASL;
  const rho = rho0 * Math.pow(T / T0, (G / (L * 287.05)) - 1);
  const a = Math.sqrt(1.4 * 287.05 * T);
  return { rho: Math.max(rho, 0.01), T, a, P: P0 * Math.pow(T / T0, G / (L * 287.05)) };
}
