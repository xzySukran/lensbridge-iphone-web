# iphone-web – halaman kamera iPhone/iPad

Halaman yang dibuka di Safari. Isinya: masukkan kode + PIN, PAKE di browser, lalu kamera iPhone dikirim lewat WebRTC ke PC. Setelah tersambung, kamera iPhone tampil di layar dan bisa dibuat layar penuh.

* **Deploy:** Worker statis `lensbridge-cam` → `https://lensbridge-cam.<akun>.workers.dev`
* **Satu file konfigurasi:** `public/js/config.js` (`SIGNAL_URL`, `APP_VERSION`, `PROTOCOL_VERSION`)
* **Versi:** `VERSION`, ubah lewat `npm run version:set -- x.y.z`

```bash
npm install
npm test          # PAKE + AES-GCM JS identik dengan Rust (tests/vectors.json)
npm run dev       # pratinjau lokal (wrangler)
npm run deploy
```

## Struktur

```
public/
  index.html, css/style.css
  js/config.js      ← ubah saat deploy
  js/app.js         UI, kamera, WebRTC, layar penuh, pengaturan dari PC
  js/session.js     WebSocket + PAKE + kanal terenkripsi (tanpa DOM, diuji di Node)
  js/pake.js        CPace ristretto255 + AES-256-GCM (WebCrypto)
  js/vendor/        noble-curves (dibundel, tanpa CDN)
  manifest.webmanifest, icons/   "Tambah ke Layar Utama" → layar penuh tanpa bilah Safari
  _headers          CSP & header keamanan
tests/
  vectors.json      dibuat oleh system/: cargo run -p lb-protocol --example vectors
  vectors.test.mjs, e2e.test.mjs
```

## Layar penuh

* **iPad:** tombol ⛶ memakai Fullscreen API.
* **iPhone:** Safari tidak mengizinkan layar penuh untuk elemen halaman. Tombol ⛶ memakai mode imersif: hanya gambar kamera yang tampil, ketuk layar untuk menampilkan tombol. Untuk menyembunyikan bilah Safari juga: **Bagikan › Tambah ke Layar Utama**, lalu buka dari ikon LensBridge (halaman langsung tampil layar penuh).
* Ketuk dua kali video untuk berganti tampilan pas (utuh) / penuh (terpotong).

Resolusi, frame rate, dan kualitas diatur dari Control Panel di PC; halaman ini menerapkannya otomatis.

## Kompatibilitas

`PROTOCOL_VERSION` di `config.js` harus sama dengan `system/crates/lb-protocol`. Jika kode kriptografi di `system` berubah, salin ulang `tests/vectors.json` (CI di monorepo memeriksanya).


## Lisensi

[MIT](./LICENSE) © 2026 Muhammad Sukran.
