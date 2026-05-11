import * as THREE from 'three';
import { DEG, BASE, SAM_SITES } from '../core/config.js';
import { getCachedElev, batchElevation } from '../core/elevation.js';

const TILE_ZOOM = 14;
const TILE_RANGE = 2;
const TILE_PX = 256;
const GRID_N = TILE_RANGE * 2 + 1;
const TEX_SIZE = GRID_N * TILE_PX;
const SEGMENTS = 64;
const ML = 111320;
const BASE_ELEV = 170;

let scene, camera, renderer;
let terrainMesh;
let tileCanvas, tileCtx, tileTex;
let uavGroup;
let samGroups = [];
let trailLine;
let active = false;
let elevTimer = 0;
let fetchTimer = 0;
let cLat = BASE.lat, cLng = BASE.lng;

let loadedTiles = {};
let centerTX = -1, centerTY = -1;

function _latToTile(lat, zoom) {
  const n = 1 << zoom;
  const r = lat * DEG;
  return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n);
}
function _lngToTile(lng, zoom) {
  return Math.floor((lng + 180) / 360 * (1 << zoom));
}
function _tileToLat(ty, zoom) {
  const n = 1 << zoom;
  return Math.atan(Math.sinh(Math.PI * (1 - 2 * ty / n))) / DEG;
}
function _tileToLng(tx, zoom) {
  return tx / (1 << zoom) * 360 - 180;
}

export function init3D() {
  const canvas = document.getElementById('view3d');
  if (!canvas) return;

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x6699CC);
  scene.fog = new THREE.Fog(0x8FAABB, 6000, 14000);

  camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 1, 20000);

  renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

  scene.add(new THREE.AmbientLight(0xffffff, 0.7));
  const sun = new THREE.DirectionalLight(0xffffff, 1.2);
  sun.position.set(2000, 5000, 3000);
  scene.add(sun);
  scene.add(new THREE.HemisphereLight(0x87CEEB, 0x8B7355, 0.3));

  tileCanvas = document.createElement('canvas');
  tileCanvas.width = TEX_SIZE;
  tileCanvas.height = TEX_SIZE;
  tileCtx = tileCanvas.getContext('2d');
  tileCtx.fillStyle = '#4a6a3a';
  tileCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  tileTex = new THREE.CanvasTexture(tileCanvas);
  tileTex.minFilter = THREE.LinearFilter;
  tileTex.magFilter = THREE.LinearFilter;

  _buildTerrain();
  _buildUAV();
  _buildSAMs();
  _buildTrail();

  window.addEventListener('resize', _resize);
}

function _buildTerrain() {
  const geo = new THREE.PlaneGeometry(8000, 8000, SEGMENTS, SEGMENTS);
  geo.rotateX(-Math.PI / 2);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, BASE_ELEV);

  terrainMesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: tileTex }));
  scene.add(terrainMesh);
}

function _buildUAV() {
  uavGroup = new THREE.Group();

  const fGeo = new THREE.CylinderGeometry(0.8, 0.5, 7, 6);
  fGeo.rotateX(Math.PI / 2);
  uavGroup.add(new THREE.Mesh(fGeo, new THREE.MeshPhongMaterial({
    color: 0xaabb88, emissive: 0x223311, flatShading: true,
  })));

  const wMat = new THREE.MeshPhongMaterial({ color: 0xd0ee90, emissive: 0x334422 });
  const wings = new THREE.Mesh(new THREE.BoxGeometry(14, 0.2, 2), wMat);
  wings.position.z = 0.3;
  uavGroup.add(wings);

  const tail = new THREE.Mesh(new THREE.BoxGeometry(4, 0.15, 1), wMat);
  tail.position.z = 3;
  uavGroup.add(tail);

  const vfin = new THREE.Mesh(new THREE.BoxGeometry(0.15, 2, 0.8), wMat);
  vfin.position.set(0, 1, 3);
  uavGroup.add(vfin);

  uavGroup.scale.set(3, 3, 3);

  const beacon = new THREE.PointLight(0xccff88, 3, 400);
  beacon.position.set(0, 3, 0);
  uavGroup.add(beacon);

  const glow = new THREE.Mesh(
    new THREE.SphereGeometry(1.5, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0xccff66, transparent: true, opacity: 0.7 })
  );
  glow.position.set(0, 2, 0);
  uavGroup.add(glow);

  scene.add(uavGroup);
}

