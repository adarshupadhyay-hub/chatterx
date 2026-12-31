/* ChatterX features: typing indicator, read ticks, reactions, polls, shared lists, chat themes, achievements. */
const FV = () => firebase.firestore.FieldValue;
const msgRef = (chat, id) => db.collection('chats').doc(chat.firestoreId).collection('messages').doc(id);
function bumpStat(key) {
  state.stats = state.stats || {};
  state.stats[key] = (state.stats[key] || 0) + 1;
  save();
  if (typeof drawOrbit === 'function') drawOrbit();
}

/* =====================  typing indicator + read ticks  ===================== */
let metaStopFn = null, typingIdle = null, lastTypingWrite = 0, lastReadWrite = 0, readTrail = null, wasTyping = false;
const typeExpire = {};
const metaRef = chat => db.collection('chats').doc(chat.firestoreId).collection('meta').doc(ME());

function metaStart(chat) {
  metaStop();
  if (!chat.cloud || !db) return;
  const id = chat.id;
  let first = true;
  chat.typingIds = []; chat.typingText = ''; chat.readByOthers = 0;
  metaStopFn = db.collection('chats').doc(chat.firestoreId).collection('meta').onSnapshot(snapshot => {
    const target = getChat(id);
    if (!target) return;
    let maxRead = 0, changed = false;
    snapshot.docs.forEach(doc => {
      if (doc.id === ME()) return;
      const v = doc.data() || {};
      maxRead = Math.max(maxRead, tsMs(v.readAt));
      const at = tsMs(v.at), fresh = !at || Date.now() - at < 20000;
      const isTyping = !first && !!v.typing && fresh;
      const has = target.typingIds.includes(doc.id);
      clearTimeout(typeExpire[doc.id]);
      if (isTyping) {
        if (!has) { target.typingIds.push(doc.id); changed = true; }
        typeExpire[doc.id] = setTimeout(() => { target.typingIds = target.typingIds.filter(u => u !== doc.id); updateTypingText(target); redrawTyping(target); }, 6000);
      } else if (has) { target.typingIds = target.typingIds.filter(u => u !== doc.id); changed = true; }
    });
    first = false;
    if (maxRead !== target.readByOthers) { target.readByOthers = maxRead; changed = true; }
    if (changed) { updateTypingText(target); redrawTyping(target); }
  }, () => {});
  metaMarkRead();
}
function updateTypingText(chat) {
  const names = (chat.typingIds || []).map(uid => nameOf(uid, 'Someone').split(' ')[0]);
  chat.typingText = !names.length ? '' : chat.group ? (names.length === 1 ? `${names[0]} is typing…` : 'Several people are typing…') : 'typing…';
}
function redrawTyping(chat) { if (selectedId === chat.id) drawMessages(false); }
function metaStop() {
  typingStop();
  metaStopFn?.(); metaStopFn = null;
  Object.keys(typeExpire).forEach(k => clearTimeout(typeExpire[k]));
}
function typingMarkup(chat) {
  return chat.typingIds?.length ? '<div class="message-row theirs typing-row"><div class="message-col"><div class="message-bubble typing"><i></i><i></i><i></i></div></div></div>' : '';
}
function typingStop() {
  clearTimeout(typingIdle);
  lastTypingWrite = 0;
  const chat = getChat();
  if (wasTyping && chat?.cloud && db) metaRef(chat).set({ typing: false, at: FV().serverTimestamp() }, { merge: true }).catch(() => {});
  wasTyping = false;
}
function metaMarkRead() {
  const chat = getChat();
  if (!chat?.cloud || !db || document.visibilityState !== 'visible') return;
  const now = Date.now();
  if (now - lastReadWrite < 2500) {
    if (!readTrail) readTrail = setTimeout(() => { readTrail = null; metaMarkRead(); }, 2600);
    return;
  }
  lastReadWrite = now;
  metaRef(chat).set({ readAt: FV().serverTimestamp() }, { merge: true }).catch(() => {});
}
function tickMarkup(message, chat) {
  if (chat.group || !chat.cloud) return '';
  const t = tsMs(message.createdAt);
  if (!t) return ' <span class="tick">⏱</span>';
  return t <= (chat.readByOthers || 0) ? ' <span class="tick seen" title="Seen">✓✓</span>' : ' <span class="tick" title="Sent">✓</span>';
}
$('#messageInput')?.addEventListener('input', () => {
  const chat = getChat();
  if (!chat?.cloud || !db) return;
  if (!$('#messageInput').value.trim()) return typingStop();
  const now = Date.now();
  if (now - lastTypingWrite > 2500) {
    lastTypingWrite = now; wasTyping = true;
    metaRef(chat).set({ typing: true, at: FV().serverTimestamp() }, { merge: true }).catch(() => {});
  }
  clearTimeout(typingIdle);
  typingIdle = setTimeout(typingStop, 3500);
});
$('#messageForm')?.addEventListener('submit', typingStop);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && selectedId) metaMarkRead(); });

