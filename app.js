/* ChatterX core: utilities, profiles, auth, chats, messages, friends and settings. */
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const esc = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
} [character]));
/* Only https links are allowed for photos, media and links. */
function safeHttps(value) {
  const text = String(value || '').trim();
  if (!/^https:\/\//i.test(text)) return '';
  try {
    const url = new URL(text);
    return url.protocol === 'https:' ? url.href : '';
  } catch { return ''; }
}
/* Password rule for new accounts only, so old passwords still work. */
function passwordProblem(password) {
  const text = String(password || '');
  if (text.length < 8) return 'Choose a password with at least 8 characters.';
  if (!/[A-Za-z]/.test(text) || !/[0-9]/.test(text)) return 'Use at least one letter and one number in your password.';
  return '';
}
const UPLOAD_TYPES = {
  image: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
  video: ['video/mp4', 'video/webm', 'video/quicktime'],
  audio: ['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/m4a']
};
const UPLOAD_MAX = { image: 10 * 1024 * 1024, video: 25 * 1024 * 1024, audio: 10 * 1024 * 1024 };
const PLUS_UPLOAD_MAX = { image: 20 * 1024 * 1024, video: 50 * 1024 * 1024, audio: 20 * 1024 * 1024 };
const CAPSULE_FREE_LIMIT = 5; // sealed Time Capsules for free accounts
const GROUP_FREE_LIMIT = 100, GROUP_PLUS_LIMIT = 250; // people in one group
const PLUS_SKINS = ['ocean', 'sunset', 'forest', 'rose'];
const SHOP_SKINS = ['neon', 'cyber', 'candy', 'chai', 'mint', 'sand'];
const ALL_SKINS = [...PLUS_SKINS, ...SHOP_SKINS];
const SKIN_PACK = { neon: 'neon', cyber: 'neon', candy: 'neon', chai: 'earth', mint: 'earth', sand: 'earth' };
const STICKER_PACKS = [
  { id: 'basics', name: 'Basics', price: 0, stickers: [
    { id: 'hi', emoji: '👋', text: 'Hi!' }, { id: 'bye', emoji: '👋', text: 'Bye!' },
    { id: 'yes', emoji: '👍', text: 'Yes!' }, { id: 'no', emoji: '👎', text: 'No!' },
    { id: 'ok', emoji: '👌', text: 'OK!' }, { id: 'thanks', emoji: '🙏', text: 'Thank you' },
    { id: 'sorry', emoji: '🥺', text: 'Sorry' }, { id: 'lol', emoji: '😂', text: 'Haha!' }
  ] },
  { id: 'desi', name: 'Desi', price: 19, stickers: [
    { id: 'namaste', emoji: '🙏', text: 'Namaste' }, { id: 'chai', emoji: '☕', text: 'Chai break' },
    { id: 'morning', emoji: '🌅', text: 'Good morning' }, { id: 'yaar', emoji: '🤙', text: 'Hey yaar' },
    { id: 'wah', emoji: '🤩', text: 'Wah!' }, { id: 'dhoom', emoji: '🕺', text: 'Dhoom!' },
    { id: 'bas', emoji: '✋', text: 'Bas karo' }, { id: 'shabaash', emoji: '🏆', text: 'Shabaash' }
  ] },
  { id: 'love', name: 'Love', price: 19, stickers: [
    { id: 'love', emoji: '❤️', text: 'Love you' }, { id: 'miss', emoji: '🥺', text: 'Miss you' },
    { id: 'hug', emoji: '🤗', text: 'Hug' }, { id: 'kiss', emoji: '😘', text: 'Kiss' },
    { id: 'cutie', emoji: '🥰', text: 'Cutie' }, { id: 'forever', emoji: '💞', text: 'Forever' },
    { id: 'goodnight', emoji: '🌙', text: 'Good night' }, { id: 'special', emoji: '🌹', text: 'You’re special' }
  ] },
  { id: 'party', name: 'Party', price: 29, stickers: [
    { id: 'birthday', emoji: '🎂', text: 'Happy birthday' }, { id: 'congrats', emoji: '🎉', text: 'Congrats!' },
    { id: 'cheers', emoji: '🥂', text: 'Cheers' }, { id: 'party', emoji: '🪩', text: 'Party time' },
    { id: 'yay', emoji: '🙌', text: 'Yay!' }, { id: 'best', emoji: '🏆', text: 'Best day' },
    { id: 'dance', emoji: '💃', text: 'Let’s dance' }, { id: 'treat', emoji: '🍕', text: 'Treat time' }
  ] }
];
const THEME_PACKS = [
  { id: 'neon', name: 'Neon pack', price: 29, skins: ['neon', 'cyber', 'candy'] },
  { id: 'earth', name: 'Earth pack', price: 19, skins: ['chai', 'mint', 'sand'] }
];
const SHOP_PACKS = [...STICKER_PACKS, ...THEME_PACKS];
function uploadProblem(file) {
  if (!file) return 'Choose a file first.';
  const mime = String(file.type || '').split(';')[0].trim().toLowerCase();
  const kind = Object.keys(UPLOAD_TYPES).find(key => UPLOAD_TYPES[key].includes(mime));
  if (!kind) return 'This file type is not allowed. Use a JPG, PNG, WebP or GIF image, an MP4, WebM or MOV video, or an audio voice note.';
  const max = state?.plus ? PLUS_UPLOAD_MAX : UPLOAD_MAX;
  if (file.size > max[kind]) return `Please choose a file smaller than ${max[kind] / (1024 * 1024)} MB.`;
  return '';
}
let signingUp = false;
// On sign out, remove the chat list and names. Keep pins, saved messages and settings.
function clearDeviceData(uid) {
  try {
    localStorage.removeItem('chatterx-last-uid');
    if (!uid) return;
    const saved = JSON.parse(localStorage.getItem(`chatterx-state-${uid}`) || 'null');
    if (!saved) return;
    ['conversations', 'people', 'suggestions', 'searchResults', 'requests', 'sent'].forEach(key => delete saved[key]);
    localStorage.setItem(`chatterx-state-${uid}`, JSON.stringify(saved));
  } catch {}
}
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
  name: '', theme: 'light', skin: '', publicId: true, photoURL: '',
  bio: 'Collecting little moments and long conversations.',
  messageCount: 0, conversations: [], people: [], pinned: [], saved: [],
  lastRead: {}, orbit: {}, muteCalls: false, plus: false, plusUntil: 0,
  packs: [], stickerPack: ''
};
const PLUS_PRICE = 49; // rupees per month
let state = null, currentUser = null, db = null, auth = null;
let selectedId = null, filter = 'all', toastTimer = null, chatStop = null, presenceStop = null, presenceTimer = null;
let subscriptions = [], pendingReply = '', editingMessageId = null;
const profiles = new Map();
const ME = () => currentUser?.uid || '';

/* ---------- small helpers ---------- */
function toast(message) {
  const node = $('#toast');
  if (!node) return;
  node.textContent = message;
  node.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.classList.remove('visible'), 3200);
}
function initials(name = '') {
  return String(name).trim().split(/\s+/).slice(0, 2).map(part => part[0] || '').join('').toUpperCase() || '?';
}
function safeDate(value) {
  if (!value) return new Date();
  if (value.toDate) return value.toDate();
  if (typeof value === 'object' && value.seconds) return new Date(value.seconds * 1000);
  return new Date(value);
}
function tsMs(value) {
  if (!value) return 0;
  if (value.toMillis) return value.toMillis();
  if (typeof value === 'object' && value.seconds) return value.seconds * 1000;
  const n = typeof value === 'number' ? value : new Date(value).getTime();
  return Number.isFinite(n) ? n : 0;
}
function timeAgo(value) {
  const d = safeDate(value), s = Math.max(0, (Date.now() - d.getTime()) / 1000);
  if (s < 45) return 'just now';
  if (s < 3600) return Math.round(s / 60) + 'm ago';
  if (s < 86400) return Math.round(s / 3600) + 'h ago';
  if (s < 604800) return Math.round(s / 86400) + 'd ago';
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}
function shortTime(value) {
  const d = safeDate(value), now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (now - d < 6 * 86400000) return d.toLocaleDateString([], { weekday: 'short' });
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}
function dayLabel(date) {
  const now = new Date(), y = new Date(Date.now() - 86400000);
  if (date.toDateString() === now.toDateString()) return 'Today';
  if (date.toDateString() === y.toDateString()) return 'Yesterday';
  return date.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' });
}
function fmtDuration(sec) {
  sec = Math.max(0, Math.round(sec));
  if (sec < 60) return sec + ' sec';
  const m = Math.floor(sec / 60);
  if (m < 60) return m + ' min';
  const h = Math.floor(m / 60), rm = m % 60;
  return rm && h < 100 ? `${h}h ${rm}m` : `${h}h`;
}
function cdn(url, transform) {
  if (!url || !transform || !/res\.cloudinary\.com\/.+\/image\/upload\//.test(url)) return url || '';
  return url.replace('/upload/', `/upload/${transform}/`);
}
function avatar(name, photo, cls = '') {
  const src = safeHttps(cdn(photo, 'c_fill,g_face,w_200,h_200,q_auto,f_auto'));
  const img = src ? `<img src="${esc(src)}" alt="" loading="lazy">` : '';
  return `<span class="avatar ${esc(cls)}"><b>${esc(initials(name))}</b>${img}</span>`;
}
function icon(name, cls = '') {
  return `<svg class="ic ${cls}"><use href="#i-${name}"/></svg>`;
}
function showDialog(content) {
  $('#dialogContent').innerHTML = content;
  const dialog = $('#appDialog');
  if (!dialog.open) dialog.showModal();
}
function closeDialog() {
  if ($('#appDialog').open) $('#appDialog').close();
}

/* ---------- media (Cloudinary) ---------- */
function compressImage(file, max = 1600, quality = .82) {
  return new Promise(resolve => {
    if (!file.type.startsWith('image/') || file.type === 'image/gif' || file.size < 350 * 1024) return resolve(file);
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(blob => {
        URL.revokeObjectURL(url);
        resolve(blob && blob.size < file.size ? new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : file);
      }, 'image/jpeg', quality);
    };
    img.onerror = () => { URL.revokeObjectURL(url); resolve(file); };
    img.src = url;
  });
}
function uploadToCloudinary(file, onProgress) {
  const config = window.CHATTERX_MEDIA_CONFIG || {};
  if (!config.cloudName || !config.uploadPreset) return Promise.reject(new Error('Uploads are not set up. Add your Cloudinary details in media-config.js.'));
  const problem = uploadProblem(file);
  if (problem) return Promise.reject(new Error(problem));
  const mime = String(file.type || '').split(';')[0].trim().toLowerCase();
  const kind = mime.startsWith('video/') || mime.startsWith('audio/') ? 'video' : 'image';
  return compressImage(file).then(prepared => new Promise((resolve, reject) => {
    const body = new FormData();
    body.append('file', prepared);
    body.append('upload_preset', config.uploadPreset);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `https://api.cloudinary.com/v1_1/${encodeURIComponent(config.cloudName)}/${kind}/upload`);
    xhr.upload.onprogress = event => { if (event.lengthComputable && onProgress) onProgress(event.loaded / event.total); };
    xhr.onload = () => {
      let result = {};
      try { result = JSON.parse(xhr.responseText); } catch {}
      if (xhr.status >= 200 && xhr.status < 300 && result.secure_url) resolve({ url: result.secure_url, type: mime.startsWith('audio/') ? 'audio' : kind });
      else reject(new Error(result.error?.message || 'Upload failed. Check that your Cloudinary upload preset is unsigned.'));
    };
    xhr.onerror = () => reject(new Error('Upload failed. Check your connection.'));
    xhr.send(body);
  }));
}
function uploadWithToast(file, label = 'Uploading') {
  return uploadToCloudinary(file, p => toast(`${label}… ${Math.round(p * 100)}%`));
}
function renderMedia(url, type = 'image') {
  let src = '';
  try {
    const parsed = new URL(String(url || '').trim());
    if (parsed.protocol === 'https:') src = parsed.href;
  } catch {}
  if (!src) return '';
  if (type === 'video') return `<video controls playsinline preload="metadata" src="${esc(src)}"></video>`;
  if (type === 'audio') return `<audio controls preload="metadata" src="${esc(src)}"></audio>`;
  return `<a class="media-link" href="${esc(src)}" target="_blank" rel="noopener noreferrer"><img src="${esc(cdn(src, 'w_900,c_limit,q_auto,f_auto'))}" alt="Shared photo" loading="lazy"></a>`;
}

