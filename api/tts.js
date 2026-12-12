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
// Remplaçant désigné par OpenAI (gpt-realtime-2.1-mini) : il ne passe plus par /v1/audio/speech mais par l'API Realtime (WebSocket).
// On lui confie un texte à lire mot pour mot, on récupère l'audio PCM 24 kHz et on l'emballe en WAV.
const RT_MODEL = () => env('OPENAI_REALTIME_MODEL') || 'gpt-realtime-2.1-mini';
function wav(pcm) {
  const h = new ArrayBuffer(44), d = new DataView(h), w = (o, t) => { for (let i = 0; i < 4; i++) d.setUint8(o + i, t.charCodeAt(i)); };
  w(0, 'RIFF'); d.setUint32(4, 36 + pcm.length, true); w(8, 'WAVE'); w(12, 'fmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true);
  d.setUint32(24, 24000, true); d.setUint32(28, 48000, true); d.setUint16(32, 2, true); d.setUint16(34, 16, true); w(36, 'data'); d.setUint32(40, pcm.length, true);
  const out = new Uint8Array(44 + pcm.length); out.set(new Uint8Array(h), 0); out.set(pcm, 44); return out;
}
const b64 = buf => { let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000)); return btoa(s); };
async function openaiRealtime(text, voice) {
  const resp = await fetch('https://api.openai.com/v1/realtime?model=' + encodeURIComponent(RT_MODEL()), { headers: { Upgrade: 'websocket', Authorization: 'Bearer ' + env('OPENAI_API_KEY') } });
  const ws = resp.webSocket; if (!ws) throw new Error('Realtime indisponible (HTTP ' + resp.status + ')');
  ws.accept();
  return await new Promise((ok, ko) => {
    const parts = []; let n = 0, done = false;
    const end = (e) => { if (done) return; done = true; clearTimeout(t); try { ws.close(1000); } catch (x) {} if (e) return ko(e); if (!n) return ko(new Error('Realtime : aucun son reçu')); const pcm = new Uint8Array(n); let o = 0; for (const p of parts) { pcm.set(p, o); o += p.length; } ok(b64(wav(pcm))); };
    const t = setTimeout(() => end(n ? null : new Error('Realtime : délai dépassé')), 25000);
    ws.addEventListener('message', ev => {
      let m; try { m = JSON.parse(typeof ev.data === 'string' ? ev.data : new TextDecoder().decode(ev.data)); } catch (x) { return; }
      if (m.type === 'response.output_audio.delta' || m.type === 'response.audio.delta') { const bin = atob(m.delta), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); parts.push(u); n += u.length; }
      else if (m.type === 'response.done') end((m.response && m.response.status === 'failed') ? new Error('Realtime : échec de la réponse') : null);
      else if (m.type === 'error') end(new Error((m.error && m.error.message) || 'Realtime : erreur'));
    });
    ws.addEventListener('close', () => end(null));
    ws.addEventListener('error', () => end(new Error('Realtime : connexion interrompue')));
    const style = env('OPENAI_TTS_STYLE') || OA_STYLE;
    ws.send(JSON.stringify({ type: 'session.update', session: { type: 'realtime', output_modalities: ['audio'], audio: { output: { format: { type: 'audio/pcm', rate: 24000 }, voice } }, instructions: style + " Ta seule tâche : lire à voix haute, mot pour mot, le texte que l'on te donne. N'ajoute rien, ne réponds pas, ne reformule pas, ne commente pas." } }));
    ws.send(JSON.stringify({ type: 'response.create', response: { conversation: 'none', output_modalities: ['audio'], input: [{ type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Lis exactement ce texte, sans rien ajouter :\n\n' + text }] }] } }));
  });
}
// Moteur : « speech » (gpt-4o-mini-tts) jusqu'au 6 janvier 2027, puis bascule automatique sur Realtime.
// OPENAI_TTS_ENGINE=speech|realtime force l'un ou l'autre. Si l'un échoue, on essaie l'autre, puis Mistral.
async function openaiVoice(text, voice) {
  const forced = (env('OPENAI_TTS_ENGINE') || '').toLowerCase();
  const rtFirst = forced === 'realtime' || (forced !== 'speech' && Date.now() >= Date.UTC(2027, 0, 6));
  const order = rtFirst ? [openaiRealtime, openaiSpeech] : [openaiSpeech, openaiRealtime];
  let err;
  for (const f of order) { try { const a = await f(text, voice); return { audio: a, mime: f === openaiRealtime ? 'audio/wav' : 'audio/mpeg' }; } catch (e) { err = e; } }
  throw err;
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
      if (env('OPENAI_API_KEY')) { try { const o = await openaiVoice(text, OA_VOICES.includes(name) ? name : 'marin'); return send(res, 200, { audio: o.audio, mime: o.mime, voice: 'openai:' + name }); } catch (e) { if (!env('MISTRAL_API_KEY')) return send(res, 502, { error: e.message }); } }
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
