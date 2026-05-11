import { DEG, BASE, ML, MLn, SAM_SITES, THREAT_COLORS } from '../core/config.js';

let map, cLy = 'topo';
const lys = {};
let dMark, sCone, tLine, wLine;
let tMarkers = [];
let missileMarkers = [];
let fleetMarkers = {};
let fleetTrails = {};

// Emitter visualization (RWR triangulation)
let rwrBearingLines = [];
let emitterCircles = {};
let emitterLabels = {};

const SAM_STATE_COLORS = {
  IDLE: '#555', SEARCH: '#da4', TRACK: '#e44',
  LAUNCH: '#f44', GUIDING: '#f22', COOLDOWN: '#555',
};

export function initMap() {
  map = L.map('map', {
    center: [BASE.lat, BASE.lng], zoom: 13,
    zoomControl: false, attributionControl: false, keyboard: false
  });

  lys.topo = L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', { maxZoom: 17, opacity: .85 });
  lys.sat = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 18, opacity: .9 });
  lys.dark = L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', { maxZoom: 19, opacity: .9 });
  lys.topo.addTo(map);

  let last2dLy = 'topo';
  document.querySelectorAll('.lb').forEach(b => b.addEventListener('click', () => {
    const l = b.dataset.ly;
    if (l === cLy) return;
    if (l === '3d') {
      window.dispatchEvent(new CustomEvent('view-mode', { detail: '3d' }));
    } else {
      if (cLy === '3d') {
        window.dispatchEvent(new CustomEvent('view-mode', { detail: '2d' }));
      }
      if (last2dLy !== l) {
        map.removeLayer(lys[last2dLy]);
        lys[l].addTo(map);
        last2dLy = l;
      }
    }
    cLy = l;
    document.querySelectorAll('.lb').forEach(x => x.classList.remove('a'));
    b.classList.add('a');
  }));

  // Runway
  const rR = BASE.rwyHdg * DEG;
  const rE1 = { lat: BASE.lat - (Math.cos(rR) * 400) / ML, lng: BASE.lng + (Math.sin(rR) * 400) / MLn };
  const rE2 = { lat: BASE.lat + (Math.cos(rR) * 400) / ML, lng: BASE.lng - (Math.sin(rR) * 400) / MLn };
  L.polyline([[rE1.lat, rE1.lng], [rE2.lat, rE2.lng]], { color: '#aaa', weight: 6, opacity: .5 }).addTo(map);
  L.polyline([[rE1.lat, rE1.lng], [rE2.lat, rE2.lng]], { color: '#fff', weight: 1, opacity: .3, dashArray: '10 8' }).addTo(map);
  L.marker([BASE.lat, BASE.lng], {
    icon: L.divIcon({
      className: '', iconSize: [60, 14], iconAnchor: [30, 7],
      html: `<div style="color:#8ab45a;font:bold 8px 'Share Tech Mono',monospace;text-align:center;text-shadow:0 0 3px #000">LHZA 16/34</div>`
    }), interactive: false
  }).addTo(map);

  // Drone marker
  const droneIcon = L.divIcon({
    className: '', iconSize: [32, 32], iconAnchor: [16, 16],
    html: `<svg width="32" height="32" viewBox="-16 -16 32 32" style="filter:drop-shadow(0 0 4px rgba(140,200,80,.5))">
      <g id="dRot"><polygon points="0,-12 14,8 10,5 0,7 -10,5 -14,8" fill="#c8e890" stroke="#8ab45a" stroke-width="1"/><circle r="2" fill="#fff"/></g></svg>`
  });
  dMark = L.marker([BASE.lat, BASE.lng], { icon: droneIcon, interactive: false, zIndexOffset: 1000 }).addTo(map);
  sCone = L.polygon([], { color: 'rgba(60,120,160,.35)', fillColor: 'rgba(60,120,160,.08)', weight: 1, interactive: false }).addTo(map);
  tLine = L.polyline([], { color: 'rgba(100,160,70,.3)', weight: 2, interactive: false }).addTo(map);
  wLine = L.polyline([], { color: 'rgba(120,180,80,.25)', weight: 1.5, dashArray: '8 5', interactive: false }).addTo(map);

  return { map, rE1 };
}

export function initTargetMarkers(targets) {
  tMarkers = targets.map(t =>
    L.circleMarker([t.lat, t.lng], {
      radius: 5, color: THREAT_COLORS[t.threat], fillColor: THREAT_COLORS[t.threat],
      fillOpacity: 0, opacity: 0, weight: 2, interactive: false
    }).addTo(map)
  );
}

