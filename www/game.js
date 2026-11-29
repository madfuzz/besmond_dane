// Besmond Dane — throw basketballs at strangers in a randomly generated city.
import * as THREE from './lib/three.module.js';
import * as CANNON from './lib/cannon-es.js';

/* ============================== utilities ============================== */
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
let rng = Math.random;
const rand = () => rng();
const R = (a, b) => a + (b - a) * rand();
const RI = (a, b) => Math.floor(a + (b - a + 1) * rand());
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const $ = (s) => document.querySelector(s);
function loadPref(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } }
function savePref(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage blocked */ } }

const V3 = THREE.Vector3;
const _a = new V3(), _b = new V3(), _c = new V3(), _q = new THREE.Quaternion();

/* ============================== renderer / scene ============================== */
const canvas = $('#game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(65, 1, 0.1, 500);
const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -38, right: 38, top: 38, bottom: -38, near: 1, far: 180 });
sun.shadow.bias = -0.0006;
scene.add(sun, sun.target);

let quality = loadPref('hh_quality', 'high');
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.fov = w < h ? 78 : 65;
  camera.updateProjectionMatrix();
}
function applyQuality() {
  const hi = quality === 'high';
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, hi ? 1.75 : 1));
  renderer.shadowMap.enabled = hi;
  sun.castShadow = hi;
  scene.traverse((o) => { if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => (m.needsUpdate = true)); });
  resize();
}
window.addEventListener('resize', resize);

/* ============================== physics ============================== */
const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.82, 0) });
world.broadphase = new CANNON.SAPBroadphase(world);
world.solver.iterations = 12;
world.allowSleep = true;
const mStatic = new CANNON.Material('static'), mBall = new CANNON.Material('ball'), mRag = new CANNON.Material('rag');
world.addContactMaterial(new CANNON.ContactMaterial(mStatic, mBall, { friction: 0.4, restitution: 0.74 }));
world.addContactMaterial(new CANNON.ContactMaterial(mStatic, mRag, { friction: 0.8, restitution: 0.12 }));
world.addContactMaterial(new CANNON.ContactMaterial(mBall, mRag, { friction: 0.3, restitution: 0.55 }));
world.addContactMaterial(new CANNON.ContactMaterial(mBall, mBall, { friction: 0.3, restitution: 0.7 }));
const G_STATIC = 1, G_BALL = 2, G_RAG = 4;
const groundBody = new CANNON.Body({ type: CANNON.Body.STATIC, material: mStatic, collisionFilterGroup: G_STATIC, collisionFilterMask: G_BALL | G_RAG });
groundBody.addShape(new CANNON.Plane());
groundBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
world.addBody(groundBody);

/* ============================== caches ============================== */
const matCache = new Map();
function lam(color, opts) {
  const key = color + (opts ? JSON.stringify(opts) : '');
  let m = matCache.get(key);
  if (!m) { m = new THREE.MeshLambertMaterial({ color, ...(opts || {}) }); matCache.set(key, m); }
  return m;
}
const basicCache = new Map();
function basic(color) {
  let m = basicCache.get(color);
  if (!m) { m = new THREE.MeshBasicMaterial({ color }); basicCache.set(color, m); }
  return m;
}
const geoCache = new Map();
function boxGeo(w, h, d) {
  const k = `${w.toFixed(3)}|${h.toFixed(3)}|${d.toFixed(3)}`;
  let g = geoCache.get(k);
  if (!g) { g = new THREE.BoxGeometry(w, h, d); g.userData.shared = true; geoCache.set(k, g); }
  return g;
}
function mesh(geo, mat, shadow = true) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = shadow; m.receiveShadow = shadow;
  return m;
}

