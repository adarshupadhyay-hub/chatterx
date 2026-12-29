/* ChatterX safety: block, report, removed accounts, and friends-only group adds. */
(() => {
  const blocked = new Map(), gone = new Set();
  const kept = { conversations: [], people: [], requests: [] };
  const stamp = () => firebase.firestore.FieldValue.serverTimestamp();
  const myBlocks = () => db.collection('users').doc(ME()).collection('blocked');

  const isBlocked = uid => blocked.has(uid);
  const isGone = uid => gone.has(uid);
  const hidden = uid => !!uid && uid !== ME() && (blocked.has(uid) || gone.has(uid));
  const shows = {
    conversations: chat => chat.group || !hidden(chat.otherId),
    people: person => !hidden(person.id),
    requests: row => !hidden(row.from)
  };

  // Remember the full list, hand back only what should be on screen.
  function keep(name, list) {
    kept[name] = list;
    return list.filter(shows[name]);
  }
  function refilter() {
    if (!state) return;
    Object.keys(kept).forEach(name => {
      const all = new Map([...kept[name], ...(state[name] || [])].map(item => [item.id, item]));
      kept[name] = [...all.values()];
      state[name] = kept[name].filter(shows[name]);
    });
  }
  function refresh() {
    if (!state) return;
    refilter();
    if (typeof momentsSig !== 'undefined') { momentsSig = ''; discoverSig = ''; }
    if (selectedId && !getChat()) hideChat();
    redrawAll();
    updateBadges();
    $('#profileFriendCount').textContent = state.people.length;
  }

  /* ---------- removed accounts ---------- */
  // Every profile is created together with a Friend ID, so an ID with no profile means the profile was deleted.
  async function wasRemoved(uid) {
    const ids = await db.collection('friendIds').where('uid', '==', uid).limit(1).get();
    return !ids.empty && !ids.metadata?.fromCache;
  }
  async function kick() {
    try { localStorage.removeItem(`chatterx-state-${ME()}`); } catch {}
    window.ChatterCalls?.stop();
    closeDialog();
    await auth.signOut();
    showAuthError('This account was removed from ChatterX.');
  }
  function markGone(uid) { if (uid && uid !== ME()) gone.add(uid); }

  function start() {
    blocked.clear(); gone.clear();
    Object.keys(kept).forEach(name => { kept[name] = []; });
    if (!db || !currentUser || currentUser.isPreview) return;
    let seen = false;
    subscriptions.push(db.collection('users').doc(ME()).onSnapshot(snap => {
      if (snap.exists) seen = true;
      else if (seen && !snap.metadata?.fromCache && !snap.metadata?.hasPendingWrites) kick();
    }, () => {}));
    subscriptions.push(myBlocks().onSnapshot(snapshot => {
      blocked.clear();
      snapshot.docs.forEach(doc => blocked.set(doc.id, doc.data()?.name || 'ChatterX member'));
      refresh();
    }, error => console.warn('Could not load blocked list:', error.code || error)));
  }

  /* ---------- block ---------- */
  async function block(uid) {
    if (!db || !uid || uid === ME()) return false;
    const name = nameOf(uid, 'ChatterX member').slice(0, 40);
    try {
      await myBlocks().doc(uid).set({ name, createdAt: stamp() });
    } catch (error) {
      console.error(error);
      toast('Could not block. Publish the new Firestore rules first.');
      return false;
    }
    blocked.set(uid, name);
    // Ends the friendship on both sides, so neither can add the other back quietly.
    const mine = db.collection('users').doc(ME()).collection('friends').doc(uid);
    const theirs = db.collection('users').doc(uid).collection('friends').doc(ME());
    const requests = db.collection('friendRequests');
    for (const ref of [theirs, mine, requests.doc(`${ME()}_${uid}`), requests.doc(`${uid}_${ME()}`)]) {
      try { await ref.delete(); } catch (error) { console.warn('Unfriend:', error.code || error); }
    }
    refresh();
    toast(`${name} is blocked.`);
    return true;
  }
  async function unblock(uid) {
    try {
      await myBlocks().doc(uid).delete();
      blocked.delete(uid);
      refresh();
      toast('Unblocked. Send a friend request to connect again.');
    } catch (error) {
      console.error(error);
      toast('Could not unblock.');
    }
  }

  /* ---------- dialogs ---------- */
  const button = (action, label, uid, cls = 'button-secondary') =>
    `<button type="button" class="${cls}" data-safety="${action}" data-uid="${esc(uid)}">${label}</button>`;
  const actionsFor = uid => (blocked.has(uid) ? button('unblock', 'Unblock', uid) : button('block', 'Block', uid, 'button-secondary danger'))
    + button('report', 'Report', uid, 'button-secondary danger');

  function personDialog(uid) {
    const name = nameOf(uid, blocked.get(uid) || 'ChatterX member');
    const friend = state.people.some(p => p.id === uid);
    const add = friend || blocked.has(uid) ? '' : (state.sent || []).includes(uid)
      ? '<button type="button" class="button-secondary" disabled>Requested</button>' : button('add', 'Add friend', uid, 'button-primary');
    showDialog(`<div class="details-head">${avatar(name, photoOf(uid), 'xl')}<h2 class="dialog-title">${esc(name)}</h2></div><div class="dialog-actions">${add}${actionsFor(uid)}</div>`);
  }
  function reportDialog(uid) {
    const reasons = ['Spam', 'Bullying or harassment', 'Inappropriate content', 'Pretending to be someone else', 'Something else'];
    showDialog(`<h2 class="dialog-title">Report ${esc(nameOf(uid, 'this person'))}</h2><p class="dialog-copy">Only the ChatterX team sees this. They are not told who reported them.</p><label class="field-label">Reason<select class="dialog-input" id="reportReason">${reasons.map(r => `<option>${r}</option>`).join('')}</select></label><label class="field-label">What happened? (optional)<textarea class="dialog-input" id="reportDetails" maxlength="500" rows="3"></textarea></label>${blocked.has(uid) ? '' : '<label class="person-row check"><input type="checkbox" id="reportBlock" checked><span><strong>Also block them</strong></span></label>'}<div class="dialog-actions">${button('send-report', 'Send report', uid, 'button-primary')}</div>`);
  }
  async function sendReport(uid) {
    const reason = $('#reportReason').value, details = $('#reportDetails').value.trim().slice(0, 500);
    const alsoBlock = !!$('#reportBlock')?.checked;
    try {
      await db.collection('reports').add({
        from: ME(), fromName: state.name.slice(0, 40), about: uid, aboutName: nameOf(uid, 'ChatterX member').slice(0, 40),
        reason, details, chatId: selectedId || '', createdAt: stamp()
      });
    } catch (error) {
      console.error(error);
      return toast('Could not send the report. Publish the new Firestore rules first.');
    }
    closeDialog();
    if (alsoBlock) await block(uid);
    toast('Report sent. Thank you.');
  }
  function blockedDialog() {
    const rows = [...blocked].map(([uid, name]) => `<div class="person-row static">${avatar(name, '')}<span><strong>${esc(name)}</strong></span>${button('unblock-list', 'Unblock', uid)}</div>`).join('');
    showDialog(`<h2 class="dialog-title">Blocked people</h2><div class="dialog-list">${rows || '<p class="dialog-copy">You have not blocked anyone.</p>'}</div>`);
  }

  /* ---------- groups ---------- */
  // The rules let an admin add one friend per write, so add them one by one.
  async function addMembers(chatId, ids) {
    let added = 0;
    for (const uid of ids) {
      try {
        await db.collection('chats').doc(chatId).update({ participants: firebase.firestore.FieldValue.arrayUnion(uid), updatedAt: stamp() });
        added++;
      } catch (error) { console.warn('Could not add member:', error.code || error); }
    }
    if (added < ids.length) toast('Some people could not be added. Only your friends can be added.');
    return added;
  }
  const addable = chat => state.people.filter(person => !(chat.members || []).includes(person.id));
  function addMembersDialog() {
    const chat = getChat();
    if (!chat?.group) return;
    const rows = addable(chat).map(person => `<label class="person-row check"><input type="checkbox" value="${esc(person.id)}">${avatar(person.name, person.photoURL)}<span><strong>${esc(person.name || 'Friend')}</strong></span></label>`).join('');
    showDialog(`<h2 class="dialog-title">Add friends</h2><div class="dialog-list" id="addFriends">${rows || '<p class="dialog-copy">All your friends are already here.</p>'}</div>${rows ? `<div class="dialog-actions">${button('add-members', 'Add to group', chat.firestoreId, 'button-primary')}</div>` : ''}`);
  }

  document.addEventListener('click', async event => {
    const node = event.target.closest('[data-safety]');
    if (!node || !state) return;
    const uid = node.dataset.uid;
    switch (node.dataset.safety) {
      case 'person': return personDialog(uid);
      case 'add': closeDialog(); return sendFriendRequest(uid);
      case 'block':
        if (!confirm(`Block ${nameOf(uid, 'this person')}? You will stop seeing each other's messages, calls and friendship.`)) return;
        closeDialog(); return block(uid);
      case 'unblock': closeDialog(); return unblock(uid);
      case 'unblock-list': await unblock(uid); return blockedDialog();
      case 'report': return reportDialog(uid);
      case 'send-report': node.disabled = true; await sendReport(uid); node.disabled = false; return;
      case 'blocked-list': return blockedDialog();
      case 'add-dialog': return addMembersDialog();
      case 'add-members': {
        const ids = $$('#addFriends input:checked').map(input => input.value);
        if (!ids.length) return toast('Choose at least one friend.');
        node.disabled = true;
        const added = await addMembers(uid, ids);
        closeDialog();
        if (added === ids.length) toast(added === 1 ? 'Friend added.' : `${added} friends added.`);
      }
    }
  });

  window.Safety = { start, keep, refilter, refresh, markGone, isBlocked, isGone, hidden, wasRemoved, kick, block, unblock, addMembers, actionsFor };
})();
