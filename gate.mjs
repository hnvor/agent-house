// Who may talk to the server. Host and Origin headers are easy to forge for any local program, so they are not enough:
// the server prints a one-time link, the browser exchanges it for a cookie, and nothing answers without that cookie.
import { randomBytes, timingSafeEqual } from 'node:crypto';

const secret = () => randomBytes(32).toString('base64url');
const same = (a, b) => {
  const x = Buffer.from(String(a ?? '')),
    y = Buffer.from(String(b ?? ''));
  return x.length === y.length && timingSafeEqual(x, y);
};

export function makeGate(name) {
  const key = secret();
  let code = secret();
  const cookie = req =>
    (req.headers.cookie ?? '')
      .split(';')
      .map(c => c.trim())
      .find(c => c.startsWith(name + '='))
      ?.slice(name.length + 1);
  return {
    path: '/enter?code=' + code,
    // true: the owner. false: the request has already been answered
    pass(req, res) {
      if (req.method === 'GET' && req.url.startsWith('/enter?code=')) {
        if (code && same(req.url.slice(12), code)) {
          code = null; // works once
          res.writeHead(303, {
            location: '/',
            'set-cookie': `${name}=${key}; HttpOnly; SameSite=Strict; Path=/`,
            'cache-control': 'no-store',
            'referrer-policy': 'no-referrer',
          });
          res.end();
          return false;
        }
      } else if (same(cookie(req), key)) return true;
      res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
      res.end('Closed. Open the one-time link from the terminal. If it has been used, restart the server.');
      return false;
    },
  };
}
