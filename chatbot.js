/* Chatterbot: the assistant button, its side menu, the ask-anything window and the wake words. */
(function () {
  // Returns what was said after "hey chatbot", or null when the wake words are not there.
  function afterWake(heard) {
    const match = String(heard || '').match(/\bhey[\s,]*(?:chat|chatter)[\s-]*bot\b[\s,.!?]*(.*)$/i);
    return match ? match[1].trim() : null;
  }
  function translateSource(draft, messages, me) {
    if (String(draft || '').trim()) return { text: draft.trim(), draft: true };
    const last = [...(messages || [])].reverse().find(m => m.senderId !== me && (!m.messageKind || m.messageKind === 'text') && m.text?.trim());
    return last ? { text: last.text.trim(), draft: false } : null;
  }
  /* Things Chatterbot can do in the app itself. Only a whole, clear command matches; everything else goes to the AI. */
  const PAGES = { chats: 'chats', 'chat list': 'chats', home: 'chats', moments: 'moments', discover: 'discover', capsules: 'capsules', 'time capsules': 'capsules', orbit: 'orbit', profile: 'profile' };
  const SCREENS = [
    ['new-group', /^(?:(?:open|create|make|start) )?(?:a )?new group$|^(?:create|make) (?:a )?group$|^(?:new )?group (?:banao|bana do)$/],
    ['edit-profile', /^(?:open )?edit (?:my )?profile$|^profile edit (?:karo|kholo)$/],
    ['new-moment', /^(?:add|post|create|make) (?:a )?(?:new )?moment$|^(?:open )?new moment$|^moment (?:dalo|daalo|lagao)$/],
    ['new-chat', /^(?:(?:open|start) )?(?:a )?new (?:chat|message)$/]
  ];
  const PEOPLE = [
    ['video', /^video[ -]?call (?:to )?(.+)$/], ['video', /^(.+?) ko video[ -]?call (?:karo|lagao|kar do|laga do)$/],
    ['call', /^(?:voice |audio )?call (?:to )?(.+)$/], ['call', /^(.+?) ko call (?:karo|lagao|kar do|laga do)$/],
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
    for (const [what, pattern] of PEOPLE) {
      const match = clean.match(pattern);
      if (match) return { do: what, name: match[1] };
    }
    return null;
  }
  // A full name wins; otherwise everyone whose first name it is.
  function findTargets(name, list) {
    const wanted = String(name || '').toLowerCase().trim();
    const full = list.filter(item => item.name.toLowerCase() === wanted);
    return full.length ? full : list.filter(item => item.name.toLowerCase().split(' ')[0] === wanted);
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = { afterWake, translateSource, command, findTargets };
  if (typeof document === 'undefined') return;

  const find = selector => document.querySelector(selector);
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  // The wake word choice belongs to one account, not to the whole device.
  const settingKey = () => 'chatterx-wake-' + (auth?.currentUser?.uid || '');
  const setting = () => { try { return localStorage.getItem(settingKey()) === 'on'; } catch { return false; } };
  let history = [], askTurn = 0, toolTurn = 0, pending = false, utterance = null, wake = null, dictation = null;

  async function request(body) {
    const reply = await fetch(window.CHATTERX_BOT_URL || '/api/chatbot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + await auth.currentUser.getIdToken() },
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
  function speak(content) {
    if (!window.speechSynthesis || micBusy()) return orb('idle');
    const speech = utterance = new SpeechSynthesisUtterance(content);
    speech.onend = speech.onerror = () => { if (utterance === speech && find('#botDialog').dataset.state === 'speaking') orb('idle'); };
    orb('speaking');
    speechSynthesis.cancel(); speechSynthesis.speak(speech);
  }
  /* ----- doing things in the app ----- */
  const contacts = () => [
    ...state.people.map(person => ({ uid: person.id, name: person.name || 'Friend' })),
    ...state.conversations.filter(chat => chat.group).map(chat => ({ id: chat.id, name: chatName(chat) }))
  ];
  async function goTo(target, call) {
    closeAll();
    if (target.id) { switchView('chats'); openChat(target.id); }
    else await startDirectChat(target.uid);
    if (call) window.ChatterCalls?.start(call === 'video' ? 'video' : 'audio');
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
  function act(order) {
    if (order.name) {
      const found = findTargets(order.name, contacts());
      if (!found.length) {
        // Something longer than a name ("call me a poet") is a question for the AI.
        if (order.name.split(' ').length > 2 || /^(me|us|it)\b/.test(order.name)) return false;
        bubble('assistant', `I could not find “${order.name}” in your friends or groups.`);
        return true;
      }
      // Calls always wait for a tap, and so does a name that fits more than one friend.
      if (order.do === 'chat' && found.length === 1) goTo(found[0]);
      else {
        bubble('assistant', order.do === 'chat' ? 'Which one?' : 'Tap to start the call.');
        const verb = { chat: 'Open chat with', call: 'Call', video: 'Video call' }[order.do];
        found.forEach(target => choice(`${verb} ${target.name}`, target, order.do === 'chat' ? '' : order.do));
      }
      return true;
    }
    closeAll();
    if (order.do === 'page') { closeDialog(); switchView(order.page); toast(`Opened ${order.page[0].toUpperCase()}${order.page.slice(1)}.`); }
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
      if (byVoice) speak(answer); else orb('idle');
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
    if (find('#botDrawer').open) find('#botDrawer').close();
    if (!dialog.open) { orb('idle'); dialog.showModal(); }
  }
  function listen() {
    if (!Recognition) return bubble('problem', 'Voice is not supported in this browser. Type your question instead.');
    if (dictation) return dictation.stop();
    if (micBusy()) return bubble('problem', 'The microphone is busy with a call or recording. Type your question instead.');
    stopWake();
    window.speechSynthesis?.cancel();
    const recognition = dictation = new Recognition();
    recognition.lang = navigator.language || 'en-IN';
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
  const closeAll = () => ['#botDialog', '#botDrawer'].forEach(id => { if (find(id).open) find(id).close(); });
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
  const shouldWake = () => !!Recognition && setting() && !document.hidden && !dictation && !micBusy() && !!auth?.currentUser && !find('#botDialog').open;
  function stopWake() { const old = wake; wake = null; old?.abort(); }
  function syncWake() {
    if (!shouldWake()) return stopWake();
    if (wake) return;
    const recognition = new Recognition();
    recognition.continuous = true;
    recognition.lang = 'en-IN';
    recognition.onresult = event => {
      const question = afterWake(event.results[event.results.length - 1][0].transcript);
      if (question === null) return;
      stopWake();
      window.ChatterSounds?.play('bot-open');
      openBot();
      if (question) ask(question, true); else listen();
    };
    recognition.onerror = event => {
      if (event.error !== 'not-allowed' && event.error !== 'service-not-allowed') return;
      setWake(false);
      toast('Allow the microphone to use “Hey chatbot”.');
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
    window.ChatterBot = { reset };
    const toggle = find('#wakeToggle');
    if (!Recognition) return find('#wakeCard').classList.add('hidden');
    toggle.checked = setting();
    toggle.addEventListener('change', () => setWake(toggle.checked));
    setInterval(syncWake, 1500);
    document.addEventListener('visibilitychange', syncWake);
  });
})();
