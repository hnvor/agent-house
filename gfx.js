// Picture: scene, room light, textures, sky, post-processing
import * as THREE from 'three';
import { EffectComposer } from './lib/addons/postprocessing/EffectComposer.js';
import { RenderPass } from './lib/addons/postprocessing/RenderPass.js';
import { GTAOPass } from './lib/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from './lib/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from './lib/addons/postprocessing/OutputPass.js';
import { SMAAPass } from './lib/addons/postprocessing/SMAAPass.js';
export { THREE };

// ---------- grid: columns left and right of the lift, floors up and down ----------
export const RW = 10.4,
  LH = 4.9,
  SHAFT = 3.4,
  DEPTH = 5,
  ROOMH = 4.3,
  COLS = 4,
  TOP = 3,
  BOTTOM = -9;
export const cx = c => (c === 0 ? 0 : Math.sign(c) * (SHAFT / 2 + (Math.abs(c) - 0.5) * RW)),
  fy = l => l * LH;
export const colAt = x => (Math.abs(x) < SHAFT / 2 ? 0 : Math.sign(x) * Math.ceil((Math.abs(x) - SHAFT / 2) / RW)),
  lvlAt = y => Math.floor((y + 0.3) / LH);

export const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.02;
export const scene = new THREE.Scene(),
  camera = new THREE.PerspectiveCamera(24, 1, 5, 400);

// Room light is computed in the shader: each cell has one ceiling lamp whose colour lives in a tiny texture. The cost is the same however many rooms you build
const TW = COLS * 2 + 1,
  TH = TOP - BOTTOM + 1,
  data = new Float32Array(TW * TH * 4),
  lampTex = new THREE.DataTexture(data, TW, TH, THREE.RGBAFormat, THREE.FloatType);
lampTex.magFilter = lampTex.minFilter = THREE.NearestFilter;
lampTex.needsUpdate = true;
export const U = {
  uLamp: { value: lampTex },
  uSun: { value: new THREE.Color(1, 1, 1) },
  uIn: { value: new THREE.Color(0.5, 0.47, 0.44) },
  uTime: { value: 0 },
};
export function lamp(c, l, r, g, b) {
  const i = ((l - BOTTOM) * TW + c + COLS) * 4;
  if (i < 0 || i >= data.length) return;
  data[i] = r;
  data[i + 1] = g;
  data[i + 2] = b;
  data[i + 3] = r + g + b > 0 ? 1 : 0;
  lampTex.needsUpdate = true;
}
export function room(c, l, on) {
  data[((l - BOTTOM) * TW + c + COLS) * 4 + 3] = on ? 1 : 0;
  lampTex.needsUpdate = true;
}

const VERT = `#include <project_vertex>
 vec4 hp = vec4(transformed, 1.); 
 #ifdef USE_INSTANCING
  hp = instanceMatrix * hp;
 #endif
 vHP = (modelMatrix * hp).xyz;`;
