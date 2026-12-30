// A scripted stand-in for the Claude Code CLI: same stream-json protocol, no account, no tokens. Used by the tests and by `npm run demo`.
// Words in the message choose what happens: "permission" asks before a command, "page" writes a page,
// "team" creates two agents through the MCP tools, "crash" dies, "hang" never answers.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { randomUUID } from 'node:crypto';

const say = o => process.stdout.write(JSON.stringify(o) + '\n');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const pace = Number(process.env.FAKE_PACE) || 0;
const at = process.argv.indexOf('--resume');
const session_id = at > 0 ? process.argv[at + 1] : randomUUID();
const waiting = new Map();
const page = /\b(variant-\d+|page)\.html/.exec(process.argv.join(' '))?.[0] ?? 'page.html';

const flag = name => process.argv[process.argv.indexOf(name) + 1];
async function team() {
  const { url, headers } = JSON.parse(flag('--mcp-config')).mcpServers.team;
  const params = {
    name: 'create_agents',
    arguments: {
      department: 'Scripted team',
      agents: [
        { name: 'Ada', role: 'You are scripted.' },
        { name: 'Linus', role: 'You are scripted too.' },
      ],
      task: process.env.FAKE_TASK || 'Make a page',
    },
  };
  const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params });
  const { result } = await (await fetch(url, { method: 'POST', headers, body })).json();
  await speak(result.isError ? 'No team: ' + result.content[0].text : 'The team is at work.');
}

async function speak(text) {
  const id = randomUUID();
  say({ type: 'stream_event', event: { type: 'message_start', message: { id, usage: { input_tokens: 0 } } } });
  say({ type: 'stream_event', event: { type: 'content_block_start', content_block: { type: 'text' } } });
  for (const word of text.split(/(?<= )/)) {
    say({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: word } } });
    await sleep(pace / 10);
  }
  say({ type: 'assistant', message: { id, content: [{ type: 'text', text }] } });
}
async function tool(name, input, run, ask) {
  const id = randomUUID();
  say({ type: 'assistant', message: { id: randomUUID(), content: [{ type: 'tool_use', id, name, input }] } });
  let ok = true;
  if (ask) {
    say({ type: 'control_request', request_id: id, request: { subtype: 'can_use_tool', tool_name: name, input } });
    ok = (await new Promise(r => waiting.set(id, r))).behavior === 'allow';
  }
  await sleep(pace);
  const content = ok ? run() : 'Denied by the owner';
  say({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: !ok, content }] } });
  return ok;
}
async function turn(text) {
  say({ type: 'system', subtype: 'init', session_id });
  await sleep(pace);
  if (text.startsWith('This is a message from the program')) await speak('I have read the answers of the team.');
  else if (/\bhang\b/i.test(text)) return;
  else if (/\bcrash\b/i.test(text)) process.exit(3);
  else if (/\bteam\b/i.test(text)) await team();
  else if (/\bpermission\b/i.test(text)) {
    const ok = await tool('Bash', { command: 'npm test' }, () => '12 passed', true);
    await speak(ok ? 'All tests pass.' : 'You said no, so I did not run them.');
  } else if (/\bpage\b/i.test(text)) {
    const html = `<!doctype html><meta charset="utf-8"><title>Scripted page</title><body style="font:20px system-ui;padding:40px"><h1>Scripted page</h1><p>Written by fake-claude.mjs, not by a model.</p>`;
    await tool(
      'Write',
      { file_path: path.resolve(page), content: html },
      () => (fs.writeFileSync(page, html), 'Written'),
    );
    await speak('The page is ready.');
  } else await speak('This is a scripted answer, no model is running. Try the words permission or page.');
  say({ type: 'result', subtype: 'success', is_error: false, usage: { input_tokens: 0, output_tokens: 0 } });
}
if (process.argv.includes('--json-schema')) {
  // the one-shot call that turns a phrase into a team
  const role = 'You are scripted.';
  const structured_output = {
    department: 'Scripted team',
    agents: ['Ada', 'Linus', 'Grace'].map(name => ({ name, role })),
    task: 'Make a page',
  };
  await new Promise(r => process.stdin.resume().on('end', r));
  await sleep(pace);
  console.log(JSON.stringify({ structured_output }));
  process.exit();
}
let queue = Promise.resolve();
readline.createInterface({ input: process.stdin }).on('line', l => {
  const m = JSON.parse(l);
  if (m.type === 'control_response') waiting.get(m.response.request_id)?.(m.response.response);
  else if (m.type === 'control_request' && m.request.subtype === 'interrupt')
    say({ type: 'result', subtype: 'interrupted', is_error: true });
  else if (m.type === 'user') {
    const c = m.message.content;
    queue = queue.then(() => turn(typeof c === 'string' ? c : c.map(x => x.text ?? '').join(' ')));
  }
});
process.stdin.on('end', () => process.exit());
