/* ChatterX social: Moments, Discover, stories and the Orbit. */
let moments = [], publicMoments = [], momentsLoadedAt = 0, momentsBusy = false;
let momentUpload = null, momentAudience = 'public', momentsSig = '', discoverSig = '';
const momentExtras = new Map(), hydrating = new Set();

/* =====================  lifecycle  ===================== */
function socialStart() {
  moments = []; publicMoments = []; momentsLoadedAt = 0; momentsSig = ''; discoverSig = ''; momentsFriendSig = ''; momentsAgain = false; momentsBusy = false;
  momentExtras.clear();
  state.suggestions = []; state.searchResults = null; state.requests = state.requests || []; state.sent = [];
  startOrbitStats();
  loadMoments();
  loadSuggestions();
}
function socialStop() {
  orbitStatsStop?.(); orbitStatsStop = null;
  chatTimeStop();
  orbitLeave();
  Object.keys(orbitPending).forEach(k => delete orbitPending[k]);
  orbitSig = '';
}
function socialRedraw() {
  if (!state) return;
  drawStories();
  drawMoments();
  drawDiscover();
  drawRequests();
  drawOrbit();
}
function momentsEnter(view) {
  if (Date.now() - momentsLoadedAt > 45000) loadMoments();
  if (view === 'discover' && !(state.suggestions || []).length) loadSuggestions();
}

/* =====================  moments  ===================== */
function normMoment(doc) {
  const data = doc.data();
  return { id: doc.id, ...data, createdAt: tsMs(data.createdAt) || Date.now(), expiresAt: tsMs(data.expiresAt) };
}
const alive = m => !m.expiresAt || m.expiresAt > Date.now();

let momentsFriendSig = '', momentsAgain = false;
function momentsAfterFriends() {
  const sig = state.people.map(p => p.id).sort().join(',');
  if (sig === momentsFriendSig) return;
  momentsFriendSig = sig;
  loadMoments(true);
}
async function loadMoments(force = false) {
  if (!db || !currentUser) return;
  if (momentsBusy) { momentsAgain = true; return; }
  momentsBusy = true;
  const friendIds = state.people.map(p => p.id).slice(0, 30);
  try {
    const results = await Promise.all([ME(), ...friendIds].map(uid =>
      db.collection('moments').where('authorId', '==', uid).get().catch(error => { console.warn('Moments for', uid, error.code); return null; })));
    const map = new Map();
    results.forEach(snap => snap && snap.docs.forEach(doc => map.set(doc.id, normMoment(doc))));
    moments = [...map.values()].filter(alive).sort((a, b) => b.createdAt - a.createdAt);
  } catch (error) { console.warn('Could not load Moments:', error); }
  try {
    let snap;
    try {
      snap = await db.collection('moments').where('isPublic', '==', true).orderBy('createdAt', 'desc').limit(40).get();
    } catch (error) {
      console.warn('Public Moments need an index (open the link in this error to create it):', error);
      snap = await db.collection('moments').where('isPublic', '==', true).limit(60).get();
    }
    publicMoments = snap.docs.map(normMoment).filter(m => alive(m) && m.authorId !== ME()).sort((a, b) => b.createdAt - a.createdAt).slice(0, 30);
  } catch (error) {
    console.warn('Could not load public Moments:', error);
    publicMoments = [];
  }
  momentsBusy = false;
  momentsLoadedAt = Date.now();
  await loadProfiles([...moments, ...publicMoments].map(m => m.authorId));
  momentsSig = ''; discoverSig = '';
  drawStories(); drawMoments(); drawDiscover();
  [...moments, ...publicMoments].slice(0, 40).forEach(hydrateMoment);
  if (momentsAgain) { momentsAgain = false; loadMoments(true); }
}

async function hydrateMoment(m, again = false) {
  if (hydrating.has(m.id) && !again) return;
  hydrating.add(m.id);
  try {
    const ref = db.collection('moments').doc(m.id);
    const [likes, comments, relay] = await Promise.all([
      ref.collection('likes').get().catch(() => null),
      ref.collection('comments').orderBy('createdAt').limit(30).get().catch(() => null),
      m.isRelay ? ref.collection('relayEntries').limit(30).get().catch(() => null) : null
    ]);
    momentExtras.set(m.id, {
      likeCount: likes ? likes.size : 0,
      liked: likes ? likes.docs.some(doc => doc.id === ME()) : false,
      comments: comments ? comments.docs.map(doc => ({ id: doc.id, ...doc.data() })) : [],
      relay: relay ? relay.docs.map(doc => ({ id: doc.id, ...doc.data() })) : []
    });
    refreshCard(m.id);
    loadProfiles([...(comments?.docs || []).map(doc => doc.data().authorId), ...(relay?.docs || []).map(doc => doc.id)]);
  } catch (error) { console.warn('Moment details:', error); }
}