/* ---------- profiles ---------- */
function nameOf(uid, fallback = 'Friend') {
  if (uid && uid === ME()) return state?.name || 'You';
  const p = profiles.get(uid);
  return (p && p.name) || fallback;
}
function photoOf(uid) {
  if (uid && uid === ME()) return state?.photoURL || '';
  return profiles.get(uid)?.photoURL || '';
}
async function loadProfiles(uids) {
  if (!db) return;
  const need = [...new Set(uids)].filter(uid => uid && uid !== ME() && !profiles.has(uid));
  if (!need.length) return;
  need.forEach(uid => profiles.set(uid, { id: uid }));
  await Promise.all(need.map(async uid => {
    try {
      const snap = await db.collection('users').doc(uid).get();
      profiles.set(uid, { id: uid, ...(snap.data() || {}) });
      if (!snap.exists && !snap.metadata?.fromCache) window.Safety?.markGone(uid);
    } catch {
      profiles.set(uid, { id: uid });
    }
  }));
  redrawAll();
}
function redrawAll() {
  if (!state) return;
  window.Safety?.refilter();
  drawChats();
  if (selectedId) drawMessages(false);
  if (typeof socialRedraw === 'function') socialRedraw();
  if (window.Capsules) window.Capsules.render();
}

/* ---------- persistence ---------- */
function save() {
  if (!state || !currentUser) return;
  try {
    const copy = { ...state, conversations: state.conversations.map(({ messages, unsent, ...rest }) => rest) };
    localStorage.setItem(`chatterx-state-${currentUser.uid}`, JSON.stringify(copy));
  } catch (error) {
    console.warn('Could not save app data:', error);
  }
}
function stopSubscriptions() {
  subscriptions.forEach(stop => { try { stop(); } catch {} });
  subscriptions = [];
  chatStop?.(); chatStop = null;
  presenceStop?.(); presenceStop = null;
  clearInterval(presenceTimer);
  if (typeof socialStop === 'function') socialStop();
  window.Capsules?.stop();
  window.ChatterCalls?.stop();
}

function restoreState(user) {
  stopSubscriptions();
  currentUser = user;
  try { localStorage.setItem('chatterx-last-uid', user.uid); } catch {}
  $('#offlineScreen')?.classList.add('hidden');
  profiles.clear();
  selectedId = null;
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(`chatterx-state-${user.uid}`) || 'null'); } catch {}
  state = { ...JSON.parse(JSON.stringify(seed)), ...(saved || {}) };
  ['conversations', 'people', 'pinned', 'saved', 'packs'].forEach(key => { if (!Array.isArray(state[key])) state[key] = []; });
  if (!state.lastRead || typeof state.lastRead !== 'object') state.lastRead = {};
  if (!state.orbit || typeof state.orbit !== 'object') state.orbit = {};
  state.name = user.displayName || state.name || user.email?.split('@')[0] || 'You';
  state.email = user.email || '';
  $('#appShell').classList.remove('hidden');
  $('#authScreen').classList.add('hidden');
  applyTheme(state.theme);
  applySkin(state.skin);
  $('#muteCallsToggle').checked = !!state.muteCalls;
  try { history.replaceState({ chatterxApp: true, view: 'chats', chatId: null }, ''); } catch {}
  switchView('chats', false);
  drawProfile();
  drawChats();
  loadPlan();
  confirmShopReturn();
  loadOwnedPacks();
  window.Safety?.start();
  setupProfile().catch(error => {
    console.warn('Profile setup:', error);
    toast('Your profile could not sync right now.');
  });
  listenChats();
  listenFriends();
  listenFriendRequests();
  startPresence();
  if (typeof socialStart === 'function') socialStart();
  window.Capsules?.start();
  window.ChatterCalls?.init({
    database: db,
    getUser: () => currentUser,
    getChat,
    notify: toast,
    isCallMuted: () => !!state?.muteCalls,
    notifyIncomingCall: data => incomingCallNotice(data),
    getName: uid => nameOf(uid),
    getPhoto: uid => photoOf(uid),
    getGroupName: chatId => { const chat = getChat(chatId); return chat?.group ? chat.groupName : ''; },
    logCall: logMissedCall,
    isHidden: uid => !!window.Safety?.hidden(uid)
  });
}
// Set only when someone taps a theme, so the old dark default does not hide the new light look.
function chosenTheme() { try { return localStorage.getItem('chatterx-theme-choice'); } catch { return null; } }
function applyTheme(theme) {
  state.theme = (chosenTheme() || 'light') === 'dark' ? 'dark' : 'light';
  document.documentElement.dataset.theme = state.theme;
  $$('.theme-option').forEach(button => button.classList.toggle('selected', button.dataset.theme === state.theme));
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', state.theme === 'light' ? '#f6f8fd' : '#0a1128');
}
/* ChatterX Plus colour themes sit on top of the light or dark theme. */
function applySkin(skin) {
  if (!state) return;
  state.skin = ALL_SKINS.includes(skin) ? skin : '';
  if (state.skin) document.documentElement.dataset.skin = state.skin;
  else delete document.documentElement.dataset.skin;
  try { localStorage.setItem('chatterx-skin', state.skin); } catch {}
  $$('.skin-option').forEach(button => button.classList.toggle('selected', (button.dataset.id || '') === state.skin));
}

/* ---------- chat model ---------- */
function getChat(id = selectedId) {
  return state?.conversations.find(chat => chat.id === id || chat.firestoreId === id) || null;
}
function chatName(chat) {
  if (chat.group) return chat.groupName || 'Group';
  return nameOf(chat.otherId, chat.memberNames?.[chat.otherId] || 'Friend');
}
function chatAvatar(chat, cls = '') {
  if (chat.group) return `<span class="avatar group ${cls}">${icon('users')}</span>`;
  return avatar(chatName(chat), photoOf(chat.otherId), cls);
}
function isUnread(chat) {
  return !!chat.lastSenderId && chat.lastSenderId !== ME() && chat.id !== selectedId && (chat.updatedAt || 0) > (state.lastRead[chat.id] || 0);
}
function markRead(chat) {
  if (!chat) return;
  state.lastRead[chat.id] = Math.max(Date.now(), chat.updatedAt || 0);
  save();
  updateBadges();
}
function updateBadges() {
  const unread = state.conversations.filter(isUnread).length;
  const sidebar = $('#sidebarUnread');
  sidebar.textContent = unread; sidebar.classList.toggle('hidden', !unread);
  $('#bnChatDot').classList.toggle('hidden', !unread);
  const requests = (state.requests || []).length;
  const badge = $('#requestBadge');
  badge.textContent = requests; badge.classList.toggle('hidden', !requests);
  $('#bnDiscoverDot').classList.toggle('hidden', !requests);
  document.title = unread ? `(${unread}) ChatterX` : 'ChatterX — Free chat app with voice and video calls';
  try {
    if (unread && navigator.setAppBadge) navigator.setAppBadge(unread).catch(() => {});
    else if (!unread && navigator.clearAppBadge) navigator.clearAppBadge().catch(() => {});
  } catch {}
}

function listenChats() {
  if (!db) return;
  let first = true;
  const stop = db.collection('chats').where('participants', 'array-contains', ME()).onSnapshot(snapshot => {
    const byId = new Map(state.conversations.map(chat => [chat.firestoreId, chat]));
    const alerts = [];
    const next = snapshot.docs.map(doc => {
      const data = doc.data() || {};
      const chat = byId.get(doc.id) || { id: doc.id, firestoreId: doc.id, messages: [] };
      const prevUpdated = chat.updatedAt || 0;
      const group = data.type === 'group' || data.group === true;
      const updatedAt = tsMs(data.updatedAt) || prevUpdated || 0;
      Object.assign(chat, {
        cloud: true, group,
        otherId: group ? null : (data.participants || []).find(uid => uid !== ME()) || null,
        members: data.participants || [], admins: data.admins || [],
        memberNames: data.memberNames || {}, groupName: data.name || '',
        lastMessage: data.lastMessage || '', lastSenderId: data.lastSenderId || '', updatedAt
      });
      if (!first && byId.has(doc.id) && updatedAt > prevUpdated && chat.lastSenderId && chat.lastSenderId !== ME() && chat.id !== selectedId && !window.Safety?.hidden(chat.lastSenderId)) alerts.push(chat);
      return chat;
    });
    first = false;
    // keep a just-created chat that the server has not echoed yet
    const pendingChat = state.conversations.filter(chat => chat.cloud && !next.some(item => item.firestoreId === chat.firestoreId) && Date.now() - (chat.updatedAt || 0) < 15000);
    const all = next.concat(pendingChat);
    state.conversations = window.Safety ? window.Safety.keep('conversations', all) : all;
    loadProfiles(next.flatMap(chat => chat.group ? chat.members : [chat.otherId]));
    alerts.forEach(notifyMessage);
    drawChats();
    updateBadges();
    if (typeof socialRedraw === 'function') socialRedraw();
  }, error => {
    console.error('Could not load chats:', error);
    toast('Could not load chats. Check your connection and Firestore rules.');
  });
  subscriptions.push(stop);
}

let audioCtx = null;
function chime() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const t = audioCtx.currentTime;
    [660, 880].forEach((freq, i) => {
      const osc = audioCtx.createOscillator(), gain = audioCtx.createGain();
      osc.type = 'sine'; osc.frequency.value = freq;
      gain.gain.setValueAtTime(0, t + i * .12);
      gain.gain.linearRampToValueAtTime(.07, t + i * .12 + .02);
      gain.gain.exponentialRampToValueAtTime(.0001, t + i * .12 + .3);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(t + i * .12); osc.stop(t + i * .12 + .32);
    });
  } catch {}
}
function notifyMessage(chat) {
  const title = chatName(chat), body = chat.lastMessage || 'New message';
  chime();
  if ('Notification' in window && Notification.permission === 'granted' && document.hidden) {
    try {
      const n = new Notification(title, { body, icon: 'icon.svg', tag: chat.id });
      n.onclick = () => { window.focus(); switchView('chats'); openChat(chat.id); n.close(); };
      return;
    } catch {}
  }
  toast(`${title}: ${body}`);
}