export function updateMapVis(state, sim) {
  dMark.setLatLng([state.lat, state.lng]);
  const r = document.getElementById('dRot');
  if (r) r.setAttribute('transform', `rotate(${state.heading})`);
  map.panTo([state.lat, state.lng], { animate: false });

  // Sensor cone
  if (sim.sensorData?.footprint?.length > 0) {
    sCone.setLatLngs(sim.sensorData.footprint);
  } else {
    const hf = 25;
    const pts = [[state.lat, state.lng]];
    for (let i = state.heading - hf; i <= state.heading + hf; i += 3) {
      const r2 = i * DEG;
      pts.push([state.lat + (Math.cos(r2) * 2500) / ML, state.lng + (Math.sin(r2) * 2500) / MLn]);
    }
    pts.push([state.lat, state.lng]);
    sCone.setLatLngs(pts);
  }
  tLine.setLatLngs(sim.trail);

  // WP line
  if (sim.waypoints.length > 0) {
    const c = [[state.lat, state.lng]];
    const s = sim.wpIdx || 0;
    for (let i = s; i < sim.waypoints.length; i++) c.push([sim.waypoints[i].lat, sim.waypoints[i].lng]);
    if (sim.phase === 'RTB' || sim.phase === 'APPROACH') c.push([BASE.lat, BASE.lng]);
    wLine.setLatLngs(c);
  }

  // Missile markers (from SAM status, independent of localization)
  missileMarkers.forEach(m => map.removeLayer(m));
  missileMarkers = [];
  if (sim.samStatus) {
    for (const ss of sim.samStatus) {
      if (ss.missileInFlight) {
        const m = ss.missileInFlight;
        const mMark = L.circleMarker([m.lat, m.lng], {
          radius: 4, color: '#f44', fillColor: '#f44', fillOpacity: 1, weight: 2, interactive: false
        }).addTo(map);
        missileMarkers.push(mMark);
      }
    }
  }

  // Target markers
  for (let i = 0; i < sim.targets.length; i++) {
    const t = sim.targets[i];
    if (!tMarkers[i]) continue;
    tMarkers[i].setLatLng([t.lat, t.lng]);
    const al = t.detected ? .9 : (sim.missionTime - t.lastSeen < 5 ? .3 : 0);
    tMarkers[i].setStyle({
      fillOpacity: al, opacity: al,
      color: t.id === sim.trackedTgt ? '#fff' : THREAT_COLORS[t.threat]
    });
  }
}