function momentCard(m) {
  const x = momentExtras.get(m.id) || {};
  const mine = m.authorId === ME();
  const hiddenAuthor = m.anonymous === true && !mine;
  const name = hiddenAuthor ? 'Someone' : nameOf(m.authorId, m.authorName || 'Friend');
  const photo = hiddenAuthor ? '' : (photoOf(m.authorId) || m.authorPhoto || '');
  const left = Math.max(0, (m.expiresAt || 0) - Date.now());
  const leftLabel = !m.expiresAt ? '' : left > 3600000 ? `${Math.round(left / 3600000)}h left` : `${Math.max(1, Math.round(left / 60000))}m left`;
  const replies = ((m.isRelay ? x.relay : x.comments) || []).filter(r => !window.Safety?.hidden(r.authorId || r.id));
  const audience = m.isPublic ? `${icon('globe')}Public` : `${icon('lock')}Friends`;
  return `<article class="moment-card" data-moment-card="${esc(m.id)}" data-author="${esc(m.authorId)}"><header class="moment-head">${avatar(name, photo)}<div class="moment-who"><strong>${esc(name)}</strong><small>${esc(timeAgo(m.createdAt))} · ${esc(leftLabel)} · <span class="aud">${audience}</span></small></div>${mine ? `<button class="icon-button flat mini" aria-label="Delete Moment" data-action="delete-moment" data-id="${esc(m.id)}">${icon('trash')}</button>` : `<button type="button" class="text-button safety-more" data-safety="person" data-uid="${esc(m.authorId)}" aria-label="Block or report">⋯</button>`}</header>${m.isRelay ? `<div class="relay-prompt">${icon('sparkles')}${esc(m.prompt || '')}</div>` : ''}${m.text ? `<p class="moment-text">${esc(m.text)}</p>` : ''}${m.mediaUrl ? `<div class="moment-media">${renderMedia(m.mediaUrl, m.mediaType || 'image')}</div>` : ''}${replies.length ? `<div class="moment-replies">${replies.map(r => `<p><strong>${esc(r.name || 'Friend')}</strong> ${esc(r.text || '')}</p>`).join('')}</div>` : ''}<footer class="moment-actions"><button type="button" class="${x.liked ? 'liked' : ''}" data-action="moment-like" data-id="${esc(m.id)}">${icon('heart')}<span>${x.likeCount || 0}</span></button><button type="button" data-action="moment-comment" data-id="${esc(m.id)}">${icon('comment')}<span>${m.isRelay ? 'Add to relay' : (replies.length || 'Reply')}</span></button></footer><div class="comment-box hidden"><input type="text" maxlength="300" placeholder="${m.isRelay ? 'Add your piece to the story…' : 'Write a reply…'}" data-for="${esc(m.id)}"><button class="send-button small" type="button" data-action="moment-send-comment" data-id="${esc(m.id)}" aria-label="Send">${icon('send')}</button></div></article>`;
}
function refreshCard(id) {
  const m = [...moments, ...publicMoments].find(item => item.id === id);
  if (!m) return;
  $$(`[data-moment-card="${CSS.escape(id)}"]`).forEach(node => {
    const box = $('.comment-box', node), input = $('input', node);
    const open = box && !box.classList.contains('hidden'), value = input?.value || '';
    const fresh = document.createElement('div');
    fresh.innerHTML = momentCard(m);
    const next = fresh.firstElementChild;
    if (open) { $('.comment-box', next).classList.remove('hidden'); $('input', next).value = value; }
    node.replaceWith(next);
    if (open && value) $('input', next).focus();
  });
}
function drawMoments() {
  const feed = $('#momentsFeed');
  if (!feed || !state) return;
  const list = moments.filter(m => !window.Safety?.hidden(m.authorId));
  const sig = list.map(m => m.id + (nameOf(m.authorId, '') || '') + photoOf(m.authorId)).join('|') + (state.photoURL || '');
  if (sig === momentsSig && feed.children.length) return;
  momentsSig = sig;
  feed.innerHTML = list.length ? list.map(momentCard).join('') : `<div class="empty-note"><span class="empty-ic">${icon('camera')}</span><strong>No Moments yet</strong><p>Share a little piece of your day. Your friends’ Moments will show up here.</p></div>`;
}
function drawDiscoverMoments() {
  const node = $('#discoverMoments');
  if (!node) return;
  const list = publicMoments.filter(m => !window.Safety?.hidden(m.authorId));
  node.innerHTML = list.length ? list.map(momentCard).join('') : `<div class="empty-note"><span class="empty-ic">${icon('globe')}</span><strong>No public Moments right now</strong><p>When people with public profiles post, you’ll see their Moments here.</p></div>`;
}
function drawStories() {
  const strip = $('#storyStrip');
  if (!strip || !state) return;
  const seen = new Set(), authors = [];
  moments.forEach(m => { if (m.authorId !== ME() && !m.anonymous && !window.Safety?.hidden(m.authorId) && !seen.has(m.authorId)) { seen.add(m.authorId); authors.push(m.authorId); } });
  const mine = moments.some(m => m.authorId === ME());
  strip.classList.toggle('hidden', false);
  strip.innerHTML = `<button class="story-item" data-action="new-moment" aria-label="Create a Moment"><span class="story-ring add ${mine ? 'has' : ''}">${avatar(state.name, state.photoURL)}<i class="story-plus">${icon('plus')}</i></span><small>Your Moment</small></button>${authors.map(uid => `<button class="story-item" data-story="${esc(uid)}"><span class="story-ring has">${avatar(nameOf(uid), photoOf(uid))}</span><small>${esc(nameOf(uid).split(' ')[0])}</small></button>`).join('')}`;
}

