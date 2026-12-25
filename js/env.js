import * as THREE from '../vendor/three.module.min.js';
import { mulberry32, glowTexture, smooth } from './util.js';

export const PAL = {
  skyTop: 0x070b18, night: 0x10182d, navy: 0x202f50, cool: 0xa8bbd8, snow: 0xe8e6dc, gold: 0xe7bd80, mint: 0x8fd6c2, rose: 0xe8a0a8,
};

/** Terrain height: flat clearing around the tree, rolling hills further out */
export function groundH(x, z) {
  const r = Math.hypot(x, z);
  const k = smooth(7.5, 26, r);
  const n = 0.55 * Math.sin(x * 0.085 + 1.3) * Math.cos(z * 0.1 - 0.4) + 0.35 * Math.sin(x * 0.19 + z * 0.16 + 2.0)
    + 0.22 * Math.sin(z * 0.27 - x * 0.12) + 0.8;
  const ripple = 0.05 * Math.sin(x * 0.9 + 0.5) * Math.sin(z * 0.75) * (1 - k * 0.6);
  return k * (1.2 + 3.1 * n) + ripple;
}

/* ---------------- sky: gradient + aurora ---------------- */
export function createSky() {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uTop: { value: new THREE.Color(PAL.skyTop) }, uHor: { value: new THREE.Color(PAL.navy) }, uAur: { value: 1 } },
    side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
    vertexShader: `varying vec3 vDir; void main(){ vDir=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `
      uniform float uTime,uAur; uniform vec3 uTop,uHor; varying vec3 vDir;
      float h21(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
      float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
      float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<4;i++){ s+=a*vn(p); p*=2.03; a*=.5; } return s; }
      void main(){
        vec3 d=normalize(vDir);
        float k=smoothstep(-0.02,0.55,d.y);
        vec3 col=mix(uHor,uTop,pow(k,0.85));
        col=mix(col,uHor*0.8,smoothstep(0.0,-0.25,d.y));
        // aurora curtains toward -z
        float az=atan(d.x,-d.z);
        float mask=exp(-pow(az/1.15,2.0));
        float w=fbm(vec2(az*2.4+uTime*0.025,uTime*0.04));
        float y0=0.17+0.13*w;
        float band=exp(-pow((d.y-y0)/0.13,2.0))*smoothstep(0.03,0.12,d.y);
        float rays=0.55+0.45*sin(az*34.0+w*9.0+uTime*0.15);
        float shimmer=0.7+0.3*sin(uTime*0.2+az*5.0);
        float a=mask*band*rays*shimmer*0.2*uAur;
        vec3 ac=mix(vec3(0.56,0.84,0.76),vec3(0.40,0.52,0.92),smoothstep(0.15,0.45,d.y));
        col+=ac*a;
        gl_FragColor=vec4(col,1.);
      }`,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(500, 32, 20), mat);
  m.renderOrder = -100; m.frustumCulled = false;
  return { mesh: m, mat };
}

/* ---------------- three layers of twinkling stars ---------------- */
function starLayer(n, px, speed, seed, big) {
  const rng = mulberry32(seed);
  const pos = new Float32Array(n * 3), ph = new Float32Array(n), sz = new Float32Array(n), tint = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const y = -0.04 + rng() * 1.04, a = rng() * Math.PI * 2, s = Math.sqrt(Math.max(0, 1 - y * y));
    pos.set([Math.cos(a) * s * 420, y * 420, Math.sin(a) * s * 420], i * 3);
    ph[i] = rng() * 100; sz[i] = px * (0.7 + rng() * 0.6);
    const w = rng(); // cool white … pale gold
    tint.set(w < 0.75 ? [0.78, 0.86, 1.0] : [1.0, 0.9, 0.72], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aPhase', new THREE.BufferAttribute(ph, 1));
  g.setAttribute('aSize', new THREE.BufferAttribute(sz, 1)); g.setAttribute('aTint', new THREE.BufferAttribute(tint, 3));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uPR: { value: 1 }, uSpeed: { value: speed }, uBig: { value: big ? 1 : 0 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    vertexShader: `uniform float uTime,uPR,uSpeed; attribute float aPhase,aSize; attribute vec3 aTint; varying float vA; varying vec3 vT;
      void main(){ float tw=0.55+0.45*sin(uTime*uSpeed+aPhase); vec4 mv=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*mv;
        gl_PointSize=aSize*uPR*(0.85+0.3*tw); vA=tw*smoothstep(-0.02,0.12,normalize(position).y); vT=aTint; }`,
    fragmentShader: `uniform float uBig; varying float vA; varying vec3 vT; void main(){ float d=length(gl_PointCoord-.5)*2.; if(d>1.) discard;
      float s=exp(-d*d*(uBig>.5?5.:3.5)); float core=exp(-d*d*30.); gl_FragColor=vec4(vT*(0.75+core*0.5), vA*(s*0.9)); }`,
  });
  const p = new THREE.Points(g, mat); p.frustumCulled = false; p.renderOrder = -90;
  return p;
}
export function createStarfield() {
  const grp = new THREE.Group();
  grp.add(starLayer(1100, 2.0, 1.6, 11, false));
  grp.add(starLayer(320, 3.4, 1.1, 23, false));
  grp.add(starLayer(46, 8.5, 0.8, 37, true));
  return grp;
}

/* ---------------- moon ---------------- */
export function createMoon() {
  const S = 512, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d');
  let gr = g.createRadialGradient(S / 2, S / 2, S * 0.1, S / 2, S / 2, S / 2);
  gr.addColorStop(0, 'rgba(190,208,236,.55)'); gr.addColorStop(0.25, 'rgba(150,176,220,.22)'); gr.addColorStop(0.6, 'rgba(120,150,205,.07)'); gr.addColorStop(1, 'rgba(120,150,205,0)');
  g.fillStyle = gr; g.fillRect(0, 0, S, S);
  const R = S * 0.085; g.save(); g.beginPath(); g.arc(S / 2, S / 2, R, 0, Math.PI * 2); g.clip();
  gr = g.createRadialGradient(S / 2 - R * 0.3, S / 2 - R * 0.3, R * 0.1, S / 2, S / 2, R);
  gr.addColorStop(0, '#f6f2e4'); gr.addColorStop(1, '#cfd3cf'); g.fillStyle = gr; g.fillRect(0, 0, S, S);
  g.fillStyle = 'rgba(150,160,175,.28)';
  [[-.3, -.1, .3], [.25, .2, .24], [.05, -.4, .16], [-.1, .35, .2], [.4, -.2, .12]].forEach(([x, y, r]) => { g.beginPath(); g.arc(S / 2 + x * R, S / 2 + y * R, r * R, 0, 7); g.fill(); });
  g.restore();
  const tex = new THREE.CanvasTexture(c);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false }));
  sp.scale.setScalar(120); sp.renderOrder = -80;
  const dir = new THREE.Vector3(-0.17, 0.17, -0.97).normalize();
  sp.position.copy(dir).multiplyScalar(380);
  return sp;
}

/* ---------------- ground: snowy hills with blue shadows & warm pool ---------------- */
export function createGround() {
  const SIZE = 320, SEG = 160;
  const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG); geo.rotateX(-Math.PI / 2);
  const p = geo.attributes.position, n = p.count, col = new Float32Array(n * 3);
  const L = new THREE.Vector3(-0.5, 0.42, -0.72).normalize();
  const shadow = new THREE.Color(0x3a4f7c), mid = new THREE.Color(0x9bb0d0), lit = new THREE.Color(0xe8e6dc), c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const x = p.getX(i), z = p.getZ(i); p.setY(i, groundH(x, z));
  }
  geo.computeVertexNormals();
  const nr = geo.attributes.normal;
  for (let i = 0; i < n; i++) {
    const d = Math.max(0, nr.getX(i) * L.x + nr.getY(i) * L.y + nr.getZ(i) * L.z);
    const k = smooth(0.3, 0.92, d);
    c.copy(shadow).lerp(mid, Math.min(1, k * 1.6)).lerp(lit, Math.max(0, k * 1.5 - 0.5));
    col.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uHaze: { value: new THREE.Color(0x26375c) }, uWarm: { value: 0.1 }, uCam: { value: new THREE.Vector3() } },
    vertexShader: `attribute vec3 color; varying vec3 vC; varying vec3 vW;
      void main(){ vC=color; vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `uniform vec3 uHaze,uCam; uniform float uWarm; varying vec3 vC; varying vec3 vW;
      void main(){
        float r=length(vW.xz);
        vec3 c=vC*0.92;
        float pool=exp(-r*r/(2.0*3.3*3.3)); float wide=exp(-r*r/(2.0*7.5*7.5));
        c=mix(c,c*vec3(0.62,0.7,0.9),0.18);                              // cool overall
        c+=vec3(0.92,0.70,0.40)*pool*uWarm*0.62 + vec3(0.9,0.66,0.38)*wide*uWarm*0.14;
        c+=vec3(0.18,0.27,0.46)*pool*(1.0-uWarm)*0.14;
        float d=length(vW-uCam); float f=smoothstep(28.0,135.0,d);
        c=mix(c,uHaze,f*0.9);
        gl_FragColor=vec4(c,1.);
      }`,
  });
  const m = new THREE.Mesh(geo, mat); m.frustumCulled = false;
  return { mesh: m, mat };
}

