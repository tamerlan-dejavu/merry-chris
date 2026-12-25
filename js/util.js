import * as THREE from '../vendor/three.module.min.js';

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (cur, target, lambda, dt) => lerp(cur, target, 1 - Math.exp(-lambda * dt));
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

export const ease = {
  inOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  inOutSine: (t) => -(Math.cos(Math.PI * t) - 1) / 2,
  out: (t) => 1 - Math.pow(1 - t, 3),
  outBack: (t) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); },
};

export function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const gauss = (rng) => (rng() + rng() + rng() + rng() - 2) * 0.8660254; // ~N(0,~0.58)

/** Soft round glow texture. stops: [[pos, 'rgba()']...] */
export function glowTexture(size = 128, stops) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  (stops || [[0, 'rgba(255,255,255,1)'], [0.25, 'rgba(255,255,255,.55)'], [0.6, 'rgba(255,255,255,.12)'], [1, 'rgba(255,255,255,0)']])
    .forEach(([p, col]) => gr.addColorStop(p, col));
  g.fillStyle = gr; g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c); return t;
}
export function ringTexture(size = 128) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(size / 2, size / 2, size * 0.30, size / 2, size / 2, size / 2);
  gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.62, 'rgba(255,255,255,.9)');
  gr.addColorStop(0.75, 'rgba(255,255,255,.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(c);
}
/** Light rays texture (for the top star) */
export function raysTexture(size = 256, n = 8) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'); g.translate(size / 2, size / 2);
  for (let i = 0; i < n; i++) {
    g.save(); g.rotate((i / n) * Math.PI * 2);
    const len = size * (i % 2 ? 0.34 : 0.48);
    const gr = g.createLinearGradient(0, 0, len, 0);
    gr.addColorStop(0, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.beginPath(); g.moveTo(0, -size * 0.012); g.lineTo(len, 0); g.lineTo(0, size * 0.012); g.fill();
    g.restore();
  }
  return new THREE.CanvasTexture(c);
}

/** Tweens + delayed calls driven by the frame clock (delta-time based, pause-safe). */
export class Timeline {
  constructor() { this.items = []; }
  tween(dur, onUpdate, { ease: e = ease.inOut, delay = 0, onDone } = {}) {
    this.items.push({ t: -delay, dur, onUpdate, e, onDone, kind: 'tween' });
  }
  after(delay, fn) { this.items.push({ t: -delay, dur: 0, fn, kind: 'call' }); }
  /** tween a numeric property */
  to(obj, key, target, dur, opts = {}) {
    let from; const o = opts;
    this.items.push({
      t: -(o.delay || 0), dur, kind: 'prop', obj, key, target, e: o.ease || ease.inOut, onDone: o.onDone, from: undefined,
    });
  }
  update(dt) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.t += dt;
      if (it.t < 0) continue;
      if (it.kind === 'call') { this.items.splice(i, 1); it.fn(); continue; }
      if (it.kind === 'prop' && it.from === undefined) it.from = it.obj[it.key];
      const k = it.dur > 0 ? clamp(it.t / it.dur) : 1;
      const v = it.e(k);
      if (it.kind === 'prop') it.obj[it.key] = lerp(it.from, it.target, v); else it.onUpdate(v, k);
      if (k >= 1) { this.items.splice(i, 1); it.onDone && it.onDone(); }
    }
  }
  clear() { this.items.length = 0; }
}
