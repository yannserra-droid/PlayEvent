// Passerelle « Gmail » de la version hébergée : mêmes outils et mêmes réponses que le connecteur Claude,
// alimentés par Gmail (si connecté) et par les e-mails transférés vers l'adresse Event Slate.
const { env, db, send, readBody, accountFromReq, gapi, parseRaw, decWords } = require('./_lib');
const b64u = s => Buffer.from(s, 'utf8').toString('base64url');
const hdr = (m, n) => (m.payload?.headers || []).find(h => h.name.toLowerCase() === n)?.value || '';
function gText(p) { if (!p) return ''; if (p.mimeType === 'text/plain' && p.body?.data) return Buffer.from(p.body.data, 'base64url').toString('utf8'); for (const c of p.parts || []) { const t = gText(c); if (t) return t; } return ''; }
function gAtt(p, out = []) { if (!p) return out; if (p.filename) out.push({ filename: p.filename, mimeType: p.mimeType }); (p.parts || []).forEach(c => gAtt(c, out)); return out; }
const gMsg = m => ({ id: m.id, threadId: m.threadId, subject: hdr(m, 'subject'), sender: hdr(m, 'from'), to: hdr(m, 'to'), date: new Date(+m.internalDate).toISOString(), snippet: m.snippet, plaintextBody: gText(m.payload) || m.snippet, attachments: gAtt(m.payload), labelIds: m.labelIds });
const pMsg = r => ({ id: 'pe_' + r.id, threadId: 'pe_' + r.id, subject: r.subject, sender: r.sender, to: r.recipient, date: r.date, snippet: r.snippet, plaintextBody: r.body_text, attachments: r.attachments || [], source: 'transfert' });

// Filtre approximatif de la syntaxe de recherche Gmail pour les e-mails transférés
function filterInbound(rows, q) {
  q = String(q || ''); const days = +(/newer_than:(\d+)d/.exec(q) || [])[1] || 0, who = [...q.matchAll(/(?:from|to):(\S+)/g)].map(x => x[1].toLowerCase()), att = /has:attachment/.test(q);
  const phrases = [...q.matchAll(/"([^"]+)"/g)].map(x => x[1].toLowerCase());
  const words = q.replace(/"[^"]*"/g, ' ').replace(/-?\w+:\S+|\bOR\b|[()]/g, ' ').trim().toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter(r => (!phrases.length || phrases.some(p => (r.subject + ' ' + r.body_text).toLowerCase().includes(p))) && (!days || Date.parse(r.date) > Date.now() - days * 864e5) && (!who.length || who.some(w => (r.sender + ' ' + r.recipient).toLowerCase().includes(w))) && (!att || (r.attachments || []).length) && words.every(w => (r.subject + ' ' + r.sender + ' ' + r.body_text).toLowerCase().includes(w)));
}
const inbound = (a, extra = '') => db('GET', '/inbound_emails?select=id,message_id,sender,recipient,subject,date,snippet,body_text,attachments&account_id=eq.' + a.id + extra + '&order=date.desc&limit=200');
async function oneInbound(a, id, raw) { const r = (await db('GET', '/inbound_emails?select=*&account_id=eq.' + a.id + '&id=eq.' + encodeURIComponent(String(id).replace(/^pe_/, ''))))[0]; if (!r) throw new Error('Message introuvable'); return r; }