function newMomentDialog(relay = false) {
  momentUpload = null;
  const canBePublic = state.publicId !== false;
  momentAudience = canBePublic ? 'public' : 'friends';
  const maxText = state.plus ? 1000 : 500;
  showDialog(`<h2 class="dialog-title">${relay ? 'Start a Moment Relay' : 'Share a Moment'}</h2><p class="dialog-copy">${relay ? 'Ask a question and let your friends add to the story.' : 'Disappears after 24 hours.'}</p>${relay ? '<label class="field-label">Your question<input class="dialog-input" id="momentPrompt" maxlength="160" placeholder="What made you smile today?"></label>' : ''}<textarea class="dialog-input" id="momentText" rows="4" maxlength="${maxText}" placeholder="${relay ? 'Add some context (optional)…' : 'What’s happening in your world?'}"></textarea><div id="momentPreview" class="moment-preview hidden"></div><div class="capsule-tools"><button type="button" class="button-secondary" data-action="moment-attach">${icon('image')}Photo or video</button></div>${canBePublic ? `<div class="segmented" role="group" aria-label="Who can see this"><button type="button" class="selected" data-action="moment-audience" data-value="public">${icon('globe')}Public</button><button type="button" data-action="moment-audience" data-value="friends">${icon('users')}Friends only</button></div>` : `<p class="dialog-copy">${icon('lock')} Your profile is private, so only friends will see this.</p>`}${state.plus ? `<label class="person-row check moment-anon"><input type="checkbox" id="momentAnon"><span><strong>Hide my name</strong><small>Others see “Someone” instead of your name.</small></span></label>` : ''}<div class="dialog-actions"><button type="button" class="button-primary" data-action="moment-publish">${relay ? 'Start relay' : 'Share Moment'}</button></div>`);
}
async function publishMoment() {
  const relayInput = $('#momentPrompt');
  const text = $('#momentText').value.trim(), promptText = relayInput?.value.trim() || '';
  if (relayInput && !promptText) return toast('Add a question for your relay.');
  if (!text && !momentUpload && !relayInput) return toast('Write a thought or add a photo first.');
  const maxText = state.plus ? 1000 : 500;
  if (text.length > maxText) return toast(`Moments can be up to ${maxText} characters.`);
  const anon = !!$('#momentAnon')?.checked && !!state.plus;
  const button = $('[data-action="moment-publish"]'), label = button.textContent;
  button.disabled = true; button.textContent = 'Posting…';
  try {
    const media = momentUpload ? await uploadToCloudinary(momentUpload, p => { button.textContent = `Uploading ${Math.round(p * 100)}%`; }) : null;
    const stamp = firebase.firestore.FieldValue.serverTimestamp();
    const base = {
      authorId: ME(), text, mediaUrl: media?.url || '', mediaType: media?.type || '', createdAt: stamp,
      expiresAt: firebase.firestore.Timestamp.fromDate(new Date(Date.now() + 24 * 3600 * 1000)),
      isRelay: !!relayInput, prompt: promptText, anonymous: anon
    };
    const isPublic = state.publicId !== false && momentAudience === 'public';
    try {
      await db.collection('moments').add({ ...base, isPublic, authorName: anon ? '' : state.name, authorPhoto: anon ? '' : (state.photoURL || '') });
    } catch (error) {
      if (error.code !== 'permission-denied') throw error;
      await db.collection('moments').add(base);
      toast('Posted! Publish the updated Firestore rules to enable public Moments.');
    }
    momentUpload = null;
    if (typeof bumpStat === 'function') bumpStat('moments');
    closeDialog();
    toast(relayInput ? 'Your Moment Relay is live ✨' : 'Your Moment is live ✨');
    momentsLoadedAt = 0; momentsBusy = false;
    loadMoments(true);
  } catch (error) {
    console.error(error);
    button.disabled = false; button.textContent = label;
    toast(error.message || 'Could not post your Moment.');
  }
}
async function toggleLike(id) {
  const x = momentExtras.get(id) || { likeCount: 0, liked: false, comments: [], relay: [] };
  const was = !!x.liked;
  x.liked = !was; x.likeCount = Math.max(0, (x.likeCount || 0) + (was ? -1 : 1));
  momentExtras.set(id, x); refreshCard(id);
  try {
    const ref = db.collection('moments').doc(id).collection('likes').doc(ME());
    if (was) await ref.delete(); else await ref.set({ uid: ME(), createdAt: firebase.firestore.FieldValue.serverTimestamp() });
  } catch (error) {
    console.warn(error);
    x.liked = was; x.likeCount = Math.max(0, x.likeCount + (was ? 1 : -1)); refreshCard(id);
    toast('Could not update your like.');
  }
}
async function sendMomentComment(id, node) {
  const input = $('input', node.closest('.moment-card')), text = input.value.trim();
  if (!text) return;
  const m = [...moments, ...publicMoments].find(item => item.id === id);
  input.value = '';
  try {
    const ref = db.collection('moments').doc(id);
    if (m?.isRelay) await ref.collection('relayEntries').doc(ME()).set({ authorId: ME(), name: state.name, text: text.slice(0, 300), mediaUrl: '', mediaType: '', createdAt: firebase.firestore.FieldValue.serverTimestamp() });
    else await ref.collection('comments').add({ authorId: ME(), name: state.name, text: text.slice(0, 500), createdAt: firebase.firestore.FieldValue.serverTimestamp() });
    toast(m?.isRelay ? 'You added to the relay!' : 'Reply added.');
    await hydrateMoment(m, true);
  } catch (error) {
    console.error(error);
    toast(m?.isRelay && error.code === 'permission-denied' ? 'You already added to this relay.' : 'Could not add your reply.');
  }
}
async function syncMomentPrivacy(isPublic) {
  if (isPublic || !db) return;
  try {
    const snap = await db.collection('moments').where('authorId', '==', ME()).get();
    const batch = db.batch();
    snap.docs.filter(doc => alive(normMoment(doc))).forEach(doc => batch.update(doc.ref, { isPublic: false }));
    await batch.commit();
    momentsLoadedAt = 0;
  } catch (error) { console.warn('Could not update Moment privacy:', error); }
}

