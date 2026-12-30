// The house: rooms, digging, items, farm, kitchen. Staff and conversations are in chat.js
import {
  THREE,
  scene,
  camera,
  renderer,
  view,
  quality,
  U,
  RW,
  LH,
  SHAFT,
  DEPTH,
  ROOMH,
  COLS,
  TOP,
  BOTTOM,
  cx,
  fy,
  colAt,
  lvlAt,
  lamp,
  room as inside,
  std,
  tex,
  rng,
  surface,
  WALLS,
  FLOORS,
  dirtMat,
  dirtGeo,
  layer,
  clock,
  resize,
  frame,
} from './gfx.js';
import {
  CAT,
  ITEM,
  FILES,
  PEOPLE,
  DOGS,
  CHICKEN,
  CROPS,
  DISHES,
  GOODS,
  preload,
  model,
  crop,
  rbox,
  cyl,
  mat,
  glow,
  makeTree,
} from './items.js';
import { Actor } from './people.js';
import { glue, unglue, flushGlue, fuse } from './batch.js';
import { startChat } from './chat.js';
import { walk, walking, stride, click, center, seen, near } from './walk.js';
let pip = null;
export const $ = s => document.querySelector(s) ?? pip?.document.querySelector(s),
  el = (t, cls, text) => {
    const e = document.createElement(t);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
const R = Math.random,
  clamp = THREE.MathUtils.clamp,
  key = (c, l) => c + ',' + l,
  params = new URLSearchParams(location.search),
  stage = $('#stage'),
  now = () => Date.now();
stage.prepend(renderer.domElement);
const cv = renderer.domElement;

// ---------- sound ----------
let ac = null,
  muted = localStorage.getItem('house-mute') === '1';
const audio = () => {
  ac ??= new AudioContext();
  if (ac.state === 'suspended') ac.resume();
  return ac;
};
export function note(f, t = 0, v = 0.05, d = 0.15, type = 'triangle') {
  if (muted || !navigator.userActivation?.hasBeenActive) return;
  const a = audio(),
    o = a.createOscillator(),
    g = a.createGain(),
    s = a.currentTime + t;
  o.type = type;
  o.frequency.value = f;
  g.gain.setValueAtTime(0, s);
  g.gain.linearRampToValueAtTime(v, s + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, s + d);
  o.connect(g).connect(a.destination);
  o.start(s);
  o.stop(s + d + 0.02);
}
export function thud(f = 500, v = 0.16, d = 0.12) {
  if (muted || !navigator.userActivation?.hasBeenActive) return;
  const a = audio(),
    b = a.createBuffer(1, a.sampleRate * d, a.sampleRate),
    x = b.getChannelData(0);
  for (let i = 0; i < x.length; i++) x[i] = (R() * 2 - 1) * (1 - i / x.length) ** 2;
  const s = a.createBufferSource(),
    q = a.createBiquadFilter(),
    g = a.createGain();
  q.type = 'lowpass';
  q.frequency.value = f;
  g.gain.value = v;
  s.buffer = b;
  s.connect(q).connect(g).connect(a.destination);
  s.start();
}
export const coinSound = () => {
  note(988, 0, 0.05, 0.08, 'square');
  note(1319, 0.07, 0.05, 0.25, 'square');
};
const CH = [
  [220, 261.6, 329.6, 392],
  [174.6, 220, 261.6, 329.6],
  [261.6, 329.6, 392, 493.9],
  [196, 246.9, 293.7, 349.2],
];
let bar = 0; // radio: a quiet endless tune
setInterval(() => {
  if (muted || window.listening || !S?.items.some(i => i.k === 'radio' && i.d?.on)) return;
  const c = CH[bar++ % 4];
  c.forEach((f, i) => note(f, i * 0.03, 0.022, 2.6, 'sine'));
  note(c[0] / 2, 0, 0.05, 1.1, 'sine');
  note(c[0] / 2, 1.5, 0.04, 0.8, 'sine');
  for (let i = 0; i < 5; i++) if (R() < 0.6) note(c[Math.floor(R() * 4)] * 2, 0.35 * i + (i % 2) * 0.06, 0.018, 0.7);
  for (let i = 0; i < 4; i++)
    setTimeout(() => thud(i % 2 ? 5200 : 160, i % 2 ? 0.018 : 0.09, i % 2 ? 0.06 : 0.14), i * 700);
}, 2800);

// ---------- state ----------
export let S = null;
let saveTimer = 0,
  closed = false;
const push = () =>
  fetch('/save', { method: 'POST', headers: { 'x-office': '1' }, body: JSON.stringify(S) }).catch(() => {});
export const flush = () => {
  clearTimeout(saveTimer);
  if (!closed && !params.has('demo')) return push();
};
export const save = () => {
  clearTimeout(saveTimer);
  if (!closed && !params.has('demo')) saveTimer = setTimeout(push, 600);
};
export const shut = () => {
  closed = true;
  clearTimeout(saveTimer);
};
export const uid = () => Math.random().toString(36).slice(2, 12);
function fresh() {
  // the first house: four desks, kitchen, living room, yard
  const it = (k, c, l, x, z, r = 0, o = {}) => ({ id: uid(), k, c, l, x: cx(c) + x, z, r, y: 0, ...o }),
    W = (k, c, l, x, y) => it(k, c, l, x, 0, 0, { y }),
    old = m => now() - m * 60000;
  const s = {
    v: 1,
    coins: 120,
    inv: { carrot: 2, egg: 2 },
    rooms: {},
    dug: {},
    staff: [],
    orders: [],
    items: [
      it('desk1', -1, 0, -0.6, 1.7),
      W('board', -1, 0, -2.9, 2.5),
      W('shelfb', -1, 0, 2.4, 2.5),
      it('plant1', -1, 0, 4, 1),
      it('rug3', -1, 0, 0.1, 2.4),
      it('cab', -1, 0, 3, 0.75),
      W('pic3', -1, 0, 0.1, 2.8),
      it('desk2', 1, 0, 0.2, 1.7),
      W('pic1', 1, 0, -2.9, 2.6),
      W('shelfs', 1, 0, 2.8, 2.6),
      it('lampf', 1, 0, 4, 1),
      it('rug1', 1, 0, 0.2, 2.5),
      it('arm', 1, 0, -3.2, 1.3, 0.5),
      it('plant2', 1, 0, 2.9, 0.9),
      it('desk3', 1, 1, 0.2, 1.7),
      it('rack', 1, 1, 3.8, 0.8),
      it('rack', 1, 1, 2.4, 0.8),
      W('tv', 1, 1, -2.6, 2.6),
      it('rug2', 1, 1, 0, 2.4),
      it('cact', 1, 1, -4, 0.9),
      W('shelfs', 1, 1, 0.3, 2.8),
      it('desk1', -1, 1, -0.4, 1.7),
      it('fire', -1, 1, 3.1, 0.75),
      W('window', -1, 1, -2.7, 2.5),
      it('rug3', -1, 1, 0, 2.4),
      W('pic2', -1, 1, 0.3, 2.7),
      it('plant2', -1, 1, -4.1, 1),
      it('stove', 1, -1, -0.6, 1.2),
      it('count', 1, -1, 1.4, 1),
      it('sink', 1, -1, 3.4, 1),
      it('fridge', 1, -1, -3.6, 0.95),
      W('hood', 1, -1, -0.6, 2.95),
      W('kcab', 1, -1, 1.5, 3.05),
      W('kcab', 1, -1, 3.5, 3.05),
      it('couch', -1, -1, -1.6, 1.1),
      it('low', -1, -1, -1.6, 2.7),
      it('tank', -1, -1, 2.4, 0.8),
      W('neon2', -1, -1, -1.6, 2.7),
      it('radio', -1, -1, -1.2, 2.7, 0.3, { y: 0.52, d: { on: false } }),
      it('lampf', -1, -1, 0.5, 0.8),
      it('rug2', -1, -1, -1.5, 2.6),
      it('plant1', -1, -1, 4.1, 1.1),
      it('plot', 2, 0, -2.4, 3.6, 0, { d: { crop: 'carrot', t: old(2) } }),
      it('plot', 2, 0, 1.1, 3.6, 0, { d: { crop: 'tomato', t: old(2.4) } }),
      it('plot', 2, 0, -2.4, 1.4, 0, { d: { crop: 'lettuce', t: old(1) } }),
      it('plot', 2, 0, 1.1, 1.4),
      it('tree1', 2, 0, 4.4, 1.2),
      it('fence', 3, 0, -3.6, 0.5),
      it('coop', -2, 0, 1.4, 1.5, 0, { d: { t: old(3) } }),
      it('flow', -2, 0, -1.7, 1.1),
      it('bench', -2, 0, -4.2, 1.7),
      it('lant', -3, 0, 3.4, 2.4),
      it('tree0', -3, 0, 0.6, 1.4),
      it('tree2', -3, 0, -3, 1),
    ],
  };
  for (const [k, w, f] of [
    ['-1,0', 1, 0],
    ['1,0', 0, 7],
    ['1,1', 9, 4],
    ['-1,1', 3, 1],
    ['1,-1', 8, 3],
    ['-1,-1', 6, 1],
  ])
    s.rooms[k] = { w, f, t: 0 };
  [
    ['Anya', 'designer: interfaces and pages', 'Design', 5, 9],
    ['Max', 'programmer: writes and fixes code', 'Engineering', 1, 14],
    ['Leo', 'researcher: finds and checks information', 'Research', 2, 2],
    ['Mira', 'marketer: copy and promotion', 'Marketing', 6, 27],
  ].forEach(([name, role, dept, m, look]) =>
    s.staff.push({ id: 'house-' + uid(), name, role, dept, look: m + 7 * (look % 6) }),
  );
  const d = s.items.filter(i => ITEM[i.k]?.desk);
  [1, 2, 0, 3].forEach((n, i) => {
    s.staff[i].desk = d[n].id;
  });
  return s;
}
export const coins = (n, at) => {
  S.coins += n;
  $('#coins').textContent = S.coins;
  if (at && n) pop(at, (n > 0 ? '+' : '') + n);
  save();
};
export const give = (k, n = 1) => {
  S.inv[k] = (S.inv[k] ?? 0) + n;
  if (!S.inv[k]) delete S.inv[k];
  save();
  if (!$('#side').hidden) sideDraw?.();
  badge();
};
const have = need => Object.entries(need).every(([k, n]) => (S.inv[k] ?? 0) >= n),
  take = need => Object.entries(need).forEach(([k, n]) => give(k, -n));
const pay = (n, at) => {
  if (S.coins < n) {
    toast(`You need ${n}, but have ${S.coins}. Sell crops or a dish in the pantry.`);
    return false;
  }
  coins(-n, at);
  return true;
};

// ---------- labels over the scene ----------
const v = new THREE.Vector3();
export const project = p => {
  v.copy(p).project(camera);
  return [
    (v.x * 0.5 + 0.5) * cw,
    (-v.y * 0.5 + 0.5) * ch,
    v.z < 1 && (!walking() || near(p)) && Math.abs(v.x) < 1.15 && Math.abs(v.y) < 1.15,
  ];
};
export function toast(t, ms = 4200) {
  const d = el('div', '', t);
  $('#toast').append(d);
  while ($('#toast').children.length > 3) $('#toast').firstChild.remove();
  setTimeout(() => d.remove(), ms);
}
function pop(p, t) {
  const [x, y] = project(p),
    d = el('div', 'pop', t);
  d.style.left = x + 'px';
  d.style.top = y - 20 + 'px';
  $('#tags')?.append(d);
  setTimeout(() => d.remove(), 1100);
}
const bits = [];
const bitG = new THREE.IcosahedronGeometry(0.16, 0);
export function burst(p, color, n = 9, up = 5) {
  for (let i = 0; i < n; i++) {
    const m = new THREE.Mesh(bitG, color.isMaterial ? color : mat(color));
    m.position.copy(p);
    m.scale.setScalar(0.5 + R());
    m.castShadow = true;
    scene.add(m);
    bits.push({ m, v: new THREE.Vector3((R() - 0.5) * 6, R() * up, 1 + R() * 4), t: 0.8 + R() * 0.5 });
  }
}

// ---------- ground, rooms, roof ----------
const world = new THREE.Group(),
  cells = new Map(),
  dirt = new Map(),
  props = new Map();
scene.add(world);
export const isRoom = (c, l) => !!S.rooms[key(c, l)];
export let shaft = [-2, 1];
const drop = o => {
  unglue(o);
  o.parent?.remove(o);
  o.traverse(m => {
    if (m.isMesh && m.userData.own) m.geometry.dispose();
  });
};
const own = (g, m, x = 0, y = 0, z = 0) => {
  const o = new THREE.Mesh(g, m);
  o.position.set(x, y, z);
  o.castShadow = o.receiveShadow = true;
  o.userData.own = 1;
  return o;
};
const slab = (w, h, d, m, x, y, z) => own(new THREE.BoxGeometry(w, h, d), m, x, y + h / 2, z);
function framing(w, m, c, l) {
  // cutaway frame with rounded corners
  const s = new THREE.Shape(),
    h = LH,
    b = 0.3,
    r = 0.55,
    y0 = -0.3,
    hole = new THREE.Path(),
    x1 = w / 2 - 0.22,
    yt = ROOMH - 0.02;
  s.moveTo(-w / 2, y0);
  s.lineTo(w / 2, y0);
  s.lineTo(w / 2, y0 + h);
  s.lineTo(-w / 2, y0 + h);
  hole.moveTo(-x1, 0);
  hole.lineTo(x1, 0);
  hole.lineTo(x1, yt - r);
  hole.quadraticCurveTo(x1, yt, x1 - r, yt);
  hole.lineTo(-x1 + r, yt);
  hole.quadraticCurveTo(-x1, yt, -x1, yt - r);
  s.holes.push(hole);
  return own(
    new THREE.ExtrudeGeometry(s, {
      depth: 0.26,
      bevelEnabled: true,
      bevelSize: 0.035,
      bevelThickness: 0.04,
      bevelSegments: 2,
    }),
    m,
    0,
    0,
    DEPTH - 0.05,
  );
}
const FRAME = l =>
    l >= 0
      ? mat('#efe3cf', { roughness: 0.6 })
      : mat('#' + layer(fy(l)).lerp(new THREE.Color('#b9bccb'), 0.55).getHexString(), {
          roughness: 0.5,
          metalness: 0.1,
        }),
  coneMat = new THREE.MeshBasicMaterial({
    color: '#ffe6b0',
    transparent: true,
    opacity: 0.04,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
  });
export function holed(w, h, holes) {
  // wall with window openings: [x from the centre, y from the bottom]
  if (!holes.length) return new THREE.PlaneGeometry(w, h);
  const X = w / 2,
    Y = h / 2,
    s = new THREE.Shape(
      [
        [-X, -Y],
        [X, -Y],
        [X, Y],
        [-X, Y],
      ].map(p => new THREE.Vector2(...p)),
    ),
    cut = (v, m) => clamp(v, -m + 0.02, m - 0.02);
  for (const [x, y] of holes) {
    const a = cut(x - 1.12, X),
      b = cut(x + 1.12, X),
      d = cut(y - 0.78 - Y, Y),
      e = cut(y + 0.78 - Y, Y);
    s.holes.push(
      new THREE.Path(
        [
          [a, d],
          [a, e],
          [b, e],
          [b, d],
        ].map(p => new THREE.Vector2(...p)),
      ),
    );
  }
  const g = new THREE.ShapeGeometry(s),
    p = g.attributes.position,
    u = g.attributes.uv;
  for (let i = 0; i < p.count; i++) u.setXY(i, p.getX(i) / w + 0.5, p.getY(i) / h + 0.5);
  return g;
}
export const windows = (c, l) =>
  l < 0
    ? []
    : [...objs.values()].filter(o => o.i.k === 'window' && o.i.c === c && o.i.l === l).map(o => [o.i.x - cx(c), o.i.y]); // underground there is rock behind the wall, so the window stays a picture
function rewall(i) {
  const k = key(i.c, i.l),
    r = i.k === 'window' && i.l >= 0 && cells.get(k);
  if (!r) return;
  const g = holed(RW, ROOMH, windows(i.c, i.l)),
    u = g.attributes.uv;
  for (let n = 0; n < u.count; n++) u.setX(n, (u.getX(n) * RW) / 4.3);
  r.back.geometry.dispose();
  r.back.geometry = g;
  glue(k, r.g);
}
export function buildRoom(c, l) {
  const k = key(c, l),
    o = S.rooms[k];
  if (cells.has(k)) drop(cells.get(k).g);
  const g = new THREE.Group(),
    w = RW,
    wall = std('#fff', { map: surface(WALLS, o.w), roughness: 0.85 }),
    floor = std('#fff', { map: surface(FLOORS, o.f, 1), roughness: 0.5 }),
    trim = mat('#' + new THREE.Color(WALLS[o.w][1]).lerp(new THREE.Color('#2a1f2b'), 0.42).getHexString(), {
      roughness: 0.6,
    }),
    light = l >= 0 ? '#f7efe0' : '#c9c6cf';
  const uv = (m, a, b) => {
    const u = m.geometry.attributes.uv;
    for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * a, u.getY(i) * b);
    return m;
  };
  const back = uv(own(holed(w, ROOMH, windows(c, l)), wall, 0, ROOMH / 2, 0.01), w / 4.3, 1),
    fl = own(new THREE.PlaneGeometry(w, DEPTH), floor, 0, 0.015, DEPTH / 2);
  fl.rotation.x = -Math.PI / 2;
  uv(fl, w / 4, DEPTH / 4);
  back.userData.hit = { wall: k };
  fl.userData.hit = { floor: k };
  g.add(
    back,
    fl,
    slab(w, 0.29, DEPTH, mat('#6e5a4c'), 0, -0.29, DEPTH / 2),
    slab(w, 0.3, DEPTH, mat(light), 0, ROOMH, DEPTH / 2),
    slab(w, 0.34, 0.09, trim, 0, 0, 0.05),
    slab(w, 0.16, 0.14, mat(light), 0, ROOMH - 0.16, 0.07),
  );
  for (const s of [-1, 1]) {
    const near = c + s === 0 ? 0 : c + s,
      door = near === 0 || l === 0 || isRoom(near, l),
      x = s * (w / 2 - 0.1),
      zz = door ? 2.75 : DEPTH,
      side = uv(slab(0.2, ROOMH, zz, wall, x, 0, zz / 2), zz / 4.3, 1);
    g.add(side, slab(0.26, 0.34, zz, trim, x, 0, zz / 2));
    if (door)
      g.add(
        slab(0.2, ROOMH - 3.1, DEPTH - zz, wall, x, 3.1, (DEPTH + zz) / 2),
        slab(0.3, 3.1, 0.16, trim, x, 0, zz),
        slab(0.3, 0.16, DEPTH - zz, trim, x, 3.04, (DEPTH + zz) / 2),
      );
    else if (l >= 0) g.add(slab(0.12, LH, DEPTH + 0.2, mat('#e2cfae'), s * (w / 2 + 0.06), -0.3, DEPTH / 2));
  }
  g.add(framing(w, FRAME(l), c, l));
  const shade = own(
      new THREE.CylinderGeometry(0.16, 0.5, 0.34, 24, 1, true),
      Object.assign(mat('#3a3d52', { side: THREE.DoubleSide, roughness: 0.4 })),
      0,
      3.62,
      2.5,
    ),
    bulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.17, 16, 12),
      std('#fff', { emissive: '#ffe2a8', emissiveIntensity: 2.2 }),
    );
  bulb.position.set(0, 3.5, 2.5);
  const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 2.6, 3.3, 32, 1, true), coneMat.clone());
  cone.position.set(0, 1.8, 2.5);
  shade.castShadow = false;
  shade.userData.hit = bulb.userData.hit = { lamp: k };
  bulb.userData.live = cone.userData.live = 1;
  g.add(shade, bulb, slab(0.04, 0.55, 0.04, mat('#3a3d52'), 0, 3.77, 2.5), cone);
  g.position.set(cx(c), fy(l), 0);
  world.add(g);
  glue(k, g);
  cells.set(k, { g, c, l, bulb, cone, back, fl });
  inside(c, l, true);
}
let shaftG = null,
  car = null,
  carY = 0,
  roofG = null;