/* ============================== textures ============================== */
function canvasTex(w, h, draw, repeat = false) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  t.anisotropy = 4;
  return t;
}
const ballTex = canvasTex(256, 128, (g, w, h) => {
  g.fillStyle = '#e4651d'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 2200; i++) { g.fillStyle = `rgba(80,20,0,${Math.random() * 0.18})`; g.fillRect(Math.random() * w, Math.random() * h, 1.5, 1.5); }
  g.strokeStyle = '#1b0b02'; g.lineWidth = 4;
  g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke();
  [w * 0.25, w * 0.75].forEach((x) => { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); });
  [0, w / 2].forEach((cx) => {
    g.beginPath();
    for (let y = 0; y <= h; y += 2) { const x = cx + Math.cos((y / h) * Math.PI * 2) * w * 0.11 + w * 0.0; y === 0 ? g.moveTo(x, y) : g.lineTo(x, y); }
    g.stroke();
    if (cx === 0) { g.beginPath(); for (let y = 0; y <= h; y += 2) { const x = w + Math.cos((y / h) * Math.PI * 2) * w * 0.11; y === 0 ? g.moveTo(x, y) : g.lineTo(x, y); } g.stroke(); }
  });
});
function windowTextures(theme) {
  const cols = 4, rows = 4, S = 256, cell = S / cols;
  const glass = theme.night ? ['#2a3550', '#1e2742'] : ['#7d93a8', '#8ea7bd', '#6c8499'];
  const map = canvasTex(S, S, (g) => {
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, S, S);
    g.fillStyle = 'rgba(0,0,0,0.06)';
    for (let r = 0; r < rows; r++) g.fillRect(0, r * cell + cell - 6, S, 6);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      g.fillStyle = pick(glass);
      g.fillRect(c * cell + cell * 0.18, r * cell + cell * 0.2, cell * 0.64, cell * 0.55);
      g.fillStyle = 'rgba(255,255,255,0.25)';
      g.fillRect(c * cell + cell * 0.18, r * cell + cell * 0.2, cell * 0.64, 4);
    }
  }, true);
  let emissive = null;
  if (theme.night) {
    const lit = ['#ffd27a', '#ffb347', '#ff7ad9', '#7af0ff', '#fff2b8'];
    emissive = canvasTex(S, S, (g) => {
      g.fillStyle = '#000'; g.fillRect(0, 0, S, S);
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        if (Math.random() < 0.42) { g.fillStyle = pick(lit); g.fillRect(c * cell + cell * 0.18, r * cell + cell * 0.2, cell * 0.64, cell * 0.55); }
      }
    }, true);
  }
  return { map, emissive };
}
function courtTexture(theme) {
  return canvasTex(512, 280, (g, w, h) => {
    g.fillStyle = theme.night ? '#2f6b8f' : '#3f8fc0'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#d8733a'; g.fillRect(14, 14, w - 28, h - 28);
    g.strokeStyle = '#ffffff'; g.lineWidth = 4;
    g.strokeRect(14, 14, w - 28, h - 28);
    g.beginPath(); g.moveTo(w / 2, 14); g.lineTo(w / 2, h - 14); g.stroke();
    g.beginPath(); g.arc(w / 2, h / 2, 34, 0, Math.PI * 2); g.stroke();
    [[14, 1], [w - 14, -1]].forEach(([x, s]) => {
      g.fillStyle = '#b64a2a'; g.fillRect(s > 0 ? x : x - 90, h / 2 - 32, 90, 64);
      g.strokeRect(s > 0 ? x : x - 90, h / 2 - 32, 90, 64);
      g.beginPath(); g.arc(x + s * 90, h / 2, 32, -Math.PI / 2, Math.PI / 2, s < 0); g.stroke();
      g.beginPath(); g.arc(x + s * 8, h / 2, 118, -Math.PI / 2 * 0.92, Math.PI / 2 * 0.92, s < 0); g.stroke();
    });
  });
}
function skyTexture(top, bottom) {
  return canvasTex(4, 256, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#' + top.toString(16).padStart(6, '0'));
    gr.addColorStop(0.62, '#' + bottom.toString(16).padStart(6, '0'));
    gr.addColorStop(1, '#' + bottom.toString(16).padStart(6, '0'));
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
}

/* ============================== themes ============================== */
const THEMES = [
  { name: 'Palm Coast', sky: 0x5fb8ff, horizon: 0xd6f0ff, hemiSky: 0xe4f5ff, hemiGround: 0x7a6a55, hemiI: 1.05, sunC: 0xfff0d6, sunI: 1.75, sunDir: [0.5, 1, 0.35],
    road: 0x41444c, walk: 0xe7d8bf, grass: 0x6cc24c, bld: [0xf7a8c4, 0x8fe0d4, 0xfff0b0, 0xf6f6f6, 0xf5c48e, 0xb3c8ff], h: [6, 26], tree: 'palm' },
  { name: 'Sunset Boulevard', sky: 0xff7a5c, horizon: 0xffcf8f, hemiSky: 0xffd6b0, hemiGround: 0x5a3b4a, hemiI: 0.95, sunC: 0xffa66b, sunI: 1.6, sunDir: [1, 0.35, 0.15],
    road: 0x3d3a44, walk: 0xd9c2ad, grass: 0x7fb04a, bld: [0xe8d5c4, 0xcf8f7b, 0x9a7f9f, 0xf2b880, 0xffe0c2, 0xb0c4c8], h: [8, 34], tree: 'palm' },
  { name: 'Downtown', sky: 0x86b4dc, horizon: 0xdbe5ec, hemiSky: 0xeaf2f8, hemiGround: 0x5b5f66, hemiI: 1.05, sunC: 0xffffff, sunI: 1.5, sunDir: [-0.4, 1, 0.6],
    road: 0x3a3c41, walk: 0xbfc1c4, grass: 0x5fa845, bld: [0xa3adb8, 0x75828f, 0xcfc6b8, 0x56697d, 0xbccbd8, 0x917f6e], h: [14, 60], tree: 'round' },
  { name: 'Neon Nights', night: true, sky: 0x0d0826, horizon: 0x40205f, hemiSky: 0x8a7cff, hemiGround: 0x2a1a33, hemiI: 0.85, sunC: 0xa9b2ff, sunI: 0.55, sunDir: [0.3, 1, -0.5],
    road: 0x24232c, walk: 0x55506a, grass: 0x2f6b3a, bld: [0x3a3d5c, 0x4b3a72, 0x2b4d63, 0x5a4466, 0x3e3e48], h: [10, 46], tree: 'palm' },
  { name: 'Maple Suburbs', houses: true, sky: 0x7cc7ff, horizon: 0xe6f5ff, hemiSky: 0xeef8ff, hemiGround: 0x6b5f45, hemiI: 1.05, sunC: 0xfff6e0, sunI: 1.7, sunDir: [-0.6, 1, -0.3],
    road: 0x45474d, walk: 0xd2d2ca, grass: 0x62b043, bld: [0xf2e3c6, 0xc7dcec, 0xe8b4a0, 0xd4e6c3, 0xfff7e0, 0xe0d0ec], roofs: [0x8b3a3a, 0x3d4a5c, 0x5a4632, 0x2f4a3a], h: [3.6, 6], tree: 'round' },
];

/* ============================== city layout ============================== */
const N = 5, BLOCK = 34, STREET = 14, CELL = BLOCK + STREET;
const SIZE = N * CELL + STREET, HALF = SIZE / 2;
const blockCenter = (i) => -HALF + STREET + BLOCK / 2 + i * CELL;
const streetCenter = (k) => -HALF + STREET / 2 + k * CELL;
const CAR_COLORS = [0xd7263d, 0x1b998b, 0xf46036, 0x2e294e, 0xe2e2e2, 0x111111, 0xffd23f, 0x3a86ff, 0x8d99ae, 0x7b2cbf];

let city = null;
function clearCity() {
  if (!city) return;
  scene.remove(city.group);
  city.group.traverse((o) => { if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose(); });
  city.bodies.forEach((b) => world.removeBody(b));
  city = null;
}
function staticBox(x, y, z, w, h, d, walkBlock = true) {
  const b = new CANNON.Body({ type: CANNON.Body.STATIC, material: mStatic, collisionFilterGroup: G_STATIC, collisionFilterMask: G_BALL | G_RAG });
  b.addShape(new CANNON.Box(new CANNON.Vec3(w / 2, h / 2, d / 2)));
  b.position.set(x, y, z);
  world.addBody(b); city.bodies.push(b);
  if (walkBlock) city.boxes.push({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 });
  return b;
}
function staticSphere(x, y, z, r) {
  const b = new CANNON.Body({ type: CANNON.Body.STATIC, material: mStatic, collisionFilterGroup: G_STATIC, collisionFilterMask: G_BALL | G_RAG });
  b.addShape(new CANNON.Sphere(r)); b.position.set(x, y, z);
  world.addBody(b); city.bodies.push(b);
  return b;
}
function add(obj, { aim = false, block = false } = {}) {
  city.group.add(obj);
  if (aim) city.aim.push(obj);
  if (block) city.blockers.push(obj);
  return obj;
}
function slab(cx, cz, w, d, color, y = 0.05, h = 0.1, opts) {
  const m = mesh(boxGeo(w, h, d), opts && opts.map ? new THREE.MeshLambertMaterial({ color, map: opts.map }) : lam(color));
  m.castShadow = false;
  m.position.set(cx, y, cz);
  return add(m, { aim: true });
}

function addBuilding(x0, z0, x1, z1, T, mats) {
  const w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  let h = R(T.h[0], T.h[1]); if (rand() < 0.12) h *= 1.5;
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  for (let f = 0; f < 6; f++) {
    if (f === 2 || f === 3) continue;
    const su = (f < 2 ? d : w) / 16, sv = h / 16;
    for (let k = 0; k < 4; k++) { const i = f * 4 + k; uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv); }
  }
  const color = pick(T.bld);
  const side = mats.side(color), roof = lam(new THREE.Color(color).multiplyScalar(0.7).getHex());
  const m = mesh(g, [side, side, roof, roof, side, side]);
  m.position.set(cx, h / 2, cz);
  add(m, { aim: true, block: true });
  staticBox(cx, h / 2, cz, w, h, d);
  // roof clutter
  const nAC = RI(0, 3);
  for (let i = 0; i < nAC; i++) {
    const a = mesh(boxGeo(R(1, 2.2), R(0.6, 1.4), R(1, 2.2)), lam(0xb9bcc2));
    a.position.set(cx + R(-w / 3, w / 3), h + 0.5, cz + R(-d / 3, d / 3));
    add(a);
  }
  if (rand() < 0.25 && h > 12) {
    const tw = mesh(new THREE.CylinderGeometry(1.2, 1.2, 2.4, 10), lam(0x8a5a3c));
    tw.position.set(cx + R(-w / 4, w / 4), h + 2.6, cz + R(-d / 4, d / 4)); add(tw);
    const legs = mesh(boxGeo(1.8, 1.4, 1.8), lam(0x555555)); legs.position.set(tw.position.x, h + 0.7, tw.position.z); add(legs);
  }
}
function addHouse(x0, z0, x1, z1, T, mats) {
  const lw = x1 - x0, ld = z1 - z0;
  const w = lw * R(0.55, 0.7), d = ld * R(0.55, 0.7), h = R(T.h[0], T.h[1]);
  const cx = (x0 + x1) / 2 + R(-0.5, 0.5), cz = (z0 + z1) / 2 + R(-0.5, 0.5);
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  for (let f = 0; f < 6; f++) {
    if (f === 2 || f === 3) continue;
    const su = (f < 2 ? d : w) / 16, sv = h / 16;
    for (let k = 0; k < 4; k++) { const i = f * 4 + k; uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv); }
  }
  const side = mats.side(pick(T.bld));
  const m = mesh(g, side); m.position.set(cx, h / 2, cz); add(m, { aim: true, block: true });
  const roof = mesh(new THREE.ConeGeometry(Math.SQRT1_2, 1, 4), lam(pick(T.roofs)));
  roof.rotation.y = Math.PI / 4; roof.scale.set(w * 1.2, R(1.8, 2.8), d * 1.2);
  roof.position.set(cx, h + roof.scale.y / 2, cz); add(roof, { aim: true });
  staticBox(cx, h / 2 + 0.6, cz, w, h + 1.2, d);
  // door
  const door = mesh(boxGeo(1, 2, 0.1), lam(pick([0x7a3b1d, 0x2f4858, 0xb33951, 0xffffff])), false);
  door.position.set(cx, 1, cz + d / 2 + 0.03); add(door);
  if (rand() < 0.7) addTree(x0 + R(1, 2.5), z0 + R(1, 2.5), T);
}
function addTree(x, z, T) {
  if (T.tree === 'palm') {
    const h = R(5, 7.5), tilt = R(-0.12, 0.12);
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.z = tilt; g.rotation.y = R(0, 6.28);
    const trunk = mesh(new THREE.CylinderGeometry(0.13, 0.22, h, 6), lam(0x9b7b55)); trunk.position.y = h / 2; g.add(trunk);
    const leaf = lam(T.night ? 0x2f7d4f : 0x3fa34d, { side: THREE.DoubleSide });
    for (let i = 0; i < 7; i++) {
      const p = new THREE.Group(); p.position.y = h; p.rotation.y = (i / 7) * Math.PI * 2 + R(-0.2, 0.2); g.add(p);
      const f = mesh(boxGeo(0.55, 0.05, 2.7), leaf); f.position.set(0, -0.35, 1.2); f.rotation.x = 0.42; p.add(f);
    }
    const nut = lam(0x5a3b1c);
    for (let i = 0; i < 3; i++) { const c = mesh(new THREE.SphereGeometry(0.13, 6, 5), nut); c.position.set(R(-0.2, 0.2), h - 0.2, R(-0.2, 0.2)); g.add(c); }
    add(g);
    staticBox(x, h / 2, z, 0.35, h, 0.35, false);
  } else {
    const th = R(1.8, 2.8), r = R(1.4, 2.2);
    const trunk = mesh(new THREE.CylinderGeometry(0.16, 0.24, th, 6), lam(0x7a5636)); trunk.position.set(x, th / 2, z); add(trunk);
    const greens = T.night ? [0x2a5e35, 0x2f6b3a] : [0x4d9a3b, 0x5daa45, 0x3e8a3a, 0xd98b2b, 0xc2552b];
    const can = mesh(new THREE.IcosahedronGeometry(r, 0), lam(pick(greens), { flatShading: true }));
    can.position.set(x, th + r * 0.8, z); can.rotation.set(R(0, 3), R(0, 3), 0); add(can, { aim: true });
    staticBox(x, th / 2, z, 0.4, th, 0.4, false);
    staticSphere(x, th + r * 0.8, z, r * 0.85);
  }
  city.circles.push({ x, z, r: 0.35 });
}
function addLamp(x, z, T, dirX, dirZ) {
  const pole = mesh(new THREE.CylinderGeometry(0.07, 0.09, 5.2, 6), lam(0x2c2c34)); pole.position.set(x, 2.6, z); add(pole);
  const arm = mesh(boxGeo(Math.abs(dirX) * 1.2 + 0.1, 0.1, Math.abs(dirZ) * 1.2 + 0.1), lam(0x2c2c34)); arm.position.set(x + dirX * 0.6, 5.15, z + dirZ * 0.6); add(arm);
  const bulb = mesh(boxGeo(0.45, 0.15, 0.45), T.night ? basic(0xfff1c2) : lam(0xf3f0e0), false); bulb.position.set(x + dirX * 1.1, 5.05, z + dirZ * 1.1); add(bulb);
  if (T.night) {
    const glow = new THREE.Mesh(new THREE.CircleGeometry(2.2, 18), new THREE.MeshBasicMaterial({ color: 0xffd98a, transparent: true, opacity: 0.16, depthWrite: false }));
    glow.rotation.x = -Math.PI / 2; glow.position.set(x + dirX * 1.1, 0.12, z + dirZ * 1.1); add(glow);
  }
  staticBox(x, 2.6, z, 0.18, 5.2, 0.18, false);
  city.circles.push({ x, z, r: 0.2 });
}
function addCar(x, z, alongX) {
  const L = R(3.9, 4.6), W = 1.85;
  const g = new THREE.Group(); g.position.set(x, 0, z); if (!alongX) g.rotation.y = Math.PI / 2; if (rand() < 0.5) g.rotation.y += Math.PI;
  const paint = lam(pick(CAR_COLORS));
  const body = mesh(boxGeo(L, 0.75, W), paint); body.position.y = 0.62; g.add(body);
  const cab = mesh(boxGeo(L * 0.52, 0.62, W * 0.9), lam(0x223344)); cab.position.set(-L * 0.06, 1.3, 0); g.add(cab);
  const top = mesh(boxGeo(L * 0.5, 0.06, W * 0.88), paint); top.position.set(-L * 0.06, 1.63, 0); g.add(top);
  const wheel = lam(0x151515), wg = new THREE.CylinderGeometry(0.34, 0.34, 0.25, 10);
  [[L * 0.32, W / 2], [-L * 0.32, W / 2], [L * 0.32, -W / 2], [-L * 0.32, -W / 2]].forEach(([a, b]) => { const w = mesh(wg, wheel); w.rotation.x = Math.PI / 2; w.position.set(a, 0.34, b); g.add(w); });
  add(g, { aim: true });
  city.aim.push(body);
  staticBox(x, 0.82, z, alongX ? L : W, 1.64, alongX ? W : L);
}
function addBench(x, z, rotY) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rotY;
  const wood = lam(0x9c6b3c), iron = lam(0x2b2b2b);
  const seat = mesh(boxGeo(1.8, 0.08, 0.5), wood); seat.position.y = 0.48; g.add(seat);
  const back = mesh(boxGeo(1.8, 0.4, 0.06), wood); back.position.set(0, 0.8, -0.24); g.add(back);
  [-0.8, 0.8].forEach((a) => { const l = mesh(boxGeo(0.06, 0.48, 0.5), iron); l.position.set(a, 0.24, 0); g.add(l); });
  add(g);
  const along = Math.abs(Math.sin(rotY)) < 0.5;
  staticBox(x, 0.45, z, along ? 1.8 : 0.55, 0.9, along ? 0.55 : 1.8);
}
function addHoop(x, z, facing, T) {
  // facing: +1 rim points toward +x, -1 toward -x
  const pole = mesh(new THREE.CylinderGeometry(0.1, 0.1, 3.9, 8), lam(0x3b3f46)); pole.position.set(x - facing * 0.9, 1.95, z); add(pole);
  const arm = mesh(boxGeo(0.9, 0.1, 0.1), lam(0x3b3f46)); arm.position.set(x - facing * 0.45, 3.6, z); add(arm);
  const board = mesh(boxGeo(0.06, 1.05, 1.8), lam(0xf8f8f8)); board.position.set(x, 3.5, z); add(board, { aim: true });
  const sq = mesh(boxGeo(0.02, 0.45, 0.6), lam(0xd94a2b), false); sq.position.set(x + facing * 0.04, 3.35, z); add(sq);
  const rx = x + facing * 0.38, ry = 3.05;
  const rim = mesh(new THREE.TorusGeometry(0.23, 0.02, 6, 16), lam(0xff5a1f)); rim.rotation.x = Math.PI / 2; rim.position.set(rx, ry, z); add(rim);
  const net = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.15, 0.42, 12, 1, true), new THREE.MeshLambertMaterial({ color: 0xffffff, wireframe: true }));
  net.position.set(rx, ry - 0.22, z); add(net);
  staticBox(x, 3.5, z, 0.06, 1.05, 1.8, false);
  staticBox(x - facing * 0.9, 1.95, z, 0.2, 3.9, 0.2);
  for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; staticSphere(rx + Math.cos(a) * 0.23, ry, z + Math.sin(a) * 0.23, 0.025); }
  city.hoops.push(new V3(rx, ry, z));
}
function addStatue(x, z) {
  const ped = mesh(boxGeo(3, 1.6, 3), lam(0xbdb7ad)); ped.position.set(x, 0.8, z); add(ped, { aim: true, block: true });
  const ball = mesh(new THREE.SphereGeometry(1.5, 24, 18), new THREE.MeshLambertMaterial({ map: ballTex })); ball.position.set(x, 3.1, z); ball.rotation.z = 0.4; add(ball, { aim: true });
  staticBox(x, 0.8, z, 3, 1.6, 3);
  staticSphere(x, 3.1, z, 1.5);
}
function addFountain(x, z, T) {
  const base = mesh(new THREE.CylinderGeometry(3, 3.2, 0.6, 20), lam(0xc9c3b8)); base.position.set(x, 0.3, z); add(base, { aim: true });
  const water = mesh(new THREE.CylinderGeometry(2.7, 2.7, 0.05, 20), lam(T.night ? 0x3a6fb0 : 0x5ec4ff, { emissive: T.night ? 0x112244 : 0x000000 }), false); water.position.set(x, 0.58, z); add(water);
  const col = mesh(new THREE.CylinderGeometry(0.3, 0.4, 2, 10), lam(0xc9c3b8)); col.position.set(x, 1.4, z); add(col);
  staticBox(x, 0.3, z, 5.6, 0.6, 5.6, false);
  city.circles.push({ x, z, r: 3.1 });
}