/* ---------------- fir silhouettes in rings ---------------- */
function firGeometry() {
  const parts = [], cols = [];
  const defs = [[1.0, 1.5, 0.45], [0.78, 1.35, 1.35], [0.55, 1.2, 2.2]];
  defs.forEach(([r, h, y]) => {
    const g = new THREE.ConeGeometry(r, h, 7, 1, true); g.translate(0, y + h / 2, 0); parts.push(g);
  });
  const trunk = new THREE.CylinderGeometry(0.1, 0.14, 0.6, 5); trunk.translate(0, 0.3, 0); parts.push(trunk);
  let total = 0; parts.forEach((p) => (total += p.attributes.position.count));
  const pos = new Float32Array(total * 3), col = new Float32Array(total * 3), idx = []; let o = 0, io = 0;
  parts.forEach((g, pi) => {
    const a = g.attributes.position;
    for (let i = 0; i < a.count; i++) {
      pos.set([a.getX(i), a.getY(i), a.getZ(i)], (o + i) * 3);
      const y = a.getY(i); const base = defs[pi] ? defs[pi][2] : 0, h = defs[pi] ? defs[pi][1] : 0.6;
      const k = defs[pi] ? 0.72 + 0.4 * ((y - base) / h) : 0.5; // darker at the skirt, snowier near tip
      col.set([k, k, k * 1.02], (o + i) * 3);
    }
    const ix = g.index.array; for (let i = 0; i < ix.length; i++) idx.push(ix[i] + o);
    o += a.count;
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setIndex(idx); return geo;
}
export function createForest() {
  const geo = firGeometry();
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: true });
  const rings = [
    { n: 240, r0: 72, r1: 118, s0: 2.4, s1: 4.0, color: 0x44588a },  // far, light, hazy
    { n: 130, r0: 48, r1: 68, s0: 1.9, s1: 3.2, color: 0x2f4270 },
    { n: 64, r0: 32, r1: 44, s0: 1.5, s1: 2.6, color: 0x1a2646 },  // near, dark
  ];
  const total = rings.reduce((a, r) => a + r.n, 0);
  const mesh = new THREE.InstancedMesh(geo, mat, total);
  const rng = mulberry32(5), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), pv = new THREE.Vector3(), c = new THREE.Color();
  let i = 0;
  rings.forEach((rg) => {
    for (let k = 0; k < rg.n; k++) {
      const a = (k / rg.n) * Math.PI * 2 + (rng() - 0.5) * 0.12; const r = rg.r0 + rng() * (rg.r1 - rg.r0);
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (z > 8 && rng() < 0.15) { /* thin out a few in front for air */ }
      const sc = rg.s0 + rng() * (rg.s1 - rg.s0);
      pv.set(x, groundH(x, z) - 0.15, z); e.set(0, rng() * 6.28, 0); q.setFromEuler(e); s.set(sc * (0.8 + rng() * 0.3), sc, sc * (0.8 + rng() * 0.3));
      m.compose(pv, q, s); mesh.setMatrixAt(i, m);
      c.setHex(rg.color).multiplyScalar(0.88 + rng() * 0.24); mesh.setColorAt(i, c); i++;
    }
  });
  mesh.frustumCulled = false;
  return mesh;
}

