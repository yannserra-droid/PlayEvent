// Outils partagés : base Supabase (REST), chiffrement, MIME, Gmail.
const crypto = globalThis.__nodeCrypto || require('crypto');
const env = k => process.env[k] || '';
const SB = () => env('SUPABASE_URL').replace(/\/$/, '') + '/rest/v1';
const sbHead = () => ({ apikey: env('SUPABASE_SERVICE_KEY'), Authorization: 'Bearer ' + env('SUPABASE_SERVICE_KEY'), 'Content-Type': 'application/json' });

async function db(method, path, body, extra = {}) {
  const r = await fetch(SB() + path, { method, headers: { ...sbHead(), ...extra }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  if (!r.ok) throw new Error('Base : ' + r.status + ' ' + t.slice(0, 200));
  return t ? JSON.parse(t) : null;
}
const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');

// Chiffrement AES-256-GCM des jetons Google (clé : TOKEN_KEY, 32 octets en base64)
function key() { const k = Buffer.from(env('TOKEN_KEY'), 'base64'); if (k.length !== 32) throw new Error('TOKEN_KEY doit faire 32 octets en base64'); return k; }
function enc(txt) { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key(), iv); const d = Buffer.concat([c.update(txt, 'utf8'), c.final()]); return [iv, c.getAuthTag(), d].map(b => b.toString('base64')).join('.'); }
function dec(s) { const [iv, tag, d] = s.split('.').map(x => Buffer.from(x, 'base64')); const c = crypto.createDecipheriv('aes-256-gcm', key(), iv); c.setAuthTag(tag); return Buffer.concat([c.update(d), c.final()]).toString('utf8'); }

// Jeton d'état OAuth signé (évite qu'un tiers rattache son Gmail au compte d'un autre)
const sign = v => v + '.' + crypto.createHmac('sha256', env('TOKEN_KEY')).update(v).digest('base64url');
const unsign = s => { const i = s.lastIndexOf('.'), v = s.slice(0, i); return sign(v) === s ? v : null; };

// Session Supabase Auth : exige la double authentification (niveau aal2).
async function userFromReq(req) {
  const h = req.headers.authorization || '', t = h.startsWith('Bearer ') ? h.slice(7) : '';
  if (!t || t.split('.').length !== 3) return null;
  const r = await fetch(env('SUPABASE_URL').replace(/\/$/, '') + '/auth/v1/user', { headers: { apikey: env('SUPABASE_SERVICE_KEY'), Authorization: 'Bearer ' + t } });
  if (!r.ok) return null;
  const u = await r.json();
  let claims = {}; try { claims = JSON.parse(Buffer.from(t.split('.')[1], 'base64url').toString('utf8')); } catch { }
  if (claims.aal !== 'aal2') { const e = new Error('Double authentification requise'); e.code = 'mfa_required'; throw e; }
  return { id: u.id, email: u.email };
}
async function accountFromReq(req) {
  const u = await userFromReq(req); if (!u) return null;
  const r = await db('GET', '/accounts?select=*&user_id=eq.' + u.id);
  return r[0] ? { ...r[0], _user: u } : null;
}
function send(res, code, obj) { res.statusCode = code; res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(obj)); }
async function readBody(req) { if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body; if (typeof req.body === 'string') { const s = req.body; if (/urlencoded/.test(req.headers['content-type'] || '')) return Object.fromEntries(new URLSearchParams(s)); try { return JSON.parse(s || '{}'); } catch { return {}; } } const chunks = []; for await (const c of req) chunks.push(c); const s = Buffer.concat(chunks).toString('utf8'); if (/urlencoded/.test(req.headers['content-type'] || '')) return Object.fromEntries(new URLSearchParams(s)); try { return JSON.parse(s || '{}'); } catch { return {}; } }