function buildBlock(i, j, T, mats) {
  const cx = blockCenter(i), cz = blockCenter(j);
  slab(cx, cz, BLOCK, BLOCK, T.walk, 0.04, 0.08);
  const inner = BLOCK - 6, x0 = cx - inner / 2, z0 = cz - inner / 2, x1 = cx + inner / 2, z1 = cz + inner / 2;
  const roll = rand();
  if (T.houses) {
    if (roll < 0.78) {
      slab(cx, cz, inner, inner, T.grass, 0.09, 0.04);
      const lots = splitLots(x0, z0, x1, z1, 3, 9);
      lots.forEach((l) => addHouse(...l, T, mats));
      return 'houses';
    }
  } else if (roll < 0.62) {
    const lots = splitLots(x0, z0, x1, z1, 2, 12);
    lots.forEach(([a, b, c, d]) => addBuilding(a + 0.6, b + 0.6, c - 0.6, d - 0.6, T, mats));
    return 'buildings';
  }
  const r2 = rand();
  if (r2 < 0.35) { // park
    slab(cx, cz, inner, inner, T.grass, 0.09, 0.04);
    slab(cx, cz, inner, 3, T.walk, 0.12, 0.03);
    slab(cx, cz, 3, inner, T.walk, 0.12, 0.03);
    const nt = RI(5, 9);
    for (let k = 0; k < nt; k++) {
      const qx = rand() < 0.5 ? -1 : 1, qz = rand() < 0.5 ? -1 : 1;
      addTree(cx + qx * R(4, inner / 2 - 1.5), cz + qz * R(4, inner / 2 - 1.5), T);
    }
    if (rand() < 0.6) addFountain(cx, cz, T);
    for (let k = 0; k < 3; k++) addBench(cx + R(-8, 8), cz + (k % 2 ? 2.6 : -2.6), k % 2 ? Math.PI : 0);
    return 'park';
  } else if (r2 < 0.6) { // court
    slab(cx, cz, inner, inner, T.walk, 0.09, 0.04);
    slab(cx, cz, 28, 15, 0xffffff, 0.12, 0.03, { map: courtTexture(T) });
    addHoop(cx - 13.2, cz, 1, T); addHoop(cx + 13.2, cz, -1, T);
    addBench(cx, cz - 9.5, 0); addBench(cx - 5, cz + 9.5, Math.PI); addBench(cx + 5, cz + 9.5, Math.PI);
    addTree(x0 + 1.5, z0 + 1.5, T); addTree(x1 - 1.5, z1 - 1.5, T);
    return 'court';
  } else if (r2 < 0.8) { // plaza with a giant ball statue
    slab(cx, cz, inner, inner, 0xcfc4b2, 0.09, 0.04);
    addStatue(cx, cz);
    for (let k = 0; k < 4; k++) addTree(cx + (k % 2 ? 9 : -9), cz + (k < 2 ? 9 : -9), T);
    addBench(cx + 5, cz, Math.PI / 2); addBench(cx - 5, cz, -Math.PI / 2);
    return 'plaza';
  }
  // parking lot
  slab(cx, cz, inner, inner, T.road, 0.09, 0.04);
  for (let k = -3; k <= 3; k++) {
    for (const zz of [-6, 6]) {
      const line = mesh(boxGeo(0.12, 0.02, 5), lam(0xf0f0f0), false); line.position.set(cx + k * 3.2 + 1.6, 0.12, cz + zz); add(line);
      if (rand() < 0.55 && k < 3) addCar(cx + k * 3.2 + 3.2, cz + zz, false);
    }
  }
  return 'parking';
}
function splitLots(x0, z0, x1, z1, depth, minSize) {
  const w = x1 - x0, d = z1 - z0;
  if (depth > 0 && (w > minSize * 1.6 || d > minSize * 1.6) && rand() < 0.85) {
    if (w >= d) { const m = x0 + w * R(0.38, 0.62); return [...splitLots(x0, z0, m, z1, depth - 1, minSize), ...splitLots(m, z0, x1, z1, depth - 1, minSize)]; }
    const m = z0 + d * R(0.38, 0.62); return [...splitLots(x0, z0, x1, m, depth - 1, minSize), ...splitLots(x0, m, x1, z1, depth - 1, minSize)];
  }
  return [[x0, z0, x1, z1]];
}

function generateCity(seed) {
  clearCity();
  rng = mulberry32(seed);
  const T = THEMES[seed % THEMES.length];
  city = { seed, theme: T, group: new THREE.Group(), bodies: [], boxes: [], circles: [], blockers: [], aim: [], hoops: [], spawn: new V3() };
  scene.add(city.group);
  // sky & light
  scene.background = skyTexture(T.sky, T.horizon);
  scene.fog = new THREE.Fog(T.horizon, 70, 260);
  hemi.color.setHex(T.hemiSky); hemi.groundColor.setHex(T.hemiGround); hemi.intensity = T.hemiI;
  sun.color.setHex(T.sunC); sun.intensity = T.sunI;
  sun.userData.dir = new V3(...T.sunDir).normalize();
  // building material factory
  const wt = windowTextures(T);
  const sideCache = new Map();
  const mats = { side: (c) => {
    let m = sideCache.get(c);
    if (!m) { m = new THREE.MeshLambertMaterial({ color: c, map: wt.map, emissiveMap: wt.emissive, emissive: wt.emissive ? 0xffffff : 0x000000 }); sideCache.set(c, m); }
    return m;
  } };
  // ground
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(SIZE + 400, SIZE + 400), lam(T.road));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; add(ground, { aim: true });
  // lane dashes (one instanced draw)
  const dashes = [];
  for (let k = 0; k <= N; k++) for (let i = 0; i < N; i++) {
    const s = blockCenter(i) - BLOCK / 2 + 2;
    for (let t = s; t < s + BLOCK - 3; t += 5) { dashes.push([t + 1, streetCenter(k), true]); dashes.push([streetCenter(k), t + 1, false]); }
  }
  const dm = new THREE.InstancedMesh(boxGeo(2, 0.02, 0.18), basic(T.night ? 0xc9b25a : 0xf2e9c9), dashes.length);
  const mtx = new THREE.Matrix4(), rq = new THREE.Quaternion(), one = new V3(1, 1, 1);
  dashes.forEach(([x, z, ax], n) => { rq.setFromAxisAngle(new V3(0, 1, 0), ax ? 0 : Math.PI / 2); mtx.compose(new V3(x, 0.02, z), rq, one); dm.setMatrixAt(n, mtx); });
  add(dm);
  // blocks
  const types = [];
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) types.push(buildBlock(i, j, T, mats));
  // lamps on sidewalks
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const cx = blockCenter(i), cz = blockCenter(j), e = BLOCK / 2 - 0.8;
    [[0, e, 0, 1], [0, -e, 0, -1], [e, 0, 1, 0], [-e, 0, -1, 0]].forEach(([dx, dz, nx, nz]) => {
      if (rand() < 0.6) {
        const off = R(-BLOCK / 3, BLOCK / 3);
        addLamp(cx + dx + (nz ? off : 0), cz + dz + (nx ? off : 0), T, nx, nz);
      }
    });
  }
  // parked cars along curbs
  for (let k = 0; k <= N; k++) for (let i = 0; i < N; i++) {
    for (const side of [-1, 1]) {
      const off = side * (STREET / 2 - 1.3);
      if (rand() < 0.55) addCar(blockCenter(i) + R(-BLOCK / 2 + 5, BLOCK / 2 - 5), streetCenter(k) + off, true);
      if (rand() < 0.55) addCar(streetCenter(k) + off, blockCenter(i) + R(-BLOCK / 2 + 5, BLOCK / 2 - 5), false);
    }
  }
  // backdrop skyline outside the play area
  for (let s = 0; s < 4; s++) for (let t = -HALF - 30; t < HALF + 30; t += R(9, 16)) {
    const depth = R(10, 22), h = T.houses ? R(4, 10) : R(T.h[0] * 1.2, T.h[1] * 1.6);
    const off = HALF + 8 + depth / 2 + R(0, 10);
    const b = new THREE.Mesh(boxGeo(R(8, 14), h, depth), mats.side(pick(T.bld)));
    const x = s < 2 ? t : (s === 2 ? off : -off), z = s < 2 ? (s === 0 ? off : -off) : t;
    b.position.set(x, h / 2, z); if (s >= 2) b.rotation.y = Math.PI / 2; add(b);
  }
  // edge barriers (low concrete jersey walls)
  for (const [x, z, w, d] of [[0, HALF + 0.6, SIZE, 0.6], [0, -HALF - 0.6, SIZE, 0.6], [HALF + 0.6, 0, 0.6, SIZE], [-HALF - 0.6, 0, 0.6, SIZE]]) {
    const wall = mesh(boxGeo(w, 1, d), lam(0xd8d2c4)); wall.position.set(x, 0.5, z); add(wall, { aim: true });
    staticBox(x, 0.5, z, w, 1, d);
  }
  // spawn at a central intersection
  city.spawn.set(streetCenter(Math.floor(N / 2)), 0, streetCenter(Math.floor(N / 2)));
  rng = Math.random; // gameplay randomness after the city is fixed
  return T;
}

/* ============================== collision helpers ============================== */
function resolveCircle(p, r) {
  for (const b of city.boxes) {
    if (p.x < b.x0 - r || p.x > b.x1 + r || p.z < b.z0 - r || p.z > b.z1 + r) continue;
    const cx = clamp(p.x, b.x0, b.x1), cz = clamp(p.z, b.z0, b.z1);
    let dx = p.x - cx, dz = p.z - cz; const d2 = dx * dx + dz * dz;
    if (d2 > 1e-8) { if (d2 < r * r) { const d = Math.sqrt(d2); p.x = cx + (dx / d) * r; p.z = cz + (dz / d) * r; } }
    else { // centre inside the box: push out along the shallowest side
      const l = p.x - b.x0, rr = b.x1 - p.x, t = p.z - b.z0, bt = b.z1 - p.z, m = Math.min(l, rr, t, bt);
      if (m === l) p.x = b.x0 - r; else if (m === rr) p.x = b.x1 + r; else if (m === t) p.z = b.z0 - r; else p.z = b.z1 + r;
    }
  }
  for (const c of city.circles) {
    const dx = p.x - c.x, dz = p.z - c.z, rr = r + c.r, d2 = dx * dx + dz * dz;
    if (d2 < rr * rr && d2 > 1e-8) { const d = Math.sqrt(d2); p.x = c.x + (dx / d) * rr; p.z = c.z + (dz / d) * rr; }
  }
  p.x = clamp(p.x, -HALF + 0.5, HALF - 0.5); p.z = clamp(p.z, -HALF + 0.5, HALF - 0.5);
}
function walkable(x, z, r = 0.5) {
  if (Math.abs(x) > HALF - 1 || Math.abs(z) > HALF - 1) return false;
  for (const b of city.boxes) if (x > b.x0 - r && x < b.x1 + r && z > b.z0 - r && z < b.z1 + r) return false;
  for (const c of city.circles) if ((x - c.x) ** 2 + (z - c.z) ** 2 < (c.r + r) ** 2) return false;
  return true;
}
function segmentClear(x0, z0, x1, z1) {
  const d = Math.hypot(x1 - x0, z1 - z0), n = Math.ceil(d / 1.2);
  for (let i = 1; i <= n; i++) { const t = i / n; if (!walkable(lerp(x0, x1, t), lerp(z0, z1, t), 0.45)) return false; }
  return true;
}
function randomWalkable() {
  for (let i = 0; i < 200; i++) { const x = R(-HALF + 2, HALF - 2), z = R(-HALF + 2, HALF - 2); if (walkable(x, z, 0.7)) return new V3(x, 0, z); }
  return city.spawn.clone();
}

/* ============================== humanoids ============================== */
const SKIN = [0xffdbac, 0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0x5c3a1e, 0xffe0bd, 0xd9a066];
const HAIR = [0x1a1a1a, 0x3b2314, 0x6b4423, 0xd8b25a, 0xb5541f, 0x9e9e9e, 0xf2f2f2, 0xff5fa2, 0x3fa9f5, 0x8bd450];
const SHIRT = [0xe63946, 0xf1faee, 0x457b9d, 0x1d3557, 0xffb703, 0x2a9d8f, 0xe76f51, 0x8338ec, 0xff006e, 0x06d6a0, 0x333333, 0xf4a261, 0x90be6d, 0xffffff];
const PANTS = [0x22313f, 0x3d405b, 0x6b4f3a, 0x1b1b1b, 0x4a6fa5, 0xc9b79c, 0x5c677d, 0x7f5539, 0x2b2d42];
const FIRST = ['Gary', 'Brenda', 'Todd', 'Karen', 'Dwayne', 'Linda', 'Chad', 'Doris', 'Kevin', 'Marisol', 'Hank', 'Tiffany', 'Raj', 'Bubba', 'Yolanda', 'Steve', 'Priya', 'Dale', 'Ingrid', 'Marcus', 'Gloria', 'Trent', 'Wanda', 'Earl', 'Jules', 'Mo', 'Sven', 'Keisha', 'Ned', 'Bev', 'Lars', 'Consuela', 'Skip', 'Dolores', 'Brad', 'Fern', 'Ozzie', 'Peggy', 'Rocco', 'Tamsin'];
const JOBS = ['accountant', 'influencer', 'mime', 'dentist', 'crypto bro', 'lifeguard', 'life coach', 'yoga instructor', 'tax auditor', 'unpaid intern', 'mall cop', 'barista', 'podcaster', 'retiree', 'realtor', 'wedding DJ', 'food critic', 'personal trainer', 'street magician', 'between jobs', 'HOA president', 'tourist', 'notary public', 'parking warden', 'jazz flautist'];
const LINES = {
  head: ['MY FACE!', 'WHY?!', 'NOOOOOOO!', 'I SAW MY ANCESTORS', 'THAT WAS MY GOOD SIDE', 'I HAVE A FAMILY!', 'AAAAAAAAHH', 'TELL MY CAT I LOVE HER', 'NOT THE HAIR!', 'WORTH IT'],
  body: ['OOF!', 'HEY!', 'RUDE!', 'MY SPLEEN!', 'I’M CALLING MY LAWYER', 'Not again…', 'OW OW OW', 'Is this a prank?', 'MY LUNCH!'],
  legs: ['MY KNEES!', 'WHOA—', 'Down I go!', 'MY ANKLES!', 'Leg day ruined'],
  arms: ['MY ARM!', 'I needed that!', 'OUCH!', 'My phone!'],
  near: ['HEY!', 'WATCH IT!', 'RUN!', 'Is that a basketball?!', 'EEK!', 'Not today!', 'Somebody stop him!'],
};
const PART_CAT = { head: 'head', chest: 'body', pelvis: 'body', uArmL: 'arms', lArmL: 'arms', uArmR: 'arms', lArmR: 'arms', uLegL: 'legs', lLegL: 'legs', uLegR: 'legs', lLegR: 'legs' };
const PART_LABEL = { head: 'HEAD', chest: 'CHEST', pelvis: 'HIPS', uArmL: 'ARM', lArmL: 'ARM', uArmR: 'ARM', lArmR: 'ARM', uLegL: 'LEG', lLegL: 'LEG', uLegR: 'LEG', lLegR: 'LEG' };
const PART_BASE = { head: 100, chest: 50, pelvis: 40, uArmL: 25, lArmL: 25, uArmR: 25, lArmR: 25, uLegL: 30, lLegL: 30, uLegR: 30, lLegR: 30 };
const PART_MASS = { head: 5, chest: 24, pelvis: 14, uArmL: 3, lArmL: 2, uArmR: 3, lArmR: 2, uLegL: 8, lLegL: 5, uLegR: 8, lLegR: 5 };
const JOINTS = [['chest', 'head', 'neck'], ['pelvis', 'chest', 'waist'], ['chest', 'uArmL', 'shoulderL'], ['uArmL', 'lArmL', 'elbowL'], ['chest', 'uArmR', 'shoulderR'], ['uArmR', 'lArmR', 'elbowR'], ['pelvis', 'uLegL', 'hipL'], ['uLegL', 'lLegL', 'kneeL'], ['pelvis', 'uLegR', 'hipR'], ['uLegR', 'lLegR', 'kneeR']];

