import * as THREE from '../vendor/three.module.min.js';
import { glowTexture, ease, clamp, lerp } from './util.js';
import { Trail } from './fx.js';

const ORBITS = [
  { rho: 3.15, yc: 2.5, amp: 0.7, w: 0.30, ph: 0.0 },
  { rho: 3.3, yc: 5.0, amp: 0.9, w: -0.24, ph: 1.9 },
  { rho: 2.95, yc: 6.4, amp: 0.6, w: 0.34, ph: 3.6 },
  { rho: 3.45, yc: 3.7, amp: 0.8, w: -0.20, ph: 5.0 },
  { rho: 3.2, yc: 5.6, amp: 1.1, w: 0.26, ph: 2.6 },
];

export function starGeometry(outer = 0.42, inner = 0.18, depth = 0.14) {
  const sh = new THREE.Shape();
  for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 + Math.PI / 2, r = i % 2 ? inner : outer; (i ? sh.lineTo : sh.moveTo).call(sh, Math.cos(a) * r, Math.sin(a) * r); }
  const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.035, bevelSegments: 1 });
  g.center(); return g;
}

export class WishStars {
  constructor(scene, reduce) {
    this.reduce = reduce; this.list = [];
    const geo = starGeometry();
    this.glowTex = glowTexture(128);
    this.mat = new THREE.MeshPhongMaterial({ color: 0xe7bd80, emissive: 0x9a6a22, emissiveIntensity: 0.75, shininess: 90, specular: 0xfff1cc, flatShading: true });
    ORBITS.forEach((o, i) => {
      const g = new THREE.Group();
      const mesh = new THREE.Mesh(geo, this.mat); g.add(mesh);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xffcf8a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, opacity: 0.85 }));
      glow.scale.setScalar(2.4); glow.renderOrder = 15; g.add(glow);
      const trail = new Trail(18, [1.0, 0.78, 0.45], 0.2);
      scene.add(g); scene.add(trail.points);
      const s = { i, o, group: g, mesh, glow, trail, phi: o.ph, state: 'hidden', appear: 0, frozen: 0, hint: 0, pulse: 0, collected: false,
        pos: new THREE.Vector3(), spin: Math.random() * 6, fly: null };
      g.visible = false; this.list.push(s); this.place(s, 0);
    });
  }
  place(s, time) {
    const o = s.o;
    s.pos.set(Math.cos(s.phi) * o.rho, o.yc + o.amp * Math.sin(s.phi * 1.0 + o.ph) + 0.16 * Math.sin(time * 1.7 + s.i), Math.sin(s.phi) * o.rho);
  }
  reset() {
    this.list.forEach((s) => {
      s.state = 'hidden'; s.collected = false; s.appear = 0; s.frozen = 0; s.hint = 0; s.group.visible = false; s.fly = null;
      s.group.scale.setScalar(1); s.trail.material.uniforms.uOp.value = 0;
    });
  }
  /** appear with a staggered pop */
  show(timeline) {
    this.list.forEach((s, i) => { s.state = 'orbit'; s.appear = 0; timeline.after(0.15 + i * 0.16, () => { s.group.visible = true; s.trail.reset(s.pos); s.appearing = true; }); });
  }
  update(dt, time, camQuat) {
    this.list.forEach((s) => {
      if (s.state === 'hidden' || s.state === 'placed') return;
      if (s.state === 'orbit') {
        s.phi += s.o.w * dt * (this.reduce ? 0.35 : 1) * (1 - ease.inOut(s.frozen));
      }
      if (s.state === 'orbit' || s.state === 'held') this.place(s, time);
      if (s.appearing) { s.appear = clamp(s.appear + dt / 0.9); if (s.appear >= 1) s.appearing = false; }
      // spin, sway
      const spinRate = s.state === 'flying' ? 7 : 1.3;
      s.spin += dt * spinRate * (this.reduce ? 0.4 : 1);
      // always faces the camera (never edge-on); sways in 3D and slowly turns in the screen plane
      if (camQuat) s.group.quaternion.copy(camQuat);
      s.mesh.rotation.set(0.35 * Math.sin(time * 1.2 + s.i), 0.75 * Math.sin(time * 0.8 + s.i * 1.7), s.spin * 0.35);
      // hint pulse
      const hp = s.hint > 0 ? (0.5 + 0.5 * Math.sin(time * 4.2)) : 0;
      s.pulse = lerp(s.pulse, hp, 1 - Math.exp(-6 * dt));
      const base = s.fly ? s.fly.scale : 1;
      const sc = ease.outBack(s.appear) * base * (1 + 0.3 * s.pulse + (s.state === 'held' ? 0.12 * (0.5 + 0.5 * Math.sin(time * 3)) : 0));
      s.group.scale.setScalar(Math.max(0.0001, sc));
      s.group.position.copy(s.pos);
      s.glow.material.opacity = (0.7 + 0.15 * Math.sin(time * 2.5 + s.i * 1.7) + 0.3 * s.pulse) * Math.min(1, s.appear * 1.5);
      s.glow.scale.setScalar(2.4 * (1 + 0.22 * s.pulse));
      const trailOn = s.state === 'orbit' ? 0.5 * s.appear * (1 - s.frozen) : s.state === 'flying' ? 1 : 0;
      s.trail.material.uniforms.uOp.value = lerp(s.trail.material.uniforms.uOp.value, trailOn, 1 - Math.exp(-8 * dt));
      if (s.state === 'orbit' || s.state === 'flying') s.trail.push(s.pos);
    });
  }
  setScale(sc) { this.list.forEach((s) => (s.trail.material.uniforms.uScale.value = sc)); }
  setTrailLen() {}
}