/* =====================  discover  ===================== */
async function loadSuggestions() {
  if (!db || !currentUser) return;
  try {
    const snap = await db.collection('users').where('isPublic', '==', true).limit(40).get();
    const friends = new Set(state.people.map(p => p.id));
    const list = snap.docs.filter(doc => doc.id !== ME() && !friends.has(doc.id)).map(doc => ({ id: doc.id, ...doc.data() }));
    list.forEach(p => profiles.set(p.id, { ...(profiles.get(p.id) || {}), ...p }));
    for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
    state.suggestions = list.slice(0, 12);
    drawDiscover();
  } catch (error) { console.warn('Could not load suggestions:', error); }
}
function personCard(person) {
  const friend = state.people.some(f => f.id === person.id);
  const sent = (state.sent || []).includes(person.id);
  const action = friend ? `<button class="button-secondary" data-action="message-user" data-uid="${esc(person.id)}">Message</button>`
    : sent ? '<button class="button-secondary" disabled>Requested</button>'
    : `<button class="button-primary" data-action="add-friend" data-id="${esc(person.id)}">${icon('user-plus')}Add friend</button>`;
  return `<article class="person-card">${avatar(person.name, person.photoURL, 'lg')}<strong>${esc(person.name || 'ChatterX member')}</strong><small>${esc(person.bio || person.friendId || 'On ChatterX')}</small>${action}<button type="button" class="text-button safety-link" data-safety="person" data-uid="${esc(person.id)}">Block or report</button></article>`;
}
function drawRequests() {
  const section = $('#friendRequestsSection');
  if (!section || !state) return;
  const rows = state.requests || [];
  section.classList.toggle('hidden', !rows.length);
  $('#friendRequestCount').textContent = rows.length ? `${rows.length} new` : '';
  $('#friendRequestsList').innerHTML = rows.map(row => `<article class="person-card">${avatar(row.name, row.photoURL, 'lg')}<strong>${esc(row.name)}</strong><small>Wants to connect</small><div class="card-actions"><button class="button-primary" data-action="accept-friend" data-id="${esc(row.id)}">Accept</button><button class="button-secondary" data-action="decline-friend" data-id="${esc(row.id)}">Decline</button></div></article>`).join('');
}
function drawDiscover() {
  if (!state) return;
  const grid = $('#peopleGrid');
  if (grid) grid.innerHTML = (state.suggestions || []).filter(p => !window.Safety?.hidden(p.id) && !state.people.some(f => f.id === p.id) && !(state.requests || []).some(r => r.from === p.id)).map(personCard).join('') || `<div class="empty-note"><span class="empty-ic">${icon('users')}</span><strong>No new people to show</strong><p>Search by name or Friend ID, or share your own ID.</p></div>`;
  const results = state.searchResults?.filter(p => !window.Safety?.hidden(p.id));
  $('#searchResultsSection')?.classList.toggle('hidden', !results);
  if (results) $('#searchResults').innerHTML = results.map(personCard).join('') || '<div class="empty-note"><strong>No public profile found</strong><p>Only people with a public profile can be found. If you know their Friend ID (CX-XXXXXX), search that instead.</p></div>';
  const sig = publicMoments.filter(m => !window.Safety?.hidden(m.authorId)).map(m => m.id + photoOf(m.authorId)).join('|');
  if (sig !== discoverSig) { discoverSig = sig; drawDiscoverMoments(); }
}
// Walks through public profiles a page at a time, so a common name still matches
// beyond the first page. Stops as soon as there are enough people to show.
const SEARCH_PAGE = 300, SEARCH_PAGES = 6, SEARCH_RESULTS = 12;
async function findPeopleByName(query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = [];
  let cursor = null;
  for (let page = 0; page < SEARCH_PAGES; page++) {
    let ref = db.collection('users').where('isPublic', '==', true).limit(SEARCH_PAGE);
    if (cursor) ref = ref.startAfter(cursor);
    const snap = await ref.get();
    if (!snap.size) break;
    cursor = snap.docs[snap.docs.length - 1];
    for (const doc of snap.docs) {
      if (doc.id === ME()) continue;
      const name = String(doc.data().name || '').toLowerCase();
      if (words.every(word => name.includes(word))) found.push({ id: doc.id, ...doc.data() });
    }
    if (found.length >= SEARCH_RESULTS) break;
  }
  return found.slice(0, SEARCH_RESULTS);
}
async function searchPeople() {
  const query = $('#peopleSearch').value.trim();
  if (!query) return toast('Enter a name or Friend ID.');
  const button = $('#peopleSearchButton');
  if (button) button.disabled = true;
  try {
    let found = [];
    if (/^CX-[A-HJ-NP-Z2-9]{6}$/i.test(query)) {
      const idDoc = await db.collection('friendIds').doc(query.toUpperCase()).get();
      if (idDoc.exists && idDoc.data().uid !== ME()) {
        const profile = await db.collection('users').doc(idDoc.data().uid).get();
        if (profile.exists && profile.data().isPublic !== false) found = [{ id: profile.id, ...profile.data() }];
      }
    } else {
      found = await findPeopleByName(query);
    }
    found.forEach(p => profiles.set(p.id, { ...(profiles.get(p.id) || {}), ...p }));
    state.searchResults = found;
    drawDiscover();
  } catch (error) {
    console.error(error);
    toast('Could not search right now. Check your connection and Firestore rules.');
  } finally {
    if (button) button.disabled = false;
  }
}

