import * as THREE from '../vendor/three.module.min.js';
import { WISHES as W } from '../wishes.js';
import { ease, clamp, damp, lerp, Timeline } from './util.js';
import { createSky, createStarfield, createMoon, createGround, createForest, createSnow, createBokeh, createSparkle, PAL } from './env.js';
import { createTree, treeY } from './tree.js';
import { WishStars } from './stars.js';
import { Sparks, Flashes } from './fx.js';

THREE.ColorManagement.enabled = false;
const $ = (id) => document.getElementById(id);
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ================= renderer & scene ================= */
const canvas = $('gl');
const small = Math.min(innerWidth, innerHeight) < 700;
const lowEnd = (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 3;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !lowEnd, powerPreference: 'high-performance', alpha: false });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.setClearColor(PAL.night);
canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x26375c, 50, 190);
const FOV = 50;
const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 1200);
scene.add(camera);

/* quality ladder: lowered automatically when fps drops */
const Q = { level: (small && lowEnd) ? 1 : 0 };
const LEVELS = [
  { pr: 2, snow: 1.0, tree: small ? 0.84 : 1.0, bokeh: true, sparks: 1 },
  { pr: 1.6, snow: 0.7, tree: 0.62, bokeh: true, sparks: 0.75 },
  { pr: 1.3, snow: 0.5, tree: 0.46, bokeh: false, sparks: 0.55 },
  { pr: 1.0, snow: 0.35, tree: 0.34, bokeh: false, sparks: 0.4 },
];

const sky = createSky(); scene.add(sky.mesh);
const skyGroup = new THREE.Group(); skyGroup.add(createStarfield()); skyGroup.add(createMoon()); scene.add(skyGroup);
const ground = createGround(); scene.add(ground.mesh);
scene.add(createForest());
const SNOW_N = 1700; const snow = createSnow(SNOW_N); scene.add(snow);
const bokeh = createBokeh(); camera.add(bokeh);
const sparkle = createSparkle(small ? 520 : 800); scene.add(sparkle);
const tree = createTree({ count: 6000 }); scene.add(tree.group);
scene.add(new THREE.HemisphereLight(0x8fa6d0, 0x26375c, 1.1));
const moonLight = new THREE.DirectionalLight(0xcfd9f2, 1.6); moonLight.position.set(-5, 8, 6); scene.add(moonLight);
const warmLight = new THREE.PointLight(0xe7bd80, 0, 14, 1.6); warmLight.position.set(0, 1.4, 0); scene.add(warmLight);
const sparks = new Sparks(2800); scene.add(sparks.points);
const flashes = new Flashes(scene);
const stars = new WishStars(scene, reduce);

/* ================= camera rig ================= */
const rig = { theta: 0.0, elev: 0.15, vTheta: 0, vElev: 0, zoom: 1, offY: 0, intro: 0, auto: 0.02, dragging: false, baseR: 18 };
const CY = 3.3;
let pxScale = 1;
function fitRadius() {
  const a = camera.aspect, t = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
  return Math.max(7.9 / (2 * t * a), 12.8 / (2 * t));
}
function resize() {
  const w = innerWidth, h = innerHeight;
  const pr = Math.min(devicePixelRatio || 1, LEVELS[Q.level].pr) * pxScale;
  renderer.setPixelRatio(pr); renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  const sc = renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2)));
  [snow.material, bokeh.material, sparkle.material, sparks.material, ...stars.list.map((s) => s.trail.material)].forEach((m) => (m.uniforms.uScale.value = sc));
  skyGroup.children[0].children.forEach((p) => (p.material.uniforms.uPR.value = Math.min(pr, 2)));
  tree.setScale(sc); rig.baseR = fitRadius();
}
addEventListener('resize', resize);
addEventListener('orientationchange', () => setTimeout(resize, 250));
function applyQuality() {
  const L = LEVELS[Q.level];
  tree.setFraction(L.tree); snow.geometry.setDrawRange(0, Math.floor(SNOW_N * L.snow)); bokeh.visible = L.bokeh;
  sparks.limit = Math.floor(sparks.max * L.sparks); resize();
}

