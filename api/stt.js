// Dictée vocale côté serveur (Mistral Voxtral) pour les navigateurs sans reconnaissance vocale intégrée :
// Chrome et Firefox sur iPad/iPhone, Firefox sur ordinateur. Environ 0,003 $ la minute.
const { send, readBody, env, userFromReq } = require('./_lib');
const MODELS = () => [env('MISTRAL_STT_MODEL'), 'voxtral-mini-transcribe-3', 'voxtral-mini-2602', 'voxtral-mini-latest'].filter(Boolean);
module.exports = async (req, res) => {
  try {
    if (!env('MISTRAL_API_KEY')) return send(res, 404, { error: 'Dictée non configurée' });
    const u = await userFromReq(req); if (!u) return send(res, 401, { error: 'Connexion requise' });
    const b = await readBody(req), b64 = String(b.b64 || ''), mime = String(b.mime || 'audio/mp4').split(';')[0];
    if (!b64 || b64.length > 14e6) return send(res, 400, { error: 'Enregistrement vide ou trop long' });
    const bin = Buffer.from(b64, 'base64'), ext = /webm/.test(mime) ? 'webm' : /ogg/.test(mime) ? 'ogg' : /wav/.test(mime) ? 'wav' : /mpeg|mp3/.test(mime) ? 'mp3' : 'm4a';
    let last = '';
    for (const model of [...new Set(MODELS())]) {
      const fd = new FormData(); fd.append('model', model); fd.append('language', 'fr'); fd.append('file', new Blob([bin], { type: mime }), 'dictee.' + ext);
      const r = await fetch('https://api.mistral.ai/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: 'Bearer ' + env('MISTRAL_API_KEY') }, body: fd });
      const j = await r.json().catch(() => ({}));
      if (r.ok) return send(res, 200, { text: String(j.text || '').trim() });
      last = j.message || j.detail || ('HTTP ' + r.status); if (r.status !== 400 && r.status !== 404 && r.status !== 422) break;
    }
    send(res, 502, { error: 'Dictée indisponible : ' + (typeof last === 'string' ? last : JSON.stringify(last)) });
  } catch (e) { send(res, e.code === 'mfa_required' ? 401 : 500, { error: e.message }); }
};