function randomLook() {
  const skin = pick(SKIN);
  return {
    skin, shirt: pick(SHIRT), pants: pick(PANTS), hair: pick(HAIR), shoes: pick([0x111111, 0xffffff, 0x8b4513, 0xd7263d, 0x3a86ff]),
    h: R(0.86, 1.12), w: rand() < 0.25 ? R(1.2, 1.5) : R(0.85, 1.1), headScale: rand() < 0.08 ? R(1.35, 1.6) : R(0.95, 1.12),
    tank: rand() < 0.3, shorts: rand() < 0.35, hairStyle: pick(['bald', 'short', 'short', 'long', 'afro', 'mohawk', 'bun']),
    hat: rand() < 0.3 ? pick(['cap', 'beanie', 'top', 'cowboy']) : null, shades: rand() < 0.25, beard: rand() < 0.2,
    name: pick(FIRST), age: RI(19, 78), job: pick(JOBS),
  };
}
function createHumanoid(L) {
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const h = L.h, w = L.w;
  const ul = 0.44 * h, ll = 0.46 * h, hipY = ul + ll, legT = 0.15 * (0.8 + 0.3 * w);
  const pelW = 0.34 * w, pelH = 0.2 * h, pelD = 0.22 * (0.8 + 0.3 * w);
  const chH = 0.5 * h, chW = 0.42 * w, chD = 0.25 * (0.75 + 0.35 * w);
  const headR = 0.13 * L.headScale, ua = 0.29 * h, la = 0.31 * h, armT = 0.1 * (0.85 + 0.25 * w);
  const parts = {}, pv = {};
  const part = (name, sx, sy, sz, color, parent, y) => {
    const m = mesh(boxGeo(sx, sy, sz), lam(color)); m.position.y = y; m.receiveShadow = false;
    m.userData.he = new V3(sx / 2, sy / 2, sz / 2); m.userData.part = name;
    parent.add(m); parts[name] = m; return m;
  };
  part('pelvis', pelW, pelH, pelD, L.pants, body, hipY + pelH * 0.25);
  const waist = new THREE.Group(); waist.position.y = hipY + pelH * 0.7; body.add(waist); pv.waist = waist;
  const chest = part('chest', chW, chH, chD, L.shirt, waist, chH / 2);
  if (L.number != null) { // jersey number for the player
    const t = canvasTex(64, 64, (g) => { g.fillStyle = '#ffd23f'; g.font = 'bold 44px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(L.number), 32, 34); });
    const num = new THREE.Mesh(new THREE.PlaneGeometry(chW * 0.7, chW * 0.7), new THREE.MeshBasicMaterial({ map: t, transparent: true }));
    num.position.set(0, 0.02, -chD / 2 - 0.005); num.rotation.y = Math.PI; chest.add(num);
  }
  const neck = new THREE.Group(); neck.position.y = chH; waist.add(neck); pv.neck = neck;
  const head = mesh(new THREE.SphereGeometry(headR, 12, 10), lam(L.skin)); head.receiveShadow = false;
  head.position.y = headR * 0.95; head.userData.he = new V3(headR, headR, headR); head.userData.sphere = true; head.userData.part = 'head';
  neck.add(head); parts.head = head;
  // face
  const eyeM = basic(0x111111);
  [-1, 1].forEach((s) => { const e = new THREE.Mesh(boxGeo(headR * 0.18, headR * 0.22, 0.02), eyeM); e.position.set(s * headR * 0.36, headR * 0.12, headR * 0.93); head.add(e); });
  if (L.shades) { const sh = new THREE.Mesh(boxGeo(headR * 1.5, headR * 0.3, 0.03), basic(0x0a0a0a)); sh.position.set(0, headR * 0.12, headR * 0.95); head.add(sh); }
  if (L.beard) { const b = mesh(boxGeo(headR * 1.3, headR * 0.6, headR * 0.5), lam(L.hair), false); b.position.set(0, -headR * 0.55, headR * 0.55); head.add(b); }
  const hairM = lam(L.hair);
  if (L.hairStyle === 'short') { const hc = mesh(new THREE.SphereGeometry(headR * 1.06, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.45), hairM, false); hc.rotation.x = -0.25; head.add(hc); }
  if (L.hairStyle === 'long') { const hc = mesh(new THREE.SphereGeometry(headR * 1.07, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), hairM, false); hc.rotation.x = -0.3; head.add(hc); const back = mesh(boxGeo(headR * 1.9, headR * 2.2, headR * 0.4), hairM, false); back.position.set(0, -headR * 0.6, -headR * 0.75); head.add(back); }
  if (L.hairStyle === 'afro') { const hc = mesh(new THREE.IcosahedronGeometry(headR * 1.55, 1), lam(L.hair, { flatShading: true }), false); hc.position.set(0, headR * 0.45, -headR * 0.2); head.add(hc); }
  if (L.hairStyle === 'mohawk') { const hc = mesh(boxGeo(headR * 0.3, headR * 0.7, headR * 1.8), hairM, false); hc.position.set(0, headR * 1.05, -headR * 0.1); head.add(hc); }
  if (L.hairStyle === 'bun') { const hc = mesh(new THREE.SphereGeometry(headR * 1.05, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), hairM, false); hc.rotation.x = -0.25; head.add(hc); const bun = mesh(new THREE.SphereGeometry(headR * 0.45, 8, 6), hairM, false); bun.position.set(0, headR * 1.05, -headR * 0.5); head.add(bun); }
  if (L.hat) {
    const hc = pick([0xe63946, 0x1d3557, 0x111111, 0xffb703, 0x2a9d8f, 0xffffff]);
    const hm = lam(hc);
    if (L.hat === 'cap') { const c = mesh(new THREE.SphereGeometry(headR * 1.08, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), hm, false); c.position.y = headR * 0.1; head.add(c); const brim = mesh(boxGeo(headR * 1.6, 0.02, headR * 1.2), hm, false); brim.position.set(0, headR * 0.35, headR * 0.95); head.add(brim); }
    if (L.hat === 'beanie') { const c = mesh(new THREE.SphereGeometry(headR * 1.1, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), hm, false); c.position.y = headR * 0.15; head.add(c); const p = mesh(new THREE.SphereGeometry(headR * 0.3, 6, 5), lam(0xffffff), false); p.position.y = headR * 1.25; head.add(p); }
    if (L.hat === 'top') { const c = mesh(new THREE.CylinderGeometry(headR * 0.8, headR * 0.8, headR * 1.8, 12), lam(0x111111), false); c.position.y = headR * 1.5; head.add(c); const b = mesh(new THREE.CylinderGeometry(headR * 1.3, headR * 1.3, 0.02, 12), lam(0x111111), false); b.position.y = headR * 0.65; head.add(b); }
    if (L.hat === 'cowboy') { const cm = lam(0x8b5a2b); const c = mesh(new THREE.CylinderGeometry(headR * 0.75, headR * 0.9, headR * 1.0, 10), cm, false); c.position.y = headR * 1.0; head.add(c); const b = mesh(new THREE.CylinderGeometry(headR * 1.9, headR * 1.9, 0.02, 14), cm, false); b.position.y = headR * 0.55; head.add(b); }
  }
  for (const s of [-1, 1]) {
    const S = s < 0 ? 'L' : 'R';
    const sh = new THREE.Group(); sh.position.set(s * (chW / 2 + armT / 2 + 0.005), chH - 0.06, 0); waist.add(sh); pv['shoulder' + S] = sh;
    part('uArm' + S, armT, ua, armT, L.tank ? L.skin : L.shirt, sh, -ua / 2);
    const el = new THREE.Group(); el.position.y = -ua; sh.add(el); pv['elbow' + S] = el;
    const lo = part('lArm' + S, armT * 0.9, la, armT * 0.9, L.skin, el, -la / 2);
    const hand = mesh(boxGeo(armT, armT * 1.1, armT), lam(L.skin), false); hand.position.y = -la / 2 - armT * 0.4; lo.add(hand);
    const hp = new THREE.Group(); hp.position.set(s * (pelW / 2 - legT / 2 + 0.005), hipY, 0); body.add(hp); pv['hip' + S] = hp;
    part('uLeg' + S, legT, ul, legT, L.pants, hp, -ul / 2);
    const kn = new THREE.Group(); kn.position.y = -ul; hp.add(kn); pv['knee' + S] = kn;
    const lg = part('lLeg' + S, legT * 0.92, ll, legT * 0.92, L.shorts ? L.skin : L.pants, kn, -ll / 2);
    const shoe = mesh(boxGeo(legT * 1.05, 0.08, legT * 1.7), lam(L.shoes), false); shoe.position.set(0, -ll / 2 + 0.04, legT * 0.3); lg.add(shoe);
  }
  return { root, body, parts, pv, height: hipY + pelH + chH + headR * 2, look: L, phase: R(0, 6.28) };
}
function poseHumanoid(H, mode, amt, dt, t) {
  const p = H.pv;
  if (mode === 'walk' || mode === 'run' || mode === 'flee') {
    H.phase += dt * (mode === 'walk' ? 7.5 : 12.5) * amt;
    const sw = Math.sin(H.phase) * (mode === 'walk' ? 0.55 : 0.95) * Math.min(1, amt * 1.5);
    p.hipL.rotation.x = sw; p.hipR.rotation.x = -sw;
    p.kneeL.rotation.x = Math.max(0, Math.sin(H.phase + 1.4)) * 0.9 * Math.min(1, amt * 1.5);
    p.kneeR.rotation.x = Math.max(0, Math.sin(H.phase + 1.4 + Math.PI)) * 0.9 * Math.min(1, amt * 1.5);
    H.body.position.y = Math.abs(Math.cos(H.phase)) * (mode === 'walk' ? 0.04 : 0.09) * Math.min(1, amt * 1.5);
    p.waist.rotation.x = mode === 'walk' ? 0.03 : 0.22;
    if (mode === 'flee') { // arms up, panicking
      p.shoulderL.rotation.set(Math.sin(H.phase * 1.3) * 0.5 - 0.3, 0, -2.6 + Math.sin(H.phase * 2) * 0.35);
      p.shoulderR.rotation.set(Math.cos(H.phase * 1.3) * 0.5 - 0.3, 0, 2.6 - Math.cos(H.phase * 2) * 0.35);
      p.elbowL.rotation.x = -0.6; p.elbowR.rotation.x = -0.6;
      p.neck.rotation.y = Math.sin(t * 9) * 0.5;
    } else {
      p.shoulderL.rotation.set(-sw * 0.85, 0, -0.06); p.shoulderR.rotation.set(sw * 0.85, 0, 0.06);
      p.elbowL.rotation.x = mode === 'run' ? -1.2 : -0.3; p.elbowR.rotation.x = mode === 'run' ? -1.2 : -0.3;
      p.neck.rotation.y = 0;
    }
  } else { // idle
    p.hipL.rotation.x = p.hipR.rotation.x = 0; p.kneeL.rotation.x = p.kneeR.rotation.x = 0;
    H.body.position.y = 0; p.waist.rotation.x = Math.sin(t * 1.6 + H.phase) * 0.02;
    p.shoulderL.rotation.set(0, 0, -0.08); p.shoulderR.rotation.set(0, 0, 0.08);
    p.elbowL.rotation.x = -0.15; p.elbowR.rotation.x = -0.15;
    if (H.phone) { p.shoulderR.rotation.x = -0.35; p.elbowR.rotation.x = -1.5; p.neck.rotation.x = 0.35; } else p.neck.rotation.x = 0;
  }
}

/* ============================== audio ============================== */
let AC = null, master = null, noiseBuf = null, soundOn = loadPref('hh_sound', true);
function initAudio() {
  if (AC) { if (AC.state === 'suspended') AC.resume(); return; }
  try {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    master = AC.createGain(); master.gain.value = soundOn ? 0.75 : 0; master.connect(AC.destination);
    noiseBuf = AC.createBuffer(1, AC.sampleRate, AC.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  } catch (e) { AC = null; }
}
function osc({ type = 'sine', f = 440, f2 = null, dur = 0.2, vol = 0.3, delay = 0, vib = 0, filter = null }) {
  if (!AC || !soundOn) return;
  const t = AC.currentTime + delay, o = AC.createOscillator(), g = AC.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  if (vib) { const l = AC.createOscillator(), lg = AC.createGain(); l.frequency.value = vib; lg.gain.value = f * 0.05; l.connect(lg); lg.connect(o.frequency); l.start(t); l.stop(t + dur + 0.05); }
  if (filter) { const bq = AC.createBiquadFilter(); bq.type = filter.type; bq.frequency.value = filter.f; bq.Q.value = filter.q || 1; o.connect(bq); bq.connect(g); } else o.connect(g);
  g.connect(master); o.start(t); o.stop(t + dur + 0.05);
}
function noise({ dur = 0.2, vol = 0.3, f = 1000, f2 = null, type = 'bandpass', q = 1, delay = 0 }) {
  if (!AC || !soundOn) return;
  const t = AC.currentTime + delay, s = AC.createBufferSource(), bq = AC.createBiquadFilter(), g = AC.createGain();
  s.buffer = noiseBuf; bq.type = type; bq.frequency.setValueAtTime(f, t); if (f2) bq.frequency.exponentialRampToValueAtTime(f2, t + dur); bq.Q.value = q;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(bq); bq.connect(g); g.connect(master); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
}
const SFX = {
  throw() { noise({ dur: 0.2, vol: 0.22, f: 700, f2: 2600, q: 0.9 }); },
  bounce(v) { const k = Math.min(1, v / 12); osc({ f: 160, f2: 70, dur: 0.12, vol: 0.08 + k * 0.3 }); noise({ dur: 0.05, vol: 0.05 + k * 0.12, f: 400, type: 'lowpass' }); },
  hit() { osc({ type: 'square', f: 240, f2: 80, dur: 0.16, vol: 0.18 }); noise({ dur: 0.12, vol: 0.35, f: 700 }); },
  thud() { osc({ f: 85, f2: 40, dur: 0.18, vol: 0.25 }); },
  headshot() {
    osc({ f: 95, f2: 26, dur: 1.4, vol: 0.75 });
    noise({ dur: 0.5, vol: 0.45, f: 2500, f2: 150, type: 'lowpass' });
    osc({ type: 'triangle', f: 1480, f2: 1420, dur: 1.2, vol: 0.12 });
    [261.6, 311.1, 392, 523.3].forEach((f) => osc({ type: 'sawtooth', f, dur: 1.9, vol: 0.05, vib: 5.5, delay: 0.05, filter: { type: 'lowpass', f: 1400 } }));
    this.scream();
  },
  scream() { const b = R(520, 820); osc({ type: 'sawtooth', f: b, f2: b * 0.42, dur: 1.4, vol: 0.13, vib: 7, delay: 0.1, filter: { type: 'bandpass', f: 1150, q: 2.5 } }); },
  yelp() { const b = R(500, 700); osc({ type: 'sawtooth', f: b, f2: b * 1.3, dur: 0.25, vol: 0.07, vib: 9, filter: { type: 'bandpass', f: 1200, q: 3 } }); },
  swish() { noise({ dur: 0.3, vol: 0.25, f: 3500, type: 'highpass' }); [880, 1108.7, 1318.5, 1760].forEach((f, i) => osc({ type: 'triangle', f, dur: 0.35, vol: 0.12, delay: i * 0.07 })); },
  combo(n) { const base = 440 * Math.pow(2, Math.min(n, 8) / 12); osc({ type: 'square', f: base, dur: 0.09, vol: 0.06 }); osc({ type: 'square', f: base * 1.5, dur: 0.12, vol: 0.06, delay: 0.07 }); },
  buzzer() { osc({ type: 'sawtooth', f: 180, dur: 0.9, vol: 0.2, filter: { type: 'lowpass', f: 900 } }); osc({ type: 'square', f: 182, dur: 0.9, vol: 0.08 }); },
};

/* ============================== player ============================== */
const player = {
  pos: new V3(), yaw: 0, pitch: 0.08, modelYaw: 0, H: null, cooldown: 0, throwAnim: 0, aimFace: 0, moveAmt: 0, heldBall: null,
};
function buildPlayer() {
  if (player.H) scene.remove(player.H.root);
  player.H = createHumanoid({ skin: 0xc68642, shirt: 0x5b2bd9, pants: 0x5b2bd9, hair: 0x111111, shoes: 0xffffff, h: 1.02, w: 1.05, headScale: 1, tank: true, shorts: true, hairStyle: 'short', hat: null, shades: false, beard: false, number: 23 });
  player.H.root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  const band = mesh(new THREE.TorusGeometry(0.135, 0.022, 6, 16), lam(0xffffff), false); band.rotation.x = Math.PI / 2; band.position.y = 0.05; player.H.parts.head.add(band);
  const hb = mesh(new THREE.SphereGeometry(0.14, 14, 10), new THREE.MeshLambertMaterial({ map: ballTex }), false);
  hb.position.y = -0.31 * 1.02 / 2 - 0.16; player.H.parts.lArmR.add(hb); player.heldBall = hb;
  scene.add(player.H.root);
}

/* ============================== NPCs ============================== */
const NPC_COUNT = 30;
let npcs = [];
function spawnNPC(farFromPlayer = true) {
  const L = randomLook();
  const H = createHumanoid(L);
  let p = randomWalkable();
  if (farFromPlayer) for (let i = 0; i < 20 && p.distanceTo(player.pos) < 22; i++) p = randomWalkable();
  H.root.position.copy(p); H.root.rotation.y = R(0, 6.28);
  H.phone = rand() < 0.35;
  scene.add(H.root);
  const n = { H, L, state: 'idle', stateT: R(0.5, 4), target: p.clone(), walkSpeed: R(1.1, 1.8), runSpeed: R(4.2, 5.6), yaw: H.root.rotation.y, rag: null, ragT: 0, hitBy: new Set(), lastPos: p.clone(), stuckT: 0, bubbleT: 0 };
  npcs.push(n);
  return n;
}
function pickTarget(n) {
  const p = n.H.root.position;
  for (let i = 0; i < 12; i++) {
    const ax = rand() < 0.5, d = R(6, 34) * (rand() < 0.5 ? -1 : 1);
    const tx = ax ? p.x + d : p.x + R(-1, 1), tz = ax ? p.z + R(-1, 1) : p.z + d;
    if (walkable(tx, tz) && segmentClear(p.x, p.z, tx, tz)) { n.target.set(tx, 0, tz); return; }
  }
  n.target.copy(randomWalkable());
}
function fleeFrom(n, from, time = 4) {
  if (n.rag) return;
  const p = n.H.root.position;
  let best = null, bestD = -1;
  for (let i = 0; i < 10; i++) {
    const a = Math.atan2(p.x - from.x, p.z - from.z) + R(-1, 1), d = R(12, 22);
    const tx = p.x + Math.sin(a) * d, tz = p.z + Math.cos(a) * d;
    if (!walkable(tx, tz)) continue;
    const dd = Math.hypot(tx - from.x, tz - from.z);
    if (dd > bestD) { bestD = dd; best = [tx, tz]; }
  }
  if (best) n.target.set(best[0], 0, best[1]);
  n.state = 'flee'; n.stateT = time; n.H.phone = false;
}
function updateNPC(n, dt, t) {
  if (n.rag) { updateRagdoll(n, dt); return; }
  const p = n.H.root.position;
  n.stateT -= dt; n.bubbleT -= dt;
  let mode = 'idle', amt = 0;
  if (n.state === 'idle') {
    if (n.stateT <= 0) { pickTarget(n); n.state = 'walk'; n.H.phone = rand() < 0.25; }
  } else {
    const sp = n.state === 'flee' ? n.runSpeed : n.walkSpeed;
    const dx = n.target.x - p.x, dz = n.target.z - p.z, d = Math.hypot(dx, dz);
    if (d < 0.4) {
      if (n.state === 'flee' && n.stateT > 0) fleeFrom(n, player.pos, n.stateT);
      else { n.state = 'idle'; n.stateT = R(1, 6); }
    } else {
      const step = Math.min(d, sp * dt);
      p.x += (dx / d) * step; p.z += (dz / d) * step;
      const want = Math.atan2(dx, dz);
      let diff = ((want - n.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      n.yaw += diff * Math.min(1, dt * 8);
      mode = n.state === 'flee' ? 'flee' : 'walk'; amt = 1;
      if (n.state === 'flee' && n.stateT <= 0) n.state = 'walk';
    }
    // stuck check
    n.stuckT += dt;
    if (n.stuckT > 1) { if (n.lastPos.distanceTo(p) < sp * 0.3) pickTarget(n); n.lastPos.copy(p); n.stuckT = 0; }
  }
  // keep personal space from the player
  const pdx = p.x - player.pos.x, pdz = p.z - player.pos.z, pd = Math.hypot(pdx, pdz);
  if (pd < 0.7 && pd > 1e-4) { p.x = player.pos.x + (pdx / pd) * 0.7; p.z = player.pos.z + (pdz / pd) * 0.7; }
  resolveCircle(p, 0.3);
  n.H.root.rotation.y = n.yaw;
  poseHumanoid(n.H, mode, amt, dt, t);
  n.H.root.updateMatrixWorld(true);
}

/* ============================== ragdolls ============================== */
function ragdollify(n) {
  const H = n.H;
  H.root.updateMatrixWorld(true);
  const jointPos = {};
  for (const [, , pvName] of JOINTS) jointPos[pvName] = H.pv[pvName].getWorldPosition(new V3());
  const bodies = {};
  for (const [name, m] of Object.entries(H.parts)) {
    const wp = m.getWorldPosition(new V3()), wq = m.getWorldQuaternion(new THREE.Quaternion()), he = m.userData.he;
    const body = new CANNON.Body({ mass: PART_MASS[name], material: mRag, linearDamping: 0.04, angularDamping: 0.25, collisionFilterGroup: G_RAG, collisionFilterMask: G_STATIC | G_BALL });
    body.addShape(m.userData.sphere ? new CANNON.Sphere(he.x) : new CANNON.Box(new CANNON.Vec3(he.x, he.y, he.z)));
    body.position.set(wp.x, wp.y, wp.z); body.quaternion.set(wq.x, wq.y, wq.z, wq.w);
    body.npc = n; body.partName = name;
    body.addEventListener('collide', onRagCollide);
    world.addBody(body);
    scene.attach(m);
    bodies[name] = body;
  }
  const constraints = [];
  for (const [a, b, pvName] of JOINTS) {
    const wp = new CANNON.Vec3(jointPos[pvName].x, jointPos[pvName].y, jointPos[pvName].z);
    const c = new CANNON.PointToPointConstraint(bodies[a], bodies[a].pointToLocalFrame(wp), bodies[b], bodies[b].pointToLocalFrame(wp));
    world.addConstraint(c); constraints.push(c);
  }
  n.rag = { bodies, constraints, flailT: 0 };
  n.ragT = 0;
  n.state = 'rag';
}
function setRigidSpin(bodies, base, omega) {
  // give every limb the velocity of one rigid body spinning about the centre of mass → clean, cartoonish flips
  const com = new CANNON.Vec3(); let mass = 0;
  for (const b of Object.values(bodies)) { com.x += b.position.x * b.mass; com.y += b.position.y * b.mass; com.z += b.position.z * b.mass; mass += b.mass; }
  com.scale(1 / mass, com);
  const r = new CANNON.Vec3(), w = new CANNON.Vec3(omega.x, omega.y, omega.z);
  for (const b of Object.values(bodies)) {
    b.position.vsub(com, r);
    const v = w.cross(r);
    b.velocity.set(base.x + v.x, base.y + v.y, base.z + v.z);
    b.angularVelocity.copy(w);
  }
}
function launchRagdoll(n, cat, partName, dir, power, extreme) {
  const B = n.rag.bodies;
  const side = new V3(dir.z, 0, -dir.x).normalize();
  if (cat === 'head') {
    const up = R(7, 9.5) * (extreme ? 1.7 : 1), push = R(6, 9) * power;
    setRigidSpin(B, new V3(dir.x * push, up, dir.z * push), side.clone().multiplyScalar(R(9, 13) * (extreme ? 1.4 : 1)).add(new V3(0, R(-4, 4), 0)));
    B.head.velocity.x += dir.x * 7 * power; B.head.velocity.z += dir.z * 7 * power; B.head.velocity.y += 3;
  } else if (cat === 'legs') {
    setRigidSpin(B, new V3(dir.x * 2 * power, R(3, 4.5), dir.z * 2 * power), side.clone().multiplyScalar(-R(6, 9)));
    B[partName].velocity.x += dir.x * 6; B[partName].velocity.z += dir.z * 6;
  } else if (cat === 'arms') {
    setRigidSpin(B, new V3(dir.x * 3 * power, R(2, 3.2), dir.z * 3 * power), new V3(side.x * 3, R(9, 14) * (rand() < 0.5 ? 1 : -1), side.z * 3));
    B[partName].velocity.x += dir.x * 9; B[partName].velocity.z += dir.z * 9;
  } else {
    setRigidSpin(B, new V3(dir.x * 5 * power, R(2.5, 4), dir.z * 5 * power), side.clone().multiplyScalar(R(4, 7)));
  }
  n.rag.flailT = cat === 'head' ? 1.8 : 1.0;
}
function updateRagdoll(n, dt) {
  n.ragT += dt;
  const { bodies } = n.rag;
  for (const [name, b] of Object.entries(bodies)) {
    const m = n.H.parts[name];
    m.position.copy(b.interpolatedPosition); m.quaternion.copy(b.interpolatedQuaternion);
  }
  if (n.rag.flailT > 0) { // flailing limbs for extra drama
    n.rag.flailT -= dt;
    if (Math.random() < dt * 14) for (const k of ['lArmL', 'lArmR', 'lLegL', 'lLegR', 'uArmL', 'uArmR']) {
      const b = bodies[k]; b.angularVelocity.x += R(-9, 9); b.angularVelocity.y += R(-9, 9); b.angularVelocity.z += R(-9, 9);
    }
  }
  if (n.ragT > 8.5) removeNPC(n, true);
}
function removeNPC(n, respawn) {
  if (n.rag) {
    Object.values(n.rag.bodies).forEach((b) => world.removeBody(b));
    n.rag.constraints.forEach((c) => world.removeConstraint(c));
    Object.values(n.H.parts).forEach((m) => scene.remove(m));
  }
  scene.remove(n.H.root);
  npcs = npcs.filter((x) => x !== n);
  if (respawn) spawnNPC(true);
}
let lastThud = 0;
function onRagCollide(e) {
  const other = e.body;
  const n = e.target.npc;
  if (other.ball && other.ball.live && !other.ball.overkill.has(n) && n.ragT > 0.05) {
    const sp = other.velocity.length();
    if (sp > 3.5) { other.ball.overkill.add(n); award(15, 'OVERKILL', e.target.position, 'small'); }
  } else if (other === groundBody && clock - lastThud > 0.12) {
    const v = e.contact.getImpactVelocityAlongNormal();
    if (Math.abs(v) > 4) { lastThud = clock; SFX.thud(); if (Math.abs(v) > 7) shake = Math.max(shake, 0.12); }
  }
}

/* ============================== balls ============================== */
const BALL_R = 0.14, HIT_R = 0.17;
const ballGeo = new THREE.SphereGeometry(BALL_R, 16, 12), ballMat = new THREE.MeshLambertMaterial({ map: ballTex });
let balls = [];
function spawnBall(origin, vel) {
  const body = new CANNON.Body({ mass: 0.62, material: mBall, linearDamping: 0, angularDamping: 0.1, collisionFilterGroup: G_BALL, collisionFilterMask: G_STATIC | G_BALL | G_RAG });
  body.addShape(new CANNON.Sphere(BALL_R));
  body.position.set(origin.x, origin.y, origin.z); body.velocity.set(vel.x, vel.y, vel.z);
  body.angularVelocity.set(R(-6, 6), R(-3, 3), R(-6, 6));
  const m = mesh(ballGeo, ballMat); m.receiveShadow = false; scene.add(m);
  const ball = { body, mesh: m, origin: origin.clone(), prev: origin.clone(), age: 0, live: true, bounces: 0, overkill: new Set(), swished: false, lastBounce: 0 };
  body.ball = ball;
  body.addEventListener('collide', (e) => {
    if (e.body.npc) return;
    const v = Math.abs(e.contact.getImpactVelocityAlongNormal());
    if (v > 1.2 && clock - ball.lastBounce > 0.06) { ball.lastBounce = clock; SFX.bounce(v); }
    if (v > 2 && ball.age > 0.05) ball.bounces++;
    if (e.body === groundBody && ball.live && v > 2) nearMiss(ball);
  });
  world.addBody(body);
  balls.push(ball);
  if (balls.length > 18) removeBall(balls[0]);
}
function removeBall(b) { world.removeBody(b.body); scene.remove(b.mesh); balls = balls.filter((x) => x !== b); }
function nearMiss(ball) {
  if (ball.nearDone) return; ball.nearDone = true;
  const p = ball.body.position;
  for (const n of npcs) {
    if (n.rag) continue;
    const d = Math.hypot(n.H.root.position.x - p.x, n.H.root.position.z - p.z);
    if (d < 3.2) { fleeFrom(n, new V3(p.x, 0, p.z), 3.5); if (n.bubbleT <= 0 && Math.random() < 0.6) { bubble(n, pick(LINES.near)); SFX.yelp(); } }
  }
}
const _seg = new V3(), _loc = new V3();
function findHit(ball) {
  const p0 = ball.prev, p1 = ball.body.position;
  _seg.set(p1.x - p0.x, p1.y - p0.y, p1.z - p0.z);
  const len = _seg.length(); const steps = Math.max(1, Math.ceil(len / 0.07));
  for (const n of npcs) {
    if (n.rag) continue;
    const rp = n.H.root.position;
    if (Math.hypot(rp.x - p1.x, rp.z - p1.z) > 2 + len && Math.hypot(rp.x - p0.x, rp.z - p0.z) > 2 + len) continue;
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const px = p0.x + _seg.x * t, py = p0.y + _seg.y * t, pz = p0.z + _seg.z * t;
      if (py > rp.y + n.H.height + 0.4 || py < -0.2) continue;
      let best = null, bestD = Infinity;
      for (const [name, m] of Object.entries(n.H.parts)) {
        _loc.set(px, py, pz); m.worldToLocal(_loc);
        const he = m.userData.he; let d;
        if (m.userData.sphere) d = _loc.length() - he.x;
        else { const dx = Math.max(Math.abs(_loc.x) - he.x, 0), dy = Math.max(Math.abs(_loc.y) - he.y, 0), dz = Math.max(Math.abs(_loc.z) - he.z, 0); d = Math.sqrt(dx * dx + dy * dy + dz * dz); }
        if (d < HIT_R) { if (name === 'head') { best = name; bestD = -1; break; } if (d < bestD) { bestD = d; best = name; } }
      }
      if (best) return { n, part: best, point: new V3(px, py, pz) };
    }
  }
  return null;
}
function updateBalls(dt) {
  for (const b of [...balls]) {
    b.age += dt;
    const p = b.body.position;
    if (b.live) {
      const hit = findHit(b);
      if (hit) onHit(hit, b);
      // swish check
      if (!b.swished) for (const h of city.hoops) {
        if (b.prev.y > h.y && p.y <= h.y && Math.hypot(p.x - h.x, p.z - h.z) < 0.2) {
          b.swished = true; SFX.swish(); award(250, 'SWISH!', h, 'big');
          banner('SWISH!', 'Nothing but net · +250', 'swish');
        }
      }
      if (b.body.velocity.length() < 3 && b.age > 0.3) b.live = false;
    }
    b.prev.set(p.x, p.y, p.z);
    b.mesh.position.copy(b.body.interpolatedPosition); b.mesh.quaternion.copy(b.body.interpolatedQuaternion);
    if (b.age > 14 || p.y < -5) removeBall(b);
  }
}

/* ============================== scoring ============================== */
const stats = { score: 0, hits: 0, heads: 0, longest: 0, bestCombo: 0, combo: 0, lastHit: -99 };
let clock = 0;
function resetStats() { Object.assign(stats, { score: 0, hits: 0, heads: 0, longest: 0, bestCombo: 0, combo: 0, lastHit: -99 }); updateHUD(true); }
function award(pts, label, pos, size) {
  stats.score += pts;
  popup(`+${pts}${label ? ' ' + label : ''}`, new V3(pos.x, pos.y + 0.4, pos.z), size === 'big' ? 'pop big' : size === 'small' ? 'pop small' : 'pop');
  updateHUD();
}
function onHit({ n, part, point }, ball) {
  const cat = PART_CAT[part];
  const dist = Math.hypot(point.x - ball.origin.x, point.z - ball.origin.z);
  const v = ball.body.velocity; const speed = Math.hypot(v.x, v.y, v.z);
  const dir = new V3(v.x, 0, v.z).normalize();
  // combo
  if (clock - stats.lastHit < 4) stats.combo++; else stats.combo = 1;
  stats.lastHit = clock; stats.bestCombo = Math.max(stats.bestCombo, stats.combo);
  const distMult = 1 + dist / 15;
  const bank = ball.bounces > 0 ? 1.5 : 1;
  const moving = n.state === 'flee' ? 1.25 : 1;
  const comboMult = 1 + (stats.combo - 1) * 0.25;
  const pts = Math.round(PART_BASE[part] * distMult * bank * moving * comboMult);
  stats.score += pts; stats.hits++; if (cat === 'head') stats.heads++;
  stats.longest = Math.max(stats.longest, dist);
  const tags = [];
  if (dist >= 50) tags.push('FROM DOWNTOWN'); else if (dist >= 30) tags.push('LONG RANGE');
  if (bank > 1) tags.push('BANK SHOT'); if (moving > 1) tags.push('MOVING TARGET');
  if (stats.combo >= 2) tags.push(`COMBO ×${stats.combo}`);
  // physics: launch them
  ragdollify(n);
  launchRagdoll(n, cat, part, dir, clamp(speed / 18, 0.8, 1.6), cat === 'head' && dist > 38);
  ball.body.velocity.set(-v.x * 0.25, 3 + Math.abs(v.y) * 0.1, -v.z * 0.25);
  ball.live = false;
  // feedback
  burst(point, cat === 'head' ? 34 : 14, cat === 'head');
  const who = `${n.L.name}, ${n.L.age}, ${n.L.job}`;
  feed(`+${pts} ${PART_LABEL[part]} · ${dist.toFixed(0)} m · ${who}`, cat === 'head');
  popup(`+${pts}`, point, cat === 'head' ? 'pop big' : 'pop');
  if (tags.length) popup(tags.join(' · '), point.clone().add(new V3(0, 0.6, 0)), 'pop tag');
  bubble(n, pick(LINES[cat]), cat === 'head');
  if (stats.combo >= 2) SFX.combo(stats.combo);
  for (const o of npcs) if (o !== n && !o.rag && o.H.root.position.distanceTo(n.H.root.position) < 14) {
    fleeFrom(o, n.H.root.position, R(3, 6));
    if (o.bubbleT <= 0 && Math.random() < 0.35) bubble(o, pick(LINES.near));
  }
  if (cat === 'head') {
    SFX.headshot();
    banner(dist > 38 ? 'ORBITAL HEADSHOT!' : 'HEADSHOT!', `${who} · ${dist.toFixed(1)} m · +${pts}`, 'head');
    flash(); shake = 0.6;
    slowmo = 1.6;
    if (killcamOn) startKillcam(n);
  } else {
    SFX.hit(); shake = Math.max(shake, 0.18);
    if (cat === 'body' && part === 'pelvis' && Math.random() < 0.5) popup('Ooooh, the hips', point.clone().add(new V3(0, 1, 0)), 'pop tag');
  }
  updateHUD();
}

/* ============================== particles ============================== */
const parts = [];
const partGeo = new THREE.BoxGeometry(0.07, 0.07, 0.07);
const starGeo = new THREE.OctahedronGeometry(0.09);
function burst(p, count, head) {
  const cols = head ? [0xffffff, 0xffd23f, 0xff5a1f, 0x29e0ff] : [0xffffff, 0xffd23f];
  for (let i = 0; i < count; i++) {
    const m = new THREE.Mesh(head && i % 3 === 0 ? starGeo : partGeo, basic(pick(cols)));
    m.position.copy(p); scene.add(m);
    const s = head ? R(3, 9) : R(2, 5);
    const v = new V3(R(-1, 1), R(0.2, 1.4), R(-1, 1)).normalize().multiplyScalar(s);
    parts.push({ m, v, life: R(0.5, 1.1), spin: new V3(R(-10, 10), R(-10, 10), R(-10, 10)) });
  }
  if (head) for (let i = 0; i < 3; i++) { // a couple of teeth, for science
    const m = new THREE.Mesh(boxGeo(0.04, 0.06, 0.03), basic(0xfffbea)); m.position.copy(p); scene.add(m);
    parts.push({ m, v: new V3(R(-3, 3), R(3, 6), R(-3, 3)), life: 1.6, spin: new V3(R(-15, 15), R(-15, 15), 0), bounce: true });
  }
}
function updateParticles(dt) {
  for (let i = parts.length - 1; i >= 0; i--) {
    const q = parts[i]; q.life -= dt;
    q.v.y -= 9.8 * dt; q.m.position.addScaledVector(q.v, dt);
    if (q.m.position.y < 0.03) { q.m.position.y = 0.03; q.v.y *= q.bounce ? -0.5 : -0.2; q.v.x *= 0.7; q.v.z *= 0.7; }
    q.m.rotation.x += q.spin.x * dt; q.m.rotation.y += q.spin.y * dt; q.m.rotation.z += q.spin.z * dt;
    q.m.scale.setScalar(Math.min(1, q.life * 3));
    if (q.life <= 0) { scene.remove(q.m); parts.splice(i, 1); }
  }
}

/* ============================== HUD / DOM ============================== */
const ui = $('#ui'), popLayer = $('#pops');
const pops = [];
function popup(text, pos, cls = 'pop', life = 1.3) {
  const el = document.createElement('div'); el.className = cls; el.textContent = text; popLayer.appendChild(el);
  pops.push({ el, pos: pos.clone(), life, max: life, follow: null });
}
function bubble(n, text, big = false) {
  n.bubbleT = 2.5;
  const el = document.createElement('div'); el.className = 'bubble' + (big ? ' big' : ''); el.textContent = text; popLayer.appendChild(el);
  pops.push({ el, pos: new V3(), life: 2.2, max: 2.2, follow: n.H.parts.head });
}
const _sp = new V3();
function updatePops(rdt) {
  const w = window.innerWidth, h = window.innerHeight;
  for (let i = pops.length - 1; i >= 0; i--) {
    const p = pops[i]; p.life -= rdt;
    if (p.life <= 0) { p.el.remove(); pops.splice(i, 1); continue; }
    if (p.follow) { p.follow.getWorldPosition(_sp); _sp.y += 0.45; }
    else { _sp.copy(p.pos); _sp.y += (1 - p.life / p.max) * 1.4; }
    _sp.project(camera);
    if (_sp.z > 1 || _sp.z < -1) { p.el.style.opacity = 0; continue; }
    const x = (_sp.x * 0.5 + 0.5) * w, y = (-_sp.y * 0.5 + 0.5) * h;
    p.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
    p.el.style.opacity = Math.min(1, p.life * 3);
  }
}
function clearPops() { pops.forEach((p) => p.el.remove()); pops.length = 0; }
const feedEl = $('#feed');
function feed(text, head) {
  const el = document.createElement('div'); el.className = 'feed-row' + (head ? ' head' : ''); el.textContent = text;
  feedEl.prepend(el);
  while (feedEl.children.length > 4) feedEl.lastChild.remove();
  setTimeout(() => el.classList.add('fade'), 4200);
  setTimeout(() => el.remove(), 5000);
}
const bannerEl = $('#banner');
function banner(title, sub, kind) {
  bannerEl.className = 'banner ' + kind;
  bannerEl.querySelector('.b-title').textContent = title;
  bannerEl.querySelector('.b-sub').textContent = sub;
  void bannerEl.offsetWidth; bannerEl.classList.add('show');
  clearTimeout(banner.t); banner.t = setTimeout(() => bannerEl.classList.remove('show'), 2200);
}
function flash() { const f = $('#flash'); f.classList.remove('on'); void f.offsetWidth; f.classList.add('on'); }
let shownScore = -1, shownCombo = -1;
function updateHUD(force) {
  if (force || stats.score !== shownScore) { $('#score').textContent = stats.score.toLocaleString('en-US'); shownScore = stats.score; }
  const live = clock - stats.lastHit < 4 && stats.combo >= 2 ? stats.combo : 0;
  if (force || live !== shownCombo) { const c = $('#combo'); c.textContent = live ? `COMBO ×${live}` : ''; c.classList.toggle('on', !!live); shownCombo = live; }
  $('#heads').textContent = `${stats.heads} headshot${stats.heads === 1 ? '' : 's'} · ${stats.hits} hit${stats.hits === 1 ? '' : 's'}`;
}

/* ============================== camera / aim ============================== */
const raycaster = new THREE.Raycaster();
const aimPoint = new V3(); let aimHitPart = null;
let shake = 0, slowmo = 0, killcam = null;
let killcamOn = loadPref('hh_killcam', true);
function lookDir(yaw, pitch, out = new V3()) { return out.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)); }
const camPos = new V3(), camDir = new V3();
function updateCamera(rdt) {
  if (killcam) {
    killcam.t += rdt;
    const hp = killcam.n.H.parts.head.getWorldPosition(_a);
    killcam.look.lerp(hp, 1 - Math.exp(-rdt * 10));
    killcam.angle += rdt * 0.7;
    const r = 3.6 + killcam.t * 0.8;
    _b.set(killcam.look.x + Math.cos(killcam.angle) * r, Math.max(0.6, killcam.look.y + 1.0), killcam.look.z + Math.sin(killcam.angle) * r);
    camera.position.lerp(_b, 1 - Math.exp(-rdt * (killcam.t < 0.1 ? 40 : 6)));
    camera.lookAt(killcam.look);
    if (killcam.t > killcam.dur) endKillcam();
  } else {
    const pivot = _a.copy(player.pos); pivot.y += 1.62;
    lookDir(player.yaw, player.pitch, camDir);
    const right = _b.set(-Math.cos(player.yaw), 0, Math.sin(player.yaw));
    const desired = _c.copy(pivot).addScaledVector(camDir, -3.5).addScaledVector(right, 0.95); desired.y += 0.25;
    // keep the camera out of walls
    const toCam = desired.clone().sub(pivot); const dl = toCam.length(); toCam.normalize();
    raycaster.set(pivot, toCam); raycaster.far = dl;
    const hits = raycaster.intersectObjects(city.blockers, false);
    if (hits.length) desired.copy(pivot).addScaledVector(toCam, Math.max(0.4, hits[0].distance - 0.3));
    if (desired.y < 0.3) desired.y = 0.3;
    camPos.lerp(desired, 1 - Math.exp(-rdt * 25));
    camera.position.copy(camPos);
    camera.lookAt(_b.copy(camPos).add(camDir));
  }
  if (shake > 0) {
    camera.position.x += R(-1, 1) * shake * 0.25; camera.position.y += R(-1, 1) * shake * 0.25;
    shake = Math.max(0, shake - rdt * 1.6);
  }
}
function startKillcam(n) {
  const hp = n.H.parts.head.getWorldPosition(new V3());
  const a = Math.atan2(player.pos.z - hp.z, player.pos.x - hp.x) + R(0.9, 1.4) * (Math.random() < 0.5 ? 1 : -1);
  killcam = { n, t: 0, dur: 2.0, angle: a, look: hp.clone() };
  document.body.classList.add('cine');
}
function endKillcam() {
  killcam = null; document.body.classList.remove('cine');
  camPos.copy(camera.position);
}
const _aimTargets = [];
function updateAim() {
  _aimTargets.length = 0;
  for (const o of city.aim) _aimTargets.push(o);
  for (const n of npcs) if (!n.rag) for (const m of Object.values(n.H.parts)) _aimTargets.push(m);
  lookDir(player.yaw, player.pitch, camDir);
  raycaster.set(camera.position, camDir); raycaster.far = 120;
  const hits = raycaster.intersectObjects(_aimTargets, false);
  aimHitPart = null;
  const minD = camera.position.distanceTo(player.pos) + 0.6;
  const h = hits.find((x) => x.distance > minD);
  if (h) { aimPoint.copy(h.point); aimHitPart = h.object.userData.part || null; }
  else aimPoint.copy(camera.position).addScaledVector(camDir, 90);
  const ch = $('#crosshair');
  ch.classList.toggle('npc', !!aimHitPart); ch.classList.toggle('head', aimHitPart === 'head');
}

/* ============================== throwing ============================== */
const MAX_RANGE = 80;
function throwOrigin(out) {
  const right = _b.set(-Math.cos(player.yaw), 0, Math.sin(player.yaw));
  return out.copy(player.pos).add(new V3(0, 1.95, 0)).addScaledVector(right, 0.28).add(new V3(Math.sin(player.yaw) * 0.3, 0, Math.cos(player.yaw) * 0.3));
}
function solveThrow(origin, target) {
  const d = target.clone().sub(origin);
  let horiz = Math.hypot(d.x, d.z);
  if (horiz > MAX_RANGE) { d.multiplyScalar(MAX_RANGE / horiz); horiz = MAX_RANGE; }
  const t = 0.28 + horiz / 27;
  return { v: new V3(d.x / t, d.y / t + 0.5 * 9.82 * t, d.z / t), t };
}
function doThrow() {
  if (player.cooldown > 0 || state !== 'play' || killcam) return;
  initAudio();
  player.yaw = player.yaw; player.modelYaw = player.yaw;
  const o = throwOrigin(new V3());
  const { v } = solveThrow(o, aimPoint);
  spawnBall(o, v);
  player.cooldown = 0.36; player.throwAnim = 0.28; player.aimFace = 1.2;
  SFX.throw();
}
// trajectory preview
const arcPts = 40;
const arcGeo = new THREE.BufferGeometry(); arcGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(arcPts * 3), 3));
const arcLine = new THREE.Line(arcGeo, new THREE.LineDashedMaterial({ color: 0xffffff, dashSize: 0.35, gapSize: 0.25, transparent: true, opacity: 0.85, depthTest: false }));
arcLine.renderOrder = 10; arcLine.frustumCulled = false; scene.add(arcLine); arcLine.visible = false;
const ring = new THREE.Mesh(new THREE.RingGeometry(0.28, 0.4, 24), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, depthTest: false, side: THREE.DoubleSide }));
ring.renderOrder = 10; scene.add(ring); ring.visible = false;
function updateArc() {
  const show = holding && state === 'play' && !killcam;
  arcLine.visible = ring.visible = show;
  if (!show) return;
  const o = throwOrigin(new V3()); const { v, t } = solveThrow(o, aimPoint);
  const a = arcGeo.attributes.position;
  for (let i = 0; i < arcPts; i++) { const s = (i / (arcPts - 1)) * t; a.setXYZ(i, o.x + v.x * s, o.y + v.y * s - 4.91 * s * s, o.z + v.z * s); }
  a.needsUpdate = true; arcGeo.computeBoundingSphere(); arcLine.computeLineDistances();
  ring.position.set(o.x + v.x * t, o.y + v.y * t - 4.91 * t * t + 0.02, o.z + v.z * t);
  ring.lookAt(camera.position);
  ring.material.color.setHex(aimHitPart === 'head' ? 0xff3d5a : aimHitPart ? 0xffd23f : 0xffffff);
}

