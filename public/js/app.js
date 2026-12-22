// LensBridge phone page: camera capture + WebRTC sender (Safari on iPhone / iPad).
// Resolution, frame rate and quality are controlled from the PC control panel.
import { connectPhone } from './session.js';
import { normalizeCode, normalizePin } from './pake.js';
import { SIGNAL_URL, APP_VERSION } from './config.js';
import * as procam from './procam.js';

const $ = (id) => document.getElementById(id);
const MESSAGES = {
  auth_failed: 'PIN atau kode salah. Periksa kembali di Control Panel PC.',
  not_found: 'Kode tidak ditemukan. Pastikan aplikasi di PC berjalan dan kodenya benar.',
  busy: 'Kode ini sedang dipakai perangkat lain.',
  rate_limited: 'Terlalu banyak percobaan. Coba lagi beberapa menit lagi.',
  locked: 'Kode dikunci karena terlalu banyak percobaan. Buat kode baru di PC.',
  timeout: 'Waktu habis. Periksa koneksi internet PC dan perangkat ini.',
  network: 'Tidak dapat terhubung ke server.',
  host_left: 'Aplikasi di PC ditutup atau koneksi diputus dari PC.',
  rotated: 'Kode sudah diganti di PC. Masukkan kode yang baru.',
  version: 'Versi aplikasi PC dan halaman ini berbeda. Perbarui LensBridge.',
  camera: 'Akses kamera ditolak. Izinkan di Pengaturan › Safari › Kamera, lalu muat ulang halaman.',
  insecure: 'Halaman harus dibuka lewat HTTPS agar kamera bisa dipakai.',
  webrtc: 'Koneksi video gagal. Coba lagi; jika tetap gagal, server TURN mungkin diperlukan.',
  closed: 'Koneksi terputus.',
  protocol: 'Terjadi kesalahan protokol.',
};

const st = {
  stream: null, facing: 'environment',
  // overwritten by the PC as soon as the secure channel is up
  video: { w: 1280, h: 720, fps: 30, bitrate: 3_300_000, quality: 'high' },
  pc: null, session: null, wakeLock: null, statsTimer: null, statsTicks: 0,
  last: null, pendingIce: [], restarting: false, active: false, uiTimer: null,
  deviceId: null, // chosen lens (Kamera Pro), null = default for st.facing
};

// ---------------- orientation (motion sensor) ----------------
// Reported to the PC so it can rotate the picture when the iPhone is held sideways with
// rotation lock on. iOS reports gravity on x negative when the top points left; the sign
// is re-calibrated whenever the page itself rotates (rotation lock off).
const orient = { value: 'portrait', sign: -1, sent: 0 };

async function startMotion() {
  try {
    if (typeof DeviceMotionEvent !== 'undefined' && DeviceMotionEvent.requestPermission) {
      if ((await DeviceMotionEvent.requestPermission()) !== 'granted') return;
    }
  } catch { return; }
  window.addEventListener('devicemotion', onMotion);
}

function onMotion(e) {
  const g = e.accelerationIncludingGravity;
  if (!g || g.x == null || g.y == null) return;
  const ax = Math.abs(g.x), ay = Math.abs(g.y);
  const ui = typeof window.orientation === 'number' ? window.orientation : (screen.orientation?.angle ?? 0);
  if (ax > 7 && (ui === 90 || ui === -90 || ui === 270)) orient.sign = (g.x > 0) === (ui === 90) ? 1 : -1;
  let v = orient.value;
  if (ax > ay + 2.5 && ax > 5) v = g.x * orient.sign > 0 ? 'landscape-ccw' : 'landscape-cw';
  else if (ay > ax + 2.5) v = 'portrait';
  if (v !== orient.value) {
    orient.value = v;
    sendStatus();
  }
}

// ---------------- pairing form ----------------
function formatCodeInput(e) {
  const raw = e.target.value.replace(/[^0-9a-z]/gi, '').toUpperCase().slice(0, 6);
  e.target.value = raw.length > 3 ? `${raw.slice(0, 3)}-${raw.slice(3)}` : raw;
}

function showPairError(key) {
  const el = $('pairError');
  el.textContent = MESSAGES[key] || key || '';
  el.hidden = !key;
}

function signalUrl() {
  if (SIGNAL_URL) return SIGNAL_URL;
  return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
}

