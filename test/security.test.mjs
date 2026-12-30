// A program on the same computer attacks the server. It can forge any header, but it does not have the owner's cookie
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { run, until } from './run.mjs';

const ID = 'house-test000001';
let app, cookie, owner;
const forged = () => ({ origin: app.origin, 'x-office': '1', 'content-type': 'application/json' });
const mine = () => ({ ...forged(), cookie });
const post = (url, body, headers = mine()) => app.call(url, { method: 'POST', headers, body });
const items = kind =>
  owner.events.filter(e => e.type === 'item' && e.id === ID && e.item.kind === kind).map(e => e.item);
const idle = () => owner.events.findLast(e => e.type === 'agent' && e.agent.id === ID)?.agent.busy === false;

before(async () => {
  app = await run();
});
after(async () => {
  owner?.close();
  await app.stop();
});

test('nothing is readable without the cookie', async () => {
  for (const url of ['/', '/events', '/house.json', '/game.js', '/page/' + ID, '/enter?code=guess'])
    assert.equal((await app.call(url)).status, 403, url);
});
test('forged Host and Origin do not open any action', async () => {
  for (const url of ['/send', '/permission', '/edit', '/settings', '/hire', '/save', '/rollback', '/hear'])
    assert.equal((await post(url, { id: ID }, forged())).status, 403, url);
});
test('admin tools need their own key', async () => {
  const body = { jsonrpc: '2.0', id: 1, method: 'tools/list' };
  assert.equal((await post('/mcp', body, forged())).status, 403);
});
test('the one-time link works once and gives a cookie scripts cannot read', async () => {
  const url = app.link.pathname + app.link.search;
  const first = await app.call(url);
  assert.equal(first.status, 303);
  assert.match(first.headers['set-cookie'][0], /HttpOnly; SameSite=Strict/);
  cookie = first.headers['set-cookie'][0].split(';')[0];
  assert.equal((await app.call(url)).status, 403);
  assert.equal((await app.call('/', { headers: { cookie } })).status, 200);
});
test('a foreign Host or Origin is refused even with the cookie', async () => {
  assert.equal((await app.call('/', { headers: { cookie, host: 'evil.example' } })).status, 403);
  assert.equal((await post('/send', {}, { ...mine(), origin: 'http://evil.example' })).status, 403);
});
test('an agent cannot approve its own request, the owner can', async () => {
  owner = app.listen(cookie);
  assert.equal(JSON.parse((await post('/hire', { id: ID, name: 'Test' })).text).error, undefined);
  await post('/send', { id: ID, text: 'ask permission' });
  const { requestId } = await until('request', () => items('permission')[0]);
  const approve = { id: ID, requestId, allow: true };
  assert.equal((await post('/permission', approve, forged())).status, 403);
  assert.equal(items('permission').at(-1).state, 'pending');
  await post('/permission', approve);
  await until('answer', () => items('permission').at(-1).state === 'allowed' && idle());
});
test('a finished page is served in a sandbox and kept in the archive', async () => {
  owner.events.length = 0;
  await post('/send', { id: ID, text: 'make a page' });
  await until('page', () => owner.events.some(e => e.type === 'agent' && e.agent.id === ID && e.agent.arch) && idle());
  const page = await app.call('/page/' + ID, { headers: { cookie } });
  assert.match(page.headers['content-security-policy'], /^sandbox allow-scripts/);
  assert.equal(fs.readdirSync(path.join(app.data, 'pages')).length, 1);
});
test('a crashed agent is reported and can work again', async () => {
  owner.events.length = 0;
  await post('/send', { id: ID, text: 'crash' });
  await until('error', () => items('error').length && idle());
  await post('/send', { id: ID, text: 'ask permission' });
  await until('new request', () => items('permission').length);
});
test('a second tab takes the house over and the first one is told', async () => {
  const second = app.listen(cookie);
  await until('taken', () => owner.events.some(e => e.type === 'taken'));
  second.close();
});
