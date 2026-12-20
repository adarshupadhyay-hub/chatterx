/* ChatterX application: authentication, local preview, chats, friends, Moments and settings. */
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const esc = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
} [character]));
const firebaseConfig = {
  apiKey: 'AIzaSyCzrz9vFZCg0tiiNWsRMCn5GRuiumlN9qY',
  authDomain: 'what-s-up-a0b7f.firebaseapp.com',
  projectId: 'what-s-up-a0b7f',
  storageBucket: 'what-s-up-a0b7f.firebasestorage.app',
  messagingSenderId: '24642571736',
  appId: '1:24642571736:web:6a5e711486f989caf5f6ad',
  measurementId: 'G-1XJQ5YHCP5'
};
const seed = {
  name: 'Jamie Parker',
  theme: 'light',
  publicId: true,
  bio: 'Collecting little moments and long conversations.',
  messageCount: 0,
  conversations: [],
  people: [],
  moments: [],
  pinned: [],
  saved: [],
  muteCalls: false
};
let state = null,
  currentUser = null,
  db = null,
  auth = null;
let selectedId = null,
  filter = 'all',
  toastTimer = null,
  chatStop = null;
let orbitZoom = 1,
  orbitAudioContext = null,
  orbitOscillator = null,
  orbitGain = null;
let subscriptions = [],
  activeUpload = null,
  pendingReply = '',
  momentRelayPrompt = '';

function toast(message) {
  const node = $('#toast');
  if (!node) return;
  node.textContent = message;
  node.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.classList.remove('visible'), 3000);
}

function initials(name = '') {
  return String(name).trim().split(/\s+/).slice(0, 2).map(part => part[0] || '').join('').toUpperCase() || '?';
}

function safeDate(value) {
  return value?.toDate ? value.toDate() : value ? new Date(value) : new Date();
}

function showDialog(content) {
  $('#dialogContent').innerHTML = content;
  const dialog = $('#appDialog');
  if (!dialog.open) dialog.showModal();
}

function closeDialog() {
  if ($('#appDialog').open) $('#appDialog').close();
}