/* ---------------- falling snow ---------------- */
export function createSnow(count) {
  const rng = mulberry32(77), pos = new Float32Array(count * 3), seed = new Float32Array(count * 3), sz = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    pos.set([(rng() - 0.5) * 44, rng() * 22, (rng() - 0.5) * 44], i * 3);
    seed.set([rng(), rng(), rng()], i * 3); sz[i] = 0.035 + Math.pow(rng(), 2.5) * 0.09;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3)); g.setAttribute('aSize', new THREE.BufferAttribute(sz, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uFall: { value: 0 }, uScale: { value: 600 }, uCam: { value: new THREE.Vector3() }, uColor: { value: new THREE.Color(PAL.snow) } },
    transparent: true, depthWrite: false, fog: false,
    vertexShader: `uniform float uTime,uFall,uScale; uniform vec3 uCam; attribute vec3 aSeed; attribute float aSize; varying float vA;
      void main(){
        vec3 p=position;
        p.y-=uFall*(0.45+aSeed.z*0.7);
        p.x+=sin(uTime*0.5+aSeed.x*30.)*0.6; p.z+=cos(uTime*0.43+aSeed.y*30.)*0.6;
        vec3 rel=p-uCam; rel=mod(rel+vec3(22.,11.,22.),vec3(44.,22.,44.))-vec3(22.,11.,22.);
        p=uCam+rel; p.y+=7.0;
        vec4 mv=viewMatrix*vec4(p,1.); gl_Position=projectionMatrix*mv;
        gl_PointSize=aSize*uScale/max(0.1,-mv.z);
        float dist=-mv.z; vA=smoothstep(40.,8.,dist)*(0.5+0.5*aSeed.x)*smoothstep(0.0,1.5,p.y+0.3); }`,
    fragmentShader: `uniform vec3 uColor; varying float vA; void main(){ float d=length(gl_PointCoord-.5)*2.; if(d>1.) discard; gl_FragColor=vec4(uColor, vA*exp(-d*d*2.4)*0.9); }`,
  });
  const p = new THREE.Points(g, mat); p.frustumCulled = false; p.renderOrder = 10; return p;
}
/** big soft out-of-focus flakes attached to the camera */
export function createBokeh(count = 34) {
  const rng = mulberry32(99), pos = new Float32Array(count * 3), seed = new Float32Array(count * 3), sz = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const z = -(2.2 + rng() * 6.5); pos.set([(rng() - 0.5) * 11, (rng() - 0.5) * 16, z], i * 3); seed.set([rng(), rng(), rng()], i * 3); sz[i] = 0.22 + rng() * 0.45;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3)); g.setAttribute('aSize', new THREE.BufferAttribute(sz, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uFall: { value: 0 }, uScale: { value: 600 } },
    transparent: true, depthWrite: false, depthTest: false,
    vertexShader: `uniform float uTime,uFall,uScale; attribute vec3 aSeed; attribute float aSize; varying float vA;
      void main(){ vec3 p=position; p.y=mod(p.y-uFall*(0.35+aSeed.z*0.5)+8.,16.)-8.; p.x+=sin(uTime*0.4+aSeed.x*20.)*0.5;
        vec4 mv=modelViewMatrix*vec4(p,1.); gl_Position=projectionMatrix*mv; gl_PointSize=aSize*uScale/max(0.1,-mv.z); vA=0.05+0.08*aSeed.y; }`,
    fragmentShader: `varying float vA; void main(){ float d=length(gl_PointCoord-.5)*2.; if(d>1.) discard; float s=smoothstep(1.,0.55,d); gl_FragColor=vec4(0.86,0.9,0.96, vA*s); }`,
  });
  const p = new THREE.Points(g, mat); p.frustumCulled = false; p.renderOrder = 30; return p;
}
/** glittering snow crystals on the ground */
export function createSparkle(count) {
  const rng = mulberry32(31), pos = new Float32Array(count * 3), ph = new Float32Array(count), sp = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const a = rng() * 6.283, r = 2.5 + Math.pow(rng(), 0.7) * 48, x = Math.cos(a) * r, z = Math.sin(a) * r;
    pos.set([x, groundH(x, z) + 0.04, z], i * 3); ph[i] = rng() * 100; sp[i] = 0.6 + rng() * 1.8;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aPhase', new THREE.BufferAttribute(ph, 1)); g.setAttribute('aSp', new THREE.BufferAttribute(sp, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uScale: { value: 600 }, uWarm: { value: 0.1 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `uniform float uTime,uScale,uWarm; attribute float aPhase,aSp; varying float vA; varying vec3 vC;
      void main(){ vec4 mv=viewMatrix*modelMatrix*vec4(position,1.); gl_Position=projectionMatrix*mv;
        float tw=pow(max(0.,sin(uTime*aSp+aPhase)),14.); gl_PointSize=(0.03+0.07*tw)*uScale/max(0.1,-mv.z); vA=tw*smoothstep(80.,10.,-mv.z);
        float near=exp(-dot(position.xz,position.xz)/30.); vC=mix(vec3(0.75,0.85,1.),vec3(1.,0.85,0.6),near*uWarm); }`,
    fragmentShader: `varying float vA; varying vec3 vC; void main(){ vec2 c=gl_PointCoord-.5; float d=length(c)*2.; if(d>1.) discard;
      float cross=exp(-abs(c.x)*22.)+exp(-abs(c.y)*22.); gl_FragColor=vec4(vC, vA*(exp(-d*d*6.)+cross*0.35*(1.-d))); }`,
  });
  const p = new THREE.Points(g, mat); p.frustumCulled = false; p.renderOrder = 5; return p;
}
