// The house admin: the same Claude Code session, but in the house folder and with world tools (MCP). Working copies of the code for rollback live here too
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
export const ADMIN = 'house-admin',
  ROOT = path.dirname(fileURLToPath(import.meta.url)),
  token = randomUUID(),
  PORT = Number(process.env.PORT) || 4522;
const CODE = [
    'index.html',
    'style.css',
    'game.js',
    'chat.js',
    'world.js',
    'walk.js',
    'batch.js',
    'gfx.js',
    'items.js',
    'people.js',
    'rescue.js',
    'serve.mjs',
    'gate.mjs',
    'platform.mjs',
    'sessions.mjs',
    'admin.mjs',
    'ear.mjs',
  ],
  BACK = path.join(ROOT, 'backup'),
  waits = new Map();
let n = 1,
  toPage = () => false,
  hello = null;
export const setPage = f => {
  toPage = f;
};
const read = d =>
    CODE.map(f => {
      try {
        return fs.readFileSync(path.join(d, f), 'utf8');
      } catch {
        return null;
      }
    }),
  same = (a, b) => a.every((v, i) => v === b[i]),
  list = () =>
    fs.existsSync(BACK)
      ? fs
          .readdirSync(BACK)
          .filter(d => /^\d+$/.test(d))
          .sort((a, b) => b - a)
      : [];
const copyTo = (from, to) => {
  fs.mkdirSync(to, { recursive: true });
  for (const f of CODE) if (fs.existsSync(path.join(from, f))) fs.copyFileSync(path.join(from, f), path.join(to, f));
};
export const pageActions = {
  world({ n, result, error }) {
    const w = waits.get(n);
    if (!w) return;
    waits.delete(n);
    clearTimeout(w.timer);
    error ? w.no(new Error(error)) : w.ok(result);
  },
  hello({ errors = [] }) {
    // the page ran for a few seconds without errors: remember this code as working
    if (!errors.length) {
      const [last] = list();
      if (!last || !same(read(ROOT), read(path.join(BACK, last)))) {
        copyTo(ROOT, path.join(BACK, String(Date.now())));
        for (const d of list().slice(10)) fs.rmSync(path.join(BACK, d), { recursive: true, force: true });
      }
    }
    hello?.(errors);
  },
  rollback() {
    const now = read(ROOT),
      good = list().find(d => !same(now, read(path.join(BACK, d))));
    if (!good) throw new Error('There is no working copy yet');
    copyTo(ROOT, path.join(BACK, 'broken'));
    copyTo(path.join(BACK, good), ROOT);
  },
};
const ask = (op, args) =>
  new Promise((ok, no) => {
    const id = n++,
      timer = setTimeout(() => {
        waits.delete(id);
        no(new Error('The game did not answer in 20 seconds: the tab is closed or minimised, or the code is broken'));
      }, 20_000);
    waits.set(id, { ok, no, timer });
    if (!toPage({ type: 'world', n: id, op, args })) {
      clearTimeout(timer);
      waits.delete(id);
      no(new Error('The game is not open in a browser'));
    }
  });
const check = f =>
  new Promise(done =>
    execFile(process.execPath, ['--check', path.join(ROOT, f)], { windowsHide: true }, (e, _, err) =>
      done(e ? `${f}: ${err.trim()}` : null),
    ),
  );

export const checkCode = async () =>
  (await Promise.all(CODE.filter(f => /\.m?js$/.test(f)).map(check))).filter(Boolean);

const obj = (properties, required = []) => ({ type: 'object', properties, required }),
  str = d => ({ type: 'string', description: d }),
  num = d => ({ type: 'number', description: d }),
  room = str('"column,floor", for example "1,0"');
