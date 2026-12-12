// Synchronisation cloud des données Event Slate (table user_docs, Supabase Paris).
// GET  /api/store[?since=ISO]  → { docs:[{k,json,v,at}], now }
// POST /api/store { put:[{k,json,v}], del:[k] } → { ok:[{k,v}], conflicts:[{k,json,v,at}] }
// v = version connue du client (0 = nouveau document). Une écriture n'aboutit que si la version n'a pas bougé.
const { db, send, readBody, userFromReq } = require('./_lib');
const KEY = /^(base|ev_[A-Za-z0-9_-]{1,60})$/, MAX = 4 * 1024 * 1024;
const q = encodeURIComponent;
module.exports = async (req, res) => {
  try {
    const u = await userFromReq(req); if (!u) return send(res, 401, { error: 'Connectez-vous' });
    const me = 'user_id=eq.' + u.id;
    if (req.method === 'GET') {
      const since = (req.query && req.query.since) || '';
      const f = since && !isNaN(Date.parse(since)) ? '&updated_at=gt.' + q(new Date(since).toISOString()) : '';
      const rows = await db('GET', '/user_docs?select=k,json,v,updated_at&' + me + f + '&limit=2000');
      return send(res, 200, { docs: rows.map(r => ({ k: r.k, json: r.json, v: +r.v, at: r.updated_at })), now: new Date().toISOString() });
    }
    if (req.method !== 'POST') return send(res, 405, { error: 'Méthode non prise en charge' });
    const b = await readBody(req), put = Array.isArray(b.put) ? b.put.slice(0, 200) : [], del = Array.isArray(b.del) ? b.del.slice(0, 200) : [];
    const ok = [], conflicts = [], bad = [];
    for (const d of put) {
      if (!d || !KEY.test(d.k) || typeof d.json !== 'string' || d.json.length > MAX) { bad.push(d && d.k); continue; }
      const v = +d.v || 0, now = new Date().toISOString();
      let r = [];
      if (v > 0) r = await db('PATCH', '/user_docs?' + me + '&k=eq.' + q(d.k) + '&v=eq.' + v, { json: d.json, v: v + 1, updated_at: now }, { Prefer: 'return=representation' });
      else { try { r = await db('POST', '/user_docs', { user_id: u.id, k: d.k, json: d.json, v: 1, updated_at: now }, { Prefer: 'return=representation' }); } catch (e) { if (!/409|23505|duplicate/.test(e.message)) throw e; r = []; } }
      if (r && r[0]) ok.push({ k: d.k, v: +r[0].v, at: r[0].updated_at });
      else { const cur = (await db('GET', '/user_docs?select=k,json,v,updated_at&' + me + '&k=eq.' + q(d.k)))[0]; if (cur) conflicts.push({ k: cur.k, json: cur.json, v: +cur.v, at: cur.updated_at }); else bad.push(d.k); }
    }
    for (const k of del) if (KEY.test(k) && k !== 'base') await db('DELETE', '/user_docs?' + me + '&k=eq.' + q(k));
    return send(res, 200, { ok, conflicts, bad });
  } catch (e) { send(res, e.code === 'mfa_required' ? 401 : 500, { code: e.code, error: e.message }); }
};
