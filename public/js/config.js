// ─────────────────────────────────────────────────────────────────────────────
// Satu-satunya file yang perlu diubah saat deploy halaman iPhone.
// ─────────────────────────────────────────────────────────────────────────────

// Alamat server signaling (folder system/signaling).
// Kosongkan ('') bila halaman ini disajikan oleh server yang sama (server-selfhost / uji lokal).
export const SIGNAL_URL = 'wss://lensbridge-signal.system-project.workers.dev/ws';

// Versi halaman (samakan dengan file VERSION). Ditampilkan di bagian bawah halaman.
export const APP_VERSION = '1.5.1';

// Versi protokol yang dipakai halaman ini; harus sama dengan PROTOCOL_VERSION di system/crates/lb-protocol.
export const PROTOCOL_VERSION = 1;