let rider = null,
  booked = null; // one passenger per cabin, the rest wait on the landing; the owner (no path) goes first
const aboard = a => !a.path || a.up || a.path.some(t => t.lift != null || t.out);
export const callCabin = (a, y) => {
    if (rider !== a) {
      if (rider && aboard(rider)) {
        if (!a.path) booked = a;
        return false;
      }
      if (booked && booked !== a) return false;
      rider = a;
      booked = null;
    }
    carY = y;
    return cabinFor(a, y);
  },
  cabinFor = (a, y) => rider === a && Math.abs(car.position.y - y) < 0.02,
  moveCabin = (a, y) => {
    if (rider === a) carY = car.position.y = y;
  },
  freeCabin = a => {
    if (rider === a) rider = null;
    if (booked === a) booked = null;
  };
function buildShaft() {
  const ls = Object.keys(S.rooms).map(k => +k.split(',')[1]);
  shaft = [Math.max(BOTTOM, Math.min(0, ...ls) - 1), Math.max(0, ...ls)];
  if (shaftG) drop(shaftG);
  shaftG = new THREE.Group();
  const rail = mat('#c9a14a', { metalness: 0.5, roughness: 0.35 }),
    bk = mat('#4a4e6b');
  for (let l = BOTTOM; l <= TOP; l++) inside(0, l, l >= shaft[0] && l <= shaft[1]);
  for (let l = shaft[0]; l <= shaft[1]; l++) {
    const y = fy(l);
    shaftG.add(slab(SHAFT, LH, 0.1, bk, 0, y - 0.3, 0.0));
    for (let i = 0; i < 3; i++) shaftG.add(slab(SHAFT, 0.1, 0.12, mat('#5d6285'), 0, y + i * 1.6 + 0.5, 0.06));
    const f = framing(SHAFT, FRAME(l), 0, l);
    f.position.y = y;
    shaftG.add(f);
    for (const s of [-1, 1])
      if (!isRoom(s, l))
        shaftG.add(slab(0.16, LH, DEPTH, l >= 0 ? mat('#e2cfae') : bk, s * (SHAFT / 2 - 0.02), y - 0.3, DEPTH / 2));
    shaftG.add(slab(SHAFT - 0.5, 0.1, 1.7, mat('#8a6a4a'), 0, y - 0.1, 4.15));
  }
  for (const x of [-1.15, 1.15])
    shaftG.add(slab(0.12, (shaft[1] - shaft[0] + 1) * LH - 0.4, 0.12, rail, x, fy(shaft[0]) - 0.1, 0.35));
  world.add(shaftG);
  glue('shaft', shaftG);
  if (!car) {
    car = new THREE.Group();
    const b = mat('#c65a3f', { roughness: 0.4 }),
      y = mat('#f0b63c', { roughness: 0.4 });
    car.add(
      slab(2.5, 0.14, 2.7, y, 0, -0.12, 1.85),
      slab(2.5, 0.14, 2.7, b, 0, 3.1, 1.85),
      slab(2.5, 3.2, 0.08, b, 0, 0, 0.55),
      own(new THREE.TorusGeometry(0.34, 0.06, 10, 28), y, 0, 2, 0.62),
    );
    for (const x of [-1.2, 1.2]) for (const z of [0.6, 3.1]) car.add(slab(0.09, 3.1, 0.09, y, x, 0, z));
    fuse(car);
    world.add(car);
  }
}
const tiles = tex(512, 512, (g, w, h, r) => {
    g.fillStyle = '#7d2f2a';
    g.fillRect(0, 0, w, h);
    for (let y = 0; y < 9; y++)
      for (let x = -1; x < 9; x++) {
        g.fillStyle = `hsl(${8 + r() * 8} ${52 + r() * 10}% ${42 + r() * 11}%)`;
        g.beginPath();
        g.roundRect(x * 64 + (y % 2) * 32 + 2, y * 57 - 6, 60, 60, [0, 0, 26, 26]);
        g.fill();
      }
  }),
  tileM = std('#fff', { map: tiles, roughness: 0.7 });
