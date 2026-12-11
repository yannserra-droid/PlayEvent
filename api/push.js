// Abonnement aux notifications push d'un appareil, désabonnement, notification de test.
const { db, send, readBody, accountFromReq, env } = require('./_lib');
const { notify } = require('./_push');
module.exports = async (req, res) => {
  try {
    const a = await accountFromReq(req); if (!a) return send(res, 401, { error: 'Connectez-vous' });
    const b = await readBody(req);
    if (req.method === 'DELETE') { await db('DELETE', '/push_subs?account_id=eq.' + a.id + '&endpoint=eq.' + encodeURIComponent(b.endpoint || '')); return send(res, 200, { ok: true }); }
    if (b.test) { const n = await notify(a.id, { title: 'Event Slate', body: 'Les notifications fonctionnent sur cet appareil.', url: '/#reglages-profil', tag: 'test' }); return send(res, 200, { sent: n }); }
    const s = b.subscription || {}; if (!s.endpoint || !s.keys?.p256dh || !s.keys?.auth) return send(res, 400, { error: 'Abonnement invalide' });
    if (!/^https:\/\//.test(s.endpoint)) return send(res, 400, { error: 'Adresse de notification invalide' });
    await db('POST', '/push_subs?on_conflict=endpoint', { account_id: a.id, endpoint: s.endpoint, p256dh: s.keys.p256dh, auth: s.keys.auth, agent: String(b.agent || '').slice(0, 120) }, { Prefer: 'resolution=merge-duplicates' });
    send(res, 200, { ok: true });
  } catch (e) { send(res, e.code === 'mfa_required' ? 401 : 500, { code: e.code, error: e.message }); }
};
