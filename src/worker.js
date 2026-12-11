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
  }
};
