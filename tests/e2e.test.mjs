// End-to-end test of the *browser* code (web/js/session.js + pake.js) against
// the real Rust host app through the real signaling server.
//   node tests/e2e.test.mjs ws://127.0.0.1:8080/ws CODE PIN offer.sdp
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { connectPhone } from '../public/js/session.js';

const [url, code, pin, offerFile] = process.argv.slice(2);
const wrong = pin === '000000' ? '111111' : '000000';

// 1. wrong PIN is rejected by the PC, phone learns only "auth_failed"
await assert.rejects(connectPhone({ url, code, pin: wrong }), (e) => e.reason === 'auth_failed');
console.log('wrong PIN rejected: OK');

// 2. correct PIN -> encrypted channel -> offer/answer through it
const inbox = [];
let closedReason = null;
const s = await connectPhone({ url, code, pin, onMessage: (m) => inbox.push(m), onClose: (r) => { closedReason = r; } });
console.log('secure channel: OK');
s.send({ type: 'status', camera: 'user', device: 'node-e2e', width: 1280, height: 720, fps: 30, route: 'host', rtt_ms: 3 });
s.send({ type: 'offer', sdp: readFileSync(offerFile, 'utf8') });
const t0 = Date.now();
while (!(inbox.some((m) => m.type === 'answer') && inbox.some((m) => m.type === 'ice')) && Date.now() - t0 < 10000) {
  await new Promise((r) => setTimeout(r, 50));
}
const answer = inbox.find((m) => m.type === 'answer');
assert.ok(answer, 'received encrypted answer');
assert.match(answer.sdp, /a=fingerprint:sha-256 /, 'answer carries DTLS fingerprint');
assert.match(answer.sdp, /H264/i, 'answer negotiated H.264');
const ice = inbox.find((m) => m.type === 'ice');
assert.ok(ice?.candidate?.startsWith('candidate:'), 'received encrypted ICE candidate');
assert.ok(ice.sdpMid && ice.sdpMid.length > 0, 'candidate has a usable sdpMid');
console.log(`answer + ${inbox.filter((m) => m.type === 'ice').length} ICE candidates via encrypted channel: OK`);

// 3. host-initiated control message arrives decrypted (sent by the test harness via UI command is not possible headless; skip)
s.send({ type: 'bye' });
await new Promise((r) => setTimeout(r, 300));
s.close();
assert.equal(closedReason, 'closed');
console.log('e2e (browser JS <-> Rust host): OK');
