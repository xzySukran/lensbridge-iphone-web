// "Kamera Pro": manual camera controls built from what Safari reports for this iPhone
// (MediaStreamTrack.getCapabilities). Only supported controls are interactive; the rest
// are listed as unavailable so the user knows why. Values survive camera switches.

const LABELS = {
  zoom: 'Zoom',
  exposureCompensation: 'EV (kompensasi eksposur)',
  iso: 'ISO',
  exposureTime: 'Shutter',
  colorTemperature: 'Suhu warna (K)',
  focusDistance: 'Jarak fokus',
};

const fmt = {
  zoom: (v) => `${(+v).toFixed(1)}×`,
  exposureCompensation: (v) => `${v > 0 ? '+' : ''}${(+v).toFixed(1)}`,
  iso: (v) => `${Math.round(v)}`,
  exposureTime: (v) => (v >= 10000 ? `${(v / 10000).toFixed(2)} s` : `1/${Math.round(10000 / v)}`),
  colorTemperature: (v) => `${Math.round(v)} K`,
  focusDistance: (v) => (+v).toFixed(2),
};

/** Wanted values, re-applied whenever a new camera track starts. */
export const wanted = {};

function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null) e.setAttribute(k, v);
  }
  for (const c of children) if (c != null) e.append(c);
  return e;
}

async function apply(track, c) {
  Object.assign(wanted, c);
  try {
    await track.applyConstraints({ advanced: [c] });
    return true;
  } catch (e) {
    console.warn('applyConstraints', c, e);
    return false;
  }
}

/** Re-apply the user's manual values to a freshly opened camera. */
export async function reapply(track) {
  if (!track || !Object.keys(wanted).length) return;
  const caps = track.getCapabilities?.() || {};
  const c = {};
  for (const [k, v] of Object.entries(wanted)) if (k in caps) c[k] = v;
  if (Object.keys(c).length) { try { await track.applyConstraints({ advanced: [c] }); } catch {} }
}

/**
 * Fill `root` with controls for `track`.
 * `lenses`: [{deviceId, label}] cameras on the same side; `onLens(deviceId)` switches.
 */
