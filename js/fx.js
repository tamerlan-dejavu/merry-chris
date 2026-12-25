import * as THREE from '../vendor/three.module.min.js';
import { glowTexture, ringTexture, clamp } from './util.js';

const SPARK_VS = `
uniform float uScale; attribute float aSize; attribute float aAlpha; attribute vec3 aColor;
varying float vA; varying vec3 vC;
void main(){
  vec4 mv = modelViewMatrix*vec4(position,1.0);
  gl_Position = projectionMatrix*mv;
  gl_PointSize = aSize*uScale/max(0.1,-mv.z);
  vA = aAlpha; vC = aColor;
}`;
const SPARK_FS = `
varying float vA; varying vec3 vC;
void main(){
  float d = length(gl_PointCoord-0.5)*2.0; if(d>1.0) discard;
  float s = exp(-d*d*3.2) ;
  float core = exp(-d*d*18.0);
  gl_FragColor = vec4(vC + core*0.6, vA*(s*0.8+core*0.5));
}`;

/** CPU-simulated additive spark pool (trails, impacts, fireworks, the word) */
export class Sparks {
  constructor(max = 1600) {
    this.max = max; this.cursor = 0;
    const n = max;
    this.pos = new Float32Array(n * 3); this.vel = new Float32Array(n * 3); this.tgt = new Float32Array(n * 3);
    this.col = new Float32Array(n * 3); this.size = new Float32Array(n); this.alpha = new Float32Array(n);
    this.life = new Float32Array(n); this.maxLife = new Float32Array(n); this.size0 = new Float32Array(n);
    this.drag = new Float32Array(n); this.grav = new Float32Array(n); this.seek = new Float32Array(n);
    this.limit = max; // quality cap
    const g = new THREE.BufferGeometry();
    const dyn = (arr, k) => { const a = new THREE.BufferAttribute(arr, k); a.setUsage(THREE.DynamicDrawUsage); return a; };
    this.aPos = dyn(this.pos, 3); this.aCol = dyn(this.col, 3); this.aSize = dyn(this.size, 1); this.aAlpha = dyn(this.alpha, 1);
    g.setAttribute('position', this.aPos); g.setAttribute('aColor', this.aCol);
    g.setAttribute('aSize', this.aSize); g.setAttribute('aAlpha', this.aAlpha);
    this.material = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 600 } }, vertexShader: SPARK_VS, fragmentShader: SPARK_FS,
      transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(g, this.material);
    this.points.frustumCulled = false; this.points.renderOrder = 20;
  }
  emit(o) {
    const i = this.cursor; this.cursor = (this.cursor + 1) % this.limit;
    const k = i * 3;
    this.pos[k] = o.x; this.pos[k + 1] = o.y; this.pos[k + 2] = o.z;
    this.vel[k] = o.vx || 0; this.vel[k + 1] = o.vy || 0; this.vel[k + 2] = o.vz || 0;
    const c = o.color || [1, 0.8, 0.5];
    this.col[k] = c[0]; this.col[k + 1] = c[1]; this.col[k + 2] = c[2];
    this.life[i] = this.maxLife[i] = o.life || 1;
    this.size0[i] = o.size || 0.1;
    this.drag[i] = o.drag ?? 0.8; this.grav[i] = o.grav || 0;
    this.seek[i] = o.seek || 0;
    if (o.seek) { this.tgt[k] = o.tx; this.tgt[k + 1] = o.ty; this.tgt[k + 2] = o.tz; }
    return i;
  }
  /** radial burst */
  burst(x, y, z, n, speed, life, size, palette, { drag = 1.2, grav = 0.8 } = {}) {
    for (let i = 0; i < n; i++) {
      const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, s = Math.sqrt(1 - u * u);
      const v = speed * (0.35 + Math.random() * 0.65);
      this.emit({ x, y, z, vx: s * Math.cos(a) * v, vy: u * v, vz: s * Math.sin(a) * v,
        life: life * (0.6 + Math.random() * 0.4), size: size * (0.6 + Math.random() * 0.7),
        color: palette[(Math.random() * palette.length) | 0], drag, grav });
    }
  }
  releaseSeek(life = 2.6) {
    for (let i = 0; i < this.max; i++) if (this.seek[i] > 0 && this.life[i] > 0) {
      this.seek[i] = 0; this.drag[i] = 0.7; this.grav[i] = -0.35; // sink slowly like snow
      const k = i * 3;
      this.vel[k] += (Math.random() - 0.5) * 0.9; this.vel[k + 1] += Math.random() * 0.5; this.vel[k + 2] += (Math.random() - 0.5) * 0.9;
      const l = life * (0.6 + Math.random() * 0.6); this.life[i] = l; this.maxLife[i] = l;
    }
  }
  update(dt) {
    const { pos, vel, tgt } = this;
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) { this.alpha[i] = 0; this.size[i] = 0; continue; }
      const k = i * 3, lf = this.life[i] / this.maxLife[i];
      if (this.seek[i] > 0) {
        const s = this.seek[i];
        vel[k] += (tgt[k] - pos[k]) * s * dt; vel[k + 1] += (tgt[k + 1] - pos[k + 1]) * s * dt; vel[k + 2] += (tgt[k + 2] - pos[k + 2]) * s * dt;
        const d = Math.exp(-6.5 * dt); vel[k] *= d; vel[k + 1] *= d; vel[k + 2] *= d;
      } else {
        const d = Math.exp(-this.drag[i] * dt); vel[k] *= d; vel[k + 1] = vel[k + 1] * d - this.grav[i] * dt; vel[k + 2] *= d;
      }
      pos[k] += vel[k] * dt; pos[k + 1] += vel[k + 1] * dt; pos[k + 2] += vel[k + 2] * dt;
      const fade = this.seek[i] > 0 ? Math.min(1, (1 - lf) * 6 + 0.25) : Math.min(1, lf * 3.2) * Math.min(1, (1 - lf) * 14 + 0.1);
      const tw = 0.8 + 0.2 * Math.sin((i * 12.9898 + lf * 40) );
      this.alpha[i] = fade * tw;
      this.size[i] = this.size0[i] * (this.seek[i] > 0 ? 1 : 0.45 + 0.55 * lf);
    }
    this.aPos.needsUpdate = this.aCol.needsUpdate = this.aSize.needsUpdate = this.aAlpha.needsUpdate = true;
  }
  clear() { this.life.fill(0); this.alpha.fill(0); this.size.fill(0); }
}