/* =====================  reactions  ===================== */
const REACTS = ['❤️', '😂', '😮', '😢', '👍', '🔥'];
function reactionsMarkup(message) {
  const by = {};
  Object.entries(message.reactions || {}).forEach(([uid, emoji]) => { (by[emoji] = by[emoji] || []).push(uid); });
  const keys = Object.keys(by);
  if (!keys.length) return '';
  return `<div class="reactions">${keys.map(e => `<button type="button" class="reaction ${by[e].includes(ME()) ? 'mine' : ''}" data-action="react" data-id="${esc(message.id)}" data-emoji="${esc(e)}" title="${esc(by[e].map(u => nameOf(u, 'Someone')).join(', '))}">${esc(e)}<span>${by[e].length}</span></button>`).join('')}</div>`;
}
async function setReaction(id, emoji) {
  const chat = getChat(), message = chat?.messages.find(m => m.id === id);
  if (!message) return;
  const mine = message.reactions?.[ME()];
  try {
    await msgRef(chat, id).update({ ['reactions.' + ME()]: mine === emoji ? FV().delete() : emoji });
    if (mine !== emoji) bumpStat('reactions');
  } catch (error) {
    console.warn(error);
    toast('Could not react. Publish the updated Firestore rules.');
  }
}

/* =====================  polls  ===================== */
async function sendRich(fields, lastText) {
  const chat = getChat();
  if (!chat?.cloud) { toast('Open a chat first.'); return false; }
  try {
    await db.collection('chats').doc(chat.firestoreId).collection('messages').add({
      text: '', from: 'me', senderId: ME(), senderName: state.name, time: formatClock(), mediaUrl: '', mediaType: '', reply: '',
      ...fields, createdAt: FV().serverTimestamp()
    });
    await db.collection('chats').doc(chat.firestoreId).update({ lastMessage: lastText, lastSenderId: ME(), updatedAt: FV().serverTimestamp() });
    if (typeof orbitRecordSent === 'function') orbitRecordSent(chat);
    return true;
  } catch (error) {
    console.error(error);
    toast('Could not send. Check your connection and Firestore rules.');
    return false;
  }
}
function pollMarkup(message) {
  const options = message.pollOptions || [], votes = message.votes || {};
  const counts = options.map((_, i) => Object.values(votes).filter(v => v === i).length);
  const total = counts.reduce((a, b) => a + b, 0), mine = votes[ME()];
  return `<div class="poll"><strong class="poll-q">${icon('poll')} ${esc(message.pollQuestion || 'Poll')}</strong>${options.map((o, i) => `<button type="button" class="poll-opt ${mine === i ? 'voted' : ''}" data-action="poll-vote" data-id="${esc(message.id)}" data-idx="${i}"><span class="poll-fill" style="width:${total ? counts[i] / total * 100 : 0}%"></span><span class="poll-label">${mine === i ? '✓ ' : ''}${esc(o)}</span><span class="poll-count">${counts[i]}</span></button>`).join('')}<small class="poll-foot">${total} vote${total === 1 ? '' : 's'} · tap to vote or change</small></div>`;
}
function pollDialog() {
  showDialog(`<h2 class="dialog-title">Create a poll</h2><label class="field-label">Question<input class="dialog-input" id="pollQuestion" maxlength="120" placeholder="Where should we eat?"></label><div class="field-label">Options</div><div id="pollOptions" class="stack"><input class="dialog-input poll-input" maxlength="60" placeholder="Option 1"><input class="dialog-input poll-input" maxlength="60" placeholder="Option 2"></div><button type="button" class="text-button" data-action="poll-add-option">${icon('plus')} Add option</button><div class="dialog-actions"><button type="button" class="button-primary" data-action="poll-send">Send poll</button></div>`);
}
async function sendPoll() {
  const question = $('#pollQuestion').value.trim(), options = $$('.poll-input').map(i => i.value.trim()).filter(Boolean);
  if (!question) return toast('Add a question.');
  if (options.length < 2) return toast('Add at least two options.');
  closeDialog();
  if (await sendRich({ messageKind: 'poll', pollQuestion: question, pollOptions: options.slice(0, 6), votes: {} }, `📊 ${question}`)) bumpStat('polls');
}
async function votePoll(id, idx) {
  const chat = getChat(), message = chat?.messages.find(m => m.id === id);
  if (!message) return;
  const same = message.votes?.[ME()] === idx;
  try { await msgRef(chat, id).update({ ['votes.' + ME()]: same ? FV().delete() : idx }); }
  catch { toast('Could not vote. Publish the updated Firestore rules.'); }
}

