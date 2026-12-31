const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const handler = require('../api/suggest.js');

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

function res() {
  return { code: 200, headers: {}, body: undefined,
    setHeader(k, v) { this.headers[k] = v; }, status(c) { this.code = c; return this; },
    json(b) { this.body = b; return this; }, end() { return this; } };
}
let sent, store;
function fake({ auth = 200, groq = 200, content = 'Sure!\nSounds good\nMaybe later', used = 0, plus = false } = {}) {
  sent = null;
  store = used ? { suggest: { start: Date.now(), count: used } } : {};
  global.fetch = async (url, options) => {
    if (url.includes('firebaseappcheck.googleapis.com/v1/jwks')) return { ok: true, status: 200, json: async () => ({ keys: [jwk] }) };
    if (url.includes('oauth2.googleapis.com/token')) return { ok: true, status: 200, json: async () => ({ access_token: 'admin-token', expires_in: 3600 }) };
    if (url.includes('identitytoolkit')) return { ok: auth === 200, status: auth, json: async () => ({ users: [{ localId: 'u1' }] }) };
    if (url.includes('firestore.googleapis.com')) {
      if (url.includes('/documents/billing/u1')) return plus
        ? { ok: true, status: 200, json: async () => ({ fields: { plan: { stringValue: 'plus' }, until: { timestampValue: new Date(Date.now() + 3600e3).toISOString() } } }) }
        : { ok: false, status: 404, json: async () => ({}) };
      const feature = (url.match(/fieldPaths=(\w+)/) || [])[1];
      if (options?.method === 'PATCH') {
        const fields = JSON.parse(options.body).fields[feature].mapValue.fields;
        store[feature] = { start: Number(fields.start.integerValue), count: Number(fields.count.integerValue) };
        return { ok: true, status: 200, json: async () => ({}) };
      }
      const row = store.suggest;
      if (!row) return { ok: false, status: 404, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => ({ updateTime: 't1', fields: { suggest: { mapValue: { fields: {
        start: { integerValue: String(row.start) }, count: { integerValue: String(row.count) } } } } } }) };
    }
    sent = JSON.parse(options.body);
    return { ok: groq === 200, status: groq, json: async () => ({ choices: [{ message: { content } }] }) };
  };
}
const msg = [{ mine: false, text: 'Lunch today?' }];
async function call({ method = 'POST', token = 't', body = { messages: msg }, headers = {} } = {}) {
  const r = res();
  await handler({ method, headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), 'x-firebase-appcheck': appCheckToken(), ...headers }, body }, r);
  return r;
}
test.beforeEach(() => { process.env.GROQ_API_KEY = 'k'; process.env.FIREBASE_SERVICE_ACCOUNT = serviceAccount; fake(); });

test('preflight and method', async () => {
  assert.equal((await call({ method: 'OPTIONS' })).code, 204);
  assert.equal((await call({ method: 'GET' })).code, 405);
});
test('requires a valid sign-in', async () => {
  assert.equal((await call({ token: '' })).code, 401);
  fake({ auth: 400 });
  assert.equal((await call()).code, 401);
  assert.equal(sent, null);
});
test('requires a valid App Check token', async () => {
  assert.equal((await call({ headers: { 'x-firebase-appcheck': '' } })).code, 401);
  assert.equal((await call({ headers: { 'x-firebase-appcheck': appCheckToken({ sub: '1:1:web:other' }) } })).code, 401);
  assert.equal(sent, null);
});
test('rejects empty or junk messages', async () => {
  assert.equal((await call({ body: { messages: [] } })).code, 400);
  assert.equal((await call({ body: { messages: [null, { text: 5 }, { text: '  ' }] } })).code, 400);
  assert.equal((await call({ body: null })).code, 400);
});
test('only our site may call, and big bodies are refused', async () => {
  assert.equal((await call({ headers: { origin: 'https://evil.example' } })).code, 403);
  assert.equal(sent, null);
  assert.equal((await call({ body: { messages: [{ mine: false, text: 'x'.repeat(40 * 1024) }] } })).code, 400);
});
test('sends only the last 10, each cut to 500 characters', async () => {
  const messages = Array.from({ length: 14 }, (_, i) => ({ mine: false, text: `m${i} ` + 'x'.repeat(900) }));
  await call({ body: { messages } });
  const lines = sent.messages[1].content.split('\n');
  assert.equal(lines.length, 10);
  assert.ok(lines[0].startsWith('Friend: m4 '));
  assert.equal(lines[0].length, 'Friend: '.length + 500);
});
test('stops one person after 20 asks in 10 minutes, and counts each ask', async () => {
  await call();
  assert.ok(sent);
  fake({ used: 20 });
  assert.equal((await call()).code, 429);
  assert.equal(sent, null);
});
test('ChatterX Plus members get more suggestion sets', async () => {
  fake({ used: 20 });
  assert.equal((await call()).code, 429);
  fake({ used: 20, plus: true });
  assert.equal((await call()).code, 200);
  fake({ used: 100, plus: true });
  const r = await call();
  assert.equal(r.code, 429);
  assert.match(r.body.error, /Plus/);
});
test('a missing server key refuses use', async () => {
  delete process.env.FIREBASE_SERVICE_ACCOUNT;
  assert.equal((await call()).code, 503);
  assert.equal(sent, null);
});
test('passes on the limit, reports a missing key', async () => {
  fake({ groq: 429 });
  assert.equal((await call()).code, 429);
  delete process.env.GROQ_API_KEY;
  assert.equal((await call()).code, 500);
});
test('returns at most 3 clean suggestions', async () => {
  fake({ content: 'Here are some replies:\n1. "Yes!"\n2) Not today\n- Maybe\n4. Extra' });
  assert.deepEqual((await call()).body.suggestions, ['Yes!', 'Not today', 'Maybe']);
});
test('keeps replies that start with a number or symbol', async () => {
  fake({ content: '7.30 works for me\n-5 here, freezing!\n*hugs* miss you' });
  assert.deepEqual((await call()).body.suggestions, ['7.30 works for me', '-5 here, freezing!', '*hugs* miss you']);
});