/* ============================== input ============================== */
const keys = {};
let holding = false;
const stick = { id: null, ox: 0, oy: 0, x: 0, y: 0 };
let lookId = null, lookX = 0, lookY = 0;
let aimId = null, aimX = 0, aimY = 0;
let mouseLook = null; // fallback drag-look on desktop without pointer lock
const isTouch = window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
document.body.classList.toggle('touch', isTouch);
const stickEl = $('#stick'), knobEl = $('#knob'), throwBtn = $('#throwBtn');
const LOOK_SENS = 0.0058, AIM_SENS = 0.0036;
function look(dx, dy, s) { player.yaw -= dx * s; player.pitch = clamp(player.pitch - dy * s, -0.75, 0.95); }
ui.addEventListener('pointerdown', (e) => {
  initAudio();
  if (killcam && state === 'play') { killcam.t = killcam.dur; return; }
  if (state !== 'play') return;
  if (e.target.closest('button') && e.target !== throwBtn && !throwBtn.contains(e.target)) return;
  if (e.pointerType === 'mouse') {
    if (document.pointerLockElement) { if (e.button === 0) holding = true; return; }
    if (!e.target.closest('#throwBtn')) { try { const r = canvas.requestPointerLock && canvas.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (err) { /* not allowed here */ } }
    mouseLook = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now() };
    holding = true;
    return;
  }
  e.preventDefault();
  if (throwBtn.contains(e.target)) { aimId = e.pointerId; aimX = e.clientX; aimY = e.clientY; holding = true; throwBtn.classList.add('down'); return; }
  if (e.clientX < window.innerWidth * 0.45 && stick.id === null) {
    stick.id = e.pointerId; stick.ox = e.clientX; stick.oy = e.clientY; stick.x = stick.y = 0;
    stickEl.style.left = e.clientX + 'px'; stickEl.style.top = e.clientY + 'px'; stickEl.classList.add('on');
    knobEl.style.transform = 'translate(-50%,-50%)';
  } else if (lookId === null) { lookId = e.pointerId; lookX = e.clientX; lookY = e.clientY; }
}, { passive: false });
window.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'mouse') {
    if (mouseLook && !document.pointerLockElement) { look(e.clientX - mouseLook.x, e.clientY - mouseLook.y, 0.0042); mouseLook.x = e.clientX; mouseLook.y = e.clientY; }
    return;
  }
  if (e.pointerId === stick.id) {
    let dx = e.clientX - stick.ox, dy = e.clientY - stick.oy; const d = Math.hypot(dx, dy), max = 56;
    if (d > max) { dx *= max / d; dy *= max / d; }
    stick.x = dx / max; stick.y = dy / max;
    knobEl.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
  } else if (e.pointerId === lookId) { look(e.clientX - lookX, e.clientY - lookY, LOOK_SENS); lookX = e.clientX; lookY = e.clientY; }
  else if (e.pointerId === aimId) { look(e.clientX - aimX, e.clientY - aimY, AIM_SENS); aimX = e.clientX; aimY = e.clientY; }
}, { passive: true });
function endPointer(e) {
  if (e.pointerType === 'mouse') {
    if (document.pointerLockElement) { if (holding && e.button === 0) { holding = false; doThrow(); } return; }
    if (mouseLook) {
      const moved = Math.hypot(e.clientX - mouseLook.sx, e.clientY - mouseLook.sy);
      if (moved < 8 || throwBtn.contains(e.target)) doThrow();
      mouseLook = null; holding = false;
    }
    return;
  }
  if (e.pointerId === stick.id) { stick.id = null; stick.x = stick.y = 0; stickEl.classList.remove('on'); }
  if (e.pointerId === lookId) lookId = null;
  if (e.pointerId === aimId) { aimId = null; holding = false; throwBtn.classList.remove('down'); doThrow(); }
}
window.addEventListener('pointerup', endPointer);
window.addEventListener('pointercancel', (e) => { if (e.pointerId === aimId) { aimId = null; holding = false; throwBtn.classList.remove('down'); } endPointer(e); });
document.addEventListener('mousemove', (e) => { if (document.pointerLockElement && state === 'play' && !killcam) look(e.movementX, e.movementY, 0.0022); });
let hadLock = false;
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement) hadLock = true;
  else if (hadLock && state === 'play') { hadLock = false; holding = false; pause(); }
});
window.addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (e.code === 'Space' && state === 'play') { holding = true; e.preventDefault(); }
  if (e.code === 'Escape' || e.code === 'KeyP') { if (state === 'play') pause(); else if (state === 'paused') resume(); }
  if (e.code === 'KeyK' && killcam) killcam.t = killcam.dur;
});
window.addEventListener('keyup', (e) => {
  keys[e.code] = false;
  if (e.code === 'Space' && holding && state === 'play') { holding = false; doThrow(); }
});
document.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('gesturestart', (e) => e.preventDefault());