function applyCamera() {
  const ie = ease.inOut(clamp(rig.intro));
  rig.elev = clamp(rig.elev, 0.02, 0.72);
  const breath = reduce ? 0 : Math.sin(time * 0.5) * 0.12;
  const R = rig.baseR * rig.zoom * (1 + 0.12 * (1 - ie)) + breath;
  const ce = Math.cos(rig.elev);
  camera.position.set(R * ce * Math.sin(rig.theta), CY + R * Math.sin(rig.elev) + 12 * (1 - ie), R * ce * Math.cos(rig.theta));
  camera.lookAt(0, CY + rig.offY + 17 * (1 - ie), 0);
}

/* ================= game state ================= */
const tl = new Timeline();
const env = { snowSpeed: 1 };
let time = 0, fall = 0, state = 'loading', introRun = false, collected = 0, idle = 0, flight = null;
let wordTargets = null;
const setState = (s) => { state = s; document.body.dataset.state = s; };
const camZoom = { zoom: 1, offY: 0 }; // gameplay camera targets (eased every frame)

/* ---- texts ---- */
$('introTitle').textContent = W.intro.title;
$('startBtn').textContent = W.intro.button;
$('hint').textContent = W.hud.hint;
$('nextBtn').textContent = W.card.next;
$('finTitle').textContent = W.finale.title; $('finText').textContent = W.finale.text; $('finSign').textContent = W.finale.sign;
$('viewBtn').textContent = W.finale.view; $('againBtn').textContent = W.finale.again; $('reopen').textContent = W.finale.back;
const pips = $('pips'); for (let i = 0; i < 5; i++) pips.appendChild(document.createElement('i'));
function setCounter(n, pop) {
  const c = $('cnt'); c.textContent = n;
  if (pop) { c.classList.remove('pop'); void c.offsetWidth; c.classList.add('pop'); }
  [...pips.children].forEach((p, i) => p.classList.toggle('on', i < n));
}

/* ---- tap on star ---- */
const _v = new THREE.Vector3();
function starScreen(s) { _v.copy(s.pos).project(camera); return [(_v.x * 0.5 + 0.5) * innerWidth, (-_v.y * 0.5 + 0.5) * innerHeight, _v.z]; }
function pickStar(x, y) {
  let best = null, bd = 1e9;
  stars.list.forEach((s) => {
    if (s.state !== 'orbit' || s.appear < 0.6) return;
    const [sx, sy] = starScreen(s); const d = Math.hypot(sx - x, sy - y);
    if (d < 48 && d < bd) { bd = d; best = s; }   // 96px hit area (>=64px)
  });
  return best;
}
function onStarTap(s) {
  idle = 0; stars.list.forEach((o) => (o.hint = 0));
  s.state = 'held'; s.hint = 0; game.current = s;
  const p = s.pos;
  flashes.add(p, { kind: 'glow', size0: 0.6, size1: 4.2, dur: 0.7, color: 0xffe2b0 });
  if (!reduce) { flashes.add(p, { kind: 'ring', size0: 0.5, size1: 5.5, dur: 0.9, color: 0xffd9a0, opacity: 0.9 });
    sparks.burst(p.x, p.y, p.z, 36, 3.2, 1.2, 0.1, [[1, 0.82, 0.5], [1, 0.93, 0.75]], { drag: 1.6, grav: 0.2 }); }
  camZoom.zoom = reduce ? 1 : 0.9; camZoom.offY = -1.9;
  showCard(collected);
  setState('card');
}
const game = { current: null };
function showCard(i) {
  const box = $('wishText'); box.textContent = '';
  W.wishes[i].split(/\s+/).forEach((word, k) => {
    const sp = document.createElement('span'); sp.textContent = word; sp.style.transitionDelay = (0.5 + k * 0.075).toFixed(3) + 's'; box.appendChild(sp);
  });
}

