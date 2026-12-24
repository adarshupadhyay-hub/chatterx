const test = require('node:test');
const assert = require('node:assert');
const handler = require('../api/turn.js');

const realFetch = global.fetch;
const json = (body, ok = true) => ({ ok, json: async () => body });

async function ask({ method = 'POST', token = 'good', env = true, relay = json({ iceServers: [{ urls: ['turn:x'] }] }) } = {}) {
  process.env.CF_TURN_KEY_ID = env ? 'key id' : '';
  process.env.CF_TURN_API_TOKEN = env ? 'secret' : '';
  const sent = [];
  global.fetch = async (url, init) => {
    sent.push([url, init]);
    if (url.includes('identitytoolkit')) return json({ users: JSON.parse(init.body).idToken === 'good' ? [{}] : [] });
    return relay;
  };
  const out = { sent };
  const response = {
    setHeader() {}, end() { return this; },
    status(code) { out.status = code; return this; }, json(body) { out.body = body; return this; }
  };
  await handler({ method, headers: token ? { authorization: 'Bearer ' + token } : {} }, response);
  global.fetch = realFetch;
  return out;
}

test('a signed-in user gets relay servers', async () => {
  const r = await ask();
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { iceServers: [{ urls: ['turn:x'] }] });
  const [url, init] = r.sent[1];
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