function drawChats() {
  if (!state) return;
  const list = $('#conversationList');
  if (!list) return;
  const query = ($('#chatSearch')?.value || '').trim().toLowerCase();
  const chats = state.conversations.filter(chat => {
    const matchesSearch = !query || `${chatName(chat)} ${chat.lastMessage || ''}`.toLowerCase().includes(query);
    const matchesFilter = filter === 'all' || (filter === 'unread' ? isUnread(chat) : chat.group);
    return matchesSearch && matchesFilter;
  }).sort((a, b) => (state.pinned.includes(b.id) - state.pinned.includes(a.id)) || (b.updatedAt || 0) - (a.updatedAt || 0));
  $('#allCount').textContent = state.conversations.length;
  list.innerHTML = chats.map(chat => {
    const unread = isUnread(chat);
    const preview = chat.lastMessage && !window.Safety?.hidden(chat.lastSenderId) ? `${chat.lastSenderId === ME() ? 'You: ' : ''}${chat.lastMessage}` : 'Say hello 👋';
    return `<button class="conversation-item ${chat.id === selectedId ? 'active' : ''} ${unread ? 'unread' : ''}" data-chat-id="${esc(chat.id)}">${chatAvatar(chat)}<span class="conversation-copy"><span class="conversation-top"><strong>${esc(chatName(chat))}</strong>${window.ChatterExtras?.badge(chat.id) || ''}<time>${chat.updatedAt ? esc(shortTime(chat.updatedAt)) : ''}</time></span><span class="conversation-bottom"><small>${esc(preview)}</small>${state.pinned.includes(chat.id) ? `<span class="pin-mark">${icon('pin')}</span>` : ''}${unread ? '<span class="conversation-unread"></span>' : ''}</span></span></button>`;
  }).join('') || `<div class="conversation-empty"><strong>${query ? 'No conversations found' : 'No conversations yet'}</strong><p>${query ? 'Try another search.' : 'Start chatting with one of your friends.'}</p>${!query ? '<button class="button-primary" data-action="new-chat">Start a conversation</button>' : ''}</div>`;
  if (selectedId && !getChat()) { selectedId = null; hideChat(); }
}

/* ---------- messages ---------- */
function messageMarkup(message, { mine, grouped, chat, prevName }) {
  const kind = message.messageKind;
  let body;
  if (kind === 'mystery') {
    const opened = mine || message.openedBy?.includes(ME());
    body = opened ? esc(message.text || 'A little surprise') : `<button type="button" class="mystery-open" data-action="open-mystery" data-id="${esc(message.id)}">${icon('gift')} Tap to open</button>`;
  } else if (kind === 'sticker') body = stickerMarkup(message.sticker);
  else if (kind === 'poll' && typeof pollMarkup === 'function') body = pollMarkup(message);
  else if (kind === 'todo' && typeof todoMarkup === 'function') body = todoMarkup(message);
  else body = esc(message.text || '').replace(/\n/g, '<br>');
  const media = renderMedia(message.mediaUrl || message.image, message.mediaType || (message.image ? 'image' : ''));
  const time = message.createdAt ? safeDate(message.createdAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
  const showName = chat.group && !mine && !grouped;
  const pulse = kind === 'pulse' ? `<button type="button" class="pulse-pattern" data-action="play-pulse" data-pattern="${esc((message.pulsePattern || []).join(','))}" aria-label="Play pulse">${(message.pulsePattern || []).map(n => `<i style="height:${Math.max(6, Number(n) * 4)}px"></i>`).join('')}</button>` : '';
  const hasText = kind === 'pulse' ? false : !!body;
  const avatarCell = chat.group && !mine ? `<span class="msg-avatar">${grouped ? '' : avatar(nameOf(message.senderId, message.senderName || 'Member'), photoOf(message.senderId), 'xs')}</span>` : '';
  return `<div class="message-row ${mine ? 'mine' : 'theirs'} ${grouped ? 'grouped' : ''}" data-message-id="${esc(message.id)}">${avatarCell}<div class="message-col">${showName ? `<small class="sender-name">${esc(nameOf(message.senderId, message.senderName || 'Member'))}</small>` : ''}<div class="message-bubble ${(media && !hasText) || kind === 'sticker' ? 'media-only sticker-only' : ''}">${message.reply ? `<span class="message-reply">${icon('reply')}${esc(message.reply)}</span>` : ''}${hasText ? `<span class="message-text">${body}</span>` : ''}${media}${pulse}<span class="message-meta">${esc(time)}${message.editedAt ? ' · edited' : ''}${mine && typeof tickMarkup === 'function' ? tickMarkup(message, chat) : ''}</span></div>${typeof reactionsMarkup === 'function' ? reactionsMarkup(message) : ''}<div class="message-actions"><button type="button" data-action="react-pick" data-id="${esc(message.id)}" title="React">${icon('smile')}</button><button type="button" data-action="reply-message" data-id="${esc(message.id)}" title="Reply">${icon('reply')}</button><button type="button" data-action="copy-message" data-id="${esc(message.id)}" title="Copy">${icon('copy')}</button><button type="button" data-action="save-message" data-id="${esc(message.id)}" title="Save">${icon('star')}</button>${mine && !media && kind !== 'poll' && kind !== 'todo' && kind !== 'sticker' ? `<button type="button" data-action="edit-message" data-id="${esc(message.id)}" title="Edit">${icon('edit')}</button>` : ''}${window.ChatterExtras?.canDelete(message, chat) ? `<button type="button" data-action="delete-message" data-id="${esc(message.id)}" title="Delete" aria-label="Delete message">${icon('trash')}</button>` : ''}</div></div></div>`;
}

function drawChatHeader(chat) {
  $('#chatTitle').textContent = chatName(chat);
  $('#chatAvatar').innerHTML = chatAvatar(chat);
  let subtitle = '';
  if (chat.group) subtitle = `${(chat.members || []).filter(uid => !window.Safety?.isGone(uid)).length} members`;
  else if (chat.online) subtitle = 'Online';
  else if (chat.lastSeen) subtitle = `Last seen ${timeAgo(chat.lastSeen)}`;
  else subtitle = 'Direct message';
  if (chat.typingText) subtitle = chat.typingText;
  const node = $('#chatSubtitle');
  node.textContent = subtitle;
  node.classList.toggle('is-online', (!!chat.online && !chat.group) || !!chat.typingText);
}

function drawMessages(stick = true) {
  const chat = getChat();
  if (!chat) return;
  drawChatHeader(chat);
  if (typeof applyChatLook === 'function') applyChatLook(chat);
  const restoreInput = typeof keepTodoInput === 'function' ? keepTodoInput() : null;
  const area = $('#messagesArea');
  const nearBottom = area.scrollHeight - area.scrollTop - area.clientHeight < 160;
  let html = '', lastDay = '', prev = null;
  (chat.messages || []).filter(message => !window.Safety?.hidden(message.senderId)).forEach(message => {
    const when = message.createdAt ? safeDate(message.createdAt) : new Date();
    const day = when.toDateString();
    if (day !== lastDay) { html += `<div class="day-divider"><span>${esc(dayLabel(when))}</span></div>`; lastDay = day; prev = null; }
    const mine = message.senderId === ME();
    const grouped = !!prev && prev.senderId === message.senderId && (when - safeDate(prev.createdAt)) < 5 * 60000;
    html += messageMarkup(message, { mine, grouped, chat });
    prev = message;
  });
  if (html && typeof typingMarkup === 'function') html += typingMarkup(chat);
  (chat.unsent || []).forEach(item => {
    const text = item.text ? `<span class="message-text">${esc(item.text).replace(/\n/g, '<br>')}</span>` : (item.sticker ? stickerMarkup(item.sticker) : '');
    const media = renderMedia(item.media?.url || '', item.media?.type || '');
    const pulse = item.kind === 'pulse' ? '<span class="message-text">Pulse</span>' : '';
    const stateText = item._sending ? 'Sending…' : 'Not sent';
    html += `<div class="message-row mine failed" data-unsent-id="${esc(item.localId)}"><div class="message-col"><div class="message-bubble">${text}${media}${pulse}<span class="message-meta">${stateText}</span></div><button type="button" class="retry-send" data-action="retry-message" data-id="${esc(item.localId)}"${item._sending ? ' disabled' : ''}>${icon('refresh')} ${item._sending ? 'Sending…' : 'Try again'}</button></div></div>`;
  });
  const olderButton = chat.cloud && chat.messages?.length && !chat.atStart
    ? '<button type="button" class="load-older" data-action="load-older">Load older messages</button>' : '';
  $('#messageStream').innerHTML = olderButton + (html || '<div class="message-empty"><span>👋</span><p>This is the beginning of something good.<br>Say hello!</p></div>');
  window.ChatterExtras?.afterDraw(chat);
  if ((stick || nearBottom) && !area.querySelector('.searching')) area.scrollTop = area.scrollHeight;
  restoreInput?.();
}

function showChat(id) {
  const chat = getChat(id);
  if (!chat) return;
  if (selectedId !== chat.id) {
    window.ChatterExtras?.closeSearch();
    // Older pages belong to the chat that loaded them. Start fresh on a new chat.
    chat.olderMessages = [];
    chat.atStart = false;
  }
  selectedId = chat.id;
  markRead(chat);
  $('#activeChat').classList.remove('hidden');
  $('#chatEmpty').classList.add('hidden');
  $('#conversationPanel').classList.add('chat-open');
  $('#appShell').classList.add('chat-active');
  drawMessages();
  drawChats();
  chatStop?.(); chatStop = null;
  presenceStop?.(); presenceStop = null;
  if (chat.cloud && chat.firestoreId && db) {
    listenToMessages(chat);
    if (!chat.group && chat.otherId) watchPresence(chat);
  }
  if (typeof chatTimeStart === 'function') chatTimeStart(chat);
  if (typeof metaStart === 'function') metaStart(chat);
  if (window.matchMedia('(pointer:fine)').matches) $('#messageInput').focus();
}
function hideChat() {
  chatStop?.(); chatStop = null;
  presenceStop?.(); presenceStop = null;
  if (typeof chatTimeStop === 'function') chatTimeStop();
  if (typeof metaStop === 'function') metaStop();
  selectedId = null;
  window.ChatterExtras?.closeSearch();
  $('#conversationPanel').classList.remove('chat-open');
  $('#appShell').classList.remove('chat-active');
  $('#activeChat').classList.add('hidden');
  $('#chatEmpty').classList.remove('hidden');
  $('#composerMenu').classList.add('hidden');
  $('#emojiPanel').classList.add('hidden');
}
function openChat(id) {
  const chat = getChat(id);
  if (!chat) return;
  if (selectedId !== chat.id) {
    try { history.pushState({ chatterxApp: true, view: 'chats', chatId: chat.id }, ''); } catch {}
  }
  showChat(chat.id);
}
function closeChat() {
  if (history.state?.chatId) history.back();
  else { hideChat(); drawChats(); }
}

const HISTORY_PAGE = 50; // how many older messages one tap loads
function listenToMessages(chat) {
  const id = chat.id;
  let initial = true; // the first snapshot of each listener is history, not news
  chatStop = db.collection('chats').doc(chat.firestoreId).collection('messages').orderBy('createdAt').limitToLast(200).onSnapshot(snapshot => {
    const target = getChat(id);
    if (!target) return;
    const before = (target.messages || []).length;
    const fresh = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    const older = target.olderMessages || [];
    if (older.length) {
      const seen = new Set(fresh.map(message => message.id));
      target.messages = [...older.filter(message => !seen.has(message.id)), ...fresh];
    } else {
      target.messages = fresh;
    }
    if (snapshot.size < 200) target.atStart = true;
    if (selectedId === id) {
      const last = target.messages[target.messages.length - 1];
      if (last && last.senderId !== ME() && !window.Safety?.hidden(last.senderId) && !snapshot.metadata.fromCache && document.hidden === false && snapshot.docChanges().some(c => c.type === 'added' && c.doc.id === last.id) && target._loaded) chime();
      const firstLoad = !target._loaded;
      if (!initial && last && snapshot.docChanges().some(c => c.type === 'added' && c.doc.id === last.id)) window.ChatterExtras?.celebrate(last);
      initial = false;
      target._loaded = true;
      markRead(target);
      if (last && last.senderId !== ME() && typeof metaMarkRead === 'function') metaMarkRead();
      drawMessages(firstLoad || target.messages.length > before);
    }
    drawChats();
  }, error => {
    console.error('Could not load messages:', error);
    toast('Messages could not load. Check Firestore rules.');
  });
}

// Loads the page of messages before the oldest one on screen.
async function loadOlderMessages() {
  const chat = getChat();
  if (!chat || !chat.cloud || !db || chat._loadingOlder) return;
  const oldest = (chat.messages || []).find(message => message.createdAt);
  if (!oldest) return;
  const area = $('#messagesArea');
  const button = area.querySelector('[data-action="load-older"]');
  if (button) { button.disabled = true; button.textContent = 'Loading…'; }
  const previousHeight = area.scrollHeight;
  const previousTop = area.scrollTop;
  chat._loadingOlder = true;
  try {
    const snapshot = await db.collection('chats').doc(chat.firestoreId).collection('messages')
      .orderBy('createdAt').endBefore(oldest.createdAt).limitToLast(HISTORY_PAGE).get();
    const loaded = (chat.messages || []).map(message => message.id);
    const known = new Set(loaded);
    const rows = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })).filter(message => !known.has(message.id));
    chat.olderMessages = [...rows, ...(chat.olderMessages || [])];
    chat.messages = [...rows, ...(chat.messages || [])];
    if (snapshot.size < HISTORY_PAGE) chat.atStart = true;
    if (selectedId === chat.id) {
      drawMessages(false);
      // Keep the reader where they were after the new rows come in above.
      area.scrollTop = area.scrollHeight - previousHeight + previousTop;
    }
  } catch (error) {
    console.error('Could not load older messages:', error);
    toast('Older messages could not load.');
  } finally {
    chat._loadingOlder = false;
    const again = area.querySelector('[data-action="load-older"]');
    if (again) { again.disabled = false; again.textContent = 'Load older messages'; }
  }
}