/* =====================  shared lists  ===================== */
function todoItems(message) {
  return Object.entries(message.items || {}).map(([id, item]) => ({ id, ...item })).sort((a, b) => (a.order || 0) - (b.order || 0));
}
function todoMarkup(message) {
  const items = todoItems(message), done = items.filter(i => i.done).length;
  return `<div class="todo"><strong class="todo-title">${icon('list')} ${esc(message.todoTitle || 'List')} <small>${done}/${items.length}</small></strong>${items.map(item => `<div class="todo-item ${item.done ? 'done' : ''}"><button type="button" class="todo-check" data-action="todo-toggle" data-id="${esc(message.id)}" data-item="${esc(item.id)}" aria-label="Toggle item">${item.done ? icon('check') : ''}</button><span class="todo-text">${esc(item.text)}</span>${item.done && item.doneBy ? `<small>${esc(String(item.doneBy).split(' ')[0])}</small>` : ''}<button type="button" class="todo-del" data-action="todo-del" data-id="${esc(message.id)}" data-item="${esc(item.id)}" aria-label="Remove item">${icon('x')}</button></div>`).join('')}<div class="todo-add"><input data-todo-input="${esc(message.id)}" maxlength="100" placeholder="Add an item…" enterkeyhint="done"><button type="button" data-action="todo-add" data-id="${esc(message.id)}" aria-label="Add item">${icon('plus')}</button></div></div>`;
}
function keepTodoInput() {
  const a = document.activeElement;
  if (!a?.matches?.('[data-todo-input]')) return null;
  const id = a.dataset.todoInput, value = a.value, pos = a.selectionStart;
  return () => { const n = $(`[data-todo-input="${CSS.escape(id)}"]`); if (n) { n.value = value; n.focus(); try { n.setSelectionRange(pos, pos); } catch {} } };
}
function todoDialog() {
  showDialog(`<h2 class="dialog-title">Shared list</h2><p class="dialog-copy">Everyone in the chat can add items and check them off.</p><label class="field-label">Title<input class="dialog-input" id="todoTitle" maxlength="60" placeholder="Weekend trip checklist"></label><label class="field-label">Items <span>(one per line)</span><textarea class="dialog-input" id="todoItems" rows="5" placeholder="Book tickets&#10;Pack chargers&#10;Plan snacks"></textarea></label><div class="dialog-actions"><button type="button" class="button-primary" data-action="todo-send">Send list</button></div>`);
}
async function sendTodo() {
  const title = $('#todoTitle').value.trim(), lines = $('#todoItems').value.split('\n').map(l => l.trim()).filter(Boolean).slice(0, 20);
  if (!title) return toast('Give your list a title.');
  const items = {};
  lines.forEach((text, i) => { items['i' + (Date.now() + i).toString(36)] = { text: text.slice(0, 100), done: false, order: i, by: state.name }; });
  closeDialog();
  if (await sendRich({ messageKind: 'todo', todoTitle: title, items }, `✅ ${title}`)) bumpStat('lists');
}
async function todoChange(id, fn) {
  const chat = getChat();
  if (!chat) return;
  try { await msgRef(chat, id).update(fn()); } catch { toast('Could not update the list. Publish the updated Firestore rules.'); }
}
function todoAdd(id) {
  const input = $(`[data-todo-input="${CSS.escape(id)}"]`), text = input?.value.trim();
  if (!text) return;
  input.value = '';
  todoChange(id, () => ({ ['items.i' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5)]: { text: text.slice(0, 100), done: false, order: Date.now(), by: state.name } }));
}