/* ---- card → flight → impact ---- */
$('nextBtn').addEventListener('click', () => {
  if (state !== 'card') return;
  setState('fly'); camZoom.zoom = 1; camZoom.offY = 0;
  const s = game.current, k = collected;
  const t = clamp((k + 0.5) / 5, 0.1, 0.9);
  const ang = Math.PI / 2 - rig.theta + (Math.random() - 0.5) * 0.9;
  const p2 = tree.surface(t, ang, 1.02), p0 = s.pos.clone();
  const out = new THREE.Vector3(p2.x, 0, p2.z).normalize();
  const p1 = p0.clone().lerp(p2, 0.5).add(new THREE.Vector3(0, 1.8 + Math.random() * 0.8, 0)).addScaledVector(out, 1.4);
  s.state = 'flying'; s.trail.reset(s.pos);
  flight = { s, p0, p1, p2, t: 0, dur: reduce ? 0.5 : 1.25 };
});
function impact(s, p) {
  s.state = 'placed'; s.fly = { scale: 0.3 };
  const u = tree.u;
  u.uImpact.value.copy(p); u.uImpactR.value = 0; u.uImpactK.value = 1; u.uWave.value = 1;
  const k = collected; collected++;
  const target = collected / 5 + (collected === 5 ? 0.13 : 0);
  const from = u.uLight.value;
  tl.tween(reduce ? 0.6 : 1.7, (e) => (u.uLight.value = lerp(from, target, e)), { ease: ease.inOut });
  tl.to(u.uImpactR, 'value', 7.5, 1.2, { ease: ease.out });
  tl.to(u.uImpactK, 'value', 0, 1.0, { delay: 0.35, ease: ease.inOut });
  tl.to(u.uWave, 'value', 0, 0.8, { delay: 1.3, ease: ease.inOut });
  flashes.add(p, { kind: 'glow', size0: 0.5, size1: 5.2, dur: 0.8, color: 0xffe9c4 });
  if (!reduce) {
    flashes.add(p, { kind: 'ring', size0: 0.4, size1: 4.6, dur: 0.8, color: 0xffd9a0 });
    sparks.burst(p.x, p.y, p.z, 70, 4.2, 1.3, 0.11, [[1, 0.8, 0.45], [1, 0.92, 0.7], [0.56, 0.84, 0.76], [0.91, 0.63, 0.66]], { drag: 1.5, grav: 0.9 });
  }
  setCounter(collected, true); idle = 0;
  tl.after(reduce ? 0.7 : 1.9, () => { if (collected >= 5) startFinale(); else { setState('play'); idle = 0; } });
}

