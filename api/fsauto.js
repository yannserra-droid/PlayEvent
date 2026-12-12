// Envoi automatique des feuilles de service la veille (Cloudflare Cron, toutes les heures).
// À l'heure choisie (18 h par défaut, heure de Paris), chaque personne prévue le lendemain reçoit SA feuille :
// horaires, lieu, planning, trajets, hôtel, repas, radio, contacts. Envoi depuis le Gmail connecté du régisseur, sinon via Brevo.
const { send, env, db } = require('./_lib');
const { deliver } = require('./mcp');
const parisNow = () => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false }).formatToParts(new Date()).map(x => [x.type, x.value])); return { day: `${p.year}-${p.month}-${p.day}`, hour: +p.hour % 24 }; };
const addDay = (d, n) => { const t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const fd = d => new Date(d + 'T12:00:00Z').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const dpart = s => String(s || '').slice(0, 10);
function presDays(t) { const a = dpart(t.arrivee), b = dpart(t.depart) || a; if (!a) return []; const out = []; let d = a; while (d <= b && out.length < 31) { out.push(d); d = addDay(d, 1); } return out; }
const rs = (a, b) => ((a.jour || '') + (a.h || '')).localeCompare((b.jour || '') + (b.h || ''));
function people(e, d) {
  const P = [], sh = e.shifts || [];
  (e.team || []).filter(t => t.evSt !== 'Remplacé').forEach(t => { const S = sh.filter(s => s.tid === t.id && s.type === 'shift').map(s => s.jour); const D = S.length ? [...new Set(S)] : presDays(t); if (D.includes(d)) P.push({ k: 't', nom: t.nom, role: t.role || t.type || '', email: t.email || '', t }); });
  const B = e.benev || { postes: [], gens: [] }, slot = id => (B.postes || []).find(p => p.id === id);
  (B.gens || []).filter(g => g.st !== 'Absent' && (g.slots || []).some(s => slot(s)?.jour === d)).forEach(g => P.push({ k: 'b', nom: g.nom, role: 'Bénévole', email: g.email || '', g }));
  return P;
}
function sheet(e, cfg, p, d) {
  const o = { horaires: [], planning: [], trajets: [], hotel: '', repas: [], radio: '', contacts: [] }, lieu = [e.lieu, e.adresse].filter(Boolean).join(', ');
  const R = e.radio || { canaux: [], tk: [] }, can = id => (R.canaux || []).find(c => c.id === id);
  if (p.k === 't') { const t = p.t;
    (e.shifts || []).filter(s => s.tid === t.id && s.jour === d && s.type !== 'absence').sort((a, b) => (a.de || '').localeCompare(b.de || '')).forEach(s => o.horaires.push((s.de || '?') + ' - ' + (s.a || '?')));
    const fn = String(t.nom).toLowerCase().split(' ')[0], rl = String(t.role || '').toLowerCase();
    (e.run || []).filter(r => r.jour === d && (/tous/i.test(r.qui) || (fn && (r.qui || '').toLowerCase().includes(fn)) || (rl && (r.qui || '').toLowerCase().includes(rl)))).sort(rs).forEach(r => o.planning.push((r.h || '') + ' ' + r.quoi));
    (e.transfers || []).filter(x => x.jour === d && (x.pax || []).includes(t.id) && x.st !== 'Annulé').sort((a, b) => (a.h || '').localeCompare(b.h || '')).forEach(x => o.trajets.push((x.h || '') + ' ' + x.from + ' > ' + x.to + (x.ref ? ' (' + x.ref + ')' : '')));
    const h = (e.hotels || []).find(x => x.nom === t.hotel); if (h && (!h.arrivee || h.arrivee <= d) && (!h.depart || d < h.depart)) o.hotel = h.nom + (t.chambre ? ' · ' + t.chambre : '') + (h.adresse ? ' · ' + h.adresse : '');
    const k = (R.tk || []).find(x => x.tid === t.id); if (k) { const c = can(k.canal); o.radio = 'Talkie n°' + k.n + (c ? ' · canal ' + c.num + ' (' + c.nom + ')' : ''); } }
  else { const B = e.benev, slot = id => (B.postes || []).find(x => x.id === id);
    (p.g.slots || []).map(slot).filter(s => s && s.jour === d).sort((a, b) => (a.de || '').localeCompare(b.de || '')).forEach(s => o.horaires.push((s.de || '?') + ' - ' + (s.a || '?') + ' · ' + s.poste + (s.resp ? ' (référent : ' + s.resp + ')' : ''))); }
  (e.repas || []).filter(r => r.jour === d && (p.k === 'b' ? /b[ée]n[ée]vole|tous|[ée]quipe/i.test(r.service) : !/b[ée]n[ée]vole/i.test(r.service))).forEach(r => o.repas.push((r.heure || '') + ' ' + r.service + (r.lieu ? ' · ' + r.lieu : '')));
  o.contacts.push((cfg.nom || 'Régie générale') + ' (régie)' + (cfg.tel ? ' · ' + cfg.tel : '') + (cfg.email ? ' · ' + cfg.email : ''));
  if (e.prod?.contact) o.contacts.push(e.prod.contact + ' (production)' + (e.prod.tel ? ' · ' + e.prod.tel : ''));
  const hp = (e.places || []).find(x => /h[ôo]pital/i.test(x.type || '')); o.contacts.push('Urgences : 112' + (hp ? ' · ' + hp.nom + (hp.adresse ? ', ' + hp.adresse : '') : ''));
  const L = [`Bonjour ${String(p.nom).split(' ')[0]},`, '', `Voici votre feuille de service pour ${e.nom}, ${fd(d)}.`, ''];
  const sec = (t, a) => { if (a.length) { L.push(t.toUpperCase()); a.forEach(x => L.push('- ' + x)); L.push(''); } };
  sec('Vos horaires', o.horaires.length ? o.horaires : ['À confirmer avec la régie']); L.push('LIEU', '- ' + (lieu || 'À confirmer'), '- Itinéraire : https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(lieu || e.lieu || ''), '');
  sec('Planning qui vous concerne', o.planning); sec('Vos trajets', o.trajets); if (o.hotel) sec('Hébergement', [o.hotel]); sec('Repas', o.repas); if (o.radio) sec('Radio', [o.radio]); sec('Contacts', o.contacts);
  L.push("Merci de prévenir la régie au plus vite en cas de retard ou d'empêchement.");
  return L.join('\n') + '\n\n' + [cfg.nom, cfg.signature || cfg.societe].filter(Boolean).join('\n');
}
// Écrit un document en fusionnant avec sa dernière version (si l'appareil du régisseur l'a modifié entre-temps).
async function saveMerged(uid, k, fn, first) {
  let cur = first;
  for (let i = 0; i < 4; i++) {
    if (!cur) cur = (await db('GET', '/user_docs?select=k,json,v&user_id=eq.' + uid + '&k=eq.' + k))[0]; if (!cur) return false;
    let x; try { x = JSON.parse(cur.json); } catch { return false; }
    const r = await db('PATCH', '/user_docs?user_id=eq.' + uid + '&k=eq.' + k + '&v=eq.' + cur.v, { json: JSON.stringify(fn(x)), v: +cur.v + 1, updated_at: new Date().toISOString() }, { Prefer: 'return=representation' });
    if (r && r[0]) return true; cur = null;
  }
  return false;
}
async function run({ force = false, only = null } = {}) {
  const { day, hour } = parisNow(), tomorrow = addDay(day, 1), report = [];
  const bases = await db('GET', '/user_docs?select=user_id,json&k=eq.base' + (only ? '&user_id=eq.' + only : '') + '&limit=1000');
  for (const b of bases) {
    let base; try { base = JSON.parse(b.json); } catch { continue; } const cfg = base.cfg || {};
    if (cfg.fsAuto === false) continue; const at = +(cfg.fsHour ?? 18); if (!force && hour !== at) continue;
    const acc = (await db('GET', '/accounts?select=*&user_id=eq.' + b.user_id))[0]; if (!acc) { report.push({ user: b.user_id, skip: 'pas de compte' }); continue; }
    const docs = await db('GET', '/user_docs?select=k,json,v&user_id=eq.' + b.user_id + '&k=like.ev_*');
    for (const doc of docs) {
      let e; try { e = JSON.parse(doc.json); } catch { continue; }
      if (e.fsAuto === false || (e.fsSent || {})[tomorrow]) continue;
      const P = people(e, tomorrow).filter(p => /@/.test(p.email)); if (!P.length) continue;
      let ok = 0; const ko = [];
      for (const p of P) { try { await deliver(acc, { to: [p.email], subject: `[${e.nom}] Votre feuille de service — ${fd(tomorrow)}`, body: sheet(e, cfg, p, tomorrow) }); ok++; } catch (err) { ko.push(p.nom + ' : ' + err.message); } }
      if (ok) { // marque l'envoi dans l'événement (version +1 : les appareils récupèrent la mise à jour)
        e.fsSent = { ...(e.fsSent || {}), [tomorrow]: new Date().toLocaleString('sv', { timeZone: 'Europe/Paris' }).replace(' ', 'T').slice(0, 16) };
        (e.log ||= []).push(new Date().toLocaleString('fr-FR', { timeZone: 'Europe/Paris' }) + ' Feuilles de service envoyées automatiquement pour le ' + fd(tomorrow) + ' : ' + ok + ' personne(s)' + (ko.length ? ' · échecs : ' + ko.join(', ') : ''));
        await saveMerged(b.user_id, doc.k, x => { x.fsSent = e.fsSent; x.log = e.log; return x; }, doc);
      }
      report.push({ user: b.user_id, ev: e.nom, evId: e.id, jour: tomorrow, envoyees: ok, echecs: ko });
    }
    const sent = report.filter(r => r.user === b.user_id && r.envoyees);
    if (sent.length) await saveMerged(b.user_id, 'base', x => { x.cfg = x.cfg || {}; x.cfg.notifs = [...sent.map(r => ({ id: 'fs' + Math.random().toString(36).slice(2, 9), at: new Date().toISOString(), kind: 'service', t: r.envoyees + ' feuille(s) de service envoyée(s) automatiquement pour demain' + (r.echecs.length ? ' (' + r.echecs.length + ' échec(s))' : '') + ' · ' + r.ev, href: 'service', ev: r.evId, evNom: r.ev, read: false })), ...(x.cfg.notifs || [])].slice(0, 150); return x; });
  }
  return report;
}
module.exports = async (req, res) => { // déclenchement manuel protégé (tests) : POST /api/fsauto avec la clé INBOUND_SECRET
  if (!env('INBOUND_SECRET') || req.headers['x-playevent-key'] !== env('INBOUND_SECRET')) return send(res, 403, { error: 'Interdit' });
  try { const f = /[?&]force=1/.test(req.url || '') || (req.query && req.query.force === '1'); send(res, 200, { report: await run({ force: f }) }); } catch (e) { send(res, 500, { error: e.message }); }
};
module.exports.run = run;
