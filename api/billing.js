/* Starts a ChatterX Plus payment (Vercel function). Razorpay keys stay on the server. */
const { userOf, countUse, waitText, cors, tooBig, appCheckProblem } = require('./_limit.js');
const { readPlan } = require('./_billing.js');
const LIMIT = 10; // payment starts for one person in 10 minutes

module.exports = async (request, response) => {
  const fail = (code, error) => response.status(code).json({ error });
  response.setHeader('Cache-Control', 'no-store');
  if (!cors(request, response)) return fail(403, 'This site is not allowed.');
  if (request.method === 'OPTIONS') return response.status(204).end();
  if (request.method !== 'POST') return fail(405, 'Use POST.');
  if (tooBig(request.body, 8 * 1024)) return fail(400, 'The request is too big or not valid.');
  try {
    const token = String(request.headers.authorization || '').replace(/^Bearer /, '');
    const uid = await userOf(token);
    if (!uid) return fail(401, 'Please sign in again.');
    const appProblem = await appCheckProblem(request);
    if (appProblem) return fail(appProblem.code, appProblem.message);
    if (request.body?.action !== 'subscribe') return fail(400, 'Choose a plan first.');
    const { RAZORPAY_KEY_ID: keyId, RAZORPAY_KEY_SECRET: keySecret, RAZORPAY_PLAN_ID: planId } = process.env;
    if (!keyId || !keySecret || !planId) return fail(503, 'Payments are not set up yet.');

    const allowance = await countUse(uid, 'billing', LIMIT);
    if (allowance.unavailable) return fail(503, 'Payments are not set up yet.');
    if (!allowance.ok) {
      response.setHeader('Retry-After', String(allowance.retryAfter));
      return fail(429, `Too many payment attempts. Try again in ${waitText(allowance.retryAfter)}.`);
    }
    if ((await readPlan(uid)).active) return response.status(200).json({ alreadyPlus: true });

    // The hosted Razorpay page takes UPI, cards and net banking, and sets up monthly auto-pay.
    const reply = await fetch('https://api.razorpay.com/v1/subscriptions', {
      method: 'POST',
      headers: {
        Authorization: 'Basic ' + Buffer.from(`${keyId}:${keySecret}`).toString('base64'),
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ plan_id: planId, total_count: 120, quantity: 1, customer_notify: 1, notes: { uid } })
    });
    if (!reply.ok) return fail(502, 'The payment service did not answer. Try again.');
    const subscription = await reply.json().catch(() => ({}));
    const url = typeof subscription?.short_url === 'string' ? subscription.short_url : '';
    if (!/^https:\/\//.test(url)) return fail(502, 'The payment service did not answer. Try again.');
    return response.status(200).json({ url });
  } catch {
    return fail(502, 'The payment service did not answer. Try again.');
  }
};
