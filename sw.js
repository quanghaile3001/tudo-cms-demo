// Bắt các yêu cầu của trang demo (/tudo-cms-demo/web/...) và chuyển cho tab đang chạy PHP trả lời, thay cho hosting.
const BASE = new URL('./', self.location.href).pathname, WEB = BASE + 'web/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let leader = null;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (u.origin !== self.location.origin) return;
  let path;
  if (u.pathname.startsWith(WEB)) path = '/' + u.pathname.slice(WEB.length);
  else if (u.pathname.startsWith(BASE)) return;   // file của chính bản demo
  else path = u.pathname;                          // /assets/... gọi từ mã JS của CMS
  e.respondWith(answer(e.request, path + u.search));
});

function ask(client, msg, ms, transfer = []) {
  return new Promise((ok) => {
    const c = new MessageChannel(), t = setTimeout(() => ok(null), ms);
    c.port1.onmessage = (m) => { clearTimeout(t); ok(m.data); };
    client.postMessage({ ...msg, port: c.port2 }, [c.port2, ...transfer]);
  });
}
const shells = async () => (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).filter((c) => { const p = new URL(c.url).pathname; return p === BASE || p === BASE + 'index.html'; });

async function findLeader() {
  if (leader) { const c = await self.clients.get(leader).catch(() => null); if (c && await ask(c, { type: 'leader?' }, 1500)) return c; leader = null; }
  for (let i = 0; i < 20; i++) {
    const all = await shells();
    if (!all.length) return null;
    if (i === 2) all.forEach((x) => x.postMessage({ type: 'no-leader' }));
    const c = await Promise.any(all.map(async (x) => { if (await ask(x, { type: 'leader?' }, 1500)) return x; throw 0; })).catch(() => null);
    if (c) { leader = c.id; return c; }
    await sleep(400);
  }
  return null;
}

const page = (title, text, wait = '') => new Response(`<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">${wait}<title>${title}</title></head><body style="font:16px/1.6 system-ui;max-width:32em;margin:15vh auto;padding:0 20px"><h1 style="font-size:22px">${title}</h1><p>${text}</p><p><a href="${BASE}" target="_blank">Mở bản demo</a></p></body></html>`, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });

async function answer(request, path) {
  const nav = request.mode === 'navigate';
  const body = ['GET', 'HEAD'].includes(request.method) ? null : await request.arrayBuffer();
  const c = await findLeader();
  if (!c) {
    if (!nav) return new Response('Bản demo chưa mở', { status: 503 });
    if (body) return page('Chưa lưu được', 'Tab demo chính đã đóng nên phần vừa bấm lưu chưa được ghi lại. Bạn mở lại bản demo, rồi quay về tab này và tải lại trang để gửi lần nữa.');
    if (!(await shells()).length) return Response.redirect(BASE + '?go=' + encodeURIComponent(path), 302);
    return page('Bản demo chưa trả lời', 'Trang sẽ tự nối lại sau vài giây.', '<meta http-equiv="refresh" content="3">');
  }
  const headers = Object.fromEntries(request.headers);
  if (request.referrer && request.referrer !== 'about:client') headers.referer = request.referrer;
  const r = await ask(c, { type: 'request', req: { method: request.method, url: path, headers, body } }, 120000, body ? [body] : []);
  if (!r) return new Response('Bản demo không trả lời. Bạn tải lại trang nhé.', { status: 504, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  const loc = r.headers.find(([k]) => k === 'location')?.[1];
  if (loc && r.status >= 300 && r.status < 400) return Response.redirect(new URL(loc, self.location.origin), r.status);
  return new Response([204, 205, 304].includes(r.status) || request.method === 'HEAD' ? null : r.body, { status: r.status, headers: r.headers });
}