/* =====================  chat themes  ===================== */
const WALLPAPERS = [
  { id: 'default', name: 'Default', css: '' },
  { id: 'aurora', name: 'Aurora', css: 'linear-gradient(165deg,#0f2027,#1d4350 55%,#2c5364)' },
  { id: 'sunset', name: 'Sunset', css: 'linear-gradient(165deg,#2d1b4e,#8e3b6a 70%,#c9573f)' },
  { id: 'ocean', name: 'Ocean', css: 'linear-gradient(165deg,#06283d,#1363a3)' },
  { id: 'forest', name: 'Forest', css: 'linear-gradient(165deg,#0b2b20,#1f6f50)' },
  { id: 'rose', name: 'Rose', css: 'linear-gradient(165deg,#3b0f2e,#a23a68)' },
  { id: 'stars', name: 'Stars', css: 'radial-gradient(1.5px 1.5px at 20% 30%,#fff,transparent),radial-gradient(1px 1px at 70% 20%,#fff,transparent),radial-gradient(1.5px 1.5px at 40% 75%,#cfd8ff,transparent),radial-gradient(1px 1px at 85% 65%,#fff,transparent),radial-gradient(1px 1px at 10% 85%,#fff,transparent),#070b24' },
  { id: 'dots', name: 'Dots', css: 'radial-gradient(rgba(255,255,255,.1) 1.6px,transparent 1.7px) 0 0/22px 22px,#0d1636' },
  { id: 'slate', name: 'Slate', css: '#1b2433' },
  { id: 'ink', name: 'Ink', css: '#05070f' }
];
const BUBBLES = [
  { id: 'violet', name: 'Violet', css: 'linear-gradient(135deg,#7c5cff,#a855f7 60%,#d46bff)' },
  { id: 'ocean', name: 'Ocean', css: 'linear-gradient(135deg,#0ea5e9,#2563eb)' },
  { id: 'rose', name: 'Rose', css: 'linear-gradient(135deg,#ff5c8a,#e11d74)' },
  { id: 'mint', name: 'Mint', css: 'linear-gradient(135deg,#10b981,#0d9488)' },
  { id: 'sunset', name: 'Sunset', css: 'linear-gradient(135deg,#f59e0b,#ef4444)' },
  { id: 'graphite', name: 'Graphite', css: 'linear-gradient(135deg,#566377,#243044)' }
];
const lookOf = chat => ({ ...((state.looks || {})['*'] || {}), ...((state.looks || {})[chat.id] || {}) });
function applyChatLook(chat) {
  const look = lookOf(chat);
  const wall = WALLPAPERS.find(w => w.id === look.wall), bubble = BUBBLES.find(b => b.id === look.bubble);
  const area = $('#messagesArea');
  area.style.background = wall?.css || '';
  $('#activeChat').style.setProperty('--bubble-out', bubble && bubble.id !== 'violet' ? bubble.css : '');
}
function chatLookDialog() {
  const chat = getChat();
  if (!chat) return;
  const look = lookOf(chat);
  showDialog(`<h2 class="dialog-title">Chat theme</h2><p class="dialog-copy">For <strong>${esc(chatName(chat))}</strong>. Saved on this device.</p><div class="look-preview" style="${WALLPAPERS.find(w => w.id === look.wall)?.css ? 'background:' + WALLPAPERS.find(w => w.id === look.wall).css : ''}"><span class="lp-in">Hey! How’s it going?</span><span class="lp-out" style="background:${(BUBBLES.find(b => b.id === look.bubble) || BUBBLES[0]).css}">Looking good ✨</span></div><div class="field-label">Wallpaper</div><div class="swatch-grid">${WALLPAPERS.map(w => `<button type="button" class="swatch ${(look.wall || 'default') === w.id ? 'selected' : ''}" data-action="look-wall" data-id="${w.id}" style="${w.css ? 'background:' + w.css : ''}"><span>${w.name}</span></button>`).join('')}</div><div class="field-label">Bubble color</div><div class="swatch-row">${BUBBLES.map(b => `<button type="button" class="swatch round ${(look.bubble || 'violet') === b.id ? 'selected' : ''}" data-action="look-bubble" data-id="${b.id}" style="background:${b.css}" aria-label="${b.name}"></button>`).join('')}</div><div class="dialog-actions"><button type="button" class="button-secondary" data-action="look-all">Use for all chats</button><button type="button" class="button-secondary" data-action="look-reset">Reset</button></div>`);
}
function setLook(part, id) {
  const chat = getChat();
  if (!chat) return;
  state.looks = state.looks || {};
  state.looks[chat.id] = { ...(state.looks[chat.id] || {}), [part]: id };
  save(); applyChatLook(chat); chatLookDialog();
}