function watchPresence(chat) {
  const id = chat.id;
  presenceStop = db.collection('presence').doc(chat.otherId).onSnapshot(snap => {
    const target = getChat(id);
    if (!target) return;
    const data = snap.data() || {};
    const last = tsMs(data.lastSeen);
    target.online = !!data.online && Date.now() - last < 150000;
    target.lastSeen = last || null;
    if (selectedId === id) drawChatHeader(target);
  }, () => {});
}
function startPresence() {
  if (!db || !currentUser) return;
  const ref = db.collection('presence').doc(ME());
  const update = online => ref.set({ online, lastSeen: firebase.firestore.FieldValue.serverTimestamp() }).catch(() => {});
  update(true);
  presenceTimer = setInterval(() => update(document.visibilityState === 'visible'), 45000);
  document.addEventListener('visibilitychange', () => update(document.visibilityState === 'visible'));
  window.addEventListener('pagehide', () => update(false));
}

function formatClock() {
  return new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}
async function deliverMessage(chat, item) {
  await db.collection('chats').doc(chat.firestoreId).collection('messages').add({
    text: item.text, from: 'me', senderId: ME(), senderName: state.name, time: item.time,
    mediaUrl: item.media?.url || '', mediaType: item.media?.type || '', reply: item.reply || '',
    messageKind: item.kind || '',
    ...(item.pulsePattern ? { pulsePattern: item.pulsePattern } : {}),
    ...(item.sticker ? { sticker: item.sticker } : {}),
    createdAt: firebase.firestore.FieldValue.serverTimestamp()
  });
  await db.collection('chats').doc(chat.firestoreId).update({
    lastMessage: item.text || (item.media ? (item.media.type === 'audio' ? '🎤 Voice message' : item.media.type === 'video' ? '🎬 Video' : '📷 Photo') : item.sticker ? `Sticker: ${stickerOf(item.sticker)?.sticker.text || 'Sticker'}` : '💓 Sent a pulse'),
    lastSenderId: ME(),
    updatedAt: firebase.firestore.FieldValue.serverTimestamp()
  });
}
function addUnsent(chat, item) {
  chat.unsent = [...(chat.unsent || []), item].slice(-10);
  if (selectedId === chat.id) drawMessages();
}
async function retryUnsent(chat, localId) {
  const item = (chat.unsent || []).find(entry => entry.localId === localId);
  if (!item || item._sending) return;
  item._sending = true;
  if (selectedId === chat.id) drawMessages(false);
  try {
    await deliverMessage(chat, item);
    chat.unsent = (chat.unsent || []).filter(entry => entry.localId !== localId);
    if (!item.kind || item.kind === 'text') updateMessageCount();
    if (typeof orbitRecordSent === 'function') orbitRecordSent(chat);
    if (selectedId === chat.id) drawMessages();
    toast('Message sent ✨');
  } catch (error) {
    console.error(error);
    item._sending = false;
    if (selectedId === chat.id) drawMessages(false);
    toast('Still not sent. Check your connection, then try again.');
  }
}
async function sendMessage({ text = '', media = null, kind = '', pulsePattern = null, sticker = '' } = {}) {
  const chat = getChat();
  if (!chat || !chat.cloud) return toast('Choose a conversation first.');
  text = text.trim();
  if (!text && !media && !sticker && kind !== 'pulse') return;
  const item = {
    localId: `u${Date.now()}${Math.random().toString(36).slice(2, 7)}`,
    text, media, kind, pulsePattern, sticker: sticker || undefined, reply: pendingReply, time: formatClock()
  };
  const previousReply = pendingReply;
  pendingReply = '';
  $('#replyPreview').classList.add('hidden');
  const input = $('#messageInput');
  const previousText = input.value;
  if (!media) { input.value = ''; autosize(); }
  try {
    await deliverMessage(chat, item);
    if (!kind || kind === 'text') updateMessageCount();
    if (typeof orbitRecordSent === 'function') orbitRecordSent(chat);
  } catch (error) {
    console.error(error);
    if (!media) input.value = previousText;
    pendingReply = previousReply;
    addUnsent(chat, item);
    toast('Message was not sent. Tap Try again.');
  }
}
// Leaves a "missed call" note in the chat when nobody answered.
async function logMissedCall(chatId, text) {
  if (!db || !currentUser) return;
  try {
    const stamp = firebase.firestore.FieldValue.serverTimestamp();
    await db.collection('chats').doc(chatId).collection('messages').add({
      text, from: 'me', senderId: ME(), senderName: state.name, time: formatClock(),
      mediaUrl: '', mediaType: '', reply: '', messageKind: '', createdAt: stamp
    });
    await db.collection('chats').doc(chatId).update({ lastMessage: text, lastSenderId: ME(), updatedAt: stamp });
  } catch (error) {
    console.warn('Could not save the missed call:', error);
  }
}
async function updateMessageCount() {
  state.messageCount = (state.messageCount || 0) + 1;
  save();
  $('#profileMessageCount').textContent = state.messageCount;
  try {
    await db.collection('users').doc(ME()).update({ messageCount: firebase.firestore.FieldValue.increment(1) });
  } catch (error) {
    console.warn('Could not sync message count:', error);
  }
}
function autosize() {
  const input = $('#messageInput');
  input.style.height = 'auto';
  input.style.height = Math.min(input.scrollHeight, 140) + 'px';
}

async function startDirectChat(uid) {
  if (!db || !uid) return;
  if (window.Safety?.hidden(uid)) return toast('You can’t chat with this person.');
  const members = [ME(), uid].sort();
  const id = `${members[0]}_${members[1]}`;
  closeDialog();
  switchView('chats');
  if (!getChat(id)) {
    try {
      const ref = db.collection('chats').doc(id);
      let exists = false;
      try { exists = (await ref.get()).exists; } catch {}
      if (!exists) await ref.set({
        type: 'direct', participants: members,
        memberNames: { [ME()]: state.name, [uid]: nameOf(uid, 'Friend') },
        createdBy: ME(), lastMessage: '', updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      });
    } catch (error) {
      console.error(error);
      return toast('Could not start a chat. You may need to be friends first.');
    }
    if (!getChat(id)) state.conversations.unshift({
      id, firestoreId: id, cloud: true, group: false, otherId: uid, members, memberNames: {},
      messages: [], lastMessage: '', lastSenderId: '', updatedAt: Date.now()
    });
    loadProfiles([uid]);
  }
  openChat(id);
}

/* ---------- friends ---------- */
function listenFriends() {
  if (!db) return;
  const stop = db.collection('users').doc(ME()).collection('friends').onSnapshot(async snapshot => {
    const ids = snapshot.docs.map(doc => doc.id);
    await loadProfiles(ids);
    const people = snapshot.docs.map(doc => ({
      id: doc.id, ...(profiles.get(doc.id) || {}), friendSince: tsMs(doc.data().createdAt), isFriend: true
    }));
    state.people = window.Safety ? window.Safety.keep('people', people) : people;
    save();
    $('#profileFriendCount').textContent = state.people.length;
    if (typeof socialRedraw === 'function') socialRedraw();
    if (typeof orbitAfterFriends === 'function') orbitAfterFriends();
    if (typeof momentsAfterFriends === 'function') momentsAfterFriends();
  }, error => console.warn('Could not load friends:', error));
  subscriptions.push(stop);
}
function listenFriendRequests() {
  if (!db) return;
  const incoming = db.collection('friendRequests').where('to', '==', ME()).where('status', '==', 'pending').onSnapshot(async snapshot => {
    const rows = snapshot.docs.map(doc => ({ id: doc.id, from: doc.data().from }));
    await loadProfiles(rows.map(row => row.from));
    const requests = rows.map(row => ({ ...row, name: nameOf(row.from, 'ChatterX member'), photoURL: photoOf(row.from) }));
    state.requests = window.Safety ? window.Safety.keep('requests', requests) : requests;
    if (typeof drawRequests === 'function') drawRequests();
    updateBadges();
  }, error => console.warn('Could not load friend requests:', error));
  const outgoing = db.collection('friendRequests').where('from', '==', ME()).where('status', '==', 'pending').onSnapshot(snapshot => {
    state.sent = snapshot.docs.map(doc => doc.data().to);
    if (typeof socialRedraw === 'function') socialRedraw();
  }, () => {});
  subscriptions.push(incoming, outgoing);
}
async function sendFriendRequest(uid) {
  if (!db || !uid || uid === ME()) return;
  try {
    const ref = db.collection('friendRequests').doc(`${ME()}_${uid}`);
    let existing = null;
    try { existing = await ref.get(); } catch {}
    if (existing?.exists && existing.data().status === 'pending') return toast('Friend request already sent.');
    await ref.set({ from: ME(), to: uid, status: 'pending', createdAt: firebase.firestore.FieldValue.serverTimestamp() });
    state.sent = [...(state.sent || []), uid];
    if (typeof socialRedraw === 'function') socialRedraw();
    toast('Friend request sent ✨');
  } catch (error) {
    console.error(error);
    toast('Could not send request. Check Firestore rules.');
  }
}
async function answerFriendRequest(id, accept) {
  try {
    await db.collection('friendRequests').doc(id).update({ status: accept ? 'accepted' : 'declined' });
    if (accept) {
      const from = id.slice(0, id.lastIndexOf('_'));
      const batch = db.batch();
      const stamp = firebase.firestore.FieldValue.serverTimestamp();
      batch.set(db.collection('users').doc(ME()).collection('friends').doc(from), { createdAt: stamp });
      batch.set(db.collection('users').doc(from).collection('friends').doc(ME()), { createdAt: stamp });
      await batch.commit();
      toast('You’re friends now! 🎉');
    } else toast('Request declined.');
  } catch (error) {
    console.error(error);
    toast('Could not update the friend request.');
  }
}

/* ---------- navigation ---------- */
function switchView(view, push = true) {
  const known = ['chats', 'moments', 'discover', 'capsules', 'orbit', 'profile'];
  if (!known.includes(view)) view = 'chats';
  $$('.view').forEach(section => {
    section.classList.toggle('active', section.id === `view-${view}`);
    section.classList.toggle('hidden', section.id !== `view-${view}`);
  });
  $$('[data-view]').forEach(button => button.classList.toggle('active', button.dataset.view === view));
  document.body.dataset.page = view;
  if (view !== 'chats' && selectedId) { hideChat(); drawChats(); }
  if (view === 'orbit' && typeof orbitEnter === 'function') orbitEnter(); else if (typeof orbitLeave === 'function') orbitLeave();
  if ((view === 'moments' || view === 'discover') && typeof momentsEnter === 'function') momentsEnter(view);
  if (view === 'capsules') window.Capsules?.start();
  if (push) { try { history.pushState({ chatterxApp: true, view, chatId: null }, ''); } catch {} }
  const section = $(`#view-${view}`);
  if (section && view !== 'chats') section.scrollTop = 0;
}

