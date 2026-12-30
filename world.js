// The admin’s hands: what it sees in the house and what it can change there. Commands come from its session through the server (admin.mjs)
import {
  THREE,
  renderer,
  view,
  frame,
  RW,
  DEPTH,
  ROOMH,
  COLS,
  TOP,
  BOTTOM,
  cx,
  fy,
  colAt,
  lvlAt,
  WALLS,
  FLOORS,
} from './gfx.js';
import { ITEM, CROPS } from './items.js';
import { cutaway } from './walk.js';
import { flushGlue } from './batch.js';
import {
  S,
  objs,
  uid,
  save,
  coins,
  isRoom,
  shaft,
  canBuild,
  canDig,
  opened,
  rebuild,
  buildRoom,
  razeRoom,
  lamps,
  place,
  unplace,
  fits,
  flat,
  fixSeats,
  plant,
  harvest,
  ripe,
  burst,
  pointed,
} from './game.js';
const R = Math.random,
  key = (c, l) => c + ',' + l,
  r1 = v => Math.round(v * 10) / 10,
  clamp = THREE.MathUtils.clamp,
  sizes = new Map(),
  undos = [];
const sizeOf = k => {
  if (!sizes.has(k)) sizes.set(k, new THREE.Box3().setFromObject(ITEM[k].mk()).getSize(new THREE.Vector3()));
  return sizes.get(k);
};
const LIGHTS = ['warm', 'cold', 'pink', 'green', 'off'],
  where = d =>
    d.wall
      ? 'on a wall'
      : d.yard
        ? 'yard'
        : d.room
          ? 'room'
          : flat(d)
            ? 'anywhere, does not block others'
            : ['Farm', 'Finds'].includes(d.tab) || ['bench', 'flow'].includes(d.k)
              ? 'room or yard'
              : 'room';
const info = i => ({
  id: i.id,
  item: i.k,
  room: key(i.c, i.l),
  x: r1(i.x - cx(i.c)),
  ...(ITEM[i.k].wall ? { y: r1(i.y) } : { z: r1(i.z) }),
  ...(i.r ? { turn: Math.round((i.r / Math.PI) * 180) } : {}),
  ...(i.d?.crop ? { crop: i.d.crop, ripe: ripe(i) >= 1 } : {}),
  ...(i.d?.text ? { work: i.d.text, by: i.d.name } : {}),
});

function shot(c, l) {
  // a snapshot of what the owner sees, or of one room
  const was = { ...view };
  if (c) {
    view.walk = null;
    cutaway(true);
    view.tx = view.x = cx(c);
    view.ty = view.y = fy(l) + 2;
    view.td = view.d = 17;
  }
  flushGlue();
  frame(0);
  const s = document.createElement('canvas'),
    v = renderer.domElement;
  s.width = 960;
  s.height = Math.round((960 * v.height) / v.width);
  s.getContext('2d').drawImage(v, 0, 0, s.width, s.height);
  Object.assign(view, was);
  if (c && was.walk) cutaway(false);
  frame(0);
  return s.toDataURL('image/jpeg', 0.82).split(',')[1];
}
function spotFor(k, o, skip) {
  // the nearest free place in a room or in the yard
  const d = ITEM[k],
    [c, l] = parse(o.room),
    rm = isRoom(c, l),
    yard = l === 0 && !rm && Math.abs(c) <= COLS + 2;
  if (!rm && !yard) throw new Error(`Room ${o.room} does not exist`);
  if (
    d.wall || d.room
      ? !rm
      : d.yard
        ? !yard
        : yard && !['Farm', 'Finds'].includes(d.tab) && !['bench', 'flow'].includes(d.k)
  )
    throw new Error(`${d.n}: it belongs in: ${where(d)}, not in ${o.room}`);
  const s = sizeOf(k),
    r = d.wall ? 0 : ((o.turn ?? 0) * Math.PI) / 180,
    t = Math.abs(Math.sin(r)) > 0.7,
    w = (t ? s.z : s.x) / 2,
    dz = (t ? s.x : s.z) / 2,
    hw = RW / 2 - 0.25 - w,
    x0 = clamp(o.x ?? 0, -hw, hw),
    z = clamp(o.z ?? 0, dz + 0.1, Math.max(dz + 0.1, (flat(d) || yard ? 4.7 : 3.55) - dz)),
    y = d.wall ? clamp(o.y ?? 2.6, 0.5 + s.y / 2, ROOMH - 0.2 - s.y / 2) : d.small ? (o.y ?? 0) : 0;
  for (let q = 0; q < RW; q += 0.2)
    for (const x of q ? [x0 - q, x0 + q] : [x0])
      if (Math.abs(x) <= hw + 0.001) {
        const p = { c, l, x: cx(c) + x, z: d.wall ? 0 : z, y, r };
        if (fits(d, s, p, skip)) return p;
      }
  throw new Error(`${d.n}: in ${o.room} there is no free place at this depth`);
}
const parse = s => {
  const m = /^\s*(-?\d+)\s*,\s*(-?\d+)\s*$/.exec(s ?? '');
  if (!m) throw new Error('Write a room as "column,floor", for example "1,0"');
  const c = +m[1],
    l = +m[2];
  if (!c) throw new Error('Column 0 is the lift');
  return [c, l];
};
const find = (list, v, what) => {
  const n = typeof v === 'number' ? v : list.findIndex(t => t.toLowerCase() === String(v).toLowerCase());
  if (!list[n]) throw new Error(`Not found: ${what} “${v}”. Available: ${list.join(', ')}`);
  return n;
};
const item = id => {
  const i = S.items.find(i => i.id === id);
  if (!i) throw new Error('No item with id ' + id);
  return i;
};