function buildRoof() {
  if (roofG) drop(roofG);
  roofG = new THREE.Group();
  const tops = [];
  for (let c = -COLS; c <= COLS; c++) {
    let t = null;
    for (let l = 0; l <= TOP; l++) if (c === 0 ? l <= shaft[1] : isRoom(c, l)) t = l;
    tops.push(t);
  }
  const edge = (c, s) => (c === 0 ? (s * SHAFT) / 2 : cx(c) + (s * RW) / 2);
  let n = 0;
  for (let i = 0; i < tops.length; i++)
    if (tops[i] != null && (i === 0 || tops[i - 1] !== tops[i])) {
      let j = i;
      while (tops[j + 1] === tops[i]) j++;
      const over = (a, s) => (tops[a + s] != null && tops[a + s] > tops[a] ? 0 : 0.55),
        x0 = edge(i - COLS, -1) - over(i, -1),
        x1 = edge(j - COLS, 1) + over(j, 1),
        w = x1 - x0,
        y = fy(tops[i]) + LH - 0.3,
        sh = new THREE.Shape(
          [
            [-DEPTH - 0.85, 0],
            [-2.4, 2.5],
            [0.7, 0],
          ].map(p => new THREE.Vector2(...p)),
        ),
        body = own(
          new THREE.ExtrudeGeometry(sh, { depth: w - 0.5, bevelEnabled: false }),
          mat('#e2cfae'),
          x0 + 0.25,
          y,
          0,
        );
      body.rotation.y = Math.PI / 2;
      body.position.z = 0;
      body.geometry.scale(1, 1, 1);
      roofG.add(body);
      for (const [z0, z1] of [
        [DEPTH + 0.95, 2.35],
        [-0.8, 2.45],
      ]) {
        const L = Math.hypot(z0 - z1, 2.62),
          p = own(new THREE.BoxGeometry(w, L, 0.16), tileM, (x0 + x1) / 2, y + 1.27, (z0 + z1) / 2);
        const u = p.geometry.attributes.uv;
        for (let q = 0; q < u.count; q++) u.setXY(q, (u.getX(q) * w) / 5, (u.getY(q) * L) / 5);
        p.rotation.x = Math.atan2(z1 - z0, 2.62);
        roofG.add(p);
      }
      roofG.add(
        slab(w + 0.1, 0.2, 0.34, mat('#8d3a32'), (x0 + x1) / 2, y + 2.5, 2.4),
        slab(w, 0.16, 0.16, mat('#fff4e0'), (x0 + x1) / 2, y - 0.12, DEPTH + 0.92),
      );
      if (n++ === 0 && w > 5) {
        const ch = x0 + w * 0.22;
        roofG.add(
          slab(1.1, 2.2, 1, mat('#a8604c'), ch, y + 1.5, 2.6),
          slab(1.35, 0.2, 1.25, mat('#e2cfae'), ch, y + 3.7, 2.6),
        );
        roofG.userData.smoke = new THREE.Vector3(ch, y + 4, 2.6);
      }
      i = j;
    }
  world.add(roofG);
  glue('roof', roofG);
}
export const luck = (c, l) => {
  let h = Math.imul(c * 374761 + l * 668265 + 17, 1274126177);
  h ^= h >>> 13;
  h = Math.imul(h, 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const crackT = tex(512, 256, (g, w, h, r) => {
  g.clearRect(0, 0, w, h);
  g.strokeStyle = '#1a1018';
  g.lineCap = 'round';
  for (let i = 0; i < 11; i++) {
    let x = w / 2 + (r() - 0.5) * 60,
      y = h / 2 + (r() - 0.5) * 40,
      a = (i / 11) * 6.28;
    g.lineWidth = 7;
    g.beginPath();
    g.moveTo(x, y);
    for (let k = 0; k < 7; k++) {
      a += (r() - 0.5) * 0.9;
      x += Math.cos(a) * 34;
      y += Math.sin(a) * 19;
      g.lineTo(x, y);
      g.stroke();
      g.lineWidth *= 0.8;
    }
  }
});
function buildDirt(c, l) {
  const k = key(c, l);
  if (dirt.has(k)) {
    drop(dirt.get(k).g);
    dirt.delete(k);
  }
  if (l >= 0 || (c === 0 ? l >= shaft[0] : isRoom(c, l))) return;
  const hw = c === 0 ? SHAFT / 2 : RW / 2,
    g = new THREE.Group(),
    m = own(dirtGeo(cx(c) - hw, cx(c) + hw, fy(l) - 0.3, fy(l) + LH - 0.3), dirtMat),
    r = rng(c * 91 + l * 57 + 7);
  m.userData.hit = { dirt: k };
  g.add(m);
  for (let i = 0; i < 5; i++) {
    const s = 0.12 + r() * 0.34,
      y = fy(l) + 0.4 + r() * 3.8,
      b = own(
        new THREE.IcosahedronGeometry(s, 1),
        mat(
          '#' +
            layer(y)
              .lerp(new THREE.Color('#cfc6c6'), 0.3 + r() * 0.2)
              .getHexString(),
          { flatShading: true },
        ),
        cx(c) + (r() - 0.5) * hw * 1.8,
        y,
        DEPTH + 0.05,
      );
    b.scale.set(1.3, 0.8, 0.7);
    b.rotation.set(r() * 3, r() * 3, r() * 3);
    g.add(b);
  }
  if (c && luck(c, l) < 0.34)
    for (let i = 0; i < 5; i++) {
      const co = ['#4fa8ff', '#ff6fb5', '#5fe0a0'][Math.floor(luck(c, l) * 97) % 3],
        q = own(
          new THREE.ConeGeometry(0.13 + r() * 0.08, 0.6 + r() * 0.4, 6),
          std(co, { emissive: co, emissiveIntensity: 0.45, roughness: 0.15 }),
          cx(c) + (r() - 0.5) * 2.4,
          fy(l) + 1.6 + r() * 1.4,
          DEPTH + 0.1,
        );
      q.rotation.set(0.6, 0, (r() - 0.5) * 2);
      g.add(q);
    }
  const cr = new THREE.Mesh(
    new THREE.PlaneGeometry(RW * 0.8, LH * 0.8),
    new THREE.MeshBasicMaterial({
      map: crackT,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
    }),
  );
  cr.position.set(cx(c), fy(l) + LH / 2 - 0.3, DEPTH + 0.28);
  g.add(cr);
  world.add(g);
  glue('d,' + l, g);
  dirt.set(k, { g, c, l, m, cr });
  crack(k);
}
const need = l => 4 + Math.round(-l * 1.3),
  crack = k => {
    const d = dirt.get(k);
    if (d) {
      d.cr.material.opacity = Math.min(1, ((S.dug[k] ?? 0) / need(d.l)) * 1.1);
      d.cr.visible = d.cr.material.opacity > 0;
    }
  };
const reach = (c, l) => l >= shaft[0] && (Math.abs(c) === 1 || isRoom(c - Math.sign(c), l)),
  canDig = (c, l) => c !== 0 && l < 0 && Math.abs(c) <= COLS && !isRoom(c, l) && reach(c, l);
export const canBuild = (c, l) =>
    c !== 0 &&
    l >= 0 &&
    l <= TOP &&
    Math.abs(c) <= COLS &&
    !isRoom(c, l) &&
    (Math.abs(c) === 1 || isRoom(c - Math.sign(c), l)) &&
    (l === 0 || isRoom(c, l - 1)),
  roomCost = (c, l) => 60 + l * 40 + (Math.abs(c) - 1) * 30;
export { canDig };
export function razeRoom(c, l) {
  // remove an empty room: rock again underground, air above
  const k = key(c, l),
    far = c + Math.sign(c);
  if (!isRoom(c, l)) throw new Error(`There is no room ${k}`);
  if (S.items.some(i => i.c === c && i.l === l)) throw new Error(`Room ${k} still has things in it, remove them first`);
  if (isRoom(far, l)) throw new Error(`Room ${k} is the way to ${key(far, l)}, remove that one first`);
  if (l >= 0 && isRoom(c, l + 1)) throw new Error(`Above room ${k} there is another one`);
  delete S.rooms[k];
  drop(cells.get(k).g);
  cells.delete(k);
  inside(c, l, false);
  alarm.delete(k);
  rebuild(c, l);
  for (const n of [c - 1, c + 1]) if (isRoom(n, l)) buildRoom(n, l);
  lamps();
  save();
}
export function rebuild(c, l) {
  const was = shaft.join();
  buildShaft();
  for (const n of [c - 1, c, c + 1]) if (isRoom(n, l)) buildRoom(n, l);
  buildDirt(c, l);
  if (was !== shaft.join()) for (let y = -1; y >= BOTTOM; y--) buildDirt(0, y);
  if (l >= 0) buildRoof();
  if (l === 0) mow();
  lamps();
}

function landscape() {
  const r = rng(42),
    grass = std('#fff', {
      roughness: 1,
      map: tex(512, 512, (g, w, h, q) => {
        g.fillStyle = '#79b04e';
        g.fillRect(0, 0, w, h);
        for (let i = 0; i < 5000; i++) {
          g.globalAlpha = 0.28;
          g.fillStyle = ['#5d9440', '#94c862', '#6aa547'][i % 3];
          g.fillRect(q() * w, q() * h, 2, 5 + q() * 9);
        }
        g.globalAlpha = 1;
      }),
    }),
    piece = (x0, x1, z0, z1) => {
      const m = own(new THREE.BoxGeometry(x1 - x0, 0.3, z1 - z0), grass, (x0 + x1) / 2, -0.15, (z0 + z1) / 2),
        p = m.geometry.attributes.position,
        u = m.geometry.attributes.uv;
      for (let i = 0; i < p.count; i++)
        u.setXY(i, (p.getX(i) + (x0 + x1) / 2) / 8, (p.getZ(i) + p.getY(i) + (z0 + z1) / 2) / 8);
      m.userData.hit = { yard: 1 };
      m.castShadow = false;
      world.add(m);
    };
  piece(-170, -SHAFT / 2, 0, DEPTH + 0.3);
  piece(SHAFT / 2, 170, 0, DEPTH + 0.3);
  piece(-170, 170, -120, 0);
  const ex = cx(COLS) + RW / 2,
    by = fy(BOTTOM) - 0.3;
  for (const s of [-1, 1])
    for (let i = 0; i < 5; i++) {
      const a = ex + i * 24,
        b = a + 24;
      world.add(own(dirtGeo(s > 0 ? a : -b, s > 0 ? b : -a, by, -0.3, i ? 3 : 1.6), dirtMat));
    }
  for (let x = -7; x < 7; x++) world.add(own(dirtGeo(x * 24, x * 24 + 24, by - 40, by, 3), dirtMat));
  const tuft = new THREE.ConeGeometry(0.05, 0.42, 4);
  tuft.translate(0, 0.2, 0);
  const N = 2600,
    im = new THREE.InstancedMesh(tuft, std('#86bd55', { roughness: 1 }), N),
    m4 = new THREE.Matrix4(),
    e = new THREE.Euler(),
    qn = new THREE.Quaternion(),
    p = new THREE.Vector3(),
    sc = new THREE.Vector3(),
    col = new THREE.Color();
  for (let i = 0; i < N; i++) {
    const x = (r() - 0.5) * 190,
      edge = i % 3;
    p.set(x, 0, edge ? DEPTH + 0.05 + r() * 0.22 : -r() * 9 - 0.3);
    if (edge) tufts.push([i, x]);
    qn.setFromEuler(e.set((r() - 0.3) * 0.7, r() * 6, (r() - 0.5) * 0.7));
    m4.compose(p, qn, sc.setScalar((edge ? 0.4 : 0.7) + r() * 0.6));
    im.setMatrixAt(i, m4);
    im.setColorAt(i, col.set(['#79b04e', '#8fc85c', '#649f45'][i % 3]));
  }
  im.receiveShadow = true;
  world.add(im);
  lawn = im;
  for (let k = 0; k < 4; k++) {
    const z = -22 - k * 26,
      sh = new THREE.Shape(),
      a = 5 + k * 5;
    sh.moveTo(-210, -4);
    for (let x = -210; x <= 210; x += 5)
      sh.lineTo(
        x,
        a * 0.55 + Math.sin(x * (0.035 - k * 0.005) + k * 2.1) * a * 0.42 + Math.sin(x * 0.013 + k) * a * 0.4,
      );
    sh.lineTo(210, -4);
    const h = own(
      new THREE.ShapeGeometry(sh),
      mat(['#6ea653', '#5c9a62', '#5a8f7e', '#6d8fa8'][k], { roughness: 1 }),
      0,
      0,
      z,
    );
    h.castShadow = false;
    h.receiveShadow = false;
    world.add(h);
  }
  for (let i = 0; i < 46; i++) {
    const t = makeTree([0, 2, 2, 0, 1][i % 5]);
    t.position.set((i % 2 ? 1 : -1) * (6 + r() * 95), 0, -5 - r() * 20);
    t.scale.setScalar(0.9 + r() * 1.1);
    t.rotation.y = r() * 0.6;
    t.traverse(m => {
      m.castShadow = false;
    });
    world.add(t);
  }
  for (let i = 0; i < 12; i++) {
    const t = makeTree([1, 2, 0][i % 3]);
    t.position.set((i - 5.5) * 3.1, 0, -7 - ((i * 5) % 9));
    t.scale.setScalar(1.9 + ((i * 3) % 4) * 0.2);
    t.traverse(m => {
      m.castShadow = false;
    });
    world.add(t);
  } // the garden behind the house, seen through the windows
  const ct = tex(256, 128, (g, w, h, q) => {
    g.clearRect(0, 0, w, h);
    for (let i = 0; i < 26; i++) {
      const k = q(),
        x = 48 + k * 160,
        y = 88 - q() * 46 * Math.sin(k * 3.1),
        s = 13 + q() * 20,
        d = g.createRadialGradient(x, y, 0, x, y, s);
      d.addColorStop(0, '#ffffff');
      d.addColorStop(0.6, '#ffffffc0');
      d.addColorStop(1, '#ffffff00');
      g.fillStyle = d;
      g.fillRect(0, 0, w, h);
    }
  });
  for (let i = 0; i < 9; i++) {
    const c = new THREE.Mesh(
      new THREE.PlaneGeometry(34, 14),
      new THREE.MeshBasicMaterial({ map: ct, transparent: true, depthWrite: false, fog: false, opacity: 0.85 }),
    );
    c.position.set((i - 4) * 40 + r() * 20, 30 + r() * 26, -150 - i * 3);
    c.scale.setScalar(0.7 + r() * 0.9);
    world.add(c);
    clouds.push(c);
  }
  for (const o of world.children) if (!clouds.includes(o)) glue('land', o);
}
const clouds = [],
  tufts = [];
let lawn = null;
function mow() {
  const m = new THREE.Matrix4();
  for (const [i, x] of tufts) {
    lawn.getMatrixAt(i, m);
    m.elements[13] =
      Math.abs(x) < SHAFT / 2 + 0.2 || isRoom(colAt(x), 0) || isRoom(colAt(x - 0.2), 0) || isRoom(colAt(x + 0.2), 0)
        ? -50
        : 0;
    lawn.setMatrixAt(i, m);
  }
  lawn.instanceMatrix.needsUpdate = true;
}

// ---------- items ----------
export const objs = new Map();
const dyn = [];
const winM = new THREE.MeshBasicMaterial({
  fog: false,
  toneMapped: false,
  map: tex(8, 128, (g, w, h) => {
    const d = g.createLinearGradient(0, 0, 0, h);
    d.addColorStop(0, '#fff');
    d.addColorStop(0.7, '#d8ecff');
    d.addColorStop(0.71, '#7fae6a');
    d.addColorStop(1, '#5e9150');
    g.fillStyle = d;
    g.fillRect(0, 0, w, h);
  }),
});
const glassM = new THREE.MeshBasicMaterial({
  color: '#cfe8ff',
  transparent: true,
  opacity: 0.08,
  depthWrite: false,
  side: THREE.DoubleSide,
});
ITEM.window = CAT.Comfort.window = {
  k: 'window',
  tab: 'Comfort',
  n: 'Window',
  p: 16,
  wall: 1,
  mk: open => {
    const g = new THREE.Group(),
      w = mat('#f7efe0'),
      p = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.5), open === true ? glassM : winM);
    p.position.z = 0.06;
    g.add(
      p,
      rbox(2.5, 0.16, 0.24, w, 0, 0.74, 0.08),
      rbox(2.7, 0.16, 0.34, w, 0, -0.92, 0.12),
      rbox(0.16, 1.7, 0.22, w, -1.17, -0.85, 0.08),
      rbox(0.16, 1.7, 0.22, w, 1.17, -0.85, 0.08),
      rbox(0.09, 1.6, 0.16, w, 0, -0.8, 0.08),
      rbox(2.3, 0.09, 0.16, w, 0, -0.05, 0.08),
    );
    return g;
  },
};
export function place(i) {
  const d = ITEM[i.k];
  if (!d) return;
  const g = i.k === 'window' ? d.mk(i.l >= 0) : d.mk();
  g.position.set(i.x, fy(i.l) + i.y, d.wall ? 0.03 : i.z);
  g.rotation.y = d.wall ? 0 : i.r;
  g.traverse(o => {
    o.userData.item = i.id;
  });
  world.add(g);
  const u = g.userData;
  if (u.leds)
    u.leds = [0, 1, 2, 3].map(n => {
      const s = new THREE.Group();
      s.add(...u.leds.filter((_, q) => q % 4 === n));
      g.add(s);
      return fuse(s);
    });
  for (const p of [u.fish, u.flames, u.leds])
    p?.forEach(m => {
      m.userData.live = 1;
    });
  glue(key(i.c, i.l), g);
  const o = { i, d, g, u };
  objs.set(i.id, o);
  rewall(i);
  if (d.plot) grow(o, true);
  if (i.k === 'trophy') paint(o);
  if (d.coop) for (let n = 0; n < 2; n++) hen(o, n);
  return o;
}
export function unplace(id) {
  const o = objs.get(id);
  if (!o) return;
  unglue(o.g);
  o.g.parent?.remove(o.g);
  o.hens?.forEach(h => {
    h.remove();
    animals.splice(animals.indexOf(h), 1);
  });
  o.tag?.remove();
  objs.delete(id);
  rewall(o.i);
}
export const ripe = i => (i.d?.crop ? Math.min(1, (now() - i.d.t) / (CROPS[i.d.crop].min * 60000)) : 0);
function grow(o, force) {
  const t = ripe(o.i),
    s = o.i.d?.crop ? o.i.d.crop + Math.floor(t * 8) : '';
  if (s === o.stage && !force) return;
  o.stage = s;
  if (o.plant) o.g.remove(o.plant);
  o.plant = null;
  if (!s) return;
  o.plant = fuse(crop(o.i.d.crop, Math.floor(t * 8) / 8));
  o.plant.userData.live = 1;
  o.plant.position.y = 0.4;
  o.plant.traverse(m => {
    m.userData.item = o.i.id;
  });
  o.g.add(o.plant);
}
function paint(o) {
  const s = o.u.trophy.userData.screen,
    g = s.g,
    d = o.i.d;
  g.fillStyle = ['#2f6f8f', '#8f4f6f', '#4f7f5a', '#7a5fae'][d.v % 4];
  g.fillRect(0, 0, s.w, s.h);
  g.fillStyle = '#ffd257';
  g.font = '700 26px Rubik';
  g.fillText(d.name, 14, 34);
  g.fillStyle = '#fff';
  g.font = '500 25px Rubik';
  const words = (S.works?.find(w => same(w, d))?.title ?? d.text).split(' ');
  let line = '',
    y = 66;
  for (const w of words) {
    if (g.measureText(line + w).width > s.w - 28) {
      g.fillText(line, 14, y);
      line = '';
      y += 28;
      if (y > 125) break;
    }
    line += w + ' ';
  }
  if (y <= 125) g.fillText(line, 14, y);
  s.t.needsUpdate = true;
}
const same = (a, b) => a.sid === b.sid && a.v === b.v;
export function keep(d) {
  // S.works remembers every work even when there is no wall space for a frame; the title comes from the page itself
  S.works ??= [];
  let w = S.works.find(w => same(w, d));
  if (!w) {
    S.works.push((w = { ...d }));
    save();
  }
  if (w.title) return;
  fetch(`/page/${w.sid}/${w.v}`)
    .then(r => (r.ok ? r.text() : ''))
    .then(t => {
      const n = new DOMParser().parseFromString(t, 'text/html').title.trim();
      if (!n) return;
      w.title = n.slice(0, 90);
      save();
      for (const o of objs.values()) if (o.d.trophy && same(o.i.d, w)) paint(o);
      if (sideName === 'works') sideDraw?.();
    })
    .catch(() => {});
}
export function trophy(p) {
  // a finished page hangs as a frame in the archive, or in its author’s room if there is no archive
  const store = S.items.find(i => i.k === 'depot'),
    at = store ?? S.items.find(i => i.id === p.desk),
    c = at?.c ?? -1,
    l = at?.l ?? 0,
    near = i => i.l === l && i.c === c,
    spots = () => {
      const r = [],
        busy = S.items.filter(i => ITEM[i.k]?.wall && near(i));
      for (const y of store ? [3.3, 1.95] : [2.6, 1.35, 3.5])
        for (let n = 0; n <= 78; n += store ? 1 : 13) {
          const x = n / 10 - 3.9;
          if (
            !(store && Math.abs(store.x - cx(c) - x) < 2.45) &&
            !busy.some(b => Math.abs(b.x - cx(c) - x) < 2.15 && Math.abs(b.y - y) < 1.25)
          )
            r.push([x, y]);
        }
      return r;
    };
  keep({ sid: p.id, v: p.arch, name: p.name, text: p.text });
  let free = spots();
  if (store && !free.length) {
    const old = S.items.filter(i => i.k === 'trophy' && near(i)).sort((a, b) => a.d.v - b.d.v)[0];
    if (old) {
      unplace(old.id);
      S.items.splice(S.items.indexOf(old), 1);
      free = spots();
    }
  }
  const [x, y] = free[0] ?? [(R() - 0.5) * 7, 2.6]; // the wall is full: the oldest frame goes, the work stays in the list
  const i = {
    id: uid(),
    k: 'trophy',
    c,
    l,
    x: cx(c) + x,
    z: 0,
    y,
    r: 0,
    d: { sid: p.id, v: p.arch, name: p.name, text: p.text },
  };
  S.items.push(i);
  const o = place(i);
  burst(o.g.getWorldPosition(new THREE.Vector3()).setZ(1), glow('#ffd257', 0.8), 14);
  save();
}
export const spot = (o, p) =>
  new THREE.Vector3(p.x, 0, p.z)
    .applyAxisAngle(new THREE.Vector3(0, 1, 0), o.i.r)
    .add(new THREE.Vector3(o.i.x, 0, o.i.z));

