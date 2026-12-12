// Boucle d'amélioration continue : chaque utilisateur propose une évolution (à l'écrit ou à la voix),
// l'IA la reformule, repère les doublons (qui deviennent des votes) et prévient le développeur.
// Les idées les plus demandées sont traitées par la tâche programmée de développement, puis livrées à tous.
const { send, readBody, env, db, userFromReq, accountFromReq, parseRaw } = require('./_lib');
const { complete, available } = require('./_ai');
const OPEN = ['Reçue', 'Étudiée', 'Planifiée', 'En développement', 'En test'];
const pub = (r, uid) => ({ id: r.id, titre: r.titre || r.texte.slice(0, 80), besoin: r.besoin || '', solution: r.solution || '', categorie: r.categorie || '', statut: r.statut, reponse: r.reponse || '', votes: r.votes, vote: (r.votants || []).includes(uid), mine: r.user_id === uid, date: r.created_at, doublon_de: r.doublon_de || null });
async function notify(row, a, dup) {
  const to = env('IDEAS_TO') || env('DEV_EMAIL'); if (!to || !env('BREVO_API_KEY')) return;
  const from = env('IDEAS_FROM') || ('idees@' + (env('INBOUND_DOMAIN') || 'eventslate.io'));
  const body = `${dup ? 'Nouveau vote sur une idée existante' : 'Nouvelle idée'} — Event Slate\n\nDe : ${row.auteur || 'utilisateur'}\nTitre : ${row.titre}\nBesoin : ${row.besoin}\nSolution proposée : ${row.solution}\nCatégorie : ${row.categorie}\n\nTexte d'origine :\n${row.texte}\n\nIdentifiant : ${row.doublon_de || row.id}`;
  await fetch('https://api.brevo.com/v3/smtp/email', { method: 'POST', headers: { 'api-key': env('BREVO_API_KEY'), 'Content-Type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ sender: { name: 'Event Slate · Idées', email: from }, to: [{ email: to }], subject: `[Idée Event Slate] ${row.titre}`, textContent: body }) }).catch(() => {});
}
module.exports = async (req, res) => {
  try {
    // E-mail reçu sur tickets@ (Cloudflare Email Routing → Worker) : le Worker le transmet avec la clé secrète.
    let viaMail = null;
    if (req.method === 'POST' && env('INBOUND_SECRET') && req.headers['x-playevent-key'] === env('INBOUND_SECRET')) {
      const b0 = await readBody(req); const m = parseRaw(Buffer.from(String(b0.raw || ''), 'base64').toString('binary'));
      const sender = (/<([^>]+)>/.exec(m.from) || [, m.from])[1].toLowerCase();
      const acc = (await db('GET', '/accounts?select=user_id,nom,email&email=eq.' + encodeURIComponent(sender)).catch(() => []))[0];
      viaMail = { u: { id: acc ? acc.user_id : null, email: sender }, a: acc ? { nom: acc.nom } : { nom: m.from }, texte: ((m.subject ? 'Objet : ' + m.subject + '\n' : '') + (m.text || '')).trim() };
      req.body = { texte: viaMail.texte };
    }
    const u = viaMail ? viaMail.u : await userFromReq(req); if (!u) return send(res, 401, { error: 'Connexion requise' });
    if (req.method === 'GET') {
      const mine = await db('GET', `/feature_requests?select=*&or=(user_id.eq.${u.id},votants.cs.{${u.id}})&order=created_at.desc&limit=50`);
      const top = await db('GET', '/feature_requests?select=*&doublon_de=is.null&statut=neq.Refusée&order=votes.desc,created_at.desc&limit=40');
      return send(res, 200, { mine: mine.map(r => pub(r, u.id)), top: top.map(r => pub(r, u.id)) });
    }
    const b = await readBody(req);
    if (b.vote) {
      const r = (await db('GET', '/feature_requests?select=*&id=eq.' + encodeURIComponent(b.vote)))[0]; if (!r) return send(res, 404, { error: 'Idée introuvable' });
      const has = (r.votants || []).includes(u.id), votants = has ? r.votants.filter(x => x !== u.id) : [...(r.votants || []), u.id];
      await db('PATCH', '/feature_requests?id=eq.' + r.id, { votants, votes: Math.max(1, votants.length), updated_at: new Date().toISOString() });
      return send(res, 200, { ok: true, vote: !has, votes: Math.max(1, votants.length) });
    }
    const texte = String(b.texte || '').trim().slice(0, 4000); if (texte.length < 8) return send(res, 400, { error: 'Décrivez votre besoin en une phrase au moins' });
    const a = viaMail ? viaMail.a : await accountFromReq(req).catch(() => null), auteur = [(a && a.nom), viaMail ? '<' + u.email + '>' : ''].filter(Boolean).join(' ') || u.email || '';
    const open = await db('GET', '/feature_requests?select=id,titre,besoin&doublon_de=is.null&statut=in.(' + OPEN.map(encodeURIComponent).join(',') + ')&order=votes.desc&limit=120');
    let v = {};
    if (available().length) {
      try {
        const r = await complete(`Tu es le chef de produit d'Event Slate, application de régie d'événements (régisseurs de spectacles, festivals, salles). Un utilisateur propose une évolution :
"""${texte}"""
Idées déjà enregistrées : ${JSON.stringify(open.map(x => ({ id: x.id, titre: x.titre, besoin: x.besoin })))}
1. Reformule : un titre court (moins de 70 caractères), le besoin réel en une ou deux phrases, et une solution concrète et simple pour l'appli, utile à tous les régisseurs (pas seulement à celui-ci).
   Si l'utilisateur cite une autre application qui le fait déjà, garde ce nom dans le besoin (« comme dans … ») : l'objectif est qu'il n'ait jamais à aller voir ailleurs.
2. Catégorie parmi : Équipe, Planning, Logistique, Technique, Sécurité, Artistes, E-mails, Documents, Budget, Assistant, Autre.
3. Si l'idée est la même qu'une idée déjà enregistrée, donne son id dans "doublon".
4. Une réponse courte et chaleureuse à l'utilisateur (vouvoiement), qui reformule ce que tu as compris et explique la suite, sans promettre de date.
JSON : {"titre":"","besoin":"","solution":"","categorie":"","doublon":null,"reponse":""}`, true);
        const m = r.text.match(/\{[\s\S]*\}/); v = JSON.parse(m ? m[0] : r.text);
      } catch (e) { v = {}; }
    }
    const dupId = open.some(x => x.id === v.doublon) ? v.doublon : null;
    const row = { user_id: u.id, auteur, texte, titre: String(v.titre || texte.slice(0, 70)).slice(0, 90), besoin: String(v.besoin || '').slice(0, 600), solution: String(v.solution || '').slice(0, 1200), categorie: String(v.categorie || 'Autre').slice(0, 30), statut: dupId ? 'Regroupée' : 'Reçue', reponse: String(v.reponse || 'Merci ! Votre idée est enregistrée : vous suivrez ici son avancement.').slice(0, 600), votants: u.id ? [u.id] : [], doublon_de: dupId };
    const saved = (await db('POST', '/feature_requests', row, { Prefer: 'return=representation' }))[0];
    if (dupId) { const o = (await db('GET', '/feature_requests?select=*&id=eq.' + dupId))[0]; if (o && u.id && !(o.votants || []).includes(u.id)) { const votants = [...(o.votants || []), u.id]; await db('PATCH', '/feature_requests?id=eq.' + dupId, { votants, votes: votants.length, updated_at: new Date().toISOString() }); } }
    notify({ ...row, id: saved.id }, a, !!dupId);
    return send(res, 200, { ok: true, idee: pub(saved, u.id), doublon: dupId });
  } catch (e) { send(res, e.code === 'mfa_required' ? 401 : 500, { code: e.code, error: e.message }); }
};
