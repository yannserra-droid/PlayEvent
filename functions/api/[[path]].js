// Cloudflare Pages Functions : sert les mêmes routes /api/* que sur Vercel, sans réécrire le serveur.
import '../_node.js';
import health from '../../api/health.js';
import account from '../../api/account.js';
import inbound from '../../api/inbound.js';
import mcp from '../../api/mcp.js';
import ai from '../../api/ai.js';
import vtc from '../../api/vtc.js';
import share from '../../api/share.js';
import push from '../../api/push.js';
import agent from '../../api/agent.js';
import tts from '../../api/tts.js';
import store from '../../api/store.js';
import ideas from '../../api/ideas.js';
import stt from '../../api/stt.js';
import log from '../../api/log.js';
import fsauto from '../../api/fsauto.js';
import gstart from '../../api/google/start.js';
import gcallback from '../../api/google/callback.js';
const ROUTES = { health, account, inbound, mcp, ai, vtc, share, push, agent, tts, store, ideas, stt, log, fsauto, 'google/start': gstart, 'google/callback': gcallback };
export async function onRequest({ request, env, params }) {
  globalThis.__bindings = env;
  globalThis.process = globalThis.process || {};
  process.env = { ...(process.env || {}), ...Object.fromEntries(Object.entries(env).filter(([, v]) => typeof v === 'string')) };
  const key = [].concat(params.path || []).join('/'), handler = ROUTES[key];
  if (!handler) return new Response(JSON.stringify({ error: 'Route inconnue' }), { status: 404, headers: { 'Content-Type': 'application/json' } });
  const url = new URL(request.url);
  const req = { method: request.method, url: url.pathname + url.search, query: Object.fromEntries(url.searchParams), headers: { host: url.host, ...Object.fromEntries([...request.headers].map(([k, v]) => [k.toLowerCase(), v])) }, body: ['GET', 'HEAD'].includes(request.method) ? '' : await request.text() };
  let status = 200; const headers = new Headers(), out = [];
  const res = { get statusCode() { return status; }, set statusCode(v) { status = v; }, setHeader: (k, v) => headers.set(k, v), end: d => { if (d != null) out.push(d); } };
  await handler(req, res);
  return new Response(out.join(''), { status, headers });
}