// ---------- animals ----------
export const animals = [];
const actorWorld = { scene: world, call: callCabin, move: moveCabin, free: freeCabin };
const proxy = (a, w, h, hit) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), new THREE.MeshBasicMaterial());
  m.position.y = h / 2;
  m.visible = false;
  m.userData.hit = hit;
  a.root.add(m);
};
function hen(o, n) {
  const a = new Actor(actorWorld, 'chicken', n);
  a.put(0, o.i.x + (n ? 1.6 : -1.7), 2.8 + n * 0.6);
  a.think = dt => {
    if ((a.wait -= dt) > 0) return;
    a.wait = 1.5 + R() * 5;
    a.anim = R() < 0.6 ? 'Idle_Peck' : 'Idle';
    if (R() < 0.6) a.go(0, clamp(o.i.x + (R() - 0.5) * 6, cx(o.i.c) - 4.6, cx(o.i.c) + 4.6), 2.7 + R() * 1.6);
  };
  proxy(a, 0.7, 0.8, { hen: o.i.id });
  (o.hens ??= []).push(a);
  animals.push(a);
}
function dog(look) {
  const a = new Actor(actorWorld, 'dog', look);
  a.put(0, look ? -9 : 4, 3.6);
  a.think = dt => {
    if ((a.wait -= dt) > 0) return;
    a.wait = 3 + R() * 9;
    const rs = [...cells.values()].filter(c => c.l > shaft[0]),
      c = rs[Math.floor(R() * rs.length)];
    if (R() < 0.35) a.go(0, (R() < 0.5 ? -1 : 1) * (cx(2) + (R() - 0.5) * 6), 4);
    else a.go(c.l, cx(c.c) + (R() - 0.5) * 7, 3.7 + R() * 0.5);
  };
  proxy(a, 1.1, 1.2, { dog: a });
  animals.push(a);
}

// ---------- room lighting ----------
export const TONES = [
    [1.15, 0.93, 0.7],
    [0.78, 0.95, 1.22],
    [1.2, 0.72, 0.95],
    [0.8, 1.1, 0.82],
    [0.2, 0.19, 0.26],
  ],
  TN = ['Warm light', 'Cold light', 'Pink light', 'Green light', 'Light off'];
export const alarm = new Map();
let night = 0; // alarm: rooms where someone waits for an answer
export function lamps(t = 0) {
  for (const [k, r] of cells) {
    const o = S.rooms[k],
      c = TONES[o.t ?? 0],
      a = alarm.get(k),
      p = a ? 0.75 + Math.sin(t * 4.5) * 0.35 : 1,
      q = a ? [2.6 * p, 0.5 * p, 0.42 * p] : c;
    lamp(r.c, r.l, ...q);
    r.bulb.material.emissive.setRGB(q[0], q[1], q[2]);
    r.bulb.material.emissiveIntensity = o.t === 4 && !a ? 0.1 : 1.8;
    r.cone.material.color.setRGB(q[0], q[1] * 0.95, q[2] * 0.9);
    r.cone.material.opacity = o.t === 4 && !a ? 0 : 0.032 + night * 0.02;
  }
  for (let l = shaft[0]; l <= shaft[1]; l++) lamp(0, l, 0.62, 0.55, 0.5);
}

// ---------- building ----------
let mode = null,
  tool = null,
  ghost = null,
  moving = null,
  rot = 0,
  tab = 'Rooms';
const ringM = new THREE.MeshBasicMaterial({ color: '#6fdc9c', transparent: true, opacity: 0.35, depthWrite: false }),
  ring = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), ringM),
  hoverBox = new THREE.Mesh(
    new THREE.BoxGeometry(RW - 0.1, LH - 0.1, DEPTH),
    new THREE.MeshBasicMaterial({ color: '#ffd257', transparent: true, opacity: 0.18, depthWrite: false }),
  );
