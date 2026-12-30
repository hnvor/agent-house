// Catalogue: what can be placed in the house, and model assembly. Furniture and kitchen: KayKit (CC0); people, animals and plants: Quaternius (CC0); electronics: Kenney (CC0)
import { THREE, std, rng, tex } from './gfx.js';
import { GLTFLoader } from './lib/addons/loaders/GLTFLoader.js';
import { RoundedBoxGeometry } from './lib/addons/geometries/RoundedBoxGeometry.js';
import { clone as cloneSkin } from './lib/addons/utils/SkeletonUtils.js';
THREE.Cache.enabled = true;
const loader = new GLTFLoader(),
  files = new Map(),
  packs = {};
export const load = name => {
  if (!files.has(name))
    files.set(
      name,
      loader.loadAsync(`models/${name}${name[0] === 'c' ? '.glb' : '.gltf'}`).then(g => {
        g.scene.traverse(o => {
          if (!o.isMesh) return;
          o.castShadow = o.receiveShadow = true;
          if (name[0] !== 'c') {
            packs[name[0]] ??= Object.assign(o.material, { roughness: 0.72, metalness: 0 });
            o.material = packs[name[0]];
          }
        });
        return g;
      }),
    );
  return files.get(name);
};
const done = new Map();
export const got = name => done.get(name); // already loaded, right away
export async function preload(names, tick) {
  let n = 0;
  await Promise.all(
    names.map(async f => {
      done.set(f, await load(f));
      tick(++n / names.length);
    }),
  );
  for (const [k, f] of [
    ['k', 'restaurantbits'],
    ['f', 'furniturebits'],
  ]) {
    const m = packs[k],
      t = await new THREE.TextureLoader().loadAsync(`models/${k}/${f}_texture.png`);
    t.flipY = false;
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    m.map = t;
    m.needsUpdate = true;
  }
} // the shared texture of a set is loaded separately: now and then it arrives empty from the models themselves
const box3 = new THREE.Box3(),
  v3 = new THREE.Vector3();
export function model(name, { size, h, wall, y } = {}) {
  // a copy with its centre at zero and its bottom on the floor
  const src = done.get(name);
  if (!src) throw new Error('No model ' + name);
  const o = name[0] === 'c' ? cloneSkin(src.scene) : src.scene.clone(),
    g = new THREE.Group();
  g.add(o);
  o.updateMatrixWorld(true);
  box3.setFromObject(o);
  box3.getSize(v3);
  const k = h ? h / v3.y : size ? size / Math.max(v3.x, v3.z) : 1;
  o.scale.multiplyScalar(k);
  o.updateMatrixWorld(true);
  box3.setFromObject(o);
  const c = box3.getCenter(new THREE.Vector3());
  o.position.x -= c.x;
  o.position.z -= wall ? box3.min.z : c.z;
  o.position.y -= wall ? c.y : box3.min.y;
  if (y) o.position.y += y;
  return g;
}
const sh = o => {
  o.castShadow = o.receiveShadow = true;
  return o;
};
export const rbox = (w, h, d, m, x = 0, y = 0, z = 0, r = 0.06) => {
  const o = sh(new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1)), m));
  o.position.set(x, y + h / 2, z);
  return o;
};
export const cyl = (r1, r2, h, m, x = 0, y = 0, z = 0, n = 20) => {
  const o = sh(new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, n), m));
  o.position.set(x, y + h / 2, z);
  return o;
};
const M = {};
export const mat = (c, o = {}) => (M[c + JSON.stringify(o)] ??= std(c, o));
export const glow = (c, k = 1.5) => (M['g' + c + k] ??= std('#111', { emissive: c, emissiveIntensity: k }));
THREE.Object3D.prototype.add = (add =>
  function (...a) {
    return add.apply(this, a.filter(Boolean));
  })(THREE.Object3D.prototype.add); // optional parts: add(x, y && z)
const grp = (...a) => {
    const g = new THREE.Group();
    g.add(...a.filter(Boolean));
    return g;
  },
  at = (o, x, y, z, ry = 0) => {
    o.position.set(x, y, z);
    o.rotation.y = ry;
    return o;
  };

