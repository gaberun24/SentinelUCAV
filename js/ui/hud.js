import { AC, BASE, THREAT_COLORS } from '../core/config.js';
import { distM, fmtTime } from '../core/utils.js';

function txt(id, v) { const e = document.getElementById(id); if (e) e.textContent = v; }

function setBg(id, t, c) {
  const e = document.getElementById(id);
  if (!e) return;
  e.textContent = t;
  e.style.color = c;
  e.style.background = c + '18';
  e.style.border = `1px solid ${c}40`;
}

export function updateHUD(state, sim) {
  const vsStall1g = Math.sqrt((2 * state.weight) / (state.rho * AC.S * AC.CLmax));
  const nL = Math.max(Math.abs(state.gLoad), 1);
  const vsStallT = vsStall1g * Math.sqrt(nL);

  txt('xIas', `${Math.round(state.ias * 3.6)} km/h`);
  txt('xTas', `${Math.round(state.tas * 3.6)} km/h`);
  txt('xGs', `${Math.round(state.gs * 3.6)} km/h`);
  txt('xMach', state.mach.toFixed(3));
  txt('xAgl', `${Math.round(state.alt)} m`);
  txt('xAsl', `${Math.round(state.altASL)} m`);

  const vsEl = document.getElementById('xVs');
  vsEl.textContent = `${state.vs > 0 ? '+' : ''}${state.vs.toFixed(1)} m/s`;
  vsEl.style.color = state.vs > 1 ? '#4a8' : state.vs < -5 ? '#e44' : '#8ab45a';

  txt('xHdg', `${Math.round(state.heading)}°`);

  const fEl = document.getElementById('xFuel');
  const fPct = (state.fuelKg / AC.fuelMass) * 100;
  fEl.textContent = `${fPct.toFixed(1)}%`;
  fEl.style.color = fPct < 20 ? '#e44' : fPct < 40 ? '#da4' : '#8ab45a';

  txt('xMass', `${state.mass.toFixed(1)} kg`);
  txt('xThr', `${Math.round(state.throttle * 100)}%`);
  txt('xWp', sim.waypoints[sim.wpIdx]?.label || (sim.phase === 'RTB' || sim.phase === 'APPROACH' ? 'BASE' : '--'));

  const curWp = sim.waypoints[sim.wpIdx];
  if (curWp) {
    txt('xWpD', `${(distM(state.lat, state.lng, curWp.lat, curWp.lng) / 1000).toFixed(1)} km`);
  } else if (sim.phase === 'RTB' || sim.phase === 'APPROACH') {
    txt('xWpD', `${(distM(state.lat, state.lng, BASE.lat, BASE.lng) / 1000).toFixed(1)} km`);
  } else {
    txt('xWpD', '--');
  }
  txt('xHome', `${(distM(state.lat, state.lng, BASE.lat, BASE.lng) / 1000).toFixed(1)} km`);

  // Aero panel
  txt('xAoa', `${state.aoa.toFixed(1)}°`);
  const bEl = document.getElementById('xBank');
  bEl.textContent = `${state.bank.toFixed(1)}°`;
  bEl.style.color = Math.abs(state.bank) > 50 ? '#da4' : '#8ab45a';

  const gEl = document.getElementById('xG');
  gEl.textContent = `${state.gLoad.toFixed(2)}g`;
  gEl.style.color = state.gLoad > 3.5 ? '#e44' : state.gLoad > 2.5 ? '#da4' : '#8ab45a';

  txt('xLift', `${Math.round(state.lift)} N`);
  txt('xDrag', `${Math.round(state.drag)} N`);
  txt('xThrust', `${Math.round(state.thrust)} N`);
  txt('xWeight', `${Math.round(state.weight)} N`);
  txt('xCl', state.cl.toFixed(4));
  txt('xCd', state.cd.toFixed(5));
  txt('xLd', state.ld.toFixed(1));
  txt('xRho', state.rho.toFixed(4));
  txt('xVstall', `${Math.round(vsStall1g * 3.6)} km/h`);
  txt('xVst', `${Math.round(vsStallT * 3.6)} km/h`);
  txt('xVne', `${Math.round(AC.Vne * 3.6)} km/h`);

  const vsEl2 = document.getElementById('xVstall');
  vsEl2.style.color = state.ias < vsStall1g * 1.1 ? '#e44' : '#8ab45a';

  // Phase & status
  setBg('phB', sim.phase, sim.phase === 'MISSION' ? '#aada6a' : sim.phase === 'RTB' ? '#da4' : '#8ab45a');
  const msnNames = { ISR_ROUTE: 'ROUTE', ISR_AREA: 'AREA', POINT_SURV: 'SURV', SIGINT: 'SIGINT', STRIKE: 'STRIKE', FREE: 'FREE' };
  setBg('msnB', msnNames[sim.missionType] || '--', sim.missionType === 'STRIKE' ? '#da4' : sim.missionType === 'SIGINT' ? '#8a6aaa' : '#6a8a4a');
  setBg('ctrlB', sim.manual ? 'MANUAL' : 'AUTO', sim.manual ? '#da4' : '#4a8a4a');
  txt('met', `MET ${fmtTime(sim.missionTime)}`);

  // Flight mode (Phase 1)
  const fmEl = document.getElementById('fmodeB');
  if (fmEl) {
    const fmColors = { MANUAL: '#da4', NAV: '#4a8a4a', ORBIT: '#6a8aaa', TERRAIN_FOLLOW: '#da8a2a', APPROACH: '#8a6aaa', HDG_HOLD: '#6a9a4a' };
    setBg('fmodeB', sim.flightMode || '--', fmColors[sim.flightMode] || '#4a5a3a');
  }

  // Stall protection indicator
  const spEl = document.getElementById('stallProt');
  if (spEl) {
    spEl.style.display = sim.stallProtection ? 'block' : 'none';
  }

  // Mission progress bar
  const mpEl = document.getElementById('msnProgress');
  if (mpEl && sim.missionProgress) {
    const p = sim.missionProgress;
    mpEl.textContent = p.total > 0 ? `WP ${p.current}/${p.total}` : '--';
  }

  // Phase bar
  const phs = ['PREFLIGHT', 'TAKEOFF', 'CLIMB', 'ENROUTE', 'MISSION', 'RTB', 'APPROACH', 'LANDING'];
  const ci = phs.indexOf(sim.phase);
  document.querySelectorAll('.ph').forEach((el, i) => {
    el.classList.remove('act', 'dn');
    if (i === ci) el.classList.add('act');
    else if (i < ci) el.classList.add('dn');
  });

  // Throttle bar
  document.getElementById('thrFill').style.width = `${state.throttle * 100}%`;

  // Contacts
  document.getElementById('ctCnt').textContent = sim.detTargets.length;
  const cl2 = document.getElementById('ctList');
  cl2.innerHTML = sim.detTargets.length === 0 ? '<div style="color:#3a4a2a">--</div>' :
    sim.detTargets.map(t => `<div class="ct-r${t.id === sim.trackedTgt ? ' trk' : ''}" style="color:${t.id === sim.trackedTgt ? '#fff' : THREAT_COLORS[t.threat]}">
      <b>${t.id}</b> ${t.type}<span class="ct-thr" style="float:right">${t.threat}</span></div>`).join('');

  // Evasion indicator
  const evEl = document.getElementById('evading');
  if (evEl) evEl.style.display = sim.evading ? 'block' : 'none';

  // SAM threat status
  const samEl = document.getElementById('samStatus');
  if (samEl && sim.samStatus) {
    const active = sim.samStatus.filter(s => s.state !== 'IDLE' && s.state !== 'COOLDOWN');
    if (active.length > 0) {
      const worst = active.reduce((a, b) => threatPri(b.state) > threatPri(a.state) ? b : a);
      const stColors = { SEARCH: '#da4', TRACK: '#e44', LAUNCH: '#f44', GUIDING: '#f22' };
      setBg('samStatus', `${worst.state} ${worst.id}`, stColors[worst.state] || '#da4');
      samEl.style.display = '';
    } else {
      samEl.style.display = 'none';
    }
  }

  // EW status
  const ewEl = document.getElementById('ewStatus');
  if (ewEl && sim.ewStatus) {
    const ew = sim.ewStatus;
    const respColors = { PASSIVE: '#4a5a3a', SOFT_KILL: '#da4', HARD_KILL: '#f44' };
    const respCol = respColors[ew.currentResponse] || '#4a5a3a';
    const jamStr = ew.jammerActive ? '<span style="color:#da4">ECM</span>' : '';
    const drfmStr = ew.drfmActive ? '<span style="color:#c8a">DRFM</span>' : '';
    ewEl.innerHTML = `<span style="color:${respCol}">${ew.currentResponse === 'PASSIVE' ? '' : ew.currentResponse.replace('_',' ')}</span> ${jamStr} ${drfmStr} <span style="color:#6a8a4a">CH:${ew.chaff}</span> <span style="color:#6a8a4a">FL:${ew.flare}</span>`;
    ewEl.style.display = '';
  }

  // Damage panel
  const dmgEl = document.getElementById('dmgPanel');
  if (dmgEl) {
    const dmgKeys = Object.keys(sim.damage || {});
    if (dmgKeys.length > 0) {
      dmgEl.innerHTML = dmgKeys.map(k => `<span style="color:#e44;font-size:9px;margin-right:4px">${k}</span>`).join('');
      dmgEl.style.display = '';
    } else {
      dmgEl.style.display = 'none';
    }
  }

  // Warnings
  const wEl = document.getElementById('warn');
  if (sim.warnings.length > 0) { wEl.textContent = sim.warnings[0]; wEl.style.display = 'block'; }
  else wEl.style.display = 'none';

  // Stall
  document.getElementById('stall').style.display = state.stalling ? 'block' : 'none';
}

