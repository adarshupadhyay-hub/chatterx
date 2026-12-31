const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const billing = require('../api/billing.js');
const webhook = require('../api/razorpay-webhook.js');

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
const json = (body, ok = true, status = ok ? 200 : 400) => ({ ok, status, json: async () => body });
const res = () => ({ code: 200, headers: {}, body: undefined,
  setHeader(k, v) { this.headers[k] = v; }, status(c) { this.code = c; return this; },
  json(b) { this.body = b; return this; }, end() { return this; } });

function env() {
  process.env.FIREBASE_SERVICE_ACCOUNT = serviceAccount;
  process.env.RAZORPAY_KEY_ID = 'rzp_test';
  process.env.RAZORPAY_KEY_SECRET = 'secret';
  process.env.RAZORPAY_PLAN_ID = 'plan_49';
  process.env.RAZORPAY_WEBHOOK_SECRET = 'whsec';
}

/* ---------- starting a payment ---------- */
async function start({ action = 'subscribe', method = 'POST', token = 't', planActive = false, used = 0, razorpay = json({ id: 'sub_1', short_url: 'https://rzp.io/i/abc' }), envOn = true, headers = {} } = {}) {
  if (envOn) env(); else { delete process.env.RAZORPAY_KEY_ID; }
  const sent = [];
  global.fetch = async (url, init) => {
    sent.push([url, init]);
    if (url.includes('firebaseappcheck.googleapis.com/v1/jwks')) return json({ keys: [jwk] });
    if (url.includes('oauth2.googleapis.com/token')) return json({ access_token: 'admin-token', expires_in: 3600 });
    if (url.includes('identitytoolkit')) return json({ users: token === 't' ? [{ localId: 'u1' }] : [] });
    if (url.includes('firestore.googleapis.com')) {
      if (url.includes('/documents/billing/u1')) return planActive
        ? json({ fields: { plan: { stringValue: 'plus' }, until: { timestampValue: new Date(Date.now() + 3600e3).toISOString() } } })
        : json({}, false, 404);
      if (url.includes('/documents/aiUsage/u1')) {
        if ((init?.method || 'GET') === 'GET') return used
          ? json({ updateTime: 't1', fields: { billing: { mapValue: { fields: { start: { integerValue: String(Date.now()) }, count: { integerValue: String(used) } } } } } })
          : json({}, false, 404);
        return json({});
      }
      return json({}, false, 404);
    }
    if (url === 'https://api.razorpay.com/v1/subscriptions') return razorpay;
    throw new Error('Unexpected fetch ' + url);
  };
  const r = res();
  await billing({ method, headers: { authorization: 'Bearer ' + token, 'x-firebase-appcheck': appCheckToken(), ...headers }, body: { action } }, r);
  return { r, sent };
}

test('billing: method, sign-in, App Check and same-site checks', async () => {
  assert.equal((await start({ method: 'OPTIONS' })).r.code, 204);
  assert.equal((await start({ method: 'GET' })).r.code, 405);
  assert.equal((await start({ token: '' })).r.code, 401);
  assert.equal((await start({ headers: { 'x-firebase-appcheck': '' } })).r.code, 401);
  assert.equal((await start({ headers: { origin: 'https://evil.example' } })).r.code, 403);
  const bad = await start({ action: 'give-me-plus' });
  assert.equal(bad.r.code, 400);
  assert.ok(!bad.sent.some(([u]) => u.includes('razorpay')));
});

test('billing: needs Razorpay keys', async () => {
  const { r, sent } = await start({ envOn: false });
  assert.equal(r.code, 503);
  assert.match(r.body.error, /not set up/i);
  assert.ok(!sent.some(([u]) => u.includes('razorpay')));
});

test('billing: starts a monthly subscription for this user and returns the payment page', async () => {
  const { r, sent } = await start();
  assert.equal(r.code, 200);
  assert.deepEqual(r.body, { url: 'https://rzp.io/i/abc' });
  const [, init] = sent.find(([u]) => u === 'https://api.razorpay.com/v1/subscriptions');
  assert.equal(init.method, 'POST');
  assert.equal(init.headers.Authorization, 'Basic ' + Buffer.from('rzp_test:secret').toString('base64'));
  assert.deepEqual(JSON.parse(init.body), { plan_id: 'plan_49', total_count: 120, quantity: 1, customer_notify: 1, notes: { uid: 'u1' } });
});