/* ---------- authentication ---------- */
function showAuthError(message) {
  const node = $('#authError');
  if (node) node.textContent = message || '';
}
function friendlyAuthError(error) {
  const messages = {
    'auth/email-already-in-use': 'That email already has an account. Try signing in.',
    'auth/invalid-email': 'Enter a valid email address.',
    'auth/weak-password': 'Choose a password with at least 8 characters, with a letter and a number.',
    'auth/user-not-found': 'Email or password is incorrect.',
    'auth/wrong-password': 'Email or password is incorrect.',
    'auth/invalid-credential': 'Email or password is incorrect.',
    'auth/missing-password': 'Enter your password.',
    'auth/missing-email': 'Enter your email address.',
    'auth/too-many-requests': 'Too many attempts. Wait a moment, then try again.',
    'auth/operation-not-allowed': 'Email/password sign-in is not enabled for this app.',
    'auth/unauthorized-domain': 'Sign-in is not allowed from this site. The app owner must add it in Firebase Authentication.',
    'auth/invalid-api-key': 'The sign-in service is misconfigured. Check the Firebase API key in the app settings.',
    'auth/app-not-authorized': 'This app is not authorized for sign-in. Check the Firebase project configuration.',
    'auth/user-disabled': 'This account has been disabled. Contact the app owner for help.',
    'auth/account-exists-with-different-credential': 'That email already has an account. Sign in with your email and password.',
    'auth/popup-closed-by-user': 'The Google window closed before sign-in finished.',
    'auth/popup-blocked': 'Your browser blocked the Google window. Allow pop-ups for this site and try again.',
    'auth/cancelled-popup-request': 'Another Google sign-in window is already open.',
    'auth/network-request-failed': 'Could not reach the sign-in service. Check your connection and try again.'
  };
  // Never show raw server errors: they can reveal which emails exist or how the backend is set up.
  return messages[error?.code] || 'Could not sign in. Please try again.';
}

function makeFriendId() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return 'CX-' + Array.from({
    length: 6
  }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join('');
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

async function setupProfile() {
  if (!db || !currentUser || currentUser.isPreview) return;
  const uid = currentUser.uid,
    ref = db.collection('users').doc(uid);
  let snap = await ref.get();
  if (!snap.exists) {
    if (await window.Safety?.wasRemoved(uid)) return window.Safety.kick();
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
    state.photoURL = profile.photoURL || state.photoURL || '';
    state.publicId = profile.isPublic !== false;
    state.messageCount = Math.max(state.messageCount || 0, profile.messageCount || 0);
    state.theme = profile.theme || state.theme;
    state.skin = ALL_SKINS.includes(profile.skin) ? profile.skin : (state.skin || '');
    if (!profile.friendId) await reserveFriendId(ref);
  }
  applySkin(state.skin);
  save();
  drawProfile();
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


function startAuthentication() {
  try {
    if (!window.firebase?.auth || !window.firebase?.firestore) throw new Error('The sign-in service did not load. Check your connection and refresh.');
    if (!firebase.apps.length) firebase.initializeApp(firebaseConfig);
    if (window.CHATTERX_APPCHECK_KEY && typeof firebase.appCheck === 'function') {
      try {
        const Enterprise = firebase.appCheck.ReCaptchaEnterpriseProvider;
        const provider = typeof Enterprise === 'function' ? new Enterprise(window.CHATTERX_APPCHECK_KEY) : window.CHATTERX_APPCHECK_KEY;
        firebase.appCheck().activate(provider, true);
      } catch (error) { console.warn('App Check:', error?.code || error); }
    }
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
    $('#authTitle').textContent = signup ? 'Create your account' : 'Welcome back';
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
    const emailInput = $('#authEmail'), email = emailInput.value.trim(), password = $('#authPassword').value;
    const signup = !$('#nameField').classList.contains('hidden');
    if (!email || !password) return showAuthError('Enter your email address and password.');
    if (!emailInput.validity.valid) return showAuthError('Enter a valid email address.');
    if (!auth) return showAuthError('The sign-in service is unavailable. Refresh the page.');
    if (signup && !$('#authName').value.trim()) return showAuthError('Enter your name to create an account.');
    if (signup) {
      const problem = passwordProblem(password);
      if (problem) return showAuthError(problem);
    }
    const button = $('#authSubmit'), originalText = signup ? 'Create account' : 'Sign in';
    button.disabled = true;
    button.textContent = signup ? 'Creating account…' : 'Signing in…';
    try {
      if (signup) {
        signingUp = true;
        const result = await auth.createUserWithEmailAndPassword(email, password);
        await result.user.updateProfile({ displayName: $('#authName').value.trim() });
        // New accounts must verify their email before the first profile is saved.
        await result.user.sendEmailVerification().catch(() => {});
        await auth.signOut().catch(() => {});
        showAuthError('Account created. Open the link in the email we sent, then sign in.');
      } else {
        await auth.signInWithEmailAndPassword(email, password);
      }
    } catch (error) {
      console.error('Authentication failed:', error?.code || error);
      showAuthError(friendlyAuthError(error));
    } finally {
      signingUp = false;
      button.disabled = false;
      button.textContent = originalText;
    }
  });
  $('#authGoogle')?.addEventListener('click', async () => {
    showAuthError('');
    if (!auth) return showAuthError('The sign-in service is unavailable. Refresh the page.');
    const button = $('#authGoogle');
    if (button.disabled) return;
    button.disabled = true;
    let provider;
    try {
      provider = new firebase.auth.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      await auth.signInWithPopup(provider);
    } catch (error) {
      const code = error?.code;
      if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
        // No pop-up window: send the whole page to Google instead.
        try { await auth.signInWithRedirect(provider); return; } catch (redirectError) { console.error('Google sign-in failed:', redirectError?.code || redirectError); }
      } else if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return;
      } else {
        console.error('Google sign-in failed:', code || error);
      }
      showAuthError(friendlyAuthError(error));
    } finally {
      button.disabled = false;
    }
  });
  $('#forgotPassword')?.addEventListener('click', async () => {
    const emailInput = $('#authEmail'), email = emailInput.value.trim();
    if (!email) return showAuthError('Enter your email address first.');
    if (!emailInput.validity.valid) return showAuthError('Enter a valid email address.');
    if (!auth) return showAuthError('The sign-in service is unavailable.');
    const button = $('#forgotPassword');
    button.disabled = true;
    try {
      await auth.sendPasswordResetEmail(email);
      showAuthError('Password reset email sent. Check your inbox.');
    } catch (error) {
      showAuthError(friendlyAuthError(error));
    } finally { button.disabled = false; }
  });
  if (auth) auth.onAuthStateChanged(async user => {
    if (user) {
      if (signingUp) return; // the sign-up code finishes the flow itself
      if (!user.emailVerified) {
        let hasProfile = false;
        try { hasProfile = (await db.collection('users').doc(user.uid).get()).exists; } catch { hasProfile = true; }
        if (!hasProfile) {
          // A new account that has not verified yet. Old accounts keep working.
          try { await user.sendEmailVerification(); } catch {}
          try { await auth.signOut(); } catch {}
          showAuthError('Verify your email first. Open the link we sent, then sign in.');
          return;
        }
      }
      if (currentUser?.uid !== user.uid) { window.ChatterBot?.reset(); restoreState(user); }
    } else {
      if (signingUp) return;
      window.ChatterBot?.reset();
      stopSubscriptions();
      clearDeviceData(currentUser?.uid);
      currentUser = null; state = null;
      $('#appShell').classList.add('hidden');
      $('#authScreen').classList.remove('hidden');
    }
  }, error => {
    console.error('Auth check:', error?.code || error);
    showAuthError('Could not check your sign-in. Refresh and try again.');
  });
}

