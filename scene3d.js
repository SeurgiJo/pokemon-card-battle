// 3D arena for attacks and the victory show. Falls back to scene.js when the device has no WebGL.
import * as THREE from './three.min.js';
import { LOOK } from './scene.js';
import { label, plate } from './hud.js';
import * as sound from './sound.js';

THREE.ColorManagement.enabled = false;

const T = { charge: 0.7, fire: 1.5, clash: 1.72, impact: 2.5, faint: 3.3, end: 3.7, endKo: 4.5 };
const SPOT = 4.3, TALL = 4.4;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = (v) => 1 - (1 - clamp(v)) ** 3;
const smooth = (v) => { v = clamp(v); return v * v * (3 - 2 * v); };
const rand = (a, b) => a + Math.random() * (b - a);
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const calmMode = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

let R = null; // renderer, scene, camera and the shared parts

/* ---------- building blocks ---------- */
const NOISE = `
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }`;

// Small white pictures used for particles
function spark(kind) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.translate(32, 32);
  g.fillStyle = g.strokeStyle = '#fff';
  if (kind === 'leaf') { g.rotate(0.7); g.beginPath(); g.ellipse(0, 0, 28, 11, 0, 0, 7); g.fill(); }
  else if (kind === 'shard') { g.beginPath(); g.moveTo(0, -29); g.lineTo(10, 0); g.lineTo(0, 29); g.lineTo(-10, 0); g.fill(); }
  else if (kind === 'orb') { g.lineWidth = 6; g.beginPath(); g.arc(0, 0, 24, 0, 7); g.stroke(); g.beginPath(); g.arc(0, 0, 9, 0, 7); g.fill(); }
  else if (kind === 'bolt') { g.beginPath(); g.moveTo(6, -30); g.lineTo(-14, 4); g.lineTo(0, 4); g.lineTo(-6, 30); g.lineTo(14, -6); g.lineTo(1, -6); g.fill(); }
  else if (kind === 'paper') g.fillRect(-20, -11, 40, 22);
  else {
    const r = g.createRadialGradient(0, 0, 0, 0, 0, 31);
    r.addColorStop(0, '#fff'); r.addColorStop(kind === 'drop' ? 0.45 : 0.2, '#fffc'); r.addColorStop(1, '#fff0');
    g.fillStyle = r; g.fillRect(-32, -32, 64, 64);
  }
  return new THREE.CanvasTexture(c);
}

class Particles {
  constructor(max, additive = true) {
    this.max = max; this.list = [];
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 4); this.size = new Float32Array(max * 2);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('tint', new THREE.BufferAttribute(this.col, 4));
    geo.setAttribute('look', new THREE.BufferAttribute(this.size, 2));
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { map: { value: null }, scale: { value: 1 } },
      vertexShader: `attribute vec4 tint; attribute vec2 look; varying vec4 vC; varying float vA; uniform float scale;
        void main(){ vC = tint; vA = look.y; vec4 m = modelViewMatrix * vec4(position, 1.); gl_PointSize = min(look.x * scale / -m.z, 220.); gl_Position = projectionMatrix * m; }`,
      fragmentShader: `uniform sampler2D map; varying vec4 vC; varying float vA;
        void main(){ vec2 p = gl_PointCoord - .5; float c = cos(vA), s = sin(vA); p = mat2(c, -s, s, c) * p + .5;
          if (p.x < 0. || p.y < 0. || p.x > 1. || p.y > 1.) discard; gl_FragColor = texture2D(map, p) * vC; }`,
    });
    this.mesh = new THREE.Points(geo, this.mat);
    this.mesh.frustumCulled = false;
  }
  // p: { x y z vx vy vz life size color [end color] gravity drag spin }
  add(p) { if (this.list.length < this.max) this.list.push({ age: 0, gravity: 0, drag: 0, spin: 0, turn: rand(0, 6.3), ...p }); }
  burst(at, n, power, colors, extra = {}) {
    for (let i = 0; i < n; i++) {
      const d = V(rand(-1, 1), rand(-0.5, 1), rand(-1, 1)).normalize().multiplyScalar(power * rand(0.25, 1));
      this.add({ x: at.x, y: at.y, z: at.z, vx: d.x, vy: d.y, vz: d.z, life: rand(0.5, 1.2), size: rand(0.25, 0.8), color: colors[i % colors.length], drag: 2.2, gravity: -3, spin: rand(-8, 8), ...extra });
    }
  }
  step(dt) {
    let n = 0;
    this.list = this.list.filter((p) => (p.age += dt) < p.life);
    for (const p of this.list) {
      const k = Math.max(0, 1 - p.drag * dt);
      p.vx *= k; p.vz *= k; p.vy = p.vy * k + p.gravity * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.turn += p.spin * dt;
      if (p.y < 0.05 && p.gravity) { p.y = 0.05; p.vy *= -0.3; }
      const a = p.age / p.life;
      this.pos.set([p.x, p.y, p.z], n * 3);
      this.col.set([p.color.r, p.color.g, p.color.b, Math.min(1, a * 12) * (1 - a) ** 0.7 * (p.alpha ?? 1)], n * 4);
      this.size.set([p.size, p.turn], n * 2);
      n++;
    }
    const g = this.mesh.geometry;
    g.setDrawRange(0, n);
    for (const a of ['position', 'tint', 'look']) g.attributes[a].needsUpdate = true;
  }
}

