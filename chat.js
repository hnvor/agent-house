// Staff: real Claude Code sessions. Whatever the server sends is what you see in the house
import { THREE, fy, cx, RW, DEPTH, colAt, view } from './gfx.js';
import { ITEM, DISHES, GOODS } from './items.js';
import { Actor } from './people.js';
import { onWorld } from './world.js';
import {
  $,
  el,
  S,
  save,
  shut,
  note,
  toast,
  side,
  objs,
  alarm,
  trophy,
  keep,
  sawWork,
  barDraw,
  project,
  spot,
  focus,
  coins,
  coinSound,
  give,
  heart,
  isMuted,
  flush,
  loopHooks,
  seatHooks,
  goodPic,
} from './game.js';
const R = Math.random,
  demo = new URLSearchParams(location.search).get('demo');
const post = async (url, data) => {
  if (demo != null) return {};
  try {
    return await (await fetch(url, { method: 'POST', headers: { 'x-office': '1' }, body: data })).json();
  } catch {
    return { error: 'No connection to the house server. Run npm start again.' };
  }
};
const send = async (path, data) => {
  const r = await post('/' + path, JSON.stringify(data));
  if (r.error) toast(r.error, 7000);
  return r;
};

// ---------- words ----------
const base = p =>
    String(p ?? '')
      .split(/[\\/]/)
      .pop(),
  VERBS = {
    Read: 'Reading',
    Write: 'Writing',
    Edit: 'Editing',
    Bash: 'Running',
    PowerShell: 'Running',
    Grep: 'Searching',
    Glob: 'Finding files',
    WebSearch: 'Searching the web',
    WebFetch: 'Opening',
    Task: 'Delegating',
    Agent: 'Delegating',
    TodoWrite: 'Planning',
    Skill: 'Using a skill',
  },
  NOUNS = {
    Read: 'read',
    Write: 'write',
    Edit: 'edit',
    Bash: 'run',
    PowerShell: 'run',
    WebFetch: 'open',
    WebSearch: 'search the web for',
  };
const detail = i => {
    const o = i.input ?? {};
    return o.file_path
      ? base(o.file_path)
      : String(o.command ?? o.pattern ?? o.query ?? o.url ?? o.description ?? o.skill ?? '');
  },
  doing = i => `${VERBS[i.name] ?? base(i.name.replaceAll('__', '/'))} ${detail(i)}`.trim(),
  asking = i => `${NOUNS[i.name] ?? i.name} ${detail(i)}`.trim();