function init() {
  $('version').textContent = `LensBridge v${APP_VERSION}`;
  $('code').addEventListener('input', formatCodeInput);
  const fromHash = normalizeCode(decodeURIComponent(location.hash.replace(/^#(code=)?/, '')));
  if (fromHash) { $('code').value = `${fromHash.slice(0, 3)}-${fromHash.slice(3)}`; $('pin').focus(); }
  $('pairForm').addEventListener('submit', onSubmit);
  $('flipBtn').addEventListener('click', (e) => { e.stopPropagation(); switchCamera(st.facing === 'user' ? 'environment' : 'user'); });
  $('fsBtn').addEventListener('click', (e) => { e.stopPropagation(); toggleFullscreen(); });
  $('stopBtn').addEventListener('click', (e) => { e.stopPropagation(); teardown(null, true); });
  $('proBtn').addEventListener('click', (e) => { e.stopPropagation(); openPro(); });
  $('proClose').addEventListener('click', (e) => { e.stopPropagation(); closePro(); });
  $('pro').addEventListener('click', (e) => e.stopPropagation());
  $('live').addEventListener('click', onLiveTap);
  $('preview').addEventListener('dblclick', toggleFit);
  document.addEventListener('visibilitychange', onVisibility);
  document.addEventListener('fullscreenchange', syncFullscreen);
  document.addEventListener('webkitfullscreenchange', syncFullscreen);
  window.addEventListener('pagehide', () => { if (st.active) st.session?.send({ type: 'bye' }); });
}

async function onSubmit(e) {
  e.preventDefault();
  showPairError(null);
  const code = normalizeCode($('code').value);
  const pin = normalizePin($('pin').value);
  if (!code) return showPairError('Kode harus 6 karakter (contoh: K7M-2QX).');
  if (!pin) return showPairError('PIN harus 6 angka.');
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) return showPairError('insecure');

  const btn = $('connectBtn');
  btn.disabled = true;
  btn.textContent = 'Membuka kamera…';
  const motion = startMotion(); // must start inside the tap (iOS permission prompt)
  try {
    await motion;
    try { st.stream = await getStream(); }
    catch { throw Object.assign(new Error('camera'), { reason: 'camera' }); }

    btn.textContent = 'Mengamankan koneksi…';
    st.session = await connectPhone({
      url: signalUrl(), code, pin,
      onMessage: onSecureMessage,
      onClose: (reason) => teardown(reason === 'closed' ? 'closed' : reason),
    });
    $('pin').value = '';
    st.active = true;
    enterLive();
    await startPeer(st.session.ice);
  } catch (err) {
    stopStream();
    st.session?.close();
    st.session = null;
    showPairError(err.reason || 'network');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Hubungkan';
  }
}

// ---------------- camera ----------------
function constraints() {
  const v = st.video;
  return {
    ...(st.deviceId ? { deviceId: { exact: st.deviceId } } : { facingMode: { ideal: st.facing } }),
    width: { ideal: v.w }, height: { ideal: v.h },
    frameRate: { ideal: v.fps, max: v.fps },
  };
}

async function getStream() {
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: constraints() });
  } catch (e) {
    if (!st.deviceId) throw e;
    st.deviceId = null; // lens disappeared: fall back to the default camera
    stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: constraints() });
  }
  await procam.reapply(stream.getVideoTracks()[0]);
  return stream;
}

// ---------------- Kamera Pro ----------------
async function lensesForFacing() {
  try {
    const all = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput' && d.label);
    const front = (d) => /front|depan|facetime/i.test(d.label);
    return all.filter((d) => (st.facing === 'user') === front(d))
      .map((d) => ({ deviceId: d.deviceId, label: d.label, short: procam.lensName(d.label) }));
  } catch { return []; }
}

async function openPro() {
  const sheet = $('pro');
  sheet.hidden = false;
  document.body.classList.add('pro-open');
  await renderPro();
}

function closePro() {
  $('pro').hidden = true;
  document.body.classList.remove('pro-open');
}

async function renderPro() {
  if ($('pro').hidden) return;
  const track = st.stream?.getVideoTracks()[0];
  const lenses = await lensesForFacing();
  procam.render($('proBody'), track, {
    lenses,
    currentLens: track?.getSettings().deviceId || '',
    toast,
    onLens: async (id) => {
      st.deviceId = id;
      try { await replaceCamera(); } catch (e) { console.warn('lens', e); toast('Lensa ini tidak bisa dibuka', 1500); }
      renderPro();
    },
  });
}

function stopStream() {
  st.stream?.getTracks().forEach((t) => t.stop());
  st.stream = null;
}

