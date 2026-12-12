// Cloudflare Workers (avec fichiers statiques) : /api/* passe par le serveur Event Slate, le reste sert public/.
import '../functions/_node.js';
import { onRequest } from '../functions/api/[[path]].js';
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      const path = url.pathname.slice(5).split('/').filter(Boolean);
      return onRequest({ request, env, params: { path } });
    }
    // Site vitrine : eventslate.io (et www) affiche /site/, l'application reste sur app.eventslate.io
    const host = url.hostname;
    if (host === 'www.eventslate.io') return Response.redirect('https://eventslate.io' + url.pathname + url.search, 301);
    if (host === 'eventslate.io' && !url.pathname.startsWith('/site/')) {
      const path = url.pathname === '/' || url.pathname === '/index.html' ? '/site/' : '/site' + url.pathname;
      return env.ASSETS.fetch(new Request(new URL(path + url.search, url), request));
    }
    return env.ASSETS.fetch(request);
  },
  // Cloudflare Email Routing : chaque e-mail reçu sur INBOUND_DOMAIN (ex. in.eventslate.io) est confié à /api/inbound.
  // Cloudflare Cron (toutes les heures) : envoi automatique des feuilles de service la veille, à l'heure choisie.
  async scheduled(event, env, ctx) {
    const request = new Request('https://app.eventslate.io/api/fsauto', { method: 'POST', headers: { 'x-playevent-key': env.INBOUND_SECRET || '' } });
    ctx.waitUntil(onRequest({ request, env, params: { path: ['fsauto'] } }).then(async r => console.log('fsauto', r.status, (await r.text()).slice(0, 500))));
  },
  async email(message, env) {
    const buf = new Uint8Array(await new Response(message.raw).arrayBuffer());
    if (buf.length > 20e6) { message.setReject && message.setReject('Message trop volumineux (20 Mo max)'); return; }
    let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    // Adresse publique des demandes d'évolution (tickets@, idees@) : copie vers la boîte du développeur, puis enregistrement de l'idée.
    if (/^(tickets|idees|support)@/i.test(message.to)) {
      if (env.IDEAS_TO) { try { await message.forward(env.IDEAS_TO); } catch (e) { console.log('forward', e.message); } }
      const rq = new Request('https://app.eventslate.io/api/ideas', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-playevent-key': env.INBOUND_SECRET || '' }, body: JSON.stringify({ raw: btoa(bin) }) });
      const ri = await onRequest({ request: rq, env, params: { path: ['ideas'] } }); if (ri.status >= 400) console.log('ideas', ri.status, await ri.text());
      return;
    }
    const request = new Request('https://app.eventslate.io/api/inbound', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-playevent-key': env.INBOUND_SECRET || '' }, body: JSON.stringify({ raw: btoa(bin), to: message.to }) });
    const r = await onRequest({ request, env, params: { path: ['inbound'] } });
    if (r.status >= 400) console.log('inbound', r.status, await r.text());
  }
};
