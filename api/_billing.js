/* ChatterX Plus plans. The plan lives in a server-written collection (billing), so the app cannot grant itself Plus. */
const { adminToken } = require('./_limit.js');
const PROJECT = 'what-s-up-a0b7f';
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;

/* Reads the billing document of one user from Firestore. Returns { active, plan, until, subscriptionId }. */
async function readPlan(uid) {
  const token = await adminToken();
  if (!token) return { active: false };
  try {
    const reply = await fetch(`${BASE}/billing/${encodeURIComponent(uid)}`, { headers: { Authorization: `Bearer ${token}` } });
    if (!reply.ok) return { active: false };
    const fields = (await reply.json())?.fields || {};
    const plan = fields.plan?.stringValue || '';
    const until = fields.until?.timestampValue || '';
    // A missing end time means the plan has no end (a hand-granted test plan).
    const active = plan === 'plus' && (!until || Date.parse(until) > Date.now());
    return { active, plan, until: until || null, subscriptionId: fields.subscriptionId?.stringValue || '' };
  } catch {
    return { active: false };
  }
}

async function isPlus(uid) {
  return (await readPlan(uid)).active;
}

async function patch(token, path, fields) {
  const query = new URLSearchParams();
  for (const name of Object.keys(fields)) query.append('updateMask.fieldPaths', name);
  try {
    const reply = await fetch(`${BASE}/${path}?${query.toString()}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields })
    });
    return reply.ok;
  } catch {
    return false;
  }
}

/* Saves a plan. Also sets the public "plus" flag on the profile, so other people see the badge.
   Only the server can call this: billing and users.plus are not writable from the app. */
async function savePlan(uid, { active, until = null, subscriptionId = '' }) {
  const token = await adminToken();
  if (!token) return false;
  const end = until instanceof Date && !Number.isNaN(until.getTime()) ? until : new Date(0);
  const saved = await patch(token, `billing/${encodeURIComponent(uid)}`, {
    plan: { stringValue: active ? 'plus' : 'free' },
    until: { timestampValue: end.toISOString() },
    subscriptionId: { stringValue: String(subscriptionId || '') },
    updatedAt: { timestampValue: new Date().toISOString() }
  });
  // The profile document may be missing; the plan is still saved.
  await patch(token, `users/${encodeURIComponent(uid)}`, { plus: { booleanValue: !!active } });
  return saved;
}

module.exports = { readPlan, isPlus, savePlan };