/* ---------- profile ---------- */
function drawProfile() {
  if (!state) return;
  const plus = !!state.plus;
  $('#sidebarName').innerHTML = esc(state.name) + (plus ? ' ' + plusMark() : '');
  $('#profileName').textContent = state.name;
  $('#plusBadge')?.classList.toggle('hidden', !plus);
  $('#plusCardBadge')?.classList.toggle('hidden', !plus);
  if ($('#plusCardText')) $('#plusCardText').textContent = plus ? 'Your Plus plan is active.' : `₹${PLUS_PRICE} a month. More AI, bigger uploads and themes.`;
  if ($('#plusCardButton')) $('#plusCardButton').textContent = plus ? 'View' : 'Get Plus';
  $$('.skin-option').forEach(button => {
    const id = button.dataset.id || '';
    button.classList.toggle('selected', (state.skin || '') === id);
    button.classList.toggle('locked', !!id && !skinAllowed(id));
  });
  $('#profileBio').textContent = state.bio || '';
  $('#profileMessageCount').textContent = state.messageCount || 0;
  $('#profileFriendCount').textContent = state.people.length;
  $('#friendId').textContent = state.friendId || 'Setting up…';
  $('#publicToggle').checked = state.publicId !== false;
  $('#sidebarAvatar').innerHTML = avatar(state.name, state.photoURL, 'sm');
  $('#mobileAvatar').innerHTML = avatar(state.name, state.photoURL, 'sm');
  $('#profileAvatar').innerHTML = avatar(state.name, state.photoURL, 'xl');
  $('.profile-handle').textContent = `@${(state.name || 'friend').toLowerCase().trim().replace(/[^a-z0-9]+/g, '.')}`;
  if (typeof socialRedraw === 'function') socialRedraw();
}
function plusMark() {
  return '<span class="plus-badge" title="ChatterX Plus">Plus</span>';
}
async function loadPlan() {
  if (!db || !currentUser) return;
  let active = false, until = 0;
  try {
    const snap = await db.collection('billing').doc(currentUser.uid).get();
    const data = snap.data() || {};
    const date = data.until?.toDate ? data.until.toDate() : (data.until ? new Date(data.until) : null);
    active = data.plan === 'plus' && (!date || date.getTime() > Date.now());
    until = active && date ? date.getTime() : 0;
  } catch (error) {
    console.warn('Could not read the Plus plan:', error);
  }
  if (!state || !currentUser) return;
  state.plus = active;
  state.plusUntil = until;
  if (!active && PLUS_SKINS.includes(state.skin)) {
    applySkin('');
    db.collection('users').doc(ME()).update({ skin: '' }).catch(() => {});
  }
  save();
  drawProfile();
  if (active) loadCloudPins();
}
async function loadCloudPins() {
  try {
    const snap = await db.collection('users').doc(ME()).collection('private').doc('pinned').get();
    const ids = snap.data()?.ids;
    if (Array.isArray(ids)) {
      state.pinned = ids.filter(id => typeof id === 'string');
      save(); drawChats();
    } else saveCloudPins(); // first Plus sign-in: keep the pins from this device
  } catch (error) { console.warn('Could not load pinned chats:', error); }
}
function saveCloudPins() {
  if (!state?.plus || !db || !currentUser) return;
  db.collection('users').doc(ME()).collection('private').doc('pinned').set({ ids: state.pinned })
    .catch(error => console.warn('Could not save pinned chats:', error));
}
/* ---------- shop packs (stickers and themes) ---------- */
function ownsPack(id) {
  return id === 'basics' || !!(state?.packs || []).includes(id);
}
function skinAllowed(skin) {
  if (!skin) return true;
  if (PLUS_SKINS.includes(skin)) return !!(state && state.plus);
  return SHOP_SKINS.includes(skin) && !!SKIN_PACK[skin] && ownsPack(SKIN_PACK[skin]);
}
function shopPack(id) {
  return SHOP_PACKS.find(pack => pack.id === id) || null;
}
function loadOwnedPacks() {
  if (!db || !currentUser) return Promise.resolve();
  return db.collection('purchases').doc(currentUser.uid).collection('items').get()
    .then(snap => {
      if (!state || !currentUser) return;
      state.packs = snap.docs.map(doc => doc.id).filter(id => SHOP_PACKS.some(pack => pack.id === id));
      if (SHOP_SKINS.includes(state.skin) && !skinAllowed(state.skin)) {
        applySkin('');
        db.collection('users').doc(ME()).update({ skin: '' }).catch(() => {});
      }
      save();
      drawProfile();
      if (!$('#stickerPanel')?.classList.contains('hidden')) drawStickerPanel();
    })
    .catch(error => console.warn('Could not load your packs:', error));
}
async function confirmShopReturn() {
  const params = new URLSearchParams(location.search);
  const link = params.get('razorpay_payment_link_id') || '';
  if (!/^plink_[A-Za-z0-9]{6,40}$/.test(link)) return;
  const status = params.get('razorpay_payment_link_status') || '';
  try { history.replaceState({ chatterxApp: true, view: 'chats', chatId: null }, '', location.pathname); } catch {}
  if (status && status !== 'paid') return toast('Payment was not completed.');
  try {
    const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + await currentUser.getIdToken() };
    const check = window.chatterxAppCheckToken ? await window.chatterxAppCheckToken() : '';
    if (check) headers['X-Firebase-AppCheck'] = check;
    const reply = await fetch('/api/shop', { method: 'POST', headers, body: JSON.stringify({ action: 'confirm', link }) });
    const data = await reply.json().catch(() => ({}));
    if (!reply.ok) return toast(data.error || 'Could not check the payment yet.');
    await loadOwnedPacks();
    toast('Payment done. Your pack is unlocked 🎉');
  } catch {
    toast('Could not check the payment yet.');
  }
}
function shopRow(pack) {
  const owned = ownsPack(pack.id), isThemes = !!pack.skins;
  const preview = isThemes
    ? `<span class="shop-swatches">${pack.skins.map(skin => `<i class="shop-swatch" data-id="${esc(skin)}"></i>`).join('')}</span>`
    : `<span class="shop-emojis">${pack.stickers.slice(0, 3).map(sticker => sticker.emoji).join(' ')}</span>`;
  const action = owned
    ? '<span class="shop-owned">Owned</span>'
    : `<button type="button" class="button-primary" data-action="shop-buy" data-id="${esc(pack.id)}">₹${pack.price}</button>`;
  return `<div class="shop-row"><span class="shop-copy"><strong>${esc(pack.name)}</strong><small>${isThemes ? `${pack.skins.length} themes` : `${pack.stickers.length} stickers`}${pack.price ? ' · one-time' : ' · free'}</small></span>${preview}${action}</div>`;
}
function openShopDialog() {
  showDialog(`<h2 class="dialog-title">Sticker and theme shop</h2><p class="dialog-copy">One-time packs. Pay with UPI, card or net banking on Razorpay. Your packs stay yours.</p>
    <h3 class="shop-head">Sticker packs</h3>${STICKER_PACKS.map(shopRow).join('')}
    <h3 class="shop-head">Theme packs</h3>${THEME_PACKS.map(shopRow).join('')}
    <p class="small-muted">Plus themes (Ocean, Sunset, Forest, Rose) are part of ChatterX Plus.</p>`);
}
async function buyPack(id, button) {
  const pack = shopPack(id);
  if (!pack) return;
  if (ownsPack(pack.id)) { closeDialog(); return toast('You already own this pack.'); }
  const label = `₹${pack.price}`;
  if (button && button.tagName === 'BUTTON') { button.disabled = true; button.textContent = 'Opening…'; }
  try {
    const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + await currentUser.getIdToken() };
    const check = window.chatterxAppCheckToken ? await window.chatterxAppCheckToken() : '';
    if (check) headers['X-Firebase-AppCheck'] = check;
    const reply = await fetch('/api/shop', { method: 'POST', headers, body: JSON.stringify({ action: 'buy', product: pack.id }) });
    const data = await reply.json().catch(() => ({}));
    if (reply.ok && data.owned) { closeDialog(); await loadOwnedPacks(); return toast('You already own this pack.'); }
    if (!reply.ok || !/^https:\/\//.test(data.url || '')) throw new Error(data.error || 'Could not start the payment. Try again.');
    window.location.href = data.url;
  } catch (error) {
    if (button && button.tagName === 'BUTTON') { button.disabled = false; button.textContent = label; }
    toast(error instanceof TypeError ? 'Could not reach the payment service.' : error.message);
  }
}
function stickerOf(value) {
  const key = String(value || ''), at = key.indexOf(':');
  const pack = at > 0 ? STICKER_PACKS.find(item => item.id === key.slice(0, at)) : null;
  const sticker = pack?.stickers.find(item => item.id === key.slice(at + 1));
  return sticker ? { pack, sticker } : null;
}
function stickerMarkup(value) {
  const found = stickerOf(value);
  if (!found) return '';
  const { sticker } = found;
  return `<span class="sticker" role="img" aria-label="${esc(sticker.text)}"><span class="sticker-emoji">${sticker.emoji}</span><span class="sticker-text">${esc(sticker.text)}</span></span>`;
}
function drawStickerPanel() {
  const panel = $('#stickerPanel');
  if (!panel || !state) return;
  const pack = STICKER_PACKS.find(item => item.id === state.stickerPack) || STICKER_PACKS[0];
  state.stickerPack = pack.id;
  const tabs = STICKER_PACKS.map(item => `<button type="button" class="sticker-tab ${item.id === pack.id ? 'selected' : ''}" data-action="sticker-pack" data-id="${esc(item.id)}">${esc(item.name)}${ownsPack(item.id) ? '' : ` · ₹${item.price}`}</button>`).join('');
  const body = ownsPack(pack.id)
    ? `<div class="sticker-grid">${pack.stickers.map(sticker => `<button type="button" class="sticker-item" data-action="sticker-send" data-id="${esc(pack.id + ':' + sticker.id)}" aria-label="${esc(sticker.text)}"><span class="sticker-emoji">${sticker.emoji}</span><span class="sticker-text">${esc(sticker.text)}</span></button>`).join('')}</div>`
    : `<div class="sticker-locked"><strong>${esc(pack.name)} pack</strong><p>${pack.stickers.length} stickers. One-time payment of ₹${pack.price}. Yours forever.</p><button type="button" class="button-primary" data-action="shop-buy" data-id="${esc(pack.id)}">Unlock for ₹${pack.price}</button></div>`;
  panel.innerHTML = `<div class="sticker-tabs">${tabs}</div>${body}`;
}
function toggleStickerPanel() {
  const panel = $('#stickerPanel');
  if (!panel || !state) return;
  const open = panel.classList.contains('hidden');
  $('#composerMenu').classList.add('hidden');
  $('#emojiPanel').classList.add('hidden');
  panel.classList.toggle('hidden', !open);
  if (open) drawStickerPanel();
}
function openPlusDialog() {
  const active = !!state.plus;
  const until = state.plusUntil ? new Date(state.plusUntil).toLocaleDateString([], { dateStyle: 'medium' }) : '';
  const price = `₹${PLUS_PRICE}`;
  showDialog(`<div class="plus-head"><span class="plus-badge">Plus</span><h2 class="dialog-title">ChatterX Plus</h2><p class="dialog-copy">${active ? `Your Plus plan is active${until ? ` until ${esc(until)}` : ''}.` : `${price} per month. More AI and a Plus badge on your profile.`}</p></div>
    <ul class="plus-list">
      <li><strong>More AI</strong><span>Chatterbot: 200 questions in 10 minutes instead of 40. Reply suggestions: 100 instead of 20.</span></li>
      <li><strong>Plus badge</strong><span>Show the Plus badge next to your name.</span></li>
      <li><strong>Bigger uploads</strong><span>Photos and voice notes up to 20 MB, and videos up to 50 MB.</span></li>
      <li><strong>Longer Moments</strong><span>Write up to 1,000 characters instead of 500.</span></li>
      <li><strong>Hidden Moments</strong><span>Share a Moment as “Someone” without your name.</span></li>
      <li><strong>Unlimited Capsules</strong><span>Free accounts can keep 5 sealed capsules. Plus has no limit.</span></li>
      <li><strong>Plus themes</strong><span>Ocean, Sunset, Forest and Rose color themes.</span></li>
      <li><strong>Bigger groups</strong><span>Up to 250 people in a group instead of 100.</span></li>
      <li><strong>Pins everywhere</strong><span>Your pinned chats follow you to every device.</span></li>
    </ul>
    ${active ? '' : `<div class="dialog-actions"><button class="button-primary" type="button" id="plusBuy" data-action="plus-buy">Get Plus · ${price}/month</button></div><p class="small-muted">Pay with UPI, card or net banking on Razorpay. The plan renews each month and you can stop it any time.</p>`}`);
}
async function buyPlus() {
  const button = $('#plusBuy'), label = `Get Plus · ₹${PLUS_PRICE}/month`;
  if (button) { button.disabled = true; button.textContent = 'Opening…'; }
  try {
    const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + await currentUser.getIdToken() };
    const check = window.chatterxAppCheckToken ? await window.chatterxAppCheckToken() : '';
    if (check) headers['X-Firebase-AppCheck'] = check;
    const reply = await fetch('/api/billing', { method: 'POST', headers, body: JSON.stringify({ action: 'subscribe' }) });
    const data = await reply.json().catch(() => ({}));
    if (reply.ok && data.alreadyPlus) { closeDialog(); await loadPlan(); return toast('Your Plus plan is already active.'); }
    if (!reply.ok || !/^https:\/\//.test(data.url || '')) throw new Error(data.error || 'Could not start the payment. Try again.');
    window.location.href = data.url;
  } catch (error) {
    if (button) { button.disabled = false; button.textContent = label; }
    toast(error instanceof TypeError ? 'Could not reach the payment service.' : error.message);
  }
}
function editProfileDialog() {
  showDialog(`<h2 class="dialog-title">Edit profile</h2><label class="field-label">Name<input class="dialog-input" id="editName" maxlength="40" value="${esc(state.name)}"></label><label class="field-label">About you<textarea class="dialog-input" id="editBio" maxlength="160" rows="3">${esc(state.bio || '')}</textarea></label><div class="dialog-actions"><button class="button-primary" data-action="save-profile">Save changes</button></div>`);
}
async function saveProfile() {
  const name = $('#editName').value.trim(), bio = $('#editBio').value.trim();
  if (!name) return toast('Your name can’t be empty.');
  state.name = name; state.bio = bio;
  save(); drawProfile(); closeDialog();
  try {
    await auth.currentUser.updateProfile({ displayName: name });
    await db.collection('users').doc(ME()).update({ name, bio });
  } catch (error) {
    console.error(error);
    toast('Saved here, but could not sync your profile yet.');
  }
}
async function changePhoto(file) {
  if (!file) return;
  try {
    const media = await uploadWithToast(file, 'Uploading photo');
    state.photoURL = media.url;
    save(); drawProfile(); redrawAll();
    await db.collection('users').doc(ME()).update({ photoURL: media.url });
    toast('Profile photo updated ✨');
  } catch (error) {
    console.error(error);
    toast(error.message || 'Could not update your photo.');
  }
}
function incomingCallNotice(data) {
  if ('Notification' in window && Notification.permission === 'granted') {
    try { new Notification(data.title, { body: data.type === 'video' ? 'Incoming video call' : 'Incoming voice call', icon: 'icon.svg' }); return; } catch {}
  }
  toast(data.title);
}
async function toggleNotifications() {
  if (!('Notification' in window)) return toast('Notifications are not supported in this browser.');
  const permission = await Notification.requestPermission();
  $('#notificationStatus').textContent = permission === 'granted' ? 'Notifications are on for this device.' : 'Notifications are off in your browser settings.';
  toast(permission === 'granted' ? 'Notifications enabled.' : 'Notification permission was not granted.');
}
function renderSaved() {
  const items = state.saved || [];
  showDialog(`<h2 class="dialog-title">Saved messages</h2><div class="saved-message-list">${items.map((item, index) => `<article><p>${esc(item.text)}</p><small>${esc(item.chatName || 'Conversation')} · ${esc(item.time || '')}</small><button class="text-button danger" data-action="remove-saved" data-index="${index}">Remove</button></article>`).join('') || '<p class="dialog-copy">Nothing saved yet. Tap a message, then the star, to keep it here.</p>'}</div>`);
}

