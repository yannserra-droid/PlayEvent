const { env, db, enc, unsign } = require('../_lib');
module.exports = async (req, res) => {
  const base = env('PUBLIC_URL') || 'https://' + req.headers.host, go = s => { res.statusCode = 302; res.setHeader('Location', base + '/#reglages-messagerie?gmail=' + encodeURIComponent(s)); res.end(); };
  try {
    const { code, state, error } = req.query || {};
    if (error) return go('refus');
    const v = state && unsign(String(state)); if (!v) return go('etat');
    const [id, t] = v.split(':'); if (Date.now() - +t > 15 * 60e3) return go('expire');
    const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ code, client_id: env('GOOGLE_CLIENT_ID'), client_secret: env('GOOGLE_CLIENT_SECRET'), redirect_uri: base + '/api/google/callback', grant_type: 'authorization_code' }) });
    const j = await r.json(); if (!j.refresh_token) return go('jeton');
    const p = await (await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', { headers: { Authorization: 'Bearer ' + j.access_token } })).json();
    await db('PATCH', '/accounts?id=eq.' + encodeURIComponent(id), { google_refresh: enc(j.refresh_token), google_email: p.emailAddress || null });
    go('ok');
  } catch (e) { go('erreur'); }
};
