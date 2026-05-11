import { DEG, TAU } from '../core/config.js';

export function drawCompass(heading) {
  const cv = document.getElementById('compCv'), c = cv.getContext('2d'), cx = 36, cy = 36, r = 30;
  c.clearRect(0, 0, 72, 72);
  c.globalAlpha = .75;
  c.beginPath(); c.arc(cx, cy, r, 0, TAU); c.fillStyle = 'rgba(8,12,6,.85)'; c.fill();
  c.strokeStyle = '#2a3a1a'; c.lineWidth = 1; c.stroke();
  c.save(); c.translate(cx, cy); c.rotate(-heading * DEG);
  ['N', 'E', 'S', 'W'].forEach((d, i) => {
    const a = i * 90 * DEG;
    c.fillStyle = i === 0 ? '#e44' : '#4a6a3a';
    c.font = 'bold 9px "Share Tech Mono",monospace';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(d, Math.sin(a) * (r - 9), -Math.cos(a) * (r - 9));
  });
  for (let i = 0; i < 36; i++) {
    const a = i * 10 * DEG, inn = i % 9 === 0 ? r - 14 : r - 5;
    c.beginPath();
    c.moveTo(Math.sin(a) * inn, -Math.cos(a) * inn);
    c.lineTo(Math.sin(a) * (r - 2), -Math.cos(a) * (r - 2));
    c.strokeStyle = i % 9 === 0 ? '#6a8a4a' : '#2a3a1a';
    c.lineWidth = i % 9 === 0 ? 1.5 : .5;
    c.stroke();
  }
  c.restore();
  c.beginPath();
  c.moveTo(cx, cy - r + 1); c.lineTo(cx - 3, cy - r - 5); c.lineTo(cx + 3, cy - r - 5);
  c.closePath(); c.fillStyle = '#8ab45a'; c.fill();
  c.globalAlpha = 1;
}

export function drawADI(bank, pitch) {
  const cv = document.getElementById('adiCv'), c = cv.getContext('2d'), W = 140, H = 140, cx = 70, cy = 70;
  c.clearRect(0, 0, W, H);
  c.save(); c.translate(cx, cy); c.rotate(-bank * DEG);
  const pitchOff = pitch * 3;
  c.fillStyle = '#1a2a3a'; c.fillRect(-100, -100 + pitchOff, 200, 100);
  c.fillStyle = '#2a1a0a'; c.fillRect(-100, 0 + pitchOff, 200, 100);
  c.strokeStyle = '#fff'; c.lineWidth = 1;
  c.beginPath(); c.moveTo(-80, pitchOff); c.lineTo(80, pitchOff); c.stroke();
  for (let p = -20; p <= 20; p += 5) {
    if (p === 0) continue;
    const y = pitchOff - p * 3, w = p % 10 === 0 ? 30 : 15;
    c.beginPath(); c.moveTo(-w, y); c.lineTo(w, y);
    c.strokeStyle = 'rgba(255,255,255,.4)'; c.lineWidth = .5; c.stroke();
    if (p % 10 === 0) {
      c.fillStyle = 'rgba(255,255,255,.5)';
      c.font = '7px "Share Tech Mono"';
      c.textAlign = 'right';
      c.fillText(`${p}`, -(w + 3), y + 3);
    }
  }
  c.restore();
  c.strokeStyle = '#aada6a'; c.lineWidth = 2;
  c.beginPath();
  c.moveTo(cx - 30, cy); c.lineTo(cx - 10, cy); c.lineTo(cx, cy + 6);
  c.lineTo(cx + 10, cy); c.lineTo(cx + 30, cy); c.stroke();
  c.beginPath(); c.arc(cx, cy, 69, 0, TAU); c.strokeStyle = '#2a3a1a'; c.lineWidth = 1; c.stroke();
  c.save(); c.translate(cx, cy);
  for (let i = -60; i <= 60; i += 10) {
    const a = (i - 90) * DEG, inner = i % 30 === 0 ? 61 : 65;
    c.beginPath();
    c.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
    c.lineTo(Math.cos(a) * 69, Math.sin(a) * 69);
    c.strokeStyle = i === 0 ? '#e44' : Math.abs(i) > 45 ? '#da4' : '#4a6a3a';
    c.lineWidth = i % 30 === 0 ? 1.5 : .5;
    c.stroke();
  }
  c.restore();
}

export function drawWind(wind) {
  const cv = document.getElementById('windCv'), c = cv.getContext('2d');
  c.clearRect(0, 0, 72, 72);
  c.globalAlpha = .75;
  c.fillStyle = 'rgba(8,12,6,.85)'; c.fillRect(0, 0, 72, 72);
  c.strokeStyle = '#2a3a1a'; c.strokeRect(0, 0, 72, 72);
  const cx = 36, cy = 40;
  const wRad = wind.dir * DEG;
  c.save(); c.translate(cx, cy); c.rotate(wRad);
  c.beginPath(); c.moveTo(0, -20); c.lineTo(0, 18);
  c.strokeStyle = '#4a8a9a'; c.lineWidth = 2; c.stroke();
  c.beginPath(); c.moveTo(0, -20); c.lineTo(-5, -13); c.lineTo(5, -13);
  c.closePath(); c.fillStyle = '#4a8a9a'; c.fill();
  c.restore();
  c.fillStyle = '#4a7a8a'; c.font = '8px "Share Tech Mono",monospace';
  c.textAlign = 'center';
  c.fillText(`${wind.dir}°/${wind.spd}m/s`, 36, 10);
  c.fillStyle = '#3a5a4a'; c.fillText('WIND', 36, 70);
  c.globalAlpha = 1;
}

export function drawElevation(elevHist) {
  const cv = document.getElementById('elCv'), p = document.getElementById('elBox');
  if (!p) return;
  cv.width = p.clientWidth; cv.height = p.clientHeight;
  const c = cv.getContext('2d'), W = cv.width, H = cv.height, h = elevHist;
  if (h.length < 2) return;
  c.clearRect(0, 0, W, H);
  const mx = Math.max(...h.map(x => x.d), 300), mn = Math.min(...h.map(x => x.g), 0), rng = mx - mn + 50;
  c.beginPath(); c.moveTo(0, H);
  for (let i = 0; i < h.length; i++) c.lineTo((i / (h.length - 1)) * W, H - ((h[i].g - mn) / rng) * H);
  c.lineTo(W, H); c.closePath(); c.fillStyle = 'rgba(40,60,30,.5)'; c.fill();
  c.beginPath();
  for (let i = 0; i < h.length; i++) {
    const x = (i / (h.length - 1)) * W, y = H - ((h[i].g - mn) / rng) * H;
    i === 0 ? c.moveTo(x, y) : c.lineTo(x, y);
  }
  c.strokeStyle = '#4a6a3a'; c.lineWidth = 1; c.stroke();
  c.beginPath();
  for (let i = 0; i < h.length; i++) {
    const x = (i / (h.length - 1)) * W, y = H - ((h[i].d - mn) / rng) * H;
    i === 0 ? c.moveTo(x, y) : c.lineTo(x, y);
  }
  c.strokeStyle = '#8ab45a'; c.lineWidth = 1.5; c.stroke();
}
