// Lien de confirmation envoyé aux VTC : page publique signée, réponse enregistrée pour le régisseur.
const { db, send, readBody, accountFromReq, sign, unsign, env } = require('./_lib');
const { notify } = require('./_push');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const page = (title, body) => `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,800&display=swap"><style>.brand{font-family:'Bricolage Grotesque',system-ui,sans-serif;font-weight:800;letter-spacing:-.04em;font-size:15px;color:#2d5d52;margin-bottom:10px}body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#f6f5f2;color:#1f2321;margin:0;padding:24px 16px}.c{max-width:560px;margin:auto;background:#fff;border-radius:18px;padding:22px;box-shadow:0 4px 20px #0000000d}h1{font-size:24px;margin:0 0 4px}.m{color:#6b716e;font-size:14px}.t{border-top:1px solid #eee;padding:12px 0}.t b{font-size:17px}label{display:block;margin:12px 0 4px;font-size:14px;font-weight:600}input,textarea{width:100%;box-sizing:border-box;padding:12px;border:1px solid #d9dcd9;border-radius:12px;font-size:16px}.b{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:16px}button{padding:14px;border-radius:12px;border:0;font-size:16px;font-weight:700;cursor:pointer}.ok{background:#2d5d52;color:#fff}.ko{background:#f3e3e1;color:#9b2c20}.r{display:flex;align-items:center;gap:8px;font-weight:400}.r input{width:20px;height:20px}</style></head><body><div class="c"><div class="brand">Event Slate</div>${body}</div></body></html>`;
module.exports = async (req, res) => {
  try {
    const q = req.query || {};
    // Création du lien par l'application (régisseur connecté)
    if (req.method === 'POST' && !q.d) {
      const a = await accountFromReq(req); if (!a) return send(res, 401, { error: 'Compte requis' });
      const b = await readBody(req);
      if (b.action !== 'link' || !Array.isArray(b.trips) || !b.trips.length) return send(res, 400, { error: 'Demande invalide' });
      const row = (await db('POST', '/vtc_links', { account_id: a.id, vtc: String(b.vtc || '').slice(0, 120), ev: String(b.ev || '').slice(0, 160), trips: b.trips.slice(0, 40) }, { Prefer: 'return=representation' }))[0];
      const base = env('PUBLIC_URL') || 'https://' + req.headers.host;
      return send(res, 200, { url: base + '/api/vtc?d=' + encodeURIComponent(sign('L' + row.id)) });
    }
    // Liste des réponses pour le régisseur
    if (req.method === 'GET' && q.list) {
      const a = await accountFromReq(req); if (!a) return send(res, 401, { error: 'Compte requis' });
      return send(res, 200, { replies: await db('GET', '/vtc_replies?select=*&account_id=eq.' + a.id + '&order=id.desc&limit=200') });
    }
    // Page publique du VTC
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    const v = q.d && unsign(String(q.d)); if (!v || v[0] !== 'L') { res.statusCode = 404; return res.end(page('Lien invalide', '<h1>Lien invalide</h1><p class="m">Ce lien de confirmation n\'est pas reconnu.</p>')); }
    const L = (await db('GET', '/vtc_links?select=*&id=eq.' + encodeURIComponent(v.slice(1))))[0];
    if (!L) { res.statusCode = 404; return res.end(page('Lien expiré', '<h1>Lien expiré</h1>')); }
    res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Robots-Tag', 'noindex');
    if (req.method === 'POST') {
      const b = await readBody(req), ok = b.statut === 'confirmé', codes = L.trips.map(t => t.code), refuses = [];
      await db('POST', '/vtc_replies', { account_id: L.account_id, link_id: L.id, codes, statut: ok ? 'confirmé' : 'refusé', chauffeur: String(b.chauffeur || '').slice(0, 80), tel: String(b.tel || '').slice(0, 30), plaque: String(b.plaque || '').slice(0, 20), remarque: String(b.remarque || '').slice(0, 400), refuses });
      await notify(L.account_id, { title: (ok ? 'VTC confirmé' : 'VTC indisponible') + ' — ' + L.vtc, body: ok ? [b.chauffeur && 'Chauffeur ' + b.chauffeur, b.tel].filter(Boolean).join(' · ') || L.ev : 'Trouvez un autre chauffeur pour ' + L.ev, url: '/#transferts', tag: 'vtc-' + L.id, urgent: !ok });
      return res.end(page('Merci', `<h1>Merci ${esc(L.vtc)} !</h1><p>Votre ${ok ? 'confirmation' : 'réponse'} a bien été transmise à la régie de ${esc(L.ev)}.</p><p class="m">Vous pouvez fermer cette page. En cas de changement, répondez à l'e-mail reçu.</p>`));
    }
    return res.end(page('Confirmer les transferts', `<h1>${esc(L.ev)}</h1><p class="m">Demande de transfert pour ${esc(L.vtc)}</p>
      <form method="post">${L.trips.map(t => `<div class="t"><b>${esc(t.jour)} — prise en charge ${esc(t.h || '?')}</b><div class="m">Sur place à ${esc(t.sur_place || '?')} · ${esc(t.pax)} passager(s) · réf. ${esc(t.code)}</div><div>${esc(t.de)}<br>→ ${esc(t.vers)}</div></div>`).join('')}
      <label for="c">Nom du chauffeur</label><input id="c" name="chauffeur" autocomplete="name">
      <label for="p">Portable du chauffeur</label><input id="p" name="tel" type="tel" autocomplete="tel" required>
      <label for="i">Immatriculation (facultatif)</label><input id="i" name="plaque">
      <label for="r">Message (facultatif)</label><textarea id="r" name="remarque" rows="2"></textarea>
      <div class="b"><button class="ok" name="statut" value="confirmé">Je confirme</button><button class="ko" name="statut" value="refusé" formnovalidate>Indisponible</button></div></form>`));
  } catch (e) { send(res, e.code === 'mfa_required' ? 401 : 500, { code: e.code, error: e.message }); }
};