function renderMedia(url, type = 'image') {
  if (!url) return '';
  if (type === 'video') return `<video controls preload="metadata" src="${esc(url)}"></video>`;
  if (type === 'audio') return `<audio controls preload="metadata" src="${esc(url)}"></audio>`;
  return `<img src="${esc(url)}" alt="Shared media" loading="lazy">`;
}
async function uploadToCloudinary(file) {
  const config = window.CHATTERX_MEDIA_CONFIG || {};
  if (!config.cloudName || !config.uploadPreset) throw new Error('Photo and file uploads are not configured yet.');
  if (file.size > 25 * 1024 * 1024) throw new Error('Please choose a file smaller than 25 MB.');
  const kind = file.type.startsWith('video/') || file.type.startsWith('audio/') ? 'video' : 'image';
  const body = new FormData();
  body.append('file', file);
  body.append('upload_preset', config.uploadPreset);
  const response = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(config.cloudName)}/${kind}/upload`, {
    method: 'POST',
    body
  });
  const result = await response.json();
  if (!response.ok || !result.secure_url) throw new Error(result.error?.message || 'Media upload failed.');
  return {
    url: result.secure_url,
    type: file.type.startsWith('audio/') ? 'audio' : kind
  };
}

function save() {
  if (!state || !currentUser) return;
  try {
    localStorage.setItem(`chatterx-state-${currentUser.uid}`, JSON.stringify(state));
  } catch (error) {
    console.warn('Could not save app data:', error);
  }
}

function stopSubscriptions() {
  subscriptions.forEach(stop => {
    try {
      stop();
    } catch {}
  });
  subscriptions = [];
  chatStop?.();
  chatStop = null;
  window.Capsules?.stop();
  window.ChatterCalls?.stop();
}

function restoreState(user) {
  stopSubscriptions();
  currentUser = user;
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem(`chatterx-state-${user.uid}`) || 'null');
  } catch {}
  state = {
    ...JSON.parse(JSON.stringify(seed)),
    ...(saved || {})
  };
  ['conversations', 'people', 'moments', 'pinned', 'saved'].forEach(key => {
    if (!Array.isArray(state[key])) state[key] = [];
  });
  state.name = user.displayName || user.email?.split('@')[0] || state.name;
  state.email = user.email || '';
  $('#appShell').classList.remove('hidden');
  $('#authScreen').classList.add('hidden');
  document.documentElement.dataset.theme = state.theme === 'dark' ? 'dark' : 'light';
  $$('.theme-option').forEach(button => button.classList.toggle('selected', button.dataset.theme === state.theme));
  $('#muteCallsToggle').checked = !!state.muteCalls;
  try {
    history.replaceState({
      chatterxApp: true,
      view: 'chats',
      chatId: null
    }, '');
  } catch {}
  drawProfile();
  drawChats();
  drawStories();
  drawMoments();
  renderPeople(state.people);
  drawOrbit();
  if (!user.isPreview && db) {
    setupProfile().catch(error => {
      console.warn('Profile setup:', error);
      toast('Your profile could not sync right now.');
    });
    loadCloudChats();
    loadFriends();
    loadFriendRequests();
    loadMoments();
    window.Capsules?.start();
    window.ChatterCalls?.init({
      database: db,
      getUser: () => currentUser,
      getChat,
      notify: toast,
      isCallMuted: () => !!state?.muteCalls,
      notifyIncomingCall: data => incomingCallNotice(data)
    });
    startPresence();
  }
}

function getChat(id = selectedId) {
  return state?.conversations.find(chat => chat.id === id || chat.firestoreId === id) || null;
}

function drawChats() {
  if (!state) return;
  const list = $('#conversationList');
  if (!list) return;
  const query = ($('#chatSearch')?.value || '').trim().toLowerCase();
  const chats = state.conversations.filter(chat => {
    const matchesSearch = !query || `${chat.name || ''} ${chat.lastMessage || ''}`.toLowerCase().includes(query);
    const matchesFilter = filter === 'all' || (filter === 'unread' ? chat.unread > 0 : filter === 'groups' ? chat.group : true);
    return matchesSearch && matchesFilter;
  });
  $('#allCount').textContent = state.conversations.length;
  $('#sidebarUnread').textContent = state.conversations.reduce((total, chat) => total + (chat.unread || 0), 0);
  const pinned = state.conversations.filter(chat => state.pinned.includes(chat.id));
  const pinMarkup = pinned.map(chat => `<button class="pinned-person" data-chat-id="${esc(chat.id)}" title="${esc(chat.name)}"><span class="avatar">${esc(initials(chat.name))}</span><small>${esc(chat.name.split(' ')[0])}</small></button>`).join('');
  $('#pinnedList').innerHTML = pinMarkup;
  $('#mobilePinnedList').innerHTML = pinMarkup;
  list.innerHTML = chats.map(chat => `<button class="conversation-item ${chat.id === selectedId ? 'active' : ''}" data-chat-id="${esc(chat.id)}"><span class="avatar">${esc(initials(chat.name))}</span><span class="conversation-copy"><strong>${esc(chat.name)}</strong><small>${esc(chat.lastMessage || 'Say hello')}</small></span>${chat.unread ? `<span class="conversation-unread">${chat.unread}</span>` : ''}</button>`).join('') || `<div class="conversation-empty"><strong>${query ? 'No conversations found' : 'No conversations yet'}</strong><p>${query ? 'Try another search.' : 'Start a conversation with someone.'}</p>${!query ? '<button class="button-primary" data-action="new-chat">Start a conversation ＋</button>' : ''}</div>`;
  if (!selectedId || !getChat()) {
    selectedId = null;
    $('#activeChat').classList.add('hidden');
    $('#chatEmpty').classList.remove('hidden');
  }
}

function drawStories() {
  const strip = $('#storyStrip');
  if (!strip) return;
  const moments = state?.moments || [];
  strip.innerHTML = `<button class="story-add" data-action="new-moment"><span class="story-plus">＋</span><small>Your moment</small></button>${moments.slice(0, 8).map(item => `<button class="story-person" data-moment-id="${esc(item.id || '')}"><span class="story-ring"><span class="avatar">${esc(initials(item.name || item.authorName || 'Friend'))}</span></span><small>${esc((item.name || item.authorName || 'Friend').split(' ')[0])}</small></button>`).join('')}`;
}

function drawMoments() {
  const feed = $('#momentsFeed');
  if (!feed) return;
  const items = state?.moments || [];
  feed.innerHTML = items.length ? items.map(item => {
    const created = safeDate(item.createdAt);
    const mine = item.authorId === currentUser?.uid || item.local;
    const media = renderMedia(item.mediaUrl || item.image, item.mediaType || 'image');
    const replies = (item.comments || item.relayEntries || []).map(reply => `<p class="moment-reply"><strong>${esc(reply.name || 'Friend')}:</strong> ${esc(reply.text || '')}</p>`).join('');
    return `<article class="moment-card" data-moment-card="${esc(item.id || '')}"><header class="moment-card-head"><span class="avatar">${esc(initials(item.name || item.authorName || 'Friend'))}</span><div><strong>${esc(item.name || item.authorName || 'Friend')}</strong><small>${esc(created.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }))}</small></div>${mine ? `<button class="icon-button mini" aria-label="Delete Moment" data-action="delete-moment" data-id="${esc(item.id || '')}">•••</button>` : ''}</header>${item.isRelay ? `<div class="relay-prompt">${esc(item.prompt || '')}</div>` : ''}${item.text ? `<p>${esc(item.text)}</p>` : ''}${media}${replies ? `<div class="moment-replies">${replies}</div>` : ''}<footer class="moment-card-actions"><button type="button" data-action="moment-like" data-id="${esc(item.id || '')}">${item.liked ? '♥ Liked' : '♡ Like'}${item.likes ? ` · ${item.likes}` : ''}</button><button type="button" data-action="moment-comment" data-id="${esc(item.id || '')}">Reply${item.comments?.length ? ` · ${item.comments.length}` : ''}</button>${item.isRelay ? `<button type="button" data-action="relay-join" data-id="${esc(item.id || '')}">Add to relay</button>` : ''}</footer></article>`;
  }).join('') : '<div class="moment-empty">No Moments yet. Share a little piece of your day.</div>';
}

function drawProfile() {
  if (!state) return;
  $('#sidebarName').textContent = state.name;
  $('#profileName').textContent = state.name;
  $('#profileBio').textContent = state.bio || '';
  $('#profileMessageCount').textContent = state.messageCount || 0;
  $('#friendId').textContent = currentUser?.isPreview ? 'PREVIEW' : (state.friendId || 'Setting up…');
  $('#publicToggle').checked = state.publicId !== false;
  const handle = $('.profile-handle');
  if (handle) handle.textContent = currentUser?.isPreview ? '@preview' : `@${(state.name || 'friend').toLowerCase().trim().replace(/\s+/g, '.')}`;
}

function messageMarkup(message) {
  const mine = message.senderId === currentUser?.uid || message.from === 'me';
  const body = message.messageKind === 'mystery' ? (message.openedBy?.includes(currentUser?.uid) ? esc(message.text || 'A little surprise') : `<button type="button" class="mystery-open" data-action="open-mystery" data-id="${esc(message.id || '')}">🎁 Tap to open</button>`) : esc(message.text || '');
  const media = renderMedia(message.mediaUrl || message.image, message.mediaType || (message.image ? 'image' : ''));
  const time = message.createdAt ? safeDate(message.createdAt).toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit'
  }) : (message.time || '');
  return `<div class="message-row ${mine ? 'mine' : ''}" data-message-id="${esc(message.id || '')}"><div class="message-bubble">${body}${media}${message.reply ? `<small class="message-reply">↪ ${esc(message.reply)}</small>` : ''}${message.messageKind === 'pulse' ? `<div class="pulse-pattern">${(message.pulsePattern || []).map(n => `<i style="height:${Math.max(5, Number(n) * 4)}px"></i>`).join('')}</div>` : ''}</div><small>${esc(time)}${message.editedAt ? ' · edited' : ''}</small><div class="message-actions"><button type="button" data-action="reply-message" data-id="${esc(message.id || '')}" title="Reply">↩</button><button type="button" data-action="save-message" data-id="${esc(message.id || '')}" title="Save">☆</button>${mine ? `<button type="button" data-action="edit-message" data-id="${esc(message.id || '')}" title="Edit">✎</button>` : ''}</div></div>`;
}

function drawMessages() {
  const chat = getChat();
  if (!chat) return;
  $('#chatTitle').textContent = chat.name;
  $('#chatAvatar').textContent = initials(chat.name);
  $('#chatSubtitle').textContent = chat.online ? 'Online now' : (chat.group ? 'Group conversation' : 'Conversation');
  $('#messageStream').innerHTML = (chat.messages || []).map(messageMarkup).join('') || '<div class="message-empty">This is the beginning of something good. Say hello ✨</div>';
  $('#messagesArea').scrollTop = $('#messagesArea').scrollHeight;
}

function openChat(id) {
  const chat = getChat(id);
  if (!chat) return;
  selectedId = chat.id;
  chat.unread = 0;
  $('#activeChat').classList.remove('hidden');
  $('#chatEmpty').classList.add('hidden');
  $('#conversationPanel').classList.add('chat-open');
  $('#appShell').classList.add('chat-active');
  $('#mobileHeader').classList.add('has-back');
  drawMessages();
  drawChats();
  chatStop?.();
  chatStop = null;
  if (chat.cloud && chat.firestoreId && db && !currentUser?.isPreview) listenToMessages(chat);
  try {
    history.pushState({
      chatterxApp: true,
      view: 'chats',
      chatId: chat.id
    }, '');
  } catch {}
  $('#messageInput').focus();
}

function closeChat() {
  selectedId = null;
  chatStop?.();
  chatStop = null;
  $('#conversationPanel').classList.remove('chat-open');
  $('#appShell').classList.remove('chat-active');
  $('#activeChat').classList.add('hidden');
  $('#chatEmpty').classList.remove('hidden');
  $('#mobileHeader').classList.remove('has-back');
  drawChats();
}

function switchView(view, push = true) {
  const known = ['chats', 'discover', 'moments', 'capsules', 'orbit', 'profile'];
  if (!known.includes(view)) view = 'chats';
  $$('.view').forEach(section => {
    section.classList.toggle('active', section.id === `view-${view}`);
    section.classList.toggle('hidden', section.id !== `view-${view}`);
  });
  $$('[data-view]').forEach(button => button.classList.toggle('active', button.dataset.view === view));
  if (view !== 'chats') closeChat();
  if (view === 'capsules') window.Capsules?.start();
  if (view === 'orbit') drawOrbit();
  if (push) try {
    history.pushState({
      chatterxApp: true,
      view,
      chatId: null
    }, '');
  } catch {}
}

function drawOrbit() {
  const node = $('#friendOrbit');
  if (!node || !state) return;
  const friends = state.conversations.filter(chat => !chat.group).sort((a, b) => (b.sentCount || 0) - (a.sentCount || 0));
  $('#orbitFriendCount').textContent = `${friends.length} ${friends.length === 1 ? 'friend' : 'friends'}`;
  const tracks = friends.slice(0, 12).map((friend, index, all) => {
    const size = all.length === 1 ? 58 : 34 + (index / (all.length - 1)) * 54;
    const duration = 22 + index * 5;
    const delay = index * -3;
    return `<div class="orbit-track" style="--orbit-size:${size}%;--orbit-duration:${duration}s;animation-delay:${delay}s"><button class="orbit-planet ${index === 0 ? 'orbit-planet-close' : ''}" data-chat-id="${esc(friend.id)}" title="Open chat with ${esc(friend.name)}" aria-label="Open chat with ${esc(friend.name)}"><span class="orbit-planet-avatar">${esc(initials(friend.name))}</span><span class="orbit-planet-label"><span class="orbit-planet-name">${esc(friend.name)}</span><span class="orbit-planet-count">${friend.sentCount || 0} sent</span></span></button></div>`;
  }).join('');
  node.style.setProperty('--orbit-zoom', orbitZoom);
  node.innerHTML = `<div class="orbit-scene-inner is-revealing"><div class="orbit-starfield"></div><div class="orbit-celestials"><i class="orbit-meteor orbit-meteor-one"></i><i class="orbit-meteor orbit-meteor-two"></i><i class="orbit-meteor orbit-meteor-three"></i><i class="orbit-asteroid orbit-asteroid-one"></i><i class="orbit-asteroid orbit-asteroid-two"></i></div><div class="orbit-ring orbit-ring-outer"></div><div class="orbit-ring orbit-ring-middle"></div><div class="orbit-ring orbit-ring-inner"></div>${tracks}<div class="orbit-sun"><span>☼</span><small>You</small></div>${friends.length ? '' : '<p class="orbit-empty-note">Start a conversation and your friends will find their place here.</p>'}</div>`;
  $('#orbitFriends').innerHTML = friends.map((friend, index) => {
    const count = friend.sentCount || 0;
    const max = Math.max(1, ...friends.map(person => person.sentCount || 0));
    return `<button class="orbit-friend-row" data-chat-id="${esc(friend.id)}"><span class="orbit-rank">#${index + 1}</span><span class="orbit-row-avatar">${esc(initials(friend.name))}</span><span class="orbit-row-name">${esc(friend.name)}</span><span class="orbit-row-track"><i style="width:${Math.max(4, count / max * 100)}%"></i></span><span class="orbit-row-count">${count} <small>sent</small></span></button>`;
  }).join('') || '<p class="orbit-empty-list">Your friends will find their place here.</p>';
}