test('billing: an active member is not charged again, and payment errors are reported', async () => {
  const active = await start({ planActive: true });
  assert.deepEqual(active.r.body, { alreadyPlus: true });
  assert.ok(!active.sent.some(([u]) => u.includes('razorpay')));
  const failed = await start({ razorpay: json({}, false, 500) });
  assert.equal(failed.r.code, 502);
  const noUrl = await start({ razorpay: json({ id: 'sub_1' }) });
  assert.equal(noUrl.r.code, 502);
  assert.equal((await start({ used: 10 })).r.code, 429);
});

/* ---------- Razorpay webhook ---------- */
const sign = raw => crypto.createHmac('sha256', 'whsec').update(raw).digest('hex');

async function hook(event, { signature, subscription = { id: 'sub_1', status: 'active', current_end: Math.floor(Date.now() / 1000) + 30 * 86400, notes: { uid: 'u1' } }, envOn = true, raw = false } = {}) {
  if (envOn) env(); else { delete process.env.RAZORPAY_WEBHOOK_SECRET; }
  const text = JSON.stringify(event);
  const patches = [];
  global.fetch = async (url, init) => {
    if (url.includes('oauth2.googleapis.com/token')) return json({ access_token: 'admin-token', expires_in: 3600 });
    if (url === 'https://api.razorpay.com/v1/subscriptions/sub_1') return subscription === null ? json({}, false, 404) : json(subscription);
    if (url.includes('firestore.googleapis.com') && init?.method === 'PATCH') {
      patches.push([decodeURIComponent(url), JSON.parse(init.body)]);
      return json({});
    }
    throw new Error('Unexpected fetch ' + url);
  };
  const r = res();
  await webhook({ method: 'POST', headers: { 'x-razorpay-signature': signature ?? sign(text) }, body: raw ? text : event }, r);
  return { r, patches };
}
const event = { event: 'subscription.activated', payload: { subscription: { entity: { id: 'sub_1' } } } };
const billingPatch = patches => patches.find(([url]) => url.includes('/billing/u1'))?.[1].fields;
const profilePatch = patches => patches.find(([url]) => url.includes('/users/u1'))?.[1].fields;

test('webhook: needs a good signature and Razorpay keys', async () => {
  assert.equal((await hook(event, { envOn: false })).r.code, 503);
  const bad = await hook(event, { signature: 'deadbeef' });
  assert.equal(bad.r.code, 401);
  assert.deepEqual(bad.patches, []);
  assert.equal((await hook(event, { signature: sign(JSON.stringify(event)) + '00' })).r.code, 401);
});

test('webhook: an active subscription gives Plus, with an end date and the public badge', async () => {
  const { r, patches } = await hook(event);
  assert.equal(r.code, 200);
  assert.equal(billingPatch(patches).plan.stringValue, 'plus');
  assert.equal(billingPatch(patches).subscriptionId.stringValue, 'sub_1');
  assert.ok(Date.parse(billingPatch(patches).until.timestampValue) > Date.now());
  assert.equal(profilePatch(patches).plus.booleanValue, true);
});

test('webhook: a stopped subscription removes Plus, and an unknown event is ignored', async () => {
  const stopped = await hook(event, { subscription: { id: 'sub_1', status: 'cancelled', current_end: Math.floor(Date.now() / 1000) + 30 * 86400, notes: { uid: 'u1' } } });
  assert.equal(stopped.r.code, 200);
  assert.equal(billingPatch(stopped.patches).plan.stringValue, 'free');
  assert.equal(profilePatch(stopped.patches).plus.booleanValue, false);
  const ignored = await hook({ event: 'payment.failed', payload: {} });
  assert.equal(ignored.r.code, 200);
  assert.deepEqual(ignored.patches, []);
  const noUid = await hook(event, { subscription: { id: 'sub_1', status: 'active', notes: {} } });
  assert.equal(noUid.r.code, 200);
  assert.deepEqual(noUid.patches, []);
  const lost = await hook(event, { subscription: null });
  assert.equal(lost.r.code, 502);
  assert.equal((await hook(event, { raw: true })).r.code, 200, 'a raw text body also works');
});
