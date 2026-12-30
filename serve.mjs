// The house server: the page, local speech recognition and staff sessions. Shuts down by itself when the tab is closed and nobody is working
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { actions, connect, working, pageFile, shutdown } from './sessions.mjs';
import { pageActions, mcp, token } from './admin.mjs';
import { makeGate } from './gate.mjs';
import { openUrl } from './platform.mjs';
const ROOT = path.dirname(fileURLToPath(import.meta.url)),
  DATA = process.env.OFFICE_DATA || ROOT,
  PORT = Number(process.env.PORT) || 4522,
  HOSTS = [`localhost:${PORT}`, `127.0.0.1:${PORT}`];
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream',
  '.png': 'image/png',
};
let open = 0,
  timer,
  rest,
  ear = null;
const quit = async () => {
    ear?.proc.kill();
    await shutdown();
    process.exit();
  },
  idle = () => {
    clearTimeout(timer);
    timer = setTimeout(() => open || (working() ? idle() : quit()), 60_000);
  };

function listen() {
  // one recognition process; the model loads in a second and a half and frees GPU memory after 10 idle minutes
  clearTimeout(rest);
  rest = setTimeout(() => ear?.queue.length || ear?.proc.kill(), 600_000);
  if (ear) return ear;
  const e = (ear = {
    queue: [],
    proc: spawn(process.execPath, [path.join(ROOT, 'ear.mjs')], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'ignore'],
    }),
  });
  let buf = '';
  e.proc.stdout.setEncoding('utf8').on('data', d => {
    buf += d;
    for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) {
      const r = JSON.parse(buf.slice(0, i));
      if (!r.ready) e.queue.shift()?.(r);
    }
  });
  const end = () => {
    if (ear === e) ear = null;
    e.queue.splice(0).forEach(f => f({ error: 'Speech recognition did not start. See “Voice” in the README' }));
  };
  e.proc.on('error', end);
  e.proc.on('close', end);
  e.proc.stdin.on('error', () => {});
  return e;
}
const hear = pcm =>
  new Promise(done => {
    const e = listen(),
      head = Buffer.alloc(4);
    head.writeUInt32LE(pcm.length);
    e.queue.push(done);
    e.proc.stdin.write(Buffer.concat([head, pcm]));
  });
const body = (req, max) =>
  new Promise((ok, no) => {
    const c = [];
    let n = 0;
    req
      .on('data', d => {
        n += d.length;
        if (n > max) {
          no(new Error('Too long'));
          req.destroy();
        } else c.push(d);
      })
      .on('end', () => ok(Buffer.concat(c)))
      .on('error', no);
  });

const WORLD = path.join(DATA, 'house.json');
if (fs.existsSync(WORLD)) fs.copyFileSync(WORLD, WORLD + '.prev'); // the previous house is kept next to it
const keep = text => {
  JSON.parse(text);
  fs.writeFileSync(WORLD + '.tmp', text);
  fs.renameSync(WORLD + '.tmp', WORLD);
  return {};
};

const gate = makeGate(`house_${PORT}`),
  base = `http://localhost:${PORT}`;
http
  .createServer(async (req, res) => {
    if (!HOSTS.includes(req.headers.host)) return res.writeHead(403).end();
    if (req.url === '/mcp') {
      // admin tools, only its process knows the key
      if (req.headers.authorization !== 'Bearer ' + token) return res.writeHead(403).end();
      if (req.method !== 'POST') return res.writeHead(405).end();
      let m;
      try {
        m = JSON.parse(await body(req, 2_000_000));
      } catch {
        return res.writeHead(400).end();
      }
      if (m.id === undefined) return res.writeHead(202).end();
      const result = await mcp(m);
      return res.writeHead(200, { 'content-type': 'application/json' }).end(
        JSON.stringify({
          jsonrpc: '2.0',
          id: m.id,
          ...(result ? { result } : { error: { code: -32601, message: 'Unknown method' } }),
        }),
      );
    }
    if (!gate.pass(req, res)) return;
    if (req.method === 'POST') {
      // another site cannot set this header without permission, which we never give
      if (
        req.headers['x-office'] !== '1' ||
        (req.headers.origin && !HOSTS.some(h => req.headers.origin === 'http://' + h))
      )
        return res.writeHead(403).end();
      let r;
      try {
        const a = req.url.slice(1);
        if (a === 'warm') {
          listen();
          r = {};
        } else if (a === 'hear') r = await hear(await body(req, 2_000_000));
        else if (a === 'save') r = keep((await body(req, 5_000_000)).toString());
        else if (Object.hasOwn(actions, a)) r = actions[a](JSON.parse(await body(req, 200_000))) ?? {};
        else if (Object.hasOwn(pageActions, a)) r = pageActions[a](JSON.parse(await body(req, 3_000_000))) ?? {};
        else return res.writeHead(404).end();
      } catch (e) {
        r = { error: e.message };
      }
      return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(r));
    }
    const url = decodeURIComponent(req.url.split('?')[0]);
    if (url === '/house.json')
      return res
        .writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
        .end(fs.existsSync(WORLD) ? fs.readFileSync(WORLD) : 'null');
    if (url === '/events') {
      open++;
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
      const off = connect(res);
      return req.on('close', () => {
        off();
        open--;
        idle();
      });
    }
    if (url.startsWith('/page/')) {
      const f = pageFile(url.slice(6));
      return f
        ? res
            .writeHead(200, {
              'content-type': 'text/html; charset=utf-8',
              'cache-control': 'no-store',
              'content-security-policy': 'sandbox allow-scripts allow-popups',
            })
            .end(fs.readFileSync(f))
        : res.writeHead(404).end();
    } // the page was written by a teammate: the sandbox keeps it from controlling the game
    const name = url === '/' ? 'index.html' : url.slice(1),
      type = TYPES[path.extname(name)],
      file = path.join(ROOT, name);
    if (!type || !/^(?:(?:lib|models)\/(?:[\w-]+\/)*)?[\w.-]+$/.test(name) || !fs.existsSync(file))
      return res.writeHead(404).end();
    res
      .writeHead(200, {
        'content-type': type,
        'cache-control': /^(lib|models)\//.test(name) ? 'max-age=86400' : 'no-store',
        'x-frame-options': 'DENY',
      })
      .end(fs.readFileSync(file));
  })
  .on('error', e => {
    if (e.code !== 'EADDRINUSE') throw e;
    console.log('Already running: ' + base);
    openUrl(base); // the browser that opened it first still has the cookie
    setTimeout(() => process.exit(), 500);
  })
  .listen(PORT, '127.0.0.1', () => {
    idle();
    console.log('One-time link: ' + base + gate.path);
    openUrl(base + gate.path);
  });
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, quit);
