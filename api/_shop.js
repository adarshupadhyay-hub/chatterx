/* ChatterX shop packs (sticker packs and theme packs). The prices live on the server.
   A purchase is saved in purchases/{uid}/items/{packId}, a server-only collection.
   The app can read its own purchases, but only the payment server can write them. */
const { adminToken } = require('./_limit.js');
const PROJECT = 'what-s-up-a0b7f';
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;

const SHOP_PACKS = {
  desi: { type: 'stickers', price: 19, name: 'Desi sticker pack' },
  love: { type: 'stickers', price: 19, name: 'Love sticker pack' },
  party: { type: 'stickers', price: 29, name: 'Party sticker pack' },
  neon: { type: 'themes', price: 29, name: 'Neon theme pack' },
  earth: { type: 'themes', price: 19, name: 'Earth theme pack' }
};

/* Returns { id, type, price, name } for a known pack id, else null. */
function packOf(id) {
  const key = typeof id === 'string' ? id : '';
  return Object.prototype.hasOwnProperty.call(SHOP_PACKS, key) ? { id: key, ...SHOP_PACKS[key] } : null;
}

/* True when this person already owns the pack. */
async function ownsPack(uid, id) {
  const token = await adminToken();
  if (!token || !packOf(id)) return false;
  try {
    const reply = await fetch(`${BASE}/purchases/${encodeURIComponent(uid)}/items/${encodeURIComponent(id)}`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    return reply.ok;
  } catch {
    return false;
  }
}

/* Saves (or updates) one owned pack. Returns true on success. */
async function savePurchase(uid, id, paymentId) {
  const token = await adminToken();
  const pack = packOf(id);
  if (!token || !pack) return false;
  const query = new URLSearchParams();
  for (const name of ['productId', 'type', 'amount', 'paymentId', 'createdAt']) query.append('updateMask.fieldPaths', name);
  try {
    const reply = await fetch(`${BASE}/purchases/${encodeURIComponent(uid)}/items/${encodeURIComponent(pack.id)}?${query.toString()}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fields: {
          productId: { stringValue: pack.id },
          type: { stringValue: pack.type },
          amount: { integerValue: String(pack.price * 100) },
          paymentId: { stringValue: String(paymentId || '') },
          createdAt: { timestampValue: new Date().toISOString() }
        }
      })
    });
    return reply.ok;
  } catch {
    return false;
  }
}

module.exports = { SHOP_PACKS, packOf, ownsPack, savePurchase };