/* ================= finale ================= */
const DONE_OFF = -2.0, DONE_ZOOM = 1.25;
let wordPts = null;
function buildWord(word, max) {
  const cw = 1100, ch = 230, c = document.createElement('canvas'); c.width = cw; c.height = ch; const g = c.getContext('2d');
  g.font = 'italic 600 150px "Cormorant Garamond", Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff';
  const tw = g.measureText(word).width; g.fillText(word, cw / 2, ch / 2 + 8); g.strokeStyle = '#fff'; g.lineWidth = 4; g.strokeText(word, cw / 2, ch / 2 + 8);
  const d = g.getImageData(0, 0, cw, ch).data, pts = [];
  for (let y = 0; y < ch; y += 2) for (let x = 0; x < cw; x += 3) if (d[(y * cw + x) * 4 + 3] > 140) pts.push([(x - cw / 2) / tw, -(y - ch / 2) / tw]);
  for (let i = pts.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [pts[i], pts[j]] = [pts[j], pts[i]]; }
  return pts.slice(0, max);
}
const FW_PAL = [[[1, 0.8, 0.45], [1, 0.93, 0.72]], [[0.56, 0.84, 0.76], [0.8, 1, 0.94]], [[0.91, 0.63, 0.66], [1, 0.85, 0.85]], [[0.66, 0.74, 0.92], [0.9, 0.95, 1]]];
function camBasis() {
  const s = Math.sin(rig.theta), c = Math.cos(rig.theta);
  return { fwd: new THREE.Vector3(-s, 0, -c), right: new THREE.Vector3(c, 0, -s) };
}
function firework(dx, dy, dist, pal) {
  const { fwd, right } = camBasis();
  const p = new THREE.Vector3(0, 0, 0).addScaledVector(fwd, dist).addScaledVector(right, dx); p.y = dy;
  flashes.add(p, { kind: 'glow', size0: 0.5, size1: 5, dur: 0.6, color: 0xffe6c0, opacity: 0.8 });
  sparks.burst(p.x, p.y, p.z, Math.floor(110 * LEVELS[Q.level].sparks), 5.2, 2.2, 0.13, pal, { drag: 1.5, grav: 1.1 });
}
function launchWord() {
  const { fwd, right } = camBasis();
  const C = new THREE.Vector3(0, 10.6, 0).addScaledVector(fwd, 4.5);
  const n = Math.min(wordPts.length, Math.floor(sparks.limit * 0.42));
  const W_ = 7.4, o = tree.top.position;
  for (let i = 0; i < n; i++) {
    const [px, py] = wordPts[i];
    const a = Math.random() * 6.283, v = 3 + Math.random() * 4;
    sparks.emit({ x: o.x, y: o.y, z: o.z, vx: Math.cos(a) * v, vy: 3 + Math.random() * 5, vz: Math.sin(a) * v, life: 6, size: 0.09 + Math.random() * 0.05,
      color: Math.random() < 0.8 ? [1, 0.82, 0.5] : [1, 0.95, 0.85], seek: 18 + Math.random() * 8,
      tx: C.x + right.x * px * W_, ty: C.y + py * W_, tz: C.z + right.z * px * W_ });
  }
}
function igniteTop(big) {
  const top = tree.top; top.visible = true; tree.topState.p = 0;
  tl.to(tree.topState, 'p', 1, big ? 1.1 : 0.4, { ease: (k) => k });
  const p = new THREE.Vector3(); top.getWorldPosition(p);
  flashes.add(p, { kind: 'glow', size0: 1, size1: 9, dur: 1.0, color: 0xffe9c4 });
  if (big) { flashes.add(p, { kind: 'ring', size0: 0.6, size1: 9, dur: 1.2, color: 0xffe0a8 });
    sparks.burst(p.x, p.y, p.z, 90, 4.5, 1.8, 0.1, FW_PAL[0], { drag: 1.3, grav: 0.8 }); }
}
function startFinale() {
  setState('finale'); camZoom.zoom = 1; camZoom.offY = 0;
  const u = tree.u;
  if (reduce) {
    tl.to(u.uGlowFront, 'value', 1.3, 1.4);
    tl.after(0.6, () => igniteTop(false));
    tl.after(2.0, () => { setState('done'); tl.to(rig, 'offY', DONE_OFF, 0.01); tl.to(rig, 'zoom', DONE_ZOOM, 0.01); });
    return;
  }
  document.body.classList.add('dim');
  tl.to(env, 'snowSpeed', 0.2, 0.8);
  tl.after(0.9, () => { u.uWave.value = 1; tl.to(u.uGlowFront, 'value', 1.3, 2.5); });
  tl.after(1.5, () => document.body.classList.remove('dim'));
  tl.after(3.2, () => { tl.to(u.uWave, 'value', 0, 0.6); });
  tl.after(2.7, () => igniteTop(true));
  tl.after(3.0, () => { tl.to(rig, 'zoom', 1.28, 3.4); tl.to(rig, 'elev', 0.2, 3.0); tl.to(rig, 'auto', 0.3, 2.2); tl.to(env, 'snowSpeed', 0.9, 2.0); });
  tl.after(3.9, () => firework(-3.2, 10.5, 3.5, FW_PAL[1]));
  tl.after(4.6, () => firework(3.4, 12.0, 3.5, FW_PAL[2]));
  tl.after(5.1, () => { tl.to(rig, 'auto', 0.07, 1.0); });
  tl.after(5.3, () => launchWord());
  tl.after(5.8, () => firework(-0.3, 13.4, 4.0, FW_PAL[3]));
  tl.after(8.0, () => { sparks.releaseSeek(2.8); });
  tl.after(8.3, () => { setState('done'); tl.to(rig, 'offY', DONE_OFF, 1.8); tl.to(rig, 'zoom', DONE_ZOOM, 2.0); tl.to(rig, 'auto', 0.035, 1.5); });
}

