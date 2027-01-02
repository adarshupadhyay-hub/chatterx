/* Razorpay tells this function when a ChatterX Plus subscription starts, renews or stops,
   and when a shop pack payment is paid. The request is signed with RAZORPAY_WEBHOOK_SECRET
   and the answer is checked again with Razorpay. */
const crypto = require('node:crypto');
const { savePlan } = require('./_billing.js');
const { packOf, savePurchase } = require('./_shop.js');

const parse = raw => { try { return JSON.parse(raw); } catch { return {}; } };

module.exports = async (request, response) => {
  const fail = (code, error) => response.status(code).json({ error });
  response.setHeader('Cache-Control', 'no-store');
  if (request.method !== 'POST') return fail(405, 'Use POST.');
  const { RAZORPAY_WEBHOOK_SECRET: secret, RAZORPAY_KEY_ID: keyId, RAZORPAY_KEY_SECRET: keySecret } = process.env;
  if (!secret || !keyId || !keySecret) return fail(503, 'Payments are not set up yet.');

  const raw = typeof request.body === 'string' ? request.body : JSON.stringify(request.body || {});
  const event = typeof request.body === 'string' ? parse(raw) : (request.body || {});
  const signature = String(request.headers?.['x-razorpay-signature'] || '');
  const expected = crypto.createHmac('sha256', secret).update(raw).digest('hex');
  const given = Buffer.from(signature);
  const wanted = Buffer.from(expected);
  if (given.length !== wanted.length || !crypto.timingSafeEqual(given, wanted)) return fail(401, 'Bad signature.');

  // Shop packs: a one-time payment link was paid. Unlock the pack for the account that started it.
  const linkId = event?.payload?.payment_link?.entity?.id;
  if (linkId !== undefined) {
    if (typeof linkId !== 'string' || !/^plink_[A-Za-z0-9]{6,40}$/.test(linkId)) return response.status(200).json({ ok: true, ignored: true });
    try {
      // Ask Razorpay for the true state, so an old or repeated message cannot unlock a pack by mistake.
      const reply = await fetch(`https://api.razorpay.com/v1/payment_links/${encodeURIComponent(linkId)}`, {
        headers: { Authorization: 'Basic ' + Buffer.from(`${keyId}:${keySecret}`).toString('base64') }
      });
      if (!reply.ok) return fail(502, 'Could not read the payment.');
      const link = await reply.json();
      const uid = String(link?.notes?.uid || '');
      const pack = packOf(String(link?.notes?.product || ''));
      if (link?.status !== 'paid' || !uid || !/^[A-Za-z0-9_-]{1,128}$/.test(uid) || !pack) return response.status(200).json({ ok: true, ignored: true });
      const saved = await savePurchase(uid, pack.id, linkId);
      if (!saved) return fail(503, 'Could not save the pack.');
      return response.status(200).json({ ok: true });
    } catch {
      return fail(502, 'Could not reach the payment service.');
    }
  }

  const subId = event?.payload?.subscription?.entity?.id;
  if (typeof subId !== 'string' || !/^[A-Za-z0-9_]{1,64}$/.test(subId)) return response.status(200).json({ ok: true, ignored: true });
  try {
    // Ask Razorpay for the true state, so an old or repeated message cannot give Plus by mistake.
    const reply = await fetch(`https://api.razorpay.com/v1/subscriptions/${encodeURIComponent(subId)}`, {
      headers: { Authorization: 'Basic ' + Buffer.from(`${keyId}:${keySecret}`).toString('base64') }
    });
    if (!reply.ok) return fail(502, 'Could not read the subscription.');
    const subscription = await reply.json();
    const uid = String(subscription?.notes?.uid || '');
    if (!uid || !/^[A-Za-z0-9_-]{1,128}$/.test(uid)) return response.status(200).json({ ok: true, ignored: true });
    const active = subscription.status === 'active';
    const end = Number(subscription.current_end);
    const until = active && end > 0 ? new Date(end * 1000) : null;
    const saved = await savePlan(uid, { active, until, subscriptionId: subId });
    if (!saved) return fail(503, 'Could not save the plan.');
    return response.status(200).json({ ok: true });
  } catch {
    return fail(502, 'Could not reach the payment service.');
  }
};
