# LensBridge iphone-web – v1.5.0

| | |
|---|---|
| **Komponen** | `lensbridge-iphone-web` (halaman kamera untuk Safari iPhone/iPad) |
| **Versi** | **1.5.0** (sebelumnya 1.0.0) |
| **Tanggal** | 22 Desember 2026 |
| **Alamat** | https://lensbridge-cam.system-project.workers.dev |
| **Worker Cloudflare** | `lensbridge-cam` |
| **Pasangan versi** | system **v2.0.0**, download-web **v1.2.0** |
| **Protokol** | tetap versi 1 (kompatibel dengan software PC 1.0.0 dan 2.0.0) |

Versi terlihat di bagian bawah halaman pairing: *LensBridge v1.5.0*.

---

## 1. Ringkasan

Menambah panel **Kamera Pro** (kontrol kamera manual seperti aplikasi kamera profesional), mengirim posisi iPhone (tegak/miring) ke PC, dan menurunkan delay pengiriman video.

## 2. Fitur baru

### 2.1 Kamera Pro (tombol **PRO** di layar kamera)

| Kontrol | Keterangan |
|---|---|
| Lensa | 0.5× Ultra Wide, 1× Utama, Tele, kamera gabungan (sesuai model iPhone). |
| Zoom | Slider sesuai rentang zoom kamera. |
| EV | Kompensasi eksposur (lebih terang / lebih gelap). |
| ISO & shutter | Mode eksposur *Manual*. |
| White balance | Otomatis, Manual (suhu warna dalam Kelvin), Kunci sekarang. |
| Fokus | Otomatis, Fokus sekali, Manual + jarak fokus. |
| Senter | Nyala/mati. |
| Blur latar | Efek Potret bawaan iPhone: sakelar bila Safari mengizinkan; bila tidak, panduan **Pusat Kontrol › Efek Video › Potret**. Blur dibuat iPhone sendiri, tanpa menambah delay. |
| Kembalikan semua ke otomatis | Reset semua kontrol. |

* Kontrol yang ditampilkan mengikuti apa yang dilaporkan Safari untuk kamera tersebut (`MediaStreamTrack.getCapabilities()`). Kontrol yang tidak tersedia disebutkan di bagian bawah panel, dengan saran memakai **Percantik** di Control Panel PC.
* Nilai manual tetap berlaku setelah ganti kamera atau lensa.
* Panel menyesuaikan posisi layar (bawah saat tegak, samping saat miring).
* File baru: `public/js/procam.js`.

### 2.2 Posisi iPhone untuk PC

* Halaman membaca sensor gerak (izin *Gerak & Orientasi* diminta saat menekan **Hubungkan**).
* Posisi `portrait` / `landscape-cw` / `landscape-ccw` dikirim ke PC dalam pesan `status` terenkripsi. Software PC v2.0.0 memakainya untuk tombol **Landscape-kan** (memutar gambar walau kunci rotasi iPhone aktif).
* Arah dikalibrasi otomatis saat tampilan halaman ikut berputar.

## 3. Perbaikan

| Masalah | Perbaikan |
|---|---|
| Delay & gambar turun kualitas saat jaringan sibuk | Parameter pengirim: `priority` dan `networkPriority` = `high`, `scaleResolutionDownBy` = 1 (resolusi tidak diturunkan sengaja), `degradationPreference` = `maintain-framerate` (gerakan tetap mulus). |
| Gambar buram di awal | Bekerja sama dengan software PC 2.0.0 yang meminta encoder mulai di bitrate target. |
| Logo halaman masih lingkaran sederhana | Ikon baru (sama dengan aplikasi PC) untuk halaman, favicon, dan Layar Utama. |
| Izin sensor tidak dideklarasikan | `_headers`: `Permissions-Policy` menambah `accelerometer=(self), gyroscope=(self)`. |

## 4. Perubahan teknis

| File | Perubahan |
|---|---|
| `public/js/procam.js` | **Baru** – panel Kamera Pro. |
| `public/js/app.js` | Tombol PRO, pilihan lensa, sensor gerak, parameter pengirim rendah delay, `orientation` di pesan status. |
| `public/index.html`, `public/css/style.css` | Tombol PRO, panel Kamera Pro, logo baru. |
| `public/icons/*` | Ikon baru. |
| `public/_headers` | Izin sensor gerak. |
| `public/js/config.js`, `VERSION`, `package.json`, `CHANGELOG.md` | 1.5.0 |

`public/js/session.js` dan `public/js/pake.js` (keamanan pairing) **tidak berubah**.

## 5. Kompatibilitas

| Kombinasi | Hasil |
|---|---|
| iphone-web 1.5.0 + software PC 2.0.0 | Semua fitur. |
| iphone-web 1.5.0 + software PC 1.0.0 | Berfungsi, termasuk Kamera Pro; data orientasi diabaikan PC lama. |

Kebutuhan: iOS/iPadOS 15+ dengan Safari. Kontrol kamera tertentu (misalnya ISO, senter, blur latar) bergantung pada versi iOS dan model iPhone.

## 6. Cara deploy

```bash
cd iphone-web
git push        # workflow deploy otomatis ke Worker lensbridge-cam
```

Mengubah versi berikutnya: `npm run version:set -- x.y.z` (mengubah `VERSION`, `package.json`, dan `config.js` sekaligus).

## 7. Pengujian yang dilakukan

| Uji | Hasil |
|---|---|
| `npm test` (vektor PAKE JavaScript ↔ Rust) | Lulus |
| End-to-end `session.js` ↔ software PC (Rust) | Lulus |
| Chromium dengan kamera palsu: pairing → video → panel PRO | Berfungsi, tanpa error konsol; video diterima PC 1280×720 |

Belum diuji di iPhone sungguhan; ketersediaan tiap kontrol perlu dicek di perangkat.

## 8. Keterbatasan yang diketahui

* Safari tidak menyediakan semua kontrol di semua iPhone; yang tidak tersedia ditandai di panel.
* Blur latar tidak bisa dinyalakan dari halaman di sebagian iOS; gunakan Pusat Kontrol.
* Bila izin *Gerak & Orientasi* ditolak, orientasi otomatis tidak bekerja (fitur lain tetap jalan).