const TOOLS = {
  look: {
    description:
      'Look around the live house: a snapshot, rooms with their finish, items with ids and positions, staff, where rooms can be added, what the owner is looking at and pointing to, the latest page errors. With room it returns a close-up of one room and only its items: use it to check your work.',
    inputSchema: obj({ room }),
  },
  catalog: {
    description:
      'What is available for building: wallpapers, floors, lights, crops and all items with sizes (width x height x depth) and where they can be placed.',
    inputSchema: obj({}),
  },
  build: {
    description: `Change the live house. Operations run in order, one undo reverts the whole call. Everything is free for the owner except seeds.
op room {room, walls?, floor?, light?}: a new room, dug out if underground. op paint {room, walls?, floor?, light?}: finish. op raze {room}: remove an empty room.
op put {item, room, x?, z?, y?, turn?}: place an item. op move {id, room?, x?, z?, y?, turn?}. op remove {id}. x from the centre of the room, positive to the right; z from the back wall towards the viewer, keep the corridor at the front clear; y only for wall items (centre, usually 2.6) and small things on a table; turn in degrees. If the place is taken, the item goes to the nearest free x; the answer has the exact position.
op seat {name, id}: move a teammate to a free desk. op hire {name, role?, dept?, cwd?, id?}: hire, id is a free desk. op plant {id, crop}: sow a garden bed. op harvest {}: collect everything ripe. op coins {amount}: give coins, only when asked.`,
    inputSchema: obj(
      {
        ops: {
          type: 'array',
          minItems: 1,
          items: obj(
            {
              op: {
                type: 'string',
                enum: ['room', 'paint', 'raze', 'put', 'move', 'remove', 'seat', 'hire', 'plant', 'harvest', 'coins'],
              },
              room,
              walls: str('Wallpaper name'),
              floor: str('Floor name'),
              light: str('Light name'),
              item: str('Item code from catalog'),
              id: str('item id'),
              x: num(''),
              y: num(''),
              z: num(''),
              turn: num(''),
              name: str(''),
              role: str(''),
              dept: str(''),
              cwd: str('Project folder'),
              crop: str(''),
              amount: { type: 'integer' },
            },
            ['op'],
          ),
        },
      },
      ['ops'],
    ),
  },
  undo: { description: 'Undo your last build.', inputSchema: obj({}) },
  reload: {
    description:
      'Apply code edits: check the syntax, reload the owner’s page and return start-up errors. Call it after every finished edit of the page code.',
    inputSchema: obj({}),
  },
};
async function call(name, args) {
  if (!Object.hasOwn(TOOLS, name)) throw new Error('No such tool');
  if (name !== 'reload') {
    const r = await ask(name, args);
    const { image, ...rest } = typeof r === 'object' ? r : { text: r };
    return [
      { type: 'text', text: rest.text ?? JSON.stringify(rest) },
      ...(image ? [{ type: 'image', data: image, mimeType: 'image/jpeg' }] : []),
    ];
  }
  const bad = await checkCode();
  if (bad.length) throw new Error('Not reloading, the syntax is broken:\n' + bad.join('\n'));
  const wait = new Promise((ok, no) => {
    const t = setTimeout(() => {
      hello = null;
      no(
        new Error(
          'The page did not start in 30 seconds. The owner may be speaking into the microphone, or the tab is minimised',
        ),
      );
    }, 30_000);
    hello = e => {
      clearTimeout(t);
      hello = null;
      ok(e);
    };
  });
  if (!toPage({ type: 'reload' }, true)) {
    hello([]);
    throw new Error('The game is not open in a browser');
  }
  const errors = await wait;
  if (errors.length) throw new Error('The page started with errors:\n' + errors.join('\n'));
  return [{ type: 'text', text: 'The game has reloaded, no errors' }];
}
export async function mcp(m) {
  if (m.method === 'initialize')
    return {
      protocolVersion: m.params.protocolVersion,
      capabilities: { tools: {} },
      serverInfo: { name: 'game', version: '1.0.0' },
    };
  if (m.method === 'ping') return {};
  if (m.method === 'tools/list') return { tools: Object.entries(TOOLS).map(([name, t]) => ({ name, ...t })) };
  if (m.method === 'tools/call')
    try {
      return { content: await call(m.params.name, m.params.arguments ?? {}) };
    } catch (e) {
      return { isError: true, content: [{ type: 'text', text: e.message }] };
    }
  return null;
}
export const adminArgs = () => [
  '--strict-mcp-config',
  '--mcp-config',
  JSON.stringify({
    mcpServers: {
      game: {
        type: 'http',
        url: `http://127.0.0.1:${PORT}/mcp`,
        headers: { Authorization: 'Bearer ' + token },
        alwaysLoad: true,
      },
    },
  }),
  '--allowedTools',
  'mcp__game',
  'Bash(node --check:*)',
];
export const adminPrompt = `You are the admin and foreman of this house: a cutaway game office in the browser, like Fallout Shelter. The owner is playing right now and talks to you by voice or in writing; speech may be recognised with mistakes. Reply in the language of their last message.
You do two things. First: you change the live house with the game tools (look, catalog, build, undo). “Here”, “this room”, “this” mean the place under the owner’s mouse or in the centre of their screen: call look first. Second: you change and repair the game itself, its code in this folder, then call reload. A room, furniture or a finish is build; new behaviour or a new kind of item is a code edit. Furnish with taste and do not crowd things. After the work, look at the room and fix what came out badly. Do small requests right away, without questions.

The house: rooms are "column,floor". Column 0 is the lift, 1..4 on the right, -1..-4 on the left; floor 0 is ground level, 1..3 above, -1..-9 underground. Where floor 0 has no room, there is the yard.
The code: game.js (rooms, digging, items, farm, panels, camera; sections are marked “// ----------”), chat.js (staff, conversation, voice), world.js (your tools on the page), walk.js (first-person walk), batch.js (batching static things into large chunks: mark anything that moves or changes material with userData.live = 1), gfx.js (scene, light, materials), items.js (item catalogue), people.js (people and animals), index.html, style.css, serve.mjs, gate.mjs, platform.mjs, sessions.mjs, admin.mjs (server), ear.mjs (speech recognition on the GPU, model in voice/), rescue.js (rescue screen, do not touch it). Do not touch gate.mjs either: it protects the owner’s approvals. lib/ is Three.js, models/ are models. work/ and pages/ are the staff’s work, do not touch them. house.json, sessions.json and settings.json are kept by the server: do not edit them, and do not change their format without migrating old data. backup/ holds past working versions of the code, one folder per version named by time: you can restore files from there if the owner asks to roll back, but do not change the copies.
Your process and the server are running right now: do not stop the server. Edits to serve.mjs, sessions.mjs, admin.mjs and ear.mjs take effect after the owner closes the tab, waits a minute and runs npm start again: tell them so. Do not change folders above this one: that is someone else’s work. Edit files with Edit and Write, not with scripts through Bash. Leave no temporary files. The game must hold at least 60 frames per second; keep the code style.
Start the last reply of every turn with one or two short sentences with the point, as a separate paragraph without markup: they will be spoken aloud. Then brief details.`;
