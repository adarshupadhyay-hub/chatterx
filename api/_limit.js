/* Shared checks for the functions: who is signed in, who may call, and how often. */
const crypto = require('node:crypto');
const FIREBASE_WEB_KEY = 'AIzaSyCzrz9vFZCg0tiiNWsRMCn5GRuiumlN9qY'; // public key, same as app.js
const PROJECT = 'what-s-up-a0b7f';
const SITE = 'https://chatterx-nine.vercel.app/';
const WINDOW_MS = 10 * 60 * 1000;   // one window of 10 minutes

/* Returns the uid of the token owner, or null. */
async function userOf(token) {
  if (!token) return null;
  try {
    const reply = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${FIREBASE_WEB_KEY}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Referer: SITE },
      body: JSON.stringify({ idToken: token })
    });
    if (!reply.ok) return null;
    return (await reply.json()).users?.[0]?.localId || null;
  } catch {
    return null;
  }
}

/* Only our own site may call these functions from a browser. */
function allowedOrigin() {
  return process.env.ALLOWED_ORIGIN || SITE.replace(/\/$/, '');
}

/* Sets CORS headers. Returns false for another site. */
function cors(request, response) {
  const origin = request.headers?.origin;
  const allowed = allowedOrigin();
  response.setHeader('Vary', 'Origin');
  response.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  response.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Firebase-AppCheck');
  if (origin && origin !== allowed) return false;
  if (origin) response.setHeader('Access-Control-Allow-Origin', origin);
  return true;
}

/* True when the body is not a plain object or is bigger than max. */
function tooBig(body, max) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return true;
  try {
    return JSON.stringify(body).length > max;
  } catch {
    return true;
  }
}

const base64url = value => Buffer.from(value).toString('base64url');
let cachedToken = { key: '', token: '', expires: 0 };

/* A short-lived server token for Firestore. Uses a service account from Vercel settings. */
async function adminToken() {
  let creds = null;
  if (process.env.FIREBASE_SERVICE_ACCOUNT) {
    try { creds = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT); } catch { return null; }
  } else if (process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY) {
    creds = { client_email: process.env.FIREBASE_CLIENT_EMAIL, private_key: process.env.FIREBASE_PRIVATE_KEY };
  }
  const email = creds?.client_email;
  const key = String(creds?.private_key || '').replace(/\\n/g, '\n');
  if (!email || !key) return null;
  const cacheKey = email + key.slice(-40);
  if (cachedToken.key === cacheKey && cachedToken.expires > Date.now() + 60000) return cachedToken.token;
  try {
    const now = Math.floor(Date.now() / 1000);
    const head = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claim = base64url(JSON.stringify({
      iss: email, scope: 'https://www.googleapis.com/auth/datastore',
      aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600
    }));
    const sign = crypto.createSign('RSA-SHA256').update(`${head}.${claim}`).sign(key).toString('base64url');
    const reply = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claim}.${sign}` }).toString()
    });
    if (!reply.ok) return null;
    const data = await reply.json();
    if (!data?.access_token) return null;
    cachedToken = { key: cacheKey, token: data.access_token, expires: Date.now() + Number(data.expires_in || 3600) * 1000 };
    return data.access_token;
  } catch {
    return null;
  }
}

const numbers = node => ({
  start: Number(node?.mapValue?.fields?.start?.integerValue || 0),
  count: Number(node?.mapValue?.fields?.count?.integerValue || 0)
});

/* Counts one use of `feature` for this user. Returns { ok, retryAfter } or { ok: false, unavailable: true }.
   The counter lives in the server-only aiUsage collection, so users cannot edit or reset it.
   If the store or the server key is missing, the request is refused. Errors never give free use. */
async function countUse(uid, feature, limit) {
  const token = await adminToken();
  if (!token) return { ok: false, unavailable: true };
  const url = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/aiUsage/${encodeURIComponent(uid)}`;
  const headers = { Authorization: `Bearer ${token}` };
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      const read = await fetch(url, { headers });
      if (read.status !== 404 && !read.ok) return { ok: false, unavailable: true };
      const exists = read.status !== 404;
      const doc = exists ? await read.json() : null;
      const now = Date.now();
      let { start, count } = exists ? numbers(doc?.fields?.[feature]) : { start: 0, count: 0 };
      if (!start || now - start >= WINDOW_MS) { start = now; count = 0; }
      if (count >= limit) return { ok: false, retryAfter: Math.max(60, Math.ceil((start + WINDOW_MS - now) / 1000)) };
      count += 1;
      // A precondition stops two parallel requests from both using the same count.
      const guard = exists && doc?.updateTime
        ? `&currentDocument.updateTime=${encodeURIComponent(doc.updateTime)}`
        : '&currentDocument.exists=false';
      const write = await fetch(`${url}?updateMask.fieldPaths=${feature}${guard}`, {
        method: 'PATCH',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields: { [feature]: { mapValue: { fields: {
          start: { integerValue: String(start) }, count: { integerValue: String(count) }
        } } } } })
      });
      if (write.ok) return { ok: true, remaining: limit - count };
      if (![400, 409, 412].includes(write.status)) return { ok: false, unavailable: true };
    }
    return { ok: false, unavailable: true };
  } catch {
    return { ok: false, unavailable: true };
  }
}