const FRAG = `#include <lights_fragment_end>
 { vec3 wn = inverseTransformDirection(normal, viewMatrix), q = vHP + wn * .25;
   float ax = abs(q.x), col = ax < ${(SHAFT / 2).toFixed(2)} ? 0. : sign(q.x) * ceil((ax - ${(SHAFT / 2).toFixed(2)}) / ${RW.toFixed(2)}), lv = floor((q.y + .05) / ${LH.toFixed(2)});
   vec4 lp = vec4(0.); if (abs(col) <= ${COLS}. && lv <= ${TOP}. && lv >= ${BOTTOM}. && q.z < ${(DEPTH + 0.12).toFixed(2)} && q.z > -.3) lp = texelFetch(uLamp, ivec2(int(col) + ${COLS}, int(lv) - (${BOTTOM})), 0);
   float inside = lp.a; vec3 key = mix(uSun, uIn, inside); reflectedLight.directDiffuse *= key; reflectedLight.directSpecular *= key; reflectedLight.indirectDiffuse *= mix(uSun * .9 + .1, vec3(.32, .32, .4), inside);
   if (inside > .5) {
     float hw = col == 0. ? ${(SHAFT / 2).toFixed(2)} : ${(RW / 2).toFixed(2)}, mx = col == 0. ? 0. : sign(col) * (${(SHAFT / 2).toFixed(2)} + (abs(col) - .5) * ${RW.toFixed(2)});
     vec3 r = vec3(vHP.x - mx, vHP.y - lv * ${LH.toFixed(2)}, vHP.z);
     float d2x = max(abs(r.x) - hw * .35, 0.); vec3 L = vec3(-sign(r.x) * d2x, 3.75 - r.y, 2.7 - r.z); float dist = length(L); L /= dist;
     float nl = max(dot(wn, L) * .72 + .28, 0.), fall = 1. / (1. + dist * dist * .085);
     // soft shadow in corners and near the floor
     float ao = 1.; ao *= mix(1., .55, exp(-max(r.y, 0.) * 2.2) * (1. - abs(wn.y))); ao *= mix(1., .55, exp(-max(${ROOMH.toFixed(2)} - r.y, 0.) * 1.6) * (1. - abs(wn.y)));
     ao *= mix(1., .5, exp(-max(r.z, 0.) * 1.8) * (1. - abs(wn.z))); ao *= mix(1., .55, exp(-max(hw - .2 - abs(r.x), 0.) * 1.5) * (1. - abs(wn.x)));
     vec3 li = lp.rgb * (nl * fall * 1.75 + .13) * ao; reflectedLight.indirectDiffuse += li * diffuseColor.rgb;
     vec3 V = normalize(cameraPosition - vHP), H = normalize(L + V); reflectedLight.indirectSpecular += lp.rgb * pow(max(dot(wn, H), 0.), 28.) * .35 * (1. - roughnessFactor) * ao;
   } }`;
THREE.MeshStandardMaterial.prototype.onBeforeCompile = function (s) {
  Object.assign(s.uniforms, U);
  s.vertexShader = s.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vHP;')
    .replace('#include <project_vertex>', VERT);
  s.fragmentShader = s.fragmentShader
    .replace(
      '#include <common>',
      '#include <common>\nvarying vec3 vHP; uniform sampler2D uLamp; uniform vec3 uSun, uIn; uniform float uTime;',
    )
    .replace('#include <lights_fragment_end>', FRAG);
};
export const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...o });

// ---------- sun and sky ----------
const sun = new THREE.DirectionalLight('#fff', 3.1);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.05;
sun.shadow.radius = 3;
scene.add(sun, sun.target);
const hemi = new THREE.HemisphereLight('#cfe4ff', '#7a6a58', 1.5);
scene.add(hemi);
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  depthWrite: false,
  fog: false,
  uniforms: {
    top: { value: new THREE.Color() },
    mid: { value: new THREE.Color() },
    low: { value: new THREE.Color() },
    night: { value: 0 },
    t: U.uTime,
  },
  vertexShader:
    'varying vec3 p; void main(){ p = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
  fragmentShader: `varying vec3 p; uniform vec3 top, mid, low; uniform float night, t; float h(vec2 v){ return fract(sin(dot(v, vec2(127.1,311.7))) * 43758.5453); }
   void main(){ vec3 d = normalize(p); float y = clamp(d.y * 3.2, 0., 1.); vec3 c = mix(low, mid, smoothstep(0., .4, y)); c = mix(c, top, smoothstep(.3, 1., y));
    vec2 g = vec2(d.x, d.y) * 260.; vec2 i = floor(g), f = fract(g) - .5; float s = h(i); if (s > .985) c += night * smoothstep(.28, 0., length(f)) * (.5 + .5 * sin(t * 1.5 + s * 900.)) * 1.3;
    gl_FragColor = vec4(c, 1.);
   }`,
});
const sky = new THREE.Mesh(new THREE.SphereGeometry(330, 32, 20), skyMat);
scene.add(sky);
const disc = new THREE.Mesh(
  new THREE.CircleGeometry(7, 48),
  new THREE.MeshBasicMaterial({ color: '#fff3c4', fog: false, toneMapped: false }),
);
scene.add(disc);
scene.fog = new THREE.Fog('#bcd8e8', 70, 330);
const KEYS = [
  // hour, top, middle, bottom, light, strength
  [0, '#0b1030', '#1b2454', '#3a3c70', '#8fa5e8', 0.3],
  [5, '#16204e', '#3d4180', '#a5708a', '#a9b0ea', 0.36],
  [7, '#4d86c9', '#e9b49a', '#ffd9a0', '#ffcf9a', 0.85],
  [10, '#3f8fd8', '#8cc8ee', '#dff1f2', '#fff4e2', 1.05],
  [16, '#3f8bd2', '#93c6e8', '#f1ead2', '#fff0d6', 1.05],
  [18.5, '#3b4f9c', '#e58a72', '#ffc476', '#ffb27a', 0.8],
  [20.5, '#141b48', '#3b3a78', '#8a5a86', '#9aa2e4', 0.38],
  [24, '#0b1030', '#1b2454', '#3a3c70', '#8fa5e8', 0.3],
].map(k => [k[0], ...k.slice(1, 5).map(c => new THREE.Color(c)), k[5]]);
export function clock(h) {
  let i = KEYS.findIndex(k => k[0] > h);
  if (i < 1) i = 1;
  const a = KEYS[i - 1],
    b = KEYS[i],
    t = (h - a[0]) / (b[0] - a[0]),
    m = n => a[n].clone().lerp(b[n], t),
    u = skyMat.uniforms;
  u.top.value.copy(m(1));
  u.mid.value.copy(m(2));
  u.low.value.copy(m(3));
  const p = a[5] + (b[5] - a[5]) * t;
  U.uSun.value.copy(m(4)).multiplyScalar(p);
  scene.fog.color.copy(m(3)).lerp(m(2), 0.4);
  const n = (u.night.value = THREE.MathUtils.clamp((0.62 - p) / 0.25, 0, 1));
  const day = h > 6 && h < 19.5,
    k = day ? (h - 6) / 13.5 : ((h + 4.5) % 24) / 10.5;
  disc.position.set(-95 + 190 * k, 22 + Math.sin(k * Math.PI) * 42, -210);
  disc.material.color.set(day ? '#fff0b8' : '#dfe6ff');
  disc.scale.setScalar(day ? 1 : 0.7);
  return n;
}

