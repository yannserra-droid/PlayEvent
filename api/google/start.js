// Renvoie l'adresse de la page de consentement Google pour le compte connecté.
const { env, send, sign, accountFromReq } = require('../_lib');
module.exports = async (req, res) => {
  const a = await accountFromReq(req).catch(() => null); if (!a) return send(res, 401, { error: 'Créez d\'abord votre adresse Event Slate' });
  if (!env('GOOGLE_CLIENT_ID')) return send(res, 500, { error: 'Connexion Google non configurée' });
  const base = env('PUBLIC_URL') || 'https://' + req.headers.host;
  const q = new URLSearchParams({ client_id: env('GOOGLE_CLIENT_ID'), redirect_uri: base + '/api/google/callback', response_type: 'code', access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', scope: 'openid email https://www.googleapis.com/auth/gmail.modify', state: sign(a.id + ':' + Date.now()), login_hint: a.email || '' });
  send(res, 200, { url: 'https://accounts.google.com/o/oauth2/v2/auth?' + q });
};
