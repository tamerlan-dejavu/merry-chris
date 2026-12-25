import * as THREE from '../vendor/three.module.min.js';
import { mulberry32, gauss, glowTexture, raysTexture, clamp, ease } from './util.js';

export const TREE = { H: 7.1, R0: 2.35, Y0: 0.85 };
const Rc = (t) => TREE.R0 * (1 - t);
export const treeY = (t) => TREE.Y0 + t * TREE.H;
const TIERS = 7;

const WARM = [[0.93, 0.72, 0.42], [0.96, 0.8, 0.5], [0.9, 0.66, 0.34], [1.0, 0.88, 0.62], [0.88, 0.6, 0.3]];
const MINT = [0.56, 0.84, 0.76], ROSE = [0.91, 0.63, 0.66];

const SHARED_GLSL = `
uniform float uTime,uScale,uLight,uWave,uGlowFront,uImpactR,uImpactK;
uniform vec3 uImpact;
`;

function makeShared() {
  return {
    uTime: { value: 0 }, uScale: { value: 600 }, uLight: { value: 0 }, uWave: { value: 0 }, uGlowFront: { value: -0.2 },
    uImpact: { value: new THREE.Vector3() }, uImpactR: { value: 0 }, uImpactK: { value: 0 },
  };
}

/* ---------- glowing needles ---------- */
const TREE_VS = SHARED_GLSL + `
attribute float aSize,aPhase,aT,aAng,aInner; attribute vec3 aColor; varying vec3 vCol; varying float vA;
void main(){
  float lit=1.0-smoothstep(uLight-0.11,uLight,aT);
  float edge=clamp(1.0-abs(aT-(uLight-0.05))/0.08,0.0,1.0)*uWave;
  float q=aT-0.16*aAng;
  float g=(1.0-smoothstep(uGlowFront-0.10,uGlowFront,q))*lit;
  float d=distance(position,uImpact);
  float shell=exp(-pow((d-uImpactR)/0.9,2.0))*uImpactK;
  vec3 cold=vec3(0.2,0.34,0.62);
  float breath=1.0+0.18*sin(uTime*1.3+aPhase*6.2831);
  float tw=0.8+0.2*sin(uTime*(1.7+aPhase*2.5)+aPhase*40.0);
  vec3 warm=aColor*(0.8-0.22*aInner);
  vec3 col=mix(cold,warm,lit);
  col*=1.0+0.35*g;
  col+=vec3(1.0,0.8,0.5)*(edge*0.5+shell*0.7);
  float a=mix(0.2,0.42,lit)*(1.0+0.5*g)*mix(1.0,tw,lit);
  a=min(0.75,a*(1.0+1.2*shell+0.8*edge));
  float sz=aSize*mix(0.9,breath,lit)*(1.0+0.8*shell+0.35*edge);
  vec4 mv=modelViewMatrix*vec4(position,1.0);
  gl_Position=projectionMatrix*mv; gl_PointSize=sz*uScale/-mv.z; vCol=col; vA=a;
}`;
const TREE_FS = `varying vec3 vCol; varying float vA;
void main(){ float d=length(gl_PointCoord-.5)*2.; if(d>1.) discard; float s=exp(-d*d*3.4); float core=exp(-d*d*16.);
  gl_FragColor=vec4(vCol*(1.0+core*0.25), vA*(s+core*0.25)); }`;

/* ---------- garland beads ---------- */
const GAR_VS = SHARED_GLSL + `
attribute float aSize,aS,aT,aPhase; attribute vec3 aColor; uniform float uDir; varying vec3 vCol; varying float vA;
void main(){
  float lit=1.0-smoothstep(uLight-0.11,uLight,aT);
  float g=(1.0-smoothstep(uGlowFront-0.10,uGlowFront,aT))*lit;
  float run=pow(0.5+0.5*sin(aS*95.0-uTime*3.4*uDir),2.0);
  float d=distance(position,uImpact); float shell=exp(-pow((d-uImpactR)/0.9,2.0))*uImpactK;
  float edge=clamp(1.0-abs(aT-(uLight-0.05))/0.08,0.0,1.0)*uWave;
  vec3 cold=vec3(0.18,0.30,0.52);
  vec3 col=mix(cold,aColor,lit)*(0.55+0.55*run*lit+0.5*g)+vec3(1.0,0.85,0.6)*(shell*0.8+edge*0.5);
  float a=mix(0.3,0.62,lit)*(0.55+0.55*run*lit)*(1.0+0.35*g)*(1.0+shell);
  float sz=aSize*(0.85+0.55*run*lit)*(1.0+0.6*shell);
  vec4 mv=modelViewMatrix*vec4(position,1.0); gl_Position=projectionMatrix*mv; gl_PointSize=sz*uScale/-mv.z; vCol=col; vA=a;
}`;