function localPreviewUser() {
  return {
    uid: 'local-preview',
    displayName: 'Jamie Parker',
    email: 'preview@chatterx.local',
    isPreview: true
  };
}

function startPreview() {
  const preview = localPreviewUser();
  let local;
  try {
    local = JSON.parse(localStorage.getItem('chatterx-state-local-preview') || 'null');
  } catch {}
  if (!local?.conversations?.length) {
    const now = Date.now();
    local = {
      ...seed,
      name: 'Jamie Parker',
      conversations: [{
          id: 'preview-alex',
          name: 'Alex Morgan',
          online: true,
          unread: 1,
          lastMessage: 'That sounds like a plan ✨',
          messages: [{
            id: 'a1',
            text: 'Hey Jamie! How have you been?',
            from: 'them',
            time: '10:42 AM'
          }, {
            id: 'a2',
            text: 'Pretty good — collecting little moments and long conversations.',
            from: 'me',
            time: '10:45 AM'
          }, {
            id: 'a3',
            text: 'That sounds like a plan ✨',
            from: 'them',
            time: '10:47 AM'
          }]
        },
        {
          id: 'preview-weekend',
          name: 'Weekend people',
          group: true,
          unread: 0,
          lastMessage: 'Sunday picnic? I’ll bring snacks.',
          messages: [{
            id: 'g1',
            text: 'Sunday picnic? I’ll bring snacks.',
            from: 'them',
            time: 'Yesterday'
          }]
        },
        {
          id: 'preview-sam',
          name: 'Sam Rivera',
          unread: 0,
          lastMessage: 'Sent you a little photo',
          messages: [{
            id: 's1',
            text: 'Sent you a little photo',
            from: 'them',
            time: 'Yesterday'
          }]
        }
      ],
      people: [
        { id: 'preview-sam-person', name: 'Sam Rivera', friendId: 'CX-SAM247' },
        { id: 'preview-taylor-person', name: 'Taylor Brooks', friendId: 'CX-TAYLOR' },
        { id: 'preview-jordan-person', name: 'Jordan Lee', friendId: 'CX-JORDAN' }
      ],
      moments: [{
        id: 'local-moment-1',
        name: 'Alex Morgan',
        text: 'Slow morning, strong coffee, nowhere to be ☕',
        createdAt: now - 3600000,
        local: true
      }, {
        id: 'local-moment-2',
        name: 'Sam Rivera',
        text: 'Found a new favorite corner of the city.',
        createdAt: now - 7200000,
        local: true
      }],
      pinned: ['preview-alex']
    };
    try {
      localStorage.setItem('chatterx-state-local-preview', JSON.stringify(local));
    } catch {}
  }
  if (!Array.isArray(local.people) || !local.people.length) {
    local.people = [
      { id: 'preview-sam-person', name: 'Sam Rivera', friendId: 'CX-SAM247' },
      { id: 'preview-taylor-person', name: 'Taylor Brooks', friendId: 'CX-TAYLOR' },
      { id: 'preview-jordan-person', name: 'Jordan Lee', friendId: 'CX-JORDAN' }
    ];
  }
  restoreState(preview);
}

function showAuthError(message) {
  const node = $('#authError');
  if (node) node.textContent = message || '';
}

function friendlyAuthError(error) {
  const messages = {
    'auth/email-already-in-use': 'That email already has an account. Try signing in.',
    'auth/invalid-email': 'Enter a valid email address.',
    'auth/weak-password': 'Choose a password with at least 6 characters.',
    'auth/user-not-found': 'No account was found for that email.',
    'auth/wrong-password': 'That password does not match this account.',
    'auth/invalid-credential': 'Email or password is incorrect.',
    'auth/too-many-requests': 'Too many attempts. Wait a moment, then try again.',
    'auth/operation-not-allowed': 'Email/password sign-in is not enabled for this app.',
    'auth/unauthorized-domain': `This site (${location.hostname}) is not authorized for sign-in. Add it to Firebase Authentication’s authorized domains.`,
    'auth/invalid-api-key': 'The sign-in service is misconfigured. Check the Firebase API key in the app settings.',
    'auth/app-not-authorized': 'This app is not authorized for sign-in. Check the Firebase project configuration.',
    'auth/user-disabled': 'This account has been disabled. Contact the app owner for help.',
    'auth/network-request-failed': 'Could not reach the sign-in service. Check your connection and try again.'
  };
  return messages[error?.code] || error?.message || 'Could not sign in. Please try again.';
}

function startAuthentication() {
  $('#previewButton')?.addEventListener('click', startPreview);
  try {
    if (!window.firebase?.auth || !window.firebase?.firestore) throw new Error('Sign-in service did not load. You can still explore the preview.');
    if (!firebase.apps.length) firebase.initializeApp(firebaseConfig);
    auth = firebase.auth();
    db = firebase.firestore();
  } catch (error) {
    console.error('Firebase startup:', error);
    showAuthError(error.message);
  }
  $('#authModeToggle')?.addEventListener('click', () => {
    const signup = $('#nameField').classList.contains('hidden');
    $('#nameField').classList.toggle('hidden', !signup);
    $('#forgotPassword').classList.toggle('hidden', signup);
    $('#authTitle').innerHTML = signup ? 'Create your account<span class="heading-dot">.</span>' : 'Welcome back<span class="heading-dot">.</span>';
    $('#authCopy').textContent = signup ? 'A little closer starts with an account.' : 'Sign in to continue to your conversations.';
    $('#authSubmit').textContent = signup ? 'Create account' : 'Sign in';
    $('#authModeToggle').textContent = signup ? 'Sign in' : 'Create an account';
    $('#authSwitchText').textContent = signup ? 'Already have an account?' : 'New to ChatterX?';
    $('#authPassword').autocomplete = signup ? 'new-password' : 'current-password';
    showAuthError('');
  });
  $('#authForm')?.addEventListener('submit', async event => {
    event.preventDefault();
    showAuthError('');
    const emailInput = $('#authEmail');
    const passwordInput = $('#authPassword');
    const email = emailInput.value.trim();
    const password = passwordInput.value;
    const signup = !$('#nameField').classList.contains('hidden');
    if (!email || !password) return showAuthError('Enter your email address and password.');
    if (!emailInput.validity.valid) return showAuthError('Enter a valid email address.');
    if (!auth) return showAuthError('Sign-in service is unavailable. Check your connection and refresh the page.');
    if (signup && !$('#authName').value.trim()) return showAuthError('Enter your name to create an account.');

    const button = $('#authSubmit');
    const originalText = signup ? 'Create account' : 'Sign in';
    button.disabled = true;
    button.textContent = signup ? 'Creating account…' : 'Signing in…';
    try {
      let result;
      if (signup) {
        result = await auth.createUserWithEmailAndPassword(email, password);
        await result.user.updateProfile({ displayName: $('#authName').value.trim() });
      } else {
        result = await auth.signInWithEmailAndPassword(email, password);
      }
      // Firebase's auth-state listener normally restores the app. This fallback
      // also handles cases where that listener completed before the form request.
      if (result.user && currentUser?.uid !== result.user.uid) restoreState(result.user);
    } catch (error) {
      console.error('Authentication failed:', error);
      showAuthError(friendlyAuthError(error));
    } finally {
      button.disabled = false;
      button.textContent = originalText;
    }
  });
  $('#forgotPassword')?.addEventListener('click', async () => {
    const emailInput = $('#authEmail');
    const email = emailInput.value.trim();
    if (!email) return showAuthError('Enter your email address first.');
    if (!emailInput.validity.valid) return showAuthError('Enter a valid email address.');
    if (!auth) return showAuthError('Sign-in service is unavailable.');
    const button = $('#forgotPassword');
    button.disabled = true;
    button.textContent = 'Sending…';
    try {
      await auth.sendPasswordResetEmail(email);
      showAuthError('Password reset email sent. Check your inbox.');
    } catch (error) {
      showAuthError(friendlyAuthError(error));
    } finally {
      button.disabled = false;
      button.textContent = 'Forgot password?';
    }
  });
  if (auth) auth.onAuthStateChanged(user => {
    if (user && currentUser?.uid !== user.uid) restoreState(user);
    else if (!user && !currentUser?.isPreview) {
      stopSubscriptions();
      currentUser = null;
      state = null;
      $('#appShell').classList.add('hidden');
      $('#authScreen').classList.remove('hidden');
    }
  }, error => {
    console.error(error);
    showAuthError('Could not check your sign-in. Refresh and try again.');
  });
}