/* =====================  achievements  ===================== */
let achFriendsReady = false;
const _afterFriends = orbitAfterFriends, _socialStart = socialStart;
orbitAfterFriends = function () { achFriendsReady = true; _afterFriends(); };
socialStart = function () { achFriendsReady = false; _socialStart(); };

const ACHIEVEMENTS = [
  { id: 'first', icon: '🌱', title: 'First Contact', desc: 'Make your first friend', target: 1, value: s => s.friends },
  { id: 'social', icon: '🌟', title: 'Social Star', desc: 'Have 5 friends', target: 5, value: s => s.friends },
  { id: 'chatter', icon: '💬', title: 'Chatterbox', desc: 'Send 100 messages', target: 100, value: s => s.sent },
  { id: 'machine', icon: '🚀', title: 'Message Machine', desc: 'Send 1,000 messages', target: 1000, value: s => s.sent },
  { id: 'marathon', icon: '⏳', title: 'Marathon Talker', desc: 'Chat for 10 hours in total', target: 36000, value: s => s.seconds, fmt: v => fmtDuration(v) },
  { id: 'inner', icon: '🪐', title: 'Inner Circle', desc: '3 friends with 1h+ of chat each', target: 3, value: s => s.deep },
  { id: 'soul', icon: '💫', title: 'Soulmate Orbit', desc: '5 hours with a single friend', target: 18000, value: s => s.maxSeconds, fmt: v => fmtDuration(v) },
  { id: 'old', icon: '🕰️', title: 'Old Friends', desc: 'Stay friends for 100 days', target: 100, value: s => s.oldestDays },
  { id: 'moment', icon: '📸', title: 'Moment Maker', desc: 'Share 3 Moments', target: 3, value: s => s.stats.moments || 0 },
  { id: 'poll', icon: '📊', title: 'Pollster', desc: 'Send a poll', target: 1, value: s => s.stats.polls || 0 },
  { id: 'planner', icon: '✅', title: 'Planner', desc: 'Start a shared list', target: 1, value: s => s.stats.lists || 0 },
  { id: 'heart', icon: '❤️', title: 'Heart Giver', desc: 'React to 10 messages', target: 10, value: s => s.stats.reactions || 0 },
  { id: 'capsule', icon: '💊', title: 'Time Traveler', desc: 'Create a time capsule', target: 1, value: s => s.stats.capsules || 0 }
];
function drawAchievements(friends) {
  const grid = $('#achievements');
  if (!grid || !state) return;
  const s = {
    friends: friends.length, sent: friends.reduce((a, f) => a + f.sent, 0), seconds: friends.reduce((a, f) => a + f.seconds, 0),
    deep: friends.filter(f => f.seconds >= 3600).length, maxSeconds: Math.max(0, ...friends.map(f => f.seconds)),
    oldestDays: Math.max(0, ...friends.map(f => f.since ? Math.floor((Date.now() - f.since) / 86400000) : 0)), stats: state.stats || {}
  };
  const rows = ACHIEVEMENTS.map(a => { const v = a.value(s); return { ...a, v, done: v >= a.target }; });
  const unlocked = rows.filter(r => r.done);
  $('#achievementCount').textContent = `${unlocked.length} of ${rows.length} unlocked`;
  grid.innerHTML = rows.map(r => `<article class="achievement ${r.done ? 'done' : ''}"><span class="ach-icon">${r.icon}</span><div><strong>${esc(r.title)}</strong><small>${esc(r.desc)}</small><div class="ach-bar"><i style="width:${Math.min(100, r.v / r.target * 100)}%"></i></div><small class="ach-val">${r.done ? 'Unlocked ✓' : `${esc(r.fmt ? r.fmt(r.v) : Math.floor(r.v).toLocaleString())} / ${esc(r.fmt ? r.fmt(r.target) : r.target.toLocaleString())}`}</small></div></article>`).join('');
  if (!orbitLoaded || !achFriendsReady) return;
  const known = state.badges;
  const ids = unlocked.map(r => r.id);
  if (!Array.isArray(known)) { state.badges = ids; save(); return; }
  const fresh = unlocked.filter(r => !known.includes(r.id));
  if (fresh.length) {
    state.badges = [...new Set([...known, ...ids])]; save();
    toast(`🏆 Achievement unlocked: ${fresh[0].title}${fresh.length > 1 ? ` +${fresh.length - 1} more` : ''}`);
    chime();
  }
}
function friendBadgeChips(f, rank) {
  const chips = [];
  if (rank === 0 && f.seconds > 0) chips.push('🥇 Closest');
  if (f.since && Date.now() - f.since >= 180 * 86400000) chips.push('🕰️ Old friend');
  if (f.sent >= 500) chips.push('💬 Chatterbox');
  if (f.seconds >= 18000) chips.push('🌙 Deep talker');
  return chips.length ? `<span class="badge-chips">${chips.slice(0, 3).map(c => `<i>${c}</i>`).join('')}</span>` : '';
}