/* ---------- shiny ornaments ---------- */
const ORN_VS = SHARED_GLSL + `
attribute vec3 aCol; attribute float aT; varying vec3 vN; varying vec3 vC; varying float vL; varying float vG; varying vec3 vP;
void main(){
  vL=1.0-smoothstep(uLight-0.11,uLight,aT); vG=(1.0-smoothstep(uGlowFront-0.10,uGlowFront,aT))*vL; vC=aCol;
  vec4 w=modelMatrix*instanceMatrix*vec4(position,1.0); vP=w.xyz;
  vN=normalize(mat3(viewMatrix)*mat3(modelMatrix)*mat3(instanceMatrix)*normal);
  gl_Position=projectionMatrix*viewMatrix*w;
}`;
const ORN_FS = SHARED_GLSL + `
varying vec3 vN; varying vec3 vC; varying float vL; varying float vG; varying vec3 vP;
void main(){
  vec3 n=normalize(vN); vec3 V=vec3(0.,0.,1.);
  vec3 L1=normalize(vec3(-0.45,0.65,0.75)); vec3 L2=normalize(vec3(0.5,-0.55,0.55));
  float diff=max(dot(n,L1),0.0); float bounce=max(dot(n,L2),0.0);
  float spec=pow(max(dot(n,normalize(L1+V)),0.0),70.0);
  float spec2=pow(max(dot(n,normalize(L2+V)),0.0),30.0);
  float rim=pow(1.0-max(n.z,0.0),2.5);
  vec3 cold=vec3(0.26,0.38,0.62)*(0.45+0.65*diff)+vec3(0.5,0.65,1.0)*rim*0.25;
  vec3 warm=vC*(0.38+0.75*diff)+vec3(1.0,0.78,0.45)*bounce*0.35*vC+vec3(1.0,0.85,0.6)*rim*0.35;
  float d=distance(vP,uImpact); float shell=exp(-pow((d-uImpactR)/0.9,2.0))*uImpactK;
  vec3 col=mix(cold,warm,vL)*(1.0+0.45*vG+shell);
  col+=vec3(1.0,0.96,0.88)*spec*(0.3+0.9*vL)+vec3(1.0,0.78,0.5)*spec2*0.45*vL;
  gl_FragColor=vec4(col,1.0);
}`;