ring.rotation.x = -Math.PI / 2;
ring.visible = hoverBox.visible = false;
scene.add(ring, hoverBox);
function setTool(t) {
  if (ghost) {
    scene.remove(ghost.g);
    ghost = null;
  }
  if (moving) {
    const m = moving;
    moving = null;
    place(m);
  }
  tool = t;
  ring.visible = hoverBox.visible = false;
  if (t?.item) {
    const d = ITEM[t.item],
      g = d.mk();
    if (d.plot) g.userData.x = 0;
    g.traverse(o => {
      if (o.isMesh) {
        o.raycast = () => {};
        o.castShadow = false;
      }
    });
    const b = new THREE.Box3().setFromObject(g),
      s = b.getSize(new THREE.Vector3());
    ghost = { g, d, s, ok: false };
    g.visible = false;
    scene.add(g);
  }
  shopDraw();
}
export const flat = d => d.flat || d.small;
export function fits(d, s, p, skip) {
  // do not overlap furniture; rugs and small things go anywhere
  const turned = Math.abs(Math.sin(p.r)) > 0.7,
    w = turned ? s.z : s.x,
    dz = turned ? s.x : s.z;
  if (d.wall)
    return !S.items.some(
      i =>
        i.id !== skip &&
        ITEM[i.k].wall &&
        i.l === p.l &&
        i.c === p.c &&
        Math.abs(i.x - p.x) < w / 2 + 0.3 &&
        Math.abs(i.y - p.y) < s.y / 2 + 0.25,
    );
  if (flat(d)) return true;
  return ![...objs.values()].some(o => {
    if (o.i.id === skip || o.d.wall || flat(o.d) || o.i.l !== p.l) return false;
    const b = (o.box ??= new THREE.Box3().setFromObject(o.g));
    return (
      p.x + w / 2 > b.min.x + 0.12 &&
      p.x - w / 2 < b.max.x - 0.12 &&
      p.z + dz / 2 > b.min.z + 0.12 &&
      p.z - dz / 2 < b.max.z - 0.12
    );
  });
}
function aim(hit) {
  // where the item under the cursor will land
  const { d, g, s } = ghost;
  g.visible = false;
  ring.visible = false;
  if (!hit) return;
  const P = hit.point,
    l = Math.max(shaft[0], lvlAt(P.y)),
    c = colAt(P.x),
    rm = isRoom(c, l),
    yard = l === 0 && !rm;
  if ((c === 0 && Math.abs(P.x) < SHAFT / 2) || (!rm && !yard) || Math.abs(c) > COLS + 2) return;
  if (
    d.wall
      ? !rm
      : d.yard
        ? !yard
        : d.room
          ? !rm
          : yard && !['bench', 'flow'].includes(d.k) && d.tab !== 'Farm' && d.tab !== 'Finds'
  ) {
    g.visible = true;
    g.position.set(P.x, fy(l) + (d.wall ? 2.5 : 0), d.wall ? 0.05 : 2.4);
    ghost.ok = false;
    tint(false);
    ghost.why = d.yard ? 'This goes in the yard' : 'This goes in a room';
    return;
  }
  const turned = Math.abs(Math.sin(rot)) > 0.7,
    w = (turned ? s.z : s.x) / 2,
    dz = (turned ? s.x : s.z) / 2,
    hw = RW / 2 - 0.25,
    snap = x => Math.round(x * 5) / 5;
  let x = clamp(snap(P.x - cx(c)), -hw + w, hw - w),
    z = 0,
    y = 0;
  if (d.wall) y = clamp(snap(P.y - fy(l)), 0.5 + s.y / 2, ROOMH - 0.2 - s.y / 2);
  else {
    z = clamp(snap(hit.wall ? dz + 0.15 : P.z), dz + 0.1, Math.max(dz + 0.1, (flat(d) || yard ? 4.7 : 3.55) - dz));
    if (d.small && P.y - fy(l) > 0.2 && P.y - fy(l) < 2.6 && hit.item) {
      y = P.y - fy(l);
      z = P.z;
      x = P.x - cx(c);
    }
  }
  const p = { c, l, x: cx(c) + x, z, y, r: d.wall ? 0 : rot };
  ghost.p = p;
  ghost.ok = fits(d, s, p, moving?.id);
  ghost.why = 'This spot is taken';
  g.visible = true;
  g.position.set(p.x, fy(l) + y, d.wall ? 0.05 : z);
  g.rotation.y = p.r;
  if (!d.wall) {
    ring.visible = true;
    ring.position.set(p.x, fy(l) + y + 0.05, z);
    ring.scale.set(w * 2 + 0.2, dz * 2 + 0.2, 1);
  }
  tint(ghost.ok);
}
const tint = ok => ringM.color.set(ok ? '#6fdc9c' : '#ff5a55');
function put() {
  if (!ghost?.g.visible) return;
  if (!ghost.ok) {
    thud(240);
    return toast(ghost.why, 1800);
  }
  const d = ghost.d,
    at = ghost.g.position.clone();
  at.y += 1.5;
  let i;
  if (moving) {
    i = Object.assign(moving, ghost.p);
    moving = null;
    place(i);
    fixSeats(i.id);
    setTool(null);
  } else {
    if (d.find) {
      if (!S.inv['@' + d.k]) return toast('This find is already placed. Keep digging for more.');
      give('@' + d.k, -1);
    } else if (!pay(d.p, at)) return;
    i = { id: uid(), k: d.k, ...ghost.p };
    if (d.coop) i.d = { t: now() };
    S.items.push(i);
    place(i);
    if (d.find && !S.inv['@' + d.k]) setTool(null);
  }
  thud(320, 0.2, 0.1);
  note(330, 0.02, 0.05, 0.12);
  save();
  badge();
}
export const seatHooks = [],
  fixSeats = id => seatHooks.forEach(f => f(id));
function pickUp(id) {
  const o = objs.get(id);
  if (!o) return;
  const i = o.i;
  setTool({ item: i.k, move: 1 });
  unplace(id);
  moving = i;
  rot = i.r;
  ghost.g.rotation.y = rot;
  note(520, 0, 0.04);
  $('#how').textContent = 'Put it in a new place. R to rotate, Delete to sell, Esc to put back.';
}
function sell() {
  if (!moving) return;
  const i = moving,
    d = ITEM[i.k];
  if (d.trophy) return toast('A frame with work can be moved but not sold');
  if (S.staff.some(p => p.desk === i.id)) return toast('This is someone’s desk. Place another desk first.');
  moving = null;
  S.items.splice(S.items.indexOf(i), 1);
  if (d.find) give('@' + i.k);
  else coins(Math.ceil(d.p / 2));
  setTool(null);
  coinSound();
  save();
}

// ---------- item pictures for the menu ----------
let tr = null,
  ts,
  tc;
const thumbs = new Map();
function thumb(k, mk) {
  if (thumbs.has(k)) return thumbs.get(k);
  if (!tr) {
    tr = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
    tr.setSize(160, 140);
    tr.toneMapping = THREE.ACESFilmicToneMapping;
    ts = new THREE.Scene();
    tc = new THREE.PerspectiveCamera(24, 160 / 140, 0.1, 100);
    const a = new THREE.DirectionalLight('#fff', 3);
    a.position.set(-3, 5, 6);
    ts.add(a, new THREE.HemisphereLight('#fff', '#9a8a90', 2.6));
  }
  const g = mk(),
    b = new THREE.Box3().setFromObject(g),
    c = b.getCenter(new THREE.Vector3()),
    s = b.getSize(new THREE.Vector3()).length();
  ts.add(g);
  tc.position.set(c.x - s * 0.75, c.y + s * 0.7, c.z + s * 2);
  tc.lookAt(c);
  const keep = U.uSun.value.clone();
  U.uSun.value.set(1, 1, 1);
  const off = U.uLamp.value;
  tr.render(ts, tc);
  U.uSun.value.copy(keep);
  U.uLamp.value = off;
  ts.remove(g);
  const url = tr.domElement.toDataURL();
  thumbs.set(k, url);
  return url;
}
export const goodPic = k =>
  k === 'egg'
    ? thumb('g-egg', egg)
    : k === 'stone'
      ? thumb('g-stone', () => {
          const g = new THREE.Group();
          g.add(own(new THREE.IcosahedronGeometry(0.6, 1), mat('#a9a4b0', { flatShading: true })));
          return g;
        })
      : k === 'crystal'
        ? thumb('g-cr', () => ITEM.cry1.mk())
        : thumb('g-' + k, () => model((CROPS[k] ?? DISHES[k]).m));
const egg = () => {
  const g = new THREE.Group(),
    e = own(new THREE.SphereGeometry(0.17, 16, 12), mat('#fff1dc', { roughness: 0.45 }), 0, 0.17, 0);
  e.scale.y = 1.25;
  g.add(e);
  return g;
};
const img = src => {
  const i = el('img');
  i.src = src;
  i.alt = '';
  return i;
};

// ---------- panels ----------
function shopDraw() {
  if (mode !== 'build') return;
  const tabs = ['Rooms', ...Object.keys(CAT)];
  $('#tabs').replaceChildren(
    ...tabs.map(t => {
      const b = el('button', t === tab ? 'on' : '', t);
      b.onclick = () => {
        tab = t;
        setTool(null);
        shopDraw();
        $('#goods').scrollLeft = 0;
      };
      return b;
    }),
  );
  const out = [],
    add = (on, pic, name, price, f) => {
      const b = el('button', on ? 'on' : '');
      b.append(pic, name);
      if (price != null) b.append(el('span', '', price));
      b.onclick = f;
      out.push(b);
      return b;
    };
  const left = $('#goods').scrollLeft;
  let how = 'Click a thing in the house to move or sell it. The pickaxe digs: press K.';
  if (tab === 'Rooms') {
    add(
      tool?.room,
      img(
        thumb('room', () => {
          const g = new THREE.Group();
          g.add(
            slab(4, 0.3, 2.6, mat('#b27a4a'), 0, 0, 0),
            slab(4, 2.6, 0.2, mat('#4f98a0'), 0, 0.3, -1.2),
            slab(0.2, 2.6, 2.6, mat('#4f98a0'), -1.9, 0.3, 0),
            slab(4, 0.3, 2.6, mat('#c4523f'), 0, 2.9, 0),
          );
          return g;
        }),
      ),
      'Room',
      'from 60',
      () => setTool({ room: 1 }),
    );
    WALLS.forEach((w, n) => {
      const i = el('i');
      i.style.background = `url(${surface(WALLS, n).image.toDataURL('image/jpeg', 0.7)}) center/70px`;
      add(tool?.wall === n, i, w[0], 'walls 5', () => setTool({ wall: n }));
    });
    FLOORS.forEach((w, n) => {
      const i = el('i');
      i.style.background = `url(${surface(FLOORS, n, 1).image.toDataURL('image/jpeg', 0.7)}) center/70px`;
      add(tool?.floor === n, i, w[0], 'floor 5', () => setTool({ floor: n }));
    });
    if (tool?.room) how = 'Click a highlighted spot next to the house. An upper floor needs a finished room below.';
    else if (tool) how = 'Click a room to repaint it.';
  } else
    for (const [k, d] of Object.entries(CAT[tab])) {
      const n = S.inv['@' + k] ?? 0;
      if (d.find && !n) continue;
      add(tool?.item === k, img(thumb(k, d.mk)), d.n, d.find ? `have ${n}` : d.p, () => setTool({ item: k }));
    }
  if (tab === 'Finds' && !out.length) how = 'Nothing yet. You can see crystals in the rock: dig your way to them.';
  else if (tool?.item && !tool.move) how = `${ITEM[tool.item].n}: choose a place. R to rotate, Esc to cancel.`;
  $('#goods').replaceChildren(...out);
  $('#goods').scrollLeft = left;
  $('#how').textContent = how;
}
function setMode(m) {
  mode = m;
  if (m !== 'build') setTool(null);
  $('#shop').hidden = m !== 'build';
  menu(null);
  barDraw();
  if (m === 'build') {
    side(null);
    chat?.talk(null);
    shopDraw();
  }
}
let sideDraw = null,
  sideName = null;
