// Staff as ordinary Claude Code sessions: own process, own folder, permission requests
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CLAUDE, killTree, launch, openPath } from './platform.mjs';
import { ADMIN, adminArgs, adminPrompt, setPage } from './admin.mjs';
const ROOT = path.dirname(fileURLToPath(import.meta.url)),
  DATA = process.env.OFFICE_DATA || ROOT,
  FILE = path.join(DATA, 'sessions.json'),
  WORK = path.join(DATA, 'work');
export const MODELS = ['', 'opus', 'sonnet', 'haiku', 'fable'],
  MODES = ['manual', 'acceptEdits', 'plan', 'auto'],
  EFFORTS = ['', 'low', 'medium', 'high', 'xhigh', 'max'],
  SLEEP = 10 * 60_000;
const SAVED = [
    'id',
    'name',
    'role',
    'dept',
    'cwd',
    'model',
    'effort',
    'mode',
    'sessionId',
    'allow',
    'items',
    'page',
    'arch',
  ],
  people = new Map(),
  clients = new Set();
let nextId = 1,
  timer;
const cut = (s, n = 3000) => (s.length > n ? s.slice(0, n) + '\n… (cut)' : s),
  shorten = o =>
    o && typeof o === 'object'
      ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'string' ? cut(v) : v]))
      : o;
const view = p => ({
  ...Object.fromEntries(
    ['id', 'name', 'cwd', 'model', 'effort', 'mode', 'busy', 'page', 'arch', 'since'].map(k => [k, p[k]]),
  ),
  allow: p.allow.length,
});
const emit = m => {
    for (const c of clients) c.write(`data: ${JSON.stringify(m)}\n\n`);
  },
  emitOne = p => {
    emit({ type: 'agent', agent: view(p) });
    save();
  };

if (fs.existsSync(FILE))
  try {
    for (const p of JSON.parse(fs.readFileSync(FILE, 'utf8'))) {
      for (const i of p.items) {
        nextId = Math.max(nextId, i.id + 1);
        if (i.state === 'pending') i.state = 'cancelled';
        if (i.state === 'active') i.state = 'error';
      }
      people.set(p.id, { ...p, busy: false, keys: new Map() });
    }
  } catch {
    fs.renameSync(FILE, FILE + '.broken');
  }
const SET = path.join(DATA, 'settings.json');
let settings = { model: 'opus', effort: 'medium', mode: 'manual' };
try {
  settings = { ...settings, ...JSON.parse(fs.readFileSync(SET, 'utf8')) };
} catch {} // what new hires start with
if (!people.has(ADMIN))
  people.set(ADMIN, {
    id: ADMIN,
    name: 'Admin',
    role: '',
    dept: '',
    ...settings,
    sessionId: null,
    allow: [],
    items: [],
    page: 0,
    busy: false,
    keys: new Map(),
  });
people.get(ADMIN).cwd = ROOT;
const saveNow = () => {
  clearTimeout(timer);
  timer = null;
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(
    FILE + '.tmp',
    JSON.stringify([...people.values()].map(p => Object.fromEntries(SAVED.map(k => [k, p[k]])))),
  );
  fs.renameSync(FILE + '.tmp', FILE);
};
const save = () => {
  timer ??= setTimeout(saveNow, 500);
};

function add(p, item, key) {
  item.id = nextId++;
  p.items.push(item);
  if (p.items.length > 300) p.items.splice(0, p.items.length - 300);
  if (key) p.keys.set(key, item);
  emit({ type: 'item', id: p.id, item });
  save();
  return item;
}
const patch = (p, item, data) => {
  Object.assign(item, data);
  emit({ type: 'item', id: p.id, item });
  save();
};
function setBusy(p, on) {
  p.idleSince = Date.now();
  if (p.busy === on) return;
  p.busy = on;
  if (on) p.since = Date.now();
  emitOne(p);
}
const closeAsks = p => {
  for (const i of p.items) if (i.kind === 'permission' && i.state === 'pending') patch(p, i, { state: 'cancelled' });
};
const alwaysOf = (list = []) => {
  const rules = list.filter(s => s.type === 'addRules' && s.behavior === 'allow').flatMap(s => s.rules),
    mode = list.find(s => s.type === 'setMode' && s.mode === 'acceptEdits')?.mode;
  return rules.length || mode ? { rules, mode } : undefined;
};
const pageOf = p => path.join(p.cwd, 'page.html'),
  checkPage = p => {
    if (p.id === ADMIN) return;
    const t = Math.round(fs.statSync(pageOf(p), { throwIfNoEntry: false })?.mtimeMs ?? 0);
    if (t !== p.page) {
      p.page = t;
      emitOne(p);
    }
  };