/* =====================  orbit: stats  ===================== */
const orbitPending = {};
let orbitLoaded = false, orbitStatsStop = null, orbitSig = '', orbitFocusUid = null, orbitActive = false, meteorTimer = null;
let chatTimeUid = null, chatTimeTick = null, chatTimeFlush = null;
const seeding = new Set();

function startOrbitStats() {
  orbitStatsStop?.(); orbitLoaded = false;
  orbitStatsStop = db.collection('users').doc(ME()).collection('orbit').onSnapshot(snapshot => {
    snapshot.docs.forEach(doc => { const v = doc.data(); state.orbit[doc.id] = { seconds: v.seconds || 0, sent: v.sent }; });
    orbitLoaded = true;
    save();
    orbitAfterFriends();
    drawOrbit();
  }, error => console.warn('Orbit stats unavailable (check Firestore rules):', error.code));
}
function chatTimeStart(chat) {
  chatTimeStop();
  if (chat.group || !chat.otherId) return;
  chatTimeUid = chat.otherId;
  chatTimeTick = setInterval(() => {
    if (document.visibilityState === 'visible') orbitPending[chatTimeUid] = (orbitPending[chatTimeUid] || 0) + 5;
  }, 5000);
  chatTimeFlush = setInterval(flushChatTime, 30000);
}
function chatTimeStop() {
  clearInterval(chatTimeTick); clearInterval(chatTimeFlush);
  flushChatTime();
  chatTimeUid = null;
}
async function flushChatTime() {
  for (const uid of Object.keys(orbitPending)) {
    const n = orbitPending[uid];
    if (!n || !db || !currentUser) continue;
    orbitPending[uid] = 0;
    state.orbit[uid] = { ...(state.orbit[uid] || {}), seconds: ((state.orbit[uid] || {}).seconds || 0) + n };
    save();
    try {
      await db.collection('users').doc(ME()).collection('orbit').doc(uid).set({
        seconds: firebase.firestore.FieldValue.increment(n), updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      }, { merge: true });
    } catch (error) { console.warn('Could not save screen time:', error.code); }
  }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushChatTime(); });
window.addEventListener('pagehide', flushChatTime);

function orbitRecordSent(chat) {
  if (!chat || chat.group || !chat.otherId || !db) return;
  const uid = chat.otherId;
  state.orbit[uid] = { ...(state.orbit[uid] || {}), sent: ((state.orbit[uid] || {}).sent || 0) + 1 };
  save();
  db.collection('users').doc(ME()).collection('orbit').doc(uid).set({
    sent: firebase.firestore.FieldValue.increment(1), updatedAt: firebase.firestore.FieldValue.serverTimestamp()
  }, { merge: true }).catch(error => console.warn('Could not save sent count:', error.code));
  drawOrbit();
}
// Seed the sent-message count once for friends you were already chatting with.
async function seedSent(uid) {
  if (seeding.has(uid)) return;
  seeding.add(uid);
  try {
    const cid = [ME(), uid].sort().join('_');
    const query = db.collection('chats').doc(cid).collection('messages').where('senderId', '==', ME());
    let n = 0;
    if (typeof query.count === 'function') n = (await query.count().get()).data().count;
    else n = (await query.limit(2000).get()).size;
    await db.collection('users').doc(ME()).collection('orbit').doc(uid).set({ sent: n }, { merge: true });
  } catch (error) { /* chat may not exist yet: that's fine */ }
}
function orbitAfterFriends() {
  if (!db || !state) return;
  if (orbitLoaded) state.people.forEach(p => { if (state.orbit[p.id]?.sent === undefined) seedSent(p.id); });
  drawOrbit();
}
function orbitFriends() {
  return state.people.map(p => {
    const o = state.orbit[p.id] || {};
    return { ...p, name: nameOf(p.id, p.name || 'Friend'), photoURL: photoOf(p.id) || p.photoURL || '', seconds: (o.seconds || 0) + (orbitPending[p.id] || 0), sent: o.sent || 0, since: p.friendSince || 0 };
  }).sort((a, b) => b.seconds - a.seconds || b.sent - a.sent || (a.since || Infinity) - (b.since || Infinity));
}

