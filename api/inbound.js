// Réception des e-mails transférés vers prenom.nom.xxxx@INBOUND_DOMAIN.
// Accepte : webhook « Inbound » de Postmark (JSON) ou { raw: <MIME en base64>, to } envoyé par le Worker Cloudflare fourni.
const { env, db, send, readBody, parseRaw } = require('./_lib');
const { notify } = require('./_push');
const b64 = s => Buffer.from(s, 'utf8').toString('base64');
function rawFromPostmark(p) {
  const B = 'pe' + Date.now().toString(36), H = [`From: ${p.From}`, `To: ${p.To}`, `Subject: =?UTF-8?B?${b64(p.Subject || '')}?=`, `Date: ${p.Date || new Date().toUTCString()}`, `Message-ID: <${(p.Headers || []).find(h => /^message-id$/i.test(h.Name))?.Value?.replace(/[<>]/g, '') || p.MessageID}>`, 'MIME-Version: 1.0', `Content-Type: multipart/mixed; boundary="${B}"`];
  const parts = [`--${B}\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${b64(p.TextBody || '')}`];
  if (p.HtmlBody) parts.push(`--${B}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${b64(p.HtmlBody)}`);
  (p.Attachments || []).forEach(a => parts.push(`--${B}\r\nContent-Type: ${a.ContentType}; name="${a.Name}"\r\nContent-Disposition: attachment; filename="${a.Name}"\r\nContent-Transfer-Encoding: base64\r\n\r\n${a.Content}`));
  return H.join('\r\n') + '\r\n\r\n' + parts.join('\r\n') + `\r\n--${B}--\r\n`;
}
module.exports = async (req, res) => {
  try {
    const k = (req.query && req.query.key) || req.headers['x-playevent-key'];
    if (!env('INBOUND_SECRET') || k !== env('INBOUND_SECRET')) return send(res, 403, { error: 'clé invalide' });
    const p = await readBody(req);
    let raw, rcpts;
    if (p.raw) { raw = Buffer.from(p.raw, 'base64').toString('binary'); rcpts = [p.to]; }
    else if (p.From) { raw = rawFromPostmark(p); rcpts = [p.OriginalRecipient, ...(p.ToFull || []).map(x => x.Email), ...(p.CcFull || []).map(x => x.Email), p.To]; }
    else return send(res, 400, { error: 'format non reconnu' });
    const dom = env('INBOUND_DOMAIN').toLowerCase(), addr = rcpts.join(' ').toLowerCase().match(new RegExp('[a-z0-9._+-]+@' + dom.replace(/\./g, '\\.'), 'g')) || [];
    if (!addr.length) return send(res, 200, { ignored: 'destinataire inconnu' });
    const acc = (await db('GET', '/accounts?select=id&alias=in.(' + addr.map(a => '"' + a + '"').join(',') + ')'))[0];
    if (!acc) return send(res, 200, { ignored: 'adresse non attribuée' });
    if (raw.length > 20e6) return send(res, 200, { ignored: 'message trop volumineux (20 Mo max)' });
    const m = parseRaw(raw);
    await db('POST', '/inbound_emails?on_conflict=account_id,message_id', { account_id: acc.id, message_id: m.messageId || null, in_reply_to: m.inReplyTo || null, sender: m.from, recipient: m.to, subject: m.subject, date: m.date, snippet: m.text.replace(/\s+/g, ' ').slice(0, 200), body_text: m.text.slice(0, 60000), attachments: m.att, raw_b64: Buffer.from(raw, 'binary').toString('base64') }, { Prefer: 'resolution=ignore-duplicates' });
    await notify(acc.id, { title: 'Nouvel e-mail — ' + (m.from.replace(/<.*>/, '').trim() || 'Event Slate'), body: m.subject || m.text.slice(0, 120), url: '/#messages', tag: 'mail' });
    send(res, 200, { ok: true });
  } catch (e) { send(res, 500, { error: e.message }); }
};