const waitText = seconds => seconds >= 120
  ? `${Math.ceil(seconds / 60)} minutes`
  : 'a minute';

/* ---------- App Check ----------
   The token is signed by Google. We check it with Google's public keys, the same way the
   Firebase Admin SDK does. No secret is needed, and a stolen sign-in token is not enough. */
const APP_CHECK_APP_ID = '1:24642571736:web:6a5e711486f989caf5f6ad';
const APP_CHECK_ISS = 'https://firebaseappcheck.googleapis.com/';
const APP_CHECK_JWKS = 'https://firebaseappcheck.googleapis.com/v1/jwks';
// The token audience is "projects/<project>". Accept the project id and the project number.
const APP_CHECK_AUD = ['projects/' + PROJECT, 'projects/24642571736'];
let appCheckKeys = { map: new Map(), at: 0 };

async function loadAppCheckKeys(refresh) {
  if (!refresh && appCheckKeys.map.size && Date.now() - appCheckKeys.at < 3600e3) return appCheckKeys.map;
  const reply = await fetch(APP_CHECK_JWKS);
  if (!reply.ok) throw new Error('App Check keys unavailable');
  const list = (await reply.json())?.keys;
  const map = new Map();
  for (const jwk of Array.isArray(list) ? list : []) if (jwk?.kid && jwk?.n && jwk?.e) map.set(jwk.kid, jwk);
  if (!map.size) throw new Error('App Check keys empty');
  appCheckKeys = { map, at: Date.now() };
  return map;
}

const jsonPart = part => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));

/* Checks one App Check token. Returns { ok: true } or { ok: false, unavailable?, reason }. */
async function checkAppCheck(token) {
  if (typeof token !== 'string' || !token) return { ok: false, reason: 'missing' };
  const parts = token.split('.');
  if (parts.length !== 3) return { ok: false, reason: 'format' };
  let header, payload;
  try { header = jsonPart(parts[0]); payload = jsonPart(parts[1]); } catch { return { ok: false, reason: 'format' }; }
  if (header?.alg !== 'RS256' || typeof header.kid !== 'string') return { ok: false, reason: 'alg' };
  if (typeof payload?.iss !== 'string' || !payload.iss.startsWith(APP_CHECK_ISS)) return { ok: false, reason: 'iss' };
  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!APP_CHECK_AUD.some(a => aud.includes(a))) return { ok: false, reason: 'aud' };
  if (payload.sub !== APP_CHECK_APP_ID) return { ok: false, reason: 'app' };
  const now = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= now) return { ok: false, reason: 'expired' };
  if (typeof payload.iat === 'number' && payload.iat > now + 300) return { ok: false, reason: 'iat' };
  try {
    let keys;
    try { keys = await loadAppCheckKeys(false); } catch { return { ok: false, unavailable: true }; }
    let jwk = keys.get(header.kid);
    if (!jwk) {
      // Google may have rolled the key. Ask once more before we refuse.
      try { keys = await loadAppCheckKeys(true); } catch { return { ok: false, unavailable: true }; }
      jwk = keys.get(header.kid);
    }
    if (!jwk) return { ok: false, reason: 'kid' };
    const key = crypto.createPublicKey({ key: { kty: jwk.kty, n: jwk.n, e: jwk.e }, format: 'jwk' });
    const good = crypto.verify('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]), key, Buffer.from(parts[2], 'base64url'));
    return good ? { ok: true } : { ok: false, reason: 'signature' };
  } catch {
    return { ok: false, unavailable: true };
  }
}

/* Returns null when the request has a good App Check token, else a refusal. */
async function appCheckProblem(request) {
  const h = request.headers || {};
  const token = String(h['x-firebase-appcheck'] || h['X-Firebase-AppCheck'] || '').trim();
  const result = await checkAppCheck(token);
  if (result.ok) return null;
  if (result.unavailable) return { code: 503, message: 'App check is not available right now. Try again shortly.' };
  return { code: 401, message: 'Please refresh the app (Ctrl + F5) and try again.' };
}

module.exports = { userOf, countUse, waitText, WINDOW_MS, cors, tooBig, adminToken, allowedOrigin, checkAppCheck, appCheckProblem };