function threatPri(s) {
  return { GUIDING: 4, LAUNCH: 3, TRACK: 2, SEARCH: 1 }[s] || 0;
}

export function updateFleetBar(fleet) {
  const bar = document.getElementById('fleetBar');
  if (!bar) return;

  const units = fleet.units;
  if (units.length <= 1) { bar.style.display = 'none'; return; }

  let html = '';
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    const st = u.uav.state;
    const sim = u.sim;
    const active = i === fleet.activeIdx;
    const fuelPct = (st.fuelKg / AC.fuelMass) * 100;
    const fuelCol = fuelPct < 20 ? '#e44' : fuelPct < 40 ? '#da4' : '#8ab45a';
    const phaseCol = sim.phase === 'MISSION' ? '#aada6a' : sim.phase === 'RTB' ? '#da4' : '#8ab45a';
    const hasDmg = Object.keys(sim.damage || {}).length > 0;

    html += `<div class="fb-unit${active ? ' fb-active' : ''}" onclick="window._selectUAV(${i})" style="border-color:${u.color}">
      <div class="fb-cs" style="color:${u.color}">${u.uav.id}</div>
      <div class="fb-ph" style="color:${phaseCol}">${sim.phase}</div>
      <div class="fb-dat">
        <span style="color:${fuelCol}">${fuelPct.toFixed(0)}%</span>
        <span>${Math.round(st.alt)}m</span>
        <span>${Math.round(st.ias * 3.6)}km/h</span>
      </div>
      ${hasDmg ? '<div style="color:#e44;font-size:7px">DMG</div>' : ''}
    </div>`;
  }
  bar.innerHTML = html;
}

window._selectUAV = function(idx) {
  // Dispatched to main.js via a custom event
  window.dispatchEvent(new CustomEvent('fleet-select', { detail: idx }));
};
