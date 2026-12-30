// First-person walk: the same house, but with a front wall, ground before it and your own feet
import {
  THREE,
  renderer,
  scene,
  view,
  RW,
  SHAFT,
  DEPTH,
  ROOMH,
  LH,
  COLS,
  cx,
  fy,
  colAt,
  std,
  tex,
  surface,
  WALLS,
} from './gfx.js';
import { ITEM, mat, makeTree } from './items.js';
import { fuse, showLevels } from './batch.js';
import {
  $,
  S,
  objs,
  isRoom,
  shaft,
  callCabin,
  cabinFor,
  moveCabin,
  freeCabin,
  animals,
  chat,
  held,
  holed,
  windows,
  pick,
  label,
  use,
  menu,
  toast,
  flat,
  thud,
} from './game.js';
const EYE = 1.78,
  BODY = 0.32,
  EDGE = 3.05,
  REACH = 4.5,
  clamp = THREE.MathUtils.clamp,
  me = { x: 0, z: 4.2, y: 0, l: 0, yaw: 0, pitch: 0, step: 0, vx: 0, vz: 0 },
  cam = { p: new THREE.Vector3(), yaw: 0, pitch: 0 },
  cv = renderer.domElement,
  dot = Object.assign(document.createElement('div'), { className: 'aim' }),
  v = new THREE.Vector3();
dot.hidden = true;
document.body.append(dot);
let front = null,
  sign = '',
  lawn = null,
  aimed = null,
  t = 0;
export const walking = () => !!view.walk,
  center = () => {
    const r = cv.getBoundingClientRect();
    return { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 };
  };