// ---------- screen: a live picture on canvas ----------
export function screen(w, h, pw = 256, ph = 160) {
  const c = document.createElement('canvas');
  c.width = pw;
  c.height = ph;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    std('#000', { emissive: '#fff', emissiveMap: t, emissiveIntensity: 1.1, roughness: 0.3 }),
  );
  m.userData.screen = { g: c.getContext('2d'), t, w: pw, h: ph };
  return m;
}
function pc(o) {
  // monitor, keyboard, mug
  const s = screen(1.06, 0.64),
    dark = mat('#2b2e3d', { roughness: 0.4 }),
    g = grp(
      rbox(1.18, 0.76, 0.08, dark, 0, 0.28, 0),
      cyl(0.05, 0.05, 0.3, dark),
      cyl(0.26, 0.3, 0.05, dark),
      at(s, 0, 0.66, 0.045),
    );
  o.userData.screen = s;
  return g;
}
function desk(top, kind) {
  const g = new THREE.Group(),
    wood = mat(top, { roughness: 0.55 }),
    leg = mat('#3a3d4f', { roughness: 0.4 });
  g.add(
    rbox(2.3, 0.12, 1.5, wood, 0.35, 0.98, 0, 0.05),
    rbox(0.1, 0.98, 1.3, leg, 1.38, 0, 0),
    rbox(0.1, 0.98, 1.3, leg, -0.68, 0, 0),
    rbox(0.72, 0.7, 1.2, wood, 0.95, 0.26, 0, 0.04),
  );
  for (let i = 0; i < 2; i++) g.add(rbox(0.3, 0.06, 0.04, mat('#e9dcc3'), 0.95, 0.42 + i * 0.3, 0.61));
  const m = at(pc(g), 0.62, 1.1, -0.12, -0.8);
  g.add(
    m,
    at(rbox(0.7, 0.04, 0.26, mat('#e8e6e2')), -0.18, 1.1, 0.1, Math.PI / 2 - 0.1),
    cyl(0.09, 0.08, 0.18, mat('#e2574c'), 0.1, 1.1, 0.55),
  );
  if (kind === 'books') g.add(at(model('f/book_set'), 1.12, 1.1, 0.4, 0.3));
  if (kind === 'lamp') g.add(at(model('f/lamp_table', { h: 0.8 }), 1.15, 1.1, 0.4));
  if (kind === 'plant') g.add(at(model('f/cactus_small_A'), 1.15, 1.1, 0.42));
  g.add(at(model('f/chair_C'), -1.3, 0, 0.05, Math.PI / 2));
  g.userData.seat = { x: -1.22, z: 0.05, y: 0.62, r: Math.PI / 2 };
  return g;
}

// ---------- plants ----------
const leafG = new THREE.SphereGeometry(1, 7, 5);
leafG.scale(0.16, 0.5, 0.05);
leafG.translate(0, 0.46, 0);
const tuft = (n, c, s, spread) => {
  const g = new THREE.Group();
  for (let i = 0; i < n; i++) {
    const l = sh(new THREE.Mesh(leafG, mat(c)));
    l.rotation.set(0, (i / n) * 6.28 + i, 0);
    l.rotateX(spread * (0.6 + (i % 3) * 0.3));
    l.scale.setScalar(s * (0.8 + (i % 2) * 0.3));
    g.add(l);
  }
  return g;
};
export const CROPS = {
  // seed, crop, minutes to ripen, yield, price each
  carrot: { n: 'Carrot', seed: 2, sell: 2, min: 0.75, get: 3, m: 'k/food_ingredient_carrot' },
  lettuce: { n: 'Lettuce', seed: 4, sell: 4, min: 2, get: 3, m: 'k/food_ingredient_lettuce' },
  tomato: { n: 'Tomatoes', seed: 6, sell: 5, min: 5, get: 4, m: 'k/food_ingredient_tomato' },
  onion: { n: 'Onion', seed: 6, sell: 7, min: 8, get: 3, m: 'k/food_ingredient_onion' },
  potato: { n: 'Potatoes', seed: 8, sell: 8, min: 12, get: 4, m: 'k/food_ingredient_potato' },
  pumpkin: { n: 'Pumpkin', seed: 20, sell: 45, min: 40, get: 2, m: 'c/bvLvqnU1jX' },
};
export function crop(kind, t) {
  // a plant from sprout to harvest
  const g = new THREE.Group(),
    s = 0.25 + t * 0.75;
  for (const x of [-0.95, 0, 0.95]) {
    const p = new THREE.Group();
    p.position.set(x, 0, x ? 0.08 : -0.1);
    p.rotation.y = x * 5;
    if (kind === 'carrot')
      p.add(
        tuft(7, '#4fa64a', s, 0.45),
        t > 0.6 && at(model('k/food_ingredient_carrot', { h: 0.7 }), 0, -0.5 + t * 0.12, 0),
      );
    else if (kind === 'lettuce')
      p.add(
        t < 0.35
          ? tuft(5, '#8cc95a', s, 0.8)
          : at(model('k/food_ingredient_lettuce', { size: 0.25 + t * 0.55 }), 0, -0.06, 0),
      );
    else if (kind === 'tomato') {
      p.add(
        cyl(0.03, 0.03, 1.5 * s, mat('#9b7448')),
        tuft(6, '#3f8f45', s * 1.1, 0.7),
        at(tuft(6, '#4a9c4c', s * 0.9, 0.8), 0, 0.6 * s, 0),
      );
      if (t > 0.7)
        for (let i = 0; i < 4; i++)
          p.add(
            at(
              model('k/food_ingredient_tomato', { size: 0.3 }),
              Math.cos(i * 1.9) * 0.27,
              0.25 + i * 0.22,
              Math.sin(i * 1.9) * 0.27,
            ),
          );
    } else if (kind === 'onion')
      p.add(
        tuft(6, '#5fae6a', s * 1.1, 0.22),
        t > 0.6 && at(model('k/food_ingredient_onion', { size: 0.4 }), 0, -0.16, 0),
      );
    else if (kind === 'potato') {
      p.add(tuft(9, '#3d8550', s, 0.7), at(tuft(6, '#4c9a5c', s * 0.7, 0.5), 0, 0.3 * s, 0));
      if (t >= 1)
        p.add(
          at(model('k/food_ingredient_potato', { size: 0.34 }), 0.3, -0.08, 0.2),
          at(model('k/food_ingredient_potato', { size: 0.3 }), -0.28, -0.08, 0.25),
        );
    } else
      p.add(
        tuft(8, '#3f8a47', s * 0.9, 1.1),
        t > 0.5 && at(model('c/bvLvqnU1jX', { size: 0.2 + t * 0.62 }), 0.05, -0.04, 0.12),
      );
    g.add(p);
  }
  return g;
}
export const DISHES = {
  salad: { n: 'Lettuce', need: { lettuce: 1, tomato: 1 }, sec: 15, sell: 16, m: 'k/food_ingredient_lettuce_chopped' },
  stew: { n: 'Stew', need: { carrot: 2, potato: 1 }, sec: 30, sell: 24, m: 'k/food_stew' },
  omelet: { n: 'Omelette', need: { egg: 2, onion: 1 }, sec: 25, sell: 34, m: 'k/food_ingredient_potato_mashed' },
  burger: {
    n: 'Veggie burger',
    need: { tomato: 1, lettuce: 1, onion: 1 },
    sec: 40,
    sell: 32,
    m: 'k/food_vegetableburger',
  },
  dinner: { n: 'Festive dinner', need: { potato: 2, pumpkin: 1, egg: 1 }, sec: 60, sell: 130, m: 'k/food_dinner' },
};
export const GOODS = {
  egg: { n: 'Eggs', sell: 5 },
  stone: { n: 'Stone', sell: 1 },
  crystal: { n: 'Crystals', sell: 18 },
  ...CROPS,
  ...DISHES,
};