/** Short fading ribbon of points following a moving object */
export class Trail {
  constructor(n = 16, color = [1, 0.78, 0.45], size = 0.16) {
    this.n = n;
    this.pos = new Float32Array(n * 3);
    const k = new Float32Array(n); for (let i = 0; i < n; i++) k[i] = i / (n - 1);
    const g = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(this.pos, 3); this.aPos.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.aPos); g.setAttribute('aK', new THREE.BufferAttribute(k, 1));
    this.material = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 600 }, uOp: { value: 0 }, uSize: { value: size }, uColor: { value: new THREE.Color(...color) } },
      vertexShader: `uniform float uScale,uOp,uSize; attribute float aK; varying float vA;
        void main(){ vec4 mv=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*mv;
        float f=1.0-aK; gl_PointSize=uSize*uScale/max(.1,-mv.z)*(0.25+0.75*f); vA=pow(f,1.6)*uOp; }`,
      fragmentShader: `uniform vec3 uColor; varying float vA; void main(){ float d=length(gl_PointCoord-.5)*2.; if(d>1.) discard;
        gl_FragColor=vec4(uColor, vA*exp(-d*d*3.)); }`,
      transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(g, this.material); this.points.frustumCulled = false; this.points.renderOrder = 18;
  }
  reset(p) { for (let i = 0; i < this.n; i++) { this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z; } this.aPos.needsUpdate = true; }
  push(p) {
    this.pos.copyWithin(3, 0, (this.n - 1) * 3);
    this.pos[0] = p.x; this.pos[1] = p.y; this.pos[2] = p.z; this.aPos.needsUpdate = true;
  }
}

/** One-shot expanding glow / ring sprites */
export class Flashes {
  constructor(scene) {
    this.scene = scene; this.list = [];
    this.glowTex = glowTexture(128); this.ringTex = ringTexture(128);
  }
  add(pos, { kind = 'glow', size0 = 0.5, size1 = 4, dur = 0.6, color = 0xffe2b0, opacity = 1 } = {}) {
    const m = new THREE.SpriteMaterial({ map: kind === 'ring' ? this.ringTex : this.glowTex, color, transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, opacity: 0 });
    const s = new THREE.Sprite(m); s.position.copy(pos); s.renderOrder = 22; s.scale.setScalar(size0);
    this.scene.add(s); this.list.push({ s, t: 0, dur, size0, size1, opacity, kind });
  }
  update(dt) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const f = this.list[i]; f.t += dt; const k = clamp(f.t / f.dur);
      const e = 1 - Math.pow(1 - k, 3);
      f.s.scale.setScalar(f.size0 + (f.size1 - f.size0) * e);
      f.s.material.opacity = f.opacity * (k < 0.12 ? k / 0.12 : Math.pow(1 - (k - 0.12) / 0.88, 1.6));
      if (k >= 1) { this.scene.remove(f.s); f.s.material.dispose(); this.list.splice(i, 1); }
    }
  }
}
