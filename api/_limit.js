/* Shared checks for the AI functions: who is signed in, and how often they may ask. */
const FIREBASE_WEB_KEY = 'AIzaSyCzrz9vFZCg0tiiNWsRMCn5GRuiumlN9qY'; // public key, same as app.js
const PROJECT = 'what-s-up-a0b7f';
const WINDOW_MS = 10 * 60 * 1000;   // one window of 10 minutes
const documentUrl = uid => `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/users/${uid}/private/ai`;

/* Returns the uid of the token owner, or null. */
async function userOf(token) {
  if (!token) return null;
  try {
    const reply = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${FIREBASE_WEB_KEY}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Referer: 'https://chatterx-nine.vercel.app/' },
      body: JSON.stringify({ idToken: token })
    });
    if (!reply.ok) return null;
    return (await reply.json()).users?.[0]?.localId || null;
  } catch {
    return null;
  }
}

const numbers = node => ({
  start: Number(node?.mapValue?.fields?.start?.integerValue || 0),
  count: Number(node?.mapValue?.fields?.count?.integerValue || 0)
});

/* Counts one use of `feature` for this user. Returns { ok, retryAfter }.
   Stored in the user's own private document, so Firestore rules allow it.
   If the store cannot be reached, the request is allowed, so the app still works. */
async function countUse(uid, token, feature, limit) {
  const url = documentUrl(uid);
  const headers = { Authorization: `Bearer ${token}` };
  try {
    const read = await fetch(`${url}?mask.fieldPaths=${feature}`, { headers });
    const exists = read.status !== 404;
    if (exists && !read.ok) return { ok: true };
    const doc = exists ? await read.json() : null;
    const now = Date.now();
    let { start, count } = exists ? numbers(doc?.fields?.[feature]) : { start: 0, count: 0 };
    if (!start || now - start >= WINDOW_MS) { start = now; count = 0; }
    if (count >= limit) return { ok: false, retryAfter: Math.max(60, Math.ceil((start + WINDOW_MS - now) / 1000)) };
    count += 1;
    const write = await fetch(`${url}?updateMask.fieldPaths=${feature}`, {
      method: 'PATCH',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: { [feature]: { mapValue: { fields: {
        start: { integerValue: String(start) }, count: { integerValue: String(count) }
      } } } } })
    });
    if (!write.ok) return { ok: true };
    return { ok: true, remaining: limit - count };
  } catch {
    return { ok: true };
  }
}

const waitText = seconds => seconds >= 120
  ? `${Math.ceil(seconds / 60)} minutes`
  : 'a minute';

module.exports = { userOf, countUse, waitText, WINDOW_MS };
