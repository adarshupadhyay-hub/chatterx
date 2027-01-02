// Firestore rules test. It runs against the Firestore emulator, not the live project.
// How to run: see README.md (section "Firestore rules test").
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { initializeTestEnvironment, assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const { doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, collection, addDoc, serverTimestamp, Timestamp } = require('firebase/firestore');

const rules = fs.readFileSync(path.join(__dirname, '..', 'firestore.rules'), 'utf8');
let env;
const soon = ms => Timestamp.fromMillis(Date.now() + ms);
const HOUR = 3600 * 1000;

const profile = name => ({ name, bio: '', isPublic: false, createdAt: soon(0), level: 1, messageCount: 0 });
const message = extra => ({ senderId: 'alice', senderName: 'Alice', text: 'hi', messageKind: 'text', from: 'alice', time: '10:00', createdAt: serverTimestamp(), ...extra });

test.before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-chatterx',
    firestore: { rules, host: '127.0.0.1', port: 8080 }
  });
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    for (const [uid, name] of [['alice', 'Alice'], ['bob', 'Bob'], ['carol', 'Carol'], ['dave', 'Dave']]) {
      await setDoc(doc(db, 'users', uid), profile(name));
    }
    await setDoc(doc(db, 'users/bob/friends/alice'), { createdAt: soon(0) });
    await setDoc(doc(db, 'users/alice/friends/carol'), { createdAt: soon(0) });
    await setDoc(doc(db, 'users/alice/blocked/carol'), { name: 'Carol', createdAt: soon(0) });

    await setDoc(doc(db, 'chats/alice_bob'), { participants: ['alice', 'bob'], type: 'direct', createdBy: 'alice', group: false, isGroup: false, updatedAt: soon(0) });
    await setDoc(doc(db, 'chats/alice_carol'), { participants: ['alice', 'carol'], type: 'direct', createdBy: 'alice', group: false, isGroup: false, updatedAt: soon(0) });
    await setDoc(doc(db, 'chats/grp1'), { participants: ['alice', 'bob', 'carol'], type: 'group', admins: ['alice'], createdBy: 'alice', name: 'Team', updatedAt: soon(0) });
    await setDoc(doc(db, 'chats/grp2'), { participants: ['alice', 'bob'], type: 'group', admins: ['alice'], createdBy: 'alice', name: 'Duo', updatedAt: soon(0) });
    await setDoc(doc(db, 'chats/alice_bob/messages/m1'), { senderId: 'alice', senderName: 'Alice', text: 'hello', messageKind: 'text', from: 'alice', time: '10:00', reactions: {}, openedBy: [], pulsePattern: [], createdAt: soon(0) });

    await setDoc(doc(db, 'friendRequests/bob_carol'), { from: 'bob', to: 'carol', status: 'pending', createdAt: soon(0) });
    await setDoc(doc(db, 'friendRequests/bob_alice'), { from: 'bob', to: 'alice', status: 'declined', createdAt: soon(0) });

    await setDoc(doc(db, 'calls/call1'), { callerId: 'alice', callerName: 'Alice', members: ['alice', 'bob'], names: { alice: 'Alice', bob: 'Bob' }, chatId: 'grp1', type: 'audio', status: 'ringing', createdAt: soon(0) });

    const moment = (extra = {}) => ({ authorId: 'alice', authorName: 'Alice', authorPhoto: '', text: 'hi', image: '', mediaUrl: '', mediaType: '', isRelay: false, isPublic: false, createdAt: soon(0), expiresAt: soon(HOUR), ...extra });
    await setDoc(doc(db, 'moments/m_alice'), moment());
    await setDoc(doc(db, 'moments/m_pub'), moment({ authorId: 'carol', authorName: 'Carol', isPublic: true }));

    await setDoc(doc(db, 'capsules/cap1'), { title: 'T', description: '', creatorId: 'alice', creatorName: 'Alice', members: ['alice', 'bob'], unlockAt: soon(24 * HOUR), createdAt: soon(0) });
  });
});
test.after(async () => { await env?.cleanup(); });