function facade() {
  // front walls and the back facade are visible only while walking
  const s =
    JSON.stringify(Object.entries(S.rooms).map(([k, r]) => [k, r.w, windows(...k.split(',').map(Number))])) + shaft;
  if (s === sign) return;
  sign = s;
  if (front) {
    front.children.forEach(m => m.geometry?.dispose());
    scene.remove(front);
  }
  front = new THREE.Group();
  front.visible = walking();
  scene.add(front);
  const pane = (w, h, m, x, y, z, back, holes = []) => {
      const p = new THREE.Mesh(holed(w, h, back ? holes.map(([a, b]) => [-a, b]) : holes), m);
      p.position.set(x, y + h / 2, z);
      if (back) p.rotation.y = Math.PI;
      p.userData.own = 1;
      p.receiveShadow = true;
      front.add(p);
      return p;
    },
    out = mat('#e2cfae'),
    win = (x, y, z, back) => {
      const g = ITEM.window.mk(true);
      g.position.set(x, y, z);
      if (back) g.rotation.y = Math.PI;
      g.traverse(o => {
        o.castShadow = false;
      });
      front.add(g);
    },
    sill = mat('#f7efe0'),
    hole = (x, y) => {
      // an opening through the front wall: frames on both sides and reveals
      win(x, y, DEPTH - 0.1, true);
      win(x, y, DEPTH + 0.34);
      for (const [w, h, a, b] of [
        [2.4, 0.1, 0, 0.83],
        [2.4, 0.1, 0, -0.83],
        [0.1, 1.7, 1.17, 0],
        [0.1, 1.7, -1.17, 0],
      ]) {
        const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.4), sill);
        o.position.set(x + a, y + b, DEPTH + 0.12);
        front.add(o);
      }
    };
  for (const [k, r] of Object.entries(S.rooms)) {
    const [c, l] = k.split(',').map(Number),
      x = cx(c),
      y = fy(l),
      w = pane(
        RW,
        ROOMH,
        std('#fff', { map: surface(WALLS, r.w), roughness: 0.85 }),
        x,
        y,
        DEPTH - 0.07,
        true,
        l < 0
          ? []
          : [
              [-2.6, 2.3],
              [2.6, 2.3],
            ],
      ),
      u = w.geometry.attributes.uv;
    for (let i = 0; i < u.count; i++) u.setX(i, (u.getX(i) * RW) / 4.3);
    if (l < 0) continue;
    const ws = windows(c, l);
    pane(RW, LH, out, x, y - 0.3, DEPTH + 0.32, false, [
      [-2.6, 2.6],
      [2.6, 2.6],
    ]);
    pane(
      RW,
      LH,
      out,
      x,
      y - 0.3,
      -0.12,
      true,
      ws.map(([a, b]) => [a, b + 0.3]),
    );
    for (const d of [-2.6, 2.6]) hole(x + d, y + 2.3);
    for (const [a, b] of ws) win(x + a, y + b, -0.14, true);
  }
  for (let l = shaft[0]; l <= shaft[1]; l++) {
    for (const s of [-1, 1]) {
      const f = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.12, 3.5), mat('#4a4e6b'));
      f.position.set(s * (SHAFT / 2 - 0.2), fy(l) - 0.05, 1.72);
      f.receiveShadow = true;
      front.add(f);
    }
    if (l >= 0) pane(SHAFT, LH, out, 0, fy(l) - 0.3, -0.12, true);
    if (l === 0) continue;
    pane(SHAFT, ROOMH, mat('#4a4e6b'), 0, fy(l), DEPTH - 0.07, true, l > 0 ? [[0, 2.3]] : []);
    if (l > 0) {
      pane(SHAFT, LH, out, 0, fy(l) - 0.3, DEPTH + 0.32, false, [[0, 2.6]]);
      hole(0, fy(l) + 2.3);
    }
  }
  fuse(front);
}
function meadow() {
  lawn = new THREE.Group();
  const m = std('#fff', {
      roughness: 1,
      map: tex(
        512,
        512,
        (g, w, h, q) => {
          g.fillStyle = '#79b04e';
          g.fillRect(0, 0, w, h);
          for (let i = 0; i < 5000; i++) {
            g.globalAlpha = 0.28;
            g.fillStyle = ['#5d9440', '#94c862', '#6aa547'][i % 3];
            g.fillRect(q() * w, q() * h, 2, 5 + q() * 9);
          }
          g.globalAlpha = 1;
        },
        45,
        24,
      ),
    }),
    p = new THREE.Mesh(new THREE.PlaneGeometry(360, 190), m);
  p.rotation.x = -Math.PI / 2;
  p.position.set(0, -0.02, DEPTH + 0.28 + 95);
  p.receiveShadow = true;
  lawn.add(p);
  const path = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 16), mat('#cdb58c', { roughness: 1 }));
  path.rotation.x = -Math.PI / 2;
  path.position.set(0, 0.01, DEPTH + 8.2);
  path.receiveShadow = true;
  lawn.add(path);
  for (let i = 0; i < 34; i++) {
    const a = (i * 0.618) % 1,
      o = makeTree(i % 3);
    o.position.set((a - 0.5) * 150, 0, 26 + ((i * 7) % 34));
    o.scale.setScalar(1 + (i % 4) * 0.25);
    o.traverse(q => {
      q.castShadow = false;
    });
    lawn.add(o);
  }
  fuse(lawn);
  scene.add(lawn);
}
function cull() {
  // other floors behind walls are not drawn, but the yard shows all rooms through windows and rooms show the yard
  const L = (me.y + 0.01) / LH,
    out = me.l === 0 && !me.ride && cell(me.x, me.z, 0) === 'yard',
    top = L > -0.99,
    by = l => (out ? l > -0.5 : Math.abs(l - L) < 0.99 || (top && Math.abs(l) < 0.5));
  showLevels(c => c.key === 'shaft' || (c.key === 'land' ? top : c.key === 'roof' ? Math.abs(L) < 0.99 : by(c.l)));
  for (const a of [...animals, ...chat.staff]) a.root.visible = by(a.root.position.y / LH);
  lawn.visible = top;
}
export function cutaway(on) {
  if (!front) return;
  front.visible = lawn.visible = !on;
  dot.hidden = on;
  showLevels(() => true);
  for (const a of [...animals, ...chat.staff]) a.root.visible = true;
  if (!on) cull();
} // a cutaway snapshot during a walk

