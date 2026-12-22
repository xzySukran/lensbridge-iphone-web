# LensBridge iphone-web – v1.5.1

| | |
|---|---|
| **Versi** | **1.5.1** (sebelumnya 1.5.0) |
| **Tanggal** | 23 Desember 2026 |
| **Alamat** | https://lensbridge-cam.system-project.workers.dev |

## Perubahan

| File | Sebelum | Sesudah |
|---|---|---|
| `public/_headers` | `frame-ancestors 'none'` (tidak boleh di-iframe sama sekali) | `frame-ancestors https://porto-project.pages.dev` |

Halaman kamera kini bisa tampil sebagai **Preview** di kartu portofolio. Situs lain tetap tidak bisa menampilkan halaman ini di dalam frame, sehingga perlindungan clickjacking tetap ada. Di dalam pratinjau, kamera tidak bisa dibuka (tidak ada izin kamera untuk frame); pratinjau hanya menampilkan halaman pairing.

`public/js/config.js`, `VERSION`, `package.json`, `CHANGELOG.md`: 1.5.1. Kode lain tidak berubah.
