// Batching static geometry: hundreds of small parts are drawn as a few large chunks. The originals stay on layer 1 and are used for picking
import { THREE, scene } from './gfx.js';
const chunks = new Map(),
  dirty = new Set(),
  plain = new Map(),
  col = new THREE.Color(1, 1, 1),
  nm = new THREE.Matrix3(),
  v = new THREE.Vector3(),
  WHITE = new THREE.Color(1, 1, 1);
const matKey = m =>
  m.isMeshStandardMaterial && !m.map && !m.emissiveMap && !m.vertexColors && !m.transparent && !m.userData.live
    ? [
        'p',
        Math.round(m.roughness * 5),
        Math.round(m.metalness * 4),
        m.flatShading,
        m.side,
        m.emissive.getHex(),
        m.emissiveIntensity,
      ].join()
    : m.uuid;
const matOf = (k, m) => {
  if (k[0] !== 'p' || k[1] !== ',') return m;
  if (!plain.has(k)) plain.set(k, Object.assign(m.clone(), { color: WHITE.clone(), vertexColors: true }));
  return plain.get(k);
};
function gather(o, out) {
  if (o.userData.live || !o.visible) return;
  if (o.isMesh && !o.isSkinnedMesh && !o.isInstancedMesh && !Array.isArray(o.material) && !o.material.transparent)
    out.push(o);
  for (const c of o.children) gather(c, out);
}
function merge(list, inv) {
  // one mesh per material
  const groups = new Map();
  for (const o of list) {
    const k = matKey(o.material),
      q = k + '|' + o.castShadow + o.receiveShadow;
    if (!groups.has(q)) groups.set(q, { k, m: o.material, c: o.castShadow, r: o.receiveShadow, l: [] });
    groups.get(q).l.push(o);
  }
  const out = [],
    mw = new THREE.Matrix4();
  for (const { k, m, c, r, l } of groups.values()) {
    let n = 0,
      ni = 0;
    for (const o of l) {
      const g = o.geometry;
      n += g.attributes.position.count;
      ni += (g.index ?? g.attributes.position).count;
    }
    const P = new Float32Array(n * 3),
      N = new Float32Array(n * 3),
      T = new Float32Array(n * 2),
      M = matOf(k, m),
      C = M.vertexColors ? new Float32Array(n * 3) : null,
      I = new (n > 65535 ? Uint32Array : Uint16Array)(ni);
    let a = 0,
      b = 0;
    for (const o of l) {
      const g = o.geometry,
        p = g.attributes.position,
        h = g.attributes.normal,
        t = g.attributes.uv,
        gc = g.attributes.color,
        ix = g.index;
      mw.copy(o.matrixWorld);
      if (inv) mw.premultiply(inv);
      nm.getNormalMatrix(mw);
      const flip = mw.determinant() < 0;
      if (M !== m) col.copy(o.material.color);
      else col.copy(WHITE);
      for (let i = 0; i < p.count; i++) {
        const j = a + i;
        v.fromBufferAttribute(p, i)
          .applyMatrix4(mw)
          .toArray(P, j * 3);
        if (h)
          v.fromBufferAttribute(h, i)
            .applyMatrix3(nm)
            .normalize()
            .toArray(N, j * 3);
        if (t) {
          T[j * 2] = t.getX(i);
          T[j * 2 + 1] = t.getY(i);
        }
        if (C) {
          C[j * 3] = gc && M === m ? gc.getX(i) : col.r;
          C[j * 3 + 1] = gc && M === m ? gc.getY(i) : col.g;
          C[j * 3 + 2] = gc && M === m ? gc.getZ(i) : col.b;
        }
      }
      const c = (ix ?? p).count;
      for (let i = 0; i < c; i += 3)
        for (let q = 0; q < 3; q++) {
          const e = i + (flip ? [0, 2, 1][q] : q);
          I[b++] = a + (ix ? ix.getX(e) : e);
        }
      a += p.count;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(T, 2));
    if (C) g.setAttribute('color', new THREE.BufferAttribute(C, 3));
    g.setIndex(new THREE.BufferAttribute(I, 1));
    const o = new THREE.Mesh(g, M);
    o.castShadow = c;
    o.receiveShadow = r;
    out.push(o);
  }
  return out;
}
export function glue(key, root) {
  if (!chunks.has(key)) chunks.set(key, { key, l: +(key.split(',')[1] ?? 0), roots: new Set(), g: null });
  chunks.get(key).roots.add(root);
  root.userData.chunk = key;
  dirty.add(key);
} // hand an item or a room over to a chunk
export function unglue(root) {
  const k = root?.userData.chunk;
  if (k == null) return;
  chunks.get(k)?.roots.delete(root);
  delete root.userData.chunk;
  dirty.add(k);
}
export function flushGlue() {
  for (const k of dirty) {
    const c = chunks.get(k);
    if (!c) continue;
    if (c.g) {
      scene.remove(c.g);
      c.g.children.forEach(m => m.geometry.dispose());
    }
    const list = [];
    for (const r of c.roots) {
      r.updateWorldMatrix(true, true);
      gather(r, list);
    }
    c.g = new THREE.Group();
    const was = c.on;
    for (const o of list) {
      o.layers.set(1);
      o.matrixAutoUpdate = false;
    }
    if (list.length) c.g.add(...merge(list));
    c.g.matrixAutoUpdate = false;
    c.g.visible = was ?? true;
    scene.add(c.g);
  }
  dirty.clear();
}
export function showLevels(f) {
  for (const c of chunks.values()) {
    c.on = f(c);
    if (c.g) c.g.visible = c.on;
  }
}
export function fuse(g) {
  // a moving thing as one chunk, in its own coordinates
  g.updateWorldMatrix(true, true);
  const list = [];
  gather(g, list);
  const out = merge(list, g.matrixWorld.clone().invert()),
    data = list[0]?.userData.item;
  for (const o of list) o.parent.remove(o);
  for (const c of [...g.children]) if (c.isGroup && !c.children.length) g.remove(c);
  if (out.length) g.add(...out);
  if (data)
    out.forEach(o => {
      o.userData.item = data;
    });
  return g;
}
export function fuseRig(root) {
  // a person or an animal: all parts of one skin become one mesh, colours go into the vertices
  const l = [];
  root.traverse(o => {
    if (
      o.isSkinnedMesh &&
      !Array.isArray(o.material) &&
      !o.material.map &&
      !o.material.transparent &&
      !o.morphTargetInfluences
    )
      l.push(o);
  });
  const a = l[0];
  if (!a) return;
  const same = l.filter(
    o =>
      o.skeleton.bones.length === a.skeleton.bones.length &&
      o.skeleton.bones.every(
        (b, i) =>
          b === a.skeleton.bones[i] &&
          o.skeleton.boneInverses[i].elements.every(
            (e, j) => Math.abs(e - a.skeleton.boneInverses[i].elements[j]) < 1e-4,
          ),
      ) &&
      o.bindMatrix.equals(a.bindMatrix),
  );
  /* vertex positions come from the bones, not the mesh node, so parts from different groups fit too */ if (same.length < 2)
    return;
  const n = same.reduce((s, o) => s + o.geometry.attributes.position.count, 0),
    at = {
      position: [Float32Array, 3],
      normal: [Float32Array, 3],
      color: [Float32Array, 3],
      skinIndex: [Uint16Array, 4],
      skinWeight: [Float32Array, 4],
    },
    I = [],
    g = new THREE.BufferGeometry();
  for (const k in at) at[k].push(new at[k][0](n * at[k][1]));
  let q = 0;
  for (const o of same) {
    const e = o.geometry,
      c = e.attributes.position.count,
      m = o.material.color;
    for (const k in at) {
      const [, w, arr] = at[k],
        s = e.attributes[k];
      for (let i = 0; i < c; i++)
        for (let j = 0; j < w; j++) arr[(q + i) * w + j] = k === 'color' ? [m.r, m.g, m.b][j] : s.getComponent(i, j);
    }
    for (let i = 0, z = (e.index ?? e.attributes.position).count; i < z; i++)
      I.push(q + (e.index ? e.index.getX(i) : i));
    q += c;
  }
  for (const k in at) g.setAttribute(k, new THREE.BufferAttribute(at[k][2], at[k][1]));
  g.setIndex(I);
  const m = new THREE.SkinnedMesh(g, Object.assign(a.material.clone(), { color: WHITE.clone(), vertexColors: true }));
  m.position.copy(a.position);
  m.quaternion.copy(a.quaternion);
  m.scale.copy(a.scale);
  m.castShadow = m.receiveShadow = true;
  m.frustumCulled = false;
  a.parent.add(m);
  m.bind(a.skeleton, a.bindMatrix);
  m.bindMatrixInverse.copy(a.bindMatrixInverse);
  same.forEach(o => o.removeFromParent());
}
