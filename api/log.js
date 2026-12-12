// Journal de diagnostic côté navigateur (erreurs, étapes de l'assistant) : sert à dépanner à distance.
// Pas de contenu personnel : uniquement l'étape, le message d'erreur et le navigateur. Purge à 30 jours.
const { send, readBody, db, userFromReq } = require('./_lib');
module.exports = async (req, res) => {
  try {
    if (req.method !== 'POST') return send(res, 405, { error: 'POST' });
    const u = await userFromReq(req).catch(() => null);
    const b = await readBody(req), E = (Array.isArray(b.events) ? b.events : []).slice(0, 40);
    if (!E.length) return send(res, 200, { ok: true });
    const ua = String(req.headers['user-agent'] || '').slice(0, 300);
    await db('POST', '/client_logs', E.map(e => ({ user_id: u ? u.id : null, build: String(b.build || '').slice(0, 30), ua, url: String(e.url || '').slice(0, 200), kind: String(e.kind || '').slice(0, 40), msg: String(e.msg || '').slice(0, 500), data: e.data && typeof e.data === 'object' ? JSON.parse(JSON.stringify(e.data).slice(0, 2000).replace(/[\s\S]*/, m => { try { JSON.parse(m); return m; } catch { return '{}'; } })) : null })));
    if (Math.random() < 0.02) db('DELETE', '/client_logs?created_at=lt.' + new Date(Date.now() - 30 * 864e5).toISOString()).catch(() => {});
    send(res, 200, { ok: true });
  } catch (e) { send(res, 200, { ok: false }); }
};
