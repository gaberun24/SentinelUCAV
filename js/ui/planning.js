import { BASE, SAM_SITES, THREAT_COLORS } from '../core/config.js';
import { distM } from '../core/utils.js';
import { getMap, getWpLine } from './map-manager.js';

const pWpM = [];

export function initPlanning(sim) {
  const map = getMap();

  // SAM list in planning panel
  document.getElementById('samList').innerHTML = SAM_SITES.map(s => {
    const typeTag = s.type === 'AAA' ? 'AAA' : s.guidance || 'SAM';
    const rangeStr = s.radarRange
      ? `${(s.r / 1000).toFixed(0)}/${(s.radarRange / 1000).toFixed(0)}km`
      : `${(s.r / 1000).toFixed(1)}km`;
    return `<div style="display:flex;gap:6px;align-items:center;margin-bottom:3px;font-size:10px">
      <span style="width:8px;height:8px;border-radius:50%;background:${THREAT_COLORS[s.threat]};flex-shrink:0"></span>
      <span style="color:${THREAT_COLORS[s.threat]}">${s.name}</span>
      <span style="color:#5a6a4a;font-size:8px">${typeTag}</span>
      <span style="color:#3a4a2a;margin-left:auto">${rangeStr}</span></div>`;
  }).join('');

  // Map click to add WP
  map.on('click', e => {
    if (sim.phase !== 'PLANNING') return;
    const w = { lat: e.latlng.lat, lng: e.latlng.lng, label: `WP${sim.waypoints.length + 1}` };
    sim.waypoints.push(w);
    const m = L.marker([w.lat, w.lng], {
      icon: L.divIcon({
        className: '', iconSize: [22, 26], iconAnchor: [11, 13],
        html: `<div style="width:9px;height:9px;border:2px solid #8ab45a;transform:rotate(45deg);background:rgba(80,130,60,.4);margin:0 auto"></div>
          <div style="color:#aada6a;font:bold 8px 'Share Tech Mono',monospace;text-align:center;margin-top:1px;text-shadow:0 0 2px #000">${w.label}</div>`
      }), interactive: false
    }).addTo(map);
    pWpM.push(m);
    updWpLine(sim);
    renderWps(sim);
  });

  map.on('contextmenu', e => {
    e.originalEvent.preventDefault();
    if (sim.phase === 'PLANNING') clearWps(sim);
  });

  // Expose globally for onclick handlers in HTML
  window.clearWps = () => clearWps(sim);
  window.rmWp = (i) => rmWp(sim, i);
}

function updWpLine(sim) {
  const wLine = getWpLine();
  if (!sim.waypoints.length) { wLine.setLatLngs([]); return; }
  wLine.setLatLngs([[BASE.lat, BASE.lng], ...sim.waypoints.map(w => [w.lat, w.lng]), [BASE.lat, BASE.lng]]);
}

export function clearWps(sim) {
  const map = getMap();
  sim.waypoints = [];
  pWpM.forEach(m => map.removeLayer(m));
  pWpM.length = 0;
  getWpLine().setLatLngs([]);
  renderWps(sim);
}

function renderWps(sim) {
  const el = document.getElementById('wpList');
  if (!sim.waypoints.length) {
    el.innerHTML = '<div style="color:#3a4a2a;font-size:9px;padding:5px 0">Click map to add</div>';
    return;
  }
  let totalDist = 0, prevLat = BASE.lat, prevLng = BASE.lng;
  el.innerHTML = sim.waypoints.map((w, i) => {
    const legDist = distM(prevLat, prevLng, w.lat, w.lng);
    totalDist += legDist;
    prevLat = w.lat; prevLng = w.lng;
    let inSam = false, samName = '';
    SAM_SITES.forEach(s => {
      if (distM(w.lat, w.lng, s.lat, s.lng) < s.r) { inSam = true; samName = s.name; }
    });
    return `<div class="wi"${inSam ? ' style="background:rgba(200,40,40,.12)"' : ''}>
      <span style="color:#4a6a3a">${w.label}</span>
      <span style="color:#6a8a4a">${w.lat.toFixed(4)}N ${w.lng.toFixed(4)}E</span>
      <span style="color:#4a5a3a">${(legDist / 1000).toFixed(1)}km</span>
      ${inSam ? `<span style="color:#e44;font-size:8px" title="${samName}">⚠SAM</span>` : ''}
      <span class="wr" onclick="rmWp(${i})">✕</span></div>`;
  }).join('') + `<div style="color:#5a7a4a;font-size:9px;padding:4px 5px;border-top:1px solid #1a2a12">
    Total: ${(totalDist / 1000).toFixed(1)} km + ${(distM(prevLat, prevLng, BASE.lat, BASE.lng) / 1000).toFixed(1)} km RTB
    = ${((totalDist + distM(prevLat, prevLng, BASE.lat, BASE.lng)) / 1000).toFixed(1)} km</div>`;
}

function rmWp(sim, i) {
  const map = getMap();
  sim.waypoints.splice(i, 1);
  map.removeLayer(pWpM[i]);
  pWpM.splice(i, 1);
  sim.waypoints.forEach((w, j) => w.label = `WP${j + 1}`);
  pWpM.forEach(m => map.removeLayer(m));
  pWpM.length = 0;
  sim.waypoints.forEach(w => {
    const m = L.marker([w.lat, w.lng], {
      icon: L.divIcon({
        className: '', iconSize: [22, 26], iconAnchor: [11, 13],
        html: `<div style="width:9px;height:9px;border:2px solid #8ab45a;transform:rotate(45deg);background:rgba(80,130,60,.4);margin:0 auto"></div>
          <div style="color:#aada6a;font:bold 8px 'Share Tech Mono',monospace;text-align:center;margin-top:1px;text-shadow:0 0 2px #000">${w.label}</div>`
      }), interactive: false
    }).addTo(map);
    pWpM.push(m);
  });
  updWpLine(sim);
  renderWps(sim);
}