const pending = a => a.log.find(i => i.kind === 'permission' && i.state === 'pending'),
  plain = t =>
    t
      .replace(/```[\s\S]*?(```|$)/g, '')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/^#{1,6} /gm, '')
      .replace(/[*`]/g, '')
      .trim();
const lastText = a =>
  a.log
    .slice(a.log.findLastIndex(i => i.kind === 'user') + 1)
    .findLast(i => (i.kind === 'text' || i.kind === 'error') && i.text.trim());
const spoken = t => {
  const p = plain(t)
      .split(/\n\s*\n/)[0]
      .replace(/\s+/g, ' '),
    s = p.match(/[^.!?…]+[.!?…]*/g) ?? [p];
  let o = s[0];
  if (s[1] && (o + s[1]).length < 200) o += s[1];
  return o.length > 240 ? o.slice(0, 230) + '…' : o;
};

export function startChat({ actorWorld, proxy }) {
  const staff = [],
    known = new Map();
  let talking = null,
    es = null;
  const roomOf = a => {
    const d = objs.get(a.s.desk)?.i;
    return d ? `${d.c},${d.l}` : null;
  };
  // ---------- a person in the house ----------
  function enter(s) {
    const a = new Actor(actorWorld, 'person', s.look ?? 0);
    Object.assign(a, { s, name: s.name, log: [], busy: false, state: 'idle', wait: 1 + R() * 5 });
    const d = objs.get(s.desk);
    if (d) a.put(d.i.l, d.i.x - 1.5, 3.6);
    else a.put(0, (R() - 0.5) * 8, 4);
    proxy(a, 1.1, 2.4, { person: a });
    const t = (a.tag = el('div', 'tag')),
      say = (a.bubble = el('div', 'say'));
    say.hidden = true;
    say.onclick = e => {
      if (e.target === say || e.target.tagName === 'SPAN') talk(a);
    };
    t.append(say, el('b', '', s.name));
    $('#tags').append(t);
    a.think = dt => think(a, dt);
    staff.push(a);
    if (d) sitDown(a);
    return a;
  }
  function sitDown(a) {
    const o = objs.get(a.s.desk);
    if (!o) return false;
    const s = o.u.seat,
      p = spot(o, s);
    a.l = o.i.l;
    a.sit(p.x, s.y - 0.98, p.z, s.r + o.i.r);
    a.at = 'desk';
    return true;
  }
  function toDesk(a) {
    const o = objs.get(a.s.desk);
    if (!o) return;
    const p = spot(o, { x: -1.3, z: 1.3 });
    a.at = 'way';
    a.go(o.i.l, p.x, Math.min(4, p.z), () => sitDown(a));
  }
  function think(a, dt) {
    // works at the desk, waits at the edge of the room, otherwise just lives
    if (a === admin && a.state === 'work') {
      a.anim = a.at === 'site' ? 'Interact' : 'Idle';
      if (a.site) {
        const [c, l] = a.site;
        a.site = null;
        a.at = 'way';
        a.go(l, cx(c) + 1.5, 4.2, () => {
          a.at = 'site';
          a.face = Math.PI;
        });
      }
      return;
    }
    a.typing = a.state === 'work';
    if (a.state === 'work') {
      if (a.at !== 'desk' && a.at !== 'way') toDesk(a);
      return;
    }
    if (a.state === 'wait') {
      const o = objs.get(a.s.desk);
      if (a.at !== 'front' && a.at !== 'way') {
        a.at = 'way';
        const c = o ? cx(o.i.c) : a.root.position.x;
        a.go(o?.i.l ?? a.l, c, 4.2, () => {
          a.at = 'front';
          a.face = 0;
        });
      }
      a.anim = a.at === 'front' ? 'Wave' : 'Idle';
      a.face = a.at === 'front' ? 0 : a.face;
      return;
    }
    a.anim = 'Idle';
    if ((a.wait -= dt) > 0) return;
    a.wait = 7 + R() * 16;
    const q = R(),
      rest = [...objs.values()].filter(o => o.d.visit && !staff.some(b => b !== a && b.goal === o.i.id));
    a.goal = null;
    if (q < 0.34 && objs.get(a.s.desk)) return toDesk(a);
    if (q < 0.8 && rest.length) {
      const o = rest[Math.floor(R() * rest.length)];
      a.goal = o.i.id;
      a.at = 'way';
      if (o.d.sit) {
        const p = spot(o, { x: 0, z: 1.5 });
        return a.go(o.i.l, p.x, Math.min(4.2, p.z), () => {
          const s = spot(o, { x: o.i.k === 'couch' ? (R() < 0.5 ? -0.6 : 0.6) : 0, z: 0.1 });
          a.l = o.i.l;
          a.sit(s.x, o.d.sit - 0.98, s.z, o.i.r, true);
          a.at = 'rest';
          a.wait = 14 + R() * 20;
        });
      }
      return a.go(o.i.l, o.i.x + (R() - 0.5), Math.min(4.2, o.i.z + 1.8), () => {
        a.at = 'look';
        a.face = Math.PI;
        a.wait = 5 + R() * 8;
      });
    }
    a.at = 'walk';
    if (q < 0.9) return a.go(0, (R() < 0.5 ? -1 : 1) * (cx(2) + (R() - 0.5) * 7), 4.3);
    const o = objs.get(a.s.desk);
    a.go(o?.i.l ?? 0, (o ? cx(o.i.c) : 0) + (R() - 0.5) * 7, 4);
  }
  seatHooks.push(id => {
    const a = staff.find(a => a.s.desk === id);
    if (a) {
      a.path = [];
      sitDown(a);
      alarmDraw();
    }
  });
  const alarmDraw = () => {
    alarm.clear();
    for (const a of staff)
      if (a.state === 'wait') {
        const k = roomOf(a);
        if (k) alarm.set(k, a);
      }
  };

  // ---------- session state and the bubble overhead ----------
  function sync(a) {
    const p = pending(a),
      t = lastText(a),
      s = p ? 'wait' : a.busy ? 'work' : a.news && t && /\?\s*$/.test(plain(t.text).slice(-3)) ? 'wait' : 'idle';
    if (a.state !== s) {
      a.state = s;
      if (s !== 'idle' && a.at !== 'desk') a.at = null;
      if (s === 'wait' && a.at === 'desk') a.at = null;
      a.wait = 2;
      if (s !== 'idle') a.path = [];
    }
    alarmDraw();
    bubble(a);
    if (talking === a) {
      head(a);
      logDraw(a);
    }
    screenDraw(a);
  }
  function bubble(a) {
    const b = a.bubble,
      p = pending(a),
      t = lastText(a);
    b.className = 'say';
    b.replaceChildren();
    b.hidden = false;
    const btn = (t, f, c) => {
      const x = el('button', c, t);
      x.onclick = e => {
        e.stopPropagation();
        f();
      };
      return x;
    };
    if (p) {
      b.classList.add('ask');
      const r = el('div', 'acts');
      r.append(
        btn('Allow', () => answer(a, true), 'main'),
        btn('No', () => answer(a, false)),
      );
      b.append(el('span', '', `Can I ${asking(p).slice(0, 90)}?`), r);
    } else if (a.busy) {
      b.classList.add('think');
      const i = a.log.findLast(i => i.kind === 'tool' && i.state === 'active');
      b.append(el('span', '', i ? doing(i).slice(0, 44) : 'Thinking'));
    } else if (a.news && t) {
      if (a.state === 'wait') b.classList.add('ask');
      const s = spoken(t.text);
      b.append(el('span', '', s.length > 110 ? s.slice(0, 105) + '…' : s));
      if (a.fresh) {
        const r = el('div', 'acts');
        r.append(btn('Open page', () => openPage(a.s.id, a.arch, a.name), 'main'));
        b.append(r);
      }
    } else b.hidden = true;
  }
  function screenDraw(a) {
    const m = objs.get(a.s.desk)?.u.screen;
    if (!m) return;
    const s = m.userData.screen,
      g = s.g;
    g.fillStyle = a.state === 'wait' ? '#7a2430' : a.busy ? '#142338' : '#24324f';
    g.fillRect(0, 0, s.w, s.h);
    if (a.busy) {
      a.lines ??= Array.from({ length: 9 }, () => [R() * 4, 3 + R() * 9]);
      if (R() < 0.7) {
        a.lines.shift();
        a.lines.push([Math.floor(R() * 4), 3 + R() * 9]);
      }
      a.lines.forEach(([x, w], i) => {
        g.fillStyle = ['#7fe0c3', '#ffd257', '#8fb7ff', '#ff9a8a'][(i + Math.floor(w)) % 4];
        g.fillRect(14 + x * 16, 12 + i * 16, w * 15, 7);
      });
    } else {
      g.fillStyle = '#fff';
      g.font = '700 34px Rubik';
      g.textAlign = 'center';
      g.fillText(a.state === 'wait' ? '?' : a.name, s.w / 2, 92);
      g.textAlign = 'left';
    }
    s.t.needsUpdate = true;
  }
  const answer = (a, allow, always = false) => {
    const i = pending(a);
    if (i) {
      note(allow ? 700 : 300, 0, 0.05, 0.12);
      send('permission', { id: a.s.id, requestId: i.requestId, allow, always });
    }
  };
  function finished(a) {
    const t = lastText(a);
    [659, 784, 1046].forEach((f, i) => note(f, i * 0.1, 0.05, 0.35));
    a.news = true;
    a.happy = 3;
    a.fresh = a.arch && a.arch !== a.seenArch;
    if (a !== admin && t?.kind !== 'error' && t) {
      coins(15, a.root.position.clone().setY(a.root.position.y + 2.6));
    }
    if (a.arch && a.arch !== a.seenArch) {
      a.seenArch = a.arch;
      if (!S.items.some(i => i.k === 'trophy' && i.d.sid === a.s.id && i.d.v === a.arch)) {
        const u = a.log.findLast(i => i.kind === 'user');
        trophy({ id: a.s.id, desk: a.s.desk, arch: a.arch, name: a.name, text: (u?.text ?? 'Work').slice(0, 90) });
        barDraw();
        toast(`${a.name}: new work is waiting in the archive. Press L`, 6000);
      }
    }
    sync(a);
    if (t && a === admin && talking !== a) toast(`Admin: ${spoken(t.text)}`, 9000);
    if (t) speak(a, talking === a || a === admin ? spoken(t.text) : `This is ${a.name}. ${spoken(t.text)}`);
  }
  function bind(a) {
    const k = known.get(a.s.id);
    if (!k) {
      if (a === admin) return;
      if (demo == null) send('hire', { id: a.s.id, name: a.s.name, role: a.s.role, dept: a.s.dept, cwd: a.s.cwd });
      return;
    }
    Object.assign(a, {
      log: k.items,
      busy: k.busy,
      page: k.page,
      arch: k.arch,
      model: k.model,
      effort: k.effort,
      mode: k.mode,
    });
    sync(a);
  }
  function onServer(m) {
    if (m.type === 'snapshot') {
      known.clear();
      for (const p of m.agents) known.set(p.id, p);
      staff.forEach(bind);
      staff.forEach(a => {
        a.seenArch = a.arch;
        if (a.arch && demo == null) keep({ sid: a.s.id, v: a.arch, name: a.name, text: 'Work' });
      });
      barDraw();
      return;
    } // the page may have been finished while the house was closed
    if (m.type === 'taken') {
      es.close();
      shut();
      const d = el('div'), i = el('div');
      d.id = 'load';
      i.append(el('h1', '', 'The house is open in another tab'), el('p', '', 'To live here, refresh the page.'));
      d.append(i);
      document.body.append(d);
      return;
    }
    if (m.type === 'reload') return reloadGame();
    if (m.type === 'world')
      return onWorld(m, {
        staff,
        hire: hireOne,
        site: (c, l) => {
          admin.site = [c, l];
        },
      })
        .then(
          result => ({ result }),
          e => ({ error: e.message }),
        )
        .then(r => post('/world', JSON.stringify({ n: m.n, ...r })));
    const id = m.type === 'agent' ? m.agent.id : m.id;
    let k = known.get(id);
    if (m.type === 'agent') {
      if (k) Object.assign(k, m.agent);
      else known.set(id, (k = { ...m.agent, items: [] }));
    }
    if (!k) return;
    if (m.type === 'item') {
      const n = k.items.findIndex(i => i.id === m.item.id);
      if (n < 0) k.items.push(m.item);
      else k.items[n] = m.item;
    } else if (m.type === 'append') {
      const i = k.items.findLast(i => i.id === m.item);
      if (i) i.text += m.text;
    } else if (m.type === 'clear') k.items = [];
    const a = staff.find(a => a.s.id === id);
    if (!a) return;
    const was = a.busy;
    bind(a);
    if (m.type === 'item' && m.item.kind === 'permission' && m.item.state === 'pending') {
      note(620, 0, 0.06, 0.2);
      note(830, 0.2, 0.06, 0.25);
    }
    if (was && !a.busy) finished(a);
  }
  if (demo == null) {
    es = new EventSource('/events');
    es.onmessage = e => onServer(JSON.parse(e.data));
    es.onerror = () => toast('The house server is not responding. Run npm start again.', 6000);
  } // the server stays up while the tab is open

  async function reloadGame() {
    if (rec) return setTimeout(reloadGame, 700);
    await flush();
    sessionStorage.setItem(
      'house-back',
      JSON.stringify({ id: talking?.s.id, text: $('#say').value, view: [view.tx, view.ty, view.td] }),
    );
    location.reload();
  } // the admin edited the code

  // ---------- conversation panel ----------
  function rich(t) {
    const d = el('div');
    t.trim()
      .split(/```[^\n]*\n?([\s\S]*?)(?:```|$)/)
      .forEach((p, i) => {
        if (i % 2) return d.append(el('pre', '', p.trimEnd()));
        p.replace(/^#{1,6} (.+)$/gm, '**$1**')
          .split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/)
          .forEach(s =>
            d.append(
              /^\*\*.+\*\*$/.test(s)
                ? el('b', '', s.slice(2, -2))
                : /^`.+`$/.test(s)
                  ? el('code', '', s.slice(1, -1))
                  : s,
            ),
          );
      });
    return d;
  }
  function row(a, i) {
    if (i.kind === 'user') return el('div', 'me', i.text);
    if (i.kind === 'text') return i.text.trim() ? rich(i.text) : null;
    if (i.kind === 'error') return el('div', 'bad', i.text);
    if (i.kind === 'note') return el('div', 'note', i.text);
    if (i.kind === 'tool') {
      const d = el('details');
      d.dataset.id = i.id;
      d.append(
        el('summary', '', doing(i).slice(0, 120)),
        el(
          'pre',
          '',
          (i.input?.command ? i.input.command + '\n\n' : '') +
            (i.output || (i.state === 'active' ? 'Running' : 'No output')),
        ),
      );
      return d;
    }
    const d = el('div', 'perm');
    d.append(
      el('b', '', `Can I ${asking(i).slice(0, 300)}?`),
      el(
        'pre',
        '',
        i.input?.command ??
          i.input?.content ??
          (i.input?.new_string != null
            ? `Before:\n${i.input.old_string}\n\nAfter:\n${i.input.new_string}`
            : (i.input?.plan ?? JSON.stringify(i.input, null, 1))),
      ),
    );
    if (i.state === 'pending') {
      const r = el('div', 'acts'),
        b = (t, c, f) => {
          const x = el('button', c, t);
          x.onclick = f;
          r.append(x);
        };
      b('Allow', 'main', () => answer(a, true));
      if (i.always) b('Always', '', () => answer(a, true, true));
      b('Deny', '', () => answer(a, false));
      d.append(r);
    } else
      d.append(
        el(
          'small',
          '',
          { allowed: 'Allowed', always: 'Always allowed', denied: 'Denied' }[i.state] ?? 'Closed',
        ),
      );
    return d;
  }
  let raf = 0;
  const logDraw = (a, down) => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      if (talking !== a) return;
      const l = $('#log'),
        end = down || l.scrollHeight - l.scrollTop - l.clientHeight < 60,
        open = new Set([...l.querySelectorAll('details[open]')].map(d => d.dataset.id)),
        top = l.scrollTop;
      l.replaceChildren(
        ...(a.log.length
          ? a.log.map(i => row(a, i)).filter(Boolean)
          : [
              el(
                'div',
                'note',
                a === admin
                  ? 'Say what to build, move or change in the game. For example: “dig a room on the left and make it a bedroom with a fireplace”. You can talk from anywhere: press V.'
                  : `${a.name} is waiting for a first task. This is a real Claude Code session with its own folder.`,
              ),
            ]),
      );
      l.querySelectorAll('details').forEach(d => {
        d.open = open.has(d.dataset.id);
      });
      l.scrollTop = end ? 1e9 : top;
    });
  };
  const fill = (s, list, v) => {
    if (document.activeElement !== $(s))
      $(s).replaceChildren(...list.map(([k, t]) => new Option(t, k, false, k === v)));
  };
  function head(a) {
    $('#who').textContent = a.name;
    $('#what').textContent =
      `${a.s.dept}, ${{ wait: 'waiting for you', work: 'working', idle: 'free' }[a.state].replace('free', 'no task')}`;
    $('#stop').hidden = !a.busy;
    $('#work').hidden = !a.page;
    $('#show').hidden = $('#treat').hidden = $('#fire').hidden = a === admin;
    $('#say').placeholder = a === admin ? 'Build, move, fix' : 'Give a task or reply';
    $('#hush').textContent = a.s.quiet ? 'Voice: off' : 'Voice: on';
    fill(
      '#model',
      [
        ['', 'Model: default'],
        ['opus', 'Opus'],
        ['sonnet', 'Sonnet'],
        ['haiku', 'Haiku'],
        ['fable', 'Fable'],
      ],
      a.model ?? '',
    );
    fill(
      '#effort',
      [
        ['', 'Effort: default'],
        ['low', 'Effort: low'],
        ['medium', 'Effort: medium'],
        ['high', 'Effort: high'],
        ['xhigh', 'Effort: very high'],
        ['max', 'Effort: max'],
      ],
      a.effort ?? '',
    );
    fill(
      '#mode',
      [
        ['manual', 'Ask about everything'],
        ['acceptEdits', 'Edits without asking'],
        ['plan', 'Plan only'],
        ['auto', 'Auto'],
      ],
      a.mode ?? 'manual',
    );
  }
  function talk(a) {
    talking = a;
    $('#talk').hidden = !a;
    if (!a) {
      stopMic(true);
      return;
    }
    side(null);
    talking = a;
    $('#talk').hidden = false;
    head(a);
    logDraw(a, true);
    const c = colAt(a.root.position.x);
    if (a.news) {
      a.news = false;
      if (a.state === 'wait' && !pending(a)) a.keep = true;
      sync(a);
    }
    $('#say').focus();
    return c;
  }
  $('#close').onclick = () => talk(null);
  $('#say').onkeydown = e => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      $('#talk form').requestSubmit();
    }
  };
  const ask = async (a, text) => {
    hush();
    if (talking !== a) toast(`You: ${text}`, 6000);
    a.news = false;
    await send('send', { id: a.s.id, text });
    logDraw(a, true);
  };
  $('#talk form').onsubmit = e => {
    e.preventDefault();
    const v = $('#say').value.trim();
    if (v && talking) {
      $('#say').value = '';
      ask(talking, v);
    }
  };
  $('#work').onclick = () => openPage(talking.s.id, talking.arch ?? '', talking.name);
  $('#show').onclick = () => {
    const d = objs.get(talking.s.desk)?.i;
    if (!d) return toast(`There is no desk for ${talking.name}. Tell the admin: “seat them at a free desk”.`, 6000);
    focus(d.c, d.l);
  };
  $('#stop').onclick = () => send('stop', { id: talking.s.id });
  $('#dir').onclick = () => send('open', { id: talking.s.id });
  for (const f of ['model', 'effort', 'mode'])
    $('#' + f).onchange = e => {
      e.target.blur();
      send('edit', { id: talking.s.id, [f]: e.target.value }).then(() => talking && head(talking));
    };
  const sure = (b, text, f) => {
    let t = 0;
    const was = $(b).textContent;
    $(b).onclick = () => {
      if (Date.now() < t) {
        t = 0;
        $(b).textContent = was;
        return f();
      }
      t = Date.now() + 4000;
      $(b).textContent = text;
      setTimeout(() => {
        $(b).textContent = was;
      }, 4000);
    };
  };
  sure('#fresh', 'Erase the chat?', () => send('reset', { id: talking.s.id }));
  sure('#fire', 'Really dismiss?', () => {
    const a = talking;
    talk(null);
    send('rest', { id: a.s.id });
    a.remove();
    a.tag.remove();
    staff.splice(staff.indexOf(a), 1);
    S.staff.splice(S.staff.indexOf(a.s), 1);
    alarmDraw();
    save();
  });
  $('#treat').onclick = () => {
    const a = talking,
      k = Object.keys(DISHES).find(k => S.inv[k]);
    if (!k) return toast('Nothing to treat them with. Cook something on the stove.');
    give(k, -1);
    a.happy = 5;
    heart(a.root.position.clone().setY(a.root.position.y + 1));
    note(784, 0, 0.05);
    note(988, 0.1, 0.05, 0.3);
    toast(`${a.name}: ${DISHES[k].n.toLowerCase()}, delicious!`);
  };
  const openPage = (sid, v, name) => {
      hush();
      sawWork(sid, v);
      if (window.documentPictureInPicture?.window) return void window.open(`/page/${sid}${v ? '/' + v : ''}`);
      $('#paper h2').textContent = `Work: ${name}`;
      $('#paper iframe').src = `/page/${sid}${v ? '/' + v : ''}`;
      $('#paper').hidden = false;
    },
    closePage = () => {
      $('#paper').hidden = true;
      $('#paper iframe').src = 'about:blank';
    };
  $('#paper button').onclick = closePage;

  // ---------- team and hiring ----------
  const team = () => [
    ...staff.map(a => {
      const r = el('div', 'row wide'),
        d = el('div', '', a.name),
        b = el('div');
      d.append(
        el('small', '', `${a.s.dept}, ${a.state === 'wait' ? 'waiting for you' : a.busy ? 'working' : 'no task'}`),
      );
      const go = el('button', a.state === 'wait' ? 'main' : '', 'Open');
      go.onclick = () => {
        look(a);
        talk(a);
      };
      b.append(go);
      r.append(d, b);
      return r;
    }),
    ...form(),
  ];
  let deskFor = null;
  function form() {
    const f = el('form'),
      i = (n, p, v = '') => {
        const x = el('input');
        x.name = n;
        x.placeholder = p;
        x.value = v;
        x.setAttribute('aria-label', p);
        x.autocomplete = 'off';
        return x;
      },
      b = el('button', 'main', 'Hire');
    f.style.cssText = 'display:grid;gap:8px;margin-top:8px';
    f.append(
      el('b', '', 'New teammate'),
      i('name', 'Name'),
      i('role', 'What they do'),
      i('dept', 'Department'),
      i('cwd', 'Project folder, if any'),
      b,
    );
    f.onsubmit = async e => {
      e.preventDefault();
      try {
        await hireOne(Object.fromEntries(new FormData(f)), deskFor);
        deskFor = null;
        side(null);
      } catch (e) {
        toast(e.message, 6000);
      }
    };
    return [f];
  }
  async function hireOne(o, desk) {
    if (!o.name.trim()) throw new Error('What is their name?');
    const free = desk ?? [...objs.values()].find(x => x.d.desk && !S.staff.some(p => p.desk === x.i.id))?.i.id;
    if (!free || !objs.get(free)?.d.desk || S.staff.some(p => p.desk === free))
      throw new Error('No free desk. Add one: “Build”, the “Work” tab.');
    const s = {
      id: 'house-' + Math.random().toString(36).slice(2, 12),
      name: o.name.trim(),
      role: o.role.trim(),
      dept: o.dept.trim() || 'No department',
      cwd: o.cwd.trim(),
      look: Math.floor(R() * 900),
      desk: free,
    };
    const r = await post('/hire', JSON.stringify({ id: s.id, name: s.name, role: s.role, dept: s.dept, cwd: s.cwd }));
    if (r.error) throw new Error(r.error);
    S.staff.push(s);
    const a = enter(s);
    a.path = [];
    a.pose = 'stand';
    a.put(0, cx(2) + 3, 4.3);
    a.happy = 2;
    toDesk(a);
    bind(a);
    save();
    toast(`${s.name} has joined the team`);
    return s;
  }
  const hire = desk => {
      deskFor = desk;
      side('team', 'Team', team);
      $('#side input[name=name]').focus();
    },
    look = a => {
      const p = a.root.position,
        c = colAt(p.x);
      focus(c, a.l);
    };
  let turnN = 0;
  const next = () => {
    const w = staff.filter(a => a.state === 'wait' || a.news);
    if (!w.length) return toast('Nobody is waiting. Time to dig.', 1800);
    const a = w[turnN++ % w.length];
    look(a);
    talk(a);
  };

  // ---------- voice: a tap on V stops by itself after a pause; holding V records until released ----------
  addEventListener('blur', () => {
    heldV = false;
  });
  const langOf = t => (/[іїєґ]/i.test(t) ? 'uk-UA' : /[а-яё]/i.test(t) ? 'ru-RU' : 'en-US'),
    hush = () => window.speechSynthesis?.cancel();
  function speak(a, text) {
    if (isMuted() || a.s.quiet || rec || !window.speechSynthesis) return;
    hush();
    const u = (speak.last = new SpeechSynthesisUtterance(text)),
      all = speechSynthesis.getVoices();
    u.lang = langOf(text);
    let l = all.filter(v => v.lang.startsWith(u.lang.slice(0, 2)));
    const n = l.filter(v => /natural/i.test(v.name));
    if (n.length) l = n;
    if (l.length) u.voice = l[(a.s.look ?? 0) % l.length];
    u.rate = 1.08;
    u.pitch = 0.85 + (a.s.look % 40) / 130;
    setTimeout(() => speechSynthesis.speak(u), 60);
  }
  $('#hush').onclick = () => {
    talking.s.quiet = !talking.s.quiet;
    if (talking.s.quiet) hush();
    head(talking);
    save();
  };
  let rec = null,
    heldV = false;
  const TAP = URL.createObjectURL(
    new Blob(
      [
        `registerProcessor('tap', class extends AudioWorkletProcessor { constructor() { super(); this.b = new Float32Array(1024); this.n = 0; } process(i) { const d = i[0][0]; if (d) { this.b.set(d, this.n); if ((this.n += d.length) >= 1024) { this.port.postMessage(this.b.slice()); this.n = 0; } } return true; } })`,
      ],
      { type: 'text/javascript' },
    ),
  ); // recording runs in its own thread, so a dropped frame does not cut words
  const ear = t => {
      $('#ear').hidden = !t;
      $('#ear span').textContent = t;
      $('#mic').textContent = rec ? 'Finish' : 'Speak';
    },
    stopMic = drop => rec?.stop(drop);
  $('#mic').onclick = () => (rec ? stopMic() : listen(talking));
  async function listen(a) {
    if (!a) return toast('First choose who to talk to');
    hush();
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true },
      });
    } catch (e) {
      return toast(
        e.name === 'NotFoundError'
          ? 'No microphone found'
          : 'No microphone access. Allow it with the icon to the left of the address.',
        7000,
      );
    }
    post('/warm');
    window.listening = true;
    const ctx = new AudioContext({ sampleRate: 16000 }),
      src = ctx.createMediaStreamSource(stream);
    await ctx.audioWorklet.addModule(TAP);
    const tap = new AudioWorkletNode(ctx, 'tap'),
      parts = [],
      r = (rec = {});
    let floor = 0.004,
      spoke = 0,
      quiet = 0,
      time = 0;
    r.stop = async drop => {
      if (rec !== r) return;
      rec = null;
      window.listening = false;
      tap.disconnect();
      src.disconnect();
      stream.getTracks().forEach(t => t.stop());
      ctx.close();
      if (drop || !spoke) {
        ear('');
        if (!drop) toast('Nothing was heard');
        return;
      }
      const pcm = new Int16Array(parts.length * 1024);
      parts.forEach((p, i) =>
        p.forEach((v, j) => {
          pcm[i * 1024 + j] = Math.max(-1, Math.min(1, v)) * 32767;
        }),
      );
      ear('Working out the words');
      const o = await post('/hear', pcm.buffer);
      if (!rec) ear('');
      if (o.error) return toast(o.error, 7000);
      if (!o.text) return toast('Could not make out any words');
      ask(a, o.text);
    };
    tap.port.onmessage = e => {
      if (rec !== r) return;
      const d = e.data;
      let s = 0;
      for (const v of d) s += v * v;
      const rms = Math.sqrt(s / d.length),
        dt = 1024 / 16000;
      parts.push(d);
      time += dt;
      if (!spoke) floor = Math.min(0.02, floor * 0.9 + rms * 0.1);
      if (rms > Math.max(0.009, spoke ? floor * 1.8 : floor * 2.2)) {
        spoke += dt;
        quiet = 0;
      } else quiet += dt;
      $('#ear i').style.transform = `scale(${1 + Math.min(1.4, rms * 14)})`;
      if (spoke < 0.15 && quiet > 0.6) spoke = 0;
      if (time > 60 || (!heldV && ((spoke && quiet > 2) || (!spoke && time > 9)))) r.stop();
    };
    src.connect(tap);
    tap.connect(ctx.destination);
    note(520, 0, 0.03, 0.12);
    ear(`${a.name} is listening`);
  }

  // ---------- frame: people and labels ----------
  let t2 = 0;
  const v = new THREE.Vector3();
  loopHooks.push((dt, time) => {
    staff.forEach(a => {
      a.update(dt);
      v.copy(a.root.position);
      v.y += a.pose === 'stand' ? 2.95 : 2.7;
      const [x, y, on] = project(v);
      a.tag.style.display = on ? '' : 'none';
      if (on) a.tag.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-100%)`;
      a.tag.style.zIndex = a.state === 'wait' ? 2 : 1;
    });
    if ((t2 += dt) > 0.35) {
      t2 = 0;
      staff.forEach(a => a.busy && screenDraw(a));
    }
  });
  S.staff.forEach(enter);
  S.admin ??= { id: 'house-admin', name: 'Admin', dept: 'Builds and repairs the house', look: 4 };
  const admin = enter(S.admin);
  staff.forEach(sync);
  const back = JSON.parse(sessionStorage.getItem('house-back') ?? 'null');
  sessionStorage.removeItem('house-back');
  if (back)
    setTimeout(() => {
      [view.tx, view.ty, view.td] = back.view;
      const a = staff.find(a => a.s.id === back.id);
      if (a) {
        talk(a);
        $('#say').value = back.text;
      }
    });
  setTimeout(() => post('/hello', JSON.stringify({ errors: window.gameErrors ?? [] })), 4000);
  if (demo === 'busy') {
    const [a, b, c, d] = staff;
    Object.assign(a, {
      busy: true,
      log: [
        { id: 1, kind: 'user', text: 'Make a page for a coffee shop' },
        { id: 2, kind: 'tool', name: 'Write', state: 'active', input: { file_path: 'page.html' } },
      ],
    });
    Object.assign(b, {
      busy: true,
      log: [
        { id: 3, kind: 'user', text: 'Check the tests' },
        { id: 4, kind: 'permission', name: 'Bash', state: 'pending', input: { command: 'npm test' } },
      ],
    });
    Object.assign(c, {
      busy: true,
      log: [
        { id: 5, kind: 'user', text: 'Compare three competitors' },
        { id: 6, kind: 'tool', name: 'WebSearch', state: 'active', input: { query: 'competitor prices' } },
      ],
    });
    staff.forEach(sync);
  } // only for checking the look: ?demo=busy
  return {
    talk,
    team,
    hire,
    next,
    staff,
    openPage,
    closePage,
    admin: () => talk(talking === admin ? null : admin),
    voice: () => {
      if (rec) return stopMic();
      heldV = true;
      const t = performance.now();
      addEventListener('keyup', function up(e) {
        if (e.code !== 'KeyV') return;
        removeEventListener('keyup', up);
        heldV = false;
        if (performance.now() - t > 600) stopMic();
      });
      listen(talking ?? admin);
    },
    finished,
    sync,
  };
}
