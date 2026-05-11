import { distM, bearTo } from '../core/utils.js';
import { ML, MLn, DEG } from '../core/config.js';

export const SWARM_MODE = {
  INDEPENDENT: 'INDEPENDENT',
  COORD_SWEEP: 'COORD_SWEEP',
  FORMATION: 'FORMATION',
  TOT_STRIKE: 'TOT_STRIKE',
};

export const FORMATION = {
  V: 'V',
  ECHELON_R: 'ECHELON_R',
  ECHELON_L: 'ECHELON_L',
  LINE: 'LINE',
  TRAIL: 'TRAIL',
};

export const UAV_ROLE = {
  SCOUT: 'SCOUT',
  STRIKE: 'STRIKE',
  EW_SUPPORT: 'EW_SUPPORT',
  RELAY: 'RELAY',
  RESERVE: 'RESERVE',
};

export class SwarmController {
  constructor() {
    this.mode = SWARM_MODE.INDEPENDENT;
    this.formation = FORMATION.V;
    this.roles = {};
    this.sectorAssignments = {};
    this.totTarget = null;
    this.totTime = 0;
  }

  reset() {
    this.mode = SWARM_MODE.INDEPENDENT;
    this.formation = FORMATION.V;
    this.roles = {};
    this.sectorAssignments = {};
    this.totTarget = null;
    this.totTime = 0;
  }

  setMode(mode) {
    this.mode = mode;
  }

  setFormation(formation) {
    this.formation = formation;
  }

  assignRoles(fleet) {
    const units = fleet.units;
    this.roles = {};
    if (units.length === 0) return;

    // First unit is always SCOUT
    this.roles[0] = UAV_ROLE.SCOUT;

    for (let i = 1; i < units.length; i++) {
      if (i === 1 && units.length >= 3) {
        this.roles[i] = UAV_ROLE.STRIKE;
      } else if (i === 2 && units.length >= 4) {
        this.roles[i] = UAV_ROLE.EW_SUPPORT;
      } else {
        this.roles[i] = UAV_ROLE.SCOUT;
      }
    }
  }

  // Returns per-unit waypoint overrides for coordinated sweep
  computeSweepSectors(waypoints, unitCount) {
    if (unitCount <= 1 || waypoints.length === 0) return null;

    this.sectorAssignments = {};

    // Distribute waypoints evenly among units
    // Or if there's a single area target, create offset patrol patterns
    if (waypoints.length >= unitCount) {
      // Distribute WPs: each unit gets a subset
      const wpsPerUnit = Math.ceil(waypoints.length / unitCount);
      for (let i = 0; i < unitCount; i++) {
        const start = i * wpsPerUnit;
        const end = Math.min(start + wpsPerUnit, waypoints.length);
        this.sectorAssignments[i] = waypoints.slice(start, end);
      }
    } else {
      // Fewer WPs than units: create offset orbits around the same WPs
      for (let i = 0; i < unitCount; i++) {
        const wpIdx = i % waypoints.length;
        const wp = waypoints[wpIdx];
        const offsetAngle = (360 / unitCount) * i;
        const offsetDist = 300;
        const oLat = wp.lat + (Math.cos(offsetAngle * DEG) * offsetDist) / ML;
        const oLng = wp.lng + (Math.sin(offsetAngle * DEG) * offsetDist) / MLn;
        this.sectorAssignments[i] = [{ ...wp, lat: oLat, lng: oLng, label: `${wp.label}-S${i + 1}` }];
      }
    }

    return this.sectorAssignments;
  }

  // Returns formation position offset for a unit relative to leader
  getFormationOffset(unitIdx, totalUnits) {
    if (unitIdx === 0) return { dLat: 0, dLng: 0 };

    const spacing = 80; // meters between aircraft
    const pos = unitIdx;

    switch (this.formation) {
      case FORMATION.V: {
        const side = pos % 2 === 1 ? 1 : -1;
        const rank = Math.ceil(pos / 2);
        return {
          dLat: (-rank * spacing * 0.7) / ML,
          dLng: (side * rank * spacing) / MLn,
        };
      }
      case FORMATION.ECHELON_R:
        return {
          dLat: (-pos * spacing * 0.7) / ML,
          dLng: (pos * spacing) / MLn,
        };
      case FORMATION.ECHELON_L:
        return {
          dLat: (-pos * spacing * 0.7) / ML,
          dLng: (-pos * spacing) / MLn,
        };
      case FORMATION.LINE:
        return {
          dLat: 0,
          dLng: ((pos - (totalUnits - 1) / 2) * spacing) / MLn,
        };
      case FORMATION.TRAIL:
        return {
          dLat: (-pos * spacing) / ML,
          dLng: 0,
        };
      default:
        return { dLat: 0, dLng: 0 };
    }
  }

  // Compute formation station-keeping command for a follower
  getFormationCommand(leaderState, followerState, unitIdx, totalUnits) {
    const offset = this.getFormationOffset(unitIdx, totalUnits);

    // Rotate offset by leader heading
    const hdgRad = leaderState.heading * DEG;
    const cosH = Math.cos(hdgRad);
    const sinH = Math.sin(hdgRad);
    const rotLat = offset.dLat * cosH - offset.dLng * sinH * (MLn / ML);
    const rotLng = offset.dLat * sinH * (ML / MLn) + offset.dLng * cosH;

    const tgtLat = leaderState.lat + rotLat;
    const tgtLng = leaderState.lng + rotLng;
    const tgtHdg = bearTo(followerState.lat, followerState.lng, tgtLat, tgtLng);
    const dist = distM(followerState.lat, followerState.lng, tgtLat, tgtLng);

    // Speed adjustment to maintain formation
    const spdAdj = Math.min(1.0, 0.7 + dist / 500);

    return {
      tgtHdg,
      tgtAlt: leaderState.altASL,
      tgtSpeed: spdAdj,
      tgtBank: null,
      orbit: null,
      terrainFollow: false,
      formation: true,
      stationDist: dist,
    };
  }

  // Get swarm command for a specific unit
  getSwarmCommand(fleet, unitIdx, dt) {
    if (this.mode === SWARM_MODE.INDEPENDENT) return null;

    const unit = fleet.units[unitIdx];
    if (!unit) return null;

    if (this.mode === SWARM_MODE.FORMATION) {
      if (unitIdx === 0) return null; // leader uses normal nav
      const leader = fleet.units[0];
      if (!leader || leader.sim.phase === 'PLANNING') return null;
      return this.getFormationCommand(
        leader.uav.state, unit.uav.state, unitIdx, fleet.units.length
      );
    }

    if (this.mode === SWARM_MODE.COORD_SWEEP) {
      const sectorWps = this.sectorAssignments[unitIdx];
      if (sectorWps && sectorWps.length > 0) {
        // Override this unit's waypoints
        unit.sim.waypoints = sectorWps;
      }
      return null; // Use normal mission computer with overridden WPs
    }

    return null;
  }
}