/* =====================  clicks  ===================== */
document.addEventListener('click', event => {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const id = button.dataset.id;
  switch (button.dataset.action) {
    case 'react-pick': {
      const row = button.closest('.message-row'), existing = $('.react-bar', row);
      $$('.react-bar').forEach(n => n.remove());
      if (existing) return;
      const bar = document.createElement('div');
      bar.className = 'react-bar';
      bar.innerHTML = REACTS.map(e => `<button type="button" data-action="react" data-id="${esc(id)}" data-emoji="${e}">${e}</button>`).join('');
      $('.message-bubble', row).after(bar);
      return;
    }
    case 'react': $$('.react-bar').forEach(n => n.remove()); return setReaction(id, button.dataset.emoji);
    case 'poll-compose': $('#composerMenu').classList.add('hidden'); return pollDialog();
    case 'poll-add-option': {
      const box = $('#pollOptions');
      if (box.children.length >= 6) return toast('Up to 6 options.');
      const input = document.createElement('input');
      input.className = 'dialog-input poll-input'; input.maxLength = 60; input.placeholder = `Option ${box.children.length + 1}`;
      box.append(input); input.focus();
      return;
    }
    case 'poll-send': return sendPoll();
    case 'poll-vote': return votePoll(id, Number(button.dataset.idx));
    case 'todo-compose': $('#composerMenu').classList.add('hidden'); return todoDialog();
    case 'todo-send': return sendTodo();
    case 'todo-add': return todoAdd(id);
    case 'todo-toggle': {
      const message = getChat()?.messages.find(m => m.id === id), item = message?.items?.[button.dataset.item];
      if (!item) return;
      const key = 'items.' + button.dataset.item;
      return todoChange(id, () => ({ [key + '.done']: !item.done, [key + '.doneBy']: item.done ? FV().delete() : state.name }));
    }
    case 'todo-del': return todoChange(id, () => ({ ['items.' + button.dataset.item]: FV().delete() }));
    case 'chat-look': return chatLookDialog();
    case 'look-wall': return setLook('wall', id);
    case 'look-bubble': return setLook('bubble', id);
    case 'look-all': {
      const chat = getChat();
      if (!chat) return;
      state.looks = { '*': lookOf(chat) };
      save(); applyChatLook(chat); chatLookDialog();
      return toast('Theme applied to all chats.');
    }
    case 'look-reset': {
      const chat = getChat();
      if (!chat) return;
      state.looks = state.looks || {};
      delete state.looks[chat.id]; delete state.looks['*'];
      save(); applyChatLook(chat); chatLookDialog();
      return;
    }
  }
});
document.addEventListener('keydown', event => {
  if (event.key === 'Enter' && event.target.matches?.('[data-todo-input]')) { event.preventDefault(); todoAdd(event.target.dataset.todoInput); }
});
