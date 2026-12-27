/* Hands signed-in users short-lived TURN relay credentials (Vercel function). */
const FIREBASE_WEB_KEY = 'AIzaSyCzrz9vFZCg0tiiNWsRMCn5GRuiumlN9qY'; // public key, same as app.js

async function signedIn(token) {
  if (!token) return false;
  const reply = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${FIREBASE_WEB_KEY}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Referer: 'https://chatterx-nine.vercel.app/' }, body: JSON.stringify({ idToken: token })
  });
  return reply.ok && !!(await reply.json()).users?.length;
}

module.exports = async (request, response) => {
  response.setHeader('Access-Control-Allow-Origin', process.env.ALLOWED_ORIGIN || '*');
  response.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  response.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  response.setHeader('Cache-Control', 'no-store');
  const fail = (code, error) => response.status(code).json({ error });
  if (request.method === 'OPTIONS') return response.status(204).end();
  if (request.method !== 'POST') return fail(405, 'Use POST.');
  try {
    if (!(await signedIn(String(request.headers.authorization || '').replace(/^Bearer /, '')))) return fail(401, 'Please sign in again.');
    const { CF_TURN_KEY_ID: id, CF_TURN_API_TOKEN: token } = process.env;
    if (!id || !token) return fail(503, 'The call relay is not set up.');
    const reply = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(id)}/credentials/generate-ice-servers`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ ttl: 14400 })
    });
    if (!reply.ok) return fail(502, 'Could not reach the call relay.');
    return response.status(200).json({ iceServers: (await reply.json()).iceServers });
  } catch {
    return fail(502, 'Could not reach the call relay.');
  }
};