function attachPreview() {
  const v = $('preview');
  v.srcObject = st.stream;
  v.classList.toggle('mirror', st.facing === 'user');
  const track = st.stream?.getVideoTracks()[0];
  if (track) {
    track.contentHint = 'motion';
    track.onended = () => { if (st.active && document.visibilityState === 'visible') reacquire(); };
  }
}

async function replaceCamera() {
  // iOS cannot open two cameras at once: stop the old one first.
  stopStream();
  st.stream = await getStream();
  attachPreview();
  const sender = st.pc?.getSenders()[0];
  if (sender) {
    await sender.replaceTrack(st.stream.getVideoTracks()[0]);
    await applySenderParams();
  }
  sendStatus();
  renderPro();
}

/** Change resolution / frame rate in place when the browser allows it, else reopen the camera. */
async function applyCaptureSettings() {
  const track = st.stream?.getVideoTracks()[0];
  if (track && track.readyState === 'live') {
    try {
      const { width, height, frameRate } = constraints();
      await track.applyConstraints({ width, height, frameRate });
      const s = track.getSettings();
      const longSide = Math.max(s.width || 0, s.height || 0);
      if (Math.abs(longSide - Math.max(st.video.w, st.video.h)) <= 8) { sendStatus(); return; }
    } catch { /* fall through */ }
  }
  await replaceCamera();
}

async function switchCamera(facing) {
  if (facing !== 'user' && facing !== 'environment') return;
  st.facing = facing;
  st.deviceId = null;
  try { await replaceCamera(); } catch (e) { console.warn('switch camera', e); }
}

async function reacquire() {
  try { await replaceCamera(); } catch (e) { console.warn('reacquire', e); }
}

async function setTorch(on) {
  const track = st.stream?.getVideoTracks()[0];
  try { await track?.applyConstraints({ advanced: [{ torch: !!on }] }); } catch {}
}

// ---------------- WebRTC ----------------
function preferH264(transceiver) {
  // The PC decodes H.264 Constrained Baseline (hardware encoder on iOS, lowest latency).
  if (!transceiver.setCodecPreferences || !RTCRtpSender.getCapabilities) return;
  const caps = RTCRtpSender.getCapabilities('video')?.codecs || [];
  const score = (c) => {
    const mime = c.mimeType.toLowerCase();
    const fmtp = c.sdpFmtpLine || '';
    if (mime === 'video/h264') {
      if (!/profile-level-id=42/i.test(fmtp)) return -1; // baseline family only
      return 100 + (/packetization-mode=1/.test(fmtp) ? 10 : 0) + (/profile-level-id=42e0/i.test(fmtp) ? 5 : 0);
    }
    return mime === 'video/rtx' ? 1 : -1;
  };
  const codecs = caps.filter((c) => score(c) >= 0).sort((a, b) => score(b) - score(a));
  if (codecs.some((c) => c.mimeType.toLowerCase() === 'video/h264')) {
    try { transceiver.setCodecPreferences(codecs); } catch (e) { console.warn('codec prefs', e); }
  }
}

async function applySenderParams() {
  const sender = st.pc?.getSenders()[0];
  if (!sender) return;
  const p = sender.getParameters();
  if (!p.encodings || !p.encodings.length) p.encodings = [{}];
  p.encodings[0].maxBitrate = st.video.bitrate;
  p.encodings[0].maxFramerate = st.video.fps;
  // low latency: never downscale on purpose, send this stream ahead of other traffic
  p.encodings[0].scaleResolutionDownBy = 1;
  p.encodings[0].priority = 'high';
  p.encodings[0].networkPriority = 'high';
  // low quality: let the encoder trade resolution and frame rate; otherwise keep motion smooth
  p.degradationPreference = st.video.quality === 'low' ? 'balanced' : 'maintain-framerate';
  try { await sender.setParameters(p); }
  catch { delete p.degradationPreference; try { await sender.setParameters(p); } catch {} }
}

