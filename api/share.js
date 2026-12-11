// Feuille de route partagée en direct avec les partenaires (lien secret, lecture seule).
// Stockage : Cloudflare KV (liaison SHARES) si disponible, sinon table Supabase « shares ».
const { db, sha, send, readBody, crypto, env, userFromReq } = require('./_lib');
const KV = () => (globalThis.__bindings || {}).SHARES || null;
async function load(t) {
  if (KV()) { const v = await KV().get('s:' + t); return v ? JSON.parse(v) : null; }
  const r = await db('GET', '/shares?select=*&token=eq.' + encodeURIComponent(t)); return r[0] ? { keyHash: r[0].key_hash, data: r[0].data, updated: r[0].updated } : null;
}
async function store(t, o) {
  if (KV()) return KV().put('s:' + t, JSON.stringify(o));
  await db('POST', '/shares?on_conflict=token', { token: t, key_hash: o.keyHash, data: o.data, updated: o.updated }, { Prefer: 'resolution=merge-duplicates' });
}
async function drop(t) { if (KV()) return KV().delete('s:' + t); await db('DELETE', '/shares?token=eq.' + encodeURIComponent(t)); }
const csvCell = v => { v = String(v ?? ''); return /[;"\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
module.exports = async (req, res) => {
  try {
    res.setHeader('Access-Control-Allow-Origin', '*');
    const q = req.query || {};
    if (req.method === 'OPTIONS') { res.setHeader('Access-Control-Allow-Headers', 'Content-Type'); res.setHeader('Access-Control-Allow-Methods', 'GET,POST,DELETE'); return send(res, 204, {}); }
    if (req.method === 'GET') {
      const s = q.t && await load(String(q.t)); if (!s) return send(res, 404, { error: 'Feuille de route introuvable ou plus partagée' });
      if (q.csv !== undefined) {
        const sh = (s.data.sheets || [])[+q.csv]; if (!sh) return send(res, 404, { error: 'Onglet introuvable' });
        res.statusCode = 200; res.setHeader('Content-Type', 'text/csv; charset=utf-8'); res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Content-Disposition', 'inline; filename="' + encodeURIComponent(sh.name) + '.csv"');
        return res.end('﻿' + [sh.head, ...sh.rows].map(r => r.map(csvCell).join(';')).join('\r\n'));
      }
      return send(res, 200, { ...s.data, updated: s.updated });
    }
    if (!(await userFromReq(req))) return send(res, 401, { error: 'Connectez-vous pour partager' });
    const b = await readBody(req);
    if (req.method === 'DELETE') { const s = await load(String(b.token || '')); if (!s || s.keyHash !== sha(b.key || '')) return send(res, 403, { error: 'Clé invalide' }); await drop(b.token); return send(res, 200, { ok: true }); }
    if (!b.data || !Array.isArray(b.data.sheets)) return send(res, 400, { error: 'Données manquantes' });
    const json = JSON.stringify(b.data); if (json.length > 2e6) return send(res, 413, { error: 'Feuille de route trop volumineuse' });
    let token = b.token, key = b.key;
    if (token) { const s = await load(String(token)); if (!s || s.keyHash !== sha(key || '')) return send(res, 403, { error: 'Clé invalide' }); }
    else { token = crypto.randomBytes(15).toString('base64url'); key = crypto.randomBytes(24).toString('base64url'); }
    const updated = Date.now();
    await store(token, { keyHash: sha(key), data: b.data, updated });
    const base = env('PUBLIC_URL') || 'https://' + req.headers.host;
    send(res, 200, { token, key: b.token ? undefined : key, url: base + '/feuille?t=' + token, updated });
  } catch (e) { send(res, e.code === 'mfa_required' ? 401 : 500, { code: e.code, error: e.message }); }
};