const PAGES = path.join(DATA, 'pages'),
  archive = p => {
    if (!p.page || p.page === p.arch || !fs.existsSync(pageOf(p))) return;
    fs.mkdirSync(PAGES, { recursive: true });
    fs.copyFileSync(pageOf(p), path.join(PAGES, `${p.id}-${p.page}.html`));
    p.arch = p.page;
  }; // a finished page stays in the house even after its author rewrites it

function onEvent(p, e) {
  if (e.type === 'control_request' && e.request.subtype === 'can_use_tool') {
    p.raw.set(e.request_id, e.request.input);
    return add(
      p,
      {
        kind: 'permission',
        requestId: e.request_id,
        name: e.request.tool_name,
        input: shorten(e.request.input),
        always: alwaysOf(e.request.permission_suggestions),
        state: 'pending',
      },
      'perm:' + e.request_id,
    );
  }
  if (e.type === 'control_cancel_request') {
    const i = p.keys.get('perm:' + e.request_id);
    if (i?.state === 'pending') patch(p, i, { state: 'cancelled' });
    return;
  }
  if (e.parent_tool_use_id) return; // the insides of subagents are not shown
  if (e.type === 'system' && e.subtype === 'init') {
    p.sessionId = e.session_id;
    save();
  } else if (e.type === 'system' && e.subtype === 'background_tasks_changed') {
    p.bg = e.tasks.length;
    p.idleSince = Date.now();
  } else if (e.type === 'stream_event') {
    const v = e.event;
    if (v.type === 'message_start') {
      setBusy(p, true);
      p.streamed = v.message.id;
    } else if (v.type === 'content_block_start' && v.content_block.type === 'text')
      p.text = add(p, { kind: 'text', text: '' });
    else if (v.type === 'content_block_delta' && v.delta.type === 'text_delta' && p.text) {
      p.text.text += v.delta.text;
      emit({ type: 'append', id: p.id, item: p.text.id, text: v.delta.text });
      save();
    }
  } else if (e.type === 'assistant') {
    for (const b of e.message.content)
      if (b.type === 'tool_use')
        add(p, { kind: 'tool', name: b.name, input: shorten(b.input), state: 'active', output: '' }, 'tool:' + b.id);
      else if (b.type === 'text' && e.message.id !== p.streamed) add(p, { kind: 'text', text: b.text });
  } else if (e.type === 'user' && Array.isArray(e.message.content)) {
    for (const b of e.message.content) {
      const i = b.type === 'tool_result' && p.keys.get('tool:' + b.tool_use_id);
      if (i)
        patch(p, i, {
          state: b.is_error ? 'error' : 'done',
          output: cut(
            typeof b.content === 'string' ? b.content : (b.content || []).map(c => c.text ?? `[${c.type}]`).join('\n'),
          ),
        });
    }
    checkPage(p);
  } else if (e.type === 'result') {
    if (e.is_error && !p.stopping) add(p, { kind: 'error', text: e.result || e.errors?.join('\n') || e.subtype });
    p.stopping = false;
    checkPage(p);
    archive(p);
    setBusy(p, false);
  }
}

const prompt = p =>
  p.id === ADMIN
    ? adminPrompt
    : [
        `Your name is ${p.name}${p.dept ? `, department “${p.dept}”` : ''}.`,
        p.role && `Your role: ${p.role}`,
        `The owner talks to you in a game-like house office, often by voice, so words may be recognised with mistakes. Reply in the language of their last message.
Start the last reply of every turn with one or two short sentences with the point, as a separate paragraph without markup: they will be spoken aloud. Then the details.
If the result can be shown (a page, a mock-up, a report), save it as one self-contained file ${pageOf(p)}: the owner will open it right from your room. If there is nothing to show, do not create the file.`,
      ]
        .filter(Boolean)
        .join('\n\n');

