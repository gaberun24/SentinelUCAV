const STORAGE_KEY = 'sentinel_elev';
const MAX_ENTRIES = 8000;
const MIN_API_GAP = 600;

const cache = new Map();
let lastApi = 0;
let gndElev = 170;

function _k(lat, lng) { return `${lat.toFixed(4)},${lng.toFixed(4)}`; }

// Load from localStorage
try {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw) {
    const arr = JSON.parse(raw);
    for (const [k, v] of arr) cache.set(k, v);
  }
} catch (e) { /* ignore */ }

function _persist() {
  try {
    const entries = [...cache.entries()];
    if (entries.length > MAX_ENTRIES) entries.splice(0, entries.length - MAX_ENTRIES);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch (e) { /* quota */ }
}

export function getGndElev() { return gndElev; }
export function setGndElev(v) { gndElev = v; }

export function getCachedElev(lat, lng) {
  return cache.get(_k(lat, lng)) ?? null;
}

export async function fetchElevation(lat, lng) {
  const k = _k(lat, lng);
  if (cache.has(k)) { gndElev = cache.get(k); return gndElev; }
  if (Date.now() - lastApi < MIN_API_GAP) return gndElev;
  lastApi = Date.now();
  try {
    const r = await fetch(`https://api.open-meteo.com/v1/elevation?latitude=${lat.toFixed(5)}&longitude=${lng.toFixed(5)}`);
    const d = await r.json();
    if (d.elevation?.[0] != null) {
      cache.set(k, d.elevation[0]);
      gndElev = d.elevation[0];
      _persist();
      return gndElev;
    }
  } catch (e) { /* silent */ }
  return gndElev;
}

export async function batchElevation(lats, lngs) {
  const results = new Array(lats.length).fill(null);
  const missIdx = [];
  const missLat = [];
  const missLng = [];

  for (let i = 0; i < lats.length; i++) {
    const k = _k(lats[i], lngs[i]);
    if (cache.has(k)) {
      results[i] = cache.get(k);
    } else {
      missIdx.push(i);
      missLat.push(lats[i]);
      missLng.push(lngs[i]);
    }
  }

  if (missLat.length === 0) return results;

  if (Date.now() - lastApi < MIN_API_GAP) return results;
  lastApi = Date.now();

  try {
    const url = `https://api.open-meteo.com/v1/elevation?latitude=${missLat.map(l => l.toFixed(5)).join(',')}&longitude=${missLng.map(l => l.toFixed(5)).join(',')}`;
    const r = await fetch(url);
    const d = await r.json();
    if (d.elevation?.length === missLat.length) {
      for (let i = 0; i < missIdx.length; i++) {
        const elev = d.elevation[i];
        cache.set(_k(missLat[i], missLng[i]), elev);
        results[missIdx[i]] = elev;
      }
      _persist();
    }
  } catch (e) { /* silent */ }

  return results;
}