/* =====================  orbit: drawing  ===================== */
// Fits every friend on rings around you. Sizes are percentages of the stage width.
function orbitLayout(n) {
  if (!n) return { size: 0, rings: [] };
  let size = 14, radii = [], room = [];
  for (; ; size -= 0.5) {
    const min = 9 + size / 2 + 1, max = 48 - size / 2;
    const slots = Math.floor((max - min) / (size * 1.1)) + 1;
    radii = Array.from({ length: slots }, (_, i) => slots === 1 ? (min + max) / 2 : min + i * (max - min) / (slots - 1));
    room = radii.map(r => Math.floor(2 * Math.PI * r / (size * 1.25)));
    if (room.reduce((a, b) => a + b, 0) >= n || size <= 4) break;
  }
  // As few rings as needed, but up to three so a few friends still look like a solar system.
  let used = 1;
  while (used < radii.length && room.slice(0, used).reduce((a, b) => a + b, 0) < n) used++;
  used = Math.max(used, Math.min(n, radii.length, 3));
  const pick = Array.from({ length: used }, (_, i) => used === 1 ? Math.floor(radii.length / 2) : Math.round(i * (radii.length - 1) / (used - 1)));
  const rings = pick.map(i => ({ r: radii[i], room: room[i], count: 1 }));
  for (let left = n - used; left > 0; left--) {
    rings.reduce((best, ring) => ring.count / ring.room < best.count / best.room ? ring : best).count++;
  }
  return { size, rings };
}
function drawOrbit() {
  const stage = $('#friendOrbit');
  if (!stage || !state) return;
  const friends = orbitFriends();
  $('#orbitFriendCount').textContent = `${friends.length} ${friends.length === 1 ? 'friend' : 'friends'}`;
  if (typeof drawAchievements === 'function') drawAchievements(friends);
  const max = Math.max(1, ...friends.map(f => f.seconds));
  $('#orbitFriends').innerHTML = friends.map((f, i) => `<button class="orbit-row" data-orbit-uid="${esc(f.id)}"><span class="rank">${i + 1}</span>${avatar(f.name, f.photoURL)}<span class="orbit-row-copy"><strong>${esc(f.name)}</strong><small>${esc(fmtDuration(f.seconds))} chatting · ${f.sent.toLocaleString()} sent</small>${typeof friendBadgeChips === 'function' ? friendBadgeChips(f, i) : ''}</span><span class="orbit-bar"><i style="width:${Math.max(3, f.seconds / max * 100)}%"></i></span></button>`).join('') || `<div class="empty-note"><span class="empty-ic">${icon('planet', 'ic-planet')}</span><strong>No planets yet</strong><p>Add friends in Discover. The ones you chat with most will orbit closest to you.</p><button class="button-primary" data-action="go-discover">Find people</button></div>`;
  const sig = friends.map(f => f.id + f.photoURL + f.name).join('|') + '|' + (state.photoURL || '') + state.name;
  if (sig === orbitSig || orbitFocusUid) return;
  orbitSig = sig;
  const n = friends.length;
  const { size, rings } = orbitLayout(n);
  let next = 0; // friends are sorted, so the ones you chat with most take the inner rings
  const tracks = rings.map(({ r, count }, ring) => friends.slice(next, next += count).map((f, i) => {
    const dur = 45 + ring * 15, phase = (i / count + ring * 0.13).toFixed(3);
    return `<div class="orbit-track${i ? ' twin' : ''}" style="--r:${r.toFixed(2)};--dur:${dur}s;--phase:${phase}"><button class="planet" data-orbit-uid="${esc(f.id)}" style="--size:${size}" aria-label="${esc(f.name)}"><span class="planet-spin">${avatar(f.name, f.photoURL, 'fill')}${n > 8 ? '' : `<span class="planet-name">${esc(f.name.split(' ')[0])}</span>`}</span></button></div>`;
  }).join('')).join('');
  stage.innerHTML = `<div class="orbit-sky"></div><div class="orbit-meteors"></div><div class="orbit-core-glow"></div>${tracks}<div class="orbit-sun">${avatar(state.name, state.photoURL, 'fill')}<span class="sun-label">You</span></div>${n ? '' : '<p class="orbit-empty">Your friends will appear here once you add them.</p>'}<div class="orbit-focus hidden"></div>`;
}
function orbitEnter() {
  orbitActive = true;
  drawOrbit();
  scheduleMeteor();
}
function orbitLeave() {
  orbitActive = false;
  clearTimeout(meteorTimer);
  if (orbitFocusUid) { orbitFocusUid = null; $('#friendOrbit')?.classList.remove('is-focused'); orbitSig = ''; }
}
function scheduleMeteor() {
  clearTimeout(meteorTimer);
  if (!orbitActive || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  meteorTimer = setTimeout(() => { spawnMeteor(); scheduleMeteor(); }, 3000 + Math.random() * 6000);
}
function spawnMeteor() {
  const box = $('#friendOrbit .orbit-meteors');
  if (!box || document.hidden) return;
  const meteor = document.createElement('i');
  meteor.className = 'meteor';
  meteor.style.setProperty('--x', (35 + Math.random() * 60) + '%');
  meteor.style.setProperty('--y', (Math.random() * 45) + '%');
  meteor.style.setProperty('--len', (80 + Math.random() * 70) + 'px');
  meteor.addEventListener('animationend', () => meteor.remove());
  box.append(meteor);
}

/* =====================  orbit: zoom into a friend  ===================== */
function orbitFocus(uid) {
  const stage = $('#friendOrbit');
  if (!stage || orbitFocusUid) return;
  const friends = orbitFriends(), index = friends.findIndex(f => f.id === uid);
  if (index < 0) return;
  const f = friends[index];
  orbitFocusUid = uid;
  const layer = $('.orbit-focus', stage);
  const sr = stage.getBoundingClientRect();
  const planet = $(`[data-orbit-uid="${CSS.escape(uid)}"].planet`, stage);
  const pr = planet ? planet.getBoundingClientRect() : { left: sr.left + sr.width / 2 - 20, top: sr.top + sr.height / 2 - 20, width: 40, height: 40 };
  const D = Math.min(sr.width * 0.78, 320);
  const top = Math.max(12, (sr.height - (D + 62)) / 2);
  const cx = sr.width / 2, cy = top + D / 2;
  const since = f.since ? new Date(f.since) : null;
  const days = since ? Math.max(0, Math.floor((Date.now() - f.since) / 86400000)) : 0;
  layer.innerHTML = `<div class="focus-dim"></div><div class="focus-planet" style="width:${D}px;height:${D}px;left:${cx}px;top:${cy}px">${avatar(f.name, f.photoURL, 'fill')}</div><div class="focus-card" style="width:${D}px;height:${D}px;left:${cx}px;top:${cy}px"><div class="focus-inner"><span class="focus-rank">#${index + 1} closest orbit</span><h3>${esc(f.name)}</h3><dl><div><dt>Friends since</dt><dd>${since ? esc(since.toLocaleDateString([], { dateStyle: 'medium' })) : 'Just now'}${since ? `<small> · ${days === 0 ? 'today' : days + (days === 1 ? ' day' : ' days')}</small>` : ''}</dd></div><div><dt>Time chatting</dt><dd>${esc(fmtDuration(f.seconds))}</dd></div><div><dt>Messages you sent</dt><dd>${f.sent.toLocaleString()}</dd></div></dl>${typeof friendBadgeChips === 'function' ? friendBadgeChips(f, index) : ''}</div></div><div class="focus-actions" style="top:${top + D + 14}px"><button class="button-primary" data-action="orbit-chat" data-uid="${esc(uid)}">${icon('send')}Message</button><button class="button-secondary" data-action="orbit-close">Back to orbit</button></div>`;
  layer.classList.remove('hidden');
  stage.classList.add('is-focused');
  layer.getBoundingClientRect(); // flush styles
  layer.classList.add('on');
  const fp = $('.focus-planet', layer), card = $('.focus-card', layer);
  const fromX = pr.left + pr.width / 2 - sr.left - cx, fromY = pr.top + pr.height / 2 - sr.top - cy, scale0 = Math.max(0.05, pr.width / D);
  const quick = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const zoom = fp.animate([
    { transform: `translate(-50%,-50%) translate(${fromX}px,${fromY}px) scale(${scale0})` },
    { transform: 'translate(-50%,-50%) translate(0,0) scale(1)' }
  ], { duration: quick ? 1 : 760, easing: 'cubic-bezier(.2,.85,.25,1)', fill: 'forwards' });
  zoom.finished.then(() => {
    if (orbitFocusUid !== uid) return;
    $('.avatar', fp)?.animate([{ opacity: 1, transform: 'scale(1)', filter: 'blur(0)' }, { opacity: 0, transform: 'scale(1.18)', filter: 'blur(12px)' }], { duration: quick ? 1 : 650, easing: 'ease-in', fill: 'forwards' });
    fp.classList.add('revealed');
    card.classList.add('show');
    $('.focus-actions', layer).classList.add('show');
  }).catch(() => {});
}
function orbitUnfocus() {
  const stage = $('#friendOrbit'), uid = orbitFocusUid;
  if (!stage || !uid) return;
  const layer = $('.orbit-focus', stage), fp = $('.focus-planet', layer), card = $('.focus-card', layer);
  const planet = $(`[data-orbit-uid="${CSS.escape(uid)}"].planet`, stage);
  const sr = stage.getBoundingClientRect(), D = fp.offsetWidth;
  const cx = parseFloat(fp.style.left), cy = parseFloat(fp.style.top);
  const pr = planet ? planet.getBoundingClientRect() : { left: sr.left + sr.width / 2 - 20, top: sr.top + sr.height / 2 - 20, width: 40, height: 40 };
  const toX = pr.left + pr.width / 2 - sr.left - cx, toY = pr.top + pr.height / 2 - sr.top - cy, scale1 = Math.max(0.05, pr.width / D);
  card.classList.remove('show'); $('.focus-actions', layer).classList.remove('show');
  fp.classList.remove('revealed');
  $('.avatar', fp)?.getAnimations().forEach(a => a.cancel());
  $('.avatar', fp)?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 250, fill: 'forwards' });
  fp.getAnimations().forEach(a => a.cancel());
  fp.animate([
    { transform: 'translate(-50%,-50%) translate(0,0) scale(1)', opacity: 1 },
    { transform: `translate(-50%,-50%) translate(${toX}px,${toY}px) scale(${scale1})`, opacity: 1 }
  ], { duration: 560, easing: 'cubic-bezier(.5,0,.2,1)', fill: 'forwards' }).finished.then(() => {
    layer.classList.remove('on'); layer.classList.add('hidden'); layer.innerHTML = '';
    stage.classList.remove('is-focused');
    orbitFocusUid = null; orbitSig = '';
    drawOrbit();
  }).catch(() => {});
}

