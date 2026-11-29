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
// Pixel-art pipeline: the 3D scene is drawn into a small render target (about 300 px on the short side),
// then a post pass adds dark sprite-style outlines from depth, quantises colour with an ordered dither,
// and the canvas is scaled up with hard, nearest-neighbour pixels.
const canvas = $('#game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(65, 1, 0.1, 600);
const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -38, right: 38, top: 38, bottom: -38, near: 1, far: 180 });
sun.shadow.bias = -0.0008;
scene.add(sun, sun.target);
const fill = new THREE.DirectionalLight(0x9a8cff, 0.6);
scene.add(fill, fill.target);

let quality = loadPref('hh_quality', 'high');
const PIX_SHORT = { high: 560, low: 360 };
let rt = null;
const postMat = new THREE.ShaderMaterial({
  uniforms: { tColor: { value: null }, tDepth: { value: null }, res: { value: new THREE.Vector2(1, 1) }, cNear: { value: camera.near }, cFar: { value: camera.far } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: `
    #include <packing>
    uniform sampler2D tColor; uniform sampler2D tDepth; uniform vec2 res; uniform float cNear; uniform float cFar;
    varying vec2 vUv;
    float vz(vec2 uv) { return -perspectiveDepthToViewZ(texture2D(tDepth, uv).x, cNear, cFar); }
    float bayer2(vec2 a) { a = floor(a); return fract(dot(a, vec2(0.5, a.y * 0.75))); }
    float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }
    void main() {
      vec2 px = 1.0 / res;
      vec3 col = texture2D(tColor, vUv).rgb;
      float d = vz(vUv);
      float m = max(max(vz(vUv + vec2(px.x, 0.0)), vz(vUv - vec2(px.x, 0.0))), max(vz(vUv + vec2(0.0, px.y)), vz(vUv - vec2(0.0, px.y))));
      float edge = step(0.22 + d * 0.05, m - d) * (1.0 - smoothstep(40.0, 100.0, d));
      col *= 1.15;
      col = clamp((col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14), 0.0, 1.0);
      gl_FragColor = vec4(col, 1.0);
      #include <colorspace_fragment>
      vec3 c = gl_FragColor.rgb;
      float lum = dot(c, vec3(0.299, 0.587, 0.114));
      c = mix(vec3(lum), c, 1.12);
      c = clamp((c - 0.5) * 1.06 + 0.5, 0.0, 1.0);
      c = mix(c, c * vec3(0.26, 0.16, 0.32), edge);
      float lv = 34.0;
      c = floor(c * lv + 0.5 + (bayer4(gl_FragCoord.xy) - 0.5) * 0.55) / lv;
      gl_FragColor = vec4(c, 1.0);
    }`,
  depthTest: false, depthWrite: false,
});
const postScene = new THREE.Scene(), postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const postQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), postMat); postQuad.frustumCulled = false; postScene.add(postQuad);

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  const s = PIX_SHORT[quality] / Math.min(w, h);
  const lw = Math.max(2, Math.round(w * s)), lh = Math.max(2, Math.round(h * s));
  renderer.setPixelRatio(1);
  renderer.setSize(lw, lh, false);
  if (rt) { rt.depthTexture.dispose(); rt.dispose(); }
  rt = new THREE.WebGLRenderTarget(lw, lh, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  rt.depthTexture = new THREE.DepthTexture(lw, lh);
  rt.depthTexture.type = THREE.UnsignedIntType;
  postMat.uniforms.tColor.value = rt.texture; postMat.uniforms.tDepth.value = rt.depthTexture; postMat.uniforms.res.value.set(lw, lh);
  camera.aspect = w / h;
  camera.fov = w < h ? 78 : 65;
  camera.updateProjectionMatrix();
}
function applyQuality() {
  const hi = quality === 'high';
  renderer.shadowMap.enabled = hi;
  sun.castShadow = hi;
  scene.traverse((o) => { if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => (m.needsUpdate = true)); });
  resize();
}
window.addEventListener('resize', resize);