function tree(kind, r = rng(kind * 77 + 5)) {
  const g = new THREE.Group(),
    trunk = mat('#7a5236'),
    cs = ['#5d9c4b', '#6fae52', '#4f8b4a'];
  if (kind === 2) {
    g.add(cyl(0.16, 0.24, 1, trunk));
    for (let i = 0; i < 4; i++) {
      const c = sh(new THREE.Mesh(new THREE.ConeGeometry(1.25 - i * 0.25, 1.3, 9), mat(['#3f7a55', '#478560'][i % 2])));
      c.position.y = 1.3 + i * 0.72;
      c.rotation.y = i;
      g.add(c);
    }
    return g;
  }
  g.add(cyl(0.15, 0.27, 1.9, trunk));
  for (let i = 0; i < 6; i++) {
    const b = sh(
      new THREE.Mesh(new THREE.IcosahedronGeometry(0.62 + r() * 0.42, 2), mat(cs[i % 3], { flatShading: false })),
    );
    b.position.set((r() - 0.5) * 1.5, 2.2 + r() * 1.25, (r() - 0.5) * 1.1);
    b.scale.y = 0.86;
    g.add(b);
  }
  if (kind === 1)
    for (let i = 0; i < 9; i++) {
      const a = sh(new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), mat('#e2473f', { roughness: 0.4 })));
      a.position.set((r() - 0.5) * 2, 1.9 + r() * 1.5, 0.55 + r() * 0.45);
      g.add(a);
    }
  return g;
}
export const makeTree = tree;
function tank() {
  const g = new THREE.Group(),
    w = mat('#3a3d4f');
  g.add(rbox(2.4, 0.8, 1, w), rbox(2.4, 0.1, 1, w, 0, 2.15, 0), rbox(2.3, 0.08, 0.9, mat('#e6cf96'), 0, 0.8, 0));
  const water = new THREE.Mesh(
    new THREE.BoxGeometry(2.3, 1.3, 0.9),
    std('#4fb8d8', {
      transparent: true,
      opacity: 0.3,
      roughness: 0.1,
      emissive: '#1b7fa8',
      emissiveIntensity: 0.7,
      depthWrite: false,
    }),
  );
  water.position.y = 1.5;
  g.add(water);
  g.userData.fish = [];
  for (let i = 0; i < 6; i++) {
    const f = new THREE.Group(),
      c = ['#ff8a3c', '#ffd84d', '#ef5a6f'][i % 3],
      b = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 8), glow(c, 0.55));
    b.scale.set(1.3, 0.8, 0.5);
    const t = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.16, 4), glow(c, 0.55));
    t.rotation.z = -Math.PI / 2;
    t.position.x = -0.2;
    t.scale.z = 0.4;
    f.add(b, t);
    g.add(f);
    g.userData.fish.push(f);
  }
  for (let i = 0; i < 4; i++) g.add(at(tuft(4, '#3fae6c', 0.7, 0.15), -0.8 + i * 0.5, 0.86, -0.15));
  return g;
}
function crystal(c) {
  const g = new THREE.Group(),
    m = std(c, { emissive: c, emissiveIntensity: 0.75, roughness: 0.15 });
  for (const [x, h, r, t] of [
    [0, 1.5, 0.26, 0],
    [0.32, 0.95, 0.19, -0.35],
    [-0.3, 1.05, 0.2, 0.32],
    [0.05, 0.6, 0.16, 0.1],
  ]) {
    const k = sh(new THREE.Mesh(new THREE.CylinderGeometry(r * 0.72, r, h, 6), m)),
      tip = sh(new THREE.Mesh(new THREE.ConeGeometry(r * 0.72, r * 1.6, 6), m));
    k.position.y = h / 2;
    tip.position.y = h + r * 0.8;
    const p = grp(k, tip);
    p.position.set(x, 0, x ? 0.05 : -0.12);
    p.rotation.z = t;
    g.add(p);
  }
  g.add(at(rbox(1.1, 0.16, 0.9, mat('#5d5470')), 0, 0.02, 0));
  return g;
}
function skull() {
  const m = mat('#e9dfc6'),
    g = grp(rbox(1.2, 0.3, 0.8, mat('#6b4a34')));
  const h = sh(new THREE.Mesh(new THREE.SphereGeometry(0.42, 18, 14), m));
  h.scale.set(1.15, 0.95, 0.9);
  h.position.set(-0.18, 0.78, 0);
  g.add(h, rbox(0.72, 0.3, 0.5, m, 0.32, 0.52, 0, 0.14), rbox(0.6, 0.12, 0.44, m, 0.3, 0.36, 0, 0.05));
  for (const z of [-0.33, 0.33]) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), mat('#2b2230'));
    e.position.set(0.02, 0.86, z);
    g.add(e);
  }
  for (let i = 0; i < 5; i++) {
    const t = sh(new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.13, 5), m));
    t.rotation.x = Math.PI;
    t.position.set(0.15 + i * 0.11, 0.49, 0.23);
    g.add(t);
  }
  return g;
}
function radio() {
  const g = grp(
    rbox(1, 0.62, 0.42, mat('#c65a3f', { roughness: 0.4 }), 0, 0, 0, 0.12),
    rbox(0.86, 0.46, 0.04, mat('#f0dcb8'), 0, 0.08, 0.21),
  );
  g.add(at(cyl(0.16, 0.16, 0.05, mat('#5a3a2a')), -0.2, 0.15, 0.25));
  g.children[2].rotation.x = Math.PI / 2;
  g.children[2].position.set(-0.2, 0.31, 0.24);
  g.add(
    rbox(0.26, 0.1, 0.03, glow('#ffd27a', 1.2), 0.24, 0.34, 0.24),
    rbox(0.02, 0.7, 0.02, mat('#cfd2da'), 0.4, 0.6, -0.1),
  );
  return g;
}
function depot() {
  // shelving with boxes and a sign, a click opens the list of all work
  const g = new THREE.Group(),
    m = mat('#3f4560', { roughness: 0.4, metalness: 0.3 }),
    w = mat('#b98a56', { roughness: 0.6 }),
    r = rng(31),
    sign = screen(2.3, 0.46, 460, 92),
    c = sign.userData.screen.g;
  for (const x of [-1.35, 1.35]) for (const z of [-0.38, 0.38]) g.add(rbox(0.09, 2.75, 0.09, m, x, 0, z, 0.02));
  for (let i = 0; i < 3; i++) {
    const y = 0.16 + i * 0.86;
    g.add(rbox(2.8, 0.08, 0.9, w, 0, y, 0, 0.02));
    for (let x = -1.22; x < 0.95;) {
      const k = 0.3 + r() * 0.4,
        h = 0.38 + r() * 0.26;
      g.add(
        rbox(
          k,
          h,
          0.62,
          mat(['#d9a066', '#e2574c', '#3f8fd0', '#f0b63c', '#4fae7c', '#c98f5a'][Math.floor(r() * 6)]),
          x + k / 2,
          y + 0.08,
          0,
          0.03,
        ),
        rbox(k * 0.6, 0.13, 0.02, mat('#fff6e4'), x + k / 2, y + 0.2, 0.32, 0.01),
      );
      x += k + 0.05;
    }
  }
  c.fillStyle = '#262a44';
  c.fillRect(0, 0, 460, 92);
  c.fillStyle = '#ffd257';
  c.font = '700 58px Rubik';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText('ARCHIVE', 230, 50);
  sign.position.set(0, 3, 0.42);
  g.add(rbox(2.5, 0.6, 0.1, m, 0, 2.7, 0.35), sign);
  return g;
}
function rack() {
  const g = grp(rbox(1.2, 2.6, 1.1, mat('#2d3042', { roughness: 0.4 })));
  g.userData.leds = [];
  for (let i = 0; i < 7; i++) {
    g.add(rbox(1.04, 0.26, 0.06, mat('#454a63'), 0, 0.22 + i * 0.33, 0.55));
    for (let k = 0; k < 4; k++) {
      const l = new THREE.Mesh(
        new THREE.BoxGeometry(0.06, 0.06, 0.03),
        std('#000', { emissive: ['#5dffb0', '#4fc3ff', '#ffcf4a'][(i + k) % 3], emissiveIntensity: 2 }),
      );
      l.position.set(-0.38 + k * 0.13, 0.35 + i * 0.33, 0.595);
      g.add(l);
      g.userData.leds.push(l);
    }
  }
  return g;
}
function fire() {
  const g = grp(
    rbox(2.6, 0.2, 1, mat('#8d8790')),
    rbox(0.5, 1.7, 0.9, mat('#a39ba0'), -1, 0.2, 0),
    rbox(0.5, 1.7, 0.9, mat('#a39ba0'), 1, 0.2, 0),
    rbox(2.7, 0.28, 1.05, mat('#7a5236'), 0, 1.9, 0),
    rbox(1.6, 1.7, 0.1, mat('#2b2230'), 0, 0.2, -0.35),
    rbox(1.6, 2, 0.7, mat('#a39ba0'), 0, 2.15, -0.1),
  );
  for (let i = 0; i < 3; i++) {
    const l = cyl(0.1, 0.1, 1.1, mat('#6b4028'), 0, 0, 0, 8);
    l.rotation.set(0, i * 0.5 - 0.5, Math.PI / 2);
    l.position.set(0, 0.3 + (i === 1 ? 0.16 : 0), 0);
    g.add(l);
  }
  g.userData.flames = [];
  for (let i = 0; i < 5; i++) {
    const f = new THREE.Mesh(
      new THREE.ConeGeometry(0.17, 0.75, 7),
      new THREE.MeshBasicMaterial({ color: ['#ffb03a', '#ff7a2a', '#ffe07a'][i % 3], transparent: true, opacity: 0.9 }),
    );
    f.position.set(-0.4 + i * 0.2, 0.75, 0.05 + (i % 2) * 0.1);
    g.add(f);
    g.userData.flames.push(f);
  }
  return g;
}
function arcade() {
  const g = grp(
    rbox(1.2, 2.5, 1.1, mat('#5b3f9c', { roughness: 0.4 })),
    rbox(1.24, 0.4, 1.2, glow('#ff5aa0', 0.9), 0, 2.2, 0.02),
    rbox(1.1, 0.16, 0.5, mat('#2b2e3d'), 0, 1.05, 0.65),
  );
  const s = at(screen(0.94, 0.8, 160, 140), 0, 1.72, 0.56);
  g.add(
    s,
    cyl(0.03, 0.03, 0.2, mat('#ddd'), -0.25, 1.2, 0.7),
    at(sh(new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), mat('#ff4a4a'))), -0.25, 1.42, 0.7),
    cyl(0.06, 0.06, 0.05, mat('#ffd84d'), 0.15, 1.2, 0.7),
    cyl(0.06, 0.06, 0.05, mat('#4fd8c0'), 0.33, 1.2, 0.74),
  );
  g.userData.arcade = s;
  return g;
}
function coop() {
  const g = grp(rbox(2.1, 0.14, 1.7, mat('#8a5f3e'), 0, 0.5, 0), rbox(1.9, 1.3, 1.5, mat('#d9584a'), 0, 0.62, 0));
  for (const x of [-0.85, 0.85]) for (const z of [-0.6, 0.6]) g.add(rbox(0.16, 0.55, 0.16, mat('#6b4630'), x, 0, z));
  g.add(rbox(0.62, 0.8, 0.06, mat('#3a2a2a'), -0.35, 0.74, 0.74), rbox(0.5, 0.5, 0.06, mat('#fff1d0'), 0.5, 1, 0.75));
  for (const s of [-1, 1]) {
    const r = rbox(1.35, 0.1, 1.9, mat('#6e4b38'), s * 0.52, 2.1, 0);
    r.rotation.z = -s * 0.62;
    g.add(r);
  }
  const f = sh(new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 1.44, 3), mat('#d9584a')));
  f.rotation.set(Math.PI / 2, Math.PI, 0);
  f.scale.z = 0.55;
  f.position.y = 2.05;
  g.add(f);
  const ramp = rbox(0.5, 0.06, 1.1, mat('#a87a50'), -0.35, 0.28, 1.2);
  ramp.rotation.x = 0.5;
  g.add(ramp);
  return g;
}
const bed = lamp => {
  const g = new THREE.Group(),
    w = mat('#9a6a42');
  g.add(
    rbox(3.2, 0.5, 0.14, w, 0, 0, 0.68),
    rbox(3.2, 0.5, 0.14, w, 0, 0, -0.68),
    rbox(0.14, 0.5, 1.4, w, 1.53, 0, 0),
    rbox(0.14, 0.5, 1.4, w, -1.53, 0, 0),
    rbox(3, 0.4, 1.3, mat('#4e3426', { roughness: 1 }), 0, 0, 0),
  );
  if (lamp) {
    g.add(
      rbox(0.1, 2.6, 0.1, mat('#cfd3dc'), -1.5, 0, -0.68),
      rbox(0.1, 2.6, 0.1, mat('#cfd3dc'), 1.5, 0, -0.68),
      rbox(3.1, 0.12, 0.5, mat('#e8ebf0'), 0, 2.55, -0.5),
      rbox(2.8, 0.05, 0.3, glow('#e79bff', 2.2), 0, 2.5, -0.48),
    );
  }
  g.userData.soil = 0.4;
  return g;
};
function board() {
  const s = screen(2.3, 1.3, 460, 260),
    g = grp(rbox(2.5, 1.5, 0.1, mat('#c9ccd6'), 0, -0.75, 0.06));
  s.position.z = 0.13;
  s.material.emissiveIntensity = 0.75;
  g.add(s);
  const c = s.userData.screen.g;
  c.fillStyle = '#f4f6f4';
  c.fillRect(0, 0, 460, 260);
  c.lineWidth = 5;
  const col = ['#d84a4a', '#3a7bd0', '#3a9c5c'];
  for (let i = 0; i < 3; i++) {
    c.fillStyle = ['#ffe27a', '#ffb0a0', '#a8e0c8'][i];
    c.fillRect(24 + i * 88, 26 + i * 12, 66, 60);
  }
  c.strokeStyle = col[1];
  c.beginPath();
  c.moveTo(40, 220);
  c.lineTo(130, 170);
  c.lineTo(220, 196);
  c.lineTo(330, 120);
  c.stroke();
  c.strokeStyle = col[0];
  c.beginPath();
  c.arc(380, 70, 38, 0, 6.3);
  c.stroke();
  s.userData.screen.t.needsUpdate = true;
  return g;
}
function tv() {
  const s = screen(2, 1.15, 240, 140),
    g = grp(rbox(2.2, 1.35, 0.1, mat('#23252f', { roughness: 0.3 }), 0, -0.67, 0.07));
  s.position.z = 0.13;
  g.add(s);
  g.userData.tv = s;
  return g;
}
function neon(text, c) {
  const t = tex(512, 160, (g, w, h) => {
    g.fillStyle = '#000';
    g.fillRect(0, 0, w, h);
    g.font = '700 96px Rubik';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.strokeStyle = '#fff';
    g.lineWidth = 5;
    g.strokeText(text, w / 2, h / 2 + 6);
    g.globalAlpha = 0.35;
    g.lineWidth = 16;
    g.strokeText(text, w / 2, h / 2 + 6);
  });
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(2.6, 0.82),
    new THREE.MeshBasicMaterial({
      map: t,
      color: new THREE.Color(c).multiplyScalar(2),
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
    }),
  );
  m.position.z = 0.13;
  return grp(rbox(2.7, 0.95, 0.1, mat('#2a2238', { roughness: 0.6 }), 0, -0.475, 0.05), m);
}
const cooler = () =>
  grp(
    rbox(0.7, 1.3, 0.7, mat('#e9edf2')),
    cyl(0.28, 0.28, 0.6, std('#7fc8ef', { transparent: true, opacity: 0.75, roughness: 0.1 }), 0, 1.3, 0),
    rbox(0.3, 0.12, 0.1, mat('#4a90d0'), 0, 0.95, 0.36),
  );