function makeFriendId() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return 'CX-' + Array.from({
    length: 6
  }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join('');
}
async function setupProfile() {
  if (!db || !currentUser || currentUser.isPreview) return;
  const uid = currentUser.uid,
    ref = db.collection('users').doc(uid);
  let snap = await ref.get();
  if (!snap.exists) {
    let friendId;
    for (let attempt = 0; attempt < 5; attempt++) {
      const candidate = makeFriendId();
      try {
        await db.runTransaction(async tx => {
          const idRef = db.collection('friendIds').doc(candidate),
            existing = await tx.get(idRef);
          if (existing.exists) throw new Error('FRIEND_ID_TAKEN');
          tx.set(idRef, {
            uid,
            createdAt: firebase.firestore.FieldValue.serverTimestamp()
          });
          tx.set(ref, {
            name: state.name.slice(0, 40),
            bio: state.bio.slice(0, 160),
            friendId: candidate,
            isPublic: state.publicId !== false,
            createdAt: firebase.firestore.FieldValue.serverTimestamp(),
            level: 1,
            messageCount: 0,
            theme: state.theme
          });
        });
        friendId = candidate;
        break;
      } catch (error) {
        if (error.message !== 'FRIEND_ID_TAKEN' || attempt === 4) throw error;
      }
    }
    state.friendId = friendId;
  } else {
    const profile = snap.data() || {};
    state.friendId = profile.friendId || state.friendId;
    state.name = currentUser.displayName || profile.name || state.name;
    state.bio = profile.bio || state.bio;
    state.publicId = profile.isPublic !== false;
    state.messageCount = Math.max(state.messageCount || 0, profile.messageCount || 0);
    state.theme = profile.theme || state.theme;
    if (!profile.friendId) await reserveFriendId(ref);
  }
  save();
  drawProfile();
}
async function reserveFriendId(ref) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const candidate = makeFriendId();
    try {
      await db.runTransaction(async tx => {
        const existing = await tx.get(db.collection('friendIds').doc(candidate));
        if (existing.exists) throw new Error('FRIEND_ID_TAKEN');
        tx.set(db.collection('friendIds').doc(candidate), {
          uid: currentUser.uid,
          createdAt: firebase.firestore.FieldValue.serverTimestamp()
        });
        tx.update(ref, {
          friendId: candidate
        });
      });
      state.friendId = candidate;
      return;
    } catch (error) {
      if (error.message !== 'FRIEND_ID_TAKEN' || attempt === 4) throw error;
    }
  }
}

function startPresence() {
  if (!db || !currentUser || currentUser.isPreview) return;
  const ref = db.collection('presence').doc(currentUser.uid);
  const update = online => ref.set({
    online,
    lastSeen: firebase.firestore.FieldValue.serverTimestamp()
  }).catch(() => {});
  update(true);
  const onPageHide = () => update(false);
  window.addEventListener('pagehide', onPageHide, {
    once: true
  });
}

function loadCloudChats() {
  if (!db || !currentUser) return;
  const stop = db.collection('chats').where('participants', 'array-contains', currentUser.uid).onSnapshot(async snapshot => {
    const previous = new Map(state.conversations.map(chat => [chat.firestoreId, chat]));
    const remote = await Promise.all(snapshot.docs.map(async doc => {
      const data = doc.data() || {},
        existing = previous.get(doc.id),
        otherId = (data.participants || []).find(uid => uid !== currentUser.uid);
      let otherName = data.memberNames?.[otherId] || data.name || 'Conversation';
      if (!data.name && otherId && !data.memberNames?.[otherId]) {
        try {
          const person = await db.collection('users').doc(otherId).get();
          otherName = person.data()?.name || otherName;
        } catch {}
      }
      const unread = await getUnread(doc.id).catch(() => existing?.unread || 0);
      return {
        ...(existing || {}),
        id: existing?.id || doc.id,
        firestoreId: doc.id,
        name: data.name || otherName,
        memberNames: data.memberNames || {},
        members: data.participants || [],
        group: data.type === 'group' || data.group === true,
        cloud: true,
        unread,
        lastMessage: data.lastMessage || existing?.lastMessage || '',
        messages: existing?.messages || [],
        sentCount: existing?.sentCount || 0
      };
    }));
    state.conversations = remote.concat(state.conversations.filter(chat => !chat.cloud));
    drawChats();
    drawOrbit();
  }, error => {
    console.error('Could not load chats:', error);
    toast('Could not sync chats. Check Firestore rules and connection.');
  });
  subscriptions.push(stop);
}
async function getUnread(chatId) {
  try {
    const doc = await db.collection('chats').doc(chatId).collection('reads').doc(currentUser.uid).get();
    return doc.exists ? Math.max(0, (doc.data().unread || 0)) : 0;
  } catch {
    return 0;
  }
}

function listenToMessages(chat) {
  if (chatStop) chatStop();
  chatStop = db.collection('chats').doc(chat.firestoreId).collection('messages').orderBy('createdAt').limitToLast(150).onSnapshot(snapshot => {
    chat.messages = snapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data()
    }));
    const last = chat.messages[chat.messages.length - 1];
    if (last) chat.lastMessage = last.text || (last.mediaType ? 'Shared a file' : 'New message');
    if (selectedId === chat.id) drawMessages();
    drawChats();
  }, error => {
    console.error('Could not load messages:', error);
    toast('Messages could not load. Check Firestore rules.');
  });
  db.collection('chats').doc(chat.firestoreId).collection('reads').doc(currentUser.uid).set({
    lastReadAt: firebase.firestore.FieldValue.serverTimestamp(),
    unread: 0
  }, {
    merge: true
  }).catch(() => {});
}
async function loadFriends() {
  if (!db || !currentUser) return;
  try {
    const snapshot = await db.collection('users').doc(currentUser.uid).collection('friends').get();
    const friends = await Promise.all(snapshot.docs.map(async doc => {
      try {
        const profile = await db.collection('users').doc(doc.id).get();
        return {
          id: doc.id,
          ...(profile.data() || {}),
          isFriend: true
        };
      } catch {
        return {
          id: doc.id,
          name: 'Friend',
          isFriend: true
        };
      }
    }));
    state.people = friends;
    renderPeople();
  } catch (error) {
    console.warn('Could not load friends:', error);
  }
}