/* ---------- MIME minimal ---------- */
function decWords(s) { return String(s || '').replace(/=\?([^?]+)\?([BQbq])\?([^?]*)\?=/g, (_, cs, e, t) => { try { const b = e.toUpperCase() === 'B' ? Buffer.from(t, 'base64') : Buffer.from(t.replace(/_/g, ' ').replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))), 'binary'); return new TextDecoder(/8859|latin/i.test(cs) ? 'latin1' : 'utf-8').decode(b); } catch { return t; } }).replace(/\?=\s+=\?/g, ''); }
function splitHead(raw) { const i = raw.search(/\r?\n\r?\n/); const head = i < 0 ? raw : raw.slice(0, i), body = i < 0 ? '' : raw.slice(i).replace(/^\r?\n\r?\n/, ''); const H = {}; head.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/).forEach(l => { const k = l.indexOf(':'); if (k > 0) { const n = l.slice(0, k).toLowerCase().trim(); if (!(n in H)) H[n] = l.slice(k + 1).trim(); } }); return { H, body }; }
function decodeBody(body, H) { const te = (H['content-transfer-encoding'] || '').toLowerCase(), cs = (/charset="?([^";]+)/i.exec(H['content-type'] || '') || [])[1] || 'utf-8'; let b; if (te === 'base64') b = Buffer.from(body.replace(/\s/g, ''), 'base64'); else if (te === 'quoted-printable') b = Buffer.from(body.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))), 'binary'); else b = Buffer.from(body, 'binary'); try { return new TextDecoder(/8859|latin|1252/i.test(cs) ? 'latin1' : 'utf-8').decode(b); } catch { return b.toString('utf8'); } }
function walk(raw, out) { const { H, body } = splitHead(raw), ct = H['content-type'] || 'text/plain', bd = (/boundary="?([^";]+)"?/i.exec(ct) || [])[1]; const fn = decWords((/(?:filename|name)\*?="?([^";]+)"?/i.exec((H['content-disposition'] || '') + ';' + ct) || [])[1] || ''); if (/^multipart\//i.test(ct) && bd) { body.split('--' + bd).slice(1).forEach(p => { if (!/^--/.test(p)) walk(p.replace(/^\r?\n/, ''), out); }); return; } if (fn || /attachment/i.test(H['content-disposition'] || '')) { out.att.push({ filename: fn || 'piece-jointe', mimeType: ct.split(';')[0], size: body.length }); return; } if (/text\/plain/i.test(ct) && !out.text) out.text = decodeBody(body, H); else if (/text\/html/i.test(ct) && !out.html) out.html = decodeBody(body, H); }
function parseRaw(raw) { const { H } = splitHead(raw), out = { text: '', html: '', att: [] }; walk(raw, out); if (!out.text && out.html) out.text = out.html.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, '').replace(/<br\s*\/?>|<\/p>|<\/div>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\n{3,}/g, '\n\n'); return { subject: decWords(H.subject), from: decWords(H.from), to: decWords(H.to), date: H.date ? new Date(H.date).toISOString() : new Date().toISOString(), messageId: (H['message-id'] || '').replace(/[<>]/g, ''), inReplyTo: (H['in-reply-to'] || H.references || '').split(/\s+/).pop().replace(/[<>]/g, ''), ...out }; }

/* ---------- Google ---------- */
async function googleToken(acc) {
  if (!acc.google_refresh) return null;
  if (acc._at && acc._exp > Date.now()) return acc._at;
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: env('GOOGLE_CLIENT_ID'), client_secret: env('GOOGLE_CLIENT_SECRET'), refresh_token: dec(acc.google_refresh), grant_type: 'refresh_token' }) });
  const j = await r.json(); if (!j.access_token) { const e = new Error('Gmail : reconnectez votre boîte dans Réglages → Messagerie.'); e.code = 'needs_reauth'; throw e; }
  acc._at = j.access_token; acc._exp = Date.now() + (j.expires_in - 60) * 1000; return acc._at;
}
async function gapi(acc, path, opt = {}) {
  const t = await googleToken(acc);
  const r = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/' + path, { ...opt, headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json', ...(opt.headers || {}) } });
  const j = await r.json().catch(() => ({})); if (!r.ok) { const e = new Error('Gmail : ' + (j.error?.message || r.status)); if (r.status === 401) e.code = 'needs_reauth'; throw e; } return j;
}
module.exports = { userFromReq, env, db, sha, enc, dec, sign, unsign, accountFromReq, send, readBody, parseRaw, decWords, googleToken, gapi, crypto };
