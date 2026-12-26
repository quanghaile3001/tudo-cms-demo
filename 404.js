// Mở thẳng link của một trang trong bản demo khi chưa có gì chạy: chuyển về trang vỏ kèm đường dẫn cần mở.
(() => {
  const BASE = '/tudo-cms-demo/', p = location.pathname, web = BASE + 'web';
  const to = p === web ? '/' : p.startsWith(web + '/') ? p.slice(web.length) + location.search : '';
  location.replace(BASE + (to ? '?go=' + encodeURIComponent(to) : ''));
})();