export function side(name, title, draw) {
  sideName = name;
  $('#side').hidden = !name;
  sideDraw = null;
  if (name) {
    menu(null);
    chat?.talk(null);
    if (mode) setMode(null);
    $('#side h2').textContent = title;
    sideDraw = () => {
      $('#side .in').replaceChildren(...draw().filter(Boolean));
    };
    sideDraw();
  }
  barDraw();
}
$('#side header button').onclick = () => side(null);
$('#shopx').onclick = () => setMode(null);
const btn = (t, f, cls = '') => {
  const b = el('button', cls, t);
  b.type = 'button';
  b.onclick = f;
  return b;
};
function store() {
  const list = Object.entries(S.inv).filter(([k]) => GOODS[k]);
  return [
    el(
      'p',
      '',
      list.length
        ? 'Sell the extras or cook: dishes are worth more than vegetables.'
        : 'Empty. Plant something in the beds to the right of the house.',
    ),
    ...list.map(([k, n]) => {
      const r = el('div', 'row'),
        d = el('div', '', GOODS[k].n),
        b = el('div');
      d.append(el('small', '', `${n} pcs at ${GOODS[k].sell}`));
      b.append(
        btn('Sell', e => {
          const m = e.shiftKey ? S.inv[k] : 1;
          give(k, -m);
          coins(GOODS[k].sell * m);
          coinSound();
        }),
        ' ',
        btn('All', () => {
          const m = S.inv[k];
          give(k, -m);
          coins(GOODS[k].sell * m);
          coinSound();
        }),
      );
      b.style.whiteSpace = 'nowrap';
      r.append(img(goodPic(k)), d, b);
      return r;
    }),
  ];
}
export function sawWork(sid, v) {
  const w = S.works?.find(w => same(w, { sid, v }));
  if (!w || w.seen) return;
  w.seen = 1;
  save();
  badge();
  if (sideName === 'works') sideDraw?.();
}
function works() {
  const list = [...(S.works ?? [])].sort((a, b) => b.v - a.v);
  return [
    el(
      'p',
      '',
      list.length
        ? 'Every finished page is here, newest first. They stay even if a teammate rewrites their own.'
        : 'Nothing yet. A finished page will appear here by itself.',
    ),
    ...list.map(w => {
      const r = el('div', 'row wide'),
        d = el('div', '', w.title ?? w.text);
      d.append(
        el(
          'small',
          '',
          `${w.seen ? '' : 'New. '}${w.name}, ${new Date(w.v).toLocaleString('en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}`,
        ),
      );
      r.append(
        d,
        btn('Open', () => chat.openPage(w.sid, w.v, w.title ?? w.name), w.seen ? '' : 'main'),
      );
      return r;
    }),
  ];
}
const WHO = ['Dora next door', 'Postman', 'Corner café', 'School', 'Granny Vesta', 'Market', 'Bakery', 'Doctor Kim'];
function order() {
  const pool = ['carrot', 'lettuce', 'tomato', 'onion', 'potato', 'egg', 'salad', 'stew', 'omelet', 'burger'],
    a = pool[Math.floor(R() * pool.length)],
    b = pool[Math.floor(R() * pool.length)],
    n = k => (DISHES[k] ? 1 : 2 + Math.floor(R() * 4)),
    need = { [a]: n(a) };
  if (b !== a && R() < 0.6) need[b] = n(b);
  return {
    id: uid(),
    who: WHO[Math.floor(R() * WHO.length)],
    need,
    pay: Math.round(Object.entries(need).reduce((s, [k, n]) => s + GOODS[k].sell * n, 0) * 1.7 + 6),
  };
}
function orders() {
  while (S.orders.length < 3) S.orders.push(order());
  return [
    el('p', '', 'Orders pay almost twice as much as the pantry.'),
    ...S.orders.map(o => {
      const r = el('div', 'row wide'),
        d = el('div', '', o.who),
        b = el('div'),
        ok = have(o.need),
        go = btn(
          `Hand over for ${o.pay}`,
          () => {
            take(o.need);
            coins(o.pay);
            coinSound();
            S.orders.splice(S.orders.indexOf(o), 1, order());
            toast(`${o.who}: thank you!`);
            save();
            sideDraw();
            badge();
          },
          'main',
        );
      go.disabled = !ok;
      d.append(
        el(
          'small',
          '',
          Object.entries(o.need)
            .map(([k, n]) => `${GOODS[k].n} ${Math.min(S.inv[k] ?? 0, n)}/${n}`)
            .join(', '),
        ),
      );
      b.append(
        go,
        ' ',
        btn('✕', () => {
          S.orders.splice(S.orders.indexOf(o), 1, order());
          save();
          sideDraw();
          badge();
        }),
      );
      b.style.whiteSpace = 'nowrap';
      r.append(d, b);
      return r;
    }),
  ];
}
const B = {};
export function barDraw() {
  const list = [
    ['build', 'Build', 'B'],
    ['pick', 'Pickaxe', 'K'],
    ['store', 'Pantry', 'I'],
    ['orders', 'Orders', 'O'],
    ['works', 'Archive', 'L'],
    ['team', 'Team', 'Tab'],
    ['admin', 'Admin', 'T'],
    ['walk', 'Walk', 'F'],
    ['strip', 'Mini window', 'P'],
    ['mute', muted ? 'Sound: off' : 'Sound: on', 'M'],
  ];
  $('#bar').replaceChildren(
    ...list.map(([k, t, h]) => {
      const b = (B[k] = btn(
        t,
        () => press(k),
        mode === k || sideName === k || (k === 'pick' && tool?.pick) ? 'on' : '',
      ));
      b.append(el('kbd', '', h));
      return b;
    }),
  );
  badge();
}
function badge() {
  if (!S) return;
  for (const [b, n] of [
    [B.orders, S.orders.filter(o => have(o.need)).length],
    [B.works, S.works?.filter(w => !w.seen).length],
  ]) {
    b?.querySelector('em')?.remove();
    if (n) b?.append(el('em', '', n));
  }
}
function press(k) {
  if (k === 'walk') {
    if (pip) return toast('Walking works only in the main tab: close the mini window');
    setMode(null);
    side(null);
    chat.talk(null);
    walk();
    return barDraw();
  }
  if (walking()) {
    if (['build', 'pick', 'strip'].includes(k)) walk(false);
    else if (k !== 'mute') document.exitPointerLock();
  }
  if (k === 'build') setMode(mode === 'build' ? null : 'build');
  if (k === 'pick') {
    const on = !tool?.pick;
    setMode(null);
    setTool(on ? { pick: 1 } : null);
    if (on) toast('Pickaxe in hand. Click or hold on the soil next to the lift. K or Esc to put it away.', 3500);
    barDraw();
  }
  if (k === 'store') side(sideName === k ? null : k, 'Pantry', store);
  if (k === 'orders') side(sideName === k ? null : k, 'Orders', orders);
  if (k === 'works') side(sideName === k ? null : k, 'Work archive', works);
  if (k === 'team') side(sideName === k ? null : k, 'Team', chat.team);
  if (k === 'admin') chat.admin();
  if (k === 'mute') {
    muted = !muted;
    localStorage.setItem('house-mute', muted ? '1' : '0');
    if (muted) speechSynthesis?.cancel();
    barDraw();
  }
  if (k === 'strip') strip();
}
export const isMuted = () => muted;
export function menu(list, x, y) {
  const m = $('#menu');
  m.hidden = !list;
  if (!list) return;
  m.replaceChildren(
    ...list.map(([src, t, s, f, off]) => {
      const b = btn('', () => {
        menu(null);
        f();
      });
      b.append(img(src), t);
      if (s) b.append(el('span', '', s));
      b.disabled = !!off;
      return b;
    }),
  );
  m.style.left = m.style.top = '0';
  const r = m.getBoundingClientRect();
  m.style.left = clamp(x - r.width / 2, 10, Math.max(10, cw - r.width - 10)) + 'px';
  m.style.top = clamp(y - r.height - 18, 10, Math.max(10, ch - r.height - (pip ? 10 : 90))) + 'px';
}

// ---------- what a click does ----------
const ray = Object.assign(new THREE.Raycaster(), { layers: new THREE.Layers() }),
  mouse = new THREE.Vector2();
ray.layers.enable(1);
let cw = 1,
  ch = 1;
