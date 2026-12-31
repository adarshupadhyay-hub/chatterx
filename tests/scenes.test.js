const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { sceneFor } = require('../scenes.js');
const handler = require('../api/chatbot.js');
const { privateKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' }
});

test('each page has its own background, orbit keeps its own', () => {
  const pages = ['chats', 'moments', 'discover', 'capsules', 'profile'].map(sceneFor);
  assert.strictEqual(new Set(pages).size, 5);
  assert.strictEqual(sceneFor('orbit'), null);
  assert.strictEqual(sceneFor(undefined), sceneFor('chats'));
});

async function ask(groq) {
  const real = global.fetch, sent = [];
  process.env.GROQ_API_KEY = 'x';
  process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify({ client_email: 'svc@test.iam.gserviceaccount.com', private_key: privateKey });
  global.fetch = async (url, options) => {
    if (url.includes('oauth2.googleapis.com/token')) return { ok: true, status: 200, json: async () => ({ access_token: 'admin-token', expires_in: 3600 }) };
    if (url.includes('identitytoolkit')) return { ok: true, json: async () => ({ users: [{ localId: 'u1' }] }) };
    if (url.includes('firestore.googleapis.com')) return options?.method === 'PATCH'
      ? { ok: true, status: 200, json: async () => ({}) }
      : { ok: false, status: 404, json: async () => ({}) };
    sent.push(JSON.parse(options.body));
    return groq(sent.length);
  };
  const out = {};
  const res = { setHeader() {}, status(code) { out.code = code; return { json: body => Object.assign(out, body), end() {} }; } };
  await handler({ method: 'POST', headers: { authorization: 'Bearer t' }, body: { mode: 'ask', text: 'hi' } }, res);
  global.fetch = real;
  return { out, sent };
}
const good = { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'yes' } }] }) };

test('questions use the stronger model and know the date and the app', async () => {
  const { out, sent } = await ask(() => good);
  assert.strictEqual(out.answer, 'yes');
  assert.strictEqual(sent[0].model, 'openai/gpt-oss-120b');
  assert.strictEqual(sent[0].reasoning_effort, 'medium');
  assert.match(sent[0].messages[0].content, /Orbit/);
  assert.ok(sent[0].messages[0].content.includes(String(new Date().getFullYear())));
});
test('falls back to the smaller model when the big one is at its limit', async () => {
  const { out, sent } = await ask(n => (n === 1 ? { ok: false, status: 429 } : good));
  assert.strictEqual(out.answer, 'yes');
  assert.strictEqual(sent[1].model, 'openai/gpt-oss-20b');
});