export function render(root, track, opts = {}) {
  const { lenses = [], currentLens = '', onLens, toast } = opts;
  root.replaceChildren();
  if (!track) return;
  const caps = track.getCapabilities?.() || {};
  const set = track.getSettings?.() || {};
  const unsupported = [];

  const section = (title) => root.appendChild(el('h3', {}, title));

  // ---- lens ----
  if (lenses.length > 1) {
    section('Lensa');
    const row = el('div', { class: 'chips' });
    for (const l of lenses) {
      row.append(el('button', {
        class: `chip${l.deviceId === currentLens ? ' on' : ''}`, type: 'button',
        onclick: () => onLens?.(l.deviceId),
      }, l.short));
    }
    root.append(row);
  }

  // ---- sliders ----
  const slider = (key, onInput) => {
    const r = caps[key];
    if (!r || typeof r.min !== 'number' || r.max <= r.min) { unsupported.push(LABELS[key]); return null; }
    const val = set[key] ?? wanted[key] ?? r.min;
    const out = el('output', {}, fmt[key](val));
    const input = el('input', {
      type: 'range', min: r.min, max: r.max, step: r.step || (r.max - r.min) / 100, value: val,
      'aria-label': LABELS[key],
    });
    let pending = null;
    input.addEventListener('input', () => {
      out.textContent = fmt[key](input.value);
      clearTimeout(pending);
      pending = setTimeout(() => onInput(+input.value), 30);
    });
    root.append(el('label', { class: 'ctl' }, el('span', {}, LABELS[key]), out), input);
    return input;
  };

  section('Zoom');
  slider('zoom', (v) => apply(track, { zoom: v }));

  // ---- exposure ----
  section('Eksposur');
  const modes = caps.exposureMode || [];
  if (modes.includes('manual') && (caps.iso || caps.exposureTime)) {
    const row = el('div', { class: 'chips' });
    const auto = el('button', { class: `chip${set.exposureMode !== 'manual' ? ' on' : ''}`, type: 'button' }, 'Otomatis');
    const man = el('button', { class: `chip${set.exposureMode === 'manual' ? ' on' : ''}`, type: 'button' }, 'Manual (ISO/shutter)');
    auto.onclick = async () => { await apply(track, { exposureMode: 'continuous' }); delete wanted.iso; delete wanted.exposureTime; render(root, track, opts); };
    man.onclick = async () => { await apply(track, { exposureMode: 'manual' }); render(root, track, opts); };
    row.append(auto, man);
    root.append(row);
  }
  slider('exposureCompensation', (v) => apply(track, { exposureCompensation: v }));
  if (set.exposureMode === 'manual' || !modes.includes('manual')) {
    slider('iso', (v) => apply(track, { exposureMode: 'manual', iso: v }));
    slider('exposureTime', (v) => apply(track, { exposureMode: 'manual', exposureTime: v }));
  } else {
    root.append(el('p', { class: 'note' }, 'Pilih "Manual" untuk mengatur ISO dan shutter.'));
  }

  // ---- white balance ----
  section('White balance');
  const wb = caps.whiteBalanceMode || [];
  if (wb.length) {
    const row = el('div', { class: 'chips' });
    for (const [m, label] of [['continuous', 'Otomatis'], ['manual', 'Manual'], ['single-shot', 'Kunci sekarang']]) {
      if (!wb.includes(m)) continue;
      row.append(el('button', { class: `chip${set.whiteBalanceMode === m ? ' on' : ''}`, type: 'button',
        onclick: async () => { await apply(track, { whiteBalanceMode: m }); render(root, track, opts); } }, label));
    }
    root.append(row);
  } else unsupported.push('Mode white balance');
  slider('colorTemperature', (v) => apply(track, { whiteBalanceMode: 'manual', colorTemperature: v }));

  // ---- focus ----
  section('Fokus');
  const fm = caps.focusMode || [];
  if (fm.length) {
    const row = el('div', { class: 'chips' });
    for (const [m, label] of [['continuous', 'Otomatis'], ['single-shot', 'Fokus sekali'], ['manual', 'Manual']]) {
      if (!fm.includes(m)) continue;
      row.append(el('button', { class: `chip${set.focusMode === m ? ' on' : ''}`, type: 'button',
        onclick: async () => { await apply(track, { focusMode: m }); render(root, track, opts); } }, label));
    }
    root.append(row);
  } else unsupported.push('Mode fokus');
  slider('focusDistance', (v) => apply(track, { focusMode: 'manual', focusDistance: v }));

  // ---- torch + background blur ----
  section('Lainnya');
  const row = el('div', { class: 'chips' });
  if (caps.torch) {
    row.append(el('button', { class: `chip${set.torch ? ' on' : ''}`, type: 'button',
      onclick: async (e) => { const on = !e.currentTarget.classList.contains('on'); if (await apply(track, { torch: on })) e.currentTarget.classList.toggle('on', on); } }, 'Senter'));
  } else unsupported.push('Senter');
  const bb = caps.backgroundBlur;
  if (Array.isArray(bb) && bb.includes(true) && bb.includes(false)) {
    row.append(el('button', { class: `chip${set.backgroundBlur ? ' on' : ''}`, type: 'button',
      onclick: async (e) => { const on = !e.currentTarget.classList.contains('on'); if (await apply(track, { backgroundBlur: on })) e.currentTarget.classList.toggle('on', on); } }, 'Blur latar'));
  }
  if (row.childElementCount) root.append(row);
  const blurOn = set.backgroundBlur === true;
  root.append(el('p', { class: 'note' },
    blurOn ? 'Blur latar (efek Potret iPhone) aktif.'
      : 'Blur latar bawaan iPhone: buka Pusat Kontrol › Efek Video › Potret saat halaman ini memakai kamera (iPhone XS / iOS 15 ke atas). Blur dibuat langsung oleh iPhone, tanpa menambah delay.'));

  if (unsupported.length) {
    root.append(el('p', { class: 'note dim' },
      `Tidak disediakan Safari untuk kamera ini: ${[...new Set(unsupported)].join(', ')}. ` +
      'Kecerahan, kontras, warna & haluskan kulit tetap bisa diatur di Control Panel PC (Percantik).'));
  }
  root.append(el('button', { class: 'reset', type: 'button', onclick: async () => {
    for (const k of Object.keys(wanted)) delete wanted[k];
    const c = {};
    if (modes.includes('continuous')) c.exposureMode = 'continuous';
    if (wb.includes('continuous')) c.whiteBalanceMode = 'continuous';
    if (fm.includes('continuous')) c.focusMode = 'continuous';
    if (caps.exposureCompensation) c.exposureCompensation = 0;
    if (caps.zoom) c.zoom = caps.zoom.min;
    try { await track.applyConstraints({ advanced: [c] }); } catch {}
    for (const k of Object.keys(wanted)) delete wanted[k];
    toast?.('Kamera kembali otomatis', 1200);
    render(root, track, opts);
  } }, 'Kembalikan semua ke otomatis'));
}

/** Short Indonesian name for an iOS camera label. */
export function lensName(label) {
  const l = (label || '').toLowerCase();
  if (l.includes('ultra')) return '0.5× Ultra Wide';
  if (l.includes('telephoto')) return 'Tele';
  if (l.includes('triple')) return 'Triple (otomatis)';
  if (l.includes('dual wide')) return 'Dual Wide (otomatis)';
  if (l.includes('dual')) return 'Dual (otomatis)';
  if (l.includes('front') || l.includes('depan')) return 'Depan';
  return '1× Utama';
}
