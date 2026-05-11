import { THREAT_COLORS } from '../core/config.js';

let sensorPageOpen = false;

export function initSensorPage() {
  window.toggleSensorPage = () => {
    sensorPageOpen = !sensorPageOpen;
    document.getElementById('sensorPage').style.display = sensorPageOpen ? 'block' : 'none';
    document.getElementById('sensorBtn').classList.toggle('active', sensorPageOpen);
  };
}

export function updateSensorPage(sim) {
  if (!sensorPageOpen || !sim.sensorData) return;

  const sd = sim.sensorData;

  // EO/IR
  const rangeEl = document.getElementById('eoirRange');
  if (rangeEl) rangeEl.textContent = `${(sd.eoirRange / 1000).toFixed(1)} km`;
  const cntEl = document.getElementById('eoirCount');
  if (cntEl) cntEl.textContent = sd.eoir.length;

  const eoirList = document.getElementById('eoirList');
  if (eoirList) {
    if (sd.eoir.length === 0) {
      eoirList.innerHTML = '<span style="color:#3a4a2a">-- no contacts --</span>';
    } else {
      eoirList.innerHTML = sd.eoir.map(c => {
        const confPct = (c.classConf * 100).toFixed(0);
        const confCol = c.classConf > 0.7 ? '#8ab45a' : c.classConf > 0.4 ? '#da4' : '#a44';
        return `<div class="eoir-row">
          <span style="color:${THREAT_COLORS[c.threat]}">${c.id}</span>
          <span>${c.type}</span>
          <span>${(c.dist / 1000).toFixed(1)}km</span>
          <span>${c.bearing.toFixed(0)}°</span>
          <span style="color:${confCol}">${confPct}%</span>
        </div>`;
      }).join('');
    }
  }

  // RWR
  drawRWR(sd.rwr);
  const rwrList = document.getElementById('rwrList');
  if (rwrList) {
    if (sd.rwr.length === 0) {
      rwrList.innerHTML = '<span style="color:#3a4a2a">-- no emitters --</span>';
    } else {
      rwrList.innerHTML = sd.rwr.map(r => {
        const stCol = r.samState === 'GUIDING' || r.samState === 'LAUNCH' ? '#f44' :
                       r.samState === 'TRACK' ? '#e44' : '#da4';
        const track = sd.emitterTracks?.find(t => t.id === r.id);
        const locStr = track?.localized
          ? `<span style="color:#8ab45a">LOC ${(track.confidence * 100).toFixed(0)}%</span>`
          : `<span style="color:#555">BEARING</span>`;
        return `<div class="rwr-contact" style="color:${stCol}">
          <b>${r.name}</b> ${locStr}
          <span style="float:right">${r.bearing.toFixed(0)}° ${(r.dist/1000).toFixed(1)}km</span><br>
          <span style="font-size:8px;color:#6a8a4a">${r.band}-band ${r.emitterType}</span>
          <span style="float:right"><span class="sig-bar" style="width:${r.signalStrength * 40}px;background:${stCol}"></span></span>
        </div>`;
      }).join('');
    }
  }

  // MLWS
  const mlwsList = document.getElementById('mlwsList');
  if (mlwsList) {
    if (sd.mlws.length === 0) {
      mlwsList.innerHTML = '<span style="color:#3a4a2a">-- clear --</span>';
    } else {
      mlwsList.innerHTML = sd.mlws.map(m =>
        `<div class="mlws-alert">🚀 MISSILE ${m.bearing.toFixed(0)}° — ${(m.dist/1000).toFixed(1)}km — TTI ${m.timeToImpact.toFixed(1)}s</div>`
      ).join('');
    }
  }

  // EW status
  if (sim.ewStatus) {
    const ew = sim.ewStatus;
    const respCol = { PASSIVE: '#4a5a3a', SOFT_KILL: '#da4', HARD_KILL: '#f44' };
    const modeEl = document.getElementById('ewMode');
    if (modeEl) modeEl.textContent = ew.responseMode;
    const respEl = document.getElementById('ewResp');
    if (respEl) { respEl.textContent = ew.currentResponse; respEl.style.color = respCol[ew.currentResponse] || '#4a5a3a'; }
    const jamEl = document.getElementById('ewJam');
    if (jamEl) { jamEl.textContent = ew.jammerActive ? 'ON' : 'OFF'; jamEl.style.color = ew.jammerActive ? '#da4' : '#555'; }
    const drfmEl = document.getElementById('ewDrfm');
    if (drfmEl) { drfmEl.textContent = ew.drfmActive ? 'ON' : 'OFF'; drfmEl.style.color = ew.drfmActive ? '#c8a' : '#555'; }
    const chaffEl = document.getElementById('ewChaff');
    if (chaffEl) chaffEl.textContent = `${ew.chaff}/${ew.chaffMax}`;
    const flareEl = document.getElementById('ewFlare');
    if (flareEl) flareEl.textContent = `${ew.flare}/${ew.flareMax}`;
    const chaffFill = document.getElementById('ewChaffFill');
    if (chaffFill) chaffFill.style.width = `${(ew.chaff / ew.chaffMax) * 100}%`;
    const flareFill = document.getElementById('ewFlareFill');
    if (flareFill) flareFill.style.width = `${(ew.flare / ew.flareMax) * 100}%`;
  }

  // Fused picture
  const fusedList = document.getElementById('fusedList');
  if (fusedList) {
    if (sd.fused.length === 0) {
      fusedList.innerHTML = '<span style="color:#3a4a2a">-- empty --</span>';
    } else {
      fusedList.innerHTML = sd.fused.map(f => {
        const col = f.type === 'MISSILE' ? '#f44' : THREAT_COLORS[f.threat] || '#6a8a4a';
        const locTag = f.localized ? ' <span style="color:#8ab45a;font-size:7px">LOC</span>' : '';
        const distStr = f.dist != null ? `${(f.dist/1000).toFixed(1)}km` : '---';
        return `<div class="eoir-row">
          <span style="color:${col}">${f.id || f.name}${locTag}</span>
          <span>${f.type}</span>
          <span>${distStr}</span>
          <span style="color:#4a5a3a">[${f.sensors.join('+')}]</span>
        </div>`;
      }).join('');
    }
  }
}