/* ================= buttons ================= */
$('startBtn').addEventListener('click', () => {
  if (state !== 'intro') return;
  setState('play'); document.body.classList.add('hud'); setCounter(0, false); idle = 0;
  stars.show(tl);
});
$('viewBtn').addEventListener('click', () => { setState('view'); tl.to(rig, 'offY', 0, 1.4); tl.to(rig, 'zoom', 1.02, 1.4); });
$('reopen').addEventListener('click', () => { setState('done'); tl.to(rig, 'offY', DONE_OFF, 1.2); tl.to(rig, 'zoom', DONE_ZOOM, 1.2); });
$('againBtn').addEventListener('click', () => {
  if (state !== 'done') return;
  const u = tree.u;
  setState('play'); collected = 0; idle = 0; setCounter(0, false);
  const from = u.uLight.value; tl.tween(1.5, (e) => (u.uLight.value = lerp(from, 0, e)));
  tl.to(u.uGlowFront, 'value', -0.2, 1.4); u.uWave.value = 0;
  tl.to(tree.topState, 'p', 0, 0.6, { ease: (k) => k, onDone: () => tree.resetTop() });
  tl.to(rig, 'offY', 0, 1.4); tl.to(rig, 'zoom', 1, 1.6); tl.to(rig, 'elev', 0.15, 1.6); tl.to(rig, 'auto', 0.02, 1.2); env.snowSpeed = 1;
  stars.reset(); sparks.clear(); stars.show(tl);
});

/* ================= pointer: orbit with inertia, tap stars ================= */
const ptr = { down: false, id: null, sx: 0, sy: 0, lx: 0, ly: 0, lt: 0, st: 0, moved: false, vx: 0, vy: 0 };
const canDrag = () => ['play', 'card', 'fly', 'done', 'view'].includes(state) && rig.intro >= 0.98;
canvas.addEventListener('pointerdown', (e) => {
  if (!e.isPrimary) return;
  ptr.down = true; ptr.id = e.pointerId; ptr.sx = ptr.lx = e.clientX; ptr.sy = ptr.ly = e.clientY; ptr.lt = ptr.st = performance.now(); ptr.moved = false; ptr.vx = ptr.vy = 0;
  try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
  idle = 0; stars.list.forEach((s) => (s.hint = 0));
});
canvas.addEventListener('pointermove', (e) => {
  if (!ptr.down || e.pointerId !== ptr.id) return;
  const now = performance.now(), dx = e.clientX - ptr.lx, dy = e.clientY - ptr.ly, dtm = Math.max(1, now - ptr.lt);
  if (!ptr.moved && Math.hypot(e.clientX - ptr.sx, e.clientY - ptr.sy) > 9) { ptr.moved = true; if (canDrag()) { rig.dragging = true; rig.vTheta = rig.vElev = 0; } }
  if (ptr.moved && canDrag()) {
    rig.theta -= dx * 0.0062; rig.elev += dy * 0.0036;
    ptr.vx = lerp(ptr.vx, (-dx * 0.0062) / dtm * 1000, 0.4); ptr.vy = lerp(ptr.vy, (dy * 0.0036) / dtm * 1000, 0.4);
  }
  ptr.lx = e.clientX; ptr.ly = e.clientY; ptr.lt = now; idle = 0;
});
function pointerEnd(e) {
  if (!ptr.down || e.pointerId !== ptr.id) return;
  ptr.down = false; rig.dragging = false;
  const now = performance.now();
  if (!ptr.moved && now - ptr.st < 650 && state === 'play') { const s = pickStar(e.clientX, e.clientY); if (s) onStarTap(s); }
  else if (ptr.moved && canDrag() && now - ptr.lt < 90) { rig.vTheta = clamp(ptr.vx, -3, 3); rig.vElev = clamp(ptr.vy, -1.5, 1.5); }
}
canvas.addEventListener('pointerup', pointerEnd); canvas.addEventListener('pointercancel', pointerEnd);
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

