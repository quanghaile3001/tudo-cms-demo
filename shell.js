// Trang vỏ: đăng ký Service Worker, chạy PHP trong một luồng riêng, hiện website trong khung.
const $ = (s) => document.querySelector(s), BASE = new URL('.', location.href).pathname, WEB = BASE + 'web';
const frame = $('#web'), load = $('#load'), note = $('#note'), bar = $('#bar'), start = new URLSearchParams(location.search).get('go');
const ROLES = { quantri: 'Quản trị', bientap: 'Biên tập', tuvan: 'Tư vấn' };
let worker = null, up = false, told = false, leading = false, live = false;

const fail = (title, text) => { load.hidden = false; load.classList.add('bad'); $('#load h1').textContent = title; note.textContent = text; $('#retry').hidden = false; };
$('#retry').onclick = () => location.reload();
$('#clean').onclick = () => { indexedDB.deleteDatabase('tudo-cms-demo'); worker?.terminate(); setTimeout(() => location.reload(), 300); };
const show = (path) => { frame.contentWindow.location.replace(WEB + path); };
const remember = (p) => { try { sessionStorage.setItem('tudo_demo_path', p); } catch { /* không nhớ được thì mở trang đầu */ } };
const last = () => { try { return sessionStorage.getItem('tudo_demo_path'); } catch { return null; } };
const safe = (p) => (p && /^\/(?!\/)/.test(p) && !p.startsWith('/__demo') ? p : null);

const shown = () => { if (load.classList.contains('bad')) return; load.hidden = true; document.body.classList.add('on'); };
// Trang không phải HTML (ảnh, sitemap) không tự báo được, nên dựa thêm vào sự kiện tải xong
frame.addEventListener('load', () => { if (up) shown(); });
function opened() {
  if (up) return; up = true;
  show(safe(start) || safe(last()) || '/quan-tri/dang-nhap');
  if (start) history.replaceState(null, '', BASE);
}
addEventListener('message', (e) => {
  if (e.origin !== location.origin || e.source !== frame.contentWindow || e.data?.type !== 'tudo-page') return;
  shown(); remember(e.data.path); document.title = e.data.title + ' | Bản demo';
  const admin = /^\/quan-tri(\/|$)/.test(e.data.path);
  // Lần đầu tới trang đăng nhập thì hiện sẵn tài khoản dùng thử
  if (e.data.path.startsWith('/quan-tri/dang-nhap') && !told) { told = true; $('#acc').showModal(); }
  $('#go-web').setAttribute('aria-pressed', String(!admin)); $('#go-admin').setAttribute('aria-pressed', String(admin));
});

$('#go-web').onclick = () => show('/');
$('#go-admin').onclick = () => show('/quan-tri');
const dlg = $('#acc');
$('#open-acc').onclick = () => dlg.showModal();
dlg.addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) { if (e.target === dlg) dlg.close(); return; }
  if (b.dataset.role) show('/__demo/dang-nhap/' + b.dataset.role);
  if (b.id === 'reset') { if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Bấm lần nữa để xóa mọi thay đổi'; return; } show('/__demo/dat-lai'); }
  $('#reset').textContent = 'Đặt lại dữ liệu mẫu'; delete $('#reset').dataset.sure;
  dlg.close();
});

function startPhp() {
  worker = new Worker(BASE + 'php/worker.js?v=ea7d2c1ced');
  return new Promise((ok, no) => {
    worker.onerror = () => { if (live) return; fail('Chưa mở được bản demo', 'Trình duyệt này không chạy được. Bạn thử Chrome, Edge hoặc Safari bản mới.'); no(new Error('worker')); };
    worker.onmessage = ({ data }) => {
      if (data.type === 'progress') { const p = Math.round(data.value * 100); bar.value = p; note.textContent = p < 100 ? `Đang tải ${p}%. Lần đầu tải khoảng 9 MB.` : 'Đang mở trang quản trị'; }
      if (data.type === 'error') { fail('Chưa mở được bản demo', data.message); $('#clean').hidden = false; no(new Error(data.message)); }
      if (data.type === 'ready') ok();
    };
  });
}

