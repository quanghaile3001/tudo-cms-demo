# TUDO EDU: bản demo website và trang quản trị

Mở: https://quanghaile3001.github.io/tudo-cms-demo/

Trang quản trị viết bằng PHP và SQLite. Bản demo chạy nguyên mã đó ngay trong trình duyệt, nhờ PHP biên dịch sang WebAssembly.
Tất cả khách hàng, số điện thoại và tài khoản ở đây là dữ liệu mẫu. Người xem sửa gì thì chỉ lưu trên trình duyệt của người đó.

Bộ chạy PHP là của dự án WordPress Playground (https://github.com/WordPress/wordpress-playground), giấy phép GPL-2.0-or-later. Phần ghép nối trong kho này (`shell.js`, `sw.js`, `frame.js`, `php/worker.js`) dùng cùng giấy phép, xem `LICENSE`.

`php/worker.js` được đóng gói từ `src/worker.js` bằng esbuild: `esbuild worker.js --bundle --minify --format=iife --target=es2022 --define:import.meta.url=self.location.href` (các gói chỉ dành cho Node đặt là external). Gói dùng kèm: `@php-wasm/web-8-4` và `@php-wasm/universal` bản 3.1.72, không sửa đổi, mã nguồn ở https://github.com/WordPress/wordpress-playground/tree/v3.1.72

Mã CMS, logo, ảnh và nội dung TUDO EDU không thuộc giấy phép GPL ở trên.
