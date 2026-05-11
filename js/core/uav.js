import { AC, BASE } from './config.js';

export class UAV {
  constructor(id = 'SENTINEL-1') {
    this.id = id;
    this.state = {
      lat: BASE.lat,
      lng: BASE.lng,
      heading: BASE.rwyHdg,
      bank: 0,
      pitch: 0,
      tas: 0,
      alt: 0,
      altASL: BASE.elev,
      vs: 0,
      throttle: 0,
      fuelKg: AC.fuelMass,
      onGround: true,
      ias: 0, gs: 0, mach: 0,
      cl: 0, cd: 0, lift: 0, drag: 0, thrust: 0, weight: 0,
      gLoad: 1, aoa: 0, rho: 1.225, ld: 0,
      stalling: false,
      mass: AC.massEmpty + AC.fuelMass,
    };
  }

  resetToRunway(rwyStart) {
    const s = this.state;
    s.lat = rwyStart.lat;
    s.lng = rwyStart.lng;
    s.heading = BASE.rwyHdg;
    s.tas = 0; s.alt = 0; s.altASL = BASE.elev; s.vs = 0; s.throttle = 0;
    s.bank = 0; s.pitch = 0; s.fuelKg = AC.fuelMass; s.onGround = true; s.stalling = false;
    s.mass = AC.massEmpty + AC.fuelMass;
  }
}