/* =====================  click handling for this module  ===================== */
document.addEventListener('click', event => {
  const orbitTarget = event.target.closest('[data-orbit-uid]');
  if (orbitTarget && !event.target.closest('[data-action]')) {
    const uid = orbitTarget.dataset.orbitUid;
    if (orbitTarget.classList.contains('orbit-row')) { $('#friendOrbit').scrollIntoView({ behavior: 'smooth', block: 'center' }); setTimeout(() => orbitFocus(uid), 350); }
    else orbitFocus(uid);
    return;
  }
  const story = event.target.closest('[data-story]');
  if (story) {
    switchView('moments');
    setTimeout(() => { const card = $(`#momentsFeed [data-author="${CSS.escape(story.dataset.story)}"]`); card?.scrollIntoView({ behavior: 'smooth', block: 'center' }); card?.classList.add('flash'); setTimeout(() => card?.classList.remove('flash'), 1600); }, 120);
    return;
  }
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const id = button.dataset.id, uid = button.dataset.uid;
  switch (button.dataset.action) {
    case 'new-moment': return newMomentDialog(false);
    case 'relay-create': return newMomentDialog(true);
    case 'moment-attach': return $('#momentMediaInput').click();
    case 'moment-audience':
      momentAudience = button.dataset.value;
      $$('[data-action="moment-audience"]').forEach(b => b.classList.toggle('selected', b === button));
      return;
    case 'moment-publish': return publishMoment();
    case 'refresh-moments': toast('Refreshing…'); momentsBusy = false; return loadMoments(true);
    case 'delete-moment':
      if (!id || !confirm('Delete this Moment?')) return;
      db.collection('moments').doc(id).delete().then(() => { moments = moments.filter(m => m.id !== id); momentsSig = ''; drawMoments(); drawStories(); toast('Moment deleted.'); }).catch(() => toast('Could not delete the Moment.'));
      return;
    case 'moment-like': return toggleLike(id);
    case 'moment-comment': {
      const box = $('.comment-box', button.closest('.moment-card'));
      box.classList.toggle('hidden');
      if (!box.classList.contains('hidden')) $('input', box).focus();
      return;
    }
    case 'moment-send-comment': return sendMomentComment(id, button);
    case 'add-friend': return sendFriendRequest(id);
    case 'accept-friend': return answerFriendRequest(id, true);
    case 'decline-friend': return answerFriendRequest(id, false);
    case 'message-user': return startDirectChat(uid);
    case 'clear-search': state.searchResults = null; $('#peopleSearch').value = ''; return drawDiscover();
    case 'see-orbit': closeDialog(); switchView('orbit'); setTimeout(() => orbitFocus(uid), 600); return;
    case 'orbit-chat': orbitUnfocus(); return setTimeout(() => startDirectChat(uid), 300);
    case 'orbit-close': return orbitUnfocus();
  }
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && orbitFocusUid) orbitUnfocus();
  if (event.key === 'Enter' && event.target.matches('.comment-box input')) { event.preventDefault(); sendMomentComment(event.target.dataset.for, event.target); }
  if (event.key === 'Enter' && event.target.id === 'peopleSearch') searchPeople();
});
$('#peopleSearchButton')?.addEventListener('click', searchPeople);
$('#refreshPeople')?.addEventListener('click', () => { loadSuggestions(); toast('Finding new people…'); });
$('#momentMediaInput')?.addEventListener('change', event => {
  momentUpload = event.target.files?.[0] || null;
  event.target.value = '';
  const preview = $('#momentPreview');
  if (!preview) return;
  if (!momentUpload) return preview.classList.add('hidden');
  const url = URL.createObjectURL(momentUpload);
  preview.innerHTML = momentUpload.type.startsWith('video/') ? `<video src="${url}" muted playsinline></video>` : `<img src="${url}" alt="">`;
  preview.classList.remove('hidden');
});
$('#appDialog')?.addEventListener('close', () => { momentUpload = null; });