const OPS = {
  room(o) {
    const [c, l] = parse(o.room),
      k = key(c, l);
    if (isRoom(c, l)) throw new Error(`Room ${k} already exists`);
    if (l < 0) {
      if (!canDig(c, l))
        throw new Error(
          `Cannot reach ${k}: digging starts from the lift, the neighbouring room closer to it must be ready, floors go down in order`,
        );
      opened(c, l, k);
    } else {
      if (!canBuild(c, l))
        throw new Error(`${k} cannot be built: it needs a neighbouring room closer to the lift and a room below`);
      if (S.items.some(i => i.l === 0 && i.c === c && l === 0))
        throw new Error(`Yard ${k} is occupied: move or remove the things first`);
      S.rooms[k] = { w: 0, f: 0, t: 0 };
      rebuild(c, l);
      burst(new THREE.Vector3(cx(c), fy(l) + 1, DEPTH), '#e2cfae', 26, 7);
    }
    if (o.walls != null || o.floor != null || o.light != null) OPS.paint(o);
    return [`room ${k}`, () => razeRoom(c, l)];
  },
  paint(o) {
    const [c, l] = parse(o.room),
      k = key(c, l),
      r = S.rooms[k];
    if (!r) throw new Error('No room ' + k);
    const was = { w: r.w, f: r.f, t: r.t },
      set = v => {
        if (S.rooms[k]) {
          Object.assign(S.rooms[k], v);
          buildRoom(c, l);
          lamps();
        }
      },
      n = {};
    if (o.walls != null)
      n.w = find(
        WALLS.map(w => w[0]),
        o.walls,
        'walls',
      );
    if (o.floor != null)
      n.f = find(
        FLOORS.map(w => w[0]),
        o.floor,
        'floor',
      );
    if (o.light != null) n.t = find(LIGHTS, o.light, 'light');
    set(n);
    return [`finish of ${k}`, () => set(was)];
  },
  raze(o) {
    const [c, l] = parse(o.room),
      k = key(c, l),
      was = S.rooms[k];
    razeRoom(c, l);
    return [
      `removed room ${k}`,
      () => {
        S.rooms[k] = was;
        rebuild(c, l);
      },
    ];
  },
  put(o) {
    if (!ITEM[o.item] || ITEM[o.item].trophy) throw new Error('No item ' + o.item);
    const i = { id: uid(), k: o.item, ...spotFor(o.item, o) };
    if (ITEM[o.item].coop) i.d = { t: Date.now() };
    S.items.push(i);
    place(i);
    return [
      JSON.stringify(info(i)),
      () => {
        if (S.items.includes(i) && !S.staff.some(p => p.desk === i.id)) take(i);
      },
    ];
  },
  move(o) {
    const i = item(o.id),
      was = { c: i.c, l: i.l, x: i.x, y: i.y, z: i.z, r: i.r },
      to = p => {
        unplace(i.id);
        Object.assign(i, p);
        place(i);
        fixSeats(i.id);
      },
      p = spotFor(
        i.k,
        { room: key(i.c, i.l), x: i.x - cx(i.c), y: i.y, z: i.z, turn: (i.r / Math.PI) * 180, ...o },
        i.id,
      );
    to(p);
    return ['moved ' + JSON.stringify(info(i)), () => S.items.includes(i) && to(was)];
  },
  remove(o) {
    const i = item(o.id);
    if (S.staff.some(p => p.desk === i.id))
      throw new Error('This is a teammate’s desk: first seat them at another one (op seat)');
    if (i.k === 'trophy') throw new Error('Frames with work are not removed, but they can be moved');
    take(i);
    return [
      'removed: ' + ITEM[i.k].n,
      () => {
        S.items.push(i);
        place(i);
      },
    ];
  },
  seat(o, t) {
    const p = S.staff.find(p => p.name.toLowerCase() === String(o.name).toLowerCase()),
      i = item(o.id);
    if (!p) throw new Error('No teammate ' + o.name);
    if (!ITEM[i.k].desk) throw new Error('This is not a desk');
    if (S.staff.some(q => q !== p && q.desk === i.id)) throw new Error('The desk is taken');
    const was = p.desk;
    p.desk = i.id;
    fixSeats(i.id);
    return [
      `${p.name} at desk ${i.id}`,
      () => {
        p.desk = was;
        fixSeats(was);
      },
    ];
  },
  plant(o) {
    const g = objs.get(o.id);
    if (!g?.d.plot) throw new Error('This is not a garden bed');
    if (g.i.d?.crop) throw new Error('The bed is occupied');
    if (!CROPS[o.crop]) throw new Error('Available: ' + Object.keys(CROPS).join(', '));
    plant(g, o.crop);
    if (!g.i.d?.crop) throw new Error('Not enough coins for seeds');
    return [CROPS[o.crop].n + ' planted'];
  },
  harvest() {
    const l = [...objs.values()].filter(g => g.d.plot && ripe(g.i) >= 1);
    l.forEach(harvest);
    return ['beds harvested: ' + l.length];
  },
  coins(o) {
    if (!Number.isInteger(o.amount)) throw new Error('amount must be an integer');
    coins(o.amount);
    return ['coins now ' + S.coins, () => coins(-o.amount)];
  },
  async hire(o, t) {
    const s = await t.hire(
      { name: String(o.name ?? ''), role: o.role ?? '', dept: o.dept ?? '', cwd: o.cwd ?? '' },
      o.id,
    );
    return [`hired: ${s.name}`];
  },
};
const take = i => {
  unplace(i.id);
  S.items.splice(S.items.indexOf(i), 1);
};
const world = {
  look({ room }, t) {
    const [c, l] = room ? parse(room) : [];
    const p = pointed(),
      full = !room;
    return {
      image: shot(c, l),
      ownerSees: { centre: key(colAt(view.tx), lvlAt(view.ty)), cursor: p },
      rooms: Object.fromEntries(
        Object.entries(S.rooms).map(([k, r]) => [k, `${WALLS[r.w][0]} / ${FLOORS[r.f][0]} / ${LIGHTS[r.t ?? 0]}`]),
      ),
      items: S.items.filter(i => full || key(i.c, i.l) === key(c, l)).map(info),
      staff: t.staff.map(a => ({
        name: a.name,
        dept: a.s.dept,
        deskId: a.s.desk,
        state: a.state,
        room: key(colAt(a.root.position.x), a.l),
      })),
      coins: S.coins,
      errors: window.gameErrors?.slice(-8) ?? [],
      ...(full && {
        canAddRooms: [...Array(COLS * 2 + 1).keys()]
          .map(i => i - COLS)
          .flatMap(c =>
            [...Array(TOP - BOTTOM + 1).keys()]
              .map(i => i + BOTTOM)
              .filter(l => canBuild(c, l) || canDig(c, l))
              .map(l => key(c, l)),
          ),
        limits: {
          columns: [-COLS, COLS],
          floors: [BOTTOM, TOP],
          roomHalfWidth: r1(RW / 2),
          depth: DEPTH,
          height: ROOMH,
        },
      }),
    };
  },
  catalog: () => ({
    walls: WALLS.map(w => w[0]),
    floors: FLOORS.map(w => w[0]),
    lights: LIGHTS,
    crops: Object.keys(CROPS),
    items: Object.values(ITEM)
      .filter(d => !d.trophy)
      .map(d => {
        const s = sizeOf(d.k);
        return `${d.k}: ${d.n}, ${d.tab}, ${where(d)}, ${r1(s.x)}x${r1(s.y)}x${r1(s.z)}`;
      }),
  }),
  async build({ ops }, t) {
    const done = [],
      back = [];
    let bad = '';
    for (const [n, o] of ops.entries())
      try {
        if (!Object.hasOwn(OPS, o.op)) throw new Error('No such operation ' + o.op);
        const [text, undo] = await OPS[o.op](o, t);
        done.push(text);
        if (undo) back.unshift(undo);
        if (o.room) t.site(...parse(o.room));
        else if (o.id && objs.has(o.id)) {
          const i = objs.get(o.id).i;
          t.site(i.c, i.l);
        }
      } catch (e) {
        bad = `Operation ${n + 1} (${o.op}) failed, the rest was not run: ${e.message}`;
        break;
      }
    if (back.length) undos.push(back);
    save();
    if (bad) throw new Error([bad, done.length && 'Done before it: ' + done.join('; ')].filter(Boolean).join('\n'));
    return { text: 'Done: ' + done.join('; ') };
  },
  undo() {
    const b = undos.pop();
    if (!b) throw new Error('Nothing to undo');
    b.forEach(f => f());
    save();
    return { text: 'Undone' };
  },
};
export async function onWorld({ op, args }, tools) {
  return world[op](args ?? {}, tools);
}