export function createTree({ count = 6000 } = {}) {
  const rng = mulberry32(2025);
  const group = new THREE.Group();
  const u = makeShared();

  /* --- needles --- */
  const ornaments = [];
  // ornament anchors first (halos live at the head of the buffer, always drawn)
  const NORN = 30;
  for (let i = 0; i < NORN; i++) {
    const k = Math.floor(Math.pow(rng(), 0.9) * (TIERS - 0.6)), t0 = (k / TIERS) * 0.94, u1 = 0.55 + rng() * 0.42;
    const ang = rng() * 6.283, r = Rc(t0) * u1 * 0.96 + 0.1, t = t0 + (1.18 / TIERS) * (0.9 - 0.9 * u1) - 0.012;
    ornaments.push({ x: Math.cos(ang) * r, y: treeY(t) - 0.12, z: Math.sin(ang) * r, t, s: 0.1 + rng() * 0.07,
      c: [MINT, ROSE, WARM[0], [0.78, 0.86, 1.0], WARM[1], MINT, ROSE, WARM[3]][i % 8] });
  }
  const total = count + NORN;
  const pos = new Float32Array(total * 3), aSize = new Float32Array(total), aPhase = new Float32Array(total), aT = new Float32Array(total),
    aAng = new Float32Array(total), aInner = new Float32Array(total), aColor = new Float32Array(total * 3);
  const branchLen = Array.from({ length: TIERS * 12 }, () => 0.82 + rng() * 0.32);
  for (let i = 0; i < NORN; i++) {
    const o = ornaments[i]; pos.set([o.x, o.y, o.z], i * 3); aSize[i] = 0.62; aPhase[i] = rng(); aT[i] = o.t;
    aAng[i] = (Math.atan2(o.z, o.x) / 6.283 + 1) % 1; aInner[i] = 0; aColor.set(o.c, i * 3);
  }
  const sizeScale = 1;
  for (let n = 0; n < count; n++) {
    const i = n + NORN; let x, y, z, t, ang, inner = 0, size;
    const pick = rng();
    if (pick < 0.16) { // soft inner body so the tree isn't hollow
      t = Math.pow(rng(), 0.9) * 0.97; ang = rng() * 6.283; const r = Rc(t) * 0.8 * Math.sqrt(rng());
      x = Math.cos(ang) * r; z = Math.sin(ang) * r; y = treeY(t); inner = 1; size = 0.16 + rng() * 0.12;
    } else {
      const k = Math.min(TIERS - 1, Math.floor(TIERS * Math.pow(rng(), 1.5)));
      const t0 = (k / TIERS) * 0.94, dt = 1.2 / TIERS, nb = Math.max(5, 11 - k);
      const br = Math.floor(rng() * nb);
      const phi = (br / nb) * 6.283 + k * 2.1 + t0 * 3.0;
      const u1 = Math.pow(rng(), 0.6);
      const L = Rc(t0) * branchLen[k * 12 + br] * 1.0 + 0.1;
      const d = u1 * L;
      ang = phi + gauss(rng) * (0.2 / (0.35 + u1));
      t = t0 + dt * (0.92 - 0.92 * u1) + gauss(rng) * 0.01;
      const r = Math.max(0, d + gauss(rng) * 0.07);
      x = Math.cos(ang) * r; z = Math.sin(ang) * r; y = treeY(t) + gauss(rng) * 0.05 - 0.15 * u1 * (rng() < 0.5 ? 1 : 0);
      size = 0.075 + rng() * 0.095 + u1 * 0.02;
    }
    const tt = clamp((y - TREE.Y0) / TREE.H, 0, 1);
    pos.set([x, y, z], i * 3); aSize[i] = size * sizeScale; aPhase[i] = rng(); aT[i] = tt;
    aAng[i] = ((ang / 6.283) % 1 + 1) % 1; aInner[i] = inner;
    const cr = rng(); const base = cr < 0.9 ? WARM[(rng() * WARM.length) | 0] : cr < 0.955 ? MINT : ROSE;
    const mx = inner ? 0.78 : 1; aColor.set([base[0] * mx, base[1] * mx, base[2] * mx], i * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(aSize, 1)); geo.setAttribute('aPhase', new THREE.BufferAttribute(aPhase, 1));
  geo.setAttribute('aT', new THREE.BufferAttribute(aT, 1)); geo.setAttribute('aAng', new THREE.BufferAttribute(aAng, 1));
  geo.setAttribute('aInner', new THREE.BufferAttribute(aInner, 1)); geo.setAttribute('aColor', new THREE.BufferAttribute(aColor, 3));
  const needleMat = new THREE.ShaderMaterial({ uniforms: u, vertexShader: TREE_VS, fragmentShader: TREE_FS, transparent: true, depthWrite: false, blending: THREE.NormalBlending });
  const needles = new THREE.Points(geo, needleMat); needles.frustumCulled = false; needles.renderOrder = 6; group.add(needles);

  /* --- garlands --- */
  function garland(turns, dir, offset, nBeads, palette) {
    const gp = new Float32Array(nBeads * 3), gs = new Float32Array(nBeads), gt = new Float32Array(nBeads), gz = new Float32Array(nBeads),
      gph = new Float32Array(nBeads), gc = new Float32Array(nBeads * 3);
    for (let i = 0; i < nBeads; i++) {
      const s = i / (nBeads - 1), t = 0.05 + 0.88 * s, a = dir * turns * 6.283 * s + offset;
      const r = Rc(t) * 0.94 + 0.22 + 0.06 * Math.sin(a * 3);
      const y = treeY(t) + 0.09 * Math.sin(a * 3 + 1.0) - 0.05;
      gp.set([Math.cos(a) * r, y, Math.sin(a) * r], i * 3); gs[i] = s; gt[i] = t; gz[i] = 0.05 + 0.025 * rng(); gph[i] = rng();
      gc.set(palette(i, rng), i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(gp, 3)); g.setAttribute('aS', new THREE.BufferAttribute(gs, 1));
    g.setAttribute('aT', new THREE.BufferAttribute(gt, 1)); g.setAttribute('aSize', new THREE.BufferAttribute(gz, 1));
    g.setAttribute('aPhase', new THREE.BufferAttribute(gph, 1)); g.setAttribute('aColor', new THREE.BufferAttribute(gc, 3));
    const m = new THREE.ShaderMaterial({ uniforms: { ...u, uDir: { value: dir } }, vertexShader: GAR_VS, fragmentShader: TREE_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const p = new THREE.Points(g, m); p.frustumCulled = false; p.renderOrder = 7; group.add(p); return p;
  }
  garland(6.2, 1, 0.4, 560, (i, r) => (i % 11 === 0 ? ROSE : [1.0, 0.78, 0.42]));
  garland(5.0, -1, 2.6, 460, (i, r) => (i % 9 === 0 ? MINT : i % 13 === 0 ? [1, 0.95, 0.85] : [0.95, 0.74, 0.4]));

  /* --- ornaments --- */
  const sg = new THREE.SphereGeometry(1, 16, 12);
  const oCol = new Float32Array(NORN * 3), oT = new Float32Array(NORN);
  const om = new THREE.Matrix4();
  ornaments.forEach((o, i) => { om.makeScale(o.s, o.s, o.s).setPosition(o.x, o.y, o.z); oCol.set(o.c, i * 3); oT[i] = o.t; });
  sg.setAttribute('aCol', new THREE.InstancedBufferAttribute(oCol, 3)); sg.setAttribute('aT', new THREE.InstancedBufferAttribute(oT, 1));
  const ornMat = new THREE.ShaderMaterial({ uniforms: u, vertexShader: ORN_VS, fragmentShader: ORN_FS });
  const orn = new THREE.InstancedMesh(sg, ornMat, NORN);
  ornaments.forEach((o, i) => { om.makeScale(o.s, o.s, o.s).setPosition(o.x, o.y, o.z); orn.setMatrixAt(i, om); });
  orn.frustumCulled = false; group.add(orn);

  /* --- trunk & gifts (lit by real lights) --- */
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.24, 0.9, 10), new THREE.MeshLambertMaterial({ color: 0x3a3048 }));
  trunk.position.y = 0.45; group.add(trunk);
  const giftMats = [];
  const gifts = [[0x5f86c8, 0xf2e6c8, -2.9, 1.7, 0.9, 0.7, 0.2], [0xe69aa6, 0xf2e6c8, 2.7, 1.7, 0.75, 0.6, -0.4], [0x7fd0b8, 0xe7bd80, 0.7, 3.2, 0.8, 0.55, 0.6],
    [0xe8e0cc, 0xe8a0a8, -1.4, 2.9, 0.6, 0.5, -0.3], [0x4a6196, 0xe7bd80, 3.3, -0.2, 0.55, 0.45, 0.9]];
  gifts.forEach(([c, rc, x, z, w, h, ry]) => {
    const g = new THREE.Group();
    const m = new THREE.MeshLambertMaterial({ color: c }), rm = new THREE.MeshLambertMaterial({ color: rc, emissive: rc, emissiveIntensity: 0.12 });
    giftMats.push(m, rm);
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), m); b.position.y = h / 2; g.add(b);
    const r1 = new THREE.Mesh(new THREE.BoxGeometry(w * 1.04, h * 1.02, w * 0.16), rm); r1.position.y = h / 2; g.add(r1);
    const r2 = new THREE.Mesh(new THREE.BoxGeometry(w * 0.16, h * 1.02, w * 1.04), rm); r2.position.y = h / 2; g.add(r2);
    const bow = new THREE.Mesh(new THREE.TorusGeometry(w * 0.14, w * 0.045, 6, 12), rm); bow.position.y = h + w * 0.05; bow.rotation.x = 1.2; g.add(bow);
    g.position.set(x, 0.02, z); g.rotation.y = ry; group.add(g);
  });

  /* --- sparks circling the base --- */
  const NS = 150, sp = new Float32Array(NS * 3), sa = new Float32Array(NS), sr = new Float32Array(NS), sy = new Float32Array(NS), sv = new Float32Array(NS), sph = new Float32Array(NS), ssz = new Float32Array(NS);
  for (let i = 0; i < NS; i++) { sa[i] = rng() * 6.283; sr[i] = 2.5 + rng() * 2.4; sy[i] = 0.15 + rng() * 1.5; sv[i] = (0.15 + rng() * 0.5) * (rng() < 0.5 ? 1 : -1); sph[i] = rng() * 6.283; ssz[i] = 0.04 + rng() * 0.06; }
  const spg = new THREE.BufferGeometry();
  spg.setAttribute('position', new THREE.BufferAttribute(sp, 3)); spg.setAttribute('aA', new THREE.BufferAttribute(sa, 1));
  spg.setAttribute('aR', new THREE.BufferAttribute(sr, 1)); spg.setAttribute('aY', new THREE.BufferAttribute(sy, 1));
  spg.setAttribute('aV', new THREE.BufferAttribute(sv, 1)); spg.setAttribute('aPh', new THREE.BufferAttribute(sph, 1)); spg.setAttribute('aSz', new THREE.BufferAttribute(ssz, 1));
  const baseU = { uTime: u.uTime, uScale: u.uScale, uPower: { value: 0.15 } };
  const sparkMat = new THREE.ShaderMaterial({ uniforms: baseU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `uniform float uTime,uScale,uPower; attribute float aA,aR,aY,aV,aPh,aSz; varying float vA;
      void main(){ float a=aA+uTime*aV; float rise=mod(uTime*0.18+aPh,1.0);
        vec3 p=vec3(cos(a)*aR, aY+rise*1.3+0.12*sin(uTime*1.3+aPh), sin(a)*aR);
        vec4 mv=modelViewMatrix*vec4(p,1.); gl_Position=projectionMatrix*mv; gl_PointSize=aSz*uScale/-mv.z*(0.6+0.8*uPower);
        vA=uPower*sin(rise*3.14159)*(0.6+0.4*sin(uTime*3.0+aPh*9.)); }`,
    fragmentShader: `varying float vA; void main(){ float d=length(gl_PointCoord-.5)*2.; if(d>1.) discard; gl_FragColor=vec4(1.0,0.82,0.52, vA*exp(-d*d*3.5)); }` });
  const sparks = new THREE.Points(spg, sparkMat); sparks.frustumCulled = false; sparks.renderOrder = 8; group.add(sparks);

  /* --- soft aura around the whole tree (stands in for bloom) --- */
  const aura = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(128), color: 0xe7bd80, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, opacity: 0 }));
  aura.scale.set(8.5, 11.5, 1); aura.position.y = treeY(0.46); aura.renderOrder = 4; group.add(aura);

  /* --- top star --- */
  const top = new THREE.Group(); top.position.y = treeY(1) + 0.28; top.visible = false; group.add(top);
  const sh = new THREE.Shape(); const NP = 5;
  for (let i = 0; i < NP * 2; i++) { const a = (i / (NP * 2)) * 6.283 + Math.PI / 2, r = i % 2 ? 0.21 : 0.5; (i ? sh.lineTo : sh.moveTo).call(sh, Math.cos(a) * r, Math.sin(a) * r); }
  const sgeo = new THREE.ExtrudeGeometry(sh, { depth: 0.12, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.04, bevelSegments: 2 }); sgeo.center();
  const starMesh = new THREE.Mesh(sgeo, new THREE.MeshBasicMaterial({ color: 0xffe7b8 })); top.add(starMesh);
  const gtex = glowTexture(128);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: gtex, color: 0xffd9a0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, opacity: 0.9 }));
  halo.scale.setScalar(3.6); halo.renderOrder = 12; top.add(halo);
  const rays = new THREE.Sprite(new THREE.SpriteMaterial({ map: raysTexture(256, 8), color: 0xffe0a8, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, opacity: 0.8 }));
  rays.scale.setScalar(6.5); rays.renderOrder = 12; top.add(rays);
  const topState = { p: 0 };

  const api = {
    group, u, needles, top, topState,
    count, drawFraction: 1, NORN,
    setFraction(f) { api.drawFraction = f; geo.setDrawRange(0, NORN + Math.floor(count * f)); },
    surface(t, ang, k = 0.9) { const r = Rc(t) * k + 0.1; return new THREE.Vector3(Math.cos(ang) * r, treeY(t), Math.sin(ang) * r); },
    setScale(s) { u.uScale.value = s; },
    update(dt, time, lightProgress, camQuat) {
      u.uTime.value = time;
      const lp = clamp(lightProgress, 0, 1);
      aura.material.opacity = 0.03 + 0.2 * lp + 0.2 * clamp(u.uGlowFront.value, 0, 1);
      baseU.uPower.value = clamp(0.12 + lightProgress * 0.9 + (u.uGlowFront.value > 0 ? 0.3 : 0), 0, 1.2);
      if (top.visible) {
        const p = topState.p;
        top.scale.setScalar(Math.max(0.001, ease.outBack(clamp(p))));
        if (camQuat) top.quaternion.copy(camQuat);
        starMesh.rotation.set(0.12 * Math.sin(time * 0.9), 0.5 * Math.sin(time * 0.7), time * 0.25); rays.material.rotation = time * 0.2; rays.material.opacity = 0.8 * clamp(p) * (0.85 + 0.15 * Math.sin(time * 2.2));
        halo.material.opacity = 0.9 * clamp(p) * (0.9 + 0.1 * Math.sin(time * 3.1));
      }
    },
    giftMats,
    resetTop() { top.visible = false; topState.p = 0; },
  };
  api.setFraction(1);
  return api;
}
