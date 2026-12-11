// Accès « agent d'accueil / surveillance » : la régie publie la liste des accréditations,
// les agents la consultent sur smartphone avec un lien privé et enregistrent chaque contrôle.
const { db, sha, send, readBody, crypto, env, accountFromReq } = require('./_lib');
const load = async t => (await db('GET', '/agent_links?select=*&token=eq.' + encodeURIComponent(t)))[0] || null;
module.exports = async (req, res) => {
  try {
    const q = req.query || {};
    res.setHeader('Access-Control-Allow-Origin', '*');
    // Agent : lecture de la liste (lien privé)
    if (req.method === 'GET' && q.t && !q.scans) { const L = await load(String(q.t)); if (!L) return send(res, 404, { error: 'Lien d\'agent invalide ou désactivé' }); return send(res, 200, { ...L.data, updated: L.updated }); }
    // Agent : enregistrement d'un contrôle (fonctionne aussi en différé)
    if (req.method === 'POST' && q.t && q.scan) {
      const L = await load(String(q.t)); if (!L) return send(res, 404, { error: 'Lien d\'agent invalide' });
      const b = await readBody(req), list = (Array.isArray(b.scans) ? b.scans : [b]).slice(0, 200);
      for (const x of list) await db('POST', '/agent_scans', { token: L.token, person: String(x.person || '').slice(0, 40), nom: String(x.nom || '').slice(0, 120), zone: String(x.zone || '').slice(0, 60), ok: !!x.ok, motif: String(x.motif || '').slice(0, 200), agent: String(x.agent || '').slice(0, 60), at: x.at ? new Date(x.at).toISOString() : new Date().toISOString() });
      return send(res, 200, { ok: true, n: list.length });
    }
    // Régie (connectée) : publier / mettre à jour, lire les contrôles, révoquer
    const a = await accountFromReq(req); if (!a) return send(res, 401, { error: 'Connectez-vous' });
    if (req.method === 'GET' && q.t && q.scans) { const L = await load(String(q.t)); if (!L || L.account_id !== a.id) return send(res, 403, { error: 'Accès refusé' }); return send(res, 200, { scans: await db('GET', '/agent_scans?select=*&token=eq.' + encodeURIComponent(L.token) + '&order=id.desc&limit=500') }); }
    const b = await readBody(req);
    if (req.method === 'DELETE') { const L = await load(String(b.token || '')); if (!L || L.account_id !== a.id) return send(res, 403, { error: 'Accès refusé' }); await db('DELETE', '/agent_links?token=eq.' + encodeURIComponent(L.token)); return send(res, 200, { ok: true }); }
    if (!b.data || !Array.isArray(b.data.people)) return send(res, 400, { error: 'Données manquantes' });
    if (JSON.stringify(b.data).length > 3e6) return send(res, 413, { error: 'Liste trop volumineuse' });
    let token = b.token;
    if (token) { const L = await load(String(token)); if (!L || L.account_id !== a.id) return send(res, 403, { error: 'Accès refusé' }); }
    else token = crypto.randomBytes(15).toString('base64url');
    const updated = Date.now();
    await db('POST', '/agent_links?on_conflict=token', { token, account_id: a.id, key_hash: sha(token), data: b.data, updated }, { Prefer: 'resolution=merge-duplicates' });
    const base = env('PUBLIC_URL') || 'https://' + req.headers.host;
    send(res, 200, { token, url: base + '/controle?t=' + token, updated });
  } catch (e) { send(res, e.code === 'mfa_required' ? 401 : 500, { code: e.code, error: e.message }); }
};