// A glowing beam that always shows its flat side to the camera
function makeBeam() {
  const geo = new THREE.PlaneGeometry(1, 1);
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { t: { value: 0 }, hue: { value: new THREE.Color() }, bright: { value: new THREE.Color() }, power: { value: 0 }, jag: { value: 0 }, len: { value: 1 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec2 vUv; uniform float t, power, jag, len; uniform vec3 hue, bright; ${NOISE}
      float strand(float seed, float amp, float w){
        float shift = mix(t * 9., floor(t * 7.) * 13.7, jag);
        float n = noise(vec2(vUv.x * len * mix(.7, 1.6, jag) - shift, seed)) - .5;
        float pin = smoothstep(0., .12, vUv.x) * smoothstep(1., .9, vUv.x);
        float d = abs((vUv.y - .5) * 2. - n * amp * pin);
        return w / (d + .02);
      }
      void main(){
        float body = strand(1., mix(.25, 1.3, jag), .1) + strand(7., mix(.7, 1.5, jag), .035) + strand(13., mix(.9, 1.7, jag), .03);
        float edge = smoothstep(1., .55, abs(vUv.y - .5) * 2.);
        float flow = .75 + .5 * noise(vec2(vUv.x * len * 2. - t * 22., vUv.y * 5.));
        float a = clamp(body * .55, 0., 1.6) * edge * flow * power;
        gl_FragColor = vec4(mix(hue, bright, clamp(body * .5 - .25, 0., 1.)) * a, a);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false; mesh.visible = false;
  return mesh;
}
function aimBeam(beam, a, b, width, camera) {
  const dir = b.clone().sub(a), mid = a.clone().add(b).multiplyScalar(0.5);
  const side = dir.clone().cross(camera.position.clone().sub(mid)).normalize().multiplyScalar(width / 2);
  const p = beam.geometry.attributes.position;
  [[a, 1], [b, 1], [a, -1], [b, -1]].forEach(([v, s], i) => p.setXYZ(i, v.x + side.x * s, v.y + side.y * s, v.z + side.z * s));
  p.needsUpdate = true;
  beam.material.uniforms.len.value = dir.length();
}

// The picture as a thick standing cut-out
function makeStandee() {
  const root = new THREE.Group(), turn = new THREE.Group();
  root.add(turn);
  const uniforms = { map: { value: null }, flash: { value: 0 }, fade: { value: 1 }, burn: { value: new THREE.Color() }, glow: { value: 0 }, flip: { value: 1 } };
  const shader = (layer) => new THREE.ShaderMaterial({
    transparent: true, side: THREE.DoubleSide,
    uniforms: { ...uniforms, layer: { value: layer } },
    vertexShader: 'varying vec2 vUv; uniform float flip; void main(){ vUv = vec2(flip > 0. ? uv.x : 1. - uv.x, uv.y); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `uniform sampler2D map; uniform float flash, fade, glow, layer; uniform vec3 burn; varying vec2 vUv; ${NOISE}
      void main(){ vec4 c = texture2D(map, vUv); if (c.a < .35) discard;
        float n = noise(vUv * 14.); if (n > fade * 1.15) discard;
        float hot = fade < 1. ? smoothstep(fade * 1.15 - .22, fade * 1.15, n) : 0.;
        vec3 col = layer > .5 ? c.rgb * .32 : c.rgb;
        col = mix(col, vec3(1.), flash) + burn * (glow * .35 + hot * 2.);
        gl_FragColor = vec4(col, 1.); }`,
  });
  const geo = new THREE.PlaneGeometry(1, 1), back = shader(1);
  for (let i = 6; i >= 0; i--) {
    const m = new THREE.Mesh(geo, i ? back : shader(0));
    m.position.z = -i * 0.035;
    turn.add(m);
  }
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(1, 32), new THREE.MeshBasicMaterial({ map: spark('flame'), color: 0, transparent: true, opacity: 0.75, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.03; shadow.scale.set(2.3, 1.2, 1);
  return { root, turn, uniforms, shadow };
}
const textures = new WeakMap();
function textureOf(img) {
  if (!textures.has(img)) {
    const w = img.naturalWidth || 63, h = img.naturalHeight || 88, k = 512 / Math.max(w, h);
    const c = document.createElement('canvas');
    c.width = Math.round(w * k); c.height = Math.round(h * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const t = new THREE.CanvasTexture(c);
    textures.set(img, { t, w: c.width / 512, h: c.height / 512 });
  }
  return textures.get(img);
}
function dress(s, f, mirror, tall = TALL) {
  const { t, w, h } = textureOf(f.img);
  s.uniforms.map.value = t;
  s.uniforms.flip.value = mirror && f.art ? -1 : 1;
  s.uniforms.flash.value = s.uniforms.glow.value = 0; s.uniforms.fade.value = 1;
  s.turn.scale.set(w * tall, h * tall, 1);
  s.turn.position.y = (h * tall) / 2;
  s.turn.rotation.set(0, 0, 0);
  s.root.visible = s.shadow.visible = true;
  s.tall = h * tall;
}

/* ---------- arena ---------- */
function buildArena(scene) {
  const uniforms = { a: { value: new THREE.Color() }, b: { value: new THREE.Color() }, la: { value: new THREE.Color() }, lb: { value: new THREE.Color() }, t: { value: 0 }, pulse: { value: 0 }, crack: { value: 0 }, gold: { value: 0 } };
  const ground = new THREE.Mesh(new THREE.CircleGeometry(40, 72), new THREE.ShaderMaterial({
    uniforms,
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec3 vP; uniform vec3 a, b, la, lb; uniform float t, pulse, crack, gold; ${NOISE}
      float line(float d, float w){ return smoothstep(w, w * .4, abs(d)); }
      void main(){
        float r = length(vP.xy), side = smoothstep(-.25, .25, vP.x + (noise(vP.xy * 1.2) - .5) * .7);
        vec3 base = mix(a, b, side), lit = mix(la, lb, side);
        float grain = noise(vP.xy * 2.5) * .5 + noise(vP.xy * 9.) * .25;
        vec3 c = base * (.55 + grain * .7);
        float marks = line(r - 8.5, .12) + line(r - 2.1, .08) + line(vP.x, .07) * step(r, 8.5) * step(2.1, r);
        marks += line(length(vP.xy - vec2(-4.3, 0.)) - 1.9, .06) + line(length(vP.xy - vec2(4.3, 0.)) - 1.9, .06);
        c += lit * marks * (.7 + pulse * .8);
        c += lit * exp(-r * r * .03) * pulse * .55;
        float cr = smoothstep(.06, .0, abs(noise(vP.xy * 1.7) - .5)) * exp(-r * .45) * crack;
        c += mix(lit, vec3(1., .8, .4), .5) * cr * 2.;
        c = mix(c, vec3(.95, .68, .2) * (.5 + grain * .5) + vec3(1., .85, .4) * marks, gold);
        c *= smoothstep(26., 7., r) * .85 + .15;
        gl_FragColor = vec4(c, 1.);
      }`,
  }));
  ground.rotation.x = -Math.PI / 2;
  const sky = new THREE.Mesh(new THREE.SphereGeometry(60, 32, 20), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms,
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec3 vP; uniform vec3 a, b, la, lb; uniform float t, pulse, gold; ${NOISE}
      void main(){
        float side = smoothstep(-.5, .5, vP.x), h = max(vP.y, 0.);
        vec3 hor = mix(la, lb, side) * .55, top = mix(a, b, side) * .22 + vec3(.01, .015, .05);
        hor = mix(hor, vec3(1., .62, .2), gold); top = mix(top, vec3(.16, .05, .26), gold);
        vec3 c = mix(hor, top, smoothstep(0., .5, h));
        vec2 q = vec2(atan(vP.z, vP.x) * 4. + t * .2, h * 12.);
        q += noise(q * .7) * 1.5;
        float cloud = noise(q) * .5 + noise(q * 2.1 + 3.) * .3 + noise(q * 4.3 + 7.) * .2;
        c += hor * cloud * cloud * 1.5 * smoothstep(.75, .1, h) * (1. + pulse);
        vec2 sp = vec2(atan(vP.z, vP.x) * 45., h * 55.), cell = fract(sp) - .5; c += step(.97, hash(floor(sp))) * smoothstep(.09, .02, length(cell)) * smoothstep(.15, .5, h);
        gl_FragColor = vec4(c, 1.);
      }`,
  }));
  scene.add(ground, sky);

  // Stands with a twinkling crowd
  const stands = new THREE.Mesh(new THREE.CylinderGeometry(31, 23, 7.5, 64, 1, true), new THREE.MeshBasicMaterial({ color: 0x0b0d1c, side: THREE.BackSide }));
  stands.position.y = 3.4;
  scene.add(stands);
  const n = 1100, pos = new Float32Array(n * 3), seed = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const q = rand(0, 6.283), h = Math.floor(rand(0, 8)) / 8, r = 22.6 + h * 7.5;
    pos.set([Math.cos(q) * r, 0.7 + h * 6.4, Math.sin(q) * r], i * 3); seed[i] = Math.random();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  const crowd = new THREE.Points(geo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { ...uniforms, scale: { value: 1 } },
    vertexShader: `attribute float seed; varying float vS; varying float vX; uniform float t, pulse, scale;
      void main(){ vS = .35 + .65 * pow(.5 + .5 * sin(t * (1. + seed * 3.) + seed * 40.), 3.) + pulse * .5; vX = position.x;
        vec4 m = modelViewMatrix * vec4(position + vec3(0., abs(sin(t * 6. + seed * 30.)) * .35 * pulse, 0.), 1.); gl_PointSize = .42 * scale / -m.z; gl_Position = projectionMatrix * m; }`,
    fragmentShader: `varying float vS; varying float vX; uniform vec3 la, lb; uniform float gold;
      void main(){ float d = length(gl_PointCoord - .5); vec3 c = mix(mix(la, lb, step(0., vX)), vec3(1., .85, .5), max(.35, gold)); float a = smoothstep(.5, .1, d) * vS * .8; gl_FragColor = vec4(c * a, a); }`,
  }));
  scene.add(crowd);
  return { uniforms, crowd };
}

// Scenery for each half of the field, by attack kind
const PROPS = {
  flame: [() => new THREE.ConeGeometry(0.7, 1.5, 5), 0.55], drop: [() => new THREE.SphereGeometry(0.7, 10, 6), 0.35],
  bolt: [() => new THREE.OctahedronGeometry(0.75), 0.6], leaf: [() => new THREE.ConeGeometry(0.75, 2.6, 7), 0.12],
  orb: [() => new THREE.IcosahedronGeometry(0.6, 1), 0.5], shard: [() => new THREE.DodecahedronGeometry(0.8), 0.15],
};
function buildProps() {
  const sets = {};
  for (const [kind, [geo, glow]] of Object.entries(PROPS)) {
    sets[kind] = [0, 1].map((side) => {
      const m = new THREE.InstancedMesh(geo(), new THREE.MeshLambertMaterial({ flatShading: true }), 26), d = new THREE.Object3D();
      for (let i = 0; i < 26; i++) {
        const turn = rand(-1.35, side ? 0.6 : 0.1), q = side ? turn : Math.PI - turn, r = rand(10, 19), s = rand(0.6, 1.7);
        d.position.set(Math.cos(q) * r, kind === 'orb' ? rand(0.5, 4) : s * (kind === 'leaf' ? 1.2 : 0.3), Math.sin(q) * r);
        d.rotation.set(kind === 'leaf' ? 0 : rand(-0.4, 0.4), rand(0, 6), kind === 'leaf' ? 0 : rand(-0.4, 0.4));
        d.scale.set(s, s * (kind === 'bolt' ? 1.9 : 1), s); d.updateMatrix(); m.setMatrixAt(i, d.matrix);
      }
      m.visible = false; m.userData.glow = glow;
      R.scene.add(m);
      return m;
    });
  }
  return sets;
}

/* ---------- setup ---------- */
// Builds everything once. Returns false when this device can't show it.
export function prepare3d(canvas) {
  if (R) return !R.lost;
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); } catch { return false; }
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // the pictures and colors are used exactly as they are
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(45, 1, 0.1, 140);
  R = { renderer, scene, camera, canvas, lost: false, stop: null, quality: 1 };
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); R.lost = true; R.stop?.(); });
  R.arena = buildArena(scene);
  R.props = buildProps();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x222233, 1.6));
  R.sun = new THREE.DirectionalLight(0xffffff, 1.6); R.sun.position.set(4, 9, 6); scene.add(R.sun);
  R.blast = new THREE.PointLight(0xffffff, 0, 30, 1.2); R.blast.position.set(0, 2.5, 0); scene.add(R.blast);
  R.stand = Array.from({ length: 11 }, makeStandee);
  for (const s of R.stand) scene.add(s.root, s.shadow);
  R.beams = [makeBeam(), makeBeam()]; scene.add(...R.beams);
  R.fx = [new Particles(900), new Particles(900), new Particles(700, false)];
  for (const p of R.fx) scene.add(p.mesh);
  R.sparks = Object.fromEntries(['flame', 'drop', 'bolt', 'leaf', 'orb', 'shard', 'paper'].map((k) => [k, spark(k)]));
  const glowMat = () => new THREE.SpriteMaterial({ map: R.sparks.flame, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, transparent: true });
  R.glow = [0, 1, 2].map(() => { const s = new THREE.Sprite(glowMat()); scene.add(s); return s; });
  R.rings = [0, 1, 2].map(() => {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.95, 1, 72), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    m.rotation.x = -Math.PI / 2; m.position.y = 0.08; scene.add(m); return m;
  });
  R.rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.22), new THREE.MeshLambertMaterial({ flatShading: true }), 40);
  R.rocks.frustumCulled = false; scene.add(R.rocks);
  R.rays = new THREE.Group();
  for (let i = 0; i < 14; i++) {
    const ray = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 30), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: 'varying vec2 vUv; void main(){ float a = smoothstep(.5, 0., abs(vUv.x - .5)) * (1. - vUv.y) * .55; gl_FragColor = vec4(vec3(1., .85, .45) * a, a); }',
    }));
    ray.geometry.translate(0, 15, 0); ray.rotation.z = (i / 14) * Math.PI * 2;
    R.rays.add(ray);
  }
  R.rays.position.set(0, 2.6, -5); scene.add(R.rays);
  reset();
  renderer.setSize(64, 64, false);
  scene.traverse((o) => { o.userData.was = o.visible; o.visible = true; });
  for (const s of R.stand) s.uniforms.map.value = R.sparks.flame;
  for (const p of R.fx) p.mat.uniforms.map.value = R.sparks.flame;
  camera.position.set(0, 4, 14); camera.lookAt(0, 2, 0);
  renderer.render(scene, camera); // get the slow first draw out of the way
  scene.traverse((o) => { o.visible = o.userData.was; });
  return true;
}
function reset() {
  for (const s of R.stand) s.root.visible = s.shadow.visible = false;
  for (const b of R.beams) b.visible = false;
  for (const g of R.glow) g.visible = false;
  for (const r of R.rings) r.visible = false;
  for (const p of R.fx) { p.list = []; p.step(0); }
  for (const pair of Object.values(R.props)) for (const m of pair) m.visible = false;
  R.rocks.visible = R.rays.visible = false;
  R.blast.intensity = 0;
  Object.assign(R.arena.uniforms.pulse, { value: 0 }); R.arena.uniforms.crack.value = 0; R.arena.uniforms.gold.value = 0;
}
function paintField(a, b) {
  const u = R.arena.uniforms;
  u.a.value.set(a.dark); u.b.value.set(b.dark); u.la.value.set(a.main); u.lb.value.set(b.main);
  [a, b].forEach((l, side) => {
    const m = R.props[l.kind][side];
    m.visible = true; m.material.color.set(l.main).multiplyScalar(0.75);
    m.material.emissive.set(l.main).multiplyScalar(m.userData.glow);
  });
}
const lookOf = (key) => { const [kind, bright, main, dark] = LOOK[key] ?? LOOK.n; return { kind, bright, main, dark, colors: [new THREE.Color(bright), new THREE.Color(main), new THREE.Color(main)] }; };

// Shared frame loop: sizes both canvases, runs draw(t, dt, g, W, H) until it returns false.
function run(hudCanvas, draw) {
  R.stop?.();
  const { renderer, camera, canvas } = R, g = hudCanvas.getContext('2d');
  canvas.hidden = hudCanvas.hidden = false;
  let W = 0, H = 0, raf = 0;
  const dpr = Math.min(1.75, devicePixelRatio || 1);
  let frames = 0, spent = 0;
  const fit = () => {
    W = canvas.clientWidth; H = canvas.clientHeight;
    renderer.setPixelRatio(dpr * R.quality); renderer.setSize(W, H, false);
    hudCanvas.width = W * dpr; hudCanvas.height = H * dpr;
    camera.aspect = W / H; camera.fov = W > H ? 42 : 58; camera.updateProjectionMatrix();
    const scale = (H * dpr * R.quality) / (2 * Math.tan((camera.fov * Math.PI) / 360));
    for (const p of R.fx) p.mat.uniforms.scale.value = scale;
    R.arena.crowd.material.uniforms.scale.value = scale;
  };
  fit();
  addEventListener('resize', fit);
  return new Promise((resolve) => {
    const start = performance.now();
    let last = 0;
    R.stop = () => {
      cancelAnimationFrame(raf); removeEventListener('resize', fit);
      R.stop = null; canvas.hidden = hudCanvas.hidden = true;
      resolve();
    };
    const frame = (now) => {
      const t = Math.max(0, (now - start) / 1000), dt = Math.min(0.05, t - last);
      // Slower devices draw fewer pixels so the motion stays smooth.
      frames++; spent += t - last;
      if (frames === 30) { if (spent / frames > 0.027 && R.quality > 0.5) { R.quality *= 0.75; fit(); } frames = spent = 0; }
      last = t;
      g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
      R.arena.uniforms.t.value = t;
      if (draw(t, dt, g, W, H) === false) return R.stop?.();
      renderer.render(R.scene, camera);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
  });
}
export const stop3d = () => R?.stop?.();

const shots = (list, t) => {
  // list: [time, position, target]; the camera glides between them, and jumps when "cut" is set
  let i = list.length - 1;
  while (i > 0 && t < list[i][0]) i--;
  const [t0, p0, l0] = list[i], next = list[i + 1];
  if (!next || next[3]) { // drift slowly until the cut
    const k = t - t0;
    return [p0.clone().add(l0.clone().sub(p0).multiplyScalar(0.06 * k)), l0];
  }
  const k = smooth((t - t0) / (next[0] - t0));
  return [p0.clone().lerp(next[1], k), l0.clone().lerp(next[2], k)];
};
const project = (v, W, H) => { const p = v.clone().project(R.camera); return [((p.x + 1) / 2) * W, ((1 - p.y) / 2) * H]; };

/* ---------- attack ---------- */
// Same options as playScene in scene.js
export function playScene3d(hudCanvas, { me, opp, line, typeLine, downLine, big, onFaint }) {
  const calm = calmMode(), { camera } = R;
  R.stop?.(); reset();
  const anyKo = me.to === 0 || opp.to === 0, end = anyKo ? T.endKo : T.end;
  const F = [me, opp].map((f, i) => {
    const s = R.stand[i], l = lookOf(f.look), dir = i ? -1 : 1;
    dress(s, f, i === 0);
    R.fx[i].mat.uniforms.map.value = R.sparks[l.kind];
    const u = R.beams[i].material.uniforms;
    u.hue.value.set(l.main); u.bright.value.set(l.bright); u.jag.value = l.kind === 'bolt' ? 1 : 0;
    s.uniforms.burn.value.set(l.main);
    return { ...f, s, l, dir, home: V(-SPOT * dir, 0, 0), ko: f.to === 0 };
  });
  R.fx[2].mat.uniforms.map.value = R.sparks.flame;
  paintField(F[0].l, F[1].l);
  // The harder hit pushes the meeting point towards the other side.
  const lean = clamp((opp.hurt - me.hurt) / Math.max(opp.hurt, me.hurt), -1, 1) * 1.7;
  const rocks = Array.from({ length: 40 }, () => ({ p: V(rand(-1, 1), 0.2, rand(-1, 1)), v: V(rand(-7, 7), rand(5, 12), rand(-7, 7)), s: rand(0.5, 1.9) }));
  const dummy = new THREE.Object3D();
  R.rocks.material.color.set(F[0].l.dark).lerp(new THREE.Color(F[1].l.dark), 0.5).multiplyScalar(1.6);

  const loser = F[0].ko && !F[1].ko ? F[0] : F[1];
  const wide = R.canvas.clientWidth > R.canvas.clientHeight || innerWidth > innerHeight;
  const cams = wide ? [
    [0, V(-13, 2.2, 7), V(1, 2, 0)], [0.7, V(-9, 3, 9), V(0, 2, 0)],
    [0.71, V(-1.2, 1.3, 4.2), V(-4.3, 2.3, 0), 1], [1.1, V(1.2, 1.3, 4.2), V(4.3, 2.3, 0), 1],
    [T.fire, V(-4, 2.2, 12.5), V(0, 2, 0), 1], [T.impact, V(4, 3, 11.5), V(0, 2, 0)], [T.faint, V(6, 5, 12.5), V(0, 1.8, 0)],
  ] : [
    [0, V(-15, 2.4, 3.2), V(2, 2, 0)], [0.7, V(-15, 5, 5.2), V(0, 1.8, 0)],
    [0.71, V(0.6, 1.4, 4.2), V(-4.3, 2.4, 0), 1], [1.1, V(-0.6, 1.4, 4.2), V(4.3, 2.4, 0), 1],
    [T.fire, V(-16, 5.2, 5), V(0, 1.6, 0), 1], [T.impact, V(-16, 7.6, 8), V(0, 1.3, 0)], [T.faint, V(-14.5, 9, 10.5), V(0, 1.2, 0)],
  ];
  if (anyKo) cams.push([T.faint + 0.05, loser.home.clone().add(V(-loser.dir * -3.2, 2.2, 6.2)), loser.home.clone().setY(1.9), 1]);

  // Sounds follow the picture, so nothing keeps playing after a skip.
  const cues = [
    [0, () => sound.play('enter')], [T.charge, () => sound.play('charge')], [1.05, () => sound.play('charge')],
    [T.fire, () => F.forEach((f) => sound.playLaunch(f.l.kind))], [T.clash, () => sound.play('clash')], [2.05, () => F.forEach((f) => sound.playLaunch(f.l.kind))],
    [T.impact, () => { sound.play('hit'); sound.play('boom', 0, true); explode(); }],
    [T.faint, () => { if (anyKo) { sound.play('faint'); onFaint?.(); } }],
  ];
  const meet = V(0, 2.1, 0);
  function explode() {
    for (const f of F) R.fx[f.s === F[0].s ? 0 : 1].burst(meet, 150, big ? 20 : 15, [f.l.colors[1], f.l.colors[1], f.l.colors[0]], { alpha: 0.8 });
    for (const f of F) { const o = F[1 - F.indexOf(f)]; R.fx[F.indexOf(o)].burst(f.home.clone().setY(2), 90, 9, o.l.colors); }
    const smoke = new THREE.Color(0.32, 0.3, 0.36);
    for (let i = 0; i < 46; i++) { const q = rand(0, 6.28), v = rand(3, 10); R.fx[2].add({ x: 0, y: rand(0.3, 1.2), z: 0, vx: Math.cos(q) * v, vy: rand(0.4, 3), vz: Math.sin(q) * v, life: rand(0.9, 1.8), size: rand(2, 4.6), color: smoke, drag: 2.4, alpha: 0.5 }); }
  }
  let emit = 0, nextCue = 0;
  // Tap to skip ahead
  const skip = () => { if (performance.now() - t0 > 500) R.stop?.(); };
  const t0 = performance.now();
  hudCanvas.addEventListener('pointerdown', skip);

  return run(hudCanvas, (t, dt, g, W, H) => {
    if (t >= end) return false;
    while (nextCue < cues.length && t >= cues[nextCue][0]) cues[nextCue++][1]();
    const slow = !calm && t > T.impact && t < T.impact + 0.32 ? 0.22 : 1; // a blink of slow motion at the hit
    const sdt = dt * slow, u = R.arena.uniforms;
    const after = t - T.impact, firing = t >= T.fire && t < T.impact;
    const push = smooth((t - T.clash) / (T.impact - T.clash));
    meet.set(lean * push + (firing ? Math.sin(t * 31) * 0.12 : 0), 2.1, 0);

    // camera
    const [pos, look] = calm ? [cams[wide ? 4 : 4][1], V(0, 2, 0)] : shots(cams, t);
    const amp = calm ? 0 : (firing && t > T.clash ? 0.05 + push * 0.09 : 0) + (after > 0 ? 0.55 * Math.max(0, 1 - after / 0.55) ** 2 : 0);
    camera.position.copy(pos).add(V(rand(-amp, amp), rand(-amp, amp), rand(-amp, amp)));
    camera.lookAt(look);

    // light
    u.pulse.value = firing ? 0.5 + push * 0.6 : after > 0 ? Math.max(0, 1.5 - after * 1.6) : 0.15 + 0.35 * clamp((t - T.charge) / 0.8);
    u.crack.value = after > 0 ? Math.max(0.35, 1.4 - after) : 0;
    R.blast.position.set(meet.x, 2.5, 1.5);
    R.blast.color.set(F[0].l.bright).lerp(new THREE.Color(F[1].l.bright), 0.5);
    R.blast.intensity = firing ? 30 + 60 * push : after > 0 ? 160 * Math.max(0, 1 - after / 0.7) : 0;

    F.forEach((f, i) => {
      const { s, dir } = f, un = s.uniforms;
      const inn = ease(t / 0.55), charge = clamp((t - T.charge) / (T.fire - T.charge)), kick = ease((t - T.fire) / 0.14);
      let x = -dir * 9 * (1 - inn), y = 0, tilt = 0, grow = 1;
      if (t < 0.55) y = Math.sin(clamp(t / 0.55) * Math.PI) * 1.6;
      if (t >= T.charge && t < T.fire) { x = -dir * 0.5 * ease(charge); grow = 1 - 0.05 * charge; }
      if (firing) { x = dir * (-0.5 + 1.1 * kick); tilt = -dir * 0.12 * kick; x += calm ? 0 : Math.sin(t * 60 + i) * 0.04; }
      if (after >= 0) {
        const k = clamp(after / 0.75), hop = Math.sin(k * Math.PI);
        x = dir * (0.6 * (1 - ease(k)) - 1.7 * hop); y = hop * 1.1; tilt = dir * 0.38 * hop;
      }
      un.fade.value = f.ko && t > T.faint ? 1 - clamp((t - T.faint - 0.15) / 0.75) : 1;
      if (f.ko && t > T.faint) { tilt += dir * 0.35 * ease((t - T.faint) / 0.8); y -= 0.3 * ease((t - T.faint) / 0.8); }
      const bob = calm ? 0 : Math.sin(t * 5 + i * 2) * 0.05;
      s.root.position.set(f.home.x + x, Math.max(0, y + bob), 0);
      // Turn most of the way to the camera: enough to read the picture, with some depth left over.
      const face = Math.atan2(camera.position.x - s.root.position.x, camera.position.z);
      s.root.rotation.y = face * 0.82;
      s.turn.rotation.z = tilt; s.root.scale.setScalar(grow);
      un.flash.value = after >= 0 ? Math.max(0, 1 - after / 0.28) * 0.9 : 0;
      un.glow.value = t >= T.charge && t < T.impact ? charge * (0.7 + 0.3 * Math.sin(t * 22)) : 0;
      s.shadow.position.set(s.root.position.x, 0.03, 0); s.shadow.material.opacity = 0.75 * un.fade.value * (1 - clamp(y / 3));

      const mouth = V(f.home.x + x + dir * 0.9, s.tall * 0.52 + y, 0.15);
      // beam
      const b = R.beams[i], bu = b.material.uniforms;
      b.visible = firing;
      if (firing) {
        const reach = ease((t - T.fire) / (T.clash - T.fire));
        aimBeam(b, mouth, mouth.clone().lerp(meet, reach), (big ? 3.1 : 2.5) * (1 + 0.15 * Math.sin(t * 40)), camera);
        bu.t.value = t; bu.power.value = 0.9 + push * 0.5;
      }
      // glow while charging and firing
      const gl = R.glow[i];
      gl.visible = t > T.charge && t < T.impact;
      gl.position.copy(mouth); gl.material.color.set(f.l.main);
      gl.scale.setScalar((firing ? 2.6 : 3.4 * charge) * (1 + 0.1 * Math.sin(t * 35)));
      f.mouth = mouth;
      if (f.ko && t > T.faint + 0.1 && t < T.faint + 0.85) for (let n = 0; n < 4; n++) R.fx[i].add({ x: s.root.position.x + rand(-1.3, 1.3), y: rand(0.3, s.tall * 0.9), z: 0.2, vx: rand(-0.6, 0.6), vy: rand(1.5, 4), vz: rand(0, 1), life: rand(0.5, 1), size: rand(0.2, 0.5), color: f.l.colors[n % 3], spin: 4 });
    });

    // streams of particles
    emit += dt;
    while (emit > 0.016) {
      emit -= 0.016;
      F.forEach((f, i) => {
        const m = f.mouth;
        if (t > T.charge && t < T.fire) for (let n = 0; n < 3; n++) {
          const o = V(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize().multiplyScalar(rand(2, 3.4));
          R.fx[i].add({ x: m.x + o.x, y: Math.max(0.2, m.y + o.y), z: m.z + o.z, vx: -o.x / 0.4, vy: -o.y / 0.4, vz: -o.z / 0.4, life: 0.38, size: rand(0.2, 0.5), color: f.l.colors[n], spin: 5 });
        }
        if (firing) {
          const go = 0.3, q = t * 26 + i * 3;
          for (let n = 0; n < 3; n++) { const r = 0.55, a = q + n * 2.1; R.fx[i].add({ x: m.x, y: m.y + Math.sin(a) * r, z: m.z + Math.cos(a) * r, vx: (meet.x - m.x) / go, vy: (meet.y - m.y) / go, vz: 0, life: go, size: rand(0.5, 1), color: f.l.colors[1 + (n % 2)], alpha: 0.6, spin: 9 }); }
          if (t > T.clash) for (let n = 0; n < 4; n++) { const a = rand(0, 6.28), v = rand(4, 11); R.fx[i].add({ x: meet.x, y: meet.y, z: 0, vx: f.dir * -rand(1, 5), vy: Math.sin(a) * v, vz: Math.cos(a) * v, life: rand(0.25, 0.6), size: rand(0.25, 0.7), color: f.l.colors[n % 3], alpha: 0.65, gravity: -9, spin: 9 }); }
        }
      });
    }
    for (const p of R.fx) p.step(sdt);

    // the clash and the blast
    const core = R.glow[2];
    core.visible = (firing && t > T.clash) || (after > 0 && after < 0.5);
    core.position.copy(meet); core.material.color.set(F[0].l.bright).lerp(new THREE.Color(F[1].l.bright), 0.5);
    core.scale.setScalar(after > 0 ? 6 + 18 * ease(after / 0.3) : (2 + 2.6 * push) * (1 + 0.18 * Math.sin(t * 50)));
    core.material.opacity = after > 0 ? (calm ? 0.3 : 0.7) * Math.max(0, 1 - after / 0.35) : 0.8;
    R.rings.forEach((r, i) => {
      const k = (after - i * 0.1) / 0.8;
      r.visible = k > 0 && k < 1;
      if (r.visible) { r.scale.setScalar(1 + ease(k) * (17 - i * 4)); r.material.opacity = (1 - k) * 0.9; r.material.color.set([F[0].l.bright, '#ffffff', F[1].l.bright][i]); r.position.y = 0.08 + i * 0.5; }
    });
    R.rocks.visible = after > 0;
    if (after > 0) {
      rocks.forEach((k, i) => {
        k.v.y -= 20 * sdt; k.p.addScaledVector(k.v, sdt);
        if (k.p.y < 0.12) { k.p.y = 0.12; k.v.multiplyScalar(0.4); k.v.y *= -0.6; }
        dummy.position.copy(k.p); dummy.rotation.set(k.p.x * 2, k.p.y * 2, k.p.z * 2); dummy.scale.setScalar(k.s); dummy.updateMatrix(); R.rocks.setMatrixAt(i, dummy.matrix);
      });
      R.rocks.instanceMatrix.needsUpdate = true;
    }

    // numbers and words
    const bars = calm || t < T.charge || t >= T.fire;
    if (bars) F.forEach((f, i) => plate(g, W, H, f, i, f.from + (f.to - f.from) * ease(after / 0.6)));
    if (after > 0 && t < T.faint) F.forEach((f) => {
      const k = after / 0.2, pop = k < 1 ? 0.4 + 1.1 * k : Math.max(1, 1.5 - (k - 1) * 0.5), px = Math.min(W * 0.2, H * 0.15);
      const [x, y] = project(f.home.clone().setY(3.2 + Math.min(after, 0.8)), W, H);
      const edge = wide ? 0.15 : 0.27, cx = clamp(x, W * edge, W * (1 - edge));
      g.globalAlpha = clamp((T.faint - t) / 0.15);
      label(g, `-${f.hurt}`, cx, y, px * pop, '#fff', 'center', W * 0.45);
      if (k > 1) label(g, f.note, cx, y + px * 0.75, px * 0.36, '#ffcb3d', 'center', W * 0.4);
      g.globalAlpha = 1;
    });
    const [words, from] = anyKo && t >= T.faint ? [downLine, T.faint] : t >= T.impact ? [typeLine, T.impact] : t >= T.fire ? [line, T.fire] : t >= 1.1 ? [opp.name + '!', 1.1] : t >= T.charge ? [me.name + '!', T.charge] : ['', 0];
    if (words) label(g, words, W / 2, H * (wide ? 0.88 : 0.84), Math.min(W * 0.095, 62) * (1 + 0.8 * (1 - ease((t - from) / 0.18))), '#ffcb3d', 'center', W * 0.92);
    // film bars for the close-ups
    if (!bars) { g.fillStyle = '#000'; const h = H * 0.07; g.fillRect(0, 0, W, h); g.fillRect(0, H - h, W, h); }
  }).finally(() => hudCanvas.removeEventListener('pointerdown', skip));
}

/* ---------- victory ---------- */
// The whole team celebrates until stop3d() is called.
// star: { img, art, look, name }, team: the other cards in the same shape
export function playVictory3d(hudCanvas, { star, team, note }) {
  const calm = calmMode(), { camera } = R;
  R.stop?.(); reset();
  const l = lookOf(star.look), gold = [new THREE.Color('#ffe9a0'), new THREE.Color('#ffc42e'), new THREE.Color('#ffffff')];
  paintField(l, l);
  R.arena.uniforms.gold.value = 1;
  R.rays.visible = true;
  const S = R.stand[0];
  dress(S, star, false, innerWidth > innerHeight ? 4.7 : 5.4);
  S.uniforms.burn.value.set(l.bright);
  const wideNow = innerWidth > innerHeight;
  const pals = team.slice(0, 9).map((f, i) => {
    const s = R.stand[i + 1], side = i % 2 ? 1 : -1, row = Math.floor(i / 2);
    dress(s, f, side < 0, 2.9);
    const home = wideNow ? V(side * (3.1 + row * 1.5), 0, -0.8 - row * 1.1) : V(side * (2.5 + (row % 2) * 0.7), row * 0.9, -1 - row * 1.6);
    return { s, home, beat: rand(0, 1) };
  });
  const paper = ['#ff5b4d', '#ffcb3d', '#58c063', '#4aa3ff', '#ff7ac0', '#ffffff'].map((c) => new THREE.Color(c));
  R.fx[0].mat.uniforms.map.value = R.sparks.flame; R.fx[1].mat.uniforms.map.value = R.sparks.shard; R.fx[2].mat.uniforms.map.value = R.sparks.paper;
  let boom = 0.55, rain = 0, landed = false;
  const LAND = 0.5;
  sound.play('fanfare');

  return run(hudCanvas, (t, dt, g, W, H) => {
    const wide = W > H, back = wide ? 11.5 : 17;
    const q = calm ? 0 : Math.sin(t * 0.45) * 0.5 - 0.35 * (1 - ease(t / 2));
    const near = 1 - 0.45 * (1 - ease(t / 1.1));
    const amp = calm || !landed ? 0 : 0.35 * Math.max(0, 1 - (t - LAND) / 0.4) ** 2;
    camera.position.set(Math.sin(q) * back * near + rand(-amp, amp), (1.6 + (wide ? 1.6 : 2.6) * ease(t / 2.5)) + rand(-amp, amp), Math.cos(q) * back * near);
    camera.lookAt(0, wide ? 3 : 1.7, 0);
    R.rays.rotation.z = calm ? 0 : t * 0.25;
    R.arena.uniforms.pulse.value = 0.7 + 0.3 * Math.sin(t * 6);

    // the star drops in from above
    const fall = clamp(t / LAND), hop = t > LAND + 0.3 && !calm ? Math.abs(Math.sin((t - LAND - 0.3) * 3.4)) * 0.55 : 0;
    const squash = landed ? 1 - 0.22 * Math.max(0, 1 - (t - LAND) / 0.25) : 1;
    S.root.position.set(0, 9 * (1 - fall * fall) + hop, 0.6);
    S.root.rotation.y = Math.atan2(camera.position.x, camera.position.z) * 0.8;
    S.root.scale.set(2 - squash, squash, 1);
    S.uniforms.glow.value = 0.25 + 0.2 * Math.sin(t * 5);
    S.shadow.position.set(0, 0.03, 0.6);
    pals.forEach(({ s, home, beat }, i) => {
      const k = ease((t - 0.8 - i * 0.12) / 0.5), j = calm ? 0 : Math.abs(Math.sin(t * 4.2 + beat * 6)) * 0.7;
      s.root.position.set(home.x + Math.sign(home.x) * 12 * (1 - k), home.y + j * k, home.z);
      s.root.rotation.y = Math.atan2(camera.position.x - home.x, camera.position.z - home.z) * 0.8;
      s.turn.rotation.z = calm ? 0 : Math.sin(t * 4.2 + beat * 6) * 0.07;
      s.root.scale.setScalar(1);
      s.shadow.position.set(s.root.position.x, 0.03, home.z);
    });
    if (!landed && t >= LAND) {
      landed = true;
      sound.play('boom', 0, true);
      R.fx[0].burst(V(0, 0.4, 0.6), 160, 15, gold);
      R.fx[1].burst(V(0, 1.5, 0.6), 110, 13, l.colors);
    }
    R.rings.forEach((r, i) => {
      const k = (t - LAND - i * 0.12) / 0.9;
      r.visible = k > 0 && k < 1;
      if (r.visible) { r.scale.setScalar(1 + ease(k) * 15); r.material.opacity = 1 - k; r.material.color.set('#ffe08a'); r.position.y = 0.08; }
    });
    // fireworks
    if (!calm && t > boom) {
      boom = t + (t < 6 ? rand(0.35, 0.7) : rand(0.9, 1.8));
      const at = V(rand(-9, 9), rand(6, 10.5), rand(-10, -4)), c = paper[Math.floor(rand(0, 5))], white = new THREE.Color('#fff');
      for (let i = 0; i < 90; i++) { const d = V(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize().multiplyScalar(rand(6, 8)); R.fx[0].add({ x: at.x, y: at.y, z: at.z, vx: d.x, vy: d.y, vz: d.z, life: rand(0.9, 1.5), size: rand(0.35, 0.7), color: i % 5 ? c : white, drag: 1.6, gravity: -2.5 }); }
      if (t < 9) sound.play('firework');
    }
    // confetti
    rain += dt;
    while (rain > (calm ? 0.1 : 0.012)) {
      rain -= calm ? 0.1 : 0.012;
      if (t > LAND) R.fx[2].add({ x: rand(-11, 11), y: rand(8, 11), z: rand(-5, 6), vx: rand(-1, 1), vy: -1, vz: rand(-1, 1), life: rand(3, 4.5), size: rand(0.22, 0.42), color: paper[Math.floor(rand(0, 6))], gravity: -1.6, drag: 0.6, spin: rand(-9, 9) });
    }
    for (const p of R.fx) p.step(dt);

    // VICTORY! one letter at a time
    const word = 'VICTORY!', px = Math.min(W * 0.19, H * 0.17, 130);
    g.font = `${px}px Jua, sans-serif`;
    const gap = px * 0.03, widths = [...word].map((c) => g.measureText(c).width + gap), total = widths.reduce((a, b) => a + b);
    let x = W / 2 - total / 2;
    [...word].forEach((c, i) => {
      const k = (t - 0.6 - i * 0.07) / 0.22, w = widths[i];
      if (k > 0) {
        const wave = calm ? 0 : Math.sin(t * 4 - i * 0.55) * px * 0.06, size = px * (k < 1 ? 2.6 - 1.6 * ease(k) : 1);
        g.globalAlpha = clamp(k * 2);
        label(g, c, x + w / 2, H * (wide ? 0.14 : 0.13) + wave, size, (Math.floor(t * 6) - i) % 12 === 0 ? '#ffffff' : '#ffcb3d');
        g.globalAlpha = 1;
      }
      x += w;
    });
    if (t > 1.5) label(g, note, W / 2, H * (wide ? 0.14 : 0.13) + px * 0.78, Math.min(W * 0.055, 30), '#fff6dd', 'center', W * 0.9);
  });
}
