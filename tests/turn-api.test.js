const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const handler = require('../api/turn.js');

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' }
});
const jwk = { ...crypto.createPublicKey(publicKey).export({ format: 'jwk' }), kid: 'test-kid', alg: 'RS256', use: 'sig' };
const APP_ID = '1:24642571736:web:6a5e711486f989caf5f6ad';
function appCheckToken({ sub = APP_ID } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const head = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'test-kid' })).toString('base64url');
  const body = Buffer.from(JSON.stringify({ iss: 'https://firebaseappcheck.googleapis.com/24642571736', aud: ['projects/what-s-up-a0b7f'], sub, iat: now, exp: now + 300 })).toString('base64url');
  return head + '.' + body + '.' + crypto.sign('RSA-SHA256', Buffer.from(head + '.' + body), privateKey).toString('base64url');
}
const serviceAccount = JSON.stringify({ client_email: 'svc@test.iam.gserviceaccount.com', private_key: privateKey });

const realFetch = global.fetch;
const json = (body, ok = true, status = ok ? 200 : 400) => ({ ok, status, json: async () => body });

async function ask({ method = 'POST', token = 'good', env = true, relay = json({ iceServers: [{ urls: ['turn:x'] }] }), used = 0, headers = {}, serverKey = serviceAccount } = {}) {
  process.env.CF_TURN_KEY_ID = env ? 'key id' : '';
  process.env.CF_TURN_API_TOKEN = env ? 'secret' : '';
  process.env.FIREBASE_SERVICE_ACCOUNT = serverKey;
  const sent = [];
  global.fetch = async (url, init) => {
    sent.push([url, init]);
    if (url.includes('firebaseappcheck.googleapis.com/v1/jwks')) return json({ keys: [jwk] });
    if (url.includes('oauth2.googleapis.com/token')) return json({ access_token: 'admin-token', expires_in: 3600 });
    if (url.includes('identitytoolkit')) return json({ users: JSON.parse(init.body).idToken === 'good' ? [{ localId: 'u1' }] : [] });
    if (url.includes('firestore.googleapis.com')) {
      if ((init?.method || 'GET') === 'GET') {
        if (!used) return json({}, false, 404);
        return json({ updateTime: 't1', fields: { turn: { mapValue: { fields: { start: { integerValue: String(Date.now()) }, count: { integerValue: String(used) } } } } } });
      }
      return json({});
    }
    return relay;
  };
  const out = { sent, headers: {} };
  const response = {
    setHeader(k, v) { out.headers[k] = v; }, end() { return this; },
    status(code) { out.status = code; return this; }, json(body) { out.body = body; return this; }
  };
  await handler({ method, headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), 'x-firebase-appcheck': appCheckToken(), ...headers } }, response);
  global.fetch = realFetch;
  return out;
}

test('a signed-in user gets relay servers', async () => {
  const r = await ask();
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { iceServers: [{ urls: ['turn:x'] }] });
  const [url, init] = r.sent.find(([u]) => u.includes('rtc.live.cloudflare.com'));
  assert.equal(url, 'https://rtc.live.cloudflare.com/v1/turn/keys/key%20id/credentials/generate-ice-servers');
  assert.equal(init.headers.Authorization, 'Bearer secret');
});
test('strangers, wrong methods, missing keys and relay errors are refused', async () => {
  assert.equal((await ask({ token: '' })).status, 401);
  assert.equal((await ask({ token: 'bad' })).status, 401);
  assert.equal((await ask({ method: 'GET' })).status, 405);
  assert.equal((await ask({ method: 'OPTIONS' })).status, 204);
  assert.equal((await ask({ env: false })).status, 503);
  assert.equal((await ask({ relay: json({}, false) })).status, 502);
});
test('a call relay request without a good App Check token is refused', async () => {
  const bad = await ask({ headers: { 'x-firebase-appcheck': appCheckToken({ sub: '1:1:web:other' }) } });
  assert.equal(bad.status, 401);
  assert.ok(!bad.sent.some(([u]) => u.includes('rtc.live.cloudflare.com')));
});
test('turn requests are rate limited and other sites are blocked', async () => {
  assert.equal((await ask({ used: 30 })).status, 429);
  assert.equal((await ask({ headers: { origin: 'https://evil.example' } })).status, 403);
  assert.equal((await ask({ headers: { origin: 'https://chatterx-nine.vercel.app' } })).status, 200);
});
test('a missing server key refuses relay credentials', async () => {
  const r = await ask({ serverKey: '' });
  assert.equal(r.status, 503);
  assert.ok(!r.sent.some(([u]) => u.includes('rtc.live.cloudflare.com')));
});