export function pick(e, far = Infinity) {
  ray.far = far;
  const r = cv.getBoundingClientRect();
  mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, (-(e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(mouse, camera);
  const hs = ray.intersectObject(world, true);
  for (const h of hs) {
    const u = h.object.userData;
    if (u.hit) return { point: h.point, ...u.hit };
    if (u.item) return { point: h.point, item: u.item };
  }
  return null;
}
const mins = s => (s < 60 ? `${Math.ceil(s)} s` : `${Math.ceil(s / 60)} min`);
export function label(h) {
  if (!h) return '';
  if (h.person) return h.person.name;
  if (h.dog) return 'Pet';
  if (h.hen) return 'Chicken';
  if (h.lamp) return `${TN[S.rooms[h.lamp].t ?? 0]}: change`;
  if (h.dirt) {
    const [c, l] = h.dirt.split(',').map(Number);
    return tool?.pick && canDig(c, l) ? `Dig, left: ${need(l) - (S.dug[h.dirt] ?? 0)}` : '';
  }
  if (h.item) {
    const o = objs.get(h.item);
    if (!o) return '';
    const i = o.i,
      d = o.d;
    if (mode === 'build') return `${d.n}: move`;
    if (d.plot) {
      if (!i.d?.crop) return 'Plant';
      const t = ripe(i),
        c = CROPS[i.d.crop];
      return t >= 1 ? `${c.n}: harvest` : `${c.n}: ready in ${mins((1 - t) * c.min * 60)}`;
    }
    if (d.stove)
      return i.d?.dish
        ? now() >= i.d.end
          ? `${DISHES[i.d.dish].n}: take`
          : `${DISHES[i.d.dish].n}: ready in ${mins((i.d.end - now()) / 1000)}`
        : 'Cook';
    if (d.coop) return eggs(i) ? `Collect eggs: ${eggs(i)}` : 'No eggs yet';
    if (d.trophy) return `${S.works?.find(w => same(w, i.d))?.title ?? 'Work'} (${i.d.name}): open`;
    if (d.depot) return 'Archive: all work';
    if (d.radio) return i.d?.on ? 'Turn the music off' : 'Turn the music on';
    if (d.k === 'arcade') return 'Play Snake';
    if (d.desk) {
      const p = S.staff.find(p => p.desk === i.id);
      return p ? `Desk: ${p.name}` : 'Free desk: hire';
    }
  }
  return '';
}
const EGG = 80000,
  eggs = i => Math.min(6, Math.floor((now() - (i.d?.t ?? now())) / EGG));
export function harvest(o) {
  const i = o.i,
    c = CROPS[i.d.crop],
    p = o.g.position.clone();
  p.y += 1.3;
  give(i.d.crop, c.get);
  burst(p, '#6fae52', 8);
  pop(p, `+${c.get} ${c.n.toLowerCase()}`);
  note(660, 0, 0.05, 0.1);
  note(880, 0.06, 0.05, 0.14);
  i.d = { last: i.d.crop };
  grow(o);
  save();
}
let lastSeed = null;
export const plant = (o, k) => {
  const c = CROPS[k],
    p = o.g.position.clone();
  p.y += 1;
  if (!pay(c.seed, p)) return;
  o.i.d = { crop: k, t: now() };
  lastSeed = k;
  grow(o);
  thud(700, 0.1, 0.09);
  note(392, 0.03, 0.04, 0.12);
  save();
};
function dig(k) {
  const [c, l] = k.split(',').map(Number);
  if (!canDig(c, l))
    return toast(
      l < shaft[0] ? 'Too deep. Dig out the room one floor up first.' : 'No way through. Dig from the lift.',
      2200,
    );
  const n = (S.dug[k] = (S.dug[k] ?? 0) + 1),
    d = dirt.get(k),
    p = new THREE.Vector3(cx(c) + (R() - 0.5) * 5, fy(l) + 1 + R() * 2.6, DEPTH + 0.4);
  burst(p, '#' + layer(p.y).getHexString(), 8);
  thud(420 + R() * 260, 0.28, 0.13);
  d.g.position.x = (R() - 0.5) * 0.12;
  setTimeout(() => {
    d.g.position.x = 0;
  }, 60);
  if (R() < 0.45) {
    give('stone');
    pop(p, '+1 stone');
  }
  crack(k);
  save();
  if (n >= need(l)) opened(c, l, k);
}
export function opened(c, l, k) {
  delete S.dug[k];
  const ws = [11, 6, 9, 3, 4];
  S.rooms[k] = { w: ws[Math.floor(R() * ws.length)], f: Math.floor(R() * FLOORS.length), t: 0 };
  const p = new THREE.Vector3(cx(c), fy(l) + 2, DEPTH);
  burst(p, '#' + layer(p.y).getHexString(), 40, 8);
  thud(200, 0.5, 0.5);
  [523, 659, 784].forEach((f, i) => note(f, i * 0.09, 0.05, 0.3));
  rebuild(c, l);
  const q = luck(c, l);
  if (q < 0.34) {
    const it = 'cry' + ((Math.floor(q * 97) % 3) + 1);
    give('@' + it);
    give('crystal', 2);
    toast(`Found a crystal. It is in “Build”, the “Finds” tab, and 2 crystals can be sold.`, 6500);
  } else if (q < 0.5) {
    give('@skull');
    toast('Found an ancient skull! It is in the “Finds” tab.', 6500);
  } else if (q < 0.72) {
    const n = 20 - l * 8;
    coins(n, p);
    coinSound();
    toast(`An old chest with ${n} coins inside`, 5000);
  } else toast('The new room is ready. Furnish it: “Build”.', 5000);
  save();
}
export function use(h, e) {
  // a plain click
  if (!h) return;
  if (h.person) return chat.talk(h.person);
  if (h.dog) {
    h.dog.happy = 2.5;
    h.dog.path = [];
    h.dog.wait = 3;
    note(700, 0, 0.05, 0.09, 'square');
    note(560, 0.1, 0.05, 0.1, 'square');
    return heart(h.dog.root.position);
  }
  if (h.hen) {
    note(900, 0, 0.04, 0.05, 'square');
    note(760, 0.09, 0.04, 0.07, 'square');
    return heart(new THREE.Vector3().copy(h.point));
  }
  if (h.lamp) {
    const o = S.rooms[h.lamp];
    o.t = ((o.t ?? 0) + 1) % 5;
    note(o.t === 4 ? 300 : 600, 0, 0.04, 0.06);
    lamps();
    return save();
  }
  if (h.dirt) {
    const [c, l] = h.dirt.split(',').map(Number);
    if (canDig(c, l) && !tool) toast('To dig, take the pickaxe: press K', 2500);
    return;
  }
  const o = objs.get(h.item);
  if (!o) return;
  const i = o.i,
    d = o.d;
  if (d.plot) {
    if (i.d?.crop) return ripe(i) >= 1 && harvest(o);
    return menu(
      Object.entries(CROPS).map(([k, c]) => [
        goodPic(k),
        c.n,
        `${mins(c.min * 60)}, price ${c.seed}`,
        () => plant(o, k),
        S.coins < c.seed,
      ]),
      e.clientX,
      e.clientY,
    );
  }
  if (d.stove) {
    if (i.d?.dish) {
      if (now() < i.d.end) return;
      const k = i.d.dish;
      i.d = {};
      give(k);
      pop(o.g.position.clone().setY(o.g.position.y + 2), `+ ${DISHES[k].n}`);
      note(784, 0, 0.05);
      note(1046, 0.1, 0.05, 0.3);
      o.pot?.parent?.remove(o.pot);
      o.pot = null;
      return save();
    }
    return menu(
      Object.entries(DISHES).map(([k, c]) => [
        goodPic(k),
        c.n,
        Object.entries(c.need)
          .map(([g, n]) => `${GOODS[g].n.toLowerCase()} ${S.inv[g] ?? 0}/${n}`)
          .join(', '),
        () => {
          take(c.need);
          i.d = { dish: k, end: now() + c.sec * 1000 };
          thud(3000, 0.06, 0.5);
          save();
        },
        !have(c.need),
      ]),
      e.clientX,
      e.clientY,
    );
  }
  if (d.coop) {
    const n = eggs(i);
    if (!n) return;
    i.d.t = now();
    give('egg', n);
    pop(o.g.position.clone().setY(3), `+${n} eggs`);
    note(880, 0, 0.05);
    return;
  }
  if (d.trophy) return chat.openPage(i.d.sid, i.d.v, i.d.name);
  if (d.depot) return pip ? toast('The archive opens in the main tab: close the mini window') : press('works');
  if (d.radio) {
    i.d = { on: !i.d?.on };
    note(500, 0, 0.04, 0.05);
    return save();
  }
  if (d.k === 'arcade') return snake();
  if (d.desk) {
    const p = chat.staff.find(p => p.s.desk === i.id);
    return p ? chat.talk(p) : chat.hire(i.id);
  }
}
export const heart = p => pop(p.clone().setY(p.y + 1.6), '♥');
const drag = { on: false };
let hover = null,
  digT = 0,
  aimed = null;
export const pointed = () => {
  if (!aimed && !walking()) return null;
  const h = walking() ? seen() : pick(aimed),
    p = walking() ? { x: view.tx, y: view.ty } : h2(aimed),
    i = h?.item && objs.get(h.item)?.i;
  return {
    room: key(colAt(p.x), lvlAt(p.y)),
    ...(i && { itemId: i.id, item: i.k }),
    ...(h?.person && { person: h.person.name }),
  };
};
cv.addEventListener('pointerdown', e => {
  if (walking()) return click();
  menu(null);
  cv.setPointerCapture(e.pointerId);
  const h = pick(e);
  Object.assign(drag, {
    on: true,
    x: e.clientX,
    y: e.clientY,
    sx: view.tx,
    sy: view.ty,
    moved: false,
    h,
    btn: e.button,
  });
  if (h?.dirt && tool?.pick && e.button === 0) {
    const [c, l] = h.dirt.split(',').map(Number);
    if (!canDig(c, l)) dig(h.dirt);
    else {
      drag.dig = h.dirt;
      digT = 0.22;
      dig(h.dirt);
    }
  }
});
cv.addEventListener('pointermove', e => {
  if (walking()) return;
  drag.cx = e.clientX;
  drag.cy = e.clientY;
  if (drag.on && !drag.dig) {
    const k = (2 * Math.tan((camera.fov * Math.PI) / 360) * view.d) / ch;
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 6) drag.moved = true;
    if (drag.moved && drag.h?.item && !tool && mode !== 'build') {
      const h = pick(e),
        o = h?.item && objs.get(h.item);
      if (o?.d.plot && ripe(o.i) >= 1) harvest(o);
      else if (
        o?.d.plot &&
        !o.i.d?.crop &&
        lastSeed &&
        objs.get(drag.h.item)?.d.plot &&
        S.coins >= CROPS[lastSeed].seed
      )
        plant(o, lastSeed);
      if (objs.get(drag.h.item)?.d.plot) return;
    }
    if (drag.moved) {
      view.tx = drag.sx - (e.clientX - drag.x) * k;
      view.ty = drag.sy + (e.clientY - drag.y) * k;
      bound();
    }
    return;
  }
  hover = aimed = e;
});
cv.addEventListener('pointerup', e => {
  if (walking()) return;
  const d = { ...drag };
  drag.on = false;
  drag.dig = null;
  if (d.moved || d.dig) return;
  if (e.button === 2) {
    setTool(null);
    return barDraw();
  }
  const h = pick(e);
  if (mode === 'build') {
    if (tool?.item) {
      aim(h);
      return put();
    }
    if (tool?.room) {
      const c = colAt(h2(e).x),
        l = lvlAt(h2(e).y);
      if (canBuild(c, l)) {
        if (l === 0 && S.items.some(i => i.l === 0 && i.c === c))
          return toast('The yard is occupied here. Move the things first: click them.');
        if (!pay(roomCost(c, l), new THREE.Vector3(cx(c), fy(l) + 2, 3))) return;
        S.rooms[key(c, l)] = { w: Math.floor(R() * 6), f: 0, t: 0 };
        rebuild(c, l);
        burst(new THREE.Vector3(cx(c), fy(l) + 1, DEPTH), '#e2cfae', 26, 7);
        thud(220, 0.4, 0.35);
        coins(0);
        save();
      }
      return;
    }
    const k = h?.floor ?? h?.wall ?? (h?.item && objs.get(h.item) && key(objs.get(h.item).i.c, objs.get(h.item).i.l));
    if (tool && S.rooms[k]) {
      const o = S.rooms[k],
        f = tool.wall != null ? 'w' : 'f',
        n = tool.wall ?? tool.floor;
      if (o[f] === n || !pay(5, h.point)) return;
      o[f] = n;
      const [c, l] = k.split(',').map(Number);
      buildRoom(c, l);
      lamps();
      thud(1800, 0.08, 0.2);
      return save();
    }
    if (!tool && h?.item) return pickUp(h.item);
    return;
  }
  use(h, e);
});
cv.addEventListener('contextmenu', e => e.preventDefault());
cv.addEventListener('pointerleave', () => {
  hover = null;
  $('#tip').hidden = true;
});
const h2 = e => {
  const r = cv.getBoundingClientRect();
  mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, (-(e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(mouse, camera);
  return (
    ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), -DEPTH), new THREE.Vector3()) ??
    new THREE.Vector3(999, 999, 0)
  );
};
const bound = () => {
  view.tx = clamp(view.tx, -52, 52);
  view.ty = clamp(view.ty, fy(BOTTOM) + 4, 20);
  view.td = clamp(view.td, 13, 125);
};
cv.addEventListener(
  'wheel',
  e => {
    e.preventDefault();
    if (walking()) return;
    const p = h2(e),
      k = Math.exp(e.deltaY * 0.0011),
      was = view.td;
    view.td = clamp(view.td * k, 13, 125);
    const q = 1 - view.td / was;
    if (p.x < 900) {
      view.tx += (p.x - view.tx) * q;
      view.ty += (p.y - view.ty) * q;
    }
    bound();
  },
  { passive: false },
);
cv.addEventListener('dblclick', e => {
  if (walking()) return;
  const h = pick(e);
  if (h?.dirt || h?.person || mode) return;
  const c = colAt(h2(e).x),
    l = lvlAt(h2(e).y);
  if (isRoom(c, l)) focus(c, l);
});
export const focus = (c, l) => {
  view.tx = cx(c);
  view.ty = fy(l) + 2;
  view.td = (17 / Math.min(1.5, camera.aspect)) * 1.25;
};
export const held = new Set(),
  typing = () => /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName);
addEventListener('keyup', e => held.delete(e.code));
addEventListener('blur', () => held.clear());
const onKey = e => {
  if (e.code === 'Escape') {
    if (typing()) document.activeElement.blur();
    if (!$('#paper').hidden) return chat.closePage();
    if (tool) {
      setTool(null);
      return barDraw();
    }
    if (!$('#menu').hidden) return menu(null);
    setMode(null);
    side(null);
    return chat.talk(null);
  }
  if (typing() || e.ctrlKey || e.metaKey || e.altKey) return;
  held.add(e.code);
  if (e.repeat) return;
  const m = {
    KeyB: 'build',
    KeyK: 'pick',
    KeyI: 'store',
    KeyO: 'orders',
    KeyL: 'works',
    Tab: 'team',
    KeyT: 'admin',
    KeyF: 'walk',
    KeyP: 'strip',
    KeyM: 'mute',
  }[e.code];
  if (m) {
    e.preventDefault();
    return press(m);
  }
  if (e.code === 'KeyR') rot = (rot + Math.PI / 4) % (Math.PI * 2);
  if (e.code === 'Delete' || e.code === 'Backspace') sell();
  if (e.code === 'Space') {
    e.preventDefault();
    if (!walking()) chat.next();
  }
  if (e.code === 'KeyV') chat.voice();
  if (e.code === 'KeyH' && !walking()) {
    view.tx = 0;
    view.ty = 3;
    view.td = 62;
  }
};
addEventListener('keydown', onKey);

// ---------- Snake on the arcade machine ----------
let snakeT = 0;
function snake() {
  clearInterval(snakeT);
  let s, d, q, f, n;
  const c = el('canvas');
  c.width = 320;
  c.height = 320;
  c.style.cssText = 'width:100%;border-radius:12px';
  const g = c.getContext('2d'),
    info = el('p', '', 'Arrows or WASD. A coin for every 5 apples.'),
    start = () => {
      s = [
        [8, 8],
        [7, 8],
        [6, 8],
      ];
      d = [1, 0];
      q = [];
      n = 0;
      f = [12, 8];
    };
  start();
  side('snake', 'Snake', () => [c, info]);
  const kd = e => {
    const m = {
      ArrowUp: [0, -1],
      KeyW: [0, -1],
      ArrowDown: [0, 1],
      KeyS: [0, 1],
      ArrowLeft: [-1, 0],
      KeyA: [-1, 0],
      ArrowRight: [1, 0],
      KeyD: [1, 0],
    }[e.code];
    if (m) {
      e.preventDefault();
      held.clear();
      e.stopImmediatePropagation();
      q.push(m);
    }
  };
  addEventListener('keydown', kd, true);
  snakeT = setInterval(() => {
    if (sideName !== 'snake') {
      clearInterval(snakeT);
      removeEventListener('keydown', kd, true);
      return;
    }
    const m = q.shift();
    if (m && m[0] !== -d[0]) d = m;
    const h = [s[0][0] + d[0], s[0][1] + d[1]];
    if (h.some(x => x < 0 || x > 15) || s.some(p => p[0] === h[0] && p[1] === h[1])) {
      const w = Math.floor(n / 5);
      if (w) {
        coins(w);
        coinSound();
      }
      info.textContent = `Score ${n}${w ? `, coins: ${w}` : ''}. Play again!`;
      thud(200, 0.2, 0.3);
      start();
      return;
    }
    s.unshift(h);
    if (h[0] === f[0] && h[1] === f[1]) {
      n++;
      note(600 + n * 20, 0, 0.04, 0.08, 'square');
      do f = [Math.floor(R() * 16), Math.floor(R() * 16)];
      while (s.some(p => p[0] === f[0] && p[1] === f[1]));
    } else s.pop();
    g.fillStyle = '#1b1e33';
    g.fillRect(0, 0, 320, 320);
    g.fillStyle = '#ff6b66';
    g.beginPath();
    g.arc(f[0] * 20 + 10, f[1] * 20 + 10, 8, 0, 7);
    g.fill();
    s.forEach((p, i) => {
      g.fillStyle = i ? '#6fdc9c' : '#ffd257';
      g.beginPath();
      g.roundRect(p[0] * 20 + 1, p[1] * 20 + 1, 18, 18, 6);
      g.fill();
    });
  }, 130);
}