/* ============================== player update ============================== */
function updatePlayer(dt, t) {
  let f = 0, s = 0;
  if (!killcam) {
    if (keys.KeyW || keys.ArrowUp) f += 1; if (keys.KeyS || keys.ArrowDown) f -= 1;
    if (keys.KeyD || keys.ArrowRight) s += 1; if (keys.KeyA || keys.ArrowLeft) s -= 1;
    if (stick.id !== null) { f -= stick.y; s += stick.x; }
  }
  const mag = Math.min(1, Math.hypot(f, s));
  const sprint = keys.ShiftLeft || keys.ShiftRight || (stick.id !== null && Math.hypot(stick.x, stick.y) > 0.92);
  const speed = (sprint ? 7.2 : 4.4) * mag;
  const fx = Math.sin(player.yaw), fz = Math.cos(player.yaw), rx = -Math.cos(player.yaw), rz = Math.sin(player.yaw);
  let mx = fx * f + rx * s, mz = fz * f + rz * s; const ml = Math.hypot(mx, mz);
  if (ml > 0.01) { mx /= ml; mz /= ml; player.pos.x += mx * speed * dt; player.pos.z += mz * speed * dt; }
  resolveCircle(player.pos, 0.35);
  // facing: aim direction while holding/just threw, otherwise direction of travel
  player.aimFace -= dt;
  let want = player.modelYaw;
  if (holding || player.aimFace > 0) want = player.yaw; else if (ml > 0.01) want = Math.atan2(mx, mz);
  const diff = ((want - player.modelYaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  player.modelYaw += diff * Math.min(1, dt * 14);
  const H = player.H; H.root.position.copy(player.pos); H.root.rotation.y = player.modelYaw;
  poseHumanoid(H, mag > 0.05 ? (sprint ? 'run' : 'walk') : 'idle', mag, dt, t);
  // arm: wind-up while aiming, snap forward on release
  player.cooldown -= dt; player.throwAnim -= dt;
  const sh = H.pv.shoulderR, el = H.pv.elbowR;
  if (player.throwAnim > 0) { const k = player.throwAnim / 0.28; sh.rotation.set(lerp(-1.1, -2.9, k), 0, 0.1); el.rotation.x = lerp(-0.1, -1.2, k); }
  else if (holding) { sh.rotation.set(-2.9, 0, 0.15); el.rotation.x = -1.3; }
  else if (player.cooldown <= 0 && mag < 0.05) { sh.rotation.set(-0.5, 0, 0.1); el.rotation.x = -1.1; }
  player.heldBall.visible = player.cooldown <= 0;
}

/* ============================== game flow ============================== */
let state = 'menu', mode = 'free', timeLeft = 0;
let seed = loadPref('hh_seed', Math.floor(Math.random() * 1e6));
let bestBlitz = loadPref('hh_best', 0);
function buildWorld(newSeed) {
  seed = newSeed; savePref('hh_seed', seed);
  balls.forEach((b) => { world.removeBody(b.body); scene.remove(b.mesh); }); balls = [];
  [...npcs].forEach((n) => removeNPC(n, false)); npcs = [];
  parts.forEach((q) => scene.remove(q.m)); parts.length = 0; clearPops();
  const T = generateCity(seed);
  player.pos.copy(city.spawn); player.yaw = Math.PI / 4; player.pitch = 0.08; player.modelYaw = player.yaw;
  if (!player.H) buildPlayer();
  for (let i = 0; i < NPC_COUNT; i++) spawnNPC(false);
  // nudge any NPC spawned on top of the player
  npcs.forEach((n) => { if (n.H.root.position.distanceTo(player.pos) < 4) n.H.root.position.copy(randomWalkable()); });
  updateCityLabel(T);
  applyQuality();
  camPos.copy(player.pos).add(new V3(-2, 2.2, -3));
}
function updateCityLabel(T) {
  document.querySelectorAll('.city-name').forEach((e) => (e.textContent = T.name));
  document.querySelectorAll('.city-seed').forEach((e) => (e.textContent = `seed ${String(seed).padStart(6, '0')}`));
  $('#bestBlitz').textContent = bestBlitz ? bestBlitz.toLocaleString('en-US') : '—';
}
function show(id) { ['#menu', '#pause', '#results'].forEach((s) => $(s).hidden = s !== id); document.body.classList.toggle('in-menu', !!id); }
function startGame(m) {
  mode = m; resetStats();
  player.pos.copy(city.spawn); player.yaw = Math.PI / 4; player.pitch = 0.08;
  timeLeft = mode === 'blitz' ? 120 : 0;
  $('#timer').hidden = mode !== 'blitz';
  state = 'play'; show(null);
  clock = 0; stats.lastHit = -99;
  if (killcam) endKillcam();
}
function pause() { if (state !== 'play') return; state = 'paused'; holding = false; show('#pause'); if (document.pointerLockElement) document.exitPointerLock(); }
function resume() { state = 'play'; show(null); }
function endBlitz() {
  state = 'over'; holding = false; SFX.buzzer();
  if (document.pointerLockElement) document.exitPointerLock();
  const isBest = stats.score > bestBlitz;
  if (isBest) { bestBlitz = stats.score; savePref('hh_best', bestBlitz); }
  $('#r-score').textContent = stats.score.toLocaleString('en-US');
  $('#r-best').textContent = isBest ? 'New personal best' : `Best: ${bestBlitz.toLocaleString('en-US')}`;
  $('#r-hits').textContent = stats.hits; $('#r-heads').textContent = stats.heads;
  $('#r-long').textContent = `${stats.longest.toFixed(1)} m`; $('#r-combo').textContent = `×${stats.bestCombo}`;
  const acc = stats.hits ? Math.round((stats.heads / stats.hits) * 100) : 0;
  $('#r-acc').textContent = `${acc}%`;
  updateCityLabel(city.theme);
  setTimeout(() => show('#results'), 900);
}
function bind(id, fn) { $(id).addEventListener('click', (e) => { e.stopPropagation(); initAudio(); fn(); }); }
bind('#btnFree', () => startGame('free'));
bind('#btnBlitz', () => startGame('blitz'));
bind('#btnNewCity', () => buildWorld(Math.floor(Math.random() * 1e6)));
bind('#btnPause', () => pause());
bind('#btnResume', () => resume());
bind('#btnPauseCity', () => { buildWorld(Math.floor(Math.random() * 1e6)); startGame(mode); });
bind('#btnQuit', () => { state = 'menu'; show('#menu'); updateCityLabel(city.theme); });
bind('#btnAgain', () => startGame(mode));
bind('#btnResultsMenu', () => { state = 'menu'; show('#menu'); });
bind('#btnResultsCity', () => { buildWorld(Math.floor(Math.random() * 1e6)); startGame(mode); });
function syncToggles() {
  $('#btnSound').textContent = `Sound: ${soundOn ? 'On' : 'Off'}`;
  $('#btnQuality').textContent = `Graphics: ${quality === 'high' ? 'High' : 'Battery saver'}`;
  $('#btnKill').textContent = `Headshot cam: ${killcamOn ? 'On' : 'Off'}`;
}
bind('#btnSound', () => { soundOn = !soundOn; savePref('hh_sound', soundOn); if (master) master.gain.value = soundOn ? 0.75 : 0; syncToggles(); });
bind('#btnQuality', () => { quality = quality === 'high' ? 'low' : 'high'; savePref('hh_quality', quality); applyQuality(); syncToggles(); });
bind('#btnKill', () => { killcamOn = !killcamOn; savePref('hh_killcam', killcamOn); syncToggles(); });
syncToggles();
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

/* ============================== main loop ============================== */
let last = performance.now(), menuAngle = 0, gameTime = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const rdt = Math.min(0.05, (now - last) / 1000); last = now;
  let ts = 1;
  if (slowmo > 0) { slowmo -= rdt; ts = slowmo > 0.45 ? 0.16 : lerp(1, 0.16, Math.max(0, slowmo) / 0.45); }
  const running = state === 'play' || state === 'over';
  const dt = rdt * ts;
  if (state === 'menu' || state === 'paused') {
    if (state === 'menu') {
      menuAngle += rdt * 0.06;
      const t = now / 1000; gameTime += rdt;
      npcs.forEach((n) => updateNPC(n, rdt, gameTime));
      world.step(1 / 60, rdt, 3);
      npcs.forEach((n) => { if (n.rag) updateRagdoll(n, 0); });
      camera.position.set(Math.cos(menuAngle) * 95, 48, Math.sin(menuAngle) * 95);
      camera.lookAt(0, 0, 0);
      player.H.root.position.copy(player.pos);
      void t;
    }
  } else if (running) {
    clock += dt; gameTime += dt;
    updatePlayer(dt, gameTime);
    npcs.forEach((n) => updateNPC(n, dt, gameTime));
    world.step(1 / 60, dt, 4);
    npcs.forEach((n) => { if (n.rag) { for (const [name, b] of Object.entries(n.rag.bodies)) { const m = n.H.parts[name]; m.position.copy(b.interpolatedPosition); m.quaternion.copy(b.interpolatedQuaternion); } } });
    updateBalls(dt);
    updateParticles(dt);
    updateCamera(rdt);
    if (state === 'play') { updateAim(); updateArc(); }
    else { arcLine.visible = ring.visible = false; }
    if (mode === 'blitz' && state === 'play' && !killcam) {
      timeLeft -= rdt;
      const s = Math.max(0, Math.ceil(timeLeft));
      $('#timer').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
      $('#timer').classList.toggle('low', s <= 10);
      if (timeLeft <= 0) endBlitz();
    }
    updateHUD();
  }
  // sun & shadows follow whoever we're looking at
  const focus = state === 'menu' ? _c.set(0, 0, 0) : player.pos;
  const sd = sun.userData.dir || new V3(0.5, 1, 0.3);
  sun.position.copy(focus).addScaledVector(sd, 80); sun.target.position.copy(focus);
  if (state === 'menu') { Object.assign(sun.shadow.camera, { left: -150, right: 150, top: 150, bottom: -150, far: 300 }); }
  else Object.assign(sun.shadow.camera, { left: -38, right: 38, top: 38, bottom: -38, far: 180 });
  sun.shadow.camera.updateProjectionMatrix();
  updatePops(rdt);
  renderer.render(scene, camera);
}

/* ============================== boot ============================== */
buildWorld(seed);
show('#menu');
document.body.classList.add('ready');
requestAnimationFrame(frame);

// small hook for automated testing / debugging
window.__hoop = {
  get state() { return state; }, stats, npcs: () => npcs, player, startGame, buildWorld,
  aimAtNearestHead() {
    let best = null, bd = Infinity;
    for (const n of npcs) { if (n.rag) continue; const d = n.H.root.position.distanceTo(player.pos); if (d > 6 && d < bd) { bd = d; best = n; } }
    if (!best) return null;
    const hp = best.H.parts.head.getWorldPosition(new V3());
    const o = throwOrigin(new V3()); const dx = hp.x - o.x, dz = hp.z - o.z;
    player.yaw = Math.atan2(dx, dz); aimPoint.copy(hp);
    const { v } = solveThrow(o, hp); best.state = 'idle'; best.stateT = 5;
    spawnBall(o, v); return bd;
  },
};
