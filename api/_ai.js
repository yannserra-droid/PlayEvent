// Fournisseurs d'IA interchangeables. Chacun s'active en renseignant sa clé dans les variables d'environnement.
const { env } = require('./_lib');
const PROVIDERS = {
  mistral: { nom: 'Mistral (France, Europe)', key: () => env('MISTRAL_API_KEY'), model: () => env('MISTRAL_MODEL') || 'mistral-small-latest', url: () => 'https://api.mistral.ai/v1/chat/completions', kind: 'openai' },
  anthropic: { nom: 'Claude (Anthropic)', key: () => env('ANTHROPIC_API_KEY'), model: () => env('ANTHROPIC_MODEL') || env('AI_MODEL') || 'claude-sonnet-5-5', kind: 'anthropic' },
  openai: { nom: 'OpenAI', key: () => env('OPENAI_API_KEY'), model: () => env('OPENAI_MODEL') || 'gpt-4o-mini', url: () => 'https://api.openai.com/v1/chat/completions', kind: 'openai' },
  gemini: { nom: 'Gemini (Google)', key: () => env('GEMINI_API_KEY'), model: () => env('GEMINI_MODEL') || 'gemini-2.0-flash', url: () => 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', kind: 'openai' },
  // Tout service compatible OpenAI : OpenRouter, Groq, ou un modèle open source chez vous (Ollama, vLLM…)
  custom: { nom: () => env('AI_CUSTOM_NAME') || 'IA personnalisée', key: () => env('AI_CUSTOM_KEY') || (env('AI_CUSTOM_URL') ? 'none' : ''), model: () => env('AI_CUSTOM_MODEL'), url: () => env('AI_CUSTOM_URL'), kind: 'openai' },
};
const available = () => Object.entries(PROVIDERS).filter(([, p]) => p.key() && (p.kind === 'anthropic' || p.url()) && p.model()).map(([id, p]) => ({ id, nom: typeof p.nom === 'function' ? p.nom() : p.nom, model: p.model() }));
// images : [{ mime, b64 }] — photos, captures d'écran (lecture par les modèles qui voient les images).
async function callOne(id, prompt, json, images = []) {
  const p = PROVIDERS[id];
  if (p.kind === 'anthropic') {
    const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'x-api-key': p.key(), 'anthropic-version': '2023-06-01', 'content-type': 'application/json' }, body: JSON.stringify({ model: p.model(), max_tokens: 4000, messages: [{ role: 'user', content: images.length ? [...images.map(i => ({ type: 'image', source: { type: 'base64', media_type: i.mime, data: i.b64 } })), { type: 'text', text: prompt }] : prompt }] }) });
    const j = await r.json(); if (!r.ok) throw new Error(j.error?.message || 'HTTP ' + r.status);
    return { text: (j.content || []).filter(c => c.type === 'text').map(c => c.text).join('').trim(), tin: j.usage?.input_tokens || 0, tout: j.usage?.output_tokens || 0 };
  }
  const body = { model: images.length && id === 'mistral' ? (env('MISTRAL_VISION_MODEL') || p.model()) : p.model(), messages: [{ role: 'user', content: images.length ? [{ type: 'text', text: prompt }, ...images.map(i => ({ type: 'image_url', image_url: { url: 'data:' + i.mime + ';base64,' + i.b64 } }))] : prompt }], max_tokens: 4000, temperature: 0.2 };
  if (json && id !== 'custom') body.response_format = { type: 'json_object' };
  const r = await fetch(p.url(), { method: 'POST', headers: { Authorization: 'Bearer ' + p.key(), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error?.message || j.message || 'HTTP ' + r.status);
  return { text: String(j.choices?.[0]?.message?.content || '').trim(), tin: j.usage?.prompt_tokens || 0, tout: j.usage?.completion_tokens || 0 };
}
// Essaie le fournisseur choisi, puis les autres configurés en secours.
async function complete(prompt, json, preferred, images = []) {
  const list = available().map(x => x.id), order = [...new Set([preferred, env('AI_PROVIDER'), ...list].filter(x => x && list.includes(x)))];
  if (!order.length) throw new Error('Aucune IA configurée sur ce serveur');
  let last;
  for (const id of order) { try { return { ...(await callOne(id, prompt, json, images)), provider: id, model: PROVIDERS[id].model() }; } catch (e) { last = e; } }
  throw new Error('IA indisponible : ' + last.message);
}
module.exports = { available, complete };