function renderPeople(results = state?.people || []) {
  const grid = $('#peopleGrid');
  if (!grid) return;
  grid.innerHTML = results.map(person => `<article class="person-card"><span class="avatar">${esc(initials(person.name || 'Friend'))}</span><strong>${esc(person.name || 'Friend')}</strong><small>${person.isFriend ? 'Already in your circle' : person.friendId ? esc(person.friendId) : 'On ChatterX'}</small><button class="${person.isFriend ? 'button-secondary' : 'button-primary'}" ${person.isFriend ? 'disabled' : ''} data-action="add-friend" data-id="${esc(person.id)}">${person.isFriend ? 'Friends ✓' : 'Add friend ＋'}</button></article>`).join('') || '<div class="moment-empty">No people to show yet. Search by Friend ID to find someone.</div>';
}
async function loadFriendRequests() {
  if (!db || !currentUser) return;
  try {
    const snap = await db.collection('friendRequests').where('to', '==', currentUser.uid).where('status', '==', 'pending').get();
    const rows = await Promise.all(snap.docs.map(async doc => {
      const data = doc.data();
      let name = 'ChatterX member';
      try {
        name = (await db.collection('users').doc(data.from).get()).data()?.name || name;
      } catch {}
      return {
        id: doc.id,
        from: data.from,
        name
      };
    }));
    $('#friendRequestCount').textContent = rows.length ? `${rows.length} new` : '';
    $('#friendRequestsSection').classList.toggle('hidden', !rows.length);
    $('#friendRequestsList').innerHTML = rows.map(person => `<article class="person-card"><span class="avatar">${esc(initials(person.name))}</span><strong>${esc(person.name)}</strong><small>Wants to connect</small><div><button class="button-primary" data-action="accept-friend" data-id="${esc(person.id)}">Accept</button><button class="button-secondary" data-action="decline-friend" data-id="${esc(person.id)}">Decline</button></div></article>`).join('');
  } catch (error) {
    console.warn('Could not load friend requests:', error);
  }
}
async function searchPeople() {
  const query = $('#peopleSearch').value.trim();
  if (!query) return toast('Enter a Friend ID or name to search.');
  if (currentUser?.isPreview) {
    const match = (state.people || []).filter(person => `${person.name || ''} ${person.friendId || ''}`.toLowerCase().includes(query.toLowerCase()));
    renderPeople(match);
    if (!match.length) toast('No one in the preview circle matched that search.');
    return;
  }
  if (!db) return toast('Friend search is unavailable right now.');
  try {
    let person = null;
    if (/^CX-[A-HJ-NP-Z2-9]{6}$/i.test(query)) {
      const idDoc = await db.collection('friendIds').doc(query.toUpperCase()).get();
      if (idDoc.exists && idDoc.data().uid !== currentUser.uid) {
        const profile = await db.collection('users').doc(idDoc.data().uid).get();
        if (profile.exists && profile.data().isPublic !== false) person = {
          id: profile.id,
          ...profile.data()
        };
      }
    } else {
      const snap = await db.collection('users').where('isPublic', '==', true).limit(30).get();
      person = snap.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      })).find(item => item.id !== currentUser.uid && item.name?.toLowerCase().includes(query.toLowerCase())) || null;
    }
    if (!person) {
      renderPeople([]);
      return toast('No public profile found. Check the Friend ID and try again.');
    }
    const isFriend = state.people.some(friend => friend.id === person.id);
    renderPeople([{
      ...person,
      isFriend
    }]);
  } catch (error) {
    console.error(error);
    toast('Could not search right now. Check your connection and Firestore rules.');
  }
}
async function sendFriendRequest(uid) {
  if (currentUser?.isPreview) {
    const person = state.people.find(item => item.id === uid);
    if (!person) return;
    if (person.isFriend) return toast(`${person.name} is already in your circle.`);
    person.isFriend = true;
    const chat = { id: `preview-${uid}`, name: person.name, unread: 0, lastMessage: 'Say hello', messages: [], sentCount: 0, cloud: false };
    if (!state.conversations.some(item => item.id === chat.id)) state.conversations.unshift(chat);
    save();
    renderPeople(state.people);
    drawChats();
    drawOrbit();
    toast(`${person.name} joined your preview circle.`);
    return;
  }
  if (!db) return toast('Friend connections are unavailable right now.');
  if (!uid || uid === currentUser.uid) return;
  try {
    const ref = db.collection('friendRequests').doc(`${currentUser.uid}_${uid}`);
    const existing = await ref.get();
    if (existing.exists && existing.data().status === 'pending') return toast('Friend request already sent.');
    await ref.set({
      from: currentUser.uid,
      to: uid,
      status: 'pending',
      createdAt: firebase.firestore.FieldValue.serverTimestamp()
    });
    toast('Friend request sent ✨');
  } catch (error) {
    console.error(error);
    toast('Could not send request. Check Firestore rules.');
  }
}
async function answerFriendRequest(id, accept) {
  try {
    const ref = db.collection('friendRequests').doc(id);
    await ref.update({
      status: accept ? 'accepted' : 'declined'
    });
    if (accept) {
      const from = id.slice(0, id.lastIndexOf('_'));
      const batch = db.batch();
      batch.set(db.collection('users').doc(currentUser.uid).collection('friends').doc(from), {
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      });
      batch.set(db.collection('users').doc(from).collection('friends').doc(currentUser.uid), {
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      });
      await batch.commit();
      await loadFriends();
      toast('You’re friends now!');
    } else toast('Request declined.');
    await loadFriendRequests();
  } catch (error) {
    console.error(error);
    toast('Could not update friend request.');
  }
}
async function startDirectChat(uid) {
  if (!db || currentUser?.isPreview) return toast('Sign in to start a real conversation.');
  try {
    const members = [currentUser.uid, uid].sort();
    const id = `${members[0]}_${members[1]}`;
    let ref = db.collection('chats').doc(id),
      snap = await ref.get();
    if (!snap.exists) {
      const person = await db.collection('users').doc(uid).get();
      await ref.set({
        type: 'direct',
        participants: members,
        memberNames: {
          [currentUser.uid]: state.name,
          [uid]: person.data()?.name || 'Friend'
        },
        createdBy: currentUser.uid,
        lastMessage: '',
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      });
    }
    await loadCloudChats();
    switchView('chats');
    const chat = {
      id,
      firestoreId: id,
      name: state.people.find(person => person.id === uid)?.name || 'Friend',
      members,
      messages: [],
      cloud: true,
      unread: 0
    };
    if (!state.conversations.some(item => item.firestoreId === id)) state.conversations.unshift(chat);
    openChat(id);
  } catch (error) {
    console.error(error);
    toast('Could not start a chat. You may need to be friends first.');
  }
}

function localNewChat() {
  const name = prompt('Who would you like to message?');
  if (!name?.trim()) return;
  const chat = {
    id: `local-${Date.now()}`,
    name: name.trim(),
    messages: [],
    unread: 0,
    lastMessage: 'Say hello',
    cloud: false
  };
  state.conversations.unshift(chat);
  save();
  drawChats();
  openChat(chat.id);
}

function formatClock() {
  return new Date().toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit'
  });
}
async function sendMessage({
  text = '',
  media = null,
  kind = '',
  pulsePattern = null
} = {}) {
  const chat = getChat();
  if (!chat) return toast('Choose a conversation first.');
  if (!text.trim() && !media && kind !== 'pulse') return;
  const message = {
    text: text.trim(),
    from: 'me',
    senderId: currentUser?.uid,
    senderName: state.name,
    time: formatClock(),
    mediaUrl: media?.url || '',
    mediaType: media?.type || '',
    reply: pendingReply,
    messageKind: kind || '',
    ...(pulsePattern ? {
      pulsePattern
    } : {}),
    createdAt: db && chat.cloud ? firebase.firestore.FieldValue.serverTimestamp() : Date.now()
  };
  pendingReply = '';
  $('#replyPreview').classList.add('hidden');
  if (chat.cloud && chat.firestoreId && db && !currentUser?.isPreview) {
    try {
      await db.collection('chats').doc(chat.firestoreId).collection('messages').add(message);
      await db.collection('chats').doc(chat.firestoreId).update({
        lastMessage: text.trim() || (media ? 'Shared a file' : 'Sent a pulse'),
        lastSenderId: currentUser.uid,
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      });
      if (!kind || kind === 'text') await updateMessageCount();
    } catch (error) {
      console.error(error);
      toast('Message was not sent. Check your connection and Firestore rules.');
      return;
    }
  } else {
    message.createdAt = Date.now();
    chat.messages = chat.messages || [];
    chat.messages.push(message);
    chat.lastMessage = text.trim() || (media ? 'Shared a file' : 'Sent a pulse');
    state.messageCount = (state.messageCount || 0) + 1;
    chat.sentCount = (chat.sentCount || 0) + 1;
    save();
    drawMessages();
    drawChats();
    drawOrbit();
  }
  $('#messageInput').value = '';
}
async function updateMessageCount() {
  state.messageCount = (state.messageCount || 0) + 1;
  save();
  drawProfile();
  try {
    await db.collection('users').doc(currentUser.uid).update({
      messageCount: firebase.firestore.FieldValue.increment(1)
    });
  } catch (error) {
    console.warn('Could not sync message count:', error);
  }
}
async function createMoment({
  text = '',
  relay = false,
  promptText = ''
} = {}) {
  if (!text.trim() && !activeUpload) return toast('Write a thought or choose a photo first.');
  let media = null;
  if (activeUpload) {
    toast('Uploading your Moment…');
    media = await uploadToCloudinary(activeUpload);
  }
  if (db && currentUser && !currentUser.isPreview) {
    await db.collection('moments').add({
      authorId: currentUser.uid,
      text: text.trim(),
      mediaUrl: media?.url || '',
      mediaType: media?.type || '',
      createdAt: firebase.firestore.FieldValue.serverTimestamp(),
      expiresAt: firebase.firestore.Timestamp.fromDate(new Date(Date.now() + 24 * 60 * 60 * 1000)),
      isRelay: relay,
      prompt: relay ? promptText.trim() : ''
    });
  } else {
    state.moments.unshift({
      id: `local-${Date.now()}`,
      authorId: currentUser.uid,
      name: state.name,
      text: text.trim(),
      mediaUrl: media?.url || '',
      mediaType: media?.type || '',
      createdAt: Date.now(),
      isRelay: relay,
      prompt: promptText.trim(),
      local: true
    });
    save();
    drawMoments();
    drawStories();
  }
  activeUpload = null;
  closeDialog();
  toast(relay ? 'Your Moment Relay is live ✨' : 'Your Moment is ready ✨');
}