// ---------- mini window on top of all programs ----------
const over = ['#menu', '#tip', '#toast', '#ear'].map($);
async function strip() {
  if (pip) return pip.close();
  if (!window.documentPictureInPicture) return toast('Only Chrome and Edge support the mini window');
  setMode(null);
  side(null);
  try {
    pip = await documentPictureInPicture.requestWindow({ width: 760, height: 300 });
  } catch (e) {
    return toast('The browser did not open the mini window: ' + e.message);
  }
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = new URL('style.css', location.href).href;
  pip.document.head.append(l);
  pip.document.body.className = 'mini';
  pip.document.body.append(stage, ...over);
  pip.addEventListener('keydown', e => {
    if (!['KeyB', 'KeyI', 'KeyO', 'KeyL', 'KeyT', 'KeyF', 'Tab', 'Space'].includes(e.code)) onKey(e);
  });
  pip.addEventListener('keyup', e => dispatchEvent(new KeyboardEvent('keyup', { code: e.code })));
  const back = { ...view };
  Object.assign(view, { tx: 0, ty: 4.6, td: 38 });
  size();
  run();
  pip.addEventListener('resize', size);
  pip.addEventListener('pagehide', () => {
    pip = null;
    document.body.prepend(stage);
    document.body.append(...over);
    Object.assign(view, { tx: back.tx, ty: back.ty, td: back.td });
    size();
    run();
  });
  toast('The house lives in the mini window. Close it to come back.', 8000);
}
function size() {
  const w = pip ?? window;
  cw = w.innerWidth;
  ch = w.innerHeight;
  camera.clearViewOffset();
  shift = 0;
  resize(cw, ch);
}
addEventListener('resize', () => pip || size());

// ---------- frame ----------
export let chat = null;
let shift = 0,
  last = performance.now(),
  slow = 0,
  tick = 0,
  puff = 0;
const smokeM = new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: 0.35, depthWrite: false }),
  smoke = [];
export const loopHooks = [];
function step() {
  const t = performance.now(),
    dt = Math.min(0.05, (t - last) / 1000),
    raw = (t - last) / 1000;
  last = t;
  const time = t / 1000,
    sp = walking() ? 0 : view.td * 0.75 * dt;
  if (walking()) stride(dt);
  if (held.has('KeyW') || held.has('ArrowUp')) view.ty += sp;
  if (held.has('KeyS') || held.has('ArrowDown')) view.ty -= sp;
  if (held.has('KeyA') || held.has('ArrowLeft')) view.tx -= sp;
  if (held.has('KeyD') || held.has('ArrowRight')) view.tx += sp;
  if (!walking()) bound();
  if (drag.dig && dirt.has(drag.dig)) {
    digT -= dt;
    if (digT <= 0) {
      digT = 0.24;
      dig(drag.dig);
    }
  }
  animals.forEach(a => a.update(dt));
  loopHooks.forEach(f => f(dt, time));
  if (car) car.position.y += clamp(carY - car.position.y, -10 * dt, 10 * dt);
  if (alarm.size) lamps(time);
  if ((tick += dt) > 0.5) {
    tick = 0;
    const d = new Date(),
      h = params.has('h') ? +params.get('h') : d.getHours() + d.getMinutes() / 60;
    night = clock(h);
    lamps(time);
    clouds.forEach(c => {
      c.material.color.setRGB(1 - night * 0.72, 1 - night * 0.7, 1 - night * 0.5);
      c.material.opacity = 0.85 - night * 0.35;
    });
    smokeM.color.setScalar(1 - night * 0.5);
    winM.color.setRGB(1 - night * 0.75, 1 - night * 0.7, 1 - night * 0.45);
    $('#time').textContent = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    for (const o of objs.values()) {
      if (o.d.plot) grow(o);
      if (o.d.coop) {
        const n = eggs(o.i);
        if ((o.eggs?.children.length ?? 0) !== n) {
          if (o.eggs) o.g.remove(o.eggs);
          o.eggs = new THREE.Group();
          for (let i = 0; i < n; i++) {
            const e = egg();
            e.position.set(0.35 + (i % 3) * 0.34, 0, 1.15 + Math.floor(i / 3) * 0.36);
            e.traverse(m => {
              m.userData.item = o.i.id;
            });
            o.eggs.add(e);
          }
          o.g.add(o.eggs);
        }
      }
      if (o.d.stove && o.i.d?.dish && !o.pot) {
        o.pot = model('k/pot_B_stew', { size: 0.95 });
        o.pot.position.set(0.45, 1.24, 0.1);
        o.g.add(o.pot);
      }
    }
    if (!$('#side').hidden && sideName === 'orders') badge();
  }
  for (const o of objs.values()) {
    const u = o.u;
    if (u.fish)
      u.fish.forEach((f, i) => {
        const a = time * (0.35 + i * 0.07) + i * 1.7;
        f.position.set(Math.sin(a) * 0.95, 1.45 + Math.sin(a * 1.7 + i) * 0.42, Math.cos(a * 0.9) * 0.25);
        f.rotation.y = Math.cos(a) > 0 ? 0 : Math.PI;
      });
    if (u.flames)
      u.flames.forEach((f, i) => {
        f.scale.set(1, 0.75 + Math.abs(Math.sin(time * (6 + i) + i)) * 0.6, 1);
        f.position.y = 0.42 + f.scale.y * 0.36;
      });
    if (u.leds)
      u.leds.forEach((l, i) => {
        l.visible = Math.sin(time * (3 + (i % 5)) + i * 2.3) > -0.4;
      });
    if (o.d.k === 'arcade' && tick === 0) demo(u.arcade, time);
    if (u.tv && tick === 0) telly(u.tv, time);
    if (o.d.stove && o.i.d?.dish) {
      if (now() < o.i.d.end) {
        if (R() < dt * 5) steam(o.g.position.x + 0.45, o.g.position.y + 1.7, o.g.position.z, 0.12);
      } else if (o.pot) o.pot.position.y = 1.24 + Math.abs(Math.sin(time * 4)) * 0.13;
    }
  }
  if ((puff -= dt) < 0 && roofG?.userData.smoke) {
    puff = 0.55;
    const p = roofG.userData.smoke;
    steam(p.x, p.y, p.z, 0.3);
  }
  for (let i = smoke.length; i--;) {
    const s = smoke[i];
    s.t += dt;
    s.m.position.y += dt * 1.1;
    s.m.position.x += dt * 0.25;
    s.m.scale.setScalar(s.s * (1 + s.t * 1.1));
    s.m.material.opacity = 0.32 * (1 - s.t / 3);
    if (s.t > 3) {
      scene.remove(s.m);
      s.m.material.dispose();
      smoke.splice(i, 1);
    }
  }
  for (let i = bits.length; i--;) {
    const b = bits[i];
    b.t -= dt;
    b.v.y -= 15 * dt;
    b.m.position.addScaledVector(b.v, dt);
    b.m.rotation.x += dt * 8;
    if (b.t < 0.3) b.m.scale.multiplyScalar(0.88);
    if (b.t < 0) {
      scene.remove(b.m);
      bits.splice(i, 1);
    }
  }
  clouds.forEach((c, i) => {
    c.position.x += dt * (0.35 + i * 0.04);
    if (c.position.x > 190) c.position.x = -190;
  });
  if (hover && !drag.on) {
    const e = hover;
    hover = null;
    const h = pick(e);
    if (tool?.item) aim(h);
    hoverBox.visible = false;
    if (tool?.room) {
      const p = h2(e),
        c = colAt(p.x),
        l = lvlAt(p.y);
      if (canBuild(c, l)) {
        hoverBox.visible = true;
        hoverBox.position.set(cx(c), fy(l) + LH / 2 - 0.3, DEPTH / 2);
        $('#tip').textContent = `Build for ${roomCost(c, l)}`;
      }
    }
    const tx = tool?.room ? (hoverBox.visible ? $('#tip').textContent : '') : tool && !tool.pick ? '' : label(h);
    $('#tip').hidden = !tx;
    $('#tip').textContent = tx;
    $('#tip').style.left = Math.min(cw - 220, e.clientX + 16) + 'px';
    $('#tip').style.top = e.clientY + 18 + 'px';
    cv.style.cursor = tool ? 'crosshair' : tx ? 'pointer' : 'grab';
  }
  const lift = mode === 'build' ? $('#shop').offsetHeight * 0.8 : 0;
  if (Math.abs(lift - shift) > 0.5) {
    shift += (lift - shift) * Math.min(1, dt * 12);
    camera.setViewOffset(cw, ch, 0, shift, cw, ch);
  } // the build menu does not cover the floor
  flushGlue();
  frame(dt);
  if (raw < 0.5) {
    slow = slow * 0.97 + raw * 0.03;
    if (slow > 0.021 && time > 12) {
      if (quality.ratio > 1) {
        quality.ratio = 1;
        size();
      } else if (quality.ao) {
        quality.ao = false;
        size();
      }
      slow = 0.016;
    }
  }
}
let turn = 0;
const run = () => {
  const id = ++turn,
    go = () => {
      if (id !== turn) return;
      step();
      (pip ?? window).requestAnimationFrame(go);
    };
  go();
}; // a minimised tab gets no frames, so the mini window counts its own
const steam = (x, y, z, s) => {
  const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), smokeM.clone());
  m.position.set(x + (R() - 0.5) * 0.3, y, z);
  m.scale.setScalar(s);
  scene.add(m);
  smoke.push({ m, s, t: 0 });
};
const demo = (m, t) => {
  const s = m.userData.screen,
    g = s.g;
  g.fillStyle = '#12132b';
  g.fillRect(0, 0, s.w, s.h);
  for (let i = 0; i < 6; i++) {
    g.fillStyle = ['#ff6b66', '#ffd257', '#6fdc9c'][i % 3];
    g.fillRect((i * 27 + t * 20) % s.w, 20 + (i % 3) * 26, 14, 10);
  }
  g.fillStyle = '#5ad8ff';
  g.fillRect(70 + Math.sin(t * 2) * 50, 118, 22, 9);
  s.t.needsUpdate = true;
};
const telly = (m, t) => {
  const s = m.userData.screen,
    g = s.g,
    d = g.createLinearGradient(0, 0, 0, s.h);
  d.addColorStop(0, `hsl(${(t * 6) % 360} 60% 55%)`);
  d.addColorStop(1, `hsl(${(t * 6 + 70) % 360} 60% 35%)`);
  g.fillStyle = d;
  g.fillRect(0, 0, s.w, s.h);
  g.fillStyle = '#fff3';
  for (let i = 0; i < 4; i++) {
    g.beginPath();
    g.arc(120 + Math.sin(t * 0.6 + i) * 80, 75 + Math.cos(t * 0.5 + i * 2) * 36, 16 + i * 6, 0, 7);
    g.fill();
  }
  s.t.needsUpdate = true;
};

// ---------- start ----------
(async () => {
  await document.fonts.load('700 26px Rubik', 'Яa');
  S = params.has('demo')
    ? fresh()
    : ((await fetch('/house.json')
        .then(r => r.json())
        .catch(() => null)) ?? fresh());
  if (params.has('rich')) S.coins = 5000;
  await preload([...FILES, 'k/pot_B_stew', ...PEOPLE, ...DOGS, CHICKEN], p => {
    $('#load i b').style.width = p * 100 + '%';
  });
  landscape();
  buildShaft();
  for (const k of Object.keys(S.rooms)) buildRoom(...k.split(',').map(Number));
  for (let l = -1; l >= BOTTOM; l--) for (let c = -COLS; c <= COLS; c++) buildDirt(c, l);
  buildRoof();
  mow();
  S.items = S.items.filter(i => ITEM[i.k]);
  const redo = [];
  for (const p of S.staff) {
    // a desk that vanished from hand came back on top of its replacement: keep the new one
    const a = S.items.find(i => i.id === p.desk),
      b =
        a &&
        S.items.find(
          i =>
            i !== a &&
            ITEM[i.k].desk &&
            i.c === a.c &&
            i.l === a.l &&
            Math.abs(i.x - a.x) < 1.5 &&
            Math.abs(i.z - a.z) < 1.2 &&
            !S.staff.some(q => q.desk === i.id),
        );
    if (!b) continue;
    p.desk = b.id;
    S.coins += Math.ceil(ITEM[a.k].p / 2);
    S.items = S.items.filter(
      i => i !== a && !(i.k === 'trophy' && i.d.sid === p.id && (i.c !== a.c || i.l !== a.l) && redo.push([p, i.d])),
    );
  }
  S.items.forEach(i => i.k === 'trophy' && keep({ ...i.d, seen: 1 }));
  S.items.forEach(place);
  redo.forEach(([p, d]) => trophy({ id: d.sid, desk: p.desk, arch: d.v, name: d.name, text: d.text }));
  dog(0);
  dog(1);
  while (S.orders.length < 3) S.orders.push(order());
  chat = startChat({ actorWorld, proxy });
  coins(0);
  barDraw();
  night = clock(12);
  Object.assign(view, { tx: 1, ty: 3.4, td: 62, x: 1, y: 6, d: 85 });
  size();
  run();
  window.game = {
    S,
    view,
    objs,
    chat,
    dig,
    focus,
    setMode,
    setTool,
    animals,
    renderer,
    scene,
    quality,
    press,
    project: (x, y, z) => project(new THREE.Vector3(x, y, z)),
    at: { cx, fy },
  };
  setTimeout(() => {
    $('#load').style.opacity = 0;
    setTimeout(() => $('#load').remove(), 700);
  }, 300);
})().catch(e => {
  $('#load p').textContent = 'Failed to load: ' + e.message;
  window.gameErrors?.push(e.stack ?? e.message);
  console.error(e);
});