(async () => {
  if (!('serviceWorker' in navigator) || !window.WebAssembly || !navigator.locks) {
    return fail('Trình duyệt này chưa mở được bản demo', 'Nếu bạn mở link từ Zalo hay Facebook, hãy bấm dấu ba chấm rồi chọn mở bằng Chrome hoặc Safari. Cửa sổ ẩn danh của Firefox cũng không mở được.');
  }
  try {
    const reg = await navigator.serviceWorker.register(BASE + 'sw.js', { scope: WEB + '/', updateViaCache: 'none' });
    const sw = reg.active || reg.waiting || reg.installing;
    if (sw.state !== 'activated') await new Promise((ok) => { sw.addEventListener('statechange', () => sw.state === 'activated' && ok()); if (reg.active) ok(); });
  } catch (e) { return fail('Trình duyệt này chưa mở được bản demo', 'Trình duyệt đang chặn chức năng cần thiết. Bạn thử cửa sổ thường của Chrome, Edge hoặc Safari.'); }

  // Mở nhiều tab: chỉ một tab chạy PHP và giữ dữ liệu, các tab khác dùng chung, nên không tab nào thấy dữ liệu cũ
  const chan = new BroadcastChannel('tudo-cms-demo');
  chan.onmessage = (e) => { if (e.data === 'who' && leading) chan.postMessage(live ? 'ready' : 'booting'); if (e.data === 'ready' && !leading) opened(); };
  navigator.serviceWorker.addEventListener('message', (e) => {
    const { type, req, port } = e.data || {};
    if (type === 'no-leader') { takeOver(); return; }
    if (!port) return;
    if (type === 'leader?') { if (leading && live) port.postMessage(true); return; }
    if (type === 'request') worker.postMessage({ req, port }, req.body ? [port, req.body] : [port]);
  });
  navigator.serviceWorker.startMessages();
  const lead = async () => {
    leading = true;
    try { await startPhp(); } catch { worker?.terminate(); leading = false; failed = true; return; } // nhường cho tab khác
    live = true;
    chan.postMessage('ready'); opened();
    await new Promise(() => {}); // giữ quyền chạy PHP tới khi đóng tab
  };
  let failed = false, asking = false;
  // Tab đang chạy PHP bị điện thoại tạm dừng: hỏi lần nữa, không thấy trả lời thì tab đang xem nhận chạy
  const takeOver = async () => {
    if (leading || failed || asking || document.hidden) return;
    asking = true;
    const ok = await ping(); asking = false;
    if (!ok && !leading) claim(true);
  };
  const ping = () => new Promise((ok) => {
    const on = (e) => { if (e.data === 'ready' || e.data === 'booting') end(true); };
    const end = (v) => { clearTimeout(t); chan.removeEventListener('message', on); ok(v); }, t = setTimeout(() => end(false), 4000);
    chan.addEventListener('message', on); chan.postMessage('who');
  });
  let waiting = null;
  const claim = (steal) => {
    waiting?.abort(); waiting = steal ? null : new AbortController();
    navigator.locks.request('tudo-cms-demo', steal ? { steal: true } : { signal: waiting.signal }, lead).catch((e) => { if (e?.name === 'AbortError' && leading) lost(); });
  };
  const lost = () => { leading = live = false; worker?.terminate(); fail('Bản demo đang mở ở tab khác', 'Bấm nút dưới đây để dùng tiếp ở tab này.'); };
  const { held } = await navigator.locks.query();
  if (!held.some((l) => l.name === 'tudo-cms-demo')) return claim(false);
  note.textContent = 'Đang nối với tab demo đang mở';
  claim(!(await ping()));
  setTimeout(() => { if (!up && !leading) $('#retry').hidden = false; }, 30000);
})();
