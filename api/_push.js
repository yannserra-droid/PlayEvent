// Notifications push (Web Push, RFC 8291 + VAPID) avec WebCrypto : sans dépendance.
const { env, db } = require('./_lib');
const C = globalThis.crypto.subtle, te = new TextEncoder();
const b64u = b => Buffer.from(b).toString('base64url'), ub64 = s => new Uint8Array(Buffer.from(s, 'base64url'));
const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
async function hkdf(salt, ikm, info, len) { const k = await C.importKey('raw', ikm, 'HKDF', false, ['deriveBits']); return new Uint8Array(await C.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, len * 8)); }
async function encrypt(sub, payload) {
  const ua = ub64(sub.p256dh), auth = ub64(sub.auth);
  const kp = await C.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPub = new Uint8Array(await C.exportKey('raw', kp.publicKey));
  const uaKey = await C.importKey('raw', ua, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const secret = new Uint8Array(await C.deriveBits({ name: 'ECDH', public: uaKey }, kp.privateKey, 256));
  const ikm = await hkdf(auth, secret, cat(te.encode('WebPush: info\0'), ua, asPub), 32);
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, te.encode('Content-Encoding: aes128gcm\0'), 16), nonce = await hkdf(salt, ikm, te.encode('Content-Encoding: nonce\0'), 12);
  const key = await C.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await C.encrypt({ name: 'AES-GCM', iv: nonce }, key, cat(te.encode(payload), new Uint8Array([2]))));
  const rs = new Uint8Array([0, 0, 16, 0]);
  return cat(salt, rs, new Uint8Array([asPub.length]), asPub, ct);
}
async function vapid(endpoint) {
  const pub = ub64(env('VAPID_PUBLIC')), d = env('VAPID_PRIVATE');
  const jwk = { kty: 'EC', crv: 'P-256', x: b64u(pub.slice(1, 33)), y: b64u(pub.slice(33, 65)), d, ext: true };
  const key = await C.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const h = b64u(te.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))), p = b64u(te.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: env('VAPID_SUBJECT') || 'mailto:contact@playevent.app' })));
  const sig = new Uint8Array(await C.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, te.encode(h + '.' + p)));
  return `vapid t=${h}.${p}.${b64u(sig)}, k=${env('VAPID_PUBLIC')}`;
}
async function sendTo(sub, data) {
  const body = await encrypt(sub, JSON.stringify(data));
  const r = await fetch(sub.endpoint, { method: 'POST', headers: { Authorization: await vapid(sub.endpoint), TTL: '86400', Urgency: data.urgent ? 'high' : 'normal', 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream' }, body });
  return r.status;
}
// Envoie à tous les appareils d'un régisseur ; supprime les abonnements expirés. Ne lève jamais d'erreur.
async function notify(accountId, data) {
  try {
    if (!env('VAPID_PUBLIC') || !env('VAPID_PRIVATE')) return 0;
    const subs = await db('GET', '/push_subs?select=*&account_id=eq.' + accountId);
    let n = 0;
    for (const s of subs) { const st = await sendTo(s, data).catch(() => 0); if (st === 404 || st === 410) await db('DELETE', '/push_subs?id=eq.' + s.id).catch(() => {}); else if (st >= 200 && st < 300) n++; }
    return n;
  } catch (e) { return 0; }
}
module.exports = { notify, encrypt, sendTo };