function newMomentDialog(relay = false) {
  activeUpload = null;
  momentRelayPrompt = '';
  showDialog(`<h2 class="dialog-title">${relay ? 'Start a Moment Relay ✦' : 'Make a Moment ◉'}</h2><p class="dialog-copy">${relay ? 'Ask a question and invite your circle to add their piece.' : 'Share a photo, a thought, or a small win. Moments are here for 24 hours.'}</p>${relay ? '<label class="capsule-label">Your question<input class="dialog-input" id="momentPrompt" maxlength="160" placeholder="What made you smile today?"></label>' : ''}<textarea class="dialog-input" id="momentText" rows="4" maxlength="500" placeholder="${relay ? 'Add a little context (optional)…' : 'What’s happening in your world?'}"></textarea><div class="capsule-tools"><button type="button" class="button-secondary" data-action="moment-attach">＋ Photo or video</button><span id="momentAttachmentName"></span></div><div class="dialog-actions"><button type="button" class="button-primary" data-action="moment-publish">${relay ? 'Start relay ↗' : 'Share Moment ↗'}</button></div>`);
}
async function loadMoments() {
  if (!db || !currentUser || currentUser.isPreview) return;
  try {
    const snap = await db.collection('moments').where('expiresAt', '>', firebase.firestore.Timestamp.fromDate(new Date())).orderBy('expiresAt').limit(50).get();
    const rows = await Promise.all(snap.docs.map(async doc => {
      const item = {
        id: doc.id,
        ...doc.data()
      };
      try {
        const profile = await db.collection('users').doc(item.authorId).get();
        item.name = profile.data()?.name || 'Friend';
      } catch {
        item.name = 'Friend';
      }
      return item;
    }));
    state.moments = rows;
    save();
    drawMoments();
    drawStories();
  } catch (error) {
    console.warn('Could not load Moments:', error);
  }
}

function composeMomentComment(id) {
  const text = prompt('Write a reply to this Moment:');
  if (!text?.trim()) return;
  if (!db || currentUser?.isPreview) return toast('Moment replies need a connected account.');
  db.collection('moments').doc(id).collection('comments').add({
    authorId: currentUser.uid,
    name: state.name,
    text: text.trim().slice(0, 500),
    createdAt: firebase.firestore.FieldValue.serverTimestamp()
  }).then(() => toast('Reply added.')).catch(error => {
    console.error(error);
    toast('Could not add reply.');
  });
}

function renderSaved() {
  const items = state.saved || [];
  showDialog(`<h2 class="dialog-title">Saved messages ☆</h2><p class="dialog-copy">The words you want to find again.</p><div class="saved-message-list">${items.map((item, index) => `<article><p>${esc(item.text)}</p><small>${esc(item.chatName || 'Conversation')} · ${esc(item.time || '')}</small><button class="text-button" data-action="remove-saved" data-index="${index}">Remove</button></article>`).join('') || '<p class="dialog-copy">No saved messages yet. Tap ☆ beside a message to keep it here.</p>'}</div>`);
}

function editProfileDialog() {
  showDialog(`<h2 class="dialog-title">Your profile</h2><label class="capsule-label">Name<input class="dialog-input" id="editName" maxlength="40" value="${esc(state.name)}"></label><label class="capsule-label">About you<textarea class="dialog-input" id="editBio" maxlength="160" rows="3">${esc(state.bio || '')}</textarea></label><div class="dialog-actions"><button class="button-primary" data-action="save-profile">Save changes</button></div>`);
}
async function saveProfile() {
  const name = $('#editName').value.trim(),
    bio = $('#editBio').value.trim();
  if (!name) return toast('Your name can’t be empty.');
  state.name = name;
  state.bio = bio;
  save();
  drawProfile();
  closeDialog();
  if (auth?.currentUser && !currentUser?.isPreview) {
    try {
      await auth.currentUser.updateProfile({
        displayName: name
      });
      await db.collection('users').doc(currentUser.uid).update({
        name,
        bio
      });
    } catch (error) {
      console.error(error);
      toast('Saved here, but could not sync your profile yet.');
    }
  }
}