async function startPeer(iceServers) {
  const pc = new RTCPeerConnection({ iceServers, bundlePolicy: 'max-bundle', rtcpMuxPolicy: 'require' });
  st.pc = pc;
  const track = st.stream.getVideoTracks()[0];
  const tr = pc.addTransceiver(track, {
    direction: 'sendonly',
    streams: [st.stream],
    sendEncodings: [{ maxBitrate: st.video.bitrate, maxFramerate: st.video.fps }],
  });
  preferH264(tr);

  pc.onicecandidate = (e) => {
    if (e.candidate && e.candidate.candidate) {
      st.session?.send({ type: 'ice', candidate: e.candidate.candidate,
        sdpMid: e.candidate.sdpMid, sdpMLineIndex: e.candidate.sdpMLineIndex });
    }
  };
  pc.onconnectionstatechange = () => {
    const s = pc.connectionState;
    setState({ new: 'Menyiapkan…', connecting: 'Menyambungkan…', connected: 'Tersambung',
      disconnected: 'Terputus sementara…', failed: 'Gagal tersambung', closed: 'Ditutup' }[s] || s,
      s === 'connected' ? 'ok' : (s === 'failed' ? 'bad' : ''));
    if (s === 'connected') { startStats(); sendStatus(); }
    if (s === 'failed') restartIce();
  };

  await sendOffer();
  await applySenderParams();
}

async function sendOffer(iceRestart = false) {
  const offer = await st.pc.createOffer(iceRestart ? { iceRestart: true } : undefined);
  await st.pc.setLocalDescription(offer);
  await st.session.send({ type: 'offer', sdp: st.pc.localDescription.sdp });
}

async function restartIce() {
  if (st.restarting || !st.active) return;
  st.restarting = true;
  try { await sendOffer(true); } catch (e) { console.warn('ice restart', e); teardown('webrtc'); }
  finally { setTimeout(() => { st.restarting = false; }, 5000); }
}

/** Settings pushed by the PC control panel (resolution / fps / quality). */
async function applyControl(msg) {
  let capture = false;
  if (typeof msg.resolution === 'string') {
    const [w, h] = msg.resolution.split('x').map(Number);
    if (w > 0 && h > 0 && (w !== st.video.w || h !== st.video.h)) { st.video.w = w; st.video.h = h; capture = true; }
  }
  if (Number.isFinite(msg.fps) && msg.fps > 0 && msg.fps !== st.video.fps) { st.video.fps = msg.fps; capture = true; }
  if (Number.isFinite(msg.bitrate) && msg.bitrate > 0) st.video.bitrate = msg.bitrate;
  if (typeof msg.quality === 'string') st.video.quality = msg.quality;
  if ((msg.camera === 'user' || msg.camera === 'environment') && msg.camera !== st.facing) {
    st.facing = msg.camera;
    st.deviceId = null;
    await reacquire();
    capture = false;
  }
  if (capture) { try { await applyCaptureSettings(); } catch (e) { console.warn('capture settings', e); } }
  await applySenderParams();
  if (typeof msg.torch === 'boolean') await setTorch(msg.torch);
  sendStatus();
}

async function onSecureMessage(msg) {
  const pc = st.pc;
  switch (msg.type) {
    case 'answer':
      if (pc && pc.signalingState === 'have-local-offer') {
        await pc.setRemoteDescription({ type: 'answer', sdp: msg.sdp });
        for (const c of st.pendingIce.splice(0)) await pc.addIceCandidate(c).catch(() => {});
      }
      break;
    case 'ice': {
      if (!msg.candidate) break;
      const c = { candidate: msg.candidate, sdpMid: msg.sdpMid || null, sdpMLineIndex: msg.sdpMLineIndex ?? 0 };
      if (pc?.remoteDescription) await pc.addIceCandidate(c).catch(() => {});
      else st.pendingIce.push(c);
      break;
    }
    case 'control':
      await applyControl(msg);
      break;
    case 'bye':
      teardown('host_left');
      break;
  }
}

function sendStatus(extra = {}) {
  if (!st.active) return;
  const s = st.stream?.getVideoTracks()[0]?.getSettings() || {};
  st.session?.send({ type: 'status', camera: st.facing, width: s.width, height: s.height,
    fps: s.frameRate, device: /iPad/.test(navigator.userAgent) ? 'iPad' : 'iPhone',
    orientation: orient.value, ...extra });
}

// ---------------- full screen ----------------
const isStandalone = () => window.matchMedia('(display-mode: fullscreen)').matches
  || window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const nativeFullscreen = () => document.fullscreenElement || document.webkitFullscreenElement;

async function toggleFullscreen() {
  const body = document.body;
  if (body.classList.contains('immersive')) {
    body.classList.remove('immersive', 'show-ui');
    if (nativeFullscreen()) (document.exitFullscreen || document.webkitExitFullscreen)?.call(document);
    return;
  }
  body.classList.add('immersive');
  const el = document.documentElement;
  try {
    // iPad (and desktop) support element full screen; iPhone Safari does not.
    if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' });
    else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
  } catch { /* stay in immersive mode */ }
  if (!nativeFullscreen() && !isStandalone()) {
    toast('Mode layar penuh aktif. Untuk menyembunyikan bilah Safari juga: Bagikan › Tambah ke Layar Utama, lalu buka dari ikon LensBridge.', 4500);
  } else {
    toast('Ketuk layar untuk menampilkan tombol', 1800);
  }
}

