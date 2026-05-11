import { UAV } from './uav.js';
import { FlightDirector, FMODE } from '../autopilot/flight-director.js';
import { MissionComputer } from '../autopilot/mission-computer.js';
import { ThreatEngine } from '../sensors/threat-engine.js';
import { SensorSuite } from '../sensors/sensors.js';
import { EWSuite } from '../sensors/ew-suite.js';
import { LidarSensor } from '../sensors/lidar.js';
import { LOSChecker } from './los.js';

const UAV_COLORS = ['#8ab45a', '#5a9ad4', '#d4a85a', '#d45a8a', '#8a5ad4', '#5ad4c8'];
const CALLSIGNS = ['SENTINEL-1', 'SENTINEL-2', 'SENTINEL-3', 'SENTINEL-4', 'SENTINEL-5', 'SENTINEL-6'];

export class FleetManager {
  constructor() {
    this.units = [];
    this.activeIdx = 0;
  }

  addUnit() {
    const idx = this.units.length;
    if (idx >= 6) return null;

    const uav = new UAV(CALLSIGNS[idx]);
    const unit = {
      uav,
      fd: new FlightDirector(),
      mc: new MissionComputer(),
      te: new ThreatEngine(),
      sensors: new SensorSuite(),
      ew: new EWSuite(),
      lidar: new LidarSensor(),
      los: new LOSChecker(),
      color: UAV_COLORS[idx],
      sim: this._createUnitSim(idx),
    };
    this.units.push(unit);
    return unit;
  }

  removeUnit(idx) {
    if (idx < 0 || idx >= this.units.length) return;
    this.units.splice(idx, 1);
    if (this.activeIdx >= this.units.length) {
      this.activeIdx = Math.max(0, this.units.length - 1);
    }
  }

  getActive() {
    return this.units[this.activeIdx] || null;
  }

  setActive(idx) {
    if (idx >= 0 && idx < this.units.length) {
      this.activeIdx = idx;
    }
  }

  count() {
    return this.units.length;
  }

  reset() {
    this.units = [];
    this.activeIdx = 0;
  }

  _createUnitSim(idx) {
    return {
      phase: 'PLANNING',
      missionType: 'ISR_ROUTE',
      missionTime: 0,
      paused: false,
      manual: false,
      waypoints: [],
      wpIdx: 0,
      cruiseAlt: 200,
      bingoFuel: 25,
      rtb: false,
      wind: { dir: 270, spd: 5 },
      trail: [],
      elevHist: [],
      targets: [],
      detTargets: [],
      warnings: [],
      trackedTgt: null,
      loiterT: 0,
      keys: {},
      gndElev: 170,
      flightMode: FMODE.MANUAL,
      missionProgress: { current: 0, total: 0, pct: 0 },
      missionLog: [],
      stallProtection: false,
      samStatus: [],
      activeThreat: null,
      evading: false,
      damage: {},
      damageLog: [],
      sensorData: null,
      ewStatus: null,
      lidarData: null,
    };
  }
}
