export const DEG = Math.PI / 180;
export const RAD = 180 / Math.PI;
export const TAU = Math.PI * 2;
export const G = 9.80665;

export const BASE = { lat: 46.8923, lng: 16.8245, elev: 170, rwyHdg: 160 };

export const ML = 111320;
export const MLn = 111320 * Math.cos(BASE.lat * DEG);

export const AC = {
  massEmpty: 48,
  fuelMass: 22,
  S: 4.5,
  b: 4.0,
  AR: 16 / 4.5,
  e: 0.82,
  CD0: 0.022,
  CLmax: 1.05,
  CLmin: -0.4,
  thrustMax: 1200,
  thrustIdle: 20,
  Vne: 150,
  gLimitPos: 4.0,
  gLimitNeg: -1.5,
  bankRateMax: 45,
  pitchRateMax: 15,
  fuelFlow: 0.00001,
  groundEffectH: 5,
  rcs: { front: 0.01, side: 0.1, rear: 0.05 },
};
AC.k = 1 / (Math.PI * AC.AR * AC.e);

// Real-world SAM/AAA specifications
export const SAM_SITES = [
  {
    lat: 46.86, lng: 16.78, name: 'SA-8 Gecko', threat: 'HIGH',
    type: 'SAM',
    r: 10000,             // 10km engagement range (9M33 missile)
    radarRange: 20000,    // 20km Land Roll surveillance radar
    engageMin: 1500,      // 1.5km minimum engagement range
    altMin: 25,           // 25m minimum engagement altitude
    altMax: 5000,         // 5km ceiling
    missileSpeed: 500,    // 500 m/s (Mach 1.5)
    missileMaxG: 16,
    pk: 0.55,             // single-shot Pk
    trackTime: 4.0,       // search → track time
    lockTime: 3.0,        // track → launch ready
    cooldown: 8,          // reload/reacquisition time
    missiles: 6,          // ready missiles on launcher
    guidance: 'CLOS',     // command to line of sight
  },
  {
    lat: 46.91, lng: 16.92, name: 'ZU-23-2', threat: 'LOW',
    type: 'AAA',
    r: 2500,              // 2.5km effective slant range
    radarRange: 0,        // no radar — optical/iron sights
    altMin: 0,
    altMax: 1500,         // 1.5km altitude ceiling
    pkPerBurst: 0.04,     // hit probability per burst
    burstInterval: 1.5,   // seconds between aimed bursts
    guidance: 'OPTICAL',
  },
  {
    lat: 46.83, lng: 16.88, name: 'SA-11 Buk', threat: 'HIGH',
    type: 'SAM',
    r: 20000,             // 20km engagement (9M38 missile, conservative)
    radarRange: 35000,    // 35km 9S35 Fire Dome tracking radar
    engageMin: 3000,      // 3km minimum
    altMin: 15,           // 15m minimum engagement altitude
    altMax: 22000,        // 22km ceiling
    missileSpeed: 850,    // 850 m/s (Mach 2.5)
    missileMaxG: 20,
    pk: 0.75,             // single-shot Pk (high — SARH guidance)
    trackTime: 3.0,
    lockTime: 2.5,
    cooldown: 10,
    missiles: 4,          // 4 on TELAR
    guidance: 'SARH',     // semi-active radar homing
  },
];

export const THREAT_COLORS = { LOW: '#4a8', MEDIUM: '#da4', HIGH: '#e44' };
