// Worker Cloudflare (gratuit) : Email Routing → « catch-all » du domaine de réception → ce Worker.
// Il transmet chaque e-mail brut à PlayEvent. Variables du Worker : PLAYEVENT_URL, INBOUND_SECRET.
export default {
  async email(message, env) {
    const buf = new Uint8Array(await new Response(message.raw).arrayBuffer());
    let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    const r = await fetch(env.PLAYEVENT_URL + '/api/inbound', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-PlayEvent-Key': env.INBOUND_SECRET }, body: JSON.stringify({ to: message.to, from: message.from, raw: btoa(bin) }) });
    if (!r.ok) message.setReject('PlayEvent indisponible, réessayez plus tard');
  }
};