// ---------- textures drawn on canvas ----------
export const rng = s => () => (
  (s = (Math.imul(s ^ (s >>> 15), 2246822507) + 0x6d2b79f5) | 0),
  ((s ^ (s >>> 14)) >>> 0) / 4294967296
);
export function tex(w, h, draw, rx = 1, ry = 1) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h, rng(w * 7 + h));
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
const mix = (hex, k) => {
  const c = new THREE.Color(hex);
  return '#' + (k > 0 ? c.lerp(new THREE.Color('#fff'), k) : c.lerp(new THREE.Color('#000'), -k)).getHexString();
};
export const WALLS = [
  // wallpaper: name, colour, pattern
  ['Coral', '#d98a78', 'plain'],
  ['Sea', '#4f98a0', 'panel'],
  ['Mustard', '#d6a348', 'stripe'],
  ['Lilac', '#8d79bd', 'plain'],
  ['Mint', '#86b896', 'dots'],
  ['Sky', '#6f9fd0', 'stripe'],
  ['Brick', '#b0614c', 'brick'],
  ['Planks', '#a8764a', 'wood'],
  ['White tile', '#dfe6e4', 'tile'],
  ['Graphite', '#4b5068', 'panel'],
  ['Rose', '#d68fa8', 'dots'],
  ['Concrete', '#9a9a98', 'plain'],
];
export const FLOORS = [
  ['Oak', '#b27a4a', 'wood'],
  ['Walnut', '#7c4f35', 'wood'],
  ['Tile', '#d9d2c4', 'tile'],
  ['Checkers', '#e8e2d6', 'check'],
  ['Carpet', '#5b6f94', 'plain'],
  ['Earth', '#6d4a34', 'plain'],
  ['Concrete', '#8d8f94', 'tile'],
  ['Light', '#d8b083', 'wood'],
];
const cache = {};
export function surface(list, n, floor) {
  const key = (floor ? 'f' : 'w') + n;
  if (cache[key]) return cache[key];
  const [, col, pat] = list[n] ?? list[0];
  const t = tex(512, 512, (g, w, h, r) => {
    g.fillStyle = col;
    g.fillRect(0, 0, w, h);
    const line = (x, y, a, b, c) => {
      g.fillStyle = c;
      g.fillRect(x, y, a, b);
    };
    if (pat === 'stripe') for (let i = 0; i < 8; i++) line(i * 64, 0, 32, h, mix(col, 0.13));
    if (pat === 'dots')
      for (let y = 0; y < 8; y++)
        for (let x = 0; x < 8; x++) {
          g.fillStyle = mix(col, 0.28);
          g.beginPath();
          g.arc(x * 64 + (y % 2 ? 32 : 0) + 16, y * 64 + 32, 7, 0, 7);
          g.fill();
        }
    if (pat === 'panel')
      for (let i = 0; i < 4; i++) {
        line(i * 128, 0, 5, h, mix(col, -0.3));
        line(i * 128 + 5, 0, 4, h, mix(col, 0.22));
      }
    if (pat === 'brick')
      for (let y = 0; y < 12; y++)
        for (let x = -1; x < 6; x++) {
          g.fillStyle = mix(col, r() * 0.24 - 0.14);
          g.beginPath();
          g.roundRect(x * 86 + (y % 2 ? 43 : 0) + 3, y * 42.7 + 3, 80, 37, 5);
          g.fill();
        }
    if (pat === 'tile')
      for (let y = 0; y < 8; y++)
        for (let x = 0; x < 8; x++) {
          g.fillStyle = mix(col, r() * 0.1 - 0.05);
          g.beginPath();
          g.roundRect(x * 64 + 2, y * 64 + 2, 60, 60, 6);
          g.fill();
          g.strokeStyle = mix(col, -0.18);
          g.lineWidth = 2;
          g.stroke();
        }
    if (pat === 'check')
      for (let y = 0; y < 8; y++)
        for (let x = 0; x < 8; x++) line(x * 64, y * 64, 64, 64, (x + y) % 2 ? '#3d4256' : col);
    if (pat === 'wood')
      for (let y = 0; y < 8; y++) {
        const c = mix(col, r() * 0.2 - 0.1);
        line(0, y * 64, w, 64, c);
        for (let k = 0; k < 9; k++) {
          g.globalAlpha = 0.13;
          line(r() * w, y * 64 + r() * 60, 60 + r() * 220, 2, '#2a160a');
          g.globalAlpha = 1;
        }
        line(0, y * 64, w, 3, mix(col, -0.42));
        line((y * 197) % w, y * 64, 3, 64, mix(col, -0.42));
      }
    for (let i = 0; i < 2600; i++) {
      g.globalAlpha = 0.035;
      line(r() * w, r() * h, 2 + r() * 3, 2, r() < 0.5 ? '#000' : '#fff');
    }
    g.globalAlpha = 1;
  });
  return (cache[key] = t);
}

