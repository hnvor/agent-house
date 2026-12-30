// Starts the real server with the scripted agent in a throwaway folder
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { killTree } from '../platform.mjs';

const root = path.join(import.meta.dirname, '..');
const freePort = () =>
  new Promise(ok => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => ok(port));
    });
  });
export const until = async (what, f, ms = 10_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise(r => setTimeout(r, 25))) {
    const v = f();
    if (v) return v;
  }
  throw new Error('Timed out: ' + what);
};
export async function run() {
  const port = await freePort(),
    data = fs.mkdtempSync(path.join(os.tmpdir(), 'agents-test-'));
  const env = {
    ...process.env,
    PORT: port,
    NO_OPEN: '1',
    OFFICE_DATA: data,
    CLAUDE_BIN: path.join(root, 'fake-claude.mjs'),
  };
  const proc = spawn(process.execPath, [path.join(root, 'serve.mjs')], {
    env,
    stdio: ['ignore', 'pipe', 'inherit'],
    detached: process.platform !== 'win32',
  });
  let out = '';
  proc.stdout.on('data', d => (out += d));
  const link = new URL((await until('start', () => /One-time link: (\S+)/.exec(out)))[1]);
  // http.request and not fetch: an attacker is free to forge Host and Origin
  const call = (url, { method = 'GET', headers = {}, body } = {}) =>
    new Promise((ok, no) => {
      const req = http.request(
        { host: '127.0.0.1', port, path: url, method, headers: { host: link.host, ...headers } },
        res => {
          let text = '';
          res.on('data', d => (text += d)).on('end', () => ok({ status: res.statusCode, headers: res.headers, text }));
        },
      );
      req.on('error', no).end(body && JSON.stringify(body));
    });
  const enter = async () => (await call(link.pathname + link.search)).headers['set-cookie']?.[0].split(';')[0];
  const listen = cookie => {
    const events = [];
    const req = http.get({ host: '127.0.0.1', port, path: '/events', headers: { host: link.host, cookie } }, res => {
      let buf = '';
      res.setEncoding('utf8').on('data', d => {
        buf += d;
        for (let i; (i = buf.indexOf('\n\n')) >= 0; buf = buf.slice(i + 2)) events.push(JSON.parse(buf.slice(6, i)));
      });
      res.on('error', () => {});
    });
    req.on('error', () => {});
    return { events, close: () => req.destroy() };
  };
  const stop = async () => {
    if (proc.exitCode === null) {
      const gone = new Promise(r => proc.on('exit', r));
      killTree([proc.pid]);
      await gone;
    }
    fs.rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  };
  return { link, call, enter, listen, stop, data, origin: link.origin };
}
