import * as THREE from 'three';
import { DEG, BASE, SAM_SITES } from '../core/config.js';
import { getCachedElev, batchElevation } from '../core/elevation.js';

const GRID = 25;
const SPACING = 200;
const ML = 111320;
const BASE_ELEV = 170;

let scene, camera, renderer;
let terrainMesh;
let uavGroup;
let samGroups = [];
let trailLine;
let active = false;
let elevTimer = 0;
let fetchTimer = 0;
let cLat = BASE.lat, cLng = BASE.lng;

export function init3D() {
  const canvas = document.getElementById('view3d');
  if (!canvas) return;

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x101a0c);
  scene.fog = new THREE.FogExp2(0x101a0c, 0.00008);

  camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 1, 15000);

  renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

  scene.add(new THREE.AmbientLight(0xaaccaa, 0.9));
  const sun = new THREE.DirectionalLight(0xffeedd, 1.0);
  sun.position.set(1000, 3000, 2000);
  scene.add(sun);
  scene.add(new THREE.HemisphereLight(0xaaccee, 0x886644, 0.4));

  _buildTerrain();
  _buildUAV();
  _buildSAMs();
  _buildTrail();

  window.addEventListener('resize', _resize);
}

function _buildTerrain() {
  const size = (GRID - 1) * SPACING;
  const geo = new THREE.PlaneGeometry(size, size, GRID - 1, GRID - 1);
  geo.rotateX(-Math.PI / 2);

  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, BASE_ELEV);

  terrainMesh = new THREE.Mesh(geo, new THREE.MeshPhongMaterial({
    color: 0x4a8a3a, emissive: 0x1a3a12, flatShading: true,
  }));
  scene.add(terrainMesh);

  const wireGeo = new THREE.PlaneGeometry(size, size, GRID - 1, GRID - 1);
  wireGeo.rotateX(-Math.PI / 2);
  const wire = new THREE.Mesh(wireGeo, new THREE.MeshBasicMaterial({
    color: 0x5a8a4a, wireframe: true, transparent: true, opacity: 0.15,
  }));
  terrainMesh.add(wire);
  terrainMesh.userData.wire = wire;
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

  const glowGeo = new THREE.SphereGeometry(1.5, 8, 8);
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xccff66, transparent: true, opacity: 0.7 });
  const glow = new THREE.Mesh(glowGeo, glowMat);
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

function _updateTerrain() {
  const pos = terrainMesh.geometry.attributes.position;
  const missing = [];

  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i);
    const lz = pos.getZ(i);
    const lat = cLat - lz / ML;
    const lng = cLng + lx / (ML * Math.cos(cLat * DEG));
    const e = getCachedElev(lat, lng);
    pos.setY(i, e ?? BASE_ELEV);
    if (e == null) missing.push({ lat, lng });
  }

  pos.needsUpdate = true;
  terrainMesh.geometry.computeVertexNormals();

  const wire = terrainMesh.userData.wire;
  if (wire) {
    const wp = wire.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) wp.setY(i, pos.getY(i));
    wp.needsUpdate = true;
  }

  return missing;
}

export function update3D(state, sim, dt) {
  if (!active || !renderer) return;

  cLat = state.lat;
  cLng = state.lng;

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
  if (elevTimer > 0.5) {
    elevTimer = 0;
    const missing = _updateTerrain();
    fetchTimer += 0.5;
    if (fetchTimer > 3 && missing.length > 0) {
      fetchTimer = 0;
      batchElevation(missing.slice(0, 60));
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
    canvas.style.display = '';
    mapEl.style.visibility = 'hidden';
    _resize();
    elevTimer = 10;
    fetchTimer = 10;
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