function incomingCallNotice(data) {
  if (Notification.permission === 'granted') new Notification(data.title, {
    body: data.type === 'video' ? 'Incoming video call' : 'Incoming voice call',
    icon: '/favicon.ico'
  });
  else toast(data.title);
}
async function toggleNotifications() {
  if (!('Notification' in window)) return toast('Notifications are not supported in this browser.');
  const permission = await Notification.requestPermission();
  $('#notificationStatus').textContent = permission === 'granted' ? 'Notifications are enabled for this browser.' : 'Notifications are currently turned off in browser settings.';
  toast(permission === 'granted' ? 'Notifications enabled.' : 'Notification permission was not granted.');
}
async function createGroup() {
  if (!db || currentUser?.isPreview) return toast('Sign in to create a group chat.');
  const name = $('#groupName')?.value.trim(),
    ids = $$('#groupFriends input:checked').map(input => input.value);
  if (!name) return toast('Give your group a name.');
  if (!ids.length) return toast('Choose at least one friend.');
  try {
    const participants = [...new Set([currentUser.uid, ...ids])];
    const ref = await db.collection('chats').add({
      type: 'group',
      group: true,
      name: name.slice(0, 50),
      participants,
      admins: [currentUser.uid],
      createdBy: currentUser.uid,
      memberNames: {
        [currentUser.uid]: state.name
      },
      lastMessage: '',
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    });
    closeDialog();
    await loadCloudChats();
    toast('Group created!');
  } catch (error) {
    console.error(error);
    toast('Could not create group.');
  }
}
async function groupDialog() {
  if (!db || currentUser?.isPreview) return toast('Sign in to create a group chat.');
  showDialog('<h2 class="dialog-title">New group conversation</h2><label class="capsule-label">Group name<input class="dialog-input" id="groupName" maxlength="50" placeholder="The good ones"></label><div id="groupFriends" class="capsule-friends">Loading your friends…</div><div class="dialog-actions"><button type="button" class="button-primary" data-action="create-group">Create group ↗</button></div>');
  try {
    const snap = await db.collection('users').doc(currentUser.uid).collection('friends').get();
    const list = await Promise.all(snap.docs.map(async doc => {
      const p = await db.collection('users').doc(doc.id).get();
      return {
        id: doc.id,
        name: p.data()?.name || 'Friend'
      };
    }));
    if ($('#groupFriends')) $('#groupFriends').innerHTML = list.map(person => `<label class="capsule-friend"><input type="checkbox" value="${esc(person.id)}"><span>${esc(person.name)}</span></label>`).join('') || 'Add friends first to make a group.';
  } catch {
    if ($('#groupFriends')) $('#groupFriends').textContent = 'Could not load your friends.';
  }
}
async function openMystery(id) {
  const chat = getChat(),
    message = chat?.messages?.find(item => item.id === id);
  if (!message) return;
  if (!chat.cloud || !db) {
    message.openedBy = [...(message.openedBy || []), currentUser.uid];
    drawMessages();
    return toast('You found: ' + (message.text || 'A little surprise!'));
  }
  try {
    await db.collection('chats').doc(chat.firestoreId).collection('messages').doc(id).update({
      openedBy: firebase.firestore.FieldValue.arrayUnion(currentUser.uid)
    });
  } catch (error) {
    console.error(error);
    toast('Could not open this surprise.');
  }
}
async function handleAction(action, button) {
  const id = button.dataset.id;
  if (action === 'new-chat') return localNewChat();
  if (action === 'new-group') return groupDialog();
  if (action === 'close-chat' || action === 'app-back') return closeChat();
  if (action === 'edit-profile') return editProfileDialog();
  if (action === 'save-profile') return saveProfile();
  if (action === 'signout') {
    if (currentUser?.isPreview) {
      stopSubscriptions();
      currentUser = null;
      state = null;
      $('#appShell').classList.add('hidden');
      $('#authScreen').classList.remove('hidden');
    } else auth?.signOut();
    return;
  }
  if (action === 'reset' && confirm('Clear saved app data in this browser?')) {
    localStorage.removeItem(`chatterx-state-${currentUser.uid}`);
    location.reload();
    return;
  }
  if (action === 'copy-id') {
    try {
      await navigator.clipboard.writeText($('#friendId').textContent);
      toast('Friend ID copied.');
    } catch {
      toast('Could not copy Friend ID.');
    }
    return;
  }
  if (action === 'new-moment') return newMomentDialog(false);
  if (action === 'relay-create') return newMomentDialog(true);
  if (action === 'moment-attach') return $('#momentMediaInput').click();
  if (action === 'moment-publish') {
    try {
      const promptText = $('#momentPrompt')?.value.trim() || '';
      if ($('#momentPrompt') && !promptText) return toast('Add a question for your relay.');
      await createMoment({
        text: $('#momentText').value,
        relay: !!$('#momentPrompt'),
        promptText
      });
    } catch (error) {
      toast(error.message);
    }
    return;
  }
  if (action === 'delete-moment') {
    if (!id || !confirm('Delete this Moment?')) return;
    if (db && !currentUser?.isPreview) db.collection('moments').doc(id).delete().then(loadMoments).catch(() => toast('Could not delete Moment.'));
    else {
      state.moments = state.moments.filter(item => item.id !== id);
      save();
      drawMoments();
      drawStories();
    }
    return;
  }
  if (action === 'moment-like') {
    if (currentUser?.isPreview) {
      const item = state.moments.find(moment => moment.id === id);
      if (item) {
        item.liked = !item.liked;
        item.likes = Math.max(0, (item.likes || 0) + (item.liked ? 1 : -1));
        save();
        drawMoments();
      }
      return;
    }
    const ref = db.collection('moments').doc(id).collection('likes').doc(currentUser.uid);
    try {
      const snap = await ref.get();
      if (snap.exists) await ref.delete();
      else await ref.set({
        uid: currentUser.uid,
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      });
      toast(snap.exists ? 'Like removed.' : 'You liked this Moment.');
    } catch {
      toast('Could not update your like.');
    }
    return;
  }
  if (action === 'moment-comment') {
    if (currentUser?.isPreview) {
      const item = state.moments.find(moment => moment.id === id);
      const text = prompt('Write a reply to this Moment:');
      if (item && text?.trim()) {
        item.comments = [...(item.comments || []), { name: state.name, text: text.trim().slice(0, 300) }];
        save();
        drawMoments();
        toast('Reply added.');
      }
      return;
    }
    return composeMomentComment(id);
  }
  if (action === 'relay-join') {
    const text = prompt('Add your piece to the story:');
    if (!text?.trim()) return;
    if (currentUser?.isPreview) {
      const item = state.moments.find(moment => moment.id === id);
      if (item) {
        item.relayEntries = [...(item.relayEntries || []), { name: state.name, text: text.trim().slice(0, 300) }];
        save();
        drawMoments();
        toast('You added to the relay!');
      }
      return;
    }
    if (!db) return toast('Moment Relay is unavailable right now.');
    db.collection('moments').doc(id).collection('relayEntries').doc(currentUser.uid).set({
      authorId: currentUser.uid,
      name: state.name,
      text: text.trim().slice(0, 300),
      mediaUrl: '',
      mediaType: '',
      createdAt: firebase.firestore.FieldValue.serverTimestamp()
    }).then(() => toast('You added to the relay!')).catch(() => toast('Could not add to this relay.'));
    return;
  }
  if (action === 'add-friend') return sendFriendRequest(id);
  if (action === 'accept-friend') return answerFriendRequest(id, true);
  if (action === 'decline-friend') return answerFriendRequest(id, false);
  if (action === 'pin-picker') {
    const chats = state.conversations;
    showDialog(`<h2 class="dialog-title">Keep your people close</h2><p class="dialog-copy">Choose conversations to pin at the top of your list.</p><div class="capsule-friends">${chats.map(chat => `<label class="capsule-friend"><input type="checkbox" data-pin-id="${esc(chat.id)}" ${state.pinned.includes(chat.id) ? 'checked' : ''}><span>${esc(chat.name)}</span></label>`).join('') || 'Start a conversation to pin it here.'}</div><div class="dialog-actions"><button class="button-primary" data-action="save-pins">Save pins</button></div>`);
    return;
  }
  if (action === 'save-pins') {
    state.pinned = $$('[data-pin-id]:checked').map(input => input.dataset.pinId);
    save();
    drawChats();
    closeDialog();
    return;
  }
  if (action === 'call' || action === 'video-call') {
    if (currentUser?.isPreview) return toast('Calls need a signed-in conversation.');
    window.ChatterCalls?.start(action === 'video-call' ? 'video' : 'audio');
    return;
  }
  if (action === 'details') {
    const chat = getChat();
    showDialog(`<h2 class="dialog-title">${esc(chat?.name || 'Conversation')}</h2><p class="dialog-copy">${chat?.group ? 'Group conversation' : 'A place for good conversations.'}</p><div class="dialog-actions"><button class="button-secondary" data-action="toggle-pin" data-id="${esc(chat?.id || '')}">${state.pinned.includes(chat?.id) ? 'Unpin conversation' : 'Pin conversation'}</button>${chat?.cloud && chat.group ? '<button class="button-secondary" data-action="leave-group">Leave group</button>' : ''}</div>`);
    return;
  }
  if (action === 'toggle-pin') {
    if (state.pinned.includes(id)) state.pinned = state.pinned.filter(item => item !== id);
    else state.pinned.push(id);
    save();
    drawChats();
    closeDialog();
    return;
  }
  if (action === 'leave-group') {
    const chat = getChat();
    if (!chat?.cloud) return;
    try {
      await db.collection('chats').doc(chat.firestoreId).update({
        participants: firebase.firestore.FieldValue.arrayRemove(currentUser.uid),
        admins: firebase.firestore.FieldValue.arrayRemove(currentUser.uid),
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      });
      closeDialog();
      closeChat();
      toast('You left the group.');
    } catch {
      toast('Could not leave the group.');
    }
    return;
  }
  if (action === 'orbit-zoom-in' || action === 'orbit-zoom-out' || action === 'orbit-zoom-reset') {
    orbitZoom = action === 'orbit-zoom-reset' ? 1 : Math.max(.7, Math.min(1.35, orbitZoom + (action === 'orbit-zoom-in' ? .1 : -.1)));
    drawOrbit();
    return;
  }
  if (action === 'orbit-sound') {
    const toggle = $('.orbit-sound-toggle');
    const enabled = toggle?.getAttribute('aria-pressed') !== 'true';
    toggle?.setAttribute('aria-pressed', String(enabled));
    if (toggle) toggle.textContent = enabled ? '♪ Sound on' : '♪ Sound off';
    try {
      if (enabled) {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (AudioContextClass && !orbitOscillator) {
          orbitAudioContext = orbitAudioContext || new AudioContextClass();
          orbitOscillator = orbitAudioContext.createOscillator();
          orbitGain = orbitAudioContext.createGain();
          orbitOscillator.type = 'sine';
          orbitOscillator.frequency.value = 110;
          orbitGain.gain.value = .008;
          orbitOscillator.connect(orbitGain).connect(orbitAudioContext.destination);
          orbitOscillator.start();
        }
        orbitAudioContext?.resume();
      } else if (orbitOscillator) {
        orbitOscillator.stop();
        orbitOscillator = null;
        orbitGain = null;
      }
    } catch (error) {
      console.warn('Orbit audio is unavailable:', error);
      toast('Sound is not available in this browser.');
    }
    return;
  }
  if (action === 'enable-notifications') return toggleNotifications();
  if (action === 'view-saved-messages') return renderSaved();
  if (action === 'remove-saved') {
    state.saved.splice(Number(button.dataset.index), 1);
    save();
    renderSaved();
    return;
  }
  if (action === 'reply-message') {
    const chat = getChat(),
      msg = chat?.messages.find(item => item.id === id);
    pendingReply = msg?.text || 'Shared a file';
    $('#replyToName').textContent = msg?.senderName || chat?.name || 'Friend';
    $('#replyPreview').classList.remove('hidden');
    $('#messageInput').focus();
    return;
  }
  if (action === 'cancel-reply') {
    pendingReply = '';
    $('#replyPreview').classList.add('hidden');
    return;
  }
  if (action === 'save-message') {
    const msg = getChat()?.messages.find(item => item.id === id);
    if (msg) {
      state.saved.unshift({
        text: msg.text || 'Shared media',
        chatName: getChat().name,
        time: msg.time || formatClock(),
        id
      });
      save();
      toast('Message saved ☆');
    }
    return;
  }
  if (action === 'edit-message') {
    const msg = getChat()?.messages.find(item => item.id === id);
    if (!msg) return;
    const text = prompt('Edit your message', msg.text || '');
    if (text === null || !text.trim()) return;
    if (getChat().cloud && db) {
      db.collection('chats').doc(getChat().firestoreId).collection('messages').doc(id).update({
        text: text.trim(),
        editedAt: firebase.firestore.FieldValue.serverTimestamp()
      }).catch(() => toast('Could not edit message.'));
    } else {
      msg.text = text.trim();
      msg.editedAt = Date.now();
      save();
      drawMessages();
    }
    return;
  }
  if (action === 'open-mystery') return openMystery(id);
  if (action === 'composer-menu') {
    const menu = $('#composerMenu');
    menu.classList.toggle('hidden');
    button.setAttribute('aria-expanded', String(!menu.classList.contains('hidden')));
    return;
  }
  if (action === 'attachment') {
    $('#composerMenu').classList.add('hidden');
    $('#attachmentInput').click();
    return;
  }
  if (action === 'emoji') {
    $('#messageInput').value += ' ✨';
    $('#messageInput').focus();
    $('#composerMenu').classList.add('hidden');
    return;
  }
  if (action === 'pulse-message') {
    $('#composerMenu').classList.add('hidden');
    return sendMessage({
      text: 'A little hello',
      kind: 'pulse',
      pulsePattern: [2, 4, 3, 6, 2]
    });
  }
  if (action === 'mystery-compose') {
    $('#composerMenu').classList.add('hidden');
    const text = prompt('Write a surprise message:');
    if (text?.trim()) {
      const chat = getChat();
      if (chat?.cloud && db) sendCloudSpecial(chat, text.trim(), 'mystery');
      else sendMessage({
        text: text.trim(),
        kind: 'mystery'
      });
    }
    return;
  }
  if (action === 'voice-postcard') {
    $('#composerMenu').classList.add('hidden');
    return recordVoiceMessage();
  }
  if (action === 'dialog-back') return closeDialog();
}
async function sendCloudSpecial(chat, text, kind) {
  try {
    await db.collection('chats').doc(chat.firestoreId).collection('messages').add({
      text,
      senderId: currentUser.uid,
      senderName: state.name,
      messageKind: kind,
      openedBy: [],
      createdAt: firebase.firestore.FieldValue.serverTimestamp()
    });
    await db.collection('chats').doc(chat.firestoreId).update({
      lastMessage: kind === 'mystery' ? '🎁 Mystery Drop' : text,
      lastSenderId: currentUser.uid,
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    });
  } catch (error) {
    console.error(error);
    toast('Could not send that message.');
  }
}
async function recordVoiceMessage() {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return toast('Voice recording is not supported in this browser.');
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: true
    });
    const recorder = new MediaRecorder(stream),
      chunks = [];
    showDialog('<h2 class="dialog-title">Voice postcard ♫</h2><p class="dialog-copy" id="voiceStatus">Recording… speak from the heart.</p><div class="dialog-actions"><button type="button" class="button-secondary" data-action="cancel-voice">Cancel</button><button type="button" class="button-primary" data-action="stop-voice">Stop & send</button></div>');
    recorder.ondataavailable = event => {
      if (event.data.size) chunks.push(event.data);
    };
    recorder.onstop = async () => {
      stream.getTracks().forEach(track => track.stop());
      if (window.voiceRecorderCancelled || !chunks.length) {
        window.voiceRecorderCancelled = false;
        return;
      }
      try {
        const media = await uploadToCloudinary(new File(chunks, 'voice-postcard.webm', {
          type: recorder.mimeType || 'audio/webm'
        }));
        await sendMessage({
          text: 'A voice postcard ♫',
          media
        });
        closeDialog();
      } catch (error) {
        toast(error.message);
      }
    };
    window.activeVoiceRecorder = recorder;
    recorder.start();
  } catch (error) {
    console.error(error);
    toast('Could not access your microphone. Check browser permissions.');
  }
}