function mime({ from, to, cc, subject, body, attachments = [], inReplyTo, replyTo }) {
  const B = 'pe' + Date.now().toString(36), list = v => (Array.isArray(v) ? v : [v]).filter(Boolean).join(', ');
  const H = [from && `From: ${from}`, `To: ${list(to)}`, cc && cc.length && `Cc: ${list(cc)}`, replyTo && `Reply-To: ${replyTo}`, `Subject: =?UTF-8?B?${Buffer.from(subject || '').toString('base64')}?=`, inReplyTo && `In-Reply-To: <${inReplyTo}>`, inReplyTo && `References: <${inReplyTo}>`, 'MIME-Version: 1.0', `Content-Type: multipart/mixed; boundary="${B}"`].filter(Boolean);
  const parts = [`--${B}\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${Buffer.from(body || '').toString('base64')}`, ...attachments.map(x => `--${B}\r\nContent-Type: ${x.mimeType || 'application/octet-stream'}; name="${x.filename}"\r\nContent-Disposition: attachment; filename="${x.filename}"\r\nContent-Transfer-Encoding: base64\r\n\r\n${x.content}`)];
  return H.join('\r\n') + '\r\n\r\n' + parts.join('\r\n') + `\r\n--${B}--\r\n`;
}
async function deliver(a, m, threadId) {
  if (a.google_refresh) { const r = await gapi(a, 'messages/send', { method: 'POST', body: JSON.stringify({ raw: b64u(mime(m)), threadId }) }); return { id: r.id, threadId: r.threadId }; }
  if (env('BREVO_API_KEY')) {
    const to = [].concat(m.to).filter(Boolean).map(email => ({ email })), cc = [].concat(m.cc || []).filter(Boolean).map(email => ({ email }));
    const r = await fetch('https://api.brevo.com/v3/smtp/email', { method: 'POST', headers: { 'api-key': env('BREVO_API_KEY'), 'Content-Type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ sender: { name: `${a.nom} via Event Slate`, email: a.alias }, to, cc: cc.length ? cc : undefined, replyTo: { email: a.email || a.alias, name: a.nom }, subject: m.subject, textContent: m.body || ' ', headers: m.inReplyTo ? { 'In-Reply-To': '<' + m.inReplyTo + '>' } : undefined, attachment: (m.attachments || []).length ? m.attachments.map(x => ({ name: x.filename, content: x.content })) : undefined }) });
    const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error('Envoi : ' + (j.message || r.status)); return { id: j.messageId };
  }
  if (!env('RESEND_API_KEY')) throw new Error('Envoi impossible : connectez Gmail dans Réglages → Messagerie.');
  const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + env('RESEND_API_KEY'), 'Content-Type': 'application/json' }, body: JSON.stringify({ from: `${a.nom} via Event Slate <${a.alias}>`, to: [].concat(m.to), cc: m.cc, reply_to: a.email || a.alias, subject: m.subject, text: m.body, headers: m.inReplyTo ? { 'In-Reply-To': '<' + m.inReplyTo + '>' } : undefined, attachments: (m.attachments || []).map(x => ({ filename: x.filename, content: x.content })) }) });
  const j = await r.json(); if (!r.ok) throw new Error('Envoi : ' + (j.message || r.status)); return { id: j.id };
}
async function original(a, id) {
  if (String(id).startsWith('pe_')) { const r = await oneInbound(a, id); const reply = (/<([^>]+)>/.exec(r.sender) || [, r.sender])[1]; return { subject: r.subject, from: reply, messageId: r.message_id, text: r.body_text, date: r.date, sender: r.sender }; }
  const m = await gapi(a, 'messages/' + id + '?format=full'); return { subject: hdr(m, 'subject'), from: hdr(m, 'reply-to') || hdr(m, 'from'), messageId: hdr(m, 'message-id').replace(/[<>]/g, ''), text: gText(m.payload), threadId: m.threadId, date: hdr(m, 'date'), sender: hdr(m, 'from') };
}

