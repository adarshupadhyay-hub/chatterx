/* Hands signed-in users short-lived TURN relay credentials (Vercel function). */
const { userOf, countUse, waitText, cors, appCheckProblem } = require('./_limit.js');
const LIMIT = 30; // relay requests for one person in 10 minutes

module.exports = async (request, response) => {
  const fail = (code, error) => response.status(code).json({ error });
  response.setHeader('Cache-Control', 'no-store');
  if (!cors(request, response)) return fail(403, 'This site is not allowed.');
  if (request.method === 'OPTIONS') return response.status(204).end();
  if (request.method !== 'POST') return fail(405, 'Use POST.');
  try {
    const token = String(request.headers.authorization || '').replace(/^Bearer /, '');
    const uid = await userOf(token);
    if (!uid) return fail(401, 'Please sign in again.');
    const appProblem = await appCheckProblem(request);
    if (appProblem) return fail(appProblem.code, appProblem.message);
    const allowance = await countUse(uid, 'turn', LIMIT);
    if (allowance.unavailable) return fail(503, 'The call relay is not set up.');
    if (!allowance.ok) {
      response.setHeader('Retry-After', String(allowance.retryAfter));
      return fail(429, `Too many call requests. Try again in ${waitText(allowance.retryAfter)}.`);
    }
    const { CF_TURN_KEY_ID: id, CF_TURN_API_TOKEN: relayToken } = process.env;
    if (!id || !relayToken) return fail(503, 'The call relay is not set up.');
    const reply = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(id)}/credentials/generate-ice-servers`, {
      method: 'POST', headers: { Authorization: `Bearer ${relayToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ ttl: 14400 })
    });
    if (!reply.ok) return fail(502, 'Could not reach the call relay.');
    return response.status(200).json({ iceServers: (await reply.json()).iceServers });
  } catch {
    return fail(502, 'Could not reach the call relay.');
  }
};
