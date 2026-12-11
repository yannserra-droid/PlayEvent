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
// Voix OpenAI (gpt-4o-mini-tts) : plus expressive. Modèle annoncé en fin de vie le 6 janvier 2027 par OpenAI :
// OPENAI_TTS_MODEL permet de changer de modèle sans toucher au code ; en cas d'échec on retombe sur Mistral.
const OA_VOICES = ['marin', 'cedar', 'coral', 'sage', 'ash', 'ballad', 'verse', 'alloy', 'echo', 'shimmer', 'nova', 'onyx', 'fable'];
const OA_STYLE = "Tu parles français de France, avec une voix chaleureuse, posée et naturelle, comme un régisseur expérimenté qui accompagne un collègue. Rythme détendu, intonations vivantes, sourire dans la voix, jamais robotique ni déclamatoire.";
async function openaiSpeech(text, voice) {
  const r = await fetch('https://api.openai.com/v1/audio/speech', { method: 'POST', headers: { Authorization: 'Bearer ' + env('OPENAI_API_KEY'), 'Content-Type': 'application/json' }, body: JSON.stringify({ model: env('OPENAI_TTS_MODEL') || 'gpt-4o-mini-tts', input: text, voice, instructions: env('OPENAI_TTS_STYLE') || OA_STYLE, response_format: 'mp3' }) });
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error((j.error && j.error.message) || 'OpenAI HTTP ' + r.status); }
  const buf = new Uint8Array(await r.arrayBuffer()); let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  return btoa(s);
}
const isFr = v => /^fr/i.test(v.langue) || /^fr[_-]/i.test(v.slug || '') || /fran/i.test(v.nom);
module.exports = async (req, res) => {
  try {
    if (!env('MISTRAL_API_KEY') && !env('OPENAI_API_KEY')) return send(res, 404, { error: 'Voix non configurée' });
    const u = await userFromReq(req); if (!u) return send(res, 401, { error: 'Connexion requise' });
    if (req.method === 'GET') { if (!env('MISTRAL_API_KEY')) return send(res, 200, { voices: [], openai: OA_VOICES }); const v = await voices(); const fr = v.filter(isFr); return send(res, 200, { voices: (fr.length ? fr : v).slice(0, 60) }); }
    const b = await readBody(req), text = String(b.text || '').slice(0, 1200).trim(); if (!text) return send(res, 400, { error: 'Texte vide' });
    let voice = String(b.voice || '');
    if (/^openai:/.test(voice) || (!voice && !env('MISTRAL_API_KEY'))) {
      const name = voice.slice(7) || 'marin';
      if (env('OPENAI_API_KEY')) { try { return send(res, 200, { audio: await openaiSpeech(text, OA_VOICES.includes(name) ? name : 'marin'), mime: 'audio/mpeg', voice: 'openai:' + name }); } catch (e) { if (!env('MISTRAL_API_KEY')) return send(res, 502, { error: e.message }); } }
      voice = '';
    }
    if (!env('MISTRAL_API_KEY')) return send(res, 404, { error: 'Voix non configurée' });
    voice = voice || env('MISTRAL_TTS_VOICE') || '';
    if (!voice) { const v = await voices().catch(() => []); voice = (v.find(isFr) || v[0] || {}).id || 'gb_jane_neutral'; }
    const r = await fetch('https://api.mistral.ai/v1/audio/speech', { method: 'POST', headers: { Authorization: 'Bearer ' + env('MISTRAL_API_KEY'), 'Content-Type': 'application/json' }, body: JSON.stringify({ model: MODEL(), input: text, voice_id: voice, response_format: 'mp3' }) });
    const j = await r.json().catch(() => ({})); if (!r.ok || !j.audio_data) return send(res, 502, { error: j.message || j.detail || 'Voix indisponible (HTTP ' + r.status + ')' });
    send(res, 200, { audio: j.audio_data, mime: 'audio/mpeg', voice });
  } catch (e) { send(res, e.code === 'mfa_required' ? 401 : 500, { error: e.message }); }
};
