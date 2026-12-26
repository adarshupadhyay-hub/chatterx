/* ChatterX extras: swipe to reply, delete message, search in chat, streaks, emoji bursts, install. */
(function () {
  const dayKey = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const dayBefore = date => new Date(date.getFullYear(), date.getMonth(), date.getDate() - 1, 12);
  const dateOf = value => value?.toDate ? value.toDate() : value?.seconds ? new Date(value.seconds * 1000) : new Date(value || Date.now());

  // Days on which I wrote and somebody else wrote too.
  function chatDays(messages, me) {
    const days = new Map();
    for (const message of messages || []) {
      const key = dayKey(dateOf(message.createdAt));
      days.set(key, (days.get(key) || 0) | (message.senderId === me ? 1 : 2));
    }
    return [...days].filter(([, who]) => who === 3).map(([key]) => key).sort();
  }
  function streakOf(days, now = new Date()) {
    const set = new Set(days);
    let day = set.has(dayKey(now)) ? now : dayBefore(now), count = 0;
    while (set.has(dayKey(day))) { count++; day = dayBefore(day); }
    return count;
  }
  // Returns the new history, or null when there is nothing to save.
  function mergeDays(before, found) {
    const merged = [...new Set([...before, ...found])].sort().slice(-400);
    return merged.join() === before.join() ? null : merged;
  }
  function effectFor(text) {
    const value = String(text || '').toLowerCase();
    if (/happy\s*(birthday|bday|b'day)/.test(value)) return '🎂';
    if (/congrats|congratulations/.test(value)) return '🎊';
    return ['❤️', '🎉', '🔥', '🥳', '😂'].find(emoji => value.includes(emoji)) || null;
  }
  const isReplySwipe = (dx, dy) => dx > 60 && Math.abs(dy) < dx / 2;
  function matchMessages(messages, query) {
    const needle = String(query || '').trim().toLowerCase();
    if (!needle) return [];
    return (messages || []).filter(message => {
      if (message.messageKind === 'mystery') return false;
      const items = Object.values(message.items || {}).map(item => item?.text);
      return [message.text, message.pollQuestion, message.todoTitle, ...items].join('\n').toLowerCase().includes(needle);
    }).map(message => message.id);
  }

  const api = { chatDays, mergeDays, streakOf, effectFor, isReplySwipe, matchMessages };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof document === 'undefined') return;

  const find = selector => document.querySelector(selector);

  /* ----- streaks ----- */
  api.badge = chatId => {
    const count = streakOf(state?.streakDays?.[chatId] || []);
    return count >= 2 ? `<span class="streak" title="${count}-day streak">🔥${count}</span>` : '';
  };
  function updateStreak(chat) {
    if (chat.group) return;
    state.streakDays = state.streakDays || {};
    // Keep earlier days too: only the latest messages are loaded.
    const merged = mergeDays(state.streakDays[chat.id] || [], chatDays(chat.messages, ME()));
    if (!merged) return;
    state.streakDays[chat.id] = merged;
    save(); drawChats();
  }

  /* ----- search inside a chat ----- */
  function applySearch() {
    const bar = find('#messageSearch'), stream = find('#messageStream');
    if (!bar || !stream) return;
    const query = bar.classList.contains('hidden') ? '' : find('#messageSearchInput').value.trim();
    const hits = new Set(matchMessages(getChat()?.messages, query));
    stream.classList.toggle('searching', !!query);
    stream.querySelectorAll('.message-row').forEach(row => row.classList.toggle('search-hit', hits.has(row.dataset.messageId)));
    find('#messageSearchCount').textContent = query ? `${hits.size} found` : '';
  }
  api.closeSearch = () => {
    find('#messageSearch')?.classList.add('hidden');
    const input = find('#messageSearchInput');
    if (input) input.value = '';
    applySearch();
  };
  function openSearch() {
    const bar = find('#messageSearch');
    if (!bar.classList.contains('hidden')) return api.closeSearch();
    bar.classList.remove('hidden');
    find('#messageSearchInput').focus();
  }
  api.afterDraw = chat => {
    updateStreak(chat);
    find('#chatStreak').innerHTML = chat.group ? '' : api.badge(chat.id);
    applySearch();
  };

  /* ----- delete for everyone ----- */
  api.canDelete = (message, chat) => message.senderId === ME() || (!!chat.group && !!chat.admins?.includes(ME()));
  async function deleteMessage(id) {
    const chat = getChat(), message = chat?.messages.find(item => item.id === id);
    if (!message || !db || !confirm('Delete this message for everyone?')) return;
    const wasLast = chat.messages[chat.messages.length - 1]?.id === id;
    const ref = db.collection('chats').doc(chat.firestoreId);
    try {
      await ref.collection('messages').doc(id).delete();
      state.saved = state.saved.filter(item => item.id !== id);
      save(); toast('Message deleted.');
      if (wasLast) await ref.update({ lastMessage: 'Message deleted' }).catch(() => {});
    } catch (error) {
      console.error('Could not delete the message:', error);
      toast('Could not delete that message.');
    }
  }

  /* ----- emoji bursts ----- */
  api.celebrate = message => {
    const emoji = message?.messageKind === 'mystery' ? null : effectFor(message?.text);
    if (!emoji || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const layer = document.createElement('div');
    layer.className = 'burst';
    layer.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 24; i++) {
      const piece = document.createElement('i');
      piece.textContent = emoji;
      piece.style.cssText = `left:${Math.random() * 100}%;animation-delay:${Math.random() * .5}s;font-size:${18 + Math.random() * 22}px;--drift:${Math.random() * 80 - 40}px`;
      layer.append(piece);
    }
    document.body.append(layer);
    setTimeout(() => layer.remove(), 2800);
  };

  /* ----- install ----- */
  let installPrompt = null;
  const installCard = show => find('#installCard')?.classList.toggle('hidden', !show);
  window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); installPrompt = event; installCard(true); });
  window.addEventListener('appinstalled', () => { installPrompt = null; installCard(false); });
  async function install() {
    if (!installPrompt) return;
    installPrompt.prompt();
    await installPrompt.userChoice.catch(() => {});
    installPrompt = null; installCard(false);
  }

  /* ----- swipe to reply ----- */
  function wireSwipe() {
    const stream = find('#messageStream');
    let row = null, startX = 0, startY = 0, dx = 0, dy = 0;
    const reset = () => { if (row) { row.style.transform = ''; row.classList.remove('swiping', 'swipe-ready'); } row = null; };
    stream.addEventListener('touchstart', event => {
      reset();
      if (event.touches.length !== 1 || event.target.closest('input, audio, video')) return;
      row = event.target.closest('.message-row[data-message-id]');
      startX = event.touches[0].clientX; startY = event.touches[0].clientY; dx = dy = 0;
    }, { passive: true });
    stream.addEventListener('touchmove', event => {
      if (!row) return;
      dx = event.touches[0].clientX - startX; dy = event.touches[0].clientY - startY;
      if (dx < 10 || Math.abs(dy) > dx) { row.style.transform = ''; return; }
      row.classList.add('swiping');
      row.classList.toggle('swipe-ready', isReplySwipe(dx, dy));
      row.style.transform = `translateX(${Math.min(dx, 90)}px)`;
    }, { passive: true });
    stream.addEventListener('touchend', () => {
      if (row && isReplySwipe(dx, dy)) {
        window.ChatterSounds?.play('reply-message');
        handleAction('reply-message', { dataset: { id: row.dataset.messageId } });
      }
      reset();
    });
    stream.addEventListener('touchcancel', reset);
  }

  document.addEventListener('click', event => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const { action, id } = button.dataset;
    if (action === 'search-chat') openSearch();
    else if (action === 'delete-message') deleteMessage(id);
    else if (action === 'install-app') install();
  });
  window.ChatterExtras = api;
  document.addEventListener('DOMContentLoaded', () => {
    wireSwipe();
    find('#messageSearchInput').addEventListener('input', applySearch);
    find('#messageSearchInput').addEventListener('keydown', event => {
      if (event.key !== 'Escape') return;
      event.preventDefault(); event.stopPropagation(); // or the chat closes too
      api.closeSearch();
    });
  });
})();