function _buildSAMs() {
  for (const sam of SAM_SITES) {
    const col = sam.threat === 'HIGH' ? 0xee4444 : 0x44aa88;
    const g = new THREE.Group();

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(sam.r - 40, sam.r, 64).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false })
    );
    ring.position.y = 2;
    g.add(ring);

    const h = sam.altMax || 5000;
    g.add(new THREE.Mesh(
      new THREE.CylinderGeometry(sam.r, sam.r, h, 48, 1, true),
      new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.025, side: THREE.DoubleSide, depthWrite: false })
    )).position.y = h / 2;

    const marker = new THREE.Mesh(
      new THREE.ConeGeometry(80, 200, 4),
      new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.6 })
    );
    marker.position.y = 100;
    g.add(marker);

    g.userData = { lat: sam.lat, lng: sam.lng };
    scene.add(g);
    samGroups.push(g);
  }
}

function _buildTrail() {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(1800), 3));
  geo.setDrawRange(0, 0);
  trailLine = new THREE.Line(geo, new THREE.LineBasicMaterial({
    color: 0x8ab45a, transparent: true, opacity: 0.4,
  }));
  scene.add(trailLine);
}

function _toLocal(lat, lng) {
  return [
    (lng - cLng) * ML * Math.cos(cLat * DEG),
    -(lat - cLat) * ML,
  ];
}

