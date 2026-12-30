// Rescue screen: if an edit by the admin broke the house, it offers the last working version. Works without the rest of the code
window.gameErrors = [];
const keepErr = t => gameErrors.push(String(t).slice(0, 600));
addEventListener(
  'error',
  e => keepErr(e.error?.stack ?? e.message ?? 'File failed to load ' + (e.target?.src ?? '')),
  true,
);
addEventListener('unhandledrejection', e => keepErr(e.reason?.stack ?? e.reason));
{
  const post = (u, d = {}) =>
      fetch(u, { method: 'POST', headers: { 'x-office': '1' }, body: JSON.stringify(d) }).then(r => r.json()),
    t0 = Date.now(),
    wait = setInterval(() => {
      if (window.game) return clearInterval(wait);
      if (!gameErrors.length || Date.now() - t0 < 3000) return;
      clearInterval(wait);
      post('/hello', { errors: gameErrors }).catch(() => {});
      new EventSource('/events').onmessage = e => JSON.parse(e.data).type === 'reload' && location.reload();
      const b = document.createElement('button'),
        p = document.querySelector('#load p');
      if (!p) return;
      p.textContent = 'The house did not start: ' + gameErrors[0].split('\n')[0];
      b.className = 'main';
      b.textContent = 'Restore the last version';
      b.onclick = () =>
        post('/rollback').then(r => {
          if (r.error) p.textContent = r.error;
          else location.reload();
        });
      document.querySelector('#load i').replaceWith(b);
    }, 500);
}
