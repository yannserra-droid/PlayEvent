// IA de la version hébergée : un seul point d'entrée, fournisseur au choix (Réglages → IA).
const { send, readBody, accountFromReq, userFromReq, db } = require('./_lib');
const { complete } = require('./_ai');
module.exports = async (req, res) => {
  try {
    // Un utilisateur connecté (double authentification) suffit : l'adresse Event Slate n'est pas obligatoire pour l'IA.
    const a = await accountFromReq(req) || await userFromReq(req).then(u => u ? { id: null, ai_provider: null, _user: u } : null);
    if (!a) return send(res, 401, { error: 'Connexion requise' });
    const b = await readBody(req), prompt = String(b.prompt || '').slice(0, 150000);
    const images = (Array.isArray(b.images) ? b.images : []).slice(0, 6).filter(i => i && /^image\/(jpeg|png|webp|gif)$/.test(i.mime) && typeof i.b64 === 'string' && i.b64.length < 2.2e6);
    const r = await complete(b.json ? prompt + '\n\nRéponds uniquement avec du JSON valide, sans texte autour.' : prompt, !!b.json, a.ai_provider, images);
    if (a.id) db('POST', '/ai_usage', { account_id: a.id, provider: r.provider, model: r.model, tokens_in: r.tin, tokens_out: r.tout }).catch(() => {});
    if (!b.json) return send(res, 200, { text: r.text, provider: r.provider });
    const m = r.text.match(/[\[{][\s\S]*[\]}]/); try { send(res, 200, { data: JSON.parse(m ? m[0] : r.text), provider: r.provider }); } catch { send(res, 502, { error: 'Réponse IA illisible' }); }
  } catch (e) { send(res, e.code === 'mfa_required' ? 401 : 500, { code: e.code, error: e.message }); }
};
