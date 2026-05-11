import { AC } from '../core/config.js';

export function computeAero(state, q, qS, gLoad, onGround) {
  let cl, cd, lift, drag, stalling;

  if (onGround) {
    cl = 0;
    lift = 0;
    cd = AC.CD0;
    drag = qS * cd;
    stalling = false;
  } else {
    if (state.tas > 2) {
      cl = (state.weight * gLoad) / (qS || 1);
    } else {
      cl = 0;
    }

    const vsStall1g = state.mass > 0
      ? Math.sqrt((2 * state.weight) / (state.rho * AC.S * AC.CLmax))
      : 15;

    stalling = (cl > AC.CLmax || state.tas < vsStall1g * 0.9) && state.alt > 2;
    if (stalling) cl = AC.CLmax * 0.5;

    lift = qS * cl;
    const CDi = AC.k * cl * cl;
    cd = AC.CD0 + CDi;
    drag = qS * cd;
  }

  // Ground effect
  if (state.alt < AC.b && state.alt > 0) {
    const geFactor = 1 - 0.4 * Math.exp(-2 * state.alt / AC.b);
    drag *= geFactor;
    lift *= (1 + (1 - geFactor) * 0.5);
  }

  return { cl, cd, lift, drag, stalling };
}

export function computeThrust(throttle, rho) {
  const thrustAvail = AC.thrustMax * (rho / 1.225) * 0.9 + AC.thrustMax * 0.1;
  return AC.thrustIdle + (thrustAvail - AC.thrustIdle) * throttle;
}