/* ---------- new chat, groups, details ---------- */
function personRow(person, action = 'start-chat') {
  return `<button type="button" class="person-row" data-action="${action}" data-uid="${esc(person.id)}">${avatar(person.name, person.photoURL)}<span><strong>${esc(person.name || 'Friend')}</strong><small>${esc(person.bio || 'On ChatterX')}</small></span>${icon('send')}</button>`;
}
function newChatDialog() {
  showDialog(`<h2 class="dialog-title">New message</h2><button type="button" class="person-row accent" data-action="new-group">${`<span class="avatar group">${icon('users')}</span>`}<span><strong>New group</strong><small>Chat with several friends</small></span>${icon('plus')}</button><div class="dialog-list">${state.people.map(person => personRow(person)).join('') || '<div class="empty-note"><p>You have no friends yet.</p><button class="button-primary" data-action="go-discover">Find people</button></div>'}</div>`);
}
function groupDialog() {
  showDialog(`<h2 class="dialog-title">New group</h2><label class="field-label">Group name<input class="dialog-input" id="groupName" maxlength="50" placeholder="The good ones"></label><div class="field-label">Add friends</div><p class="dialog-copy">${state.plus ? 'Plus groups can hold up to 250 people.' : 'Groups can hold up to 100 people. ChatterX Plus raises this to 250.'}</p><div class="dialog-list" id="groupFriends">${state.people.map(person => `<label class="person-row check"><input type="checkbox" value="${esc(person.id)}">${avatar(person.name, person.photoURL)}<span><strong>${esc(person.name || 'Friend')}</strong></span></label>`).join('') || '<p class="dialog-copy">Add friends first to make a group.</p>'}</div><div class="dialog-actions"><button type="button" class="button-primary" data-action="create-group">Create group</button></div>`);
}
async function createGroup() {
  const name = $('#groupName')?.value.trim(), ids = $$('#groupFriends input:checked').map(input => input.value);
  if (!name) return toast('Give your group a name.');
  if (!ids.length) return toast('Choose at least one friend.');
  const limit = state.plus ? GROUP_PLUS_LIMIT : GROUP_FREE_LIMIT;
  if (ids.length + 1 > limit) return toast(`Groups can hold up to ${limit} people. Choose fewer friends.`);
  try {
    const ref = await db.collection('chats').add({
      type: 'group', group: true, name: name.slice(0, 50),
      participants: [ME(), ids[0]], admins: [ME()], createdBy: ME(),
      memberNames: { [ME()]: state.name }, lastMessage: '', updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    });
    closeDialog();
    await window.Safety.addMembers(ref.id, ids.slice(1));
    toast('Group created!');
    const wait = setInterval(() => { if (getChat(ref.id)) { clearInterval(wait); openChat(ref.id); } }, 250);
    setTimeout(() => clearInterval(wait), 5000);
  } catch (error) {
    console.error(error);
    toast('Could not create the group.');
  }
}
function detailsDialog() {
  const chat = getChat();
  if (!chat) return;
  const pinned = state.pinned.includes(chat.id);
  if (chat.group) {
    const list = (chat.members || []).filter(uid => !window.Safety?.isGone(uid));
    const members = list.map(uid => {
      const mine = uid === ME(), name = nameOf(uid, chat.memberNames?.[uid] || 'Member');
      const tag = mine ? 'div' : 'button';
      return `<${tag} class="person-row ${mine ? 'static' : ''}" ${mine ? '' : `type="button" data-safety="person" data-uid="${esc(uid)}"`}>${avatar(name, photoOf(uid))}<span><strong>${esc(name)}${mine ? ' (you)' : ''}${mine ? (state.plus ? plusMark() : '') : (profiles.get(uid)?.plus ? plusMark() : '')}</strong>${window.Safety?.isBlocked(uid) ? '<small>Blocked</small>' : ''}</span></${tag}>`;
    }).join('');
    const add = (chat.admins || []).includes(ME()) ? `<button type="button" class="button-primary" data-safety="add-dialog">${icon('user-plus')} Add friends</button>` : '';
    showDialog(`<div class="details-head">${chatAvatar(chat, 'xl')}<h2 class="dialog-title">${esc(chatName(chat))}</h2><p class="dialog-copy">${list.length} members</p></div><div class="dialog-list">${members}</div><div class="dialog-actions">${add}<button class="button-secondary" data-action="toggle-pin" data-id="${esc(chat.id)}">${pinned ? 'Unpin' : 'Pin'} conversation</button><button class="button-secondary" data-action="chat-look">${icon('sparkles')} Chat theme</button><button class="button-secondary danger" data-action="leave-group">Leave group</button></div>`);
    return;
  }
  const person = { ...(profiles.get(chat.otherId) || {}), ...(state.people.find(p => p.id === chat.otherId) || {}) };
  const stats = state.orbit[chat.otherId] || {};
  const since = person.friendSince ? new Date(person.friendSince).toLocaleDateString([], { dateStyle: 'medium' }) : '';
  showDialog(`<div class="details-head">${chatAvatar(chat, 'xl')}<h2 class="dialog-title">${esc(chatName(chat))}${profiles.get(chat.otherId)?.plus ? plusMark() : ''}</h2>${person.bio ? `<p class="dialog-copy">${esc(person.bio)}</p>` : ''}</div><div class="detail-stats"><div><small>Friends since</small><strong>${esc(since || '—')}</strong></div><div><small>Time chatting</small><strong>${esc(fmtDuration(stats.seconds || 0))}</strong></div><div><small>Messages you sent</small><strong>${(stats.sent || 0).toLocaleString()}</strong></div></div><div class="dialog-actions"><button class="button-secondary" data-action="toggle-pin" data-id="${esc(chat.id)}">${pinned ? 'Unpin' : 'Pin'} conversation</button><button class="button-secondary" data-action="chat-look">${icon('sparkles')} Chat theme</button><button class="button-secondary" data-action="see-orbit" data-uid="${esc(chat.otherId)}">${icon('planet', 'ic-planet')} See in Orbit</button>${window.Safety?.actionsFor(chat.otherId) || ''}</div>`);
}

async function sendCloudSpecial(chat, text, kind) {
  try {
    await db.collection('chats').doc(chat.firestoreId).collection('messages').add({
      text, senderId: ME(), senderName: state.name, messageKind: kind, openedBy: [],
      createdAt: firebase.firestore.FieldValue.serverTimestamp()
    });
    await db.collection('chats').doc(chat.firestoreId).update({
      lastMessage: kind === 'mystery' ? '🎁 Mystery drop' : text, lastSenderId: ME(),
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    });
    if (typeof orbitRecordSent === 'function') orbitRecordSent(chat);
  } catch (error) {
    console.error(error);
    toast('Could not send that message.');
  }
}
async function openMystery(id) {
  const chat = getChat();
  if (!chat?.cloud) return;
  try {
    await db.collection('chats').doc(chat.firestoreId).collection('messages').doc(id).update({
      openedBy: firebase.firestore.FieldValue.arrayUnion(ME())
    });
  } catch (error) {
    console.error(error);
    toast('Could not open this surprise.');
  }
}

const EMOJIS = '😀 😂 🥹 😍 😘 😎 🤔 😅 😭 🥳 😴 🤗 👍 👏 🙏 💪 🔥 ✨ 💜 ❤️ 💙 🎉 🎶 🌙 ☕ 🍕 🌈 🚀 👀 😮‍💨 🤝 🙌'.split(' ');
function toggleEmojiPanel() {
  const panel = $('#emojiPanel');
  if (!panel.dataset.ready) {
    panel.innerHTML = EMOJIS.map(e => `<button type="button" data-action="emoji-insert" data-emoji="${e}">${e}</button>`).join('');
    panel.dataset.ready = '1';
  }
  $('#composerMenu').classList.add('hidden');
  $('#stickerPanel')?.classList.add('hidden');
  panel.classList.toggle('hidden');
}