const bench = () => {
  const w = mat('#a8724a');
  return grp(
    rbox(2.4, 0.12, 0.8, w, 0, 0.55, 0.1),
    rbox(2.4, 0.5, 0.1, w, 0, 0.85, -0.32),
    rbox(0.14, 0.6, 0.7, mat('#3a3d4f'), -1, 0, 0.1),
    rbox(0.14, 0.6, 0.7, mat('#3a3d4f'), 1, 0, 0.1),
  );
};
const lantern = () =>
  grp(
    cyl(0.07, 0.1, 2.6, mat('#2f3344')),
    cyl(0.26, 0.2, 0.14, mat('#2f3344'), 0, 2.55, 0, 8),
    at(new THREE.Mesh(new THREE.SphereGeometry(0.23, 16, 12), glow('#ffd58a', 2.4)), 0, 2.85, 0),
    cyl(0.05, 0.3, 0.18, mat('#2f3344'), 0, 3.05, 0, 8),
  );
const fence = () => {
  const w = mat('#f0e6d6'),
    g = grp(rbox(2.6, 0.12, 0.08, w, 0, 0.35, 0), rbox(2.6, 0.12, 0.08, w, 0, 0.75, 0));
  for (let i = 0; i < 6; i++) g.add(rbox(0.2, 1.05, 0.1, w, -1.15 + i * 0.46, 0, 0.04, 0.05));
  return g;
};
const flowers = () => {
  const g = grp(rbox(1.8, 0.4, 0.6, mat('#b0614c'))),
    r = rng(9);
  for (let i = 0; i < 9; i++) {
    const f = tuft(5, '#4f9c50', 0.5, 0.35),
      b = sh(
        new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), mat(['#ff7a9a', '#ffd84d', '#fff', '#b58cff'][i % 4])),
      );
    b.position.y = 0.52;
    b.scale.y = 0.6;
    f.add(b);
    f.position.set(-0.75 + i * 0.19, 0.36, (r() - 0.5) * 0.3);
    g.add(f);
  }
  return g;
};

