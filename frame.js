// Nạp vào từng trang của bản demo: giữ link trong bản demo, mở link ngoài ở tab mới.
(() => {
  const BASE = new URL('.', document.currentScript.src).pathname, WEB = BASE + 'web';
  const inside = (p) => p === WEB || p.startsWith(WEB + '/');
  // Mở riêng một trang bên trong (tab mới, link dán thẳng): đưa vào trang vỏ, vì chỉ ở đó mới chắc có PHP trả lời
  if (window.parent === window) { location.replace(BASE + '?go=' + encodeURIComponent((location.pathname.slice(WEB.length) || '/') + location.search + location.hash)); return; }
  const framed = window.parent !== window, touch = matchMedia('(pointer:coarse)').matches;
  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[href]');
    if (!a || !/^https?:$/.test(a.protocol)) return;
    if (a.origin !== location.origin) { if (framed && a.target !== '_blank') { a.target = '_blank'; a.rel = 'noopener'; } return; }
    if (!inside(a.pathname) && !a.pathname.startsWith(BASE)) a.href = WEB + a.pathname + a.search + a.hash;
    // Điện thoại tạm dừng tab nằm phía sau, nên mở ngay trong khung thay vì tab mới
    if (framed && touch && a.target === '_blank') a.removeAttribute('target');
  }, true);
  document.addEventListener('submit', (e) => {
    const f = e.target, u = new URL(f.getAttribute('action') || location.href, location.href);
    if (u.origin === location.origin && !inside(u.pathname)) f.setAttribute('action', WEB + u.pathname + u.search);
  }, true);
  if (framed) {
    const tell = () => parent.postMessage({ type: 'tudo-page', path: location.pathname.slice(WEB.length) + location.search, title: document.title }, location.origin);
    addEventListener('DOMContentLoaded', tell); addEventListener('pageshow', tell);
  }
})();