/* ================= main loop ================= */
let last = performance.now(), fpsT = 0, fpsN = 0, qCool = 4;
const _p = new THREE.Vector3();
function frame() {
  requestAnimationFrame(frame);
  const now = performance.now(); const dt = Math.min((now - last) / 1000, 0.05); last = now; time += dt;
  tl.update(dt);
  if (introRun) rig.intro = clamp(rig.intro + dt / (reduce ? 0.8 : 3.8));
  // gameplay camera easing (zoom on star, shift for the card)
  if (state === 'card' || state === 'fly' || state === 'play') { rig.zoom = damp(rig.zoom, camZoom.zoom, 3.2, dt); rig.offY = damp(rig.offY, camZoom.offY, 3.2, dt); }
  // inertia + idle drift
  if (!rig.dragging) {
    rig.theta += (rig.vTheta + (reduce && state !== 'view' ? 0 : rig.auto)) * dt; rig.elev += rig.vElev * dt;
    const k = Math.exp(-3.2 * dt); rig.vTheta *= k; rig.vElev *= k;
  }
  applyCamera();
  // idle hint after 6 s without a tap
  if (state === 'play') { idle += dt; if (idle > 6) { const s = stars.list.find((o) => o.state === 'orbit' && !o.hint); if (s && !stars.list.some((o) => o.hint)) s.hint = 1; } }
  // flight along a bezier arc
  if (flight) {
    flight.t += dt; const k = clamp(flight.t / flight.dur), e = ease.inOut(k), a = 1 - e;
    const { s, p0, p1, p2 } = flight;
    s.pos.set(a * a * p0.x + 2 * a * e * p1.x + e * e * p2.x, a * a * p0.y + 2 * a * e * p1.y + e * e * p2.y, a * a * p0.z + 2 * a * e * p1.z + e * e * p2.z);
    s.fly = { scale: lerp(1, 0.3, e) };
    if (!reduce) for (let i = 0, n = Math.ceil(dt * 150); i < n; i++) sparks.emit({ x: s.pos.x + (Math.random() - 0.5) * 0.15, y: s.pos.y + (Math.random() - 0.5) * 0.15, z: s.pos.z + (Math.random() - 0.5) * 0.15,
      vx: (Math.random() - 0.5) * 0.8, vy: (Math.random() - 0.5) * 0.8 - 0.2, vz: (Math.random() - 0.5) * 0.8, life: 0.7 + Math.random() * 0.5, size: 0.07 + Math.random() * 0.06,
      color: Math.random() < 0.3 ? [1, 0.95, 0.8] : [1, 0.76, 0.4], drag: 1.2, grav: 0.4 });
    if (k >= 1) { flight = null; impact(s, p2.clone()); }
  }
  const lp = tree.u.uLight.value;
  tree.update(dt, time, lp, camera.quaternion); stars.update(dt, time, camera.quaternion); sparks.update(dt); flashes.update(dt);
  const pw = clamp(lp * 1.1 + (tree.u.uGlowFront.value > 0 ? 0.3 : 0), 0, 1.2);
  warmLight.intensity = pw * 14; ground.mat.uniforms.uWarm.value = 0.1 + pw * 0.9; sparkle.material.uniforms.uWarm.value = pw;
  fall += dt * env.snowSpeed * (reduce ? 0.35 : 1);
  sky.mat.uniforms.uTime.value = time;
  skyGroup.position.copy(camera.position); sky.mesh.position.copy(camera.position);
  skyGroup.children[0].children.forEach((p) => (p.material.uniforms.uTime.value = time));
  snow.material.uniforms.uTime.value = bokeh.material.uniforms.uTime.value = sparkle.material.uniforms.uTime.value = time;
  snow.material.uniforms.uFall.value = bokeh.material.uniforms.uFall.value = fall;
  snow.material.uniforms.uCam.value.copy(camera.position); ground.mat.uniforms.uCam.value.copy(camera.position);
  renderer.render(scene, camera);

  // adaptive quality: sample fps over 2 s windows, step down (never up) when below ~42 fps
  if (time > 3 && !document.hidden) {
    fpsT += dt; fpsN++; qCool -= dt;
    if (fpsT >= 2) {
      const fps = fpsN / fpsT; fpsT = 0; fpsN = 0;
      if (fps < 42 && Q.level < LEVELS.length - 1 && qCool <= 0) { Q.level++; qCool = 3; applyQuality(); }
    }
  }
}

/* ================= boot ================= */
resize(); applyQuality();
if (document.fonts && document.fonts.load) document.fonts.load('italic 600 150px "Cormorant Garamond"', W.finale.word).catch(() => {});
wordPts = null;
requestAnimationFrame(() => {
  wordPts = buildWord(W.finale.word, 1100); // rebuilt below once fonts are ready
  setState('intro'); introRun = true;
});
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { wordPts = buildWord(W.finale.word, 1100); });
frame();
window.__dbg = { sparksN: () => sparks.life.reduce((a, b) => a + (b > 0 ? 1 : 0), 0), get time() { return time; }, tree, rig, camera, stars, state: () => state, starScreen, tl, sparks, flashes, Q, get collected() { return collected; }, startFinale };