function initEvents() {
  document.addEventListener('click', event => {
    const chatButton = event.target.closest('[data-chat-id]');
    if (chatButton) {
      openChat(chatButton.dataset.chatId);
      return;
    }
    const viewButton = event.target.closest('[data-view]');
    if (viewButton) {
      switchView(viewButton.dataset.view);
      return;
    }
    const momentButton = event.target.closest('[data-moment-id]');
    if (momentButton) {
      switchView('moments');
      return;
    }
    const button = event.target.closest('[data-action]');
    if (button) handleAction(button.dataset.action, button);
  });
  $('#messageForm')?.addEventListener('submit', async event => {
    event.preventDefault();
    const text = $('#messageInput').value.trim();
    if (text) await sendMessage({
      text
    });
  });
  $('#chatSearch')?.addEventListener('input', drawChats);
  $$('[data-filter]').forEach(button => button.addEventListener('click', () => {
    filter = button.dataset.filter;
    $$('[data-filter]').forEach(item => item.classList.toggle('selected', item === button));
    drawChats();
  }));
  $('#peopleSearchButton')?.addEventListener('click', searchPeople);
  $('#peopleSearch')?.addEventListener('keydown', event => {
    if (event.key === 'Enter') searchPeople();
  });
  $('#refreshPeople')?.addEventListener('click', () => {
    renderPeople(state?.people || []);
    loadFriends();
  });
  $$('.theme-option').forEach(button => button.addEventListener('click', () => {
    state.theme = button.dataset.theme;
    document.documentElement.dataset.theme = state.theme;
    save();
    $$('.theme-option').forEach(item => item.classList.toggle('selected', item === button));
    if (db && !currentUser?.isPreview) db.collection('users').doc(currentUser.uid).update({
      theme: state.theme
    }).catch(() => {});
  }));
  $('#publicToggle')?.addEventListener('change', event => {
    state.publicId = event.target.checked;
    save();
    if (db && !currentUser?.isPreview) db.collection('users').doc(currentUser.uid).update({
      isPublic: state.publicId
    }).catch(() => toast('Could not sync privacy setting.'));
  });
  $('#muteCallsToggle')?.addEventListener('change', event => {
    state.muteCalls = event.target.checked;
    save();
  });
  $('#attachmentInput')?.addEventListener('change', async event => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      toast('Uploading your file…');
      const media = await uploadToCloudinary(file);
      await sendMessage({
        text: '',
        media
      });
    } catch (error) {
      toast(error.message);
    }
  });
  $('#momentMediaInput')?.addEventListener('change', event => {
    activeUpload = event.target.files?.[0] || null;
    event.target.value = '';
    const label = $('#momentAttachmentName');
    if (label) label.textContent = activeUpload?.name || '';
  });
  $('#appDialog')?.addEventListener('close', () => {
    activeUpload = null;
  });
  window.addEventListener('popstate', event => {
    if (!currentUser) return;
    const route = event.state?.chatterxApp ? event.state : {
      view: 'chats'
    };
    switchView(route.view || 'chats', false);
    if (route.chatId) openChat(route.chatId);
  });
  document.addEventListener('keydown', event => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      $('#chatSearch')?.focus();
    }
    if (event.key === 'Escape' && !$('#appDialog')?.open && selectedId) closeChat();
  });
  document.addEventListener('click', event => {
    const action = event.target.closest('[data-action]')?.dataset.action;
    if (action === 'stop-voice') {
      const recorder = window.activeVoiceRecorder;
      if (recorder?.state === 'recording') recorder.stop();
      window.activeVoiceRecorder = null;
    }
    if (action === 'cancel-voice') {
      window.voiceRecorderCancelled = true;
      const recorder = window.activeVoiceRecorder;
      if (recorder?.state === 'recording') recorder.stop();
      window.activeVoiceRecorder = null;
      closeDialog();
    }
  });
}
try {
  initEvents();
  startAuthentication();
} catch (error) {
  console.error('App failed to start:', error);
  const authError = $('#authError');
  if (authError) authError.textContent = 'The app could not start. Please refresh the page.';
}