function start(p) {
  const args = [
    '-p',
    '--input-format',
    'stream-json',
    '--output-format',
    'stream-json',
    '--include-partial-messages',
    '--verbose',
    '--permission-prompt-tool',
    'stdio',
    '--permission-mode',
    p.mode,
    '--disallowedTools',
    'AskUserQuestion',
    ...(process.env.AGENT_CHROME ? ['--chrome'] : []), // the owner's own browser, so only on request
    '--append-system-prompt',
    prompt(p),
    ...(p.id === ADMIN ? adminArgs() : []),
    ...(p.allow.length ? ['--settings', JSON.stringify({ permissions: { allow: p.allow } })] : []),
    ...(p.model ? ['--model', p.model] : []),
    ...(p.effort ? ['--effort', p.effort] : []),
    ...(p.sessionId ? ['--resume', p.sessionId] : []),
  ];
  const proc = (p.proc = launch(CLAUDE, args, { cwd: p.cwd }));
  p.bg = 0;
  p.keys.clear();
  p.raw = new Map();
  p.text = null;
  p.stopping = false;
  let buf = '',
    err = '';
  proc.stdout.setEncoding('utf8').on('data', d => {
    if (p.proc !== proc) return;
    buf += d;
    const lines = buf.split('\n');
    buf = lines.pop();
    for (const l of lines) {
      let e;
      try {
        e = JSON.parse(l);
      } catch {
        continue;
      }
      onEvent(p, e);
    }
  });
  proc.stderr.setEncoding('utf8').on('data', d => {
    err = (err + d).slice(-1500);
  });
  proc.stdin.on('error', () => {});
  const ended = why => {
    if (p.proc !== proc) return;
    p.proc = null;
    p.bg = 0;
    closeAsks(p);
    if (p.busy) add(p, { kind: 'error', text: `The process exited: ${why}\n${err}`.trim() });
    setBusy(p, false);
  };
  proc.on('error', e => ended(e.message));
  proc.on('close', c => ended(`code ${c}`));
}
const write = (p, o) => p.proc.stdin.write(JSON.stringify(o) + '\n');
function kill(p) {
  const pid = p.proc?.pid;
  p.proc = null;
  p.bg = 0;
  closeAsks(p);
  return pid ? killTree([pid]) : null;
} // together with its MCP servers
setInterval(() => {
  for (const p of people.values()) if (p.proc && !p.busy && !p.bg && Date.now() - p.idleSince > SLEEP) kill(p);
}, 30_000).unref(); // a sleeping teammate holds no memory, the next message continues the conversation

