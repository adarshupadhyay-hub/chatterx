/* Chatterbot: the assistant button, its side menu, the ask-anything window and the wake words. */
(function () {
  // Returns what was said after the wake word, or null when the wake word is not there.
  const DEFAULT_WAKE = 'Hey chatbot';
  const wakeWords = phrase => String(phrase || '').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) || [];
  function wakeProblem(phrase) {
    const joined = wakeWords(phrase).join(' ');
    if (joined.length < 3) return 'Use at least 3 letters.';
    return joined.length > 30 ? 'Keep it under 30 letters.' : '';
  }
  function afterWake(heard, phrase = DEFAULT_WAKE) {
    const words = wakeWords(phrase);
    if (!words.length) return null;
    // the built-in word is often heard as "chat bot" or "chatter bot"
    const source = words.join(' ') === 'hey chatbot' ? 'hey[\\s,]*(?:chat|chatter)[\\s-]*bot' : words.join('[\\s,.-]*');
    const match = String(heard || '').match(new RegExp(`(?<![\\p{L}\\p{N}])${source}(?![\\p{L}\\p{M}\\p{N}])[\\s,.!?]*(.*)$`, 'iu'));
    return match ? match[1].trim() : null;
  }
  // Ways of speaking. Some phone voices ignore pitch, so Deep also looks for a man's voice.
  const STYLES = { natural: { pitch: 1, rate: 1 }, deep: { pitch: .55, rate: .92 }, calm: { pitch: .9, rate: .8 }, bright: { pitch: 1.3, rate: 1.08 } };
  const DEFAULTS = { wakeWord: DEFAULT_WAKE, style: 'natural', voice: '', speed: 1, read: 'voice', listen: 'en-IN' };
  function pickVoice(voices, prefs) {
    const chosen = voices.find(voice => voice.name === prefs.voice);
    if (chosen || prefs.style !== 'deep') return chosen || null;
    return voices.find(voice => /^en/i.test(voice.lang) && /\bmale\b|david|ravi|daniel|george|rishi/i.test(voice.name)) || null;
  }
  function translateSource(draft, messages, me) {
    if (String(draft || '').trim()) return { text: draft.trim(), draft: true };
    const last = [...(messages || [])].reverse().find(m => m.senderId !== me && (!m.messageKind || m.messageKind === 'text') && m.text?.trim());
    return last ? { text: last.text.trim(), draft: false } : null;
  }
  /* Things Chatterbot can do in the app itself. Only a whole, clear command matches; everything else goes to the AI. */
  const PAGES = { chats: 'chats', 'chat list': 'chats', home: 'chats', moments: 'moments', discover: 'discover', capsules: 'capsules', 'time capsules': 'capsules', orbit: 'orbit', profile: 'profile' };
  const SCREENS = [
    ['bot-settings', /^(?:(?:open|show|go to) )?(?:the |my )?(?:(?:chatterbot|bot) )?settings?(?: page| screen)?$|^settings? (?:kholo|khol do|dikhao)$/],
    ['new-group', /^(?:(?:open|create|make|start) )?(?:a )?new group$|^(?:create|make) (?:a )?group$|^(?:new )?group (?:banao|bana do)$/],
    ['edit-profile', /^(?:open )?edit (?:my )?profile$|^profile edit (?:karo|kholo)$/],
    ['new-moment', /^(?:add|post|create|make) (?:a )?(?:new )?moment$|^(?:open )?new moment$|^moment (?:dalo|daalo|lagao)$/],
    ['new-chat', /^(?:(?:open|start) )?(?:a )?new (?:chat|message)$/]
  ];
  const PEOPLE = [
    ['video', /^(?:video[ -]?call|vc) (?:to )?(.+)$/], ['video', /^call (.+?) on video$/],
    ['video', /^(.+?) ko (?:video[ -]?call|vc) (?:karo|kro|lagao|kar do|laga do)$/], ['video', /^video[ -]?call (?:karo|kro|lagao) (.+?) ko$/],
    ['call', /^(?:(?:voice|audio) )?(?:call|phone) (?:to )?(.+)$/],
    ['call', /^(.+?) ko (?:call|phone) (?:karo|kro|lagao|kar do|laga do)$/], ['call', /^(?:call|phone) (?:karo|kro|lagao) (.+?) ko$/],
    ['chat', /^(?:open|show|go to) (?:the |my )?chat (?:with|of) (.+)$/], ['chat', /^open (.+?)(?:'s|’s)? chat$/],
    ['chat', /^chat with (.+)$/], ['chat', /^(.+?) (?:ki|ka|ke saath) chat (?:kholo|khol do|dikhao|open karo)$/]
  ];
  function command(said) {
    const clean = String(said || '').toLowerCase().trim().replace(/[.!?]+$/, '').replace(/\s+/g, ' ')
      .replace(/^(?:(?:please|pls|chatterbot|can you|could you) )+/, '').replace(/ (?:please|pls|for me)$/, '');
    const page = clean.match(/^(?:open|go to|goto|show|show me|take me to|switch to) (?:the |my )?(.+?)(?: page| tab| screen| section)?$/)
      || clean.match(/^(?:mera |meri )?(.+?)(?: page)? (?:kholo|khol do|dikhao|open karo|(?:pe|par) (?:jao|le chalo))$/);
    if (page && PAGES[page[1]]) return { do: 'page', page: PAGES[page[1]] };
    for (const [what, pattern] of SCREENS) if (pattern.test(clean)) return { do: what };
    // "call karo riya ko" must not be read as calling someone named "karo riya ko".
    const order = [...PEOPLE].sort((x, y) => / ko/.test(y[1].source) - / ko/.test(x[1].source));
    for (const [what, pattern] of order) {
      const match = clean.match(pattern);
      if (match) return { do: what, name: match[1].replace(/ (?:now|abhi)$/, '') };
    }
    return null;
  }
  // Names as people type them: no accents, emoji or punctuation. Other scripts stay as they are.
  const plain = value => String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
  // True when one letter added, missing or changed turns one word into the other.
  function nearly(a, b) {
    if (a.length < 4 || Math.abs(a.length - b.length) > 1) return false;
    let start = 0, end = 0;
    while (start < a.length && a[start] === b[start]) start++;
    while (end < Math.min(a.length, b.length) - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
    return Math.max(a.length, b.length) - start - end <= 1;
  }
  // The closest kind of match wins: full name, then whole words, then word beginnings, then one typo.
  function findTargets(name, list) {
    const wanted = plain(name);
    if (!wanted) return [];
    const words = wanted.split(' ');
    const every = fits => item => words.every(word => plain(item.name).split(' ').some(part => fits(part, word)));
    for (const test of [item => plain(item.name) === wanted, every((part, word) => part === word),
      every((part, word) => word.length >= 3 && part.startsWith(word)), every((part, word) => nearly(word, part))]) {
      const found = list.filter(test);
      if (found.length) return found;
    }
    return [];
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = { afterWake, wakeProblem, pickVoice, STYLES, translateSource, command, findTargets };
  if (typeof document === 'undefined') return;

  const find = selector => document.querySelector(selector);
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  // The wake word choice belongs to one account, not to the whole device.
  const settingKey = () => 'chatterx-wake-' + (auth?.currentUser?.uid || '');
  const setting = () => { try { return localStorage.getItem(settingKey()) === 'on'; } catch { return false; } };
  const prefsKey = () => 'chatterx-bot-' + (auth?.currentUser?.uid || '');
  const prefs = () => { try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(prefsKey()) || '{}') }; } catch { return { ...DEFAULTS }; } };
  function savePrefs(change) { try { localStorage.setItem(prefsKey(), JSON.stringify({ ...prefs(), ...change })); } catch {} }
  let history = [], askTurn = 0, toolTurn = 0, pending = false, utterance = null, wake = null, dictation = null;

  async function request(body) {
    const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + await auth.currentUser.getIdToken() };
    const check = window.chatterxAppCheckToken ? await window.chatterxAppCheckToken() : '';
    if (check) headers['X-Firebase-AppCheck'] = check;
    const reply = await fetch(window.CHATTERX_BOT_URL || '/api/chatbot', {
      method: 'POST',
      headers,
      body: JSON.stringify(body)
    });
    const data = await reply.json().catch(() => ({}));
    if (!reply.ok || !data.answer) throw new Error(data.error || 'Chatterbot could not answer.');
    return data.answer;
  }
  const problem = error => error instanceof TypeError ? 'Could not reach Chatterbot. Check your connection.' : error.message;

  /* ----- ask anything ----- */
  const orb = state => { find('#botDialog').dataset.state = state; find('#botStatus').textContent = { idle: 'Ask me anything', listening: 'Listening…', thinking: 'Thinking…', speaking: 'Speaking…' }[state]; };
  function bubble(role, content) {
    const node = document.createElement('p');
    node.className = 'bot-msg ' + role;
    node.textContent = content;
    find('#botLog').append(node);
    node.scrollIntoView({ block: 'nearest' });
  }
  function voiced(content) {
    const speech = new SpeechSynthesisUtterance(content), mine = prefs(), style = STYLES[mine.style] || STYLES.natural;
    const voice = pickVoice(speechSynthesis.getVoices?.() || [], mine);
    if (voice) { speech.voice = voice; speech.lang = voice.lang; }
    speech.pitch = style.pitch;
    speech.rate = style.rate * (Number(mine.speed) || 1);
    return speech;
  }
  function speak(content) {
    if (!window.speechSynthesis || micBusy()) return orb('idle');
    const speech = utterance = voiced(content);
    speech.onend = speech.onerror = () => { if (utterance === speech && find('#botDialog').dataset.state === 'speaking') orb('idle'); };
    orb('speaking');
    speechSynthesis.cancel(); speechSynthesis.speak(speech);
  }
  /* ----- doing things in the app ----- */
  // Everyone in the chat list, then friends there is no chat with yet.
  const contacts = () => {
    const chats = state.conversations.map(chat => ({ id: chat.id, other: chat.group ? '' : chat.otherId, name: chatName(chat) }));
    const chatting = new Set(chats.map(chat => chat.other));
    return [...chats, ...state.people.filter(person => !chatting.has(person.id)).map(person => ({ uid: person.id, name: person.name || 'Friend' }))];
  };
  async function goTo(target, call) {
    closeAll();
    if (target.id) { switchView('chats'); openChat(target.id); }
    else await startDirectChat(target.uid);
    if (call) window.ChatterCalls?.start(call === 'video' ? 'video' : 'audio', { fromBot: true });
  }
  function choice(label, target, call) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'bot-do';
    button.textContent = label;
    button.addEventListener('click', () => goTo(target, call));
    find('#botLog').append(button);
    button.scrollIntoView({ block: 'nearest' });
  }
  function offer(order, targets) {
    const verb = { chat: 'Open chat with', call: 'Call', video: 'Video call' }[order.do];
    targets.forEach(target => choice(`${verb} ${target.name}`, target, order.do === 'chat' ? '' : order.do));
  }
  function act(order) {
    if (order.name) {
      const found = findTargets(order.name, contacts());
      if (!found.length) {
        // Something longer than a name ("call me a poet") is a question for the AI.
        if (order.name.split(' ').length > 2 || /^(me|us|it)\b/.test(order.name)) return false;
        const others = contacts().slice(0, 8);
        bubble('assistant', `I could not find “${order.name}”.` + (others.length ? ' Did you mean one of these?' : ' You have no chats or friends yet.'));
        offer(order, others);
        return true;
      }
      // One clear match opens the chat or starts the call at once; two matches ask which one.
      if (found.length === 1) goTo(found[0], order.do === 'chat' ? '' : order.do);
      else {
        bubble('assistant', 'Which one?');
        offer(order, found);
      }
      return true;
    }
    closeAll();
    if (order.do === 'page') { closeDialog(); switchView(order.page); toast(`Opened ${order.page[0].toUpperCase()}${order.page.slice(1)}.`); }
    else if (order.do === 'bot-settings') { closeDialog(); openSettings(); }
    else if (order.do === 'new-group') groupDialog();
    else if (order.do === 'edit-profile') { switchView('profile'); editProfileDialog(); }
    else if (order.do === 'new-moment') { switchView('moments'); newMomentDialog(false); }
    else if (order.do === 'new-chat') newChatDialog();
    return true;
  }

  async function ask(question, byVoice) {
    question = String(question || '').trim();
    if (!question || pending) return false;
    const order = command(question);
    if (order) {
      bubble('user', question);
      orb('idle');
      if (act(order)) return;
      find('#botLog').lastChild.remove();
    }
    pending = true;
    const mine = ++askTurn;
    bubble('user', question);
    orb('thinking');
    try {
      const answer = await request({ mode: 'ask', text: question, history });
      if (mine !== askTurn) return;
      pending = false;
      history = [...history, { role: 'user', text: question }, { role: 'assistant', text: answer }].slice(-8);
      bubble('assistant', answer);
      const read = prefs().read;
      if (read === 'always' || (read === 'voice' && byVoice)) speak(answer); else orb('idle');
    } catch (error) {
      if (mine !== askTurn) return;
      pending = false;
      bubble('problem', problem(error));
      orb('idle');
    }
  }
  function openBot() {
    if (!auth?.currentUser) return;
    const dialog = find('#botDialog');
    ['#botDrawer', '#botSettings'].forEach(id => { if (find(id).open) find(id).close(); });
    if (!dialog.open) { orb('idle'); dialog.showModal(); }
  }
  // A call that Chatterbot started pops back up here when it ends.
  function callEnded(text) {
    if (!auth?.currentUser) return;
    openBot();
    bubble('assistant', text || 'Call ended.');
    orb('idle');
  }
  function listen() {
    if (!Recognition) return bubble('problem', 'Voice is not supported in this browser. Type your question instead.');
    if (dictation) return dictation.stop();
    if (micBusy()) return bubble('problem', 'The microphone is busy with a call or recording. Type your question instead.');
    stopWake();
    window.speechSynthesis?.cancel();
    const recognition = dictation = new Recognition();
    recognition.lang = prefs().listen;
    recognition.onresult = event => ask(event.results[0][0].transcript, true);
    recognition.onerror = event => { if (event.error === 'not-allowed') bubble('problem', 'Allow the microphone to talk to me.'); };
    recognition.onend = () => { dictation = null; if (find('#botDialog').dataset.state === 'listening') orb('idle'); };
    orb('listening');
    recognition.start();
  }
  function closed() {
    askTurn++; pending = false;
    dictation?.abort(); dictation = null;
    utterance = null;
    window.speechSynthesis?.cancel();
  }
  const closeAll = () => ['#botDialog', '#botDrawer', '#botSettings'].forEach(id => { if (find(id).open) find(id).close(); });
  // Signing out or switching account: forget everything said to the bot.
  function reset() {
    closeAll(); closed(); toolTurn++; stopWake();
    history = [];
    find('#botLog').replaceChildren();
    ['#botAnswer', '#botSource'].forEach(id => { find(id).textContent = ''; });
    ['#botInput'].forEach(id => { find(id).value = ''; });
    find('#wakeToggle').checked = setting();
  }

  /* ----- "hey chatbot" ----- */
  const micBusy = () => !!document.querySelector('#callOverlay:not(.hidden)') || window.activeVoiceRecorder?.state === 'recording' || window.capsuleRecorder?.state === 'recording';
  const shouldWake = () => !!Recognition && setting() && !document.hidden && !dictation && !micBusy() && !!auth?.currentUser && !find('#botDialog').open && !find('#botSettings').open;
  function stopWake() { const old = wake; wake = null; old?.abort(); }
  function syncWake() {
    if (!shouldWake()) return stopWake();
    if (wake) return;
    const recognition = new Recognition();
    recognition.continuous = true;
    recognition.lang = prefs().listen;
    recognition.onresult = event => {
      const question = afterWake(event.results[event.results.length - 1][0].transcript, prefs().wakeWord);
      if (question === null) return;
      stopWake();
      window.ChatterSounds?.play('bot-open');
      openBot();
      if (question) ask(question, true); else listen();
    };
    recognition.onerror = event => {
      if (event.error !== 'not-allowed' && event.error !== 'service-not-allowed') return;
      setWake(false);
      toast(`Allow the microphone to use “${prefs().wakeWord}”.`);
    };
    recognition.onend = () => { if (wake === recognition) wake = null; };
    wake = recognition;
    try { recognition.start(); } catch { wake = null; }
  }
  function setWake(on) {
    try { localStorage.setItem(settingKey(), on ? 'on' : 'off'); } catch {}
    find('#wakeToggle').checked = on;
    syncWake();
  }

  /* ----- settings, opened from the glowing robot ----- */
  function fillVoices() {
    const list = find('#botVoice'), chosen = prefs().voice;
    const voices = window.speechSynthesis?.getVoices?.() || [];
    list.replaceChildren(new Option('Automatic', ''), ...voices.map(voice => new Option(`${voice.name} (${voice.lang})`, voice.name)));
    list.value = voices.some(voice => voice.name === chosen) ? chosen : '';
  }
  function drawSettings() {
    const mine = prefs();
    find('#botWakeWord').value = mine.wakeWord;
    find('#botWakeNote').textContent = Recognition ? `Say “${mine.wakeWord}” to wake me.` : 'Voice wake is not supported in this browser.';
    document.querySelectorAll('[data-style]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.style === mine.style)));
    find('#botSpeed').value = mine.speed;
    find('#botRead').value = mine.read;
    find('#botListen').value = mine.listen;
    find('#wakeToggle').checked = setting();
    fillVoices();
  }
  function openSettings() {
    if (!auth?.currentUser) return;
    stopWake();
    ['#botDialog', '#botDrawer'].forEach(id => { if (find(id).open) find(id).close(); });
    drawSettings();
    if (!find('#botSettings').open) find('#botSettings').showModal();
  }
  function saveWake() {
    const word = find('#botWakeWord').value.trim().replace(/\s+/g, ' ');
    const wrong = wakeProblem(word);
    if (wrong) { find('#botWakeNote').textContent = wrong; return; }
    savePrefs({ wakeWord: word });
    find('#botWakeNote').textContent = `Saved. Say “${word}” to wake me.`;
  }
  function testVoice() {
    if (!window.speechSynthesis) return toast('This browser cannot speak.');
    if (micBusy()) return toast('Finish the call or recording first.');
    speechSynthesis.cancel();
    speechSynthesis.speak(voiced('Hi, I am Chatterbot. This is how I sound.'));
  }

  /* ----- side menu inside a chat ----- */
  const view = name => ['botMenu', 'botResult'].forEach(id => find('#' + id).classList.toggle('hidden', id !== name));
  async function runTool(mode) {
    const draft = find('#messageInput').value, messages = getChat()?.messages;
    let body;
    if (mode === 'translate') {
      const source = translateSource(draft, messages, ME());
      if (!source) return toolResult('Type a message first, or wait for one from your friend.');
      body = { mode, text: source.text, language: find('#botLanguage').value };
      find('#botSource').textContent = (source.draft ? 'Your message: ' : 'Their message: ') + source.text;
    } else if (mode === 'improve') {
      if (!draft.trim()) return toolResult('Type your message first, then tap Improve.');
      body = { mode, text: draft };
      find('#botSource').textContent = 'Your message: ' + draft.trim();
    } else {
      body = { mode, messages: recentTexts(messages, ME()) };
      if (!body.messages.length) return toolResult('There is nothing to summarise yet.');
      find('#botSource').textContent = 'The latest messages in this chat';
    }
    const mine = ++toolTurn;
    toolResult('Working…', false, false);
    try {
      const answer = await request(body);
      if (mine === toolTurn) toolResult(answer, mode !== 'summarize', true);
    } catch (error) {
      if (mine === toolTurn) toolResult(problem(error), false, false);
    }
  }
  function toolResult(content, usable = false, copyable = false) {
    view('botResult');
    find('#botAnswer').textContent = content;
    find('#botUse').classList.toggle('hidden', !usable);
    find('#botCopy').classList.toggle('hidden', !copyable);
  }
  function openDrawer() {
    find('#composerMenu').classList.add('hidden');
    find('#emojiPanel').classList.add('hidden');
    find('#botSource').textContent = '';
    view('botMenu');
    find('#botDrawer').showModal();
  }

  const ACTIONS = {
    'chatbot-menu': openDrawer,
    'bot-open': openBot,
    'bot-settings': openSettings,
    'bot-settings-close': () => find('#botSettings').close(),
    'bot-wake-save': saveWake,
    'bot-style': event => { savePrefs({ style: event.target.closest('[data-style]').dataset.style }); drawSettings(); testVoice(); },
    'bot-test': testVoice,
    'bot-forget': () => { askTurn++; pending = false; history = []; find('#botLog').replaceChildren(); toast('Chatterbot chat cleared.'); },
    'bot-mic': listen,
    'bot-chip': event => ask(event.target.closest('[data-ask]').dataset.ask, false),
    'bot-close': () => find('#botDialog').close(),
    'bot-drawer-close': () => find('#botDrawer').close(),
    'bot-back': () => { toolTurn++; find('#botSource').textContent = ''; view('botMenu'); },
    'bot-translate': () => runTool('translate'),
    'bot-improve': () => runTool('improve'),
    'bot-summarize': () => runTool('summarize'),
    'suggest-replies': () => find('#botDrawer').close(),
    'bot-use': () => { const input = find('#messageInput'); input.value = find('#botAnswer').textContent; find('#botDrawer').close(); autosize(); input.focus(); },
    'bot-copy': async () => { try { await navigator.clipboard.writeText(find('#botAnswer').textContent); find('#botCopy').textContent = 'Copied'; setTimeout(() => { find('#botCopy').textContent = 'Copy'; }, 1500); } catch {} }
  };
  document.addEventListener('click', event => {
    const action = event.target.closest('[data-action]')?.dataset.action;
    if (ACTIONS[action]) ACTIONS[action](event);
    // the call and voice note buttons need the microphone straight away
    if (['call', 'video-call', 'voice-postcard'].includes(action) || event.target.closest('[data-call-action="accept"], .bot-do')) stopWake();
    if (event.target === find('#botDrawer')) find('#botDrawer').close();
  }, true);

  document.addEventListener('DOMContentLoaded', () => {
    find('#botForm').addEventListener('submit', event => {
      event.preventDefault();
      const input = find('#botInput');
      if (pending) return; // keep the text until the first answer arrives
      ask(input.value, false);
      input.value = '';
    });
    find('#botInput').addEventListener('keydown', event => {
      if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
      event.preventDefault();
      find('#botForm').requestSubmit();
    });
    find('#botDialog').addEventListener('close', closed);
    find('#botDrawer').addEventListener('close', () => { toolTurn++; });
    // A ringing call must never sit behind a bot window.
    const overlay = find('#callOverlay');
    new MutationObserver(() => {
      if (overlay.classList.contains('hidden') || overlay.classList.contains('mini')) return;
      stopWake(); closeAll();
    }).observe(overlay, { attributes: true, attributeFilter: ['class'] });
    window.ChatterBot = { reset, callEnded };
    find('#botSettings').addEventListener('close', () => window.speechSynthesis?.cancel());
    find('#botWakeWord').addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); saveWake(); } });
    find('#botWakeWord').addEventListener('change', saveWake);
    [['#botVoice', 'voice'], ['#botSpeed', 'speed'], ['#botRead', 'read'], ['#botListen', 'listen']]
      .forEach(([id, key]) => find(id).addEventListener('change', () => { savePrefs({ [key]: find(id).value }); stopWake(); }));
    window.speechSynthesis?.addEventListener?.('voiceschanged', fillVoices);
    const toggle = find('#wakeToggle');
    if (!Recognition) return find('#wakeCard').classList.add('hidden');
    toggle.checked = setting();
    toggle.addEventListener('change', () => setWake(toggle.checked));
    setInterval(syncWake, 1500);
    document.addEventListener('visibilitychange', syncWake);
  });
})();
