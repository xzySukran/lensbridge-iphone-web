# Changelog – iphone-web

## 1.5.1 – 2026-12-23

- Halaman boleh ditampilkan sebagai pratinjau (iframe) **hanya** di portofolio `https://porto-project.pages.dev`; situs lain tetap diblokir (CSP `frame-ancestors`).

## 1.5.0 – 2026-12-22

- **Kamera Pro** (tombol PRO): zoom, EV, ISO & shutter manual, white balance (otomatis/manual/suhu warna), fokus (otomatis/sekali/manual + jarak), senter, pilihan lensa (0.5× Ultra Wide, 1×, Tele). Kontrol muncul sesuai kemampuan kamera yang dilaporkan Safari; yang tidak didukung ditandai.
- Blur latar bawaan iPhone (efek Potret): sakelar bila Safari mengizinkan, selain itu panduan lewat Pusat Kontrol › Efek Video.
- Nilai kamera manual tetap berlaku setelah ganti kamera/lensa.
- Sensor gerak: posisi iPhone (tegak/miring) dikirim ke PC, sehingga gambar bisa diputar otomatis walau kunci rotasi aktif.
- Delay lebih rendah: prioritas jaringan tinggi, tanpa penurunan resolusi sengaja, encoder mulai di bitrate target (diatur PC).

## 1.0.0 – 2026-12-21

- Halaman pairing (kode + PIN) dengan PAKE di browser.
- Tampilan kamera iPhone setelah tersambung, mode layar penuh (Fullscreen API di iPad, mode imersif + PWA di iPhone).
- Menerima pengaturan resolusi, frame rate, dan kualitas dari Control Panel PC.
- Alamat server signaling diatur di `public/js/config.js`.