function _loadTiles() {
  const cx = _lngToTile(cLng, TILE_ZOOM);
  const cy = _latToTile(cLat, TILE_ZOOM);

  if (cx === centerTX && cy === centerTY) return;
  centerTX = cx;
  centerTY = cy;

  tileCtx.fillStyle = '#4a6a3a';
  tileCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  const nwLat = _tileToLat(cy - TILE_RANGE, TILE_ZOOM);
  const nwLng = _tileToLng(cx - TILE_RANGE, TILE_ZOOM);
  const seLat = _tileToLat(cy + TILE_RANGE + 1, TILE_ZOOM);
  const seLng = _tileToLng(cx + TILE_RANGE + 1, TILE_ZOOM);

  const widthM = (seLng - nwLng) * ML * Math.cos(cLat * DEG);
  const heightM = (nwLat - seLat) * ML;

  terrainMesh.userData = { nwLat, nwLng, seLat, seLng, widthM, heightM };

  const newGeo = new THREE.PlaneGeometry(widthM, heightM, SEGMENTS, SEGMENTS);
  newGeo.rotateX(-Math.PI / 2);
  const p = newGeo.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, BASE_ELEV);

  terrainMesh.geometry.dispose();
  terrainMesh.geometry = newGeo;

  const prev = loadedTiles;
  const next = {};

  for (let dy = -TILE_RANGE; dy <= TILE_RANGE; dy++) {
    for (let dx = -TILE_RANGE; dx <= TILE_RANGE; dx++) {
      const tx = cx + dx;
      const ty = cy + dy;
      const key = `${tx},${ty}`;
      const px = (dx + TILE_RANGE) * TILE_PX;
      const py = (dy + TILE_RANGE) * TILE_PX;

      if (prev[key]?.img) {
        tileCtx.drawImage(prev[key].img, px, py, TILE_PX, TILE_PX);
        next[key] = prev[key];
        continue;
      }

      next[key] = true;
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        const cdx = tx - centerTX;
        const cdy = ty - centerTY;
        if (Math.abs(cdx) <= TILE_RANGE && Math.abs(cdy) <= TILE_RANGE) {
          tileCtx.drawImage(img, (cdx + TILE_RANGE) * TILE_PX, (cdy + TILE_RANGE) * TILE_PX, TILE_PX, TILE_PX);
          tileTex.needsUpdate = true;
        }
        loadedTiles[key] = { img };
      };
      img.src = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${TILE_ZOOM}/${ty}/${tx}`;
    }
  }

  loadedTiles = next;
  tileTex.needsUpdate = true;
}

function _updateTerrainElev() {
  const ud = terrainMesh.userData;
  if (!ud.nwLat) return null;

  const pos = terrainMesh.geometry.attributes.position;
  const missLats = [];
  const missLngs = [];

  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i);
    const lz = pos.getZ(i);

    const fX = lx / ud.widthM + 0.5;
    const fZ = lz / ud.heightM + 0.5;

    const lng = ud.nwLng + fX * (ud.seLng - ud.nwLng);
    const lat = ud.nwLat - fZ * (ud.nwLat - ud.seLat);

    const e = getCachedElev(lat, lng);
    pos.setY(i, e ?? BASE_ELEV);
    if (e == null) { missLats.push(lat); missLngs.push(lng); }
  }

  pos.needsUpdate = true;
  terrainMesh.geometry.computeVertexNormals();
  return { missLats, missLngs };
}

export function update3D(state, sim, dt) {
  if (!active || !renderer) return;

  cLat = state.lat;
  cLng = state.lng;

  _loadTiles();

  if (terrainMesh.userData.nwLat) {
    const ud = terrainMesh.userData;
    const midLat = (ud.nwLat + ud.seLat) / 2;
    const midLng = (ud.nwLng + ud.seLng) / 2;
    const [ox, oz] = _toLocal(midLat, midLng);
    terrainMesh.position.set(ox, 0, oz);
  }

  uavGroup.position.set(0, state.altASL, 0);
  uavGroup.rotation.order = 'YXZ';
  uavGroup.rotation.y = -state.heading * DEG;
  uavGroup.rotation.x = state.pitch * DEG;
  uavGroup.rotation.z = -state.bank * DEG;

  for (const g of samGroups) {
    const [x, z] = _toLocal(g.userData.lat, g.userData.lng);
    g.position.set(x, getCachedElev(g.userData.lat, g.userData.lng) ?? BASE_ELEV, z);
  }

  if (sim.trail.length > 1) {
    const tp = trailLine.geometry.attributes.position;
    const n = Math.min(sim.trail.length, 600);
    for (let i = 0; i < n; i++) {
      const [x, z] = _toLocal(sim.trail[i][0], sim.trail[i][1]);
      tp.setXYZ(i, x, state.altASL - 3, z);
    }
    trailLine.geometry.setDrawRange(0, n);
    tp.needsUpdate = true;
  }

  elevTimer += dt;
  if (elevTimer > 1.0) {
    elevTimer = 0;
    const result = _updateTerrainElev();
    if (result) {
      fetchTimer += 1.0;
      if (fetchTimer > 5 && result.missLats.length > 0) {
        fetchTimer = 0;
        batchElevation(result.missLats.slice(0, 40), result.missLngs.slice(0, 40));
      }
    }
  }

  const hRad = state.heading * DEG;
  const camDist = 150;
  const camH = 55;
  camera.position.set(
    -Math.sin(hRad) * camDist,
    state.altASL + camH,
    Math.cos(hRad) * camDist,
  );
  camera.lookAt(0, state.altASL - 10, 0);

  renderer.render(scene, camera);
}

export function setActive(v) {
  active = v;
  const canvas = document.getElementById('view3d');
  const mapEl = document.getElementById('map');
  if (v) {
    canvas.style.display = 'block';
    mapEl.style.visibility = 'hidden';
    _resize();
    elevTimer = 10;
    fetchTimer = 10;
    centerTX = -1;
    centerTY = -1;
  } else {
    canvas.style.display = 'none';
    mapEl.style.visibility = '';
  }
}

export function isActive() { return active; }

function _resize() {
  if (!renderer) return;
  const w = window.innerWidth, h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
}