// Sunset sky dome (gradient, glowing sun disc low over the ocean, streaky clouds)
const SKY_SUN = new V3(1, 0.055, 0.22).normalize();
const sky = new THREE.Mesh(new THREE.SphereGeometry(480, 32, 16), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: { sunDir: { value: SKY_SUN }, time: { value: 0 } },
  vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform vec3 sunDir; uniform float time; varying vec3 vDir;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }
    float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; } return v; }
    void main() {
      vec3 d = normalize(vDir); float y = d.y;
      vec3 top = vec3(0.17, 0.10, 0.38), mid = vec3(0.80, 0.27, 0.58), low = vec3(1.0, 0.47, 0.36), hor = vec3(1.0, 0.76, 0.45);
      vec3 c = y > 0.32 ? mix(mid, top, smoothstep(0.32, 0.85, y)) : (y > 0.1 ? mix(low, mid, smoothstep(0.1, 0.32, y)) : mix(hor, low, smoothstep(0.0, 0.1, y)));
      if (y < 0.0) c = mix(hor, vec3(0.42, 0.22, 0.42), smoothstep(0.0, -0.25, y));
      float s = max(dot(d, sunDir), 0.0);
      c += vec3(1.0, 0.55, 0.25) * pow(s, 10.0) * 0.55;
      if (y > 0.005) {
        vec2 cp = d.xz / (y + 0.08); cp.x *= 0.35; cp.y *= 0.9;
        float n = fbm(cp * 1.1 + vec2(time * 0.004, 0.0));
        float cl = smoothstep(0.48, 0.75, n) * smoothstep(0.01, 0.07, y) * (1.0 - smoothstep(0.35, 0.75, y));
        vec3 under = mix(vec3(0.5, 0.17, 0.4), vec3(1.0, 0.55, 0.35), clamp(pow(s, 2.5) + (1.0 - smoothstep(0.03, 0.25, y)) * 0.5, 0.0, 1.0));
        vec3 rim = vec3(1.0, 0.8, 0.55) * smoothstep(0.62, 0.75, n) * pow(s, 4.0);
        c = mix(c, under + rim * 0.5, cl * 0.9);
      }
      c = mix(c, vec3(1.0, 0.93, 0.62), smoothstep(0.9968, 0.9972, s));
      gl_FragColor = vec4(pow(c, vec3(2.2)), 1.0);
    }`,
}));
sky.renderOrder = -10; sky.frustumCulled = false;
scene.add(sky);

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
// Smooth, physically based shading (the pixel pass supplies the sprite look).
function stdMat(opts) { const o = { roughness: 0.82, metalness: 0, ...opts }; delete o.gradientMap; delete o.flatShading; return new THREE.MeshStandardMaterial(o); }
const matCache = new Map();
function lam(color, opts) {
  const key = color + (opts ? JSON.stringify(opts) : '');
  let m = matCache.get(key);
  if (!m) { m = stdMat({ color, ...(opts || {}) }); matCache.set(key, m); }
  return m;
}
// Build one vertex-coloured mesh out of many simple shapes (fewer draw calls on phones).
const _e = new THREE.Euler(), _qq = new THREE.Quaternion();
function P(geo, color, pos = [0, 0, 0], rot = [0, 0, 0], scl = [1, 1, 1]) {
  _e.set(rot[0], rot[1], rot[2]); _qq.setFromEuler(_e);
  return { geo, color, matrix: new THREE.Matrix4().compose(new V3(pos[0], pos[1], pos[2]), _qq.clone(), new V3(scl[0], scl[1], scl[2])) };
}
function mergeParts(pieces, withUV = false) {
  const list = []; let count = 0;
  for (const pc of pieces) {
    const g = pc.geo.index ? pc.geo.toNonIndexed() : pc.geo.clone();
    pc.geo.dispose(); g.applyMatrix4(pc.matrix);
    list.push([g, pc.color]); count += g.attributes.position.count;
  }
  const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), col = new Float32Array(count * 3), uv = withUV ? new Float32Array(count * 2) : null;
  const c = new THREE.Color(); let o = 0;
  for (const [g, color] of list) {
    const n = g.attributes.position.count;
    pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3);
    if (uv && g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
    c.set(color); for (let i = 0; i < n; i++) { col[(o + i) * 3] = c.r; col[(o + i) * 3 + 1] = c.g; col[(o + i) * 3 + 2] = c.b; }
    o += n; g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (uv) out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.computeBoundingSphere();
  return out;
}
function lathe(profile, segs = 12) { return new THREE.LatheGeometry(profile.map(([rr, y]) => new THREE.Vector2(Math.max(rr, 0.0001), y)), segs); }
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
  t.magFilter = THREE.NearestFilter;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  return t;
}
const ballTex = canvasTex(64, 32, (g, w, h) => {
  g.fillStyle = '#e4651d'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#f08a3c'; g.fillRect(0, 4, w, 6);
  g.fillStyle = '#1b0b02';
  g.fillRect(0, h / 2 - 1, w, 2);
  [w * 0.25, w * 0.75].forEach((x) => g.fillRect(x - 1, 0, 2, h));
  for (let y = 0; y < h; y++) { const o = Math.cos((y / h) * Math.PI * 2) * 7; g.fillRect(Math.round(w / 2 + o) - 1, y, 2, 1); g.fillRect(Math.round(o + (o < 0 ? w : 0)) - 1, y, 2, 1); }
});
// Art-deco facade tile: 3 windows across, 4 floors high, eyebrow ledges over each window row. Spans 12 m × 16 m.
function noiseTex(size, base, specks, repeat, draw) {
  const t = canvasTex(size, size, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < w * h * 0.35; i++) { g.fillStyle = pick(specks); g.fillRect(Math.floor(Math.random() * w), Math.floor(Math.random() * h), 1, 1); }
    if (draw) draw(g, w, h);
  }, true);
  t.repeat.set(repeat[0], repeat[1]); t.magFilter = THREE.LinearFilter; return t;
}
const asphaltTex = noiseTex(128, '#4a4352', ['#544c5c', '#433c4a', '#5a5262', '#3e3846', '#615868'], [140, 140], (g, w, h) => {
  g.strokeStyle = 'rgba(30,24,36,0.5)'; g.lineWidth = 1;
  for (let i = 0; i < 4; i++) { g.beginPath(); let x = Math.random() * w, y = Math.random() * h; g.moveTo(x, y); for (let k = 0; k < 6; k++) { x += (Math.random() - 0.5) * 18; y += (Math.random() - 0.5) * 18; g.lineTo(x, y); } g.stroke(); }
});
const sidewalkTex = noiseTex(64, '#efd3c6', ['#e6c8ba', '#f5ddd1', '#e2c2b4', '#f8e4da'], [8.5, 8.5], (g, w, h) => {
  g.fillStyle = 'rgba(120,80,90,0.35)'; g.fillRect(0, 0, w, 1); g.fillRect(0, 0, 1, h); g.fillRect(0, h / 2, w, 1); g.fillRect(w / 2, 0, 1, h);
});
const grassTex = noiseTex(64, '#4f9e45', ['#5bab4e', '#468f3e', '#62b553', '#3f8538', '#6fbe5c'], [9, 9]);
const sandTex = noiseTex(64, '#f2d29c', ['#ead0a0', '#f7dcaa', '#e3c08c', '#fae6bd', '#d9b583'], [12, 200]);
const plazaTex = noiseTex(64, '#f4e1d2', ['#ecd5c4', '#f8e8dc', '#e9cdb9'], [7, 7], (g, w, h) => {
  g.fillStyle = 'rgba(140,90,100,0.3)'; for (let i = 0; i < 4; i++) { g.fillRect(0, i * 16, w, 1); g.fillRect(i * 16, 0, 1, h); }
});
// Art-deco facade tile: 3 windows across, 4 floors high (12 m × 16 m): framed windows reflecting the sunset,
// eyebrow ledges with soft shadows, pilasters between bays.
const decoTex = canvasTex(192, 256, (g, w, h) => {
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(90,60,90,${Math.random() * 0.06})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
  for (let c = 0; c < 3; c++) { g.fillStyle = 'rgba(255,255,255,0.9)'; g.fillRect(c * 64, 0, 4, h); g.fillStyle = 'rgba(90,50,90,0.12)'; g.fillRect(c * 64 + 4, 0, 2, h); }
  for (let r = 0; r < 4; r++) {
    const y = r * 64;
    for (let c = 0; c < 3; c++) {
      const x = c * 64 + 14, ww = 36, wh = 34, wy = y + 20;
      const gr = g.createLinearGradient(0, wy, 0, wy + wh);
      gr.addColorStop(0, '#ffb487'); gr.addColorStop(0.35, '#c7708a'); gr.addColorStop(1, '#2d4f6a');
      g.fillStyle = 'rgba(60,30,60,0.35)'; g.fillRect(x - 3, wy - 3, ww + 6, wh + 6);
      g.fillStyle = gr; g.fillRect(x, wy, ww, wh);
      g.fillStyle = 'rgba(255,255,255,0.85)'; g.fillRect(x + ww / 2 - 1, wy, 2, wh); g.fillRect(x, wy + 12, ww, 2);
      g.fillStyle = 'rgba(255,240,230,0.5)'; g.fillRect(x + 3, wy + 2, 6, 9);
      g.fillStyle = '#ffffff'; g.fillRect(x - 5, wy + wh + 2, ww + 10, 3);
      g.fillStyle = 'rgba(70,30,80,0.25)'; g.fillRect(x - 5, wy + wh + 5, ww + 10, 3);
    }
    g.fillStyle = '#ffffff'; g.fillRect(0, y + 8, w, 6);
    g.fillStyle = 'rgba(70,30,80,0.28)'; g.fillRect(0, y + 14, w, 4);
    g.fillStyle = 'rgba(70,30,80,0.1)'; g.fillRect(0, y + 18, w, 5);
  }
}, true);
decoTex.magFilter = THREE.LinearFilter;
const frondTex = canvasTex(32, 128, (g, w, h) => {
  g.clearRect(0, 0, w, h);
  for (let y = 4; y < h - 2; y += 2) {
    const k = y / h, len = (w / 2 - 1) * Math.sin(Math.min(1, (1 - k) * 1.3 + 0.15) * Math.PI * 0.5) * (0.75 + Math.random() * 0.25);
    g.strokeStyle = pick(['#3f8f3a', '#4d9e42', '#36803a', '#5aa84a', '#2f7536']); g.lineWidth = 1.4;
    for (const s of [-1, 1]) { g.beginPath(); g.moveTo(w / 2, y); g.lineTo(w / 2 + s * len, y - len * 0.55); g.stroke(); }
  }
  g.fillStyle = '#6a7a3a'; g.fillRect(w / 2 - 1, 0, 2, h);
});
frondTex.magFilter = THREE.LinearFilter;
const frondMat = stdMat({ map: frondTex, alphaTest: 0.45, side: THREE.DoubleSide, vertexColors: true, roughness: 0.85 });
const vcMat = stdMat({ vertexColors: true, roughness: 0.85 });
const carMat = stdMat({ vertexColors: true, roughness: 0.32, metalness: 0.25 });
// Glass condo tower: sunset reflected top-to-bottom, mullions and floor lines. Covers the full height.
const glassTex = canvasTex(64, 256, (g, w, h) => {
  const gr = g.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, '#3a2f74'); gr.addColorStop(0.35, '#a7488f'); gr.addColorStop(0.6, '#ff8a6a'); gr.addColorStop(0.8, '#ffc27a'); gr.addColorStop(1, '#3d7f96');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  g.fillStyle = 'rgba(255,255,255,0.18)';
  for (let x = 0; x < w; x += 16) g.fillRect(x + 3, 0, 4, h);
  g.fillStyle = 'rgba(20,10,40,0.45)';
  for (let x = 0; x < w; x += 16) g.fillRect(x, 0, 1, h);
  for (let y = 0; y < h; y += 8) g.fillRect(0, y, w, 1);
}, true);
const signCache = new Map();
function signMat(word, color) {
  const k = word + color;
  if (signCache.has(k)) return signCache.get(k);
  const hex = '#' + color.toString(16).padStart(6, '0');
  const t = canvasTex(24, word.length * 22 + 6, (g, w, h) => {
    g.fillStyle = '#1d0f2c'; g.fillRect(0, 0, w, h);
    g.font = 'bold 20px monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.shadowColor = hex; g.shadowBlur = 5; g.fillStyle = hex;
    [...word].forEach((ch, i) => g.fillText(ch, w / 2, 14 + i * 22));
    g.shadowBlur = 0; g.fillStyle = '#fff6ea'; [...word].forEach((ch, i) => g.fillText(ch, w / 2, 14 + i * 22));
    g.strokeStyle = hex; g.lineWidth = 2; g.strokeRect(1, 1, w - 2, h - 2);
  });
  const m = new THREE.MeshBasicMaterial({ map: t });
  signCache.set(k, m); return m;
}
function stripeTex(a, b) {
  return canvasTex(16, 2, (g) => { for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? b : a; g.fillRect(i * 2, 0, 2, 2); } }, true);
}
// Ocean: wave-normal shimmer, Fresnel reflection of the sunset sky and a sun glitter path.
const waterMat = new THREE.ShaderMaterial({
  uniforms: { time: { value: 0 }, sunDir: { value: SKY_SUN }, fogC: { value: new THREE.Color(0xff9e80) }, shore: { value: 0 } },
  vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
  fragmentShader: `
    uniform float time; uniform vec3 sunDir; uniform vec3 fogC; uniform float shore; varying vec3 vW;
    void main() {
      vec2 p = vW.xz; vec3 V = normalize(cameraPosition - vW);
      float nx = cos(p.x * 0.35 + time * 1.1) * 0.05 + cos(p.x * 1.7 - p.y * 1.3 + time * 2.3) * 0.04 + cos(p.x * 4.1 + p.y * 2.2 - time * 3.1) * 0.025;
      float nz = cos(p.y * 0.5 - time * 0.9) * 0.05 + cos(p.x * 1.1 + p.y * 2.3 + time * 1.9) * 0.04 + cos(p.y * 3.7 - p.x * 2.9 + time * 2.7) * 0.025;
      vec3 N = normalize(vec3(nx, 1.0, nz));
      float fres = pow(1.0 - max(dot(V, N), 0.0), 3.0);
      vec3 deep = vec3(0.02, 0.09, 0.16), skyc = vec3(1.0, 0.45, 0.3);
      vec3 c = mix(deep, skyc, clamp(fres * 0.9 + 0.08, 0.0, 1.0));
      vec3 Rf = reflect(-V, N);
      float sd = max(dot(Rf, sunDir), 0.0);
      c += vec3(1.0, 0.65, 0.35) * (pow(sd, 400.0) * 9.0 + pow(sd, 30.0) * 0.4);
      float sh = 1.0 - smoothstep(0.0, 18.0, vW.x - shore);
      c = mix(c, vec3(0.05, 0.32, 0.33), sh * 0.55);
      float fd = length(vW - cameraPosition);
      c = mix(c, fogC, smoothstep(140.0, 420.0, fd));
      gl_FragColor = vec4(c, 1.0);
    }`,
});
function courtTexture() {
  return canvasTex(256, 140, (g, w, h) => {
    g.fillStyle = '#29b8b0'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#f2a65e'; g.fillRect(7, 7, w - 14, h - 14);
    g.strokeStyle = '#ffffff'; g.lineWidth = 2;
    g.strokeRect(7, 7, w - 14, h - 14);
    g.beginPath(); g.moveTo(w / 2, 7); g.lineTo(w / 2, h - 7); g.stroke();
    g.beginPath(); g.arc(w / 2, h / 2, 17, 0, Math.PI * 2); g.stroke();
    [[7, 1], [w - 7, -1]].forEach(([x, s]) => {
      g.fillStyle = '#ff4f9a'; g.fillRect(s > 0 ? x : x - 45, h / 2 - 16, 45, 32);
      g.strokeRect(s > 0 ? x : x - 45, h / 2 - 16, 45, 32);
      g.beginPath(); g.arc(x + s * 45, h / 2, 16, -Math.PI / 2, Math.PI / 2, s < 0); g.stroke();
      g.beginPath(); g.arc(x + s * 4, h / 2, 59, -Math.PI / 2 * 0.92, Math.PI / 2 * 0.92, s < 0); g.stroke();
    });
  });
}

/* ============================== themes ============================== */
const MIAMI = {
  hemiSky: 0xffc2d6, hemiGround: 0x5a2f6a, hemiI: 1.15, sunC: 0xffa25e, sunI: 2.3, sunDir: [1, 0.36, 0.22],
  fog: 0xff9e80, road: 0x4d4259, walk: 0xf2d3c6, grass: 0x63b85a, sand: 0xf5d7a1,
  bld: [0xff9ec7, 0x9ff0dc, 0xffd49a, 0xcdb8ff, 0xfff1c9, 0x95dcff, 0xffb8a3, 0xb8f5b0],
  trim: [0xff4f9a, 0x2bb6c9, 0xff8a3d, 0x8f5bd6, 0xffffff],
  neon: [0xff2fa0, 0x2ff3ff, 0xc157ff, 0xff9a2b, 0x7dff6a],
  signs: ['HOTEL', 'MOTEL', 'DELUXE', 'CAFE', 'SURF', 'PALMS', 'OCEAN', 'TIKI', 'DISCO', 'BAR', 'SUNSET', 'CLUB'],
  hoods: ['South Beach', 'Ocean Drive', 'Collins Avenue', 'Flamingo Park', 'Lummus Park', 'Espanola Way', 'Bayshore', 'Palm Island'],
};

/* ============================== city layout ============================== */
const N = 5, BLOCK = 34, STREET = 14, CELL = BLOCK + STREET;
const SIZE = N * CELL + STREET, HALF = SIZE / 2;
const BEACH_W = 34, SHORE = HALF + BEACH_W;
const BOUNDS = { x0: -HALF + 0.5, x1: SHORE - 1.5, z0: -HALF + 0.5, z1: HALF - 0.5 };
const blockCenter = (i) => -HALF + STREET + BLOCK / 2 + i * CELL;
const streetCenter = (k) => -HALF + STREET / 2 + k * CELL;
const CAR_COLORS = [0xff8fb1, 0x7fe0d4, 0xfff1a8, 0xffffff, 0xff5f5f, 0x8fb8ff, 0x2b2b3a, 0xffb070, 0xc8a2ff];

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
function slab(cx, cz, w, d, color, y = 0.05, h = 0.1, map) {
  const m = mesh(boxGeo(w, h, d), map ? stdMat({ color, map }) : lam(color));
  m.castShadow = false;
  m.position.set(cx, y, cz);
  return add(m, { aim: true });
}
function scaleFacadeUV(g, w, h, d, tileW, tileH) {
  const uv = g.attributes.uv;
  for (let f = 0; f < 6; f++) {
    if (f === 2 || f === 3) continue;
    const su = (f < 2 ? d : w) / tileW, sv = tileH ? h / tileH : 1;
    for (let k = 0; k < 4; k++) { const i = f * 4 + k; uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv); }
  }
}
const decoMats = new Map();
function decoMat(color) {
  let m = decoMats.get(color);
  if (!m) { m = stdMat({ color, map: decoTex }); decoMats.set(color, m); }
  return m;
}
const glassMat = stdMat({ color: 0xffffff, map: glassTex, roughness: 0.35, metalness: 0.15 });

// Pastel art-deco hotel: eyebrow windows, white cornice, neon roof trim, optional vertical sign and rounded corner tower.
function addDeco(x0, z0, x1, z1, bcx, bcz, T) {
  const w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const h = R(8, 19) * (rand() < 0.15 ? 1.35 : 1);
  const g = new THREE.BoxGeometry(w, h, d);
  scaleFacadeUV(g, w, h, d, 12, 16);
  const color = pick(T.bld), trim = pick(T.trim), neon = pick(T.neon);
  const roof = lam(new THREE.Color(color).multiplyScalar(0.75).getHex());
  const side = decoMat(color);
  const m = mesh(g, [side, side, roof, roof, side, side]);
  m.position.set(cx, h / 2, cz);
  add(m, { aim: true, block: true });
  staticBox(cx, h / 2, cz, w, h, d);
  const corn = mesh(boxGeo(w + 0.6, 0.7, d + 0.6), lam(0xfff6ea)); corn.position.set(cx, h + 0.35, cz); add(corn);
  const strip = new THREE.Mesh(boxGeo(w + 0.66, 0.16, d + 0.66), basic(neon)); strip.position.set(cx, h - 0.1, cz); add(strip);
  const band = mesh(boxGeo(w + 0.3, 0.5, d + 0.3), lam(trim)); band.position.set(cx, 3.9, cz); add(band);
  if (rand() < 0.5) { const b2 = new THREE.Mesh(boxGeo(w + 0.36, 0.12, d + 0.36), basic(neon)); b2.position.set(cx, 3.6, cz); add(b2); }
  // which side faces the street
  const fx = cx - bcx, fz = cz - bcz, alongX = Math.abs(fx) > Math.abs(fz);
  const sx = alongX ? Math.sign(fx) || 1 : 0, sz = alongX ? 0 : Math.sign(fz) || 1;
  if (rand() < 0.6 && h > 9) {
    const word = pick(T.signs), finH = Math.min(h - 2.5, word.length * 1.25 + 0.6);
    const sm = signMat(word, pick(T.neon)), dark = lam(0x2a1a3a);
    const fin = new THREE.Mesh(alongX ? boxGeo(1.3, finH, 0.3) : boxGeo(0.3, finH, 1.3), alongX ? [dark, dark, dark, dark, sm, sm] : [sm, sm, dark, dark, dark, dark]);
    fin.position.set(alongX ? (sx > 0 ? x1 : x0) + sx * 0.65 : cx + R(-w / 4, w / 4), h - finH / 2 - 1, alongX ? cz + R(-d / 4, d / 4) : (sz > 0 ? z1 : z0) + sz * 0.65);
    add(fin);
  }
  if (rand() < 0.4) {
    const r = Math.min(w, d) * 0.2;
    const tx = alongX ? (sx > 0 ? x1 : x0) : (rand() < 0.5 ? x0 : x1), tz = alongX ? (rand() < 0.5 ? z0 : z1) : (sz > 0 ? z1 : z0);
    const th = h + 3;
    const cyl = mesh(new THREE.CylinderGeometry(r, r, th, 14), lam(pick(T.bld))); cyl.position.set(tx, th / 2, tz); add(cyl, { aim: true });
    for (const y of [th - 0.4, th * 0.55]) { const ring = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.08, r + 0.08, 0.18, 14), basic(neon)); ring.position.set(tx, y, tz); add(ring); }
    const spire = mesh(new THREE.ConeGeometry(r * 0.4, 2.5, 8), lam(0xfff6ea)); spire.position.set(tx, th + 1.25, tz); add(spire);
    staticBox(tx, th / 2, tz, r * 2, th, r * 2);
  }
}
function addTower(x0, z0, x1, z1, T) {
  const w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const h = R(34, 78);
  const g = new THREE.BoxGeometry(w, h, d);
  scaleFacadeUV(g, w, h, d, 8, 0);
  const roof = lam(0x3a2f5a);
  const m = mesh(g, [glassMat, glassMat, roof, roof, glassMat, glassMat]);
  m.position.set(cx, h / 2, cz); add(m, { aim: true, block: true });
  staticBox(cx, h / 2, cz, w, h, d);
  const podium = mesh(boxGeo(w + 1, 5, d + 1), lam(0xfff6ea)); podium.position.set(cx, 2.5, cz); add(podium);
  const strip = new THREE.Mesh(boxGeo(w + 0.1, 0.25, d + 0.1), basic(pick(T.neon))); strip.position.set(cx, h + 0.1, cz); add(strip);
  const crown = mesh(boxGeo(w * 0.5, 3, d * 0.5), lam(0xfff6ea)); crown.position.set(cx, h + 1.5, cz); add(crown);
}
// Palm: curved, ringed trunk and drooping feather fronds (two meshes per tree).
function addTree(x, z) {
  const h = R(6, 10), lean = R(0.04, 0.2), la = R(0, Math.PI * 2), lx = Math.sin(la), lz = Math.cos(la);
  const at = (t) => new V3(x + lx * lean * h * t * t, h * t, z + lz * lean * h * t * t);
  const trunk = [], up = new V3(0, 1, 0), segs = 9;
  for (let k = 0; k < segs; k++) {
    const a0 = at(k / segs), a1 = at((k + 1) / segs), dir = a1.clone().sub(a0), len = dir.length();
    const r0 = lerp(0.24, 0.14, k / segs) + (k === 0 ? 0.06 : 0), r1 = lerp(0.24, 0.14, (k + 1) / segs);
    const q = new THREE.Quaternion().setFromUnitVectors(up, dir.normalize());
    trunk.push({ geo: new THREE.CylinderGeometry(r1 * 1.06, r0, len, 9), color: k % 2 ? 0x8f6e4c : 0x7d5f42, matrix: new THREE.Matrix4().compose(a0.clone().add(a1).multiplyScalar(0.5), q, new V3(1, 1, 1)) });
  }
  const top = at(1);
  for (let i = 0; i < 4; i++) trunk.push(P(new THREE.SphereGeometry(0.13, 8, 6), 0x5a3b1c, [top.x + R(-0.18, 0.18), top.y - 0.25, top.z + R(-0.18, 0.18)]));
  trunk.push(P(new THREE.SphereGeometry(0.22, 8, 6), 0x6b7a3a, [top.x, top.y - 0.05, top.z], [0, 0, 0], [1, 0.8, 1]));
  const tm = new THREE.Mesh(mergeParts(trunk), vcMat); tm.castShadow = true; tm.receiveShadow = true; add(tm, { aim: true });
  const fr = [], nF = RI(10, 13), lenF = R(3.0, 4.0);
  for (let i = 0; i < nF; i++) {
    const g = new THREE.PlaneGeometry(1.25, lenF, 2, 8); g.translate(0, lenF / 2, 0);
    const c = R(0.2, 0.32), pa = g.attributes.position;
    for (let v = 0; v < pa.count; v++) { const yy = pa.getY(v), xx = pa.getX(v); pa.setZ(v, c * yy * yy + Math.abs(xx) * 0.35); }
    g.computeVertexNormals();
    const m = new THREE.Matrix4().makeTranslation(top.x, top.y, top.z)
      .multiply(new THREE.Matrix4().makeRotationY((i / nF) * Math.PI * 2 + R(-0.2, 0.2)))
      .multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2 - R(0.35, 0.9)));
    fr.push({ geo: g, color: pick([0xffffff, 0xe6f2d0, 0xd6e8bf, 0xf0f5d8]), matrix: m });
  }
  const fm = new THREE.Mesh(mergeParts(fr, true), frondMat); fm.castShadow = true; add(fm);
  staticBox(x, h / 2, z, 0.4, h, 0.4, false);
  city.circles.push({ x, z, r: 0.35 });
}
function addLamp(x, z, T, dirX, dirZ) {
  const pole = mesh(new THREE.CylinderGeometry(0.07, 0.09, 5.2, 6), lam(0xfff6ea)); pole.position.set(x, 2.6, z); add(pole);
  const arm = mesh(boxGeo(Math.abs(dirX) * 1.2 + 0.1, 0.1, Math.abs(dirZ) * 1.2 + 0.1), lam(0xfff6ea)); arm.position.set(x + dirX * 0.6, 5.15, z + dirZ * 0.6); add(arm);
  const bulb = new THREE.Mesh(boxGeo(0.45, 0.18, 0.45), basic(0xffe6a8)); bulb.position.set(x + dirX * 1.1, 5.05, z + dirZ * 1.1); add(bulb);
  staticBox(x, 2.6, z, 0.18, 5.2, 0.18, false);
  city.circles.push({ x, z, r: 0.2 });
}
// Car: extruded side profile with bevels, glasshouse, wheels with hubcaps, lights; one mesh per car.
function addCar(x, z, alongX) {
  const L = R(4.2, 4.9), W = 1.86, hl = L / 2, paint = pick(CAR_COLORS), convertible = rand() < 0.4;
  const pcs = [];
  const sh = new THREE.Shape();
  sh.moveTo(-hl, 0.32); sh.lineTo(-hl, 0.8); sh.lineTo(-hl + 0.3, 0.92); sh.lineTo(-hl * 0.5, 0.95);
  if (!convertible) { sh.lineTo(-hl * 0.32, 1.36); sh.lineTo(hl * 0.12, 1.39); sh.lineTo(hl * 0.4, 0.98); }
  else sh.lineTo(hl * 0.36, 0.98);
  sh.lineTo(hl - 0.25, 0.86); sh.quadraticCurveTo(hl, 0.82, hl, 0.62); sh.lineTo(hl, 0.32); sh.lineTo(-hl, 0.32);
  const bodyG = new THREE.ExtrudeGeometry(sh, { depth: W - 0.16, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.06, bevelSegments: 2, curveSegments: 6 });
  bodyG.translate(0, 0, -(W - 0.16) / 2); pcs.push(P(bodyG, paint));
  if (!convertible) {
    const gw = new THREE.Shape(); gw.moveTo(-hl * 0.46, 0.98); gw.lineTo(-hl * 0.31, 1.31); gw.lineTo(hl * 0.1, 1.33); gw.lineTo(hl * 0.36, 1.0); gw.lineTo(-hl * 0.46, 0.98);
    const gG = new THREE.ExtrudeGeometry(gw, { depth: W + 0.005, bevelEnabled: false }); gG.translate(0, 0, -(W + 0.005) / 2); pcs.push(P(gG, 0x1d2a3e));
    pcs.push(P(new THREE.BoxGeometry(0.04, 0.5, W - 0.25), 0x2a3c55, [hl * 0.26, 1.18, 0], [0, 0, 0.9]));
  } else {
    pcs.push(P(new THREE.BoxGeometry(0.04, 0.42, W - 0.2), 0x9fd8ff, [hl * 0.3, 1.18, 0], [0, 0, 0.55]));
    const seat = pick([0xfff1d6, 0xd94a6a, 0x3a2a2a]);
    for (const zz of [-0.42, 0.42]) { pcs.push(P(new THREE.BoxGeometry(0.5, 0.15, 0.6), seat, [-hl * 0.05, 0.98, zz])); pcs.push(P(new THREE.BoxGeometry(0.15, 0.5, 0.6), seat, [-hl * 0.22, 1.2, zz], [0, 0, 0.15])); }
  }
  pcs.push(P(new THREE.BoxGeometry(L + 0.1, 0.1, W + 0.04), 0xd8d8e0, [0, 0.36, 0]));
  for (const [a, b] of [[L * 0.31, 1], [-L * 0.31, 1], [L * 0.31, -1], [-L * 0.31, -1]]) {
    pcs.push(P(new THREE.CylinderGeometry(0.34, 0.34, 0.24, 16), 0x141414, [a, 0.34, b * (W / 2 - 0.1)], [Math.PI / 2, 0, 0]));
    pcs.push(P(new THREE.CylinderGeometry(0.2, 0.2, 0.03, 12), 0xd0d0d8, [a, 0.34, b * (W / 2 + 0.03)], [Math.PI / 2, 0, 0]));
  }
  for (const zz of [-0.62, 0.62]) {
    pcs.push(P(new THREE.BoxGeometry(0.06, 0.13, 0.32), 0xfff4d0, [hl + 0.04, 0.68, zz]));
    pcs.push(P(new THREE.BoxGeometry(0.06, 0.12, 0.3), 0xd0202a, [-hl - 0.04, 0.75, zz]));
  }
  const m = new THREE.Mesh(mergeParts(pcs), carMat); m.castShadow = true; m.receiveShadow = true;
  m.position.set(x, 0, z); if (!alongX) m.rotation.y = Math.PI / 2; if (rand() < 0.5) m.rotation.y += Math.PI;
  add(m, { aim: true });
  staticBox(x, 0.8, z, alongX ? L : W, 1.6, alongX ? W : L);
}
function addBench(x, z, rotY) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rotY;
  const wood = lam(0xfff6ea), iron = lam(0x2bb6c9);
  const seat = mesh(boxGeo(1.8, 0.08, 0.5), wood); seat.position.y = 0.48; g.add(seat);
  const back = mesh(boxGeo(1.8, 0.4, 0.06), wood); back.position.set(0, 0.8, -0.24); g.add(back);
  [-0.8, 0.8].forEach((a) => { const l = mesh(boxGeo(0.06, 0.48, 0.5), iron); l.position.set(a, 0.24, 0); g.add(l); });
  add(g);
  const along = Math.abs(Math.sin(rotY)) < 0.5;
  staticBox(x, 0.45, z, along ? 1.8 : 0.55, 0.9, along ? 0.55 : 1.8);
}
function addHoop(x, z, facing) {
  const pole = mesh(new THREE.CylinderGeometry(0.1, 0.1, 3.9, 8), lam(0x3b3f46)); pole.position.set(x - facing * 0.9, 1.95, z); add(pole);
  const arm = mesh(boxGeo(0.9, 0.1, 0.1), lam(0x3b3f46)); arm.position.set(x - facing * 0.45, 3.6, z); add(arm);
  const board = mesh(boxGeo(0.06, 1.05, 1.8), lam(0xf8f8f8)); board.position.set(x, 3.5, z); add(board, { aim: true });
  const sq = mesh(boxGeo(0.02, 0.45, 0.6), lam(0xff4f9a), false); sq.position.set(x + facing * 0.04, 3.35, z); add(sq);
  const rx = x + facing * 0.38, ry = 3.05;
  const rim = mesh(new THREE.TorusGeometry(0.23, 0.025, 6, 16), lam(0xff5a1f)); rim.rotation.x = Math.PI / 2; rim.position.set(rx, ry, z); add(rim);
  const net = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.15, 0.42, 12, 1, true), new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true }));
  net.position.set(rx, ry - 0.22, z); add(net);
  staticBox(x, 3.5, z, 0.06, 1.05, 1.8, false);
  staticBox(x - facing * 0.9, 1.95, z, 0.2, 3.9, 0.2);
  for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; staticSphere(rx + Math.cos(a) * 0.23, ry, z + Math.sin(a) * 0.23, 0.025); }
  city.hoops.push(new V3(rx, ry, z));
}
function addStatue(x, z) {
  const ped = mesh(boxGeo(3, 1.6, 3), lam(0xfff6ea)); ped.position.set(x, 0.8, z); add(ped, { aim: true, block: true });
  const ring = new THREE.Mesh(boxGeo(3.1, 0.15, 3.1), basic(0xff2fa0)); ring.position.set(x, 1.45, z); add(ring);
  const ball = mesh(new THREE.SphereGeometry(1.5, 20, 14), stdMat({ map: ballTex })); ball.position.set(x, 3.1, z); ball.rotation.z = 0.4; add(ball, { aim: true });
  staticBox(x, 0.8, z, 3, 1.6, 3);
  staticSphere(x, 3.1, z, 1.5);
}
function addFountain(x, z) {
  const base = mesh(new THREE.CylinderGeometry(3, 3.2, 0.6, 20), lam(0xfff6ea)); base.position.set(x, 0.3, z); add(base, { aim: true });
  const water = mesh(new THREE.CylinderGeometry(2.7, 2.7, 0.05, 20), lam(0x4fd1e6), false); water.position.set(x, 0.58, z); add(water);
  const col = mesh(new THREE.CylinderGeometry(0.3, 0.4, 2, 10), lam(0xff9ec7)); col.position.set(x, 1.4, z); add(col);
  staticBox(x, 0.3, z, 5.6, 0.6, 5.6, false);
  city.circles.push({ x, z, r: 3.1 });
}
function addLifeguard(x, z) {
  const c = pick([0xff9ec7, 0x9ff0dc, 0xffd49a, 0xcdb8ff, 0x95dcff]);
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = -Math.PI / 2 + R(-0.2, 0.2);
  const legM = lam(0xfff6ea);
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([a, b]) => { const l = mesh(boxGeo(0.15, 1.9, 0.15), legM); l.position.set(a * 1.1, 0.95, b * 0.9); g.add(l); });
  const deck = mesh(boxGeo(3, 0.15, 2.4), legM); deck.position.y = 1.95; g.add(deck);
  const hut = mesh(boxGeo(2.4, 1.9, 1.9), lam(c)); hut.position.y = 3; g.add(hut);
  const stripe = new THREE.Mesh(boxGeo(2.44, 0.22, 1.94), basic(pick([0xff2fa0, 0x2ff3ff, 0xff9a2b]))); stripe.position.y = 2.7; g.add(stripe);
  const roofM = mesh(boxGeo(2.9, 0.18, 2.4), lam(0xfff6ea)); roofM.position.set(0, 4.05, 0); roofM.rotation.x = 0.12; g.add(roofM);
  const ramp = mesh(boxGeo(0.9, 0.08, 3), legM); ramp.position.set(0, 0.95, 2.4); ramp.rotation.x = 0.68; g.add(ramp);
  add(g, { aim: true }); city.aim.push(hut);
  staticBox(x, 2, z, 2.6, 4, 2.6);
}
function addUmbrella(x, z) {
  const cols = pick([['#ff4f9a', '#fff6ea'], ['#2bb6c9', '#fff6ea'], ['#ff8a3d', '#ffd166'], ['#8f5bd6', '#9ff0dc']]);
  const pole = mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.4, 5), lam(0xfff6ea)); pole.position.set(x, 1.2, z); pole.rotation.z = R(-0.15, 0.15); add(pole);
  const top = mesh(new THREE.ConeGeometry(1.5, 0.6, 8, 1, true), stdMat({ map: stripeTex(...cols), side: THREE.DoubleSide }));
  top.position.set(x + pole.rotation.z * -1.2, 2.45, z); add(top, { aim: true });
  const towel = mesh(boxGeo(1, 0.03, 1.9), lam(pick([0xff9ec7, 0x9ff0dc, 0xffd49a, 0xffffff, 0x95dcff]))); towel.position.set(x + R(-1.4, 1.4), 0.08, z + R(-1.2, 1.2)); towel.rotation.y = R(-0.4, 0.4); towel.castShadow = false; add(towel);
  staticBox(x, 2.4, z, 2.2, 0.2, 2.2, false);
  city.circles.push({ x, z, r: 0.15 });
}
function addSurfboard(x, z) {
  const b = mesh(boxGeo(0.55, 2.2, 0.08), lam(pick([0xff4f9a, 0x2bb6c9, 0xffd166, 0xffffff, 0xff8a3d]))); b.position.set(x, 1, z); b.rotation.set(R(-0.15, 0.15), R(0, 3), R(-0.2, 0.2)); add(b);
}

function buildBlock(i, j, T) {
  const cx = blockCenter(i), cz = blockCenter(j);
  slab(cx, cz, BLOCK, BLOCK, 0xffffff, 0.04, 0.08, sidewalkTex);
  const inner = BLOCK - 6, x0 = cx - inner / 2, z0 = cz - inner / 2, x1 = cx + inner / 2, z1 = cz + inner / 2;
  const beachfront = i === N - 1;
  if (rand() < (beachfront ? 0.85 : 0.6)) {
    const lots = splitLots(x0, z0, x1, z1, 2, 11);
    lots.forEach(([a, b, c, d]) => {
      if (!beachfront && rand() < 0.22 && c - a > 9 && d - b > 9) addTower(a + 0.8, b + 0.8, c - 0.8, d - 0.8, T);
      else addDeco(a + 0.6, b + 0.6, c - 0.6, d - 0.6, cx, cz, T);
    });
    return 'buildings';
  }
  const r2 = rand();
  if (r2 < 0.38) { // palm park
    slab(cx, cz, inner, inner, 0xffffff, 0.09, 0.04, grassTex);
    slab(cx, cz, inner, 3, T.walk, 0.12, 0.03);
    slab(cx, cz, 3, inner, T.walk, 0.12, 0.03);
    const nt = RI(6, 10);
    for (let k = 0; k < nt; k++) {
      const qx = rand() < 0.5 ? -1 : 1, qz = rand() < 0.5 ? -1 : 1;
      addTree(cx + qx * R(4, inner / 2 - 1.5), cz + qz * R(4, inner / 2 - 1.5));
    }
    if (rand() < 0.6) addFountain(cx, cz);
    for (let k = 0; k < 3; k++) addBench(cx + R(-8, 8), cz + (k % 2 ? 2.6 : -2.6), k % 2 ? Math.PI : 0);
    return 'park';
  } else if (r2 < 0.66) { // street court
    slab(cx, cz, inner, inner, T.walk, 0.09, 0.04);
    slab(cx, cz, 28, 15, 0xffffff, 0.12, 0.03, courtTexture());
    addHoop(cx - 13.2, cz, 1); addHoop(cx + 13.2, cz, -1);
    addBench(cx, cz - 9.5, 0); addBench(cx - 5, cz + 9.5, Math.PI); addBench(cx + 5, cz + 9.5, Math.PI);
    addTree(x0 + 1.5, z0 + 1.5); addTree(x1 - 1.5, z1 - 1.5); addTree(x0 + 1.5, z1 - 1.5); addTree(x1 - 1.5, z0 + 1.5);
    return 'court';
  } else if (r2 < 0.85) { // plaza with a giant ball statue
    slab(cx, cz, inner, inner, 0xffffff, 0.09, 0.04, plazaTex);
    addStatue(cx, cz);
    for (let k = 0; k < 4; k++) addTree(cx + (k % 2 ? 9 : -9), cz + (k < 2 ? 9 : -9));
    addBench(cx + 5, cz, Math.PI / 2); addBench(cx - 5, cz, -Math.PI / 2);
    return 'plaza';
  }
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
function buildBeach(T) {
  const zLen = SIZE + 400;
  slab((HALF + SHORE) / 2 + 2, 0, BEACH_W + 4, zLen, 0xffffff, 0.03, 0.06, sandTex);
  const wet = slab(SHORE - 1.5, 0, 3, zLen, 0xd9b98a, 0.065, 0.01); wet.receiveShadow = true;
  const water = new THREE.Mesh(new THREE.PlaneGeometry(600, zLen), waterMat);
  water.rotation.x = -Math.PI / 2; water.position.set(SHORE + 300, 0.12, 0); add(water, { aim: true });
  const foam = new THREE.Mesh(new THREE.PlaneGeometry(1.4, zLen), basic(0xfff6ea)); foam.rotation.x = -Math.PI / 2; foam.position.set(SHORE + 0.4, 0.13, 0); add(foam);
  city.foam = foam;
  waterMat.uniforms.shore.value = SHORE;
  // promenade palms along Ocean Drive
  for (let z = -HALF + 4; z < HALF - 2; z += R(9, 13)) addTree(HALF + 2.5 + R(-0.4, 0.4), z);
  const nTowers = RI(3, 4);
  for (let k = 0; k < nTowers; k++) addLifeguard(HALF + 20 + R(-2, 2), -HALF + (k + 0.5) * (SIZE / nTowers) + R(-8, 8));
  for (let k = 0; k < 16; k++) {
    const x = R(HALF + 7, SHORE - 5), z = R(-HALF + 6, HALF - 6);
    if (walkable(x, z, 2)) addUmbrella(x, z);
  }
  for (let k = 0; k < 7; k++) addSurfboard(R(HALF + 6, SHORE - 4), R(-HALF + 6, HALF - 6));
}

function generateCity(seed) {
  clearCity();
  rng = mulberry32(seed);
  const T = MIAMI;
  city = { seed, theme: T, name: pick(T.hoods), group: new THREE.Group(), bodies: [], boxes: [], circles: [], blockers: [], aim: [], hoops: [], spawn: new V3(), foam: null };
  scene.add(city.group);
  scene.background = new THREE.Color(T.fog);
  scene.fog = new THREE.Fog(T.fog, 90, 330);
  hemi.color.setHex(T.hemiSky); hemi.groundColor.setHex(T.hemiGround); hemi.intensity = T.hemiI;
  sun.color.setHex(T.sunC); sun.intensity = T.sunI;
  sun.userData.dir = new V3(...T.sunDir).normalize();
  // ground
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(SIZE + 600, SIZE + 600), stdMat({ map: asphaltTex, roughness: 0.95 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; add(ground, { aim: true });
  // lane dashes (one instanced draw)
  const dashes = [];
  for (let k = 0; k <= N; k++) for (let i = 0; i < N; i++) {
    const s = blockCenter(i) - BLOCK / 2 + 2;
    for (let t = s; t < s + BLOCK - 3; t += 5) { dashes.push([t + 1, streetCenter(k), true]); dashes.push([streetCenter(k), t + 1, false]); }
  }
  const dm = new THREE.InstancedMesh(boxGeo(2, 0.02, 0.18), basic(0xffd98a), dashes.length);
  const mtx = new THREE.Matrix4(), rq = new THREE.Quaternion(), one = new V3(1, 1, 1);
  dashes.forEach(([x, z, ax], n) => { rq.setFromAxisAngle(new V3(0, 1, 0), ax ? 0 : Math.PI / 2); mtx.compose(new V3(x, 0.02, z), rq, one); dm.setMatrixAt(n, mtx); });
  add(dm);
  const bars = [];
  for (let k1 = 0; k1 <= N; k1++) for (let k2 = 0; k2 <= N; k2++) {
    const ix = streetCenter(k1), iz = streetCenter(k2), off = STREET / 2 + 1.8;
    for (let b = -STREET / 2 + 1.2; b <= STREET / 2 - 1.2; b += 1.15) {
      bars.push([ix + off, iz + b, true], [ix - off, iz + b, true], [ix + b, iz + off, false], [ix + b, iz - off, false]);
    }
  }
  const cw = new THREE.InstancedMesh(boxGeo(3.2, 0.025, 0.55), lam(0xf4efe6), bars.length);
  bars.forEach(([bx, bz, ax], n) => { rq.setFromAxisAngle(new V3(0, 1, 0), ax ? 0 : Math.PI / 2); mtx.compose(new V3(bx, 0.015, bz), rq, one); cw.setMatrixAt(n, mtx); });
  cw.receiveShadow = true; add(cw);
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) buildBlock(i, j, T);
  // sidewalk palms and lamps
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const cx = blockCenter(i), cz = blockCenter(j), e = BLOCK / 2 - 0.9;
    [[0, e, 0, 1], [0, -e, 0, -1], [e, 0, 1, 0], [-e, 0, -1, 0]].forEach(([dx, dz, nx, nz]) => {
      for (const off of [-BLOCK / 4, BLOCK / 4]) {
        const r = rand(), px = cx + dx + (nz ? off + R(-2, 2) : 0), pz = cz + dz + (nx ? off + R(-2, 2) : 0);
        if (r < 0.45) addTree(px, pz); else if (r < 0.62) addLamp(px, pz, T, nx, nz);
      }
    });
  }
  // parked cars along curbs
  for (let k = 0; k <= N; k++) for (let i = 0; i < N; i++) {
    for (const side of [-1, 1]) {
      const off = side * (STREET / 2 - 1.3);
      if (rand() < 0.5) addCar(blockCenter(i) + R(-BLOCK / 2 + 5, BLOCK / 2 - 5), streetCenter(k) + off, true);
      if (rand() < 0.5 && !(k === N && side > 0)) addCar(streetCenter(k) + off, blockCenter(i) + R(-BLOCK / 2 + 5, BLOCK / 2 - 5), false);
    }
  }
  buildBeach(T);
  // inland skyline of glass condos (outside the play area, three sides; the ocean is open)
  for (const s of [0, 1, 3]) for (let t = -HALF - 30; t < (s < 2 ? SHORE - 4 : HALF + 30); t += R(10, 18)) {
    const depth = R(10, 20), h = R(30, 95), off = HALF + 10 + depth / 2 + R(0, 14);
    const b = new THREE.Mesh(boxGeo(R(8, 14), h, depth), rand() < 0.65 ? glassMat : decoMat(pick(T.bld)));
    const x = s < 2 ? t : -off, z = s < 2 ? (s === 0 ? off : -off) : t;
    b.position.set(x, h / 2, z); if (s === 3) b.rotation.y = Math.PI / 2; add(b);
  }
  // low pastel sea walls at the ends of the play area
  for (const [x, z, w, d] of [[BEACH_W / 2, HALF + 0.6, SIZE + BEACH_W, 0.6], [BEACH_W / 2, -HALF - 0.6, SIZE + BEACH_W, 0.6], [-HALF - 0.6, 0, 0.6, SIZE]]) {
    const wall = mesh(boxGeo(w, 1, d), lam(0xffd0dc)); wall.position.set(x, 0.5, z); add(wall, { aim: true });
    staticBox(x, 0.5, z, w, 1, d);
  }
  // start on Ocean Drive looking out at the sunset
  city.spawn.set(streetCenter(N) - 2, 0, streetCenter(Math.floor(N / 2)));
  rng = Math.random;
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
  p.x = clamp(p.x, BOUNDS.x0, BOUNDS.x1); p.z = clamp(p.z, BOUNDS.z0, BOUNDS.z1);
}
function walkable(x, z, r = 0.5) {
  if (x < BOUNDS.x0 + 0.5 || x > BOUNDS.x1 - 0.5 || z < BOUNDS.z0 + 0.5 || z > BOUNDS.z1 - 0.5) return false;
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
  for (let i = 0; i < 200; i++) { const x = R(BOUNDS.x0 + 1.5, BOUNDS.x1 - 1.5), z = R(BOUNDS.z0 + 1.5, BOUNDS.z1 - 1.5); if (walkable(x, z, 0.7)) return new V3(x, 0, z); }
  return city.spawn.clone();
}

/* ============================== humanoids ============================== */
const SKIN = [0xffdbac, 0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0x5c3a1e, 0xffe0bd, 0xd9a066];
const HAIR = [0x1a1a1a, 0x2a1a10, 0x3b2314, 0x6b4423, 0x8a5a2b, 0xd8b25a, 0xe6c88a, 0xb5541f, 0x9e9e9e, 0xe8e8e8, 0xff5fa2];
const SHIRT = [0xff5fa2, 0x4fd1c5, 0xffd166, 0xf72585, 0x4cc9f0, 0xfff3b0, 0xffadad, 0xa78bfa, 0xe63946, 0xf1faee, 0x457b9d, 0x1d3557, 0xffb703, 0x2a9d8f, 0xe76f51, 0x8338ec, 0xff006e, 0x06d6a0, 0x333333, 0xf4a261, 0x90be6d, 0xffffff];
const PANTS = [0x22313f, 0x3d405b, 0x6b4f3a, 0x1b1b1b, 0x4a6fa5, 0xc9b79c, 0x5c677d, 0x7f5539, 0x2b2d42];
const FIRST = ['Gary', 'Brenda', 'Todd', 'Karen', 'Dwayne', 'Linda', 'Chad', 'Doris', 'Kevin', 'Marisol', 'Hank', 'Tiffany', 'Raj', 'Bubba', 'Yolanda', 'Steve', 'Priya', 'Dale', 'Ingrid', 'Marcus', 'Gloria', 'Trent', 'Wanda', 'Earl', 'Jules', 'Mo', 'Sven', 'Keisha', 'Ned', 'Bev', 'Lars', 'Consuela', 'Skip', 'Dolores', 'Brad', 'Fern', 'Ozzie', 'Peggy', 'Rocco', 'Tamsin'];
const JOBS = ['accountant', 'influencer', 'mime', 'dentist', 'crypto bro', 'surf instructor', 'life coach', 'yoga instructor', 'tattoo artist', 'unpaid intern', 'bartender', 'barista', 'podcaster', 'retiree', 'realtor', 'wedding DJ', 'food critic', 'personal trainer', 'street magician', 'between jobs', 'HOA president', 'tourist', 'food truck owner', 'roller skater', 'jazz flautist'];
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
  const skin = pick(SKIN), shirtless = rand() < 0.14;
  return {
    skin, shirt: shirtless ? skin : pick(SHIRT), pants: pick(PANTS), hair: pick(HAIR), shoes: pick([0x111111, 0xffffff, 0x8b4513, 0xd7263d, 0x3a86ff]),
    h: R(0.9, 1.1), w: rand() < 0.22 ? R(1.18, 1.45) : R(0.88, 1.08), headScale: rand() < 0.05 ? R(1.25, 1.4) : R(0.96, 1.06),
    tank: rand() < 0.45, shorts: rand() < 0.65, hairStyle: pick(['bald', 'buzz', 'short', 'short', 'long', 'long', 'afro', 'mohawk', 'bun']),
    hat: rand() < 0.35 ? pick(['cap', 'sunhat', 'bucket', 'cap']) : null, shades: rand() < 0.45, beard: rand() < 0.2,
    name: pick(FIRST), age: RI(19, 78), job: pick(JOBS),
    eyes: pick([0x3b2314, 0x2a1a10, 0x2a6f9e, 0x4a7a3a, 0x6b4a2a]), lips: new THREE.Color(skin).lerp(new THREE.Color(0xb0505a), 0.35).multiplyScalar(0.82).getHex(),
    hatColor: pick([0xe63946, 0x1d3557, 0x111111, 0xffb703, 0x2a9d8f, 0xffffff, 0xff8fb1]),
  };
}
// Realistic-proportioned people built from smooth lathed limbs, merged per body part into one
// vertex-coloured mesh (11 draw calls per person). Each part keeps a box/sphere for hits and ragdolls.
const humanMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0 });
const proxyMat = new THREE.MeshBasicMaterial();
const shade = (hex, k) => new THREE.Color(hex).multiplyScalar(k).getHex();
function createHumanoid(L) {
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const h = L.h, w = L.w, bf = 0.8 + 0.3 * w, t = 0.85 + 0.25 * w;
  const ul = 0.44 * h, ll = 0.46 * h, hipY = ul + ll;
  const pelH = 0.18 * h, chH = 0.5 * h, r = 0.112 * L.headScale;
  const ua = 0.29 * h, la = 0.27 * h;
  const skin = L.skin, shirt = L.shirt, pants = L.pants;
  const parts = {}, pv = {};
  const allPieces = [], proxies = [];
  // Each body part is a bone (an empty transform). Its shapes go into one shared skinned mesh,
  // and an invisible box/sphere proxy is kept for aiming.
  const part = (name, he, parent, y, pieces, sphere = false) => {
    const m = new THREE.Object3D();
    m.position.y = y;
    m.userData.he = he; m.userData.part = name; if (sphere) m.userData.sphere = true;
    parent.add(m); parts[name] = m;
    for (const pc of pieces) allPieces.push([pc, name]);
    const px = new THREE.Mesh(sphere ? new THREE.SphereGeometry(he.x, 8, 6) : boxGeo(he.x * 2, he.y * 2, he.z * 2), proxyMat);
    px.visible = false; px.userData.part = name; m.add(px); proxies.push(px);
    return m;
  };
  // ---- pelvis
  const pel = [P(lathe([[0, -pelH / 2], [0.13 * w, -pelH * 0.45], [0.158 * w, -pelH * 0.1], [0.15 * w, pelH * 0.3], [0.137 * w, pelH / 2], [0, pelH / 2]], 16), pants, [0, 0, 0], [0, 0, 0], [1, 1, 0.7 * bf])];
  pel.push(P(new THREE.CylinderGeometry(0.14 * w, 0.14 * w, 0.035, 16, 1, true), L.shorts ? shade(pants, 0.7) : 0x3a2a1e, [0, pelH / 2 - 0.02, 0], [0, 0, 0], [1, 1, 0.7 * bf]));
  part('pelvis', new V3(0.155 * w, pelH / 2, 0.11 * bf), body, hipY + pelH * 0.25, pel);
  // ---- torso
  const waist = new THREE.Group(); waist.position.y = hipY + pelH * 0.7; body.add(waist); pv.waist = waist;
  const chestZ = 0.6 * bf;
  const tor = [P(lathe([[0, -chH / 2], [0.132 * w, -chH / 2], [0.135 * w, -chH * 0.3], [0.148 * w, -chH * 0.05], [0.165 * w, chH * 0.18], [0.172 * w, chH * 0.33], [0.155 * w, chH * 0.44], [0.09, chH * 0.5], [0, chH * 0.5]], 18), shirt, [0, 0, 0], [0, 0, 0], [1, 1, chestZ])];
  if (w > 1.15) tor.push(P(new THREE.SphereGeometry(0.12 * w, 14, 10), shirt, [0, -chH * 0.16, 0.035 * w], [0, 0, 0], [1, 0.95, 0.85]));
  for (const sx of [-1, 1]) { // pecs and shoulder blades give the torso a sculpted silhouette
    tor.push(P(new THREE.SphereGeometry(0.078 * w, 12, 9), shirt === skin ? shade(skin, 0.98) : shirt, [sx * 0.066 * w, chH * 0.2, 0.055 * bf], [0, 0, 0], [1, 0.72, 0.62]));
    tor.push(P(new THREE.SphereGeometry(0.07 * w, 10, 8), shirt, [sx * 0.07 * w, chH * 0.24, -0.05 * bf], [0, 0, 0], [1, 0.9, 0.55]));
  }
  if (shirt === skin && w < 1.15) { // abs
    for (let k = 0; k < 3; k++) for (const sx of [-1, 1]) tor.push(P(new THREE.SphereGeometry(0.03, 8, 6), shade(skin, 0.97), [sx * 0.03, -chH * 0.02 - k * 0.055, 0.075 * bf], [0, 0, 0], [1, 0.8, 0.45]));
  }
  if (L.trim) { // jersey collar and armhole trim
    tor.push(P(new THREE.TorusGeometry(0.075, 0.012, 6, 18), L.trim, [0, chH * 0.465, 0.012], [Math.PI / 2 - 0.25, 0, 0], [1, 0.75, 1]));
    for (const sx of [-1, 1]) tor.push(P(new THREE.TorusGeometry(0.062, 0.011, 6, 16), L.trim, [sx * 0.15 * w, chH * 0.33, 0], [0, Math.PI / 2, 0], [1, 1.3, 0.7]));
  }
  if (shirt !== skin && L.tank && !L.trim) {
    tor.push(P(new THREE.CylinderGeometry(0.075, 0.09, 0.03, 14, 1, true), shade(shirt, 0.85), [0, chH * 0.47, 0.01], [0.15, 0, 0], [1, 1, 0.8]));
  }
  tor.push(P(new THREE.CylinderGeometry(0.047, 0.056, 0.13, 12), skin, [0, chH / 2 + 0.04, 0]));
  const chest = part('chest', new V3(0.17 * w, chH / 2, 0.11 * bf), waist, chH / 2, tor);
  if (L.number != null) { // jersey number, front and back
    const tx = canvasTex(32, 32, (g) => { g.font = 'bold 26px monospace'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 4; g.strokeStyle = '#ff4f9a'; g.strokeText(String(L.number), 16, 17); g.fillStyle = '#19a7b8'; g.fillText(String(L.number), 16, 17); });
    const nm = new THREE.MeshStandardMaterial({ map: tx, transparent: true, roughness: 0.8 });
    const z = 0.168 * w * chestZ + 0.012;
    for (const s of [1, -1]) {
      const num = new THREE.Mesh(new THREE.PlaneGeometry(0.17, 0.17), nm);
      num.position.set(0, chH * 0.12, s * z); if (s < 0) num.rotation.y = Math.PI; chest.add(num);
    }
  }
  // ---- head
  const neck = new THREE.Group(); neck.position.y = chH + 0.06; waist.add(neck); pv.neck = neck;
  const hd = [];
  hd.push(P(new THREE.SphereGeometry(r, 20, 16), skin, [0, 0.02 * r, -0.02 * r], [0, 0, 0], [0.9, 1.04, 0.98]));
  hd.push(P(new THREE.SphereGeometry(r * 0.72, 16, 12), skin, [0, -0.42 * r, 0.14 * r], [0, 0, 0], [0.95, 0.76, 0.95]));
  hd.push(P(new THREE.SphereGeometry(r * 0.16, 8, 6), shade(skin, 0.93), [0, -0.1 * r, 0.95 * r], [0, 0, 0], [0.8, 1.15, 1.2]));
  for (const s of [-1, 1]) {
    hd.push(P(new THREE.SphereGeometry(r * 0.22, 8, 6), shade(skin, 0.95), [s * 0.88 * r, -0.05 * r, 0], [0, 0, 0], [0.45, 1, 0.7]));
    if (!L.shades) {
      hd.push(P(new THREE.SphereGeometry(r * 0.12, 8, 6), 0xf4efe8, [s * 0.32 * r, 0.06 * r, 0.82 * r], [0, 0, 0], [1, 0.7, 0.6]));
      hd.push(P(new THREE.SphereGeometry(r * 0.07, 6, 5), L.eyes, [s * 0.32 * r, 0.06 * r, 0.89 * r], [0, 0, 0], [1, 1, 0.5]));
    }
    hd.push(P(new THREE.BoxGeometry(r * 0.3, r * 0.06, r * 0.08), shade(L.hair, 0.9), [s * 0.32 * r, 0.24 * r, 0.86 * r], [0, 0, -s * 0.12]));
  }
  hd.push(P(new THREE.BoxGeometry(r * 0.38, r * 0.05, r * 0.06), L.lips, [0, -0.47 * r, 0.83 * r]));
  if (L.shades) {
    for (const s of [-1, 1]) hd.push(P(new THREE.BoxGeometry(r * 0.38, r * 0.2, r * 0.06), 0x111118, [s * 0.32 * r, 0.06 * r, 0.9 * r], [0, s * 0.18, 0]));
    hd.push(P(new THREE.BoxGeometry(r * 1.3, r * 0.05, r * 0.05), 0x222228, [0, 0.14 * r, 0.9 * r]));
  }
  if (L.beard) hd.push(P(new THREE.SphereGeometry(r * 0.76, 14, 10, 0, Math.PI * 2, Math.PI * 0.35, Math.PI * 0.65), L.hair, [0, -0.4 * r, 0.1 * r], [0, 0, 0], [0.98, 0.82, 0.97]));
  const capGeo = (k, cut) => new THREE.SphereGeometry(r * k, 18, 12, 0, Math.PI * 2, 0, Math.PI * cut);
  if (L.hairStyle === 'short' || L.hairStyle === 'long' || L.hairStyle === 'bun') hd.push(P(capGeo(1.05, 0.55), L.hair, [0, 0.04 * r, -0.05 * r], [-0.35, 0, 0], [0.93, 1.02, 1.0]));
  if (L.hairStyle === 'long') hd.push(P(lathe([[0.85 * r, 0.2 * r], [0.95 * r, -0.4 * r], [0.9 * r, -1.5 * r], [0.6 * r, -1.75 * r]], 14), L.hair, [0, 0, -0.18 * r], [0, 0, 0], [1, 1, 0.75]));
  if (L.hairStyle === 'bun') hd.push(P(new THREE.SphereGeometry(r * 0.42, 10, 8), L.hair, [0, 0.75 * r, -0.75 * r]));
  if (L.hairStyle === 'afro') hd.push(P(new THREE.IcosahedronGeometry(r * 1.32, 2), L.hair, [0, 0.42 * r, -0.3 * r]));
  if (L.hairStyle === 'mohawk') hd.push(P(new THREE.BoxGeometry(r * 0.2, r * 0.55, r * 1.7), L.hair, [0, 0.95 * r, -0.1 * r]));
  if (L.hairStyle === 'buzz') hd.push(P(capGeo(1.01, 0.5), shade(L.hair, 0.8), [0, 0.03 * r, -0.04 * r], [-0.35, 0, 0], [0.92, 1.03, 0.99]));
  if (L.hat) {
    const hc = L.hatColor;
    if (L.hat === 'cap') { hd.push(P(capGeo(1.1, 0.5), hc, [0, 0.12 * r, -0.03 * r], [-0.15, 0, 0], [0.95, 1, 1])); hd.push(P(new THREE.CylinderGeometry(r * 0.75, r * 0.75, r * 0.05, 14, 1, false, -Math.PI / 2, Math.PI), hc, [0, 0.33 * r, 0.62 * r], [0.15, 0, 0], [1, 1, 1.1])); }
    if (L.hat === 'bucket') hd.push(P(lathe([[1.3 * r, 0.3 * r], [1.05 * r, 0.55 * r], [0.85 * r, 1.15 * r], [0, 1.2 * r]], 16), hc));
    if (L.hat === 'sunhat') { hd.push(P(new THREE.CylinderGeometry(r * 2.2, r * 2.2, r * 0.05, 20), 0xf2d08a, [0, 0.5 * r, 0])); hd.push(P(lathe([[0.95 * r, 0.45 * r], [0.9 * r, 1.0 * r], [0, 1.1 * r]], 16), 0xf2d08a)); hd.push(P(new THREE.CylinderGeometry(r * 0.96, r * 0.96, r * 0.2, 16, 1, true), 0xff4f9a, [0, 0.58 * r, 0])); }
  }
  if (L.headband) hd.push(P(new THREE.TorusGeometry(r * 0.97, r * 0.11, 6, 20), L.headband, [0, 0.38 * r, -0.03 * r], [Math.PI / 2 - 0.25, 0, 0], [0.93, 1, 1]));
  part('head', new V3(r * 1.02, r * 1.02, r * 1.02), neck, r * 0.95, hd, true);
  // ---- arms
  for (const s of [-1, 1]) {
    const S = s < 0 ? 'L' : 'R';
    const sh = new THREE.Group(); sh.position.set(s * (0.172 * w + 0.03 * t), chH - 0.07, 0); waist.add(sh); pv['shoulder' + S] = sh;
    const sleeve = !L.tank && shirt !== skin;
    const uaP = [P(lathe([[0, -ua / 2 - 0.01], [0.037 * t, -ua / 2], [0.044 * t, -ua * 0.2], [0.05 * t, ua * 0.15], [0.05 * t, ua / 2 - 0.02], [0, ua / 2]], 12), skin)];
    uaP.push(P(new THREE.SphereGeometry(0.058 * t, 12, 10), sleeve ? shirt : skin, [0, ua / 2 - 0.035, 0], [0, 0, 0], [1, 1.15, 1]));
    if (sleeve) uaP.push(P(lathe([[0.06 * t, -0.02], [0.064 * t, ua * 0.25], [0.066 * t, ua / 2 - 0.02], [0, ua / 2 + 0.03]], 12), shirt));
    part('uArm' + S, new V3(0.05 * t, ua / 2, 0.05 * t), sh, -ua / 2, uaP);
    const el = new THREE.Group(); el.position.y = -ua; sh.add(el); pv['elbow' + S] = el;
    const laP = [P(lathe([[0, -la / 2 + 0.01], [0.03 * t, -la / 2 + 0.02], [0.034 * t, -la * 0.2], [0.044 * t, la * 0.25], [0.042 * t, la / 2], [0, la / 2 + 0.02]], 12), skin)];
    laP.push(P(new THREE.CapsuleGeometry(0.028, 0.06, 4, 8), skin, [0, -la / 2 - 0.045, 0.005], [0, 0, 0], [1.25, 1, 0.6]));
    laP.push(P(new THREE.CapsuleGeometry(0.011, 0.035, 3, 6), skin, [-s * 0.005, -la / 2 - 0.025, 0.03], [-0.6, 0, 0]));
    for (let f = 0; f < 4; f++) laP.push(P(new THREE.CapsuleGeometry(0.0085, 0.038, 3, 5), shade(skin, 0.97), [s * 0.002, -la / 2 - 0.1, -0.012 + f * 0.009 + 0.003], [0.12, 0, 0]));
    part('lArm' + S, new V3(0.042 * t, la / 2, 0.042 * t), el, -la / 2, laP);
    // ---- legs
    const hp = new THREE.Group(); hp.position.set(s * 0.085 * w, hipY, 0); body.add(hp); pv['hip' + S] = hp;
    const ulP = [P(lathe([[0, -ul / 2 - 0.02], [0.05 * t, -ul / 2], [0.056 * t, -ul / 2 + 0.06], [0.07 * t, -ul * 0.1], [0.082 * t, ul * 0.25], [0.086 * t, ul / 2 - 0.02], [0.06 * t, ul / 2 + 0.03], [0, ul / 2 + 0.04]], 14), L.shorts ? skin : pants)];
    if (L.shorts) ulP.push(P(lathe([[0.083 * t, -ul * 0.12], [0.092 * t, ul * 0.2], [0.094 * t, ul / 2], [0, ul / 2 + 0.05]], 14), pants));
    if (L.trim) { ulP.push(P(new THREE.BoxGeometry(0.012, ul * 0.6, 0.05), L.trim, [s * 0.094 * t, ul * 0.18, 0])); ulP.push(P(new THREE.CylinderGeometry(0.0835 * t, 0.0835 * t, 0.025, 14, 1, true), L.trim, [0, -ul * 0.1, 0])); }
    if (!L.shorts) ulP.push(P(new THREE.SphereGeometry(0.056 * t, 10, 8), shade(pants, 0.95), [0, -ul / 2 + 0.01, 0.012], [0, 0, 0], [1, 0.9, 0.9]));
    part('uLeg' + S, new V3(0.075 * t, ul / 2, 0.075 * t), hp, -ul / 2, ulP);
    const kn = new THREE.Group(); kn.position.y = -ul; hp.add(kn); pv['knee' + S] = kn;
    const b = -ll / 2 + 0.075;
    const llP = [];
    if (L.shorts) {
      llP.push(P(lathe([[0, b - 0.01], [0.034 * t, b], [0.038 * t, b + 0.06], [0.055 * t, ll * 0.05], [0.063 * t, ll * 0.22], [0.056 * t, ll * 0.4], [0.05 * t, ll / 2], [0, ll / 2 + 0.02]], 12), skin));
      llP.push(P(new THREE.CylinderGeometry(0.039 * t, 0.037 * t, 0.07, 12, 1, true), 0xf4f4f0, [0, b + 0.03, 0]));
    } else {
      llP.push(P(lathe([[0, b - 0.01], [0.052 * t, b], [0.056 * t, b + 0.08], [0.062 * t, ll * 0.2], [0.06 * t, ll / 2], [0, ll / 2 + 0.02]], 12), pants));
    }
    llP.push(P(new THREE.CapsuleGeometry(0.046, 0.17, 4, 10), L.shoes, [0, -ll / 2 + 0.05, 0.05], [Math.PI / 2, 0, 0], [1.05, 1, 0.75]));
    llP.push(P(new THREE.BoxGeometry(0.1, 0.022, 0.27), L.shoes === 0xffffff ? 0xd8d8d8 : 0xf2f2f2, [0, -ll / 2 + 0.011, 0.05]));
    part('lLeg' + S, new V3(0.06 * t, ll / 2, 0.06 * t), kn, -ll / 2, llP);
  }
  const skinMesh = buildSkin(root, parts, pv, allPieces);
  return { root, body, parts, pv, proxies, skin: skinMesh, height: hipY + pelH + chH + r * 2.2, look: L, phase: R(0, 6.28), dims: { la, ua } };
}
// Joints where neighbouring parts blend together, with the blend radius in metres.
const SKIN_BLEND = { neck: 0.075, waist: 0.13, shoulderL: 0.085, shoulderR: 0.085, elbowL: 0.065, elbowR: 0.065, hipL: 0.1, hipR: 0.1, kneeL: 0.07, kneeR: 0.07 };
function buildSkin(root, parts, pv, allPieces) {
  root.updateMatrixWorld(true);
  const names = Object.keys(parts), idx = Object.fromEntries(names.map((n, i) => [n, i]));
  const joints = JOINTS.map(([a, b, j]) => ({ a: idx[a], b: idx[b], p: pv[j].getWorldPosition(new V3()), r: SKIN_BLEND[j] }));
  const geos = []; let count = 0;
  for (const [pc, name] of allPieces) {
    const g = pc.geo.index ? pc.geo.toNonIndexed() : pc.geo.clone(); pc.geo.dispose();
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(parts[name].matrixWorld, pc.matrix));
    geos.push([g, pc.color, idx[name]]); count += g.attributes.position.count;
  }
  const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), col = new Float32Array(count * 3);
  const si = new Uint16Array(count * 4), sw = new Float32Array(count * 4);
  const c = new THREE.Color(), v = new V3(); let o = 0;
  for (const [g, color, pi] of geos) {
    const n = g.attributes.position.count, pa = g.attributes.position.array;
    pos.set(pa, o * 3); nor.set(g.attributes.normal.array, o * 3); c.set(color);
    for (let i = 0; i < n; i++) {
      const k = o + i;
      col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
      v.set(pa[i * 3], pa[i * 3 + 1], pa[i * 3 + 2]);
      let other = pi, w = 0;
      for (const j of joints) {
        if (j.a !== pi && j.b !== pi) continue;
        const d = v.distanceTo(j.p);
        if (d < j.r) { const ww = 0.5 * Math.pow(1 - d / j.r, 1.3); if (ww > w) { w = ww; other = j.a === pi ? j.b : j.a; } }
      }
      si[k * 4] = pi; si[k * 4 + 1] = other; sw[k * 4] = 1 - w; sw[k * 4 + 1] = w;
    }
    o += n; g.dispose();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  const sm = new THREE.SkinnedMesh(geo, humanMat);
  sm.castShadow = true; sm.frustumCulled = false;
  root.add(sm); root.updateMatrixWorld(true);
  sm.bind(new THREE.Skeleton(names.map((n) => parts[n])));
  return sm;
}
// Procedural animation: eased toward each frame's target so changes of gait never snap.
function poseHumanoid(H, mode, amt, dt, t) {
  const p = H.pv, a = dt > 0 ? 1 - Math.exp(-dt * 14) : 1;
  const E = (o, ax, v) => { o.rotation[ax] += (v - o.rotation[ax]) * a; };
  const k = Math.min(1, amt * 1.5);
  if (mode === 'walk' || mode === 'run' || mode === 'flee') {
    const run = mode !== 'walk';
    H.phase += dt * (run ? 11.5 : 7.2) * amt;
    const ph = H.phase, sw = Math.sin(ph) * (run ? 0.85 : 0.5) * k, lean = run ? 0.14 : 0.04;
    E(p.hipL, 'x', sw - lean); E(p.hipR, 'x', -sw - lean);
    E(p.hipL, 'z', 0); E(p.hipR, 'z', 0);
    E(p.kneeL, 'x', (Math.max(0, Math.sin(ph + 1.9)) * (run ? 1.6 : 0.95) + 0.1) * k);
    E(p.kneeR, 'x', (Math.max(0, Math.sin(ph + 1.9 + Math.PI)) * (run ? 1.6 : 0.95) + 0.1) * k);
    H.body.position.y = (Math.abs(Math.cos(ph)) - 0.6) * (run ? 0.07 : 0.035) * k;
    E(H.body, 'y', Math.sin(ph) * (run ? 0.12 : 0.09) * k);
    E(H.body, 'z', Math.cos(ph) * (run ? 0.025 : 0.035) * k);
    E(p.waist, 'y', -Math.sin(ph) * (run ? 0.24 : 0.16) * k);
    E(p.waist, 'x', run ? 0.2 : 0.05); E(p.waist, 'z', -Math.cos(ph) * 0.03 * k);
    E(p.neck, 'x', run ? -0.12 : -0.03);
    if (mode === 'flee') { // arms up, panicking, head whipping round
      E(p.shoulderL, 'x', Math.sin(ph * 1.3) * 0.5 - 0.3); E(p.shoulderL, 'y', 0); E(p.shoulderL, 'z', -2.5 + Math.sin(ph * 2) * 0.35);
      E(p.shoulderR, 'x', Math.cos(ph * 1.3) * 0.5 - 0.3); E(p.shoulderR, 'y', 0); E(p.shoulderR, 'z', 2.5 - Math.cos(ph * 2) * 0.35);
      E(p.elbowL, 'x', -0.7); E(p.elbowR, 'x', -0.7);
      E(p.neck, 'y', Math.sin(t * 7) * 0.55);
    } else {
      const aL = -sw * (run ? 1.1 : 0.75), aR = sw * (run ? 1.1 : 0.75);
      E(p.shoulderL, 'x', aL); E(p.shoulderL, 'y', 0); E(p.shoulderL, 'z', -0.1);
      E(p.shoulderR, 'x', aR); E(p.shoulderR, 'y', 0); E(p.shoulderR, 'z', 0.1);
      E(p.elbowL, 'x', run ? -1.4 : -0.3 - Math.max(0, -aL) * 0.7);
      E(p.elbowR, 'x', run ? -1.4 : -0.3 - Math.max(0, -aR) * 0.7);
      E(p.neck, 'y', -(H.body.rotation.y + p.waist.rotation.y) * 0.8);
    }
  } else { // idle: breathing, weight shifting from foot to foot, glancing around
    const ws = Math.sin(t * 0.55 + H.phase);
    H.body.position.y = -Math.abs(ws) * 0.012;
    E(H.body, 'y', 0); E(H.body, 'z', ws * 0.035);
    E(p.hipL, 'x', -0.02); E(p.hipR, 'x', -0.02);
    E(p.hipL, 'z', ws * 0.03); E(p.hipR, 'z', ws * 0.03);
    E(p.kneeL, 'x', Math.max(0, -ws) * 0.22 + 0.03); E(p.kneeR, 'x', Math.max(0, ws) * 0.22 + 0.03);
    E(p.waist, 'x', -0.02 + Math.sin(t * 1.7 + H.phase) * 0.018); E(p.waist, 'y', 0); E(p.waist, 'z', -ws * 0.045);
    const sway = Math.sin(t * 0.9 + H.phase) * 0.04;
    E(p.shoulderL, 'x', 0.04 + sway); E(p.shoulderL, 'y', 0); E(p.shoulderL, 'z', -0.13);
    E(p.shoulderR, 'x', 0.04 - sway); E(p.shoulderR, 'y', 0); E(p.shoulderR, 'z', 0.13);
    E(p.elbowL, 'x', -0.28); E(p.elbowR, 'x', -0.28);
    if (H.phone) { E(p.shoulderR, 'x', -0.4); E(p.elbowR, 'x', -1.55); E(p.neck, 'x', 0.38); E(p.neck, 'y', 0); }
    else { E(p.neck, 'x', 0); E(p.neck, 'y', Math.sin(t * 0.33 + H.phase * 3) * 0.45 * Math.max(0, Math.sin(t * 0.21 + H.phase))); }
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
  splash() { noise({ dur: 0.35, vol: 0.3, f: 900, f2: 300, type: 'lowpass' }); noise({ dur: 0.2, vol: 0.12, f: 3000, type: 'highpass', delay: 0.05 }); },
  buzzer() { osc({ type: 'sawtooth', f: 180, dur: 0.9, vol: 0.2, filter: { type: 'lowpass', f: 900 } }); osc({ type: 'square', f: 182, dur: 0.9, vol: 0.08 }); },
};

/* ============================== player ============================== */
const player = {
  pos: new V3(), yaw: 0, pitch: 0.08, modelYaw: 0, H: null, cooldown: 0, throwAnim: 0, aimFace: 0, moveAmt: 0, heldBall: null,
};
function buildPlayer() {
  if (player.H) scene.remove(player.H.root);
  player.H = createHumanoid({ skin: 0xc68642, shirt: 0xf7f7f4, pants: 0xf7f7f4, hair: 0x111111, shoes: 0xffffff, h: 1.02, w: 1.05, headScale: 1, tank: true, shorts: true, hairStyle: 'buzz', hat: null, shades: false, beard: false, number: 3, trim: 0x19a7b8, eyes: 0x2a1a10, lips: 0x8a4a3a, headband: 0x19a7b8 });
  player.H.root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  const hb = mesh(new THREE.SphereGeometry(0.14, 14, 10), stdMat({ map: ballTex }), false);
  hb.position.set(0, -player.H.dims.la / 2 - 0.18, 0.03); player.H.parts.lArmR.add(hb); player.heldBall = hb;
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
    n.H.skin.geometry.dispose(); n.H.skin.skeleton.dispose();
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
    if (e.target.position.x > SHORE && Math.abs(v) > 2) { lastThud = clock; splash(new V3(e.target.position.x, 0.15, e.target.position.z), 18); if (!n.splashed) { n.splashed = true; popup('SPLASH', e.target.position, 'pop tag'); } return; }
    if (Math.abs(v) > 4) { lastThud = clock; SFX.thud(); if (Math.abs(v) > 7) shake = Math.max(shake, 0.12); }
  }
}

/* ============================== balls ============================== */
const BALL_R = 0.14, HIT_R = 0.17;
const ballGeo = new THREE.SphereGeometry(BALL_R, 16, 12), ballMat = stdMat({ map: ballTex });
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
    if (p.x > SHORE + 0.5 && p.y < 0.35) { splash(new V3(p.x, 0.15, p.z), 10); removeBall(b); continue; }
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
function splash(p, count) {
  SFX.splash();
  for (let i = 0; i < count; i++) {
    const m = new THREE.Mesh(partGeo, basic(pick([0xffffff, 0x9fe8ff, 0xcff6ff]))); m.position.copy(p); scene.add(m);
    parts.push({ m, v: new V3(R(-1.5, 1.5), R(3, 6), R(-1.5, 1.5)), life: R(0.5, 0.9), spin: new V3(0, 0, 0) });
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
let shake = 0, slowmo = 0, killcam = null, camOverride = null;
let killcamOn = loadPref('hh_killcam', true);
function lookDir(yaw, pitch, out = new V3()) { return out.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)); }
const camPos = new V3(), camDir = new V3();
function updateCamera(rdt) {
  if (camOverride) { camera.position.copy(camOverride.pos); camera.lookAt(camOverride.look); return; }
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
  for (const n of npcs) if (!n.rag) for (const m of n.H.proxies) _aimTargets.push(m);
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
// One gesture for aim + throw: press to start aiming (arc shows), drag to steer, release to throw.
const keys = {};
let holding = false;
const stick = { id: null, ox: 0, oy: 0, x: 0, y: 0 };
let aimId = null, aimX = 0, aimY = 0;
let mouseAim = null; // desktop without pointer lock: drag to steer the aim
const isTouch = window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
document.body.classList.toggle('touch', isTouch);
const stickEl = $('#stick'), knobEl = $('#knob'), aimHint = $('#aimHint');
const AIM_SENS = 0.0048;
function look(dx, dy, s) { player.yaw -= dx * s; player.pitch = clamp(player.pitch - dy * s, -0.75, 0.95); }
function startAim() { holding = true; document.body.classList.add('aiming'); }
function releaseAim(throwIt) { holding = false; document.body.classList.remove('aiming'); if (throwIt) doThrow(); }
ui.addEventListener('pointerdown', (e) => {
  initAudio();
  if (killcam && state === 'play') { killcam.t = killcam.dur; return; }
  if (state !== 'play' || e.target.closest('button')) return;
  if (e.pointerType === 'mouse') {
    if (e.button !== 0) return;
    if (!document.pointerLockElement) {
      try { const r = canvas.requestPointerLock && canvas.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (err) { /* not allowed here */ }
      mouseAim = { x: e.clientX, y: e.clientY };
    }
    startAim();
    return;
  }
  e.preventDefault();
  if (e.clientX < window.innerWidth * 0.45 && stick.id === null) {
    stick.id = e.pointerId; stick.ox = e.clientX; stick.oy = e.clientY; stick.x = stick.y = 0;
    stickEl.style.left = e.clientX + 'px'; stickEl.style.top = e.clientY + 'px'; stickEl.classList.add('on');
    knobEl.style.transform = 'translate(-50%,-50%)';
  } else if (aimId === null) {
    aimId = e.pointerId; aimX = e.clientX; aimY = e.clientY;
    aimHint.style.left = e.clientX + 'px'; aimHint.style.top = e.clientY + 'px';
    startAim();
  }
}, { passive: false });
window.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'mouse') {
    if (mouseAim && !document.pointerLockElement) { look(e.clientX - mouseAim.x, e.clientY - mouseAim.y, 0.0042); mouseAim.x = e.clientX; mouseAim.y = e.clientY; }
    return;
  }
  if (e.pointerId === stick.id) {
    let dx = e.clientX - stick.ox, dy = e.clientY - stick.oy; const d = Math.hypot(dx, dy), max = 56;
    if (d > max) { dx *= max / d; dy *= max / d; }
    stick.x = dx / max; stick.y = dy / max;
    knobEl.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
  } else if (e.pointerId === aimId) {
    look(e.clientX - aimX, e.clientY - aimY, AIM_SENS); aimX = e.clientX; aimY = e.clientY;
    aimHint.style.left = e.clientX + 'px'; aimHint.style.top = e.clientY + 'px';
  }
}, { passive: true });
function endPointer(e, cancelled) {
  if (e.pointerType === 'mouse') {
    if (holding && e.button === 0) { mouseAim = null; releaseAim(!cancelled); }
    return;
  }
  if (e.pointerId === stick.id) { stick.id = null; stick.x = stick.y = 0; stickEl.classList.remove('on'); }
  if (e.pointerId === aimId) { aimId = null; releaseAim(!cancelled); }
}
window.addEventListener('pointerup', (e) => endPointer(e, false));
window.addEventListener('pointercancel', (e) => endPointer(e, true));
document.addEventListener('mousemove', (e) => { if (document.pointerLockElement && state === 'play' && !killcam) look(e.movementX, e.movementY, 0.0022); });
let hadLock = false;
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement) { hadLock = true; mouseAim = null; }
  else if (hadLock && state === 'play') { hadLock = false; releaseAim(false); pause(); }
});
window.addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (e.code === 'Space' && state === 'play') { if (!e.repeat) startAim(); e.preventDefault(); }
  if (e.code === 'Escape' || e.code === 'KeyP') { if (state === 'play') pause(); else if (state === 'paused') resume(); }
  if (e.code === 'KeyK' && killcam) killcam.t = killcam.dur;
});
window.addEventListener('keyup', (e) => {
  keys[e.code] = false;
  if (e.code === 'Space' && holding && state === 'play') releaseAim(true);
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
  player.pos.copy(city.spawn); player.yaw = Math.PI / 2; player.pitch = 0.08; player.modelYaw = player.yaw;
  if (!player.H) buildPlayer();
  for (let i = 0; i < NPC_COUNT; i++) spawnNPC(false);
  // nudge any NPC spawned on top of the player
  npcs.forEach((n) => { if (n.H.root.position.distanceTo(player.pos) < 4) n.H.root.position.copy(randomWalkable()); });
  updateCityLabel(T);
  applyQuality();
  camPos.copy(player.pos).add(new V3(-2, 2.2, -3));
}
function updateCityLabel(T) {
  document.querySelectorAll('.city-name').forEach((e) => (e.textContent = city.name));
  document.querySelectorAll('.city-seed').forEach((e) => (e.textContent = `seed ${String(seed).padStart(6, '0')}`));
  $('#bestBlitz').textContent = bestBlitz ? bestBlitz.toLocaleString('en-US') : '—';
}
function show(id) { ['#menu', '#pause', '#results'].forEach((s) => $(s).hidden = s !== id); document.body.classList.toggle('in-menu', !!id); }
function startGame(m) {
  mode = m; resetStats();
  player.pos.copy(city.spawn); player.yaw = Math.PI / 2; player.pitch = 0.08;
  timeLeft = mode === 'blitz' ? 120 : 0;
  $('#timer').hidden = mode !== 'blitz';
  state = 'play'; show(null);
  clock = 0; stats.lastHit = -99;
  if (killcam) endKillcam();
}
function pause() { if (state !== 'play') return; state = 'paused'; releaseAim(false); show('#pause'); if (document.pointerLockElement) document.exitPointerLock(); }
function resume() { state = 'play'; show(null); }
function endBlitz() {
  state = 'over'; releaseAim(false); SFX.buzzer();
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
      menuAngle += rdt * 0.05;
      const t = now / 1000; gameTime += rdt;
      npcs.forEach((n) => updateNPC(n, rdt, gameTime));
      world.step(1 / 60, rdt, 3);
      npcs.forEach((n) => { if (n.rag) updateRagdoll(n, 0); });
      camera.position.set(HALF - 40 + Math.cos(menuAngle) * 70, 30, Math.sin(menuAngle) * 70);
      camera.lookAt(HALF - 10, 4, 0);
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
  fill.position.set(focus.x - sd.x * 60, focus.y + 40, focus.z - sd.z * 60); fill.target.position.copy(focus);
  if (state === 'menu') { Object.assign(sun.shadow.camera, { left: -150, right: 150, top: 150, bottom: -150, far: 300 }); }
  else Object.assign(sun.shadow.camera, { left: -38, right: 38, top: 38, bottom: -38, far: 180 });
  sun.shadow.camera.updateProjectionMatrix();
  updatePops(rdt);
  sky.position.copy(camera.position);
  waterMat.uniforms.time.value = now / 1000; sky.material.uniforms.time.value = now / 1000;
  if (city.foam) city.foam.position.x = SHORE + 0.4 + Math.sin(now / 900) * 0.6;
  renderer.setRenderTarget(rt);
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  renderer.render(postScene, postCam);
}

/* ============================== boot ============================== */
buildWorld(seed);
show('#menu');
document.body.classList.add('ready');
requestAnimationFrame(frame);

// small hook for automated testing / debugging
window.__hoop = {
  get state() { return state; }, stats,
  setCam(p, l) { camOverride = p ? { pos: new V3(...p), look: new V3(...l) } : null; }, npcs: () => npcs, player, startGame, buildWorld,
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