function syncFullscreen() {
  if (!nativeFullscreen() && !isStandalone()) document.body.classList.remove('immersive', 'show-ui');
}

function onLiveTap() {
  const body = document.body;
  if (!body.classList.contains('immersive')) return;
  body.classList.add('show-ui');
  clearTimeout(st.uiTimer);
  st.uiTimer = setTimeout(() => body.classList.remove('show-ui'), 3000);
}

function toggleFit() {
  const v = $('preview');
  v.classList.toggle('cover');
  toast(v.classList.contains('cover') ? 'Tampilan: penuh (terpotong)' : 'Tampilan: pas (utuh)', 1200);
}

let toastTimer;
function toast(text, ms) {
  const t = $('toast');
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

// ---------------- stats / UI ----------------
function setState(text, cls = '') {
  const el = $('state');
  el.textContent = text;
  el.className = `pill ${cls}`;
}

function enterLive() {
  $('pair').hidden = true;
  $('live').hidden = false;
  $('secure').hidden = false;
  attachPreview();
  requestWakeLock();
  if (isStandalone()) document.body.classList.add('immersive');
}

function startStats() {
  if (st.statsTimer) return;
  st.statsTimer = setInterval(async () => {
    if (!st.pc) return;
    const report = await st.pc.getStats();
    let out, pair, local;
    report.forEach((r) => {
      if (r.type === 'outbound-rtp' && r.kind === 'video') out = r;
      if (r.type === 'candidate-pair' && (r.nominated || r.selected) && r.state === 'succeeded') pair = r;
    });
    if (pair) local = report.get(pair.localCandidateId);
    if (!out) return;
    const now = out.timestamp;
    let mbps = 0;
    if (st.last) mbps = ((out.bytesSent - st.last.bytes) * 8) / ((now - st.last.ts) * 1000);
    st.last = { bytes: out.bytesSent, ts: now };
    const route = local?.candidateType === 'relay' ? 'TURN relay' : local?.candidateType === 'host' ? 'P2P lokal' : 'P2P';
    const rttMs = pair?.currentRoundTripTime != null ? pair.currentRoundTripTime * 1000 : null;
    const rtt = rttMs != null ? `${Math.round(rttMs)} ms` : '–';
    st.statsTicks += 1;
    if (st.statsTicks % 3 === 0) {
      sendStatus({ route: local?.candidateType, rtt_ms: rttMs ?? undefined,
        width: out.frameWidth, height: out.frameHeight, fps: out.framesPerSecond });
    }
    $('stats').textContent =
      `${out.frameWidth || '?'}×${out.frameHeight || '?'} @ ${Math.round(out.framesPerSecond || 0)} fps\n` +
      `${mbps.toFixed(1)} Mbps · RTT ${rtt}\n${route}`;
  }, 1000);
}

async function requestWakeLock() {
  try { st.wakeLock = await navigator.wakeLock?.request('screen'); } catch {}
}

function onVisibility() {
  if (document.visibilityState !== 'visible' || !st.active) return;
  requestWakeLock();
  const track = st.stream?.getVideoTracks()[0];
  if (!track || track.readyState === 'ended' || track.muted) reacquire();
}

function teardown(reason, userInitiated = false) {
  if (!st.active && !st.pc) return;
  if (userInitiated) st.session?.send({ type: 'bye' });
  st.active = false;
  clearInterval(st.statsTimer);
  st.statsTimer = null;
  st.last = null;
  st.pendingIce = [];
  try { st.pc?.close(); } catch {}
  st.pc = null;
  const s = st.session;
  st.session = null;
  setTimeout(() => s?.close(), userInitiated ? 300 : 0);
  stopStream();
  try { st.wakeLock?.release(); } catch {}
  st.wakeLock = null;
  if (nativeFullscreen()) (document.exitFullscreen || document.webkitExitFullscreen)?.call(document);
  document.body.classList.remove('immersive', 'show-ui');
  closePro();
  window.removeEventListener('devicemotion', onMotion);
  $('preview').srcObject = null;
  $('stats').textContent = '';
  $('live').hidden = true;
  $('pair').hidden = false;
  showPairError(userInitiated ? null : reason);
}

init();