const as = (uid, verified = true) => env.authenticatedContext(uid, { email_verified: verified }).firestore();

test('signed-out visitors read and write nothing', async () => {
  const anon = env.unauthenticatedContext().firestore();
  await assertFails(getDoc(doc(anon, 'users/alice')));
  await assertFails(setDoc(doc(anon, 'users/mallory'), profile('Mallory')));
  await assertFails(getDoc(doc(anon, 'chats/alice_bob')));
  await assertFails(setDoc(doc(anon, 'reports/r0'), { from: 'mallory', fromName: 'M', about: 'alice', aboutName: 'A', reason: 'Spam', details: '', chatId: '', createdAt: serverTimestamp() }));
});

test('profile rules: own verified profile only, levels step by one, no delete', async () => {
  const alice = as('alice'), bob = as('bob'), frank = as('frank'), eve = as('eve', false);
  await assertSucceeds(setDoc(doc(frank, 'users/frank'), { name: 'Frank', bio: '', isPublic: false, createdAt: serverTimestamp() }));
  await assertFails(setDoc(doc(eve, 'users/eve'), { name: 'Eve', bio: '', isPublic: false, createdAt: serverTimestamp() }));
  await assertFails(setDoc(doc(bob, 'users/alice'), { name: 'Hacked', bio: '', isPublic: true, createdAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(alice, 'users/alice'), { level: 5 }));
  await assertSucceeds(updateDoc(doc(alice, 'users/alice'), { level: 2 }));
  await assertFails(updateDoc(doc(alice, 'users/alice'), { isPublic: 'yes' }));
  await assertFails(deleteDoc(doc(alice, 'users/alice')));
  // The Plus badge is set by the server only, and later profile edits must keep it.
  await assertFails(updateDoc(doc(alice, 'users/alice'), { plus: true }));
  await env.withSecurityRulesDisabled(async ctx => { await updateDoc(doc(ctx.firestore(), 'users/alice'), { plus: true }); });
  await assertSucceeds(updateDoc(doc(alice, 'users/alice'), { name: 'Alice A' }));
  // Put Alice back on the free plan for the tests below.
  await env.withSecurityRulesDisabled(async ctx => { await updateDoc(doc(ctx.firestore(), 'users/alice'), { plus: false }); });
});

test('messages: members only, no spoofing, size limits, own edits only', async () => {
  const alice = as('alice'), bob = as('bob'), carol = as('carol');
  const messages = uid => collection(as(uid), 'chats/alice_bob/messages');
  await assertSucceeds(addDoc(messages('alice'), message()));
  await assertSucceeds(addDoc(messages('alice'), message({ text: '', mediaType: 'audio', mediaUrl: 'https://res.cloudinary.com/x/a.webm', duration: 30 })));
  await assertFails(addDoc(messages('carol'), message({ senderId: 'carol', senderName: 'Carol' })));
  await assertFails(addDoc(messages('alice'), message({ senderId: 'bob' })));
  await assertFails(addDoc(messages('alice'), message({ text: 'x'.repeat(2001) })));
  await assertFails(addDoc(messages('alice'), message({ messageKind: 'audio', duration: 601 })));
  await assertFails(addDoc(messages('alice'), message({ mediaType: 'audio', mediaUrl: 'http://insecure.example/a.webm', duration: 10 })));
  await assertSucceeds(updateDoc(doc(alice, 'chats/alice_bob/messages/m1'), { text: 'edited', editedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(bob, 'chats/alice_bob/messages/m1'), { text: 'hacked' }));
  await assertSucceeds(updateDoc(doc(bob, 'chats/alice_bob/messages/m1'), { reactions: { bob: '👍' } }));
  await assertFails(updateDoc(doc(alice, 'chats/alice_bob/messages/m1'), { reactions: { bob: '😢' } }));
  await assertFails(deleteDoc(doc(carol, 'chats/alice_bob/messages/m1')));
  await assertSucceeds(deleteDoc(doc(alice, 'chats/alice_bob/messages/m1')));
});

test('a blocked person cannot message or send a friend request', async () => {
  const carol = as('carol');
  await assertFails(addDoc(collection(carol, 'chats/alice_carol/messages'), message({ senderId: 'carol', senderName: 'Carol', from: 'carol' })));
  await assertFails(setDoc(doc(carol, 'friendRequests/carol_alice'), { from: 'carol', to: 'alice', status: 'pending', createdAt: serverTimestamp() }));
});

test('reports can be filed but not read, and aiUsage is server only', async () => {
  const alice = as('alice');
  await assertSucceeds(setDoc(doc(alice, 'reports/r1'), { from: 'alice', fromName: 'Alice', about: 'bob', aboutName: 'Bob', reason: 'Spam', details: 'many', chatId: 'alice_bob', createdAt: serverTimestamp() }));
  await assertFails(getDoc(doc(alice, 'reports/r1')));
  await assertFails(updateDoc(doc(alice, 'reports/r1'), { reason: 'changed' }));
  await assertFails(setDoc(doc(alice, 'reports/r2'), { from: 'bob', fromName: 'Bob', about: 'alice', aboutName: 'Alice', reason: 'Spam', details: '', chatId: '', createdAt: serverTimestamp() }));
  await assertFails(getDoc(doc(alice, 'aiUsage/alice')));
  await assertFails(setDoc(doc(alice, 'aiUsage/alice'), { chatbot: { start: 1, count: 0 } }));
});

test('Plus plans: the owner reads their plan, and the app cannot write it', async () => {
  const alice = as('alice'), bob = as('bob');
  await env.withSecurityRulesDisabled(async ctx => { await setDoc(doc(ctx.firestore(), 'billing/alice'), { plan: 'plus', until: soon(HOUR) }); });
  await assertSucceeds(getDoc(doc(alice, 'billing/alice')));
  await assertFails(getDoc(doc(bob, 'billing/alice')));
  await assertFails(setDoc(doc(alice, 'billing/alice'), { plan: 'plus', until: soon(HOUR) }));
  await assertFails(updateDoc(doc(alice, 'billing/alice'), { plan: 'free' }));
});

test('friend requests: only the sender creates, only the receiver answers, retry after decline', async () => {
  const alice = as('alice'), bob = as('bob'), carol = as('carol');
  await assertSucceeds(setDoc(doc(alice, 'friendRequests/alice_dave'), { from: 'alice', to: 'dave', status: 'pending', createdAt: serverTimestamp() }));
  await assertFails(setDoc(doc(alice, 'friendRequests/bob_dave'), { from: 'bob', to: 'dave', status: 'pending', createdAt: serverTimestamp() }));
  await assertFails(setDoc(doc(alice, 'friendRequests/alice_alice'), { from: 'alice', to: 'alice', status: 'pending', createdAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(bob, 'friendRequests/bob_carol'), { status: 'accepted' }));
  await assertSucceeds(updateDoc(doc(carol, 'friendRequests/bob_carol'), { status: 'accepted' }));
  await assertSucceeds(updateDoc(doc(bob, 'friendRequests/bob_alice'), { status: 'pending' }));
});

test('groups: admins add only friends, one per write; members may leave, only admins delete', async () => {
  const alice = as('alice'), bob = as('bob');
  await assertSucceeds(updateDoc(doc(alice, 'chats/grp2'), { participants: ['alice', 'bob', 'carol'] }));
  await assertFails(updateDoc(doc(bob, 'chats/grp2'), { participants: ['alice', 'bob', 'carol', 'dave'] }));
  await assertFails(updateDoc(doc(alice, 'chats/grp2'), { participants: ['alice', 'bob', 'carol', 'dave'] }));
  await assertSucceeds(updateDoc(doc(bob, 'chats/grp2'), { participants: ['alice', 'carol'] }));
  await assertFails(deleteDoc(doc(bob, 'chats/grp2')));
  await assertSucceeds(deleteDoc(doc(alice, 'chats/grp2')));
});

test('calls: members create and signal, signals stay small and private, ended calls stay ended', async () => {
  const alice = as('alice'), bob = as('bob'), carol = as('carol');
  const call = (chatId, members) => ({ callerId: 'alice', callerName: 'Alice', members, names: { alice: 'Alice', bob: 'Bob' }, chatId, type: 'video', status: 'ringing', createdAt: serverTimestamp() });
  await assertSucceeds(setDoc(doc(alice, 'calls/call2'), call('grp1', ['alice', 'bob'])));
  await assertFails(setDoc(doc(alice, 'calls/call3'), call('grp1', ['alice', 'dave'])));
  await assertFails(setDoc(doc(alice, 'calls/call4'), call('alice_carol', ['alice', 'carol'])));

  const signal = (from, to, kind, payload) => ({ from, to, kind, payload, createdAt: serverTimestamp() });
  await assertSucceeds(setDoc(doc(bob, 'calls/call1/signals/s1'), signal('bob', 'alice', 'offer', { type: 'offer', sdp: 'v=0' })));
  await assertSucceeds(setDoc(doc(bob, 'calls/call1/signals/s2'), signal('bob', 'alice', 'offer', { state: true, seq: 1, muted: false, video: true, sharing: false })));
  await assertSucceeds(setDoc(doc(alice, 'calls/call1/signals/s3'), signal('alice', 'bob', 'answer', { type: 'answer', sdp: 'v=0' })));
  await assertFails(setDoc(doc(carol, 'calls/call1/signals/s4'), signal('carol', 'alice', 'leave', {})));
  await assertFails(setDoc(doc(bob, 'calls/call1/signals/s5'), signal('bob', 'alice', 'evil', {})));
  await assertFails(setDoc(doc(bob, 'calls/call1/signals/s6'), signal('bob', 'alice', 'offer', { type: 'offer', sdp: 'x'.repeat(20001) })));
  await assertFails(getDoc(doc(bob, 'calls/call1/signals/s1')));
  await assertSucceeds(getDoc(doc(alice, 'calls/call1/signals/s1')));

  await assertSucceeds(updateDoc(doc(bob, 'calls/call1'), { status: 'active' }));
  await assertFails(updateDoc(doc(carol, 'calls/call1'), { status: 'ended' }));
  await assertSucceeds(updateDoc(doc(alice, 'calls/call1'), { status: 'ended' }));
  await assertFails(updateDoc(doc(alice, 'calls/call1'), { status: 'active' }));
});

test('moments: friends and public only, live limit 25 hours, one like per person', async () => {
  const alice = as('alice'), bob = as('bob'), carol = as('carol');
  const moment = extra => ({ authorId: 'alice', authorName: 'Alice', authorPhoto: '', text: 'hi', image: '', mediaUrl: '', mediaType: '', isRelay: false, isPublic: false, createdAt: serverTimestamp(), expiresAt: soon(HOUR), ...extra });
  await assertSucceeds(setDoc(doc(alice, 'moments/m2'), moment()));
  await assertFails(setDoc(doc(alice, 'moments/m3'), moment({ expiresAt: soon(30 * HOUR) })));
  await assertFails(setDoc(doc(alice, 'moments/m4'), moment({ expiresAt: soon(-HOUR) })));
  await assertSucceeds(getDoc(doc(bob, 'moments/m_alice')));
  await assertFails(getDoc(doc(carol, 'moments/m_alice')));
  await assertSucceeds(getDoc(doc(carol, 'moments/m_pub')));
  await assertSucceeds(setDoc(doc(bob, 'moments/m_alice/likes/bob'), { uid: 'bob', createdAt: serverTimestamp() }));
  await assertFails(setDoc(doc(carol, 'moments/m_alice/likes/carol'), { uid: 'carol', createdAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(bob, 'moments/m_alice'), { text: 'changed' }));
});

test('Plus: longer Moments, hidden name and bigger groups; free accounts keep the old limits', async () => {
  const alice = as('alice'), bob = as('bob');
  const moment = (uid, name, extra = {}) => ({ authorId: uid, authorName: name, authorPhoto: '', text: 'hi', image: '', mediaUrl: '', mediaType: '', isRelay: false, isPublic: false, anonymous: false, createdAt: serverTimestamp(), expiresAt: soon(HOUR), ...extra });
  // Free plan limits.
  await assertFails(setDoc(doc(bob, 'moments/m_bob_long'), moment('bob', 'Bob', { text: 'x'.repeat(501) })));
  await assertFails(setDoc(doc(bob, 'moments/m_bob_anon'), moment('bob', 'Bob', { anonymous: true, authorName: '', authorPhoto: '' })));
  const hundred = ['alice', ...Array.from({ length: 99 }, (_, i) => 'm' + i)];
  await env.withSecurityRulesDisabled(async ctx => {
    await setDoc(doc(ctx.firestore(), 'chats/bigfree'), { participants: hundred, type: 'group', admins: ['alice'], createdBy: 'alice', name: 'Big free', updatedAt: soon(0) });
    await setDoc(doc(ctx.firestore(), 'chats/bigplus'), { participants: hundred, type: 'group', admins: ['alice'], createdBy: 'alice', name: 'Big plus', updatedAt: soon(0) });
  });
  await assertFails(updateDoc(doc(alice, 'chats/bigfree'), { participants: [...hundred, 'carol'] }));
  // Now give Alice Plus.
  await env.withSecurityRulesDisabled(async ctx => { await updateDoc(doc(ctx.firestore(), 'users/alice'), { plus: true }); });
  await assertSucceeds(updateDoc(doc(alice, 'users/alice'), { skin: 'ocean' }));
  await assertFails(updateDoc(doc(alice, 'users/alice'), { skin: 'neon' }));
  await assertSucceeds(setDoc(doc(alice, 'moments/m_plus_long'), moment('alice', 'Alice', { text: 'x'.repeat(800) })));
  await assertFails(setDoc(doc(alice, 'moments/m_plus_too_long'), moment('alice', 'Alice', { text: 'x'.repeat(1001) })));
  await assertSucceeds(setDoc(doc(alice, 'moments/m_plus_anon'), moment('alice', 'Alice', { anonymous: true, authorName: '', authorPhoto: '' })));
  await assertSucceeds(updateDoc(doc(alice, 'chats/bigplus'), { participants: [...hundred, 'carol'] }));
  await env.withSecurityRulesDisabled(async ctx => { await updateDoc(doc(ctx.firestore(), 'users/alice'), { plus: false, skin: '' }); });
});

test('shop packs: server-written, owner reads, paid stickers and themes need the pack', async () => {
  const alice = as('alice'), bob = as('bob');
  const messages = uid => collection(as(uid), 'chats/alice_bob/messages');
  const sticker = value => message({ messageKind: 'sticker', text: '', sticker: value });
  // The free Basics pack works for everyone.
  await assertSucceeds(addDoc(messages('alice'), sticker('basics:hi')));
  // A paid pack stays locked until the payment server saves it.
  await assertFails(addDoc(messages('alice'), sticker('desi:chai')));
  await assertFails(addDoc(messages('alice'), sticker('unknown:chai')));
  await assertFails(addDoc(messages('alice'), sticker('desi:chai:extra')));
  await assertFails(addDoc(messages('alice'), message({ sticker: 'basics:hi' })));
  await assertFails(updateDoc(doc(alice, 'users/alice'), { skin: 'neon' }));
  await env.withSecurityRulesDisabled(async ctx => {
    await setDoc(doc(ctx.firestore(), 'purchases/alice/items/desi'), { productId: 'desi', type: 'stickers', amount: 1900, paymentId: 'plink_test', createdAt: soon(0) });
    await setDoc(doc(ctx.firestore(), 'purchases/alice/items/neon'), { productId: 'neon', type: 'themes', amount: 2900, paymentId: 'plink_test2', createdAt: soon(0) });
  });
  // Only the owner can read the packs, and the app cannot write them.
  await assertSucceeds(getDocs(collection(alice, 'purchases/alice/items')));
  await assertFails(getDoc(doc(bob, 'purchases/alice/items/desi')));
  await assertFails(setDoc(doc(alice, 'purchases/alice/items/love'), { productId: 'love', type: 'stickers', amount: 1900, paymentId: 'fake', createdAt: soon(0) }));
  // Owned packs unlock their stickers and themes.
  await assertSucceeds(addDoc(messages('alice'), sticker('desi:chai')));
  await assertFails(addDoc(messages('alice'), sticker('love:hug')));
  await assertSucceeds(updateDoc(doc(alice, 'users/alice'), { skin: 'neon' }));
  await assertFails(updateDoc(doc(alice, 'users/alice'), { skin: 'chai' }));
  await env.withSecurityRulesDisabled(async ctx => { await updateDoc(doc(ctx.firestore(), 'users/alice'), { skin: '' }); });
});

test('capsules: members only, entries locked until unlock time', async () => {
  const alice = as('alice'), bob = as('bob'), carol = as('carol');
  await assertSucceeds(setDoc(doc(alice, 'capsules/cap2'), { title: 'Future', description: '', creatorId: 'alice', creatorName: 'Alice', members: ['alice', 'bob'], unlockAt: soon(24 * HOUR), createdAt: serverTimestamp() }));
  await assertFails(setDoc(doc(alice, 'capsules/cap3'), { title: 'Past', description: '', creatorId: 'alice', creatorName: 'Alice', members: ['alice'], unlockAt: soon(-HOUR), createdAt: serverTimestamp() }));
  await assertFails(getDoc(doc(carol, 'capsules/cap1')));
  await assertSucceeds(setDoc(doc(bob, 'capsules/cap1/entries/e1'), { authorId: 'bob', name: 'Bob', text: 'remember this', mediaUrl: '', mediaType: '', createdAt: serverTimestamp() }));
  await assertFails(setDoc(doc(carol, 'capsules/cap1/entries/e2'), { authorId: 'carol', name: 'Carol', text: 'x', mediaUrl: '', mediaType: '', createdAt: serverTimestamp() }));
  await assertFails(getDoc(doc(bob, 'capsules/cap1/entries/e1')));
});

test('whispers are for the two people only, and typing meta is your own', async () => {
  const alice = as('alice'), bob = as('bob'), carol = as('carol');
  await assertSucceeds(setDoc(doc(carol, 'chats/grp1/whispers/w1'), { senderId: 'carol', participants: ['bob', 'carol'], text: 'psst', createdAt: serverTimestamp() }));
  await assertFails(getDoc(doc(alice, 'chats/grp1/whispers/w1')));
  await assertSucceeds(getDoc(doc(bob, 'chats/grp1/whispers/w1')));
  await assertFails(setDoc(doc(alice, 'chats/alice_bob/whispers/w2'), { senderId: 'alice', participants: ['alice', 'bob'], text: 'psst', createdAt: serverTimestamp() }));
  await assertSucceeds(setDoc(doc(alice, 'chats/alice_bob/meta/alice'), { typing: true, at: serverTimestamp() }));
  await assertFails(setDoc(doc(bob, 'chats/alice_bob/meta/alice'), { typing: true, at: serverTimestamp() }));
});
