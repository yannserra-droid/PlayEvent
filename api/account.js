// Compte régisseur : création (adresse de transfert + jeton), lecture, déconnexion Gmail.
const { env, db, sha, send, readBody, accountFromReq, userFromReq, crypto } = require('./_lib');
const { available } = require('./_ai');
const slug = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.|\.$/g, '').slice(0, 30) || 'regie';
const pub = (a, n, u) => ({ alias: a.alias, nom: a.nom, email: a.email || '', gmail: a.google_email || null, ai: a.ai_provider || null, recus: n ?? undefined, usage: u });
module.exports = async (req, res) => {
  try {
    const u = await userFromReq(req); if (!u) return send(res, 401, { error: 'Connectez-vous' });
    if (req.method === 'POST') {
      const b = await readBody(req), dom = env('INBOUND_DOMAIN') || 'adresse-a-configurer.playevent';
      const ex = (await db('GET', '/accounts?select=*&user_id=eq.' + u.id))[0]; if (ex) return send(res, 200, pub(ex));
      if (!b.nom || String(b.nom).trim().length < 2) return send(res, 400, { error: 'Indiquez votre nom' });
      let row, tries = 0;
      while (!row && tries++ < 5) {
        const alias = slug(b.nom) + '.' + crypto.randomBytes(3).toString('hex') + '@' + dom;
        try { row = (await db('POST', '/accounts', { user_id: u.id, nom: String(b.nom).slice(0, 80), email: u.email, alias }, { Prefer: 'return=representation' }))[0]; } catch (e) { if (!/23505|duplicate/.test(e.message)) throw e; }
      }
      return send(res, 200, pub(row));
    }
    const a = await accountFromReq(req); if (!a) return send(res, 404, { code: 'no_account', error: 'Profil à créer' });
    if (req.method === 'PATCH') { const b = await readBody(req), ok = available().some(x => x.id === b.ai); if (b.ai && !ok) return send(res, 400, { error: 'IA non disponible' }); await db('PATCH', '/accounts?id=eq.' + a.id, { ai_provider: b.ai || null }); return send(res, 200, pub({ ...a, ai_provider: b.ai || null })); }
    if (req.method === 'DELETE') { await db('PATCH', '/accounts?id=eq.' + a.id, { google_refresh: null, google_email: null }); return send(res, 200, pub({ ...a, google_email: null })); }
    const n = await db('GET', '/inbound_emails?select=id&account_id=eq.' + a.id + '&limit=500');
    const since = new Date(); since.setDate(1); since.setHours(0, 0, 0, 0);
    const U = await db('GET', '/ai_usage?select=provider,tokens_in,tokens_out&account_id=eq.' + a.id + '&created_at=gte.' + since.toISOString()).catch(() => []), usage = {};
    U.forEach(x => { const o = usage[x.provider] ||= { appels: 0, tokens_in: 0, tokens_out: 0 }; o.appels++; o.tokens_in += x.tokens_in; o.tokens_out += x.tokens_out; });
    return send(res, 200, pub(a, n.length, usage));
  } catch (e) { send(res, e.code === 'mfa_required' ? 401 : 500, { code: e.code, error: e.message }); }
};
