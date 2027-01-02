/* ChatterX shop: one-time sticker and theme packs (Vercel function).
   Razorpay keys stay on the server. A payment is checked with Razorpay before a pack is saved. */
const { userOf, countUse, waitText, cors, tooBig, appCheckProblem, allowedOrigin } = require('./_limit.js');
const { packOf, ownsPack, savePurchase } = require('./_shop.js');
const LIMIT = 20; // shop payment starts for one person in 10 minutes
const LINK_ID = /^plink_[A-Za-z0-9]{6,40}$/;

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
    const { RAZORPAY_KEY_ID: keyId, RAZORPAY_KEY_SECRET: keySecret } = process.env;
    if (!keyId || !keySecret) return fail(503, 'Payments are not set up yet.');
    const auth = 'Basic ' + Buffer.from(`${keyId}:${keySecret}`).toString('base64');
    const action = request.body?.action;

    if (action === 'buy') {
      const pack = packOf(request.body?.product);
      if (!pack) return fail(400, 'Choose a pack first.');
      if (await ownsPack(uid, pack.id)) return response.status(200).json({ owned: true });
      const allowance = await countUse(uid, 'shop', LIMIT);
      if (allowance.unavailable) return fail(503, 'Payments are not set up yet.');
      if (!allowance.ok) {
        response.setHeader('Retry-After', String(allowance.retryAfter));
        return fail(429, `Too many payment attempts. Try again in ${waitText(allowance.retryAfter)}.`);
      }
      // A hosted Razorpay payment page takes UPI, cards and net banking. This is a one-time payment.
      const reply = await fetch('https://api.razorpay.com/v1/payment_links', {
        method: 'POST',
        headers: { Authorization: auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: pack.price * 100,
          currency: 'INR',
          description: `ChatterX ${pack.name}`,
          callback_url: `${allowedOrigin().replace(/\/$/, '')}/?shop=done`,
          callback_method: 'get',
          notes: { uid, product: pack.id },
          reminder_enable: false
        })
      });
      if (!reply.ok) return fail(502, 'The payment service did not answer. Try again.');
      const link = await reply.json().catch(() => ({}));
      const url = typeof link?.short_url === 'string' ? link.short_url : '';
      if (!/^https:\/\//.test(url)) return fail(502, 'The payment service did not answer. Try again.');
      return response.status(200).json({ url });
    }

    if (action === 'confirm') {
      const linkId = String(request.body?.link || '');
      if (!LINK_ID.test(linkId)) return fail(400, 'Payment not found.');
      const reply = await fetch(`https://api.razorpay.com/v1/payment_links/${encodeURIComponent(linkId)}`, {
        headers: { Authorization: auth }
      });
      if (!reply.ok) return fail(502, 'Could not read the payment.');
      const link = await reply.json().catch(() => ({}));
      if (link?.status !== 'paid') return fail(409, 'The payment is not complete yet.');
      const owner = String(link?.notes?.uid || '');
      const pack = packOf(String(link?.notes?.product || ''));
      // A payment can unlock a pack only for the account that started it.
      if (!owner || owner !== uid || !pack) return fail(403, 'This payment belongs to another account.');
      const paymentId = String(link.payment_id || (Array.isArray(link.payments) ? link.payments[0] : '') || link.id || linkId);
      const saved = await savePurchase(uid, pack.id, paymentId);
      if (!saved) return fail(503, 'Could not save your pack.');
      return response.status(200).json({ ok: true, product: pack.id });
    }

    return fail(400, 'Choose an action.');
  } catch {
    return fail(502, 'The payment service did not answer. Try again.');
  }
};