// KayKit frames are empty, so the pictures are drawn here
const ART = [
    (g, w, h) => {
      const s = g.createLinearGradient(0, 0, 0, h);
      s.addColorStop(0, '#f7a86b');
      s.addColorStop(1, '#fbe3a4');
      g.fillStyle = s;
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#fff4d0';
      g.beginPath();
      g.arc(w * 0.68, h * 0.42, h * 0.15, 0, 7);
      g.fill();
      ['#c8687a', '#7f5a8c', '#3f4672'].forEach((c, i) => {
        g.fillStyle = c;
        g.beginPath();
        g.moveTo(0, h);
        for (let x = 0; x <= w; x += 4)
          g.lineTo(x, h * (0.55 + i * 0.13) + Math.sin(x * (0.02 + i * 0.008) + i * 2) * h * 0.09);
        g.lineTo(w, h);
        g.fill();
      });
    },
    (g, w, h) => {
      g.fillStyle = '#6fb3b0';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#f0b04a';
      g.beginPath();
      g.ellipse(w / 2, h * 0.98, w * 0.3, h * 0.3, 0, 0, 7);
      g.fill();
      g.beginPath();
      g.arc(w / 2, h * 0.5, w * 0.25, 0, 7);
      g.fill();
      for (const s of [-1, 1]) {
        g.beginPath();
        g.moveTo(w / 2 + s * w * 0.24, h * 0.5);
        g.lineTo(w / 2 + s * w * 0.22, h * 0.2);
        g.lineTo(w / 2 + s * w * 0.05, h * 0.34);
        g.fill();
      }
      g.fillStyle = '#33283a';
      for (const s of [-1, 1]) {
        g.beginPath();
        g.ellipse(w / 2 + s * w * 0.1, h * 0.48, w * 0.032, h * 0.045, 0, 0, 7);
        g.fill();
      }
      g.fillStyle = '#e8717a';
      g.beginPath();
      g.arc(w / 2, h * 0.57, w * 0.03, 0, 7);
      g.fill();
    },
    (g, w, h) => {
      g.fillStyle = '#f2e6d0';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#e0604f';
      g.beginPath();
      g.arc(w * 0.4, h * 0.42, h * 0.2, 0, 7);
      g.fill();
      g.fillStyle = '#3f7fa8';
      g.fillRect(w * 0.5, h * 0.4, w * 0.24, h * 0.38);
      g.fillStyle = '#f0b63c';
      g.beginPath();
      g.moveTo(w * 0.2, h * 0.82);
      g.lineTo(w * 0.4, h * 0.5);
      g.lineTo(w * 0.56, h * 0.82);
      g.fill();
    },
  ],
  artMat = [];