function drawRWR(contacts) {
  const cv = document.getElementById('rwrDisp');
  if (!cv) return;
  const ctx = cv.getContext('2d');
  const cx = 90, cy = 90, r = 80;

  ctx.clearRect(0, 0, 180, 180);

  // Background circles
  ctx.strokeStyle = '#1a2a12';
  ctx.lineWidth = 1;
  for (let i = 1; i <= 3; i++) {
    ctx.beginPath();
    ctx.arc(cx, cy, (r / 3) * i, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Cross hairs
  ctx.beginPath();
  ctx.moveTo(cx, cy - r); ctx.lineTo(cx, cy + r);
  ctx.moveTo(cx - r, cy); ctx.lineTo(cx + r, cy);
  ctx.stroke();

  // Cardinal labels
  ctx.fillStyle = '#4a5a3a';
  ctx.font = '8px "Share Tech Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText('N', cx, cy - r + 10);
  ctx.fillText('S', cx, cy + r - 4);
  ctx.fillText('E', cx + r - 6, cy + 3);
  ctx.fillText('W', cx - r + 6, cy + 3);

  // Plot contacts
  for (const c of contacts) {
    const bearRad = (c.bearing - 90) * Math.PI / 180; // -90 because 0° = North = up
    const distFactor = Math.min(c.dist / 25000, 1); // normalize to display radius
    const px = cx + Math.cos(bearRad) * r * distFactor;
    const py = cy + Math.sin(bearRad) * r * distFactor;

    // Color based on state
    const col = c.samState === 'GUIDING' || c.samState === 'LAUNCH' ? '#f44' :
                c.samState === 'TRACK' ? '#e44' : '#da4';

    // Symbol
    ctx.fillStyle = col;
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.5;

    // Diamond for SAM
    if (c.type === 'SAM') {
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(Math.PI / 4);
      ctx.fillRect(-4, -4, 8, 8);
      ctx.restore();
    } else {
      ctx.beginPath();
      ctx.arc(px, py, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Label
    ctx.fillStyle = col;
    ctx.font = '7px "Share Tech Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(c.emitterType, px, py + 12);

    // Signal strength ring (pulsing for TRACK/LAUNCH)
    if (c.samState === 'TRACK' || c.samState === 'LAUNCH' || c.samState === 'GUIDING') {
      ctx.strokeStyle = col;
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.arc(px, py, 8 + c.signalStrength * 4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  // Center (own aircraft)
  ctx.fillStyle = '#8ab45a';
  ctx.beginPath();
  ctx.moveTo(cx, cy - 5);
  ctx.lineTo(cx + 4, cy + 4);
  ctx.lineTo(cx - 4, cy + 4);
  ctx.closePath();
  ctx.fill();
}