/* ---------- actions ---------- */
async function handleAction(action, button) {
  const id = button.dataset.id;
  const menu = $('#composerMenu');
  switch (action) {
    case 'new-chat': return newChatDialog();
    case 'new-group': return groupDialog();
    case 'create-group': return createGroup();
    case 'start-chat': return startDirectChat(button.dataset.uid);
    case 'go-discover': closeDialog(); return switchView('discover');
    case 'close-chat': return closeChat();
    case 'edit-profile': return editProfileDialog();
    case 'save-profile': return saveProfile();
    case 'change-photo': return $('#photoInput').click();
    case 'signout': {
      const uid = ME();
      stopSubscriptions();
      clearDeviceData(uid);
      currentUser = null; state = null;
      return void auth?.signOut();
    }
    case 'reset':
      if (confirm('Clear cached app data on this device?')) {
        localStorage.removeItem(`chatterx-state-${ME()}`);
        location.reload();
      }
      return;
    case 'copy-id':
      try { await navigator.clipboard.writeText($('#friendId').textContent); toast('Friend ID copied.'); }
      catch { toast('Could not copy your Friend ID.'); }
      return;
    case 'call': case 'video-call':
      return window.ChatterCalls?.start(action === 'video-call' ? 'video' : 'audio');
    case 'details': case 'chat-profile': return detailsDialog();
    case 'toggle-pin':
      state.pinned = state.pinned.includes(id) ? state.pinned.filter(item => item !== id) : [...state.pinned, id];
      save(); saveCloudPins(); drawChats(); closeDialog();
      return toast(state.pinned.includes(id) ? 'Conversation pinned.' : 'Conversation unpinned.');
    case 'leave-group': {
      const chat = getChat();
      if (!chat?.cloud || !confirm('Leave this group?')) return;
      try {
        // The rules need at least one admin to remain, so hand over admin first if you are the only one.
        const others = (chat.members || []).filter(uid => uid !== ME());
        const soleAdmin = (chat.admins || []).length === 1 && chat.admins[0] === ME();
        if (soleAdmin && others.length) await db.collection('chats').doc(chat.firestoreId).update({
          admins: [others[0]], updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        });
        await db.collection('chats').doc(chat.firestoreId).update({
          participants: firebase.firestore.FieldValue.arrayRemove(ME()),
          admins: firebase.firestore.FieldValue.arrayRemove(ME()),
          updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        });
        closeDialog(); closeChat(); toast('You left the group.');
      } catch { toast('Could not leave the group.'); }
      return;
    }
    case 'plus-open': return openPlusDialog();
    case 'plus-buy': return buyPlus();
    case 'shop-open': return openShopDialog();
    case 'shop-buy': return buyPack(id, button);
    case 'sticker-panel': return toggleStickerPanel();
    case 'sticker-pack': state.stickerPack = id || ''; save(); drawStickerPanel(); return;
    case 'sticker-send': $('#stickerPanel')?.classList.add('hidden'); return sendMessage({ kind: 'sticker', sticker: id });
    case 'skin-pick': {
      const skin = button.dataset.id || '';
      if (skin && !skinAllowed(skin)) {
        if (PLUS_SKINS.includes(skin)) { openPlusDialog(); return toast('Plus themes are part of ChatterX Plus.'); }
        openShopDialog();
        return toast('This theme is in a shop pack.');
      }
      applySkin(skin);
      save();
      db?.collection('users').doc(ME()).update({ skin: state.skin }).catch(() => {});
      drawProfile();
      return toast(state.skin ? 'Theme applied.' : 'Default theme applied.');
    }
    case 'enable-notifications': return toggleNotifications();
    case 'view-saved-messages': return renderSaved();
    case 'remove-saved': state.saved.splice(Number(button.dataset.index), 1); save(); return renderSaved();
    case 'reply-message': {
      const chat = getChat(), msg = chat?.messages.find(item => item.id === id);
      pendingReply = (msg?.text || (msg?.messageKind === 'sticker' ? 'Sticker' : 'Shared media')).slice(0, 120);
      $('#replyToName').textContent = msg?.senderId === ME() ? 'yourself' : nameOf(msg?.senderId, msg?.senderName || chatName(chat));
      $('#replyPreview').classList.remove('hidden');
      $('#messageInput').focus();
      return;
    }
    case 'cancel-reply': pendingReply = ''; return $('#replyPreview').classList.add('hidden');
    case 'copy-message': {
      const msg = getChat()?.messages.find(item => item.id === id);
      try { await navigator.clipboard.writeText(msg?.text || ''); toast('Copied.'); } catch { toast('Could not copy.'); }
      return;
    }
    case 'save-message': {
      const msg = getChat()?.messages.find(item => item.id === id);
      if (msg) {
        state.saved.unshift({ text: msg.text || (msg.messageKind === 'sticker' ? 'Sticker' : 'Shared media'), chatName: chatName(getChat()), time: msg.time || formatClock(), id });
        save(); toast('Message saved ⭐');
      }
      return;
    }
    case 'edit-message': {
      const msg = getChat()?.messages.find(item => item.id === id);
      if (!msg) return;
      editingMessageId = id;
      showDialog(`<h2 class="dialog-title">Edit message</h2><textarea class="dialog-input" id="editMessageText" rows="4" maxlength="2000">${esc(msg.text || '')}</textarea><div class="dialog-actions"><button class="button-primary" data-action="save-edit">Save</button></div>`);
      return;
    }
    case 'save-edit': {
      const text = $('#editMessageText').value.trim(), chat = getChat();
      if (!text || !chat) return;
      try {
        await db.collection('chats').doc(chat.firestoreId).collection('messages').doc(editingMessageId).update({
          text, editedAt: firebase.firestore.FieldValue.serverTimestamp()
        });
        closeDialog();
      } catch { toast('Could not edit the message.'); }
      return;
    }
    case 'open-mystery': return openMystery(id);
    case 'retry-message': {
      const chat = getChat();
      if (chat) retryUnsent(chat, id);
      return;
    }
    case 'load-older': return loadOlderMessages();
    case 'play-pulse': {
      const pattern = (button.dataset.pattern || '').split(',').map(Number).filter(Boolean);
      button.classList.add('playing');
      setTimeout(() => button.classList.remove('playing'), 900);
      try { navigator.vibrate?.(pattern.flatMap(n => [50, n * 35])); } catch {}
      return;
    }
    case 'composer-menu':
      $('#emojiPanel').classList.add('hidden');
      $('#stickerPanel')?.classList.add('hidden');
      menu.classList.toggle('hidden');
      button.setAttribute('aria-expanded', String(!menu.classList.contains('hidden')));
      return;
    case 'attachment': menu.classList.add('hidden'); return $('#attachmentInput').click();
    case 'emoji-panel': return toggleEmojiPanel();
    case 'emoji-insert': {
      const input = $('#messageInput'), start = input.selectionStart ?? input.value.length;
      input.value = input.value.slice(0, start) + button.dataset.emoji + input.value.slice(input.selectionEnd ?? start);
      input.focus(); input.selectionStart = input.selectionEnd = start + button.dataset.emoji.length;
      return;
    }
    case 'pulse-message':
      menu.classList.add('hidden');
      return sendMessage({ text: '', kind: 'pulse', pulsePattern: [2, 4, 3, 6, 2, 5, 3] });
    case 'mystery-compose':
      menu.classList.add('hidden');
      showDialog(`<h2 class="dialog-title">Mystery drop</h2><p class="dialog-copy">Write a surprise. Your friend taps to reveal it.</p><textarea class="dialog-input" id="mysteryText" rows="3" maxlength="500" placeholder="Something nice…"></textarea><div class="dialog-actions"><button class="button-primary" data-action="send-mystery">Send surprise</button></div>`);
      return;
    case 'send-mystery': {
      const text = $('#mysteryText').value.trim(), chat = getChat();
      if (!text || !chat) return;
      closeDialog();
      return sendCloudSpecial(chat, text, 'mystery');
    }
    case 'voice-postcard': menu.classList.add('hidden'); return recordVoiceMessage();
    case 'stop-voice': {
      const recorder = window.activeVoiceRecorder;
      if (recorder?.state === 'recording') recorder.stop();
      window.activeVoiceRecorder = null;
      return;
    }
    case 'cancel-voice': {
      window.voiceRecorderCancelled = true;
      const recorder = window.activeVoiceRecorder;
      if (recorder?.state === 'recording') recorder.stop();
      window.activeVoiceRecorder = null;
      return closeDialog();
    }
    case 'dialog-back': return closeDialog();
  }
}

function initEvents() {
  $('#dialogForm')?.addEventListener('submit', event => event.preventDefault());
  document.addEventListener('error', event => { if (event.target?.tagName === 'IMG') event.target.remove(); }, true);
  document.addEventListener('click', event => {
    const chatButton = event.target.closest('[data-chat-id]');
    if (chatButton) return void openChat(chatButton.dataset.chatId);
    const viewButton = event.target.closest('[data-view]');
    if (viewButton) return void switchView(viewButton.dataset.view);
    const button = event.target.closest('[data-action]');
    if (button) return void handleAction(button.dataset.action, button);
    const bubble = event.target.closest('.message-bubble');
    if (bubble && !event.target.closest('a,button,video,audio')) {
      const row = bubble.closest('.message-row');
      $$('.message-row.show-actions').forEach(item => item !== row && item.classList.remove('show-actions'));
      row.classList.toggle('show-actions');
      return;
    }
    if (!event.target.closest('.composer-wrap')) {
      $('#composerMenu')?.classList.add('hidden');
      $('#emojiPanel')?.classList.add('hidden');
      $('#stickerPanel')?.classList.add('hidden');
    }
  });
  $('#messageForm')?.addEventListener('submit', event => {
    event.preventDefault();
    const text = $('#messageInput').value.trim();
    if (text) sendMessage({ text });
  });
  $$('.send-button, .composer-tool').forEach(node => node.addEventListener('pointerdown', event => event.preventDefault()));
  $('#messageInput')?.addEventListener('input', autosize);
  $('#messageInput')?.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.shiftKey && window.matchMedia('(pointer:fine)').matches) {
      event.preventDefault();
      $('#messageForm').requestSubmit();
    }
  });
  $('#chatSearch')?.addEventListener('input', drawChats);
  $$('[data-filter]').forEach(button => button.addEventListener('click', () => {
    filter = button.dataset.filter;
    $$('[data-filter]').forEach(item => item.classList.toggle('selected', item === button));
    drawChats();
  }));
  $$('.theme-option').forEach(button => button.addEventListener('click', () => {
    try { localStorage.setItem('chatterx-theme-choice', button.dataset.theme); } catch {}
    applyTheme(button.dataset.theme);
    save();
    db?.collection('users').doc(ME()).update({ theme: state.theme }).catch(() => {});
  }));
  $('#publicToggle')?.addEventListener('change', event => {
    state.publicId = event.target.checked;
    save();
    db?.collection('users').doc(ME()).update({ isPublic: state.publicId }).catch(() => toast('Could not sync the privacy setting.'));
    if (typeof syncMomentPrivacy === 'function') syncMomentPrivacy(state.publicId);
  });
  $('#muteCallsToggle')?.addEventListener('change', event => { state.muteCalls = event.target.checked; save(); });
  $('#attachmentInput')?.addEventListener('change', async event => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const media = await uploadWithToast(file);
      toast('Sent ✨');
      await sendMessage({ text: '', media });
    } catch (error) { toast(error.message); }
  });
  $('#photoInput')?.addEventListener('change', event => {
    const file = event.target.files?.[0];
    event.target.value = '';
    changePhoto(file);
  });
  $('#appDialog')?.addEventListener('click', event => { if (event.target === event.currentTarget) closeDialog(); });
  window.addEventListener('popstate', event => {
    if (!currentUser) return;
    const route = event.state?.chatterxApp ? event.state : { view: 'chats', chatId: null };
    switchView(route.view || 'chats', false);
    if ((route.view || 'chats') === 'chats') {
      if (route.chatId) showChat(route.chatId);
      else { hideChat(); drawChats(); }
    }
  });
  $('#offlineRetry')?.addEventListener('click', () => location.reload());
  document.addEventListener('keydown', event => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      switchView('chats');
      $('#chatSearch')?.focus();
    }
    if (event.key === 'Escape' && !document.querySelector('dialog[open]') && selectedId) closeChat();
  });
}

/* ---------- offline banner and page ---------- */
function updateOfflineBanner() {
  const banner = $('#offlineBanner');
  if (!banner) return;
  const offlinePage = !$('#offlineScreen')?.classList.contains('hidden');
  banner.hidden = navigator.onLine !== false || offlinePage;
}
function cachedChats() {
  try {
    const uid = localStorage.getItem('chatterx-last-uid');
    if (!uid) return null;
    const saved = JSON.parse(localStorage.getItem(`chatterx-state-${uid}`) || 'null');
    return { uid, chats: Array.isArray(saved?.conversations) ? saved.conversations : [] };
  } catch { return null; }
}
function drawOfflinePage() {
  const screen = $('#offlineScreen'), list = $('#offlineChats');
  if (!screen || !list || navigator.onLine !== false) return;
  const cached = cachedChats();
  if (!cached) return;
  const rows = cached.chats.slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, 30).map(chat => {
    const title = chat.group ? (chat.groupName || 'Group') : (chat.memberNames?.[chat.otherId] || 'Chat');
    const preview = chat.lastMessage ? `${chat.lastSenderId === cached.uid ? 'You: ' : ''}${chat.lastMessage}` : 'No messages yet';
    const face = chat.group ? `<span class="avatar group">${icon('users')}</span>` : avatar(title, '');
    return `<div class="offline-chat">${face}<span class="offline-chat-copy"><strong>${esc(title)}</strong><small>${esc(preview)}</small></span>${chat.updatedAt ? `<time>${esc(shortTime(chat.updatedAt))}</time>` : ''}</div>`;
  }).join('');
  list.innerHTML = rows || '<p class="offline-empty">No chats are saved on this device yet.</p>';
  screen.classList.remove('hidden');
  updateOfflineBanner();
}

document.addEventListener('DOMContentLoaded', () => {
  try {
    initEvents();
    updateOfflineBanner();
    drawOfflinePage();
    window.addEventListener('online', () => {
      updateOfflineBanner();
      if (!$('#offlineScreen')?.classList.contains('hidden')) location.reload();
    });
    window.addEventListener('offline', updateOfflineBanner);
    startAuthentication();
    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
  } catch (error) {
    console.error('App failed to start:', error);
    const authError = $('#authError');
    if (authError) authError.textContent = 'The app could not start. Please refresh the page.';
  }
});