const pic = (n, p, m, a) => ({
  n,
  p,
  wall: 1,
  files: [m],
  mk: () => {
    const g = model(m, W),
      b = new THREE.Box3().setFromObject(g),
      s = b.getSize(new THREE.Vector3()),
      q = new THREE.Mesh(
        new THREE.PlaneGeometry(s.x - s.y * 0.3, s.y * 0.7),
        (artMat[a] ??= std('#fff', {
          map: tex(256, Math.round((256 * s.y * 0.7) / (s.x - s.y * 0.3)), ART[a]),
          roughness: 0.8,
        })),
      );
    q.position.set((b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, b.min.z + s.z * 0.8);
    q.receiveShadow = true;
    g.add(q);
    return g;
  },
});
const f = (n, p, m, o = {}) => ({ n, p, mk: () => model(m, o), files: [m], ...(o.wall && { wall: 1 }), ...o.x });
const top = { x: { small: 1 } },
  W = { wall: 1 };
export const CAT = {
  Work: {
    desk1: { n: 'Computer desk', p: 40, mk: () => desk('#c98f5a', 'books'), desk: 1 },
    desk2: { n: 'White desk', p: 45, mk: () => desk('#e8e4da', 'plant'), desk: 1 },
    desk3: { n: 'Dark desk', p: 45, mk: () => desk('#6b4636', 'lamp'), desk: 1 },
    board: { n: 'Whiteboard', p: 25, mk: board, wall: 1 },
    rack: { n: 'Server', p: 60, mk: rack },
    depot: { n: 'Work archive', p: 60, mk: depot, depot: 1 },
    shelfb: f('Bookshelf', 14, 'f/shelf_B_large_decorated', W),
    shelfs: f('Small shelf', 9, 'f/shelf_B_small_decorated', W),
    cab: f('Cabinet with things', 22, 'f/cabinet_medium_decorated'),
    cabs: f('Nightstand', 14, 'f/cabinet_small_decorated'),
    cooler: { n: 'Water cooler', p: 20, mk: cooler, visit: 1 },
  },
  Furniture: {
    couch: f('Sofa', 36, 'f/couch_pillows', { x: { sit: 0.62, visit: 1 } }),
    arm: f('Armchair', 24, 'f/armchair_pillows', { x: { sit: 0.62, visit: 1 } }),
    low: f('Low table', 16, 'f/table_low'),
    tab: f('Table', 18, 'f/table_medium'),
    tabs: f('Small table', 10, 'f/table_small'),
    round: f('Round table', 24, 'k/table_round_A_small_decorated'),
    chair: f('Chair', 8, 'f/chair_A', { x: { sit: 0.62 } }),
    chairb: f('Blue chair', 8, 'f/chair_B', { x: { sit: 0.62 } }),
    stool: f('Stool', 6, 'f/chair_stool'),
    bed: f('Bed', 34, 'f/bed_single_A'),
    bed2: f('Double bed', 60, 'f/bed_double_A'),
    lampf: f('Floor lamp', 16, 'f/lamp_standing'),
    fire: { n: 'Fireplace', p: 90, mk: fire, visit: 1 },
  },
  Kitchen: {
    stove: f('Stove', 50, 'k/stove_multi_decorated', { x: { stove: 1 } }),
    count: f('Countertop', 16, 'k/kitchencounter_straight_decorated'),
    counta: f('Tiled counter', 16, 'k/kitchencounter_straight_A_decorated'),
    sink: f('Sink', 24, 'k/kitchencounter_sink_backsplash'),
    fridge: f('Fridge', 45, 'k/fridge_A_decorated', { h: 2.7 }),
    ktab: f('Kitchen table', 24, 'k/kitchentable_A_large_decorated'),
    oven: f('Oven', 40, 'k/oven'),
    kcab: f('Cupboard', 18, 'k/kitchencabinet', W),
    hood: f('Extractor hood', 22, 'k/extractorhood', W),
    crate: f('Crate of tomatoes', 10, 'k/crate_tomatoes', { size: 1.3 }),
    crate2: f('Crate of carrots', 10, 'k/crate_carrots', { size: 1.3 }),
    pot: f('Pot', 6, 'k/pot_A_stew', { size: 0.9, ...top }),
    jar: f('Jar', 3, 'k/jar_B_medium', top),
  },
  Comfort: {
    rug1: f('Oval rug', 14, 'f/rug_oval_A', { x: { flat: 1 } }),
    rug2: f('Striped rug', 14, 'f/rug_rectangle_stripes_B', { x: { flat: 1 } }),
    rug3: f('Rug', 14, 'f/rug_rectangle_A', { x: { flat: 1 } }),
    pic1: pic('Painting', 10, 'f/pictureframe_large_B', 0),
    pic2: pic('Portrait', 8, 'f/pictureframe_large_A', 1),
    pic3: pic('Small frame', 5, 'f/pictureframe_small_B', 2),
    plant1: f('Monstera', 12, 'c/bfLOqIV5uP', { h: 1.5 }),
    plant2: f('Fern', 10, 'c/IBLX2Jz90O', { h: 0.9, ...top }),
    cact: f('Cactus', 7, 'f/cactus_medium_A', top),
    lampt: f('Table lamp', 9, 'f/lamp_table', top),
    books: f('Books', 4, 'f/book_set', top),
    tank: { n: 'Aquarium', p: 70, mk: tank, visit: 1 },
    radio: { n: 'Radio with music', p: 35, mk: radio, small: 1, radio: 1 },
    tv: { n: 'TV', p: 55, mk: tv, wall: 1 },
    arcade: { n: 'Arcade machine', p: 120, mk: arcade, visit: 1 },
    neon1: { n: 'Neon “Coffee”', p: 40, mk: () => neon('COFFEE', '#ff8a5a'), wall: 1 },
    neon2: { n: 'Neon “Home”', p: 40, mk: () => neon('HOME', '#5ad8ff'), wall: 1 },
  },
  Farm: {
    bed: null,
    plot: { n: 'Garden bed', p: 12, mk: () => bed(), plot: 1, yard: 1 },
    plotl: { n: 'Garden bed with lamp', p: 34, mk: () => bed(1), plot: 1, room: 1 },
    coop: { n: 'Coop, 2 chickens', p: 80, mk: coop, yard: 1, coop: 1 },
    tree1: { n: 'Apple tree', p: 20, mk: () => tree(1), yard: 1 },
    tree2: { n: 'Fir', p: 16, mk: () => tree(2), yard: 1 },
    tree0: { n: 'Tree', p: 14, mk: () => tree(0), yard: 1 },
    bench: { n: 'Bench', p: 14, mk: bench, sit: 0.66, visit: 1 },
    lant: { n: 'Street lamp', p: 18, mk: lantern, yard: 1 },
    fence: { n: 'Fence', p: 4, mk: fence, yard: 1 },
    flow: { n: 'Flower bed', p: 8, mk: flowers },
  },
  Finds: {
    cry1: { n: 'Blue crystal', p: 0, mk: () => crystal('#4fa8ff'), find: 1 },
    cry2: { n: 'Pink crystal', p: 0, mk: () => crystal('#ff6fb5'), find: 1 },
    cry3: { n: 'Green crystal', p: 0, mk: () => crystal('#5fe0a0'), find: 1 },
    skull: { n: 'Ancient skull', p: 0, mk: skull, find: 1 },
  },
};
delete CAT.Farm.bed;
export const ITEM = {};
for (const [tab, list] of Object.entries(CAT))
  for (const [k, d] of Object.entries(list)) ITEM[k] = Object.assign(d, { k, tab });
ITEM.trophy = {
  k: 'trophy',
  n: 'Work',
  p: 0,
  wall: 1,
  trophy: 1,
  files: ['f/pictureframe_large_B'],
  mk: () => {
    const g = model('f/pictureframe_large_B', { wall: 1 }),
      s = screen(1.62, 0.86, 256, 136);
    s.position.z = 0.2;
    s.material.emissiveIntensity = 0.8;
    g.add(s);
    g.userData.trophy = s;
    return g;
  },
};
export const FILES = [
  ...new Set([
    'f/chair_C',
    'f/book_set',
    'f/lamp_table',
    'f/cactus_small_A',
    ...Object.values(ITEM).flatMap(d => d.files ?? []),
    ...Object.values(CROPS).map(c => c.m),
    ...Object.values(DISHES).map(c => c.m),
  ]),
];
export const PEOPLE = [
    'kZ3DmIoGip',
    'gKLBoRsyKe',
    'JFrLIKqvCH',
    '7pn3R6hPvE',
    'Yg2bQZO6Hj',
    'nIItLV9nxS',
    'qJ2gsTUBHL',
  ].map(n => 'c/' + n),
  DOGS = ['c/y4wdQpg767'],
  CHICKEN = 'c/Z3RCoCYss4';