const T = {
  async search_threads(a, i) {
    const n = Math.min(+i.pageSize || 25, 50), out = [], seen = new Set();
    if (a.google_refresh) {
      const l = await gapi(a, 'threads?maxResults=' + n + '&q=' + encodeURIComponent(i.query || ''));
      const th = await Promise.all((l.threads || []).map(t => gapi(a, 'threads/' + t.id + '?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date&metadataHeaders=Message-ID')));
      th.forEach(t => { (t.messages || []).forEach(m => seen.add(hdr(m, 'message-id').replace(/[<>]/g, ''))); const m = t.messages?.[t.messages.length - 1] || {}; out.push({ id: t.id, date: new Date(+m.internalDate).toISOString(), messages: i.view === 'THREAD_VIEW_IDS_ONLY' ? undefined : [{ id: m.id, subject: hdr(t.messages[0], 'subject'), sender: hdr(m, 'from'), date: new Date(+m.internalDate).toISOString(), snippet: m.snippet }] }); });
    }
    filterInbound(await inbound(a), i.query).filter(r => !r.message_id || !seen.has(r.message_id)).forEach(r => out.push({ id: 'pe_' + r.id, date: r.date, messages: i.view === 'THREAD_VIEW_IDS_ONLY' ? undefined : [{ id: 'pe_' + r.id, subject: r.subject, sender: r.sender, date: r.date, snippet: r.snippet }] }));
    out.sort((x, y) => Date.parse(y.date) - Date.parse(x.date));
    return { threads: out.slice(0, n) };
  },
  async get_thread(a, i) {
    if (String(i.threadId).startsWith('pe_')) return { id: i.threadId, messages: [pMsg(await oneInbound(a, i.threadId))] };
    const t = await gapi(a, 'threads/' + i.threadId + '?format=full'); return { id: t.id, messages: (t.messages || []).map(gMsg) };
  },
  async get_message(a, i) {
    if (String(i.messageId).startsWith('pe_')) { const r = await oneInbound(a, i.messageId); return i.messageFormat === 'RAW' ? { id: i.messageId, raw: r.raw_b64 } : pMsg(r); }
    if (i.messageFormat === 'RAW') { const m = await gapi(a, 'messages/' + i.messageId + '?format=raw'); return { id: m.id, raw: m.raw }; }
    return gMsg(await gapi(a, 'messages/' + i.messageId + '?format=full'));
  },
  async send_message(a, i) { return deliver(a, { to: i.to, cc: i.cc, subject: i.subject, body: i.body, attachments: i.attachments }); },
  async reply(a, i) { const o = await original(a, i.messageId); return deliver(a, { to: i.to && i.to.length ? i.to : [o.from], cc: i.cc, subject: /^re\s*:/i.test(o.subject) ? o.subject : 'Re: ' + o.subject, body: i.body + `\n\nLe ${o.date}, ${o.sender} a écrit :\n` + String(o.text || '').split('\n').map(l => '> ' + l).join('\n'), inReplyTo: o.messageId }, o.threadId); },
  async forward(a, i) { const o = await original(a, i.messageId); return deliver(a, { to: i.to, subject: 'Tr: ' + o.subject, body: (i.forwardText || '') + `\n\n---------- Message transféré ----------\nDe : ${o.sender}\nDate : ${o.date}\nObjet : ${o.subject}\n\n${o.text}` }); },
  async create_draft(a, i) {
    if (!a.google_refresh) throw new Error('Les brouillons nécessitent Gmail connecté (Réglages → Messagerie).');
    let threadId, inReplyTo; if (i.replyToMessageId) { const o = await original(a, i.replyToMessageId); threadId = o.threadId; inReplyTo = o.messageId; }
    const r = await gapi(a, 'drafts', { method: 'POST', body: JSON.stringify({ message: { raw: b64u(mime({ to: i.to, cc: i.cc, subject: i.subject, body: i.body, attachments: i.attachments, inReplyTo })), threadId } }) }); return { id: r.id };
  }
};
module.exports = async (req, res) => {
  try {
    const a = await accountFromReq(req); if (!a) return send(res, 401, { code: 'server_not_connected', error: 'Connectez votre messagerie dans Réglages → Messagerie.' });
    const b = await readBody(req);
    if (b.server !== 'Gmail' || !T[b.tool]) return send(res, 400, { code: 'blocked_by_policy', error: 'Outil non disponible dans la version hébergée' });
    send(res, 200, { payload: await T[b.tool](a, b.input || {}) });
  } catch (e) { send(res, e.code === 'needs_reauth' || e.code === 'mfa_required' ? 401 : 500, { code: e.code, error: e.message }); }
};
module.exports.deliver = deliver;
