// Voix naturelle de l'assistant Slate : Mistral Voxtral TTS (même clé que l'IA, environ 0,013 $ pour 1 000 caractères).
const { send, readBody, env, userFromReq } = require('./_lib');
const MODEL = () => env('MISTRAL_TTS_MODEL') || 'voxtral-mini-tts-latest';
let VOICES = null, VAT = 0;
async function voices() {
  if (VOICES && Date.now() - VAT < 6 * 3600e3) return VOICES;
  const r = await fetch('https://api.mistral.ai/v1/audio/voices?limit=200', { headers: { Authorization: 'Bearer ' + env('MISTRAL_API_KEY') } });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.message || j.detail || 'HTTP ' + r.status);
  const list = (Array.isArray(j) ? j : j.items || j.data || j.voices || []).map(v => ({ id: v.id || v.voice_id || v.slug, slug: v.slug || v.id, nom: v.name || v.slug || v.id, langue: v.language || v.lang || (v.languages || [])[0] || '', genre: v.gender || '' }));
  VOICES = list; VAT = Date.now(); return list;
}
const isFr = v => /^fr/i.test(v.langue) || /^fr[_-]/i.test(v.slug || '') || /fran/i.test(v.nom);
module.exports = async (req, res) => {
  try {
    if (!env('MISTRAL_API_KEY')) return send(res, 404, { error: 'Voix non configurée' });
    const u = await userFromReq(req); if (!u) return send(res, 401, { error: 'Connexion requise' });
    if (req.method === 'GET') { const v = await voices(); const fr = v.filter(isFr); return send(res, 200, { voices: (fr.length ? fr : v).slice(0, 60) }); }
    const b = await readBody(req), text = String(b.text || '').slice(0, 1200).trim(); if (!text) return send(res, 400, { error: 'Texte vide' });
    let voice = String(b.voice || env('MISTRAL_TTS_VOICE') || '');
    if (!voice) { const v = await voices().catch(() => []); voice = (v.find(isFr) || v[0] || {}).id || 'gb_jane_neutral'; }
    const r = await fetch('https://api.mistral.ai/v1/audio/speech', { method: 'POST', headers: { Authorization: 'Bearer ' + env('MISTRAL_API_KEY'), 'Content-Type': 'application/json' }, body: JSON.stringify({ model: MODEL(), input: text, voice_id: voice, response_format: 'mp3' }) });
    const j = await r.json().catch(() => ({})); if (!r.ok || !j.audio_data) return send(res, 502, { error: j.message || j.detail || 'Voix indisponible (HTTP ' + r.status + ')' });
    send(res, 200, { audio: j.audio_data, mime: 'audio/mpeg', voice });
  } catch (e) { send(res, e.code === 'mfa_required' ? 401 : 500, { error: e.message }); }
};