// RWR emitter visualization: bearing lines + localized SAM circles
export function updateEmitterVis(emitterTracks, rwrContacts, state, samStatus) {
  // Clear old bearing lines
  rwrBearingLines.forEach(l => map.removeLayer(l));
  rwrBearingLines = [];

  const now = performance.now();

  for (const track of emitterTracks) {
    const samIdx = parseInt(track.id.split('-')[1]);
    const ss = samStatus?.[samIdx];
    const stateCol = SAM_STATE_COLORS[track.samState] || '#da4';
    const threatCol = THREAT_COLORS[track.threat] || '#da4';

    // Bearing line from drone toward emitter
    if (track.bearing != null) {
      const bear = track.bearing * DEG;
      const lineLen = track.localized ? 0 : 12000;
      if (lineLen > 0) {
        const endLat = state.lat + (Math.cos(bear) * lineLen) / ML;
        const endLng = state.lng + (Math.sin(bear) * lineLen) / MLn;
        const line = L.polyline(
          [[state.lat, state.lng], [endLat, endLng]],
          { color: stateCol, weight: 1, opacity: 0.5, dashArray: '6 4', interactive: false }
        ).addTo(map);
        rwrBearingLines.push(line);
      }
    }

    // Localized emitter: show engagement circle + label
    if (track.localized) {
      const confOpacity = 0.04 + track.confidence * 0.08;
      const col = ss ? (SAM_STATE_COLORS[ss.state] || threatCol) : threatCol;
      const weight = (ss?.state === 'TRACK' || ss?.state === 'GUIDING' || ss?.state === 'LAUNCH') ? 2.5 : 1.5;

      if (!emitterCircles[track.id]) {
        emitterCircles[track.id] = L.circle(
          [track.estimatedLat, track.estimatedLng],
          {
            radius: track.range, color: col, fillColor: col,
            fillOpacity: confOpacity, weight, dashArray: '6 4', interactive: false,
          }
        ).addTo(map);
        emitterLabels[track.id] = L.marker(
          [track.estimatedLat, track.estimatedLng],
          {
            icon: L.divIcon({
              className: '', iconSize: [90, 26], iconAnchor: [45, 13],
              html: `<div class="em-lbl" style="color:${col};font:8px 'Share Tech Mono',monospace;text-align:center;text-shadow:0 0 3px #000">
                <span class="em-name">▲ ${track.name}</span><br>
                <span class="em-st" style="font-size:7px">${track.samState || ''}</span>
                <span class="em-conf" style="font-size:7px;opacity:.5;margin-left:3px">LOC ${(track.confidence * 100).toFixed(0)}%</span>
              </div>`
            }),
            interactive: false,
          }
        ).addTo(map);
      }

      // Update position as triangulation improves
      emitterCircles[track.id].setLatLng([track.estimatedLat, track.estimatedLng]);
      emitterCircles[track.id].setStyle({ color: col, fillColor: col, fillOpacity: confOpacity, weight });
      emitterLabels[track.id].setLatLng([track.estimatedLat, track.estimatedLng]);

      // Update label text
      const lblEl = emitterLabels[track.id].getElement();
      if (lblEl) {
        const stEl = lblEl.querySelector('.em-st');
        const confEl = lblEl.querySelector('.em-conf');
        const nameEl = lblEl.querySelector('.em-name');
        if (stEl) { stEl.textContent = ss?.state || ''; stEl.style.color = col; }
        if (confEl) confEl.textContent = `LOC ${(track.confidence * 100).toFixed(0)}%`;
        if (nameEl) nameEl.style.color = col;
      }
    }
  }

  // Clean up circles for tracks that disappeared
  for (const id of Object.keys(emitterCircles)) {
    if (!emitterTracks.find(t => t.id === id)) {
      map.removeLayer(emitterCircles[id]);
      map.removeLayer(emitterLabels[id]);
      delete emitterCircles[id];
      delete emitterLabels[id];
    }
  }
}

export function updateFleetVis(fleet) {
  const activeIdx = fleet.activeIdx;
  for (let i = 0; i < fleet.units.length; i++) {
    if (i === activeIdx) {
      if (fleetMarkers[i]) { map.removeLayer(fleetMarkers[i]); delete fleetMarkers[i]; }
      if (fleetTrails[i]) { map.removeLayer(fleetTrails[i]); delete fleetTrails[i]; }
      continue;
    }

    const unit = fleet.units[i];
    const st = unit.uav.state;
    const color = unit.color;

    if (unit.sim.phase === 'PLANNING') continue;

    if (!fleetMarkers[i]) {
      const icon = L.divIcon({
        className: '', iconSize: [24, 24], iconAnchor: [12, 12],
        html: `<svg width="24" height="24" viewBox="-12 -12 24 24" style="filter:drop-shadow(0 0 3px ${color})">
          <g class="fRot${i}"><polygon points="0,-9 10,6 7,4 0,5 -7,4 -10,6" fill="${color}" stroke="${color}" stroke-width="0.5" opacity="0.8"/><circle r="1.5" fill="#fff"/></g></svg>`
      });
      fleetMarkers[i] = L.marker([st.lat, st.lng], { icon, interactive: false, zIndexOffset: 900 }).addTo(map);
    } else {
      fleetMarkers[i].setLatLng([st.lat, st.lng]);
    }

    const rotEl = fleetMarkers[i].getElement()?.querySelector(`.fRot${i}`);
    if (rotEl) rotEl.setAttribute('transform', `rotate(${st.heading})`);

    if (!fleetTrails[i]) {
      fleetTrails[i] = L.polyline([], { color: color, weight: 1.5, opacity: 0.4, interactive: false }).addTo(map);
    }
    fleetTrails[i].setLatLngs(unit.sim.trail);
  }

  for (const key of Object.keys(fleetMarkers)) {
    if (parseInt(key) >= fleet.units.length) {
      map.removeLayer(fleetMarkers[key]);
      delete fleetMarkers[key];
      if (fleetTrails[key]) { map.removeLayer(fleetTrails[key]); delete fleetTrails[key]; }
    }
  }
}

export function getMap() { return map; }
export function getWpLine() { return wLine; }
export function setView(lat, lng, zoom) { map.setView([lat, lng], zoom); }