// rock: layers change colour with depth, stones and roots give relief
export const dirtMat = std('#fff', {
  roughness: 0.96,
  vertexColors: true,
  map: tex(1024, 1024, (g, w, h, r) => {
    g.fillStyle = '#b9b0aa';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) {
      const x = r() * w,
        y = r() * h,
        s = 10 + r() * 60;
      g.globalAlpha = 0.09;
      g.fillStyle = r() < 0.5 ? '#5a4a42' : '#fff';
      for (const ox of [0, -w, w]) {
        g.beginPath();
        g.ellipse(x + ox, y, s, s * 0.4, r() * 0.5 - 0.25, 0, 7);
        g.fill();
      }
    }
    for (let i = 0; i < 260; i++) {
      const x = r() * w,
        y = r() * h,
        s = 4 + r() * 15;
      g.globalAlpha = 0.55;
      g.fillStyle = '#6e625c';
      g.beginPath();
      g.ellipse(x + 2, y + 4, s, s * 0.72, r(), 0, 7);
      g.fill();
      g.globalAlpha = 0.9;
      g.fillStyle = mix('#c9bfb6', r() * 0.3 - 0.2);
      g.beginPath();
      g.ellipse(x, y, s, s * 0.7, r(), 0, 7);
      g.fill();
    }
    g.globalAlpha = 1;
  }),
});
const LAYERS = [
  [1, '#b98556'],
  [-4, '#b57d58'],
  [-11, '#a86f62'],
  [-20, '#8b6a82'],
  [-30, '#6a6596'],
  [-48, '#4a5488'],
].map(([y, c]) => [y, new THREE.Color(c)]);
export function layer(y) {
  for (let i = 1; i < LAYERS.length; i++)
    if (y > LAYERS[i][0]) {
      const a = LAYERS[i - 1],
        b = LAYERS[i];
      return b[1].clone().lerp(a[1], Math.min(1, (y - b[0]) / (a[0] - b[0])));
    }
  return LAYERS.at(-1)[1].clone();
}
export function dirtGeo(x0, x1, y0, y1, step = 1.3) {
  // a bumpy wall in world coordinates, so neighbouring chunks meet without a seam
  const nx = Math.max(1, Math.round((x1 - x0) / step)),
    ny = Math.max(1, Math.round((y1 - y0) / step)),
    g = new THREE.PlaneGeometry(x1 - x0, y1 - y0, nx, ny),
    p = g.attributes.position,
    col = [],
    uv = g.attributes.uv;
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, DEPTH);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      edge = Math.min(x - x0, x1 - x, y - y0, y1 - y) < 0.01,
      n = Math.sin(x * 1.7 + y * 0.9) * Math.cos(y * 2.1 - x * 0.6) + Math.sin(x * 0.7 + 3) * 0.6;
    p.setZ(i, DEPTH + (edge ? 0 : n * 0.16));
    const c = layer(y).multiplyScalar(1 + n * 0.05);
    col.push(c.r, c.g, c.b);
    uv.setXY(i, x / 11, y / 11);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

