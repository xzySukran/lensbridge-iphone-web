// LensBridge – phone side of the CPace PAKE + encrypted signaling channel.
// Must stay byte-compatible with crates/lb-protocol (see docs/PROTOCOL.md).
// Works in Safari (iOS 15+) and Node.js >= 20 (used by the interop tests).
import { ristretto255, ristretto255_hasher } from './vendor/ristretto255.js';

const subtle = globalThis.crypto.subtle;
const te = new TextEncoder();
const Point = ristretto255.Point;
// order of the ristretto255 group
const L = (1n << 252n) + 27742317777372353535851937790883648493n;

export const DSI_G = te.encode('LensBridge/CPace/v1/G');
export const DSI_ISK = te.encode('LensBridge/CPace/v1/ISK');
const AAD_PREFIX = te.encode('LensBridge/v1');

// ---------- helpers ----------
export function b64e(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function b64d(str) {
  if (typeof str !== 'string' || !/^[A-Za-z0-9_-]*$/.test(str)) throw new Error('bad base64');
  const s = str.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(s + '='.repeat((4 - (s.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function concat(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
function lp(x) {
  const out = new Uint8Array(2 + x.length);
  out[0] = (x.length >> 8) & 0xff; out[1] = x.length & 0xff;
  out.set(x, 2);
  return out;
}
async function sha512(data) { return new Uint8Array(await subtle.digest('SHA-512', data)); }
async function hmacKey(raw, usages) {
  return subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, usages);
}
async function hmac(raw, data) {
  return new Uint8Array(await subtle.sign('HMAC', await hmacKey(raw, ['sign']), data));
}
function bytesToNumberLE(b) {
  let n = 0n;
  for (let i = b.length - 1; i >= 0; i--) n = (n << 8n) | BigInt(b[i]);
  return n;
}
function randomScalar(wide) {
  const bytes = wide ?? globalThis.crypto.getRandomValues(new Uint8Array(64));
  const s = bytesToNumberLE(bytes) % L;
  if (s === 0n) throw new Error('zero scalar');
  return s;
}
function decodePoint(b64) {
  const bytes = b64d(b64);
  if (bytes.length !== 32) throw new Error('bad point length');
  const p = Point.fromBytes(bytes); // throws on non-canonical encodings
  if (p.is0()) throw new Error('identity point');
  return { p, bytes };
}

export async function generator(code, pin, sid) {
  const h = await sha512(concat(lp(DSI_G), lp(te.encode(code)), lp(te.encode(pin)), lp(sid)));
  return ristretto255_hasher.deriveToCurve(h);
}

export function normalizeCode(s) {
  const c = String(s).replace(/[\s-]/g, '').toUpperCase();
  return /^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/.test(c) ? c : null;
}
export function normalizePin(s) {
  const p = String(s).replace(/\s/g, '');
  return /^[0-9]{6}$/.test(p) ? p : null;
}

/**
 * Phone side. Given the host's pake1 message, returns
 * { pake2, finish(pake3) -> Promise<SessionKeys> }.
 * `testSecret` (64 bytes) is only used by the interop tests.
 */
export async function phoneRespond(code, pin, pake1, testSecret) {
  const sid = b64d(pake1.sid);
  if (sid.length !== 16) throw new Error('bad sid');
  const { p: A, bytes: aBytes } = decodePoint(pake1.A);
  const G = await generator(code, pin, sid);
  const b = randomScalar(testSecret);
  const bBytes = G.multiply(b).toBytes();
  const K = A.multiply(b);
  if (K.is0()) throw new Error('identity key');
  const isk = await sha512(concat(lp(DSI_ISK), lp(sid), lp(K.toBytes()), lp(aBytes), lp(bBytes)));
  const kConfirmHost = await hmac(isk, te.encode('confirm host'));
  const kConfirmPhone = await hmac(isk, te.encode('confirm phone'));
  const kH2P = await hmac(isk, te.encode('enc host->phone'));
  const kP2H = await hmac(isk, te.encode('enc phone->host'));
  isk.fill(0);
  const tagP = await hmac(kConfirmPhone, concat(te.encode('phone'), aBytes, bBytes));
  return {
    pake2: { B: b64e(bBytes), tag: b64e(tagP) },
    async finish(pake3) {
      const tag = b64d(pake3.tag);
      const ok = await subtle.verify('HMAC', await hmacKey(kConfirmHost, ['verify']), tag,
        concat(te.encode('host'), aBytes, bBytes));
      kConfirmHost.fill(0);
      if (!ok) throw new Error('host confirmation failed');
      return { sid, sendKey: kP2H, recvKey: kH2P, isHost: false };
    },
  };
}

// ---------- AES-256-GCM channel ----------
const ROLE_HOST = 1, ROLE_PHONE = 2;
function nonce(role, ctr) {
  const n = new Uint8Array(12);
  const dv = new DataView(n.buffer);
  dv.setUint32(0, role);
  dv.setBigUint64(4, ctr);
  return n;
}

export class SecureChannel {
  static async create(keys) {
    const ch = new SecureChannel();
    const imp = (raw, use) => subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, [use]);
    ch.send = await imp(keys.sendKey, 'encrypt');
    ch.recv = await imp(keys.recvKey, 'decrypt');
    keys.sendKey.fill(0); keys.recvKey.fill(0);
    ch.aad = concat(AAD_PREFIX, keys.sid);
    ch.myRole = keys.isHost ? ROLE_HOST : ROLE_PHONE;
    ch.peerRole = keys.isHost ? ROLE_PHONE : ROLE_HOST;
    ch.sendCtr = 0n;
    ch.recvLast = 0n;
    return ch;
  }
  async seal(obj) {
    this.sendCtr += 1n;
    const ctr = this.sendCtr;
    const pt = te.encode(JSON.stringify(obj));
    const ct = new Uint8Array(await subtle.encrypt(
      { name: 'AES-GCM', iv: nonce(this.myRole, ctr), additionalData: this.aad }, this.send, pt));
    const head = new Uint8Array(8);
    new DataView(head.buffer).setBigUint64(0, ctr);
    return b64e(concat(head, ct));
  }
  async open(sealed) {
    const raw = b64d(sealed);
    if (raw.length < 24) throw new Error('short message');
    const ctr = new DataView(raw.buffer, raw.byteOffset, 8).getBigUint64(0);
    if (ctr <= this.recvLast) throw new Error('replay');
    const pt = await subtle.decrypt(
      { name: 'AES-GCM', iv: nonce(this.peerRole, ctr), additionalData: this.aad }, this.recv, raw.subarray(8));
    this.recvLast = ctr;
    return JSON.parse(new TextDecoder().decode(pt));
  }
}
