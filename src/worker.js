// Chạy nguyên bản mã PHP của CMS ngay trong trình duyệt (PHP biên dịch sang WebAssembly, gói @php-wasm).
// Trang vỏ (shell.js) gửi yêu cầu vào đây, giống như trình duyệt gửi yêu cầu lên hosting.
// Dữ liệu người xem sửa được giữ trong IndexedDB của chính trình duyệt đó.
import { PHP, loadPHPRuntime, setPhpIniEntries } from '@php-wasm/universal';
import * as phpLoader from '../node_modules/@php-wasm/web-8-4/asyncify/php_8_4.js';

const BASE = new URL('../', self.location.href).pathname;   // /tudo-cms-demo/
const PREFIX = BASE + 'web';                                // website demo nằm ở /tudo-cms-demo/web/
const ORIGIN = self.location.origin;
const ROOT = '/www', PUB = ROOT + '/public', STORE = ROOT + '/storage', DB = STORE + '/tudo.sqlite';
const KEEP = [STORE, PUB + '/uploads'];                     // những thư mục CMS ghi vào
const MIME = { js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml', ico: 'image/x-icon', txt: 'text/plain; charset=utf-8' };

let php, bundle, cookies = {}, saved = new Map(), touched = false, times = {}; // times: giờ tạo của các bản sao lưu

/* ---------- Lưu trong trình duyệt ---------- */
let idb = null;
const wait = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
async function openStore() {
  try {
    const r = indexedDB.open('tudo-cms-demo', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('files');
    idb = await wait(r);
  } catch (e) { idb = null; console.warn('Không lưu được trong trình duyệt này, tải lại trang sẽ về dữ liệu mẫu.', e); }
}
async function readStore() {
  if (!idb) return null;
  const s = idb.transaction('files').objectStore('files');
  const [keys, vals] = await Promise.all([wait(s.getAllKeys()), wait(s.getAll())]);
  const m = new Map(keys.map((k, i) => [k, vals[i]]));
  const meta = m.get('meta'); m.delete('meta');
  // Chưa sửa gì mà mở lại vào ngày khác thì lấy dữ liệu mẫu mới, để ngày tháng luôn gần hôm nay
  return meta && meta.version === bundle.version && m.has(DB) && (meta.touched || meta.day === today()) ? { meta, files: m } : null;
}
const today = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
function* walk(dir) {
  if (!php.isDir(dir)) return;
  for (const n of php.listFiles(dir)) {
    const p = dir + '/' + n;
    if (php.isDir(p)) yield* walk(p); else yield p;
  }
}
const same = (a, b) => { if (!a || a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };
/** Chép mọi file đã đổi sang IndexedDB trong một lần ghi, nên tắt máy giữa chừng cũng không có dữ liệu dở dang. */
async function persist() {
  if (!idb || php.isFile(DB + '-journal')) return; // đang ghi dở thì giữ bản tốt gần nhất
  const now = new Set(), put = [];
  for (const dir of KEEP) for (const p of walk(dir)) {
    if (p.endsWith('-journal')) continue;
    now.add(p);
    const b = php.readFileAsBuffer(p);
    if (p.startsWith(STORE + '/backups/')) times[p] ??= Math.floor(Date.now() / 1000);
    if (!same(saved.get(p), b)) put.push([p, b.slice()]);
  }
  const gone = [...saved.keys()].filter((p) => !now.has(p));
  for (const p of gone) delete times[p];
  const meta = JSON.stringify([cookies, touched]);
  if (!put.length && !gone.length && meta === persist.meta) return;
  try {
    const t = idb.transaction('files', 'readwrite'), s = t.objectStore('files');
    for (const [p, b] of put) s.put(b, p);
    for (const p of gone) s.delete(p);
    s.put({ version: bundle.version, cookies, touched, times, day: today() }, 'meta');
    await new Promise((ok, no) => { t.oncomplete = ok; t.onerror = t.onabort = () => no(t.error); });
    for (const [p, b] of put) saved.set(p, b);
    for (const p of gone) saved.delete(p);
    persist.meta = meta;
  } catch (e) { console.warn('Chưa lưu được vào trình duyệt', e); }
}

/* ---------- Khởi động ---------- */
const bytes = (b64) => { const s = atob(b64), a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; };
const put = (path, data) => { php.mkdirTree(path.slice(0, path.lastIndexOf('/'))); php.writeFile(path, data); };
const wipe = () => KEEP.forEach((d) => { if (php.isDir(d)) php.rmdir(d, { recursive: true }); });

async function seedFiles() {
  for (const [p, b64] of Object.entries(bundle.data)) put(ROOT + '/' + p, bytes(b64));
  php.mkdirTree(STORE + '/logs'); php.mkdirTree(STORE + '/sessions');
  const r = await php.run({ scriptPath: '/demo/first-run.php', $_SERVER: { DEMO_SITE_URL: ORIGIN + PREFIX, DEMO_SEED_DATE: bundle.seedDate } });
  if (r.text.trim() !== 'ok') throw new Error('Chưa chuẩn bị được dữ liệu mẫu: ' + r.text.slice(0, 500) + r.errors.slice(0, 500));
}

async function boot() {
  const part = [0, 0], total = phpLoader.dependenciesTotalSize;
  const tell = () => postMessage({ type: 'progress', value: Math.min(1, (part[0] + part[1]) / (total * 1.12)) });
  const counted = (res, i) => new Response(res.body.pipeThrough(new TransformStream({ transform(c, x) { part[i] += c.byteLength; tell(); x.enqueue(c); } })), { headers: { 'Content-Type': res.headers.get('Content-Type') || '' } });
  const get = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(`Tải ${u} không được (mã ${r.status})`); return r; };

  const wasm = get(phpLoader.dependencyFilename), files = get(BASE + 'php/cms.json' + self.location.search).then((r) => counted(r, 1).json());
  files.catch(() => {});
  let fail; const failed = new Promise((_, no) => { fail = no; });
  const runtime = loadPHPRuntime(phpLoader, {
    instantiateWasm(imports, done) {
      (async () => {
        const r = counted(await wasm, 0);
        const { instance, module } = r.headers.get('Content-Type').startsWith('application/wasm')
          ? await WebAssembly.instantiateStreaming(r, imports) : await WebAssembly.instantiate(await r.arrayBuffer(), imports);
        done(instance, module);
      })().catch(fail);
      return {};
    },
  });
  const id = await Promise.race([runtime, failed]);
  bundle = await files;
  php = new PHP(id);
  await setPhpIniEntries(php, {
    'date.timezone': 'Asia/Ho_Chi_Minh', memory_limit: '512M', upload_max_filesize: '16M', post_max_size: '20M', max_file_uploads: '20',
    display_errors: '0', log_errors: '1', auto_prepend_file: '/demo/prepend.php',
    // Bản demo không gửi email và không gọi ra ngoài; CMS tự báo khi máy chủ thiếu các chức năng này
    disable_functions: 'mail,curl_init,proc_open,exec,shell_exec,system,passthru,popen',
  });
  for (const [p, b64] of Object.entries(bundle.app)) put(ROOT + '/' + p, bytes(b64));
  for (const [p, text] of Object.entries(bundle.demo)) put('/demo/' + p, text);

  await openStore();
  const old = await readStore().catch(() => null);
  if (old) {
    for (const [p, b] of old.files) put(p, b);
    php.mkdirTree(STORE + '/logs'); php.mkdirTree(STORE + '/sessions');
    saved = old.files; cookies = old.meta.cookies || {}; touched = !!old.meta.touched; times = old.meta.times || {};
    persist.meta = JSON.stringify([cookies, touched]);
    await php.run({ scriptPath: '/demo/touch.php', $_SERVER: { DEMO_TIMES: JSON.stringify(times) } });
  } else {
    if (idb) await wait(idb.transaction('files', 'readwrite').objectStore('files').clear()).catch(() => {});
    await seedFiles(); await persist();
  }
}

/* ---------- Trả lời yêu cầu ---------- */
const enc = new TextEncoder(), dec = new TextDecoder();
const ATTR = /(\s(?:href|action|src|srcset|poster|data-index|data-thanks|formaction)=")\/(?!\/)/g;

function takeCookies(list) {
  for (const line of list || []) {
    const [pair, ...attrs] = line.split(';'), i = pair.indexOf('=');
    if (i < 1) continue;
    const name = pair.slice(0, i).trim(), value = pair.slice(i + 1).trim();
    const at = Object.fromEntries(attrs.map((a) => { const [k, ...v] = a.trim().split('='); return [k.toLowerCase(), v.join('=')]; }));
    const dead = value === '' || value === 'deleted' || (at['max-age'] !== undefined && +at['max-age'] <= 0) || (at.expires && Date.parse(at.expires) < Date.now());
    if (dead) delete cookies[name]; else cookies[name] = value;
  }
}

function staticFile(path) {
  if (/(^|\/)\.|\.php$/i.test(path)) return null;
  const file = PUB + path;
  if (path.includes('..') || !php.isFile(file)) return null;
  const ext = path.split('.').pop().toLowerCase();
  let body = php.readFileAsBuffer(file);
  // admin.js, crm.js, media.js gọi thẳng /quan-tri/...: ở bản demo website nằm trong thư mục con
  if (ext === 'js') body = enc.encode(dec.decode(body).replace(/(["'`])\/quan-tri(?=[/"'`])/g, `$1${PREFIX}/quan-tri`));
  return { status: 200, headers: [['Content-Type', MIME[ext] || 'application/octet-stream'], ['Cache-Control', 'no-cache'], ['X-Content-Type-Options', 'nosniff']], body };
}

async function run(method, url, headers, body) {
  const path = decodeURIComponent(url.split('?')[0]);
  const h = { ...headers, host: self.location.host };
  delete h.cookie;
  const jar = Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; ');
  if (jar) h.cookie = jar;
  if (method === 'POST') { h.origin = ORIGIN; h['content-length'] = String(body ? body.byteLength : 0); }
  const r = await php.run({
    relativeUri: url, scriptPath: PUB + '/index.php', protocol: self.location.protocol.replace(':', ''), method, headers: h,
    body: body && body.byteLength ? new Uint8Array(body) : undefined,
    $_SERVER: { REMOTE_ADDR: '127.0.0.1', DOCUMENT_ROOT: PUB, SCRIPT_NAME: '/index.php', PHP_SELF: '/index.php', REQUEST_URI: url,
      QUERY_STRING: url.includes('?') ? url.slice(url.indexOf('?') + 1) : '', HTTPS: self.location.protocol === 'https:' ? 'on' : '' },
  }).catch((e) => { if (e.response) return e.response; throw e; });
  if (r.errors) console.warn('PHP:', path, r.errors);
  takeCookies(r.headers['set-cookie']);
  return r;
}

function toPublic(r) {
  const out = [];
  let html = false;
  for (const [k, vals] of Object.entries(r.headers)) {
    if (['set-cookie', 'content-length', 'x-powered-by', 'transfer-encoding', 'status'].includes(k)) continue;
    for (let v of vals) {
      if (k === 'location' && /^\/(?!\/)/.test(v)) v = PREFIX + v;
      if (k === 'content-type' && /^text\/html/i.test(v)) html = true;
      out.push([k, v]);
    }
  }
  let body = r.bytes;
  if (html && body.length) {
    body = enc.encode(dec.decode(body).replace(ATTR, `$1${PREFIX}/`).replace('</head>', `<script src="${BASE}frame.js${self.location.search}"></script></head>`));
  }
  return { status: r.httpStatusCode, headers: out, body };
}

const go = (to) => ({ status: 302, headers: [['location', PREFIX + to]], body: new Uint8Array(0) });
const field = (html, name) => (html.match(new RegExp(`<input[^>]*name="${name}"[^>]*>`)) || [''])[0].match(/value="([^"]*)"/)?.[1] || '';

/** Các nút trên thanh demo. Đăng nhập nhanh vẫn đi qua đúng form đăng nhập của CMS. */
async function demoAction(path) {
  if (path === '/__demo/dat-lai') {
    wipe(); cookies = {}; saved = new Map(); persist.meta = ''; touched = false; times = {};
    if (idb) await wait(idb.transaction('files', 'readwrite').objectStore('files').clear()).catch(() => {});
    await seedFiles(); await persist();
    return go('/');
  }
  const role = path.match(/^\/__demo\/dang-nhap\/(\w+)$/)?.[1], acc = role && bundle.accounts[role];
  if (!acc) return go('/');
  const login = async () => {
    delete cookies.tudo_admin;
    const page = await run('GET', '/quan-tri/dang-nhap', {}, null);
    const form = new URLSearchParams({ _csrf: field(page.text, '_csrf'), email: acc.email, password: bundle.password });
    return run('POST', '/quan-tri/dang-nhap', { 'content-type': 'application/x-www-form-urlencoded' }, enc.encode(form.toString()));
  };
  const ok = (r) => r.httpStatusCode >= 300 && r.httpStatusCode < 400;
  let r = await login();
  if (!ok(r)) {
    await php.run({ scriptPath: '/demo/restore-user.php', $_SERVER: { DEMO_EMAIL: acc.email, DEMO_NAME: acc.name, DEMO_ROLE: acc.role, DEMO_PASSWORD: bundle.password } });
    r = await login();
  }
  await persist();
  return ok(r) ? go('/quan-tri') : toPublic(r);
}

async function handle({ method, url, headers, body }) {
  const path = decodeURIComponent(url.split('?')[0]);
  if (path.startsWith('/__demo/')) return demoAction(path);
  if (method === 'GET' || method === 'HEAD') { const f = staticFile(path); if (f) return f; }
  const res = toPublic(await run(method, url, headers, body));
  if (method === 'POST' && !/^\/quan-tri\/(dang-nhap|dang-xuat)$/.test(path)) touched = true;
  if (method === 'POST') await persist(); // lưu xong mới trả lời, để đóng tab ngay cũng không mất
  else { clearTimeout(handle.t); handle.t = setTimeout(() => { queue = queue.then(persist, persist); }, 400); }
  return res;
}

let queue = Promise.resolve();
const ready = boot();
ready.then(() => postMessage({ type: 'ready', accounts: bundle.accounts, password: bundle.password }), (e) => { console.error(e); postMessage({ type: 'error', message: String(e?.message || e) }); });

self.onmessage = (e) => {
  const { req, port } = e.data;
  queue = queue.catch(() => {}).then(() => ready).then(() => handle(req)).then(
    (res) => { const b = res.body.slice().buffer; port.postMessage({ ...res, body: b }, [b]); },
    (err) => { console.error(err); port.postMessage({ status: 500, headers: [['content-type', 'text/plain; charset=utf-8']], body: enc.encode('Bản demo gặp lỗi: ' + (err?.message || err)).buffer }); },
  );
};