// ---------- camera and output ----------
export const view = { x: 0, y: 1, d: 58, tx: 0, ty: 1, td: 58, h: 0 };
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType })),
  gtao = new GTAOPass(scene, camera, 4, 4),
  bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.26, 0.5, 1);
gtao.updateGtaoMaterial({ radius: 0.55, distanceExponent: 1.4, thickness: 1.2, scale: 1.1, samples: 12 });
gtao.blendIntensity = 0.85;
composer.addPass(new RenderPass(scene, camera));
composer.addPass(gtao);
composer.addPass(bloom);
composer.addPass(new OutputPass());
composer.addPass(new SMAAPass());
const fullAo = gtao.setSize.bind(gtao);
gtao.setSize = (w, h) => fullAo(Math.ceil(w / 2), Math.ceil(h / 2));
renderer.shadowMap.autoUpdate = false;
let odd = 0; // ambient occlusion at half size, shadows every other frame
export const quality = { ao: true, ratio: 1.5 };
export function resize(w, h) {
  const r = Math.min(devicePixelRatio || 1, quality.ratio);
  renderer.setPixelRatio(r);
  renderer.setSize(w, h, false);
  composer.setPixelRatio(r);
  composer.setSize(w, h);
  gtao.enabled = quality.ao;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
export function frame(dt) {
  const k = 1 - Math.exp(-dt * 9);
  view.x += (view.tx - view.x) * k;
  view.y += (view.ty - view.y) * k;
  view.d += (view.td - view.d) * k;
  U.uTime.value += dt;
  camera.position.set(view.x, view.y + view.d * 0.055 + 0.5, DEPTH + view.d);
  camera.lookAt(view.x, view.y, DEPTH - 1);
  sky.position.set(camera.position.x, 0, 0);
  const w = view.walk,
    fov = w ? 70 : 24;
  if (camera.fov !== fov) {
    camera.fov = fov;
    camera.near = w ? 0.08 : 5;
    camera.updateProjectionMatrix();
  }
  if (w) {
    camera.position.copy(w.p);
    camera.rotation.set(w.pitch, w.yaw, 0, 'YXZ');
  }
  const s = Math.max(14, view.d * 0.5) * Math.max(1, camera.aspect * 0.62),
    st = s / 40;
  const sx = Math.round(view.x / st) * st,
    sy = Math.round(view.y / st) * st;
  sun.target.position.set(sx, sy, 0);
  sun.position.set(sx - 17, sy + 27, 44);
  const c = sun.shadow.camera;
  if (Math.abs(c.right - s) > 0.5) {
    c.left = c.bottom = -s;
    c.right = c.top = s;
    c.near = 5;
    c.far = 120;
    c.updateProjectionMatrix();
  }
  if (dt === 0 || odd++ % 2 === 0) renderer.shadowMap.needsUpdate = true;
  composer.render(dt);
}