// ---------- where you can stand ----------
const cell = (x, z, l) => {
  if (z > 0 && z < DEPTH + 0.2) {
    const c = colAt(x);
    if (c === 0 ? l >= shaft[0] && l <= shaft[1] : isRoom(c, l)) return c;
  }
  return l === 0 ? 'yard' : null;
};
const side = c => (c === 'yard' ? 9 : c);
function free(x, z) {
  // from one cell to another only through an opening
  const l = me.l,
    a = cell(me.x, me.z, l),
    dx = Math.sign(x - me.x) * BODY,
    dz = Math.sign(z - me.z) * BODY,
    b = cell(x + dx, z + dz, l);
  if (b == null) return false;
  if (a !== b) {
    const doorX = me.z > 3.05 && me.z < DEPTH - 0.35,
      doorZ = l === 0 && Math.abs(me.x) < SHAFT / 2 - 0.4;
    if (dz ? !(doorZ && side(a) * side(b) === 0 && me.z > 3) : !doorX) return false;
  }
  if (a !== 'yard' && dx)
    for (const s of [-1, 1]) {
      const n = cell(x + dx, z + s * BODY, l);
      if (n !== b && n !== a && !(l === 0)) return false;
    }
  if (a !== 'yard' && dz && z + dz < 0.3) return false;
  if (a !== 'yard' && l !== 0 && z + dz > DEPTH - 0.15) return false;
  if (a === 0 && b === 0 && (z < 1.1 || (z < EDGE && me.z >= EDGE && !cabinFor(me, me.y)))) return false;
  if (b === 'yard' && (Math.abs(x) > 62 || z < -14 || z > 34)) return false;
  if (a !== 'yard' && dx === 0 && a !== b && !(l === 0)) return false;
  for (const o of objs.values()) {
    if (o.i.l !== l || o.d.wall || flat(o.d)) continue;
    let q = (o.box ??= new THREE.Box3().setFromObject(o.g));
    if (/^tree/.test(o.i.k)) q = { min: { x: o.i.x - 0.3, z: o.i.z - 0.3 }, max: { x: o.i.x + 0.3, z: o.i.z + 0.3 } };
    const hit = (X, Z) =>
      X > q.min.x - BODY + 0.1 && X < q.max.x + BODY - 0.1 && Z > q.min.z - BODY + 0.1 && Z < q.max.z + BODY - 0.1;
    if (hit(x, z) && !hit(me.x, me.z)) return false;
  }
  return true;
}

// ---------- entering and leaving ----------
export function walk(on = !walking()) {
  if (on === walking()) return;
  if (on) {
    if (!lawn) meadow();
    facade();
    const c = colAt(view.tx),
      l = Math.round((view.ty - 2) / LH);
    if (c && isRoom(c, l)) Object.assign(me, { x: cx(c), l, z: 4.1, ride: null, out: 0 });
    else Object.assign(me, { x: 0, l: 0, z: 4.2, ride: null, out: 0 });
    me.y = fy(me.l);
    me.yaw = me.pitch = 0;
    view.walk = cam;
    cam.p.set(me.x, me.y + EYE, me.z);
    grab();
    toast('Mouse: look, WASD: walk, Shift: run. In the lift Space goes up, C goes down. Click: act. F: leave.', 9000);
  } else {
    cutaway(true);
    freeCabin(me);
    me.want = null;
    view.walk = null;
    if (document.pointerLockElement) document.exitPointerLock();
    view.td = 30;
    view.tx = me.x;
    view.ty = fy(me.l) + 2;
    view.x = view.tx;
    view.y = view.ty;
    $('#tip').hidden = true;
  }
  if (on) cull();
  else front.visible = lawn.visible = false;
  front.visible = !!on;
  dot.hidden = !on;
  document.body.classList.toggle('walk', !!on);
  held.clear();
}
const locked = () => document.pointerLockElement === cv,
  grab = () => cv.requestPointerLock()?.catch?.(() => {}); // right after Esc the browser holds the mouse for a second: the next click will work
addEventListener('mousemove', e => {
  if (!walking() || !locked()) return;
  me.yaw -= clamp(e.movementX, -200, 200) * 0.0022;
  me.pitch = clamp(me.pitch - clamp(e.movementY, -200, 200) * 0.0022, -1.45, 1.45);
});
export function click() {
  menu(null);
  if (!locked()) return grab();
  if (!aimed) return;
  const h = aimed,
    e = center(),
    d = objs.get(h.item)?.d;
  if (h.person || d?.plot || d?.stove || d?.desk || d?.trophy || d?.k === 'arcade') document.exitPointerLock();
  use(h, e);
  if ($('#menu').hidden && $('#talk').hidden && $('#side').hidden && $('#paper').hidden) grab();
}
export const seen = () => aimed;

