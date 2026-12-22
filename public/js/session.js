// Phone-side pairing session: WebSocket -> join room -> PAKE -> encrypted channel.
// DOM-free so it can also run under Node.js (tests/interop/e2e.test.mjs).
import { phoneRespond, SecureChannel } from './pake.js';

export class PairError extends Error {
  constructor(reason) { super(reason); this.reason = reason; }
}

/**
 * Resolves with { ice, send(obj), close() } once the end-to-end channel is up.
 * Rejects with PairError(reason): auth_failed | not_found | busy | locked |
 * rate_limited | timeout | network | host_left | rotated | version | protocol.
 */
export function connectPhone({ url, code, pin, onMessage, onClose, WebSocketImpl = globalThis.WebSocket, timeoutMs = 20000 }) {
  return new Promise((resolve, reject) => {
    // the code is also in the URL so the edge (Cloudflare Worker) can route to the right room
    const wsUrl = `${url}${url.includes('?') ? '&' : '?'}code=${encodeURIComponent(code)}&v=1`;
    const ws = new WebSocketImpl(wsUrl);
    let stage = 'join';           // join -> pake1 -> pake3 -> done
    let settled = false;
    let closedNotified = false;
    let ice = [];
    let pending = null;
    let ch = null;
    let chain = Promise.resolve(); // serialises async crypto so counters stay ordered

    const end = (reason) => {
      clearTimeout(timer);
      clearInterval(keepalive);
      if (!settled) {
        settled = true;
        reject(new PairError(reason));
        try { ws.close(); } catch {}
      } else if (!closedNotified) {
        closedNotified = true;
        try { ws.close(); } catch {}
        onClose?.(reason);
      }
    };
    const timer = setTimeout(() => end('timeout'), timeoutMs);
    const sendRaw = (obj) => { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); };
    // keep-alive; must match PING_JSON byte for byte (Cloudflare auto-response)
    const keepalive = setInterval(() => { if (ws.readyState === 1) ws.send('{"t":"ping"}'); }, 25000);

    ws.onopen = () => sendRaw({ t: 'join', v: 1, code });
    ws.onerror = () => end('network');
    ws.onclose = () => end(stage === 'done' ? 'closed' : stage === 'pake3' ? 'auth_failed' : 'network');

    ws.onmessage = (ev) => {
      let m;
      try { m = JSON.parse(ev.data); } catch { return; }
      switch (m.t) {
        case 'joined': ice = Array.isArray(m.ice) ? m.ice : []; stage = 'pake1'; break;
        case 'error': end(m.reason || 'protocol'); break;
        case 'peer_left': end(m.reason || 'host_left'); break;
        case 'relay':
          chain = chain.then(() => onRelay(m.d)).catch((e) => end(e instanceof PairError ? e.reason : 'protocol'));
          break;
      }
    };

    async function onRelay(d) {
      if (!d || typeof d !== 'object') return;
      if (d.k === 'pake1' && stage === 'pake1') {
        pending = await phoneRespond(code, pin, d);
        sendRaw({ t: 'relay', d: { k: 'pake2', ...pending.pake2 } });
        stage = 'pake3';
      } else if (d.k === 'pake3' && stage === 'pake3') {
        let keys;
        try { keys = await pending.finish(d); } catch { throw new PairError('auth_failed'); }
        ch = await SecureChannel.create(keys);
        pending = null;
        stage = 'done';
        clearTimeout(timer);
        settled = true;
        resolve({
          ice,
          send(obj) {
            chain = chain.then(async () => {
              const c = await ch.seal(obj);
              sendRaw({ t: 'relay', d: { k: 'sec', c } });
            }).catch(() => end('protocol'));
            return chain;
          },
          close() { end('closed'); },
        });
      } else if (d.k === 'sec' && stage === 'done') {
        const msg = await ch.open(d.c); // throws on tamper/replay -> session ends
        try { await onMessage?.(msg); } catch (e) { console.error(e); }
      }
    }
  });
}