const folder = dir => {
  if (!path.isAbsolute(dir) || !fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory())
    throw new Error('No such folder: ' + dir);
  return path.resolve(dir);
};
function newDir(name) {
  const safe =
    name
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
      .slice(0, 60)
      .replace(/[. ]+$/, '')
      .trim() || 'Teammate';
  for (let i = 1; ; i++) {
    const d = path.join(WORK, i > 1 ? `${safe} ${i}` : safe);
    if (!fs.existsSync(d)) {
      fs.mkdirSync(d, { recursive: true });
      return d;
    }
  }
}
const check = o => {
  if (!MODELS.includes(o.model)) throw new Error('Unknown model');
  if (!EFFORTS.includes(o.effort)) throw new Error('Unknown effort');
  if (!MODES.includes(o.mode)) throw new Error('Unknown mode');
};
const one = id => {
  const p = people.get(id);
  if (!p) throw new Error('No such session');
  return p;
};
const halt = p => {
  if (p.busy) add(p, { kind: 'note', text: 'Stopped' });
  kill(p);
  setBusy(p, false);
};
export const actions = {
  hire({
    id,
    name,
    role = '',
    dept = '',
    cwd = '',
    model = settings.model,
    effort = settings.effort,
    mode = settings.mode,
  }) {
    // a repeated call with the same id changes nothing
    if (!/^[\w-]{8,60}$/.test(id ?? '')) throw new Error('Bad id');
    if (people.has(id)) return view(people.get(id));
    check({ model, effort, mode });
    name = String(name || 'Teammate').slice(0, 60);
    const p = {
      id,
      name,
      role: String(role),
      dept: String(dept),
      cwd: cwd ? folder(cwd) : newDir(name),
      model,
      effort,
      mode,
      sessionId: null,
      allow: [],
      items: [],
      page: 0,
      busy: false,
      keys: new Map(),
    };
    p.page = Math.round(fs.statSync(pageOf(p), { throwIfNoEntry: false })?.mtimeMs ?? 0);
    people.set(id, p);
    emitOne(p);
    return view(p);
  },
  send({ id, text }) {
    const p = one(id);
    if (!text?.trim()) throw new Error('Empty message');
    if (!fs.existsSync(p.cwd)) throw new Error('Folder is missing: ' + p.cwd);
    if (!p.proc) start(p);
    add(p, { kind: 'user', text });
    write(p, { type: 'user', message: { role: 'user', content: text } });
    setBusy(p, true);
  },
  stop({ id }) {
    const p = one(id);
    if (!p.busy || !p.proc) return;
    if (p.stopping) {
      kill(p);
      setBusy(p, false);
      return;
    }
    p.stopping = true;
    write(p, { type: 'control_request', request_id: 'stop-' + nextId++, request: { subtype: 'interrupt' } });
    closeAsks(p);
    add(p, { kind: 'note', text: 'Stopped' });
  },
  permission({ id, requestId, allow, always }) {
    const p = one(id),
      i = p.keys.get('perm:' + requestId);
    if (i?.state !== 'pending' || !p.proc) throw new Error('The request is already closed');
    const forever = allow && always && i.always;
    write(p, {
      type: 'control_response',
      response: {
        subtype: 'success',
        request_id: requestId,
        response: allow
          ? {
              behavior: 'allow',
              updatedInput: p.raw.get(requestId),
              ...(forever && {
                updatedPermissions: [
                  ...(forever.rules.length
                    ? [{ type: 'addRules', rules: forever.rules, behavior: 'allow', destination: 'session' }]
                    : []),
                  ...(forever.mode ? [{ type: 'setMode', mode: forever.mode, destination: 'session' }] : []),
                ],
              }),
            }
          : { behavior: 'deny', message: 'The owner denied this action' },
      },
    });
    p.raw.delete(requestId);
    if (forever) {
      p.allow = [
        ...new Set([
          ...p.allow,
          ...forever.rules.map(r => (r.ruleContent ? `${r.toolName}(${r.ruleContent})` : r.toolName)),
        ]),
      ];
      if (forever.mode) p.mode = forever.mode;
      emitOne(p);
    }
    patch(p, i, { state: forever ? 'always' : allow ? 'allowed' : 'denied' });
  },
  edit({ id, model, effort, mode }) {
    const p = one(id),
      n = { model: model ?? p.model, effort: effort ?? p.effort ?? '', mode: mode ?? p.mode };
    check(n);
    if (p.busy) throw new Error('Wait for the reply to finish or stop the teammate');
    kill(p);
    Object.assign(p, n);
    emitOne(p);
  },
  settings({ model, effort, mode, all }) {
    // all: apply to all current staff too, busy ones stay as they were
    const n = { model, effort, mode };
    check(n);
    settings = n;
    fs.writeFileSync(SET, JSON.stringify(n));
    emit({ type: 'settings', settings });
    if (!all) return;
    const busy = [...people.values()].filter(p => p.busy);
    for (const p of people.values())
      if (!p.busy) {
        kill(p);
        Object.assign(p, n);
        emitOne(p);
      }
    return { busy: busy.map(p => p.name) };
  },
  reset({ id }) {
    const p = one(id);
    halt(p);
    Object.assign(p, { sessionId: null, items: [], allow: [] });
    emit({ type: 'clear', id });
    emitOne(p);
  },
  rest({ id }) {
    halt(one(id));
  }, // dismissed: the process is stopped, the folder and the session stay
  open({ id }) {
    openPath(one(id).cwd);
  },
};
setPage(m => {
  const c = [...clients].at(-1);
  if (!c) return false;
  c.write(`data: ${JSON.stringify(m)}\n\n`);
  return true;
});
export function connect(res) {
  for (const c of clients) {
    c.write('data: {"type":"taken"}\n\n');
    clients.delete(c);
  }
  clients.add(res); // one tab plays at a time, otherwise tabs would overwrite each other’s house
  res.write(
    `data: ${JSON.stringify({ type: 'snapshot', settings, agents: [...people.values()].map(p => ({ ...view(p), items: p.items })) })}\n\n`,
  );
  return () => clients.delete(res);
}
export const busyNames = () => [...people.values()].filter(p => p.busy || p.bg).map(p => p.name);
export const working = () => [...people.values()].some(p => p.busy || p.bg),
  pageFile = id => {
    const [, sid, v] = id.match(/^([\w-]{8,60})(?:\/(\d+))?$/) ?? [],
      p = people.get(sid),
      f = v ? path.join(PAGES, `${sid}-${v}.html`) : p && pageOf(p);
    return f && fs.existsSync(f) ? f : null;
  };
export async function shutdown() {
  await Promise.all(
    [...people.values()]
      .map(kill)
      .filter(Boolean)
      .map(
        k =>
          new Promise(r => {
            k.on('close', r);
            k.on('error', r);
          }),
      ),
  );
  saveNow();
}
