const { env, send } = require('./_lib');
const { available } = require('./_ai');
module.exports = (req, res) => send(res, 200, { ok: true, playevent: 1, auth: { url: env('SUPABASE_URL') || null, key: env('SUPABASE_PUBLISHABLE_KEY') || null }, inboundDomain: env('INBOUND_DOMAIN') || null, google: !!env('GOOGLE_CLIENT_ID'), ai: available().length > 0, aiProviders: available(), aiDefault: env('AI_PROVIDER') || (available()[0] || {}).id || null, outbound: !!env('RESEND_API_KEY'), tts: !!env('MISTRAL_API_KEY'), push: env('VAPID_PUBLIC') && env('VAPID_PRIVATE') ? env('VAPID_PUBLIC') : null });