export function stride(dt) {
  const on = k => (held.has(k) ? 1 : 0),
    f = on('KeyW') + on('ArrowUp') - on('KeyS') - on('ArrowDown'),
    s = on('KeyD') + on('ArrowRight') - on('KeyA') - on('ArrowLeft'),
    n = Math.hypot(f, s),
    sp = (on('ShiftLeft') ? 7.5 : 4.3) * dt;
  const lift = Math.abs(me.x) < SHAFT / 2 && me.z > 0 && me.z < DEPTH + 0.1;
  if (!lift) {
    freeCabin(me);
    me.want = null;
  } else if (me.ride == null) {
    // at the edge of the landing the cabin comes by itself, the button is remembered while it travels
    const go = on('Space') - on('KeyC'),
      to = me.l + go;
    if (go && to >= shaft[0] && to <= shaft[1]) me.want = to;
    if (me.want == null && me.z > 3.9) freeCabin(me);
    else if (callCabin(me, me.y) && me.want != null) {
      me.ride = me.want;
      me.want = null;
      me.from = me.y;
    }
  }
  if (me.ride != null && me.ride !== me.l) {
    const y = fy(me.ride),
      d = Math.min(9, 1.2 + Math.min(Math.abs(me.y - me.from), Math.abs(me.y - y)) * 5) * dt;
    if (Math.abs(me.y - y) <= d) {
      me.l = me.ride;
      me.y = y;
      me.ride = null;
      me.out = 3.6;
      thud(180, 0.2, 0.15);
    } else me.y += Math.sign(y - me.y) * d;
    moveCabin(me, me.y);
    if (me.z > 2.7) me.z = Math.max(2.6, me.z - 5 * dt);
    me.x *= 1 - Math.min(1, dt * 6);
  } // while riding, stand in the cabin
  else {
    me.ride = null;
    if (me.out) {
      me.z = Math.min(me.out, me.z + 4 * dt);
      if (me.z >= me.out) me.out = 0;
    }
    const k = 1 - Math.exp(-dt * 14),
      q = n ? sp / n / dt : 0;
    me.vx += ((-Math.sin(me.yaw) * f + Math.cos(me.yaw) * s) * q - me.vx) * k;
    me.vz += ((-Math.cos(me.yaw) * f - Math.sin(me.yaw) * s) * q - me.vz) * k;
    if (Math.hypot(me.vx, me.vz) > 0.05) {
      const X = me.vx * dt,
        Z = me.vz * dt;
      if (free(me.x + X, me.z)) me.x += X;
      if (free(me.x, me.z + Z)) me.z += Z;
      if ((me.step += Math.hypot(X, Z)) > 1.9) {
        me.step = 0;
        thud(me.l || cell(me.x, me.z, 0) !== 'yard' ? 420 : 900, 0.05, 0.07);
      }
    }
  }
  cam.p.set(me.x, me.y + EYE + (n ? Math.sin((me.step / 1.9) * Math.PI) * 0.045 : 0), me.z);
  cam.yaw = me.yaw;
  cam.pitch = me.pitch;
  view.tx = view.x = me.x;
  view.ty = view.y = me.y + 2;
  view.d = view.td = 40;
  if (me.ride != null) cull();
  if ((t += dt) > 0.1) {
    t = 0;
    facade();
    cull();
    aimed = pick(center(), REACH);
    const s = locked()
        ? label(aimed) ||
          (!lift || me.ride != null ? '' : me.want != null ? 'The lift is on its way' : 'Lift: Space up, C down')
        : $('#talk').hidden && $('#menu').hidden && $('#side').hidden && $('#paper').hidden
          ? 'Click to keep walking'
          : '',
      tip = $('#tip'),
      c = center();
    tip.hidden = !s;
    tip.textContent = s;
    tip.style.left = c.clientX + 18 + 'px';
    tip.style.top = c.clientY + 14 + 'px';
    dot.classList.toggle('on', !!s && locked());
  }
}
export const near = p =>
  Math.abs(p.y - me.y) < 4 &&
  v.set(p.x - me.x, 0, p.z - me.z).length() < 13 &&
  cell(p.x, p.z, me.l) === cell(me.x, me.z, me.l); // labels far away and behind walls are not shown
