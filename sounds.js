/* ChatterX sounds: every button has its own soft chime, all from one scale so they never clash. */
(function () {
  // C major pentatonic over three octaves.
  const SCALE = [261.63, 293.66, 329.63, 392, 440, 523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51, 1567.98, 1760];
  const note = (index, at = 0, length = .14, gain = .05, wave = 'sine') => ({ freq: SCALE[index], at, length, gain, wave });
  const arpeggio = (indexes, step, length, wave) => indexes.map((n, i) => note(n, i * step, length, .05, wave));

  // Hand-made sounds for the moments that matter.
  const SPECIAL = {
    send: arpeggio([5, 9, 12], .05, .16, 'sine'),
    call: arpeggio([5, 7, 10], .09, .2, 'sine'),
    'video-call': arpeggio([7, 10, 12], .09, .2, 'sine'),
    'call-accept': arpeggio([8, 10, 13], .07, .2, 'sine'),
    'call-hangup': arpeggio([9, 6, 3], .09, .2, 'triangle'),
    'moment-like': arpeggio([9, 12, 14], .06, .2, 'sine'),
    react: arpeggio([10, 12, 14], .045, .12, 'sine'),
    'close-chat': arpeggio([7, 5, 2], .05, .12, 'sine'),
    'delete-message': arpeggio([4, 2, 0], .07, .16, 'triangle'),
    signout: arpeggio([10, 8, 5], .12, .24, 'sine')
  };
  const ORDINARY = [
    'view-chats', 'view-moments', 'view-discover', 'view-capsules', 'view-orbit', 'view-profile',
    'new-chat', 'new-group', 'create-group', 'start-chat', 'details', 'chat-profile', 'search-chat', 'composer-menu',
    'emoji-panel', 'attachment', 'voice-postcard', 'pulse-message', 'poll-compose', 'todo-compose', 'mystery-compose',
    'suggest-replies', 'reply-message', 'cancel-reply', 'copy-message', 'save-message', 'edit-message', 'react-pick',
    'edit-profile', 'save-profile', 'change-photo', 'dialog-back', 'new-moment', 'moment-publish', 'moment-comment',
    'add-friend', 'accept-friend', 'decline-friend', 'poll-vote', 'todo-toggle', 'orbit-chat', 'orbit-close',
    'call-mute', 'call-speaker', 'call-camera', 'call-flip', 'call-share', 'call-mini', 'toggle-pin', 'chat-look',
    'filter-all', 'filter-unread', 'filter-groups', 'theme-dark', 'theme-light', 'enable-notifications', 'install-app',
    'copy-id', 'open-chat', 'chatbot-menu', 'bot-open', 'bot-mic', 'bot-close', 'bot-translate', 'bot-improve', 'bot-summarize', 'bot-use'
  ];
  const KNOWN = [...Object.keys(SPECIAL), ...ORDINARY];

  function hash(text) {
    let h = 2166136261;
    for (const c of String(text)) h = Math.imul(h ^ c.codePointAt(0), 16777619) >>> 0;
    return h;
  }
  function recipeFor(key) {
    if (Object.prototype.hasOwnProperty.call(SPECIAL, key)) return SPECIAL[key];
    let index = ORDINARY.indexOf(key);
    if (index < 0) index = hash(key) % 140;
    // (first note, jump) is different for every index, so no two known buttons match.
    const first = index % 10, jump = 1 + Math.floor(index / 10);
    return [note((first + 3) % SCALE.length, 0, .1, .04), note((first + jump + 3) % SCALE.length, .055, .15, .045)];
  }
  function keyFor(el) {
    const data = el.dataset || {};
    if (data.view) return 'view-' + data.view;
    if (data.callAction) return 'call-' + data.callAction;
    if (data.action === 'emoji-insert') return 'emoji-' + data.emoji;
    if (data.action) return data.action;
    if (data.filter) return 'filter-' + data.filter;
    if (data.theme) return 'theme-' + data.theme;
    if (data.chatId) return 'open-chat';
    if (data.capsule) return 'capsule-' + data.capsule;
    if ([...(el.classList || [])].includes('send-button')) return 'send';
    return el.id || el.getAttribute?.('aria-label') || String(el.textContent || '').trim().slice(0, 30) || 'button';
  }

  let context = null;
  const enabled = () => { try { return localStorage.getItem('chatterx-sounds') !== 'off'; } catch { return true; } };
  const busy = () => !!document.querySelector('#callOverlay:not(.hidden)') || window.activeVoiceRecorder?.state === 'recording';
  function play(key) {
    if (!enabled() || busy()) return;
    try {
      context = context || new (window.AudioContext || window.webkitAudioContext)();
      if (context.state === 'suspended') context.resume();
      const now = context.currentTime;
      for (const { freq, at, length, gain, wave } of recipeFor(key)) {
        const osc = context.createOscillator(), volume = context.createGain();
        osc.type = wave; osc.frequency.value = freq;
        volume.gain.setValueAtTime(.0001, now + at);
        volume.gain.linearRampToValueAtTime(gain, now + at + .012);
        volume.gain.exponentialRampToValueAtTime(.0001, now + at + length);
        osc.connect(volume).connect(context.destination);
        osc.start(now + at); osc.stop(now + at + length + .02);
      }
    } catch {}
  }

  const api = { SCALE, KNOWN, recipeFor, keyFor, play };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof document === 'undefined') return;
  window.ChatterSounds = api;
  // Capture phase: hear the press before the app redraws or hides the button.
  document.addEventListener('click', event => {
    const el = event.target.closest?.('button, [role="button"], input[type="checkbox"]');
    if (el && !el.disabled) play(keyFor(el));
  }, true);
  const wire = () => {
    const toggle = document.querySelector('#soundToggle');
    if (!toggle) return;
    toggle.checked = enabled();
    toggle.addEventListener('change', () => {
      try { localStorage.setItem('chatterx-sounds', toggle.checked ? 'on' : 'off'); } catch {}
      if (toggle.checked) play('install-app');
    });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire); else wire();
})();
